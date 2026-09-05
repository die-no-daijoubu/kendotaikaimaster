import "server-only";

import { formatCents } from "@/lib/pricing";
import type { Cents } from "@/types";

/**
 * PayPal Orders v2, over plain HTTP.
 *
 * No SDK: three endpoints and an OAuth call are less to keep working than a
 * dependency, and it keeps the failure surface where it can be read.
 *
 * The rules this module exists to enforce:
 *
 * 1. **The amount is never taken from the browser.** `createOrder` is handed a
 *    total the server computed with `priceCart` moments earlier. A client that
 *    posts an amount is ignored — not because of attackers so much as
 *    staleness: a checkout left open across the late-registration deadline
 *    would otherwise pay yesterday's price.
 *
 * 2. **Capture is idempotent.** PayPal's own `PayPal-Request-Id` deduplicates
 *    a double-clicked Pay button, and the caller keys off `orderId` as well.
 *    Charging somebody twice for a bento is a refund, an apology and an
 *    afternoon.
 *
 * 3. **The webhook is a backstop, not the path.** Capture happens inline so
 *    the registrant sees a confirmation. The webhook exists for the case where
 *    they close the tab mid-redirect, and it must reach the same end state.
 */

const HOSTS = {
  sandbox: "https://api-m.sandbox.paypal.com",
  live: "https://api-m.paypal.com",
} as const;

export type PayPalEnv = keyof typeof HOSTS;

export interface PayPalConfig {
  env: PayPalEnv;
  clientId: string;
  clientSecret: string;
  webhookId?: string;
  host: string;
}

/**
 * What `PAYPAL_ENV` says. Anything other than an explicit "live" is sandbox,
 * because defaulting the other way would mean a missing variable takes real
 * money.
 */
export function configuredEnv(): PayPalEnv {
  return process.env.PAYPAL_ENV === "live" ? "live" : "sandbox";
}

/**
 * Credentials for one environment, or null when there are none for it.
 *
 * **Two environments can be live at once, and that is whole
 * requirement for the money path.** A rehearsal cart must reach the sandbox
 * whatever `PAYPAL_ENV` says, so that a rehearsal stays safe
 * flips the app to live. Which environment a cart belongs to is decided by
 * `paypalEnvForYear` from the **year the cart lives under**, server-side, and
 * never from anything a browser sends — the same rule this module already
 * states about the amount.
 *
 * When the asked-for environment *is* the configured one, the ordinary
 * variables are used, so nothing changes for any cart today: the deployment is
 * on sandbox and a rehearsal asks for sandbox. When it is not — a rehearsal
 * cart on a live deployment — the `PAYPAL_SANDBOX_*` triple is used instead,
 * and **null when it is unset**, which surfaces as "PayPal is not configured"
 * on the checkout page. That is the right failure: a rehearsal that cannot take
 * fake money is an inconvenience, and one that quietly takes real money is not.
 *
 * There is deliberately no fallback from the sandbox triple to the ordinary
 * one. Falling back is precisely how a rehearsal cart would reach the live
 * gateway.
 */
export function paypalConfig(env: PayPalEnv = configuredEnv()): PayPalConfig | null {
  const configured = configuredEnv();

  const clientId =
    env === configured ? process.env.PAYPAL_CLIENT_ID : process.env.PAYPAL_SANDBOX_CLIENT_ID;
  const clientSecret =
    env === configured
      ? process.env.PAYPAL_CLIENT_SECRET
      : process.env.PAYPAL_SANDBOX_CLIENT_SECRET;
  const webhookId =
    env === configured ? process.env.PAYPAL_WEBHOOK_ID : process.env.PAYPAL_SANDBOX_WEBHOOK_ID;

  if (!clientId || !clientSecret) return null;

  return { env, clientId, clientSecret, webhookId, host: HOSTS[env] };
}

export type PayPalResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * An access token, cached until shortly before it expires.
 *
 * On `globalThis` for the same reason the Firestore handle is: Next
 * re-evaluates modules across route boundaries, and a module-level cache would
 * mean a fresh OAuth round trip on most requests.
 *
 * **Keyed on the environment**, which was belt-and-braces when only one could
 * ever be configured and is load-bearing now that two can. A
 * cache that ignored it would hand a sandbox token to a live capture the first
 * time a rehearsal ran before a real payment.
 */
declare global {
  var __taikaiPaypalToken: { token: string; expiresAt: number; env: PayPalEnv } | undefined;
}

