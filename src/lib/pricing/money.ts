/**
 * Processor fees, takings, and turning cents into something readable.
 *
 * Split out of `pricing.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import type { Cents, ManualPaymentMethod, PaymentFeeRate, PriceOption } from "@/types";

/**
 * What the processor would keep on a charge of this size.
 *
 * **Per transaction, not per registration.** The flat component is charged once
 * per payment, so 194 carts at $0.49 is $95 before any percentage — which is
 * why this takes a cart total rather than a sum, and why callers must run it
 * over each cart separately instead of once over the year.
 *
 * A zero or negative charge costs nothing: a waived sensei's cart never reaches
 * PayPal at all, and charging it a 49¢ fee would invent an expense.
 */
export function estimatePaymentFee(amountCents: Cents, rate: PaymentFeeRate | undefined): Cents {
  if (!rate || amountCents <= 0) return 0;
  const fee = Math.round((amountCents * rate.percentBps) / 10_000) + rate.fixedCents;
  // A fee larger than the payment is arithmetically possible on a tiny charge
  // and never actually happens; clamping keeps net from going negative and
  // making a report look broken.
  return Math.min(fee, amountCents);
}

/**
 * What each way of paying at the desk is called, in one place.
 *
 * The picker on the door form, the badge on the desk and the sentence in the
 * audit note all read from this, so an organizer who chose "Cheque" is not told
 * afterwards that they took a "check".
 */
export const MANUAL_METHOD_LABEL: Record<ManualPaymentMethod, string> = {
  cash: "Cash",
  check: "Cheque",
  paypal: "PayPal",
  comped: "Comped — charged nothing",
};

/**
 * What the processor kept out of money taken at the desk.
 *
 * **Cash and cheques cost nothing to accept, and PayPal does not.** The
 * original at-the-door path wrote `feeCents: 0, feeEstimated: false` for every
 * manual payment, which was right when every manual payment was a cash box:
 * absent means unknown, `takings()` falls back to the configured PayPal rate
 * when a fee is unknown, and deducting 3.49% plus 49¢ from a cash box would
 * make the net figure quietly wrong.
 *
 * A PayPal transfer taken at the door is the case that breaks the assumption,
 * not the rule. It carries a real fee whether or not this app was involved, so
 * it gets the estimate — `feeEstimated: true`, because nothing here saw
 * PayPal's own figure, which is exactly the distinction that flag was added
 * for. Everything else keeps the stated zero.
 *
 * **With no rate configured a PayPal payment records no fee at all**, rather
 * than a zero. Absent means unknown, and unknown is the truth: something was
 * kept and this app cannot say how much. It also self-corrects — `takings()`
 * falls back to the configured rate for a fee it does not have, so filling the
 * rate in on Prices later prices these payments properly, which writing a
 * confident zero would have prevented forever.
 *
 * A comped entry is zero either way: no money moved, so nothing was kept.
 */
export function manualPaymentFee(
  method: ManualPaymentMethod,
  amountCents: Cents,
  rate: PaymentFeeRate | undefined
): { feeCents?: Cents; feeEstimated?: boolean } {
  if (method !== "paypal") return { feeCents: 0, feeEstimated: false };
  if (!rate) return {};
  return { feeCents: estimatePaymentFee(amountCents, rate), feeEstimated: true };
}

/** One payment, as much of it as the fee arithmetic needs. */
export interface PaymentSummary {
  amountCents: Cents;
  feeCents?: Cents;
  feeEstimated?: boolean;
}

/** Gross, fees and what is actually left, over a set of separate payments. */
export interface Takings {
  grossCents: Cents;
  feeCents: Cents;
  netCents: Cents;
  /** True if any fee in the total was calculated rather than reported. */
  estimated: boolean;
  /** Payments that actually carried a charge. Zero-total carts are excluded. */
  transactions: number;
}

/**
 * Add up what was charged, what it cost, and what is left.
 *
 * Takes each payment's own fee where it is known — a live capture reports the
 * exact figure — and falls back to the configured rate only where it is not.
 * Mixing the two is the normal case for a year that has both imported history
 * and real payments in it, and `estimated` says whether the answer is exact.
 */
export function takings(payments: PaymentSummary[], rate: PaymentFeeRate | undefined): Takings {
  let grossCents = 0;
  let feeCents = 0;
  let estimated = false;
  let transactions = 0;

  for (const payment of payments) {
    grossCents += payment.amountCents;
    if (payment.amountCents > 0) transactions += 1;

    if (payment.feeCents != null) {
      feeCents += payment.feeCents;
      if (payment.feeEstimated) estimated = true;
    } else {
      feeCents += estimatePaymentFee(payment.amountCents, rate);
      if (payment.amountCents > 0 && rate) estimated = true;
    }
  }

  return { grossCents, feeCents, netCents: grossCents - feeCents, estimated, transactions };
}

/** "$87.50" — for display only; never parse money back out of this. */
export function formatCents(cents: Cents): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100).toLocaleString()}.${String(abs % 100).padStart(2, "0")}`;
}

/** "50", "50.00", "$1,250.5" — what an organizer types into a price box. */
export function parseDollars(input: string): Cents | null {
  const cleaned = input.trim().replace(/[$,\s]/g, "");
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  // Round rather than truncate: "0.1" * 100 is 10.000000000000002 in binary
  // floating point, and Math.floor would turn a dime into nine cents.
  return Math.round(Number(cleaned) * 100);
}

/** The inverse, for putting a stored price back into an editable field. */
export function centsToDollars(cents: Cents): string {
  return (cents / 100).toFixed(2);
}

/** "Chicken" → "chicken", "Grilled Beef" → "grilled-beef". */
function slugify(label: string): string {
  return label
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Meal choices, typed as a comma-separated list: "Chicken, Beef, Salmon".
 *
 * Ids are derived from labels, **except** where an existing option already
 * carries that label — then its id is kept. Every meal a registrant has already
 * ordered stores an `optionId`, so regenerating ids on a save would orphan
 * those selections and the catering count would come out wrong. Reordering the
 * list, or fixing a typo elsewhere in it, must not do that.
 */
export function parseOptions(input: string, existing: PriceOption[] = []): PriceOption[] {
  const byLabel = new Map(existing.map((o) => [o.label.trim().toLowerCase(), o]));
  const seen = new Set<string>();

  return input
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((label) => {
      const prior = byLabel.get(label.toLowerCase());
      let id = prior?.id ?? slugify(label) ?? "";
      if (!id) id = "option";
      // Two options that slugify the same ("Beef" and "beef!") would otherwise
      // silently collapse into one.
      while (seen.has(id)) id = `${id}-2`;
      seen.add(id);
      return { id, label, surchargeCents: prior?.surchargeCents ?? 0 };
    });
}

/** The round trip: options back into the comma-separated box. */
export function formatOptions(options: PriceOption[] | undefined): string {
  return (options ?? []).map((o) => o.label).join(", ");
}
