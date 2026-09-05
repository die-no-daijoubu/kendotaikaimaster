import { configuredEnv } from "@/lib/paypal";
import { handlePayPalWebhook } from "./handle";

/**
 * The configured gateway's webhook — live once lands, sandbox until
 * then. Subscribed in PayPal's dashboard against `PAYPAL_WEBHOOK_ID`.
 *
 * All the reasoning is in `./handle.ts`, including why the environment is an
 * argument rather than something this route works out.
 */
export async function POST(request: Request) {
  return handlePayPalWebhook(request, configuredEnv());
}
