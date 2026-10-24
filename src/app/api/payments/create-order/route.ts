import { BRAND } from "@/lib/branding";
import { loadOwnedCart } from "@/lib/cart-access";
import { getTournamentYear } from "@/lib/config";
import { configuredEnv, createOrder, type OrderItem } from "@/lib/paypal";
import { mayTakePayment, paypalEnvForYear } from "@/lib/rehearsal";
import { absoluteUrl } from "@/lib/urls";

/**
 * Open a PayPal order for a cart.
 *
 * The browser sends a cart id and nothing else. Every figure on the order is
 * rebuilt here from the stored registrations — not because a competitor is
 * likely to forge a total, but because a checkout tab left open across the late
 * deadline would otherwise pay yesterday's price, and because the line items on
 * the PayPal receipt should be the ones on the registration rather than a
 * parallel copy that can drift from it.
 */
export async function POST(request: Request) {
  let body: { cartId?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  if (!body.cartId) return Response.json({ error: "Missing cartId" }, { status: 400 });

  const year = await getTournamentYear();
  const access = await loadOwnedCart(year, body.cartId);
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status });

  const { cart, registrations } = access;

  if (cart.status === "paid") {
    return Response.json({ error: "This registration has already been paid for" }, { status: 409 });
  }
  // Voided when its entry was withdrawn, and still reachable from every pay
  // link emailed before that. Paying it would set the withdrawn entry back to
  // confirmed and charge for a registration that was ended. Refused before an
  // order exists.
  if (cart.status === "void") {
    return Response.json({ error: "This registration was withdrawn, so there is nothing to pay." }, { status: 409 });
  }
  if (cart.totalCents <= 0) {
    // A waived cart is settled at creation and never reaches PayPal, which
    // rejects a zero amount with an error that reads like a payment failure to
    // someone who owes nothing.
    return Response.json({ error: "There is nothing to pay" }, { status: 409 });
  }

  /**
   * A top-up cart's total is a *difference*, not the sum of its registration's
   * line items — those still describe the whole entry, most of which is already
   * paid for. Itemizing them here would produce a breakdown that does not add
   * up to the total, which PayPal rejects, and a receipt that appears to charge
   * for the entry a second time.
   */
  const items: OrderItem[] = cart.parentCartId
    ? [
        {
          name: `${BRAND.name} ${year} — additional amount due after a change`,
          amountCents: cart.totalCents,
          quantity: 1,
        },
      ]
    : registrations.flatMap((registration) =>
        registration.lineItems
          // Waived lines are zeroed rather than removed, so the registration
          // still records what was comped. PayPal wants a breakdown that adds
          // up, and a $0.00 row on a receipt invites the question "why am I
          // being charged nothing for this" — so they are dropped from the
          // order only.
          .filter((line) => line.amountCents > 0)
          .map((line) => ({
            name: [
              `${registration.firstName} ${registration.lastName}`.trim(),
              line.optionLabel ? `${line.label} (${line.optionLabel})` : line.label,
            ]
              .filter(Boolean)
              .join(" — "),
            // The *unit* price: `createOrder` multiplies by quantity to check
            // the breakdown. Passing the extended amount would double a
            // quantity of two.
            amountCents: line.unitAmountCents,
            quantity: line.quantity,
          }))
      );

  /*
   * Which gateway, decided from the year the cart lives under.
   *
   * Server-side and from the path, never from the request body — the same rule
   * this route already applies to every figure on the order. A rehearsal cart
   * is sandbox whatever `PAYPAL_ENV` says, which is what keeps a rehearsal safe
   * once the gateway is live.
   */
  const env = paypalEnvForYear(year, configuredEnv());

  /*
   * **A real year is never sent to the sandbox.** The deployment being on
   * `PAYPAL_ENV=sandbox` when the window opens is not a misconfiguration the
   * app can see any other way: the sandbox credentials are real credentials,
   * so everything downstream works and a registrant with a real card is taken
   * to a gateway that cannot charge it. Refusing here is the loud version of
   * that, and it is refused before an order exists rather than after.
   */
  if (!mayTakePayment(year, configuredEnv())) {
    return Response.json(
      { error: "Payments are not switched on for this year yet." },
      { status: 503 }
    );
  }

  const order = await createOrder(
    {
    cartId: cart.id,
    customId: `${year}:${cart.id}`,
    totalCents: cart.totalCents,
    items,
    description: cart.parentCartId
      ? `${BRAND.name} ${year} — change to an existing registration`
      : `${BRAND.name} ${year} — ${registrations.length} registration${
          registrations.length === 1 ? "" : "s"
        }`,
      returnUrl: await absoluteUrl(`/register/confirmation/${cart.id}`),
      cancelUrl: await absoluteUrl(`/register/checkout/${cart.id}`),
    },
    env
  );

  if (!order.ok) {
    console.error("[payments] createOrder failed:", order.error);
    return Response.json({ error: order.error }, { status: 502 });
  }

  return Response.json({ orderId: order.value.id, approveUrl: order.value.approveUrl });
}
