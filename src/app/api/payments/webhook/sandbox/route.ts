import { handlePayPalWebhook } from "../handle";

/**
 * The sandbox gateway's webhook — a rehearsal's only unattended path to a
 * settled cart.
 *
 * A **second subscription** in PayPal's sandbox dashboard points here, against
 * `PAYPAL_SANDBOX_WEBHOOK_ID`. Until that exists and those variables are set,
 * `verifyWebhook` refuses everything this route receives, which is the correct
 * failure for an endpoint that can mark carts paid.
 *
 * It exists as its own route so that the environment is decided by *which
 * subscription delivered the message* rather than by inspecting a body that has
 * not been verified yet. The alternative — verifying against both gateways and
 * accepting whichever succeeds — is safe but doubles the round trips and makes
 * "which gateway settled this cart" something you deduce afterwards.
 *
 * `handlePayPalWebhook` refuses to settle anything but a rehearsal cart here.
 */
export async function POST(request: Request) {
  return handlePayPalWebhook(request, "sandbox");
}
