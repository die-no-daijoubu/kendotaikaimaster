import { loadOwnedCart } from "@/lib/cart-access";
import { getTournamentYear } from "@/lib/config";
import { captureOrder, configuredEnv, parseCustomId } from "@/lib/paypal";
import { paypalEnvForYear } from "@/lib/rehearsal";
import { markCartPaid } from "@/lib/registration";
import { sendCartConfirmation } from "@/lib/registration-mail";

/**
 * Take the money and confirm the registrations.
 *
 * This is the path a registrant actually walks; the webhook exists for the case
 * where they close the tab halfway through it. Both end in `markCartPaid`,
 * which is idempotent, so whichever arrives second changes nothing and does not
 * send a second receipt.
 *
 * Two checks stand between "PayPal said yes" and "this cart is paid":
 *
 *   1. **The order belongs to this cart.** `custom_id` is what we put on the
 *      order at creation. Without checking it, a capture could be pointed at
 *      somebody else's order and settle a cart that was never paid for.
 *   2. **The amount matches.** A capture for less than the total is a partial
 *      payment, and confirming registrations on one would quietly hand out
 *      places nobody paid for.
 */
export async function POST(request: Request) {
  let body: { cartId?: string; orderId?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const { cartId, orderId } = body;
  if (!cartId || !orderId) {
    return Response.json({ error: "Missing cartId or orderId" }, { status: 400 });
  }

  const year = await getTournamentYear();
  const access = await loadOwnedCart(year, cartId);
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status });

  const { cart } = access;

  // Already settled — by the webhook, or by a double-clicked Pay button that
  // got through. Reporting success is right: the caller's desired end state
  // holds, and returning an error would send them looking for a second payment.
  if (cart.status === "paid") {
    return Response.json({ ok: true, alreadyPaid: true });
  }

  // Voided after the order was opened — an organizer withdrew the entry while
  // PayPal's window was up. Refused *before* the capture, so no money moves:
  // an approved order nobody captures simply lapses. See `create-order`.
  if (cart.status === "void") {
    return Response.json({ error: "This registration was withdrawn, so there is nothing to pay." }, { status: 409 });
  }

  // The same gateway the order was opened on — decided from the cart's year,
  // exactly as `create-order` decided it. Asking the wrong one would report a
  // real payment as a missing order.
  const capture = await captureOrder(orderId, paypalEnvForYear(year, configuredEnv()));
  if (!capture.ok) {
    console.error("[payments] capture failed:", capture.error);
    return Response.json({ error: capture.error }, { status: 502 });
  }

  const claimed = parseCustomId(capture.value.customId);
  if (!claimed || claimed.cartId !== cart.id || claimed.year !== year) {
    console.error(
      `[payments] order ${orderId} carries custom_id ${capture.value.customId}, expected ${year}:${cart.id}`
    );
    return Response.json({ error: "That payment belongs to a different registration" }, { status: 409 });
  }

  if (capture.value.amountCents !== cart.totalCents) {
    // Not settled, and deliberately not refunded either — refunds are never
    // automatic. This surfaces as an unpaid cart with a captured payment
    // against it, which is exactly the shape an organizer needs to see.
    console.error(
      `[payments] cart ${cart.id} expected ${cart.totalCents} cents, captured ${capture.value.amountCents}`
    );
    return Response.json(
      { error: "The amount paid does not match this registration. The organizers have been notified." },
      { status: 409 }
    );
  }

  const result = await markCartPaid(year, cart.id, {
    orderId: capture.value.orderId,
    ...(capture.value.captureId ? { captureId: capture.value.captureId } : {}),
    amountCents: capture.value.amountCents,
    ...(capture.value.feeCents != null ? { feeCents: capture.value.feeCents } : {}),
    ...(capture.value.payerEmail ? { payerEmail: capture.value.payerEmail } : {}),
  });

  if (!result) {
    return Response.json({ error: "The registration could not be confirmed" }, { status: 500 });
  }

  // Only on the transition. `markCartPaid` reports whether it found the cart
  // already paid, which is what keeps the webhook from sending a second copy.
  if (!result.alreadyPaid) {
    await sendCartConfirmation(year, cart.id);
  }

  return Response.json({ ok: true, alreadyPaid: result.alreadyPaid });
}