async function accessToken(cfg: PayPalConfig): Promise<PayPalResult<string>> {
  const cached = globalThis.__taikaiPaypalToken;
  if (cached && cached.env === cfg.env && cached.expiresAt > Date.now()) {
    return { ok: true, value: cached.token };
  }

  try {
    const credentials = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64");
    const response = await fetch(`${cfg.host}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return { ok: false, error: `PayPal auth failed (${response.status}): ${body.slice(0, 200)}` };
    }

    const body = (await response.json()) as { access_token: string; expires_in: number };
    globalThis.__taikaiPaypalToken = {
      token: body.access_token,
      // A minute of headroom, so a token never expires mid-capture.
      expiresAt: Date.now() + Math.max(0, body.expires_in - 60) * 1000,
      env: cfg.env,
    };
    return { ok: true, value: body.access_token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function call<T>(
  cfg: PayPalConfig,
  path: string,
  init: { method: string; body?: unknown; requestId?: string }
): Promise<PayPalResult<T>> {
  const token = await accessToken(cfg);
  if (!token.ok) return token;

  try {
    const response = await fetch(`${cfg.host}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${token.value}`,
        "Content-Type": "application/json",
        // PayPal deduplicates on this for 72 hours, which is what makes a
        // double-clicked Pay button safe.
        ...(init.requestId ? { "PayPal-Request-Id": init.requestId } : {}),
      },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    });

    const text = await response.text();
    const parsed = text ? (JSON.parse(text) as T & { message?: string; details?: unknown[] }) : ({} as T);

    if (!response.ok) {
      const detail =
        (parsed as { details?: { description?: string }[] }).details?.[0]?.description ??
        (parsed as { message?: string }).message ??
        text.slice(0, 200);
      return { ok: false, error: `PayPal ${response.status}: ${detail}` };
    }

    return { ok: true, value: parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Integer cents to PayPal's decimal string. Never use a float here. */
export function toAmount(cents: Cents): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** And back, for checking what PayPal says it captured. */
export function fromAmount(value: string): Cents | null {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  return Math.round(Number(value) * 100);
}

export interface OrderItem {
  name: string;
  amountCents: Cents;
  quantity: number;
}

export interface CreateOrderInput {
  cartId: string;
  /**
   * What comes back on the webhook. `"2026:abc123"` — the year as well as the
   * cart, because the webhook has no session and no other way to know which
   * `tournaments/{year}` a cart lives under. Guessing the current year would
   * work for eleven months and then silently drop the payment of anyone who
   * paid across a year rollover, which is exactly the unattended path the
   * webhook exists to cover.
   */
  customId: string;
  totalCents: Cents;
  items: OrderItem[];
  /** Shown in PayPal's own UI and on the payer's statement. */
  description: string;
  returnUrl: string;
  cancelUrl: string;
}

/** `"2026:abc123"` → `{ year, cartId }`. Refuses anything else. */
export function parseCustomId(value: string | undefined): { year: string; cartId: string } | null {
  if (!value) return null;
  const at = value.indexOf(":");
  if (at <= 0) return null;
  const year = value.slice(0, at);
  const cartId = value.slice(at + 1);
  if (!/^\d{4}$/.test(year) || !cartId) return null;
  return { year, cartId };
}

export interface CreatedOrder {
  id: string;
  status: string;
  /** Where to send the payer. Absent when the front end renders the buttons. */
  approveUrl?: string;
}

export async function createOrder(
  input: CreateOrderInput,
  env: PayPalEnv = configuredEnv()
): Promise<PayPalResult<CreatedOrder>> {
  const cfg = paypalConfig(env);
  if (!cfg) return { ok: false, error: "PayPal is not configured" };

  if (input.totalCents <= 0) {
    // A zero total means a waived registration, which must never reach PayPal:
    // Orders v2 rejects a zero amount, and the resulting error would look like
    // a payment failure to somebody who owes nothing.
    return { ok: false, error: "Nothing to pay" };
  }

  const itemTotal = input.items.reduce((sum, i) => sum + i.amountCents * i.quantity, 0);
  if (itemTotal !== input.totalCents) {
    // PayPal rejects a breakdown that does not add up, with a message that
    // does not say which line is wrong. Catching it here names the cause.
    return {
      ok: false,
      error: `Line items total ${formatCents(itemTotal)} but the cart total is ${formatCents(input.totalCents)}`,
    };
  }

  return call<CreatedOrder & { links?: { rel: string; href: string }[] }>(cfg, "/v2/checkout/orders", {
    method: "POST",
    // One order per cart, so a retry after a network blip reuses the order
    // rather than creating a second one for the same basket.
    requestId: `order-${input.cartId}`,
    body: {
      intent: "CAPTURE",
      purchase_units: [
        {
          // Echoed back on the webhook, and the only thing tying a PayPal
          // order to a cart if the redirect never completes.
          custom_id: input.customId,
          description: input.description.slice(0, 127),
          amount: {
            currency_code: "USD",
            value: toAmount(input.totalCents),
            breakdown: {
              item_total: { currency_code: "USD", value: toAmount(itemTotal) },
            },
          },
          items: input.items.map((i) => ({
            name: i.name.slice(0, 127),
            quantity: String(i.quantity),
            unit_amount: { currency_code: "USD", value: toAmount(i.amountCents) },
          })),
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            return_url: input.returnUrl,
            cancel_url: input.cancelUrl,
            user_action: "PAY_NOW",
            shipping_preference: "NO_SHIPPING",
          },
        },
      },
    },
  }).then((result) =>
    result.ok
      ? {
          ok: true as const,
          value: {
            id: result.value.id,
            status: result.value.status,
            approveUrl: result.value.links?.find((l) => l.rel === "payer-action" || l.rel === "approve")
              ?.href,
          },
        }
      : result
  );
}

/**
 * What PayPal says it kept, or nothing.
 *
 * Absent means PayPal did not report it — which is not the same as zero, and
 * must stay distinguishable so the configured estimate can fill the gap.
 */
function feeOf(capture: { seller_receivable_breakdown?: { paypal_fee?: { value: string } } } | undefined): Cents | null {
  const value = capture?.seller_receivable_breakdown?.paypal_fee?.value;
  return value ? fromAmount(value) : null;
}

export interface CaptureResult {
  orderId: string;
  captureId?: string;
  status: string;
  amountCents: Cents | null;
  /** What PayPal kept, as PayPal reports it. Absent if it did not say. */
  feeCents?: Cents;
  payerEmail?: string;
  /** What we put on the order — `"{year}:{cartId}"`. See `parseCustomId`. */
  customId?: string;
}

/**
 * Where `custom_id` actually is, which is not where you would look for it.
 *
 * We set it once, on the purchase unit, at order creation. PayPal echoes it
 * back **in two different places depending on which call you make**:
 *
 * | Call | `purchase_units[0].custom_id` | `…payments.captures[0].custom_id` |
 * |---|---|---|
 * | `GET /v2/checkout/orders/{id}` | present | present |
 * | `POST …/{id}/capture` | **absent** | present |
 *
 * Reading only the purchase unit therefore works everywhere except the one
 * call that takes the money. That shipped: every capture through the redirect
 * failed the "does this order belong to this cart" check in
 * `api/payments/capture`, showed the registrant *"That payment belongs to a
 * different registration"* **after they had been charged**, and left the cart
 * unpaid until the webhook — which uses `getOrder`, and so saw the field —
 * settled it minutes later. Anyone without a reachable webhook would have had
 * money taken and nothing confirmed.
 *
 * Found by a sandbox run, the first payment this app ever took. The capture
 * table above is measured, not read off the docs.
 *
 * One function, used by both readers, so they cannot drift apart again.
 */
function customIdOf(
  unit: { custom_id?: string; payments?: { captures?: { custom_id?: string }[] } } | undefined
): string | undefined {
  return unit?.payments?.captures?.[0]?.custom_id ?? unit?.custom_id;
}

export async function captureOrder(
  orderId: string,
  env: PayPalEnv = configuredEnv()
): Promise<PayPalResult<CaptureResult>> {
  const cfg = paypalConfig(env);
  if (!cfg) return { ok: false, error: "PayPal is not configured" };

  const result = await call<{
    id: string;
    status: string;
    payer?: { email_address?: string };
    purchase_units?: {
      custom_id?: string;
      payments?: {
        captures?: {
          id: string;
          status: string;
          amount?: { value: string };
          /** **Read this one, not the purchase unit's** — see `customIdOf`. */
          custom_id?: string;
          /**
           * PayPal's own accounting of what it kept. Authoritative — the
           * configured rate is only ever a fallback for payments that never
           * went through here.
           */
          seller_receivable_breakdown?: {
            paypal_fee?: { value: string };
            net_amount?: { value: string };
          };
        }[];
      };
    }[];
  }>(cfg, `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: "POST",
    requestId: `capture-${orderId}`,
  });

  if (!result.ok) return result;

  const unit = result.value.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];

  return {
    ok: true,
    value: {
      orderId: result.value.id,
      ...(capture?.id ? { captureId: capture.id } : {}),
      status: capture?.status ?? result.value.status,
      amountCents: capture?.amount?.value ? fromAmount(capture.amount.value) : null,
      ...(feeOf(capture) != null ? { feeCents: feeOf(capture) as Cents } : {}),
      ...(result.value.payer?.email_address ? { payerEmail: result.value.payer.email_address } : {}),
      ...(customIdOf(unit) ? { customId: customIdOf(unit) as string } : {}),
    },
  };
}

