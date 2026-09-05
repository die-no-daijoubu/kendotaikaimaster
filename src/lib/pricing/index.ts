
/**
 * What a registration costs.
 *
 * Pure, and the only place a total is ever computed. The server recalculates
 * from this on every payment; a browser that posts an amount is ignored. That
 * is not paranoia about attackers so much as about staleness — a form left
 * open across the registration deadline would otherwise pay yesterday's price.
 */

export {
  ZEROED_BECAUSE,
  priceCart,
  resolvedDayChoices,
} from "./cart";
export {
  MANUAL_METHOD_LABEL,
  centsToDollars,
  estimatePaymentFee,
  formatCents,
  formatOptions,
  manualPaymentFee,
  parseDollars,
  parseOptions,
  takings,
} from "./money";
export type {
  PaymentSummary,
  Takings,
} from "./money";
export {
  dayItemsFor,
  defaultDayItem,
  feeWaiverReason,
  isFeeWaived,
  shinsaFeeFor,
  unitPrice,
} from "./waiver";
export type {
  PricedCart,
  PricingGate,
  PricingInput,
  PricingLatitude,
  WaiverIdentity,
} from "./waiver";
