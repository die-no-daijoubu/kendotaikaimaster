import {
  configuredEnv,
  getOrder,
  parseCustomId,
  verifyWebhook,
  type PayPalEnv,
} from "@/lib/paypal";
import { paypalEnvForYear } from "@/lib/rehearsal";
import { getCartWithRegistrations, markCartPaid } from "@/lib/registration";
import { sendCartConfirmation } from "@/lib/registration-mail";

/**
 * PayPal's copy of what happened, for when the browser never came back.
 *
 * The inline capture is the path; this is the safety net under it. A registrant
 * who approves a payment and then closes the tab, loses signal, or has their
 * phone lock mid-redirect has genuinely paid, and without this their money sits
 * against a cart that still says "awaiting payment" until somebody reconciles
 * by hand.
 *
 * **One handler, two routes.** `POST /api/payments/webhook` runs it for the
 * configured gateway and `POST /api/payments/webhook/sandbox` for the sandbox
 * one, each subscribed separately in PayPal's own dashboard. The environment is
 * therefore *routed* rather than deduced, which matters because verification has
 * to happen before the body can be read and the body is the only thing that
 * knows which year — and therefore which gateway — a payment belongs to.
 *
 * Two files with the same ninety lines was the obvious alternative and is the
 * mistake already recorded about `isKnockoutStage` and
 * `knockoutMatches`: bodies that are identical because nothing has needed them
 * to differ, until something does.
 *
 * Four rules:
 *
 *   1. **Verify first, always.** An unverified webhook that marks carts paid is
 *      an open endpoint for marking carts paid. `verifyWebhook` refuses when the
 *      webhook id for its environment is unset rather than waving it through.
 *   2. **The gateway must match the cart's year.** See the check below; it is
 * the whole of money boundary.
 *   3. **Same end state as the capture route**, through the same idempotent
 *      `markCartPaid`, so it does not matter which arrives first.
 *   4. **No session.** There is no user here, so the year and cart come from
 *      the `custom_id` we put on the order — not from the current year, which
 *      would be wrong for anyone paying across a year rollover.
 */

export async function handlePayPalWebhook(request: Request, env: PayPalEnv): Promise<Response> {
  // Read once, as text. `verifyWebhook` needs the exact bytes PayPal signed,
  // and a re-serialized object is not those bytes.
  const raw = await request.text();

  const verified = await verifyWebhook(request.headers, raw, env);
  if (!verified.ok) {
    console.error("[payments] webhook verification error:", verified.error);
    // 400, not 500: PayPal retries on 5xx, and retrying will not fix a missing
    // webhook id or a malformed body.
    return Response.json({ error: "Could not verify" }, { status: 400 });
  }
  if (!verified.value) {
    console.error("[payments] webhook signature did not verify");
    return Response.json({ error: "Bad signature" }, { status: 400 });
  }

  let event: {
    event_type?: string;
    resource?: {
      id?: string;
      custom_id?: string;
      amount?: { value?: string };
      supplementary_data?: { related_ids?: { order_id?: string } };
      payer?: { email_address?: string };
    };
  };
  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Body is not JSON" }, { status: 400 });
  }

  // Anything else is acknowledged and ignored. Returning an error for an event
  // we did not subscribe to teaches PayPal to retry it.
  if (event.event_type !== "PAYMENT.CAPTURE.COMPLETED") {
    return Response.json({ ok: true, ignored: event.event_type });
  }

  const resource = event.resource ?? {};
  const claimed = parseCustomId(resource.custom_id);
  if (!claimed) {
    console.error("[payments] webhook carries no usable custom_id:", resource.custom_id);
    return Response.json({ ok: true, ignored: "no custom_id" });
  }

  const { year, cartId } = claimed;

  /**
   * **The money boundary, and it is one line.**
   *
   * A sandbox webhook may settle only a rehearsal cart; the configured gateway
   * may settle only a real one. Without this, once puts the app on
   * live, a message signed by *our own sandbox app* — which anybody with a
   * PayPal developer account can make transactions in — would be able to mark a
   * real registration paid with fake money.
   *
   * It reads the same `paypalEnvForYear` the create and capture routes read, so
   * a cart is settled on exactly the gateway it was opened on and there is no
   * second answer to which that is. Checked *after* verification, because a body
   * is not to be trusted before it is verified, and before anything is loaded,
   * because the cart is not this route's to touch.
   */
  const expected = paypalEnvForYear(year, configuredEnv());
  if (expected !== env) {
    console.error(
      `[payments] ${env} webhook names cart ${year}/${cartId}, which settles on ${expected}`
    );
    return Response.json({ ok: true, ignored: "wrong environment for that year" });
  }

  const loaded = await getCartWithRegistrations(year, cartId);
  if (!loaded) {
    console.error(`[payments] webhook names cart ${year}/${cartId}, which does not exist`);
    return Response.json({ ok: true, ignored: "unknown cart" });
  }
  if (loaded.cart.status === "paid") {
    return Response.json({ ok: true, alreadyPaid: true });
  }

  const orderId = resource.supplementary_data?.related_ids?.order_id;
  if (!orderId) {
    console.error("[payments] webhook has no order id; cannot confirm the amount");
    return Response.json({ ok: true, ignored: "no order id" });
  }

  /**
   * The amount is re-read from PayPal rather than taken from the event body.
   *
   * The body is signed, so it is not forged — but the capture's `amount` is the
   * amount of *that capture*, and the check that matters is whether the order
   * as a whole covers the cart. Asking for the order answers the actual
   * question and costs one request on a path that fires rarely.
   */
  const order = await getOrder(orderId, env);
  if (!order.ok) {
    console.error("[payments] webhook could not read order:", order.error);
    // 500 so PayPal retries — this one genuinely might succeed next time.
    return Response.json({ error: "Could not read the order" }, { status: 500 });
  }

  if (order.value.amountCents !== loaded.cart.totalCents) {
    console.error(
      `[payments] webhook: cart ${cartId} expects ${loaded.cart.totalCents} cents, order has ${order.value.amountCents}`
    );
    return Response.json({ ok: true, ignored: "amount mismatch" });
  }

  const result = await markCartPaid(year, cartId, {
    orderId,
    ...(resource.id ? { captureId: resource.id } : {}),
    amountCents: order.value.amountCents,
    ...(order.value.feeCents != null ? { feeCents: order.value.feeCents } : {}),
    ...(order.value.payerEmail ? { payerEmail: order.value.payerEmail } : {}),
  });

  if (result && !result.alreadyPaid) {
    await sendCartConfirmation(year, cartId);
  }

  return Response.json({ ok: true });
}