/** Read an order without capturing. Used by the webhook and by reconciliation. */
export async function getOrder(
  orderId: string,
  env: PayPalEnv = configuredEnv()
): Promise<PayPalResult<CaptureResult>> {
  const cfg = paypalConfig(env);
  if (!cfg) return { ok: false, error: "PayPal is not configured" };

  const result = await call<{
    id: string;
    status: string;
    payer?: { email_address?: string };
    purchase_units?: {
      custom_id?: string;
      payments?: {
        captures?: {
          id: string;
          status: string;
          amount?: { value: string };
          /**
           * **Read this one, not the purchase unit's.** See `customIdOf`.
           */
          custom_id?: string;
          seller_receivable_breakdown?: {
            paypal_fee?: { value: string };
            net_amount?: { value: string };
          };
        }[];
      };
    }[];
  }>(cfg, `/v2/checkout/orders/${encodeURIComponent(orderId)}`, { method: "GET" });

  if (!result.ok) return result;

  const unit = result.value.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];

  return {
    ok: true,
    value: {
      orderId: result.value.id,
      ...(capture?.id ? { captureId: capture.id } : {}),
      status: capture?.status ?? result.value.status,
      amountCents: capture?.amount?.value ? fromAmount(capture.amount.value) : null,
      ...(feeOf(capture) != null ? { feeCents: feeOf(capture) as Cents } : {}),
      ...(result.value.payer?.email_address ? { payerEmail: result.value.payer.email_address } : {}),
      ...(customIdOf(unit) ? { customId: customIdOf(unit) as string } : {}),
    },
  };
}

/**
 * Verify a webhook came from PayPal.
 *
 * Done by asking PayPal, rather than by checking a signature locally: the
 * local route needs PayPal's rotating certificate chain, and getting it subtly
 * wrong produces a verifier that accepts everything. An unverified webhook
 * that marks carts paid is an open endpoint for marking carts paid.
 *
 * Returns false when `PAYPAL_WEBHOOK_ID` is unset — refusing to trust an
 * unverifiable message is the only safe default.
 */
export async function verifyWebhook(
  headers: Headers,
  rawBody: string,
  env: PayPalEnv = configuredEnv()
): Promise<PayPalResult<boolean>> {
  const cfg = paypalConfig(env);
  if (!cfg) return { ok: false, error: "PayPal is not configured" };
  if (!cfg.webhookId) return { ok: false, error: "PAYPAL_WEBHOOK_ID is not set" };

  const required = [
    "paypal-auth-algo",
    "paypal-cert-url",
    "paypal-transmission-id",
    "paypal-transmission-sig",
    "paypal-transmission-time",
  ];
  const missing = required.filter((h) => !headers.get(h));
  if (missing.length) return { ok: false, error: `Missing headers: ${missing.join(", ")}` };

  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { ok: false, error: "Webhook body is not JSON" };
  }

  const result = await call<{ verification_status: string }>(
    cfg,
    "/v1/notifications/verify-webhook-signature",
    {
      method: "POST",
      body: {
        auth_algo: headers.get("paypal-auth-algo"),
        cert_url: headers.get("paypal-cert-url"),
        transmission_id: headers.get("paypal-transmission-id"),
        transmission_sig: headers.get("paypal-transmission-sig"),
        transmission_time: headers.get("paypal-transmission-time"),
        webhook_id: cfg.webhookId,
        webhook_event: event,
      },
    }
  );

  if (!result.ok) return result;
  return { ok: true, value: result.value.verification_status === "SUCCESS" };
}
