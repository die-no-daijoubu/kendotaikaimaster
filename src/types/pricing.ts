/**
 * What things cost, who is comped, and what was actually charged.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { Cents, IsoTimestamp } from "./primitives";
import type { RankGrade, RankValue } from "./ranks";

export interface PriceOption {
  id: string;
  label: string;
  /** Added to the item's base price. Usually 0 — meal choices rarely differ. */
  surchargeCents: Cents;
}

/**
 * `"shinsa"` is a fee for sitting one grade's promotion exam.
 *
 * A kind of its own rather than an `"other"` with a convention attached,
 * because three things treat it differently and each would otherwise need to
 * recognise it by name: the late fee skips it, the public price list prints it
 * under the exam rather than under the day, and `shinsaFeeFor` finds it by the
 * grade it examines. There is no such thing as *the* shinsa fee — a federation charges
 * $70 for a 3 Dan test and another event charges $40 for the same
 * event — so one item per grade is the only shape that is right anywhere.
 */
export type PriceItemKind = "event-day" | "bundle" | "meal" | "other" | "shinsa";

export interface PriceItem {
  id: string;
  label: string;
  kind: PriceItemKind;
  amountCents: Cents;
  /** Which day this belongs to. Bundles list several. */
  dayIds: string[];
  /**
   * Where it is served, when that is not the day's own venue.
   *
   * Dinner is the case this exists for: one year competed at Northgate and ate
   * somewhere else entirely, and "Saturday dinner" on a receipt with no address
   * is a hundred people asking one organizer the same question. Absent means
   * the venue of the day it belongs to, which is right for every lunch.
   */
  venueId?: string;
  /**
   * When it is served, local wall-clock `"HH:MM"`. Meals only.
   *
   * On the receipt and the schedule, because "Saturday dinner" with a price and
   * no time is the question every registrant asks next. Optional: lunch is
   * usually "whenever the break is", and inventing 12:30 to fill the box is
   * worse than leaving it blank.
   */
  servedAt?: string;
  /** Meal choices: "Grilled Chicken" / "Grilled Beef" / "I'll bring my own". */
  options?: PriceOption[];
  /**
   * Some items are priced by age — a Saturday dinner at $40 adult,
   * $25 for children 12 and under. `youthMaxAge` is the inclusive cutoff.
   *
   * This is also what the youth/adult kyu split in a shinsa fee is: a federation
   * charges $30 for a youth kyu and $40 for an adult one, which is the same
   * question the dinner asks and needs no switch of its own.
   */
  youthAmountCents?: Cents;
  youthMaxAge?: number;
  /**
   * The grade this fee examines. `kind: "shinsa"` only.
   *
   * The grade, not the ordinal: an exam fee is published against "1 Dan", and
   * `ShinsaGradeRule.grade` names it the same way. One item per grade the event
   * examines; a grade with no item is a grade with no fee, which the price
   * screen reports rather than silently charging zero for.
   */
  shinsaGrade?: RankGrade;
  /**
   * Added when the candidate is not a member of the hosting federation.
   *
   * `kind: "shinsa"` only, and optional — an event that does not charge
   * non-members simply leaves it out. Absent and zero mean the same thing here,
   * which is the one place in this file where they do: there is no difference
   * between "no surcharge" and "a surcharge of nothing".
   */
  nonMemberSurchargeCents?: Cents;
  active: boolean;
  order: number;
}

/**
 * Somebody the tournament comps by name rather than by grade.
 *
 * A threshold cannot express "we invited her to teach and she is 5 Dan". This
 * can, and it is the case that actually recurs: guest sensei, the Consul
 * General, anyone on the officials list who is also stepping onto the floor.
 *
 * `email` is the only *reliable* key — kendo rosters are full of shared
 * surnames, and comping the wrong K. Oda is both a revenue loss and unfair to
 * the one who paid. Name matching exists because an organizer inviting a guest
 * often has a name months before an address, but it is exact-full-name only
 * and never fuzzy.
 */
export interface WaivedGuest {
  id: string;
  name: string;
  /** Preferred. Matched case-insensitively against the registration's email. */
  email?: string;
  /** Why this person is a guest — read by whoever inherits this next year. */
  note?: string;
}

/**
 * Who the tournament treats as a guest and does not charge.
 *
 * Three independent ways in, any of which is enough:
 *
 *   1. **Grade.** `minRankValue` and above, whatever title they hold. **For
 *      2026 this is 7 Dan, full stop** — a 6 Dan pays.
 *   2. **Shogo.** An optional lower bar for Renshi/Kyoshi/Hanshi. Unset for
 *      2026; an earlier year set it to 6 Dan, and setting it again reinstates that
 *      exactly.
 *   3. **By name.** `guests`, for the people no threshold describes.
 *
 * A waiver clears entry fees, and — unless `includesMeals` is switched off —
 * meals as well. See that field: it was the other way round until an organizer
 * corrected it.
 */
export interface FeeWaiverRule {
  enabled: boolean;
  /**
   * Whether the waiver covers food too. **Absent means yes.**
   *
   * This read the other way for most of the app's life, on the reasoning that
   * somebody eating a bento still costs the tournament a bento — and on the
   * observation that eight waived registrations all totalled $0.00. That
   * second part was a misreading: those sensei had ordered no food at all, so
   * the data was silent on the question rather than answering it. An organizer
   * settled it: an invited guest is not handed a lunch bill.
   *
   * A flag rather than a hard rule because the waiver is a per-year decision
   * like everything else about it — a tournament comping a local volunteer's
   * entry need not also be buying dinner.
   */
  includesMeals?: boolean;
  /** Waived at or above this grade regardless of title. 2026: 7 Dan. */
  minRankValue: RankValue;
  /**
   * Optional second, lower threshold that applies only to shogo holders.
   * Unset for 2026 — see above. Setting it to 6 Dan reinstates the old rule.
   */
  titledMinRankValue?: RankValue;
  /** Named exemptions, applied whatever the grade. */
  guests?: WaivedGuest[];
  note?: string;
}

/**
 * Why a fee was waived — or why it was not.
 *
 * Carried rather than reduced to a boolean because "this sensei was not
 * charged" is a question an organizer asks in April about a cart built in
 * February, and "because someone typed their name into Configuration" is a
 * different answer from "because they are 8 Dan".
 */
export type WaiverReason =
  | { waived: false }
  | { waived: true; because: "rank" }
  | { waived: true; because: "shogo" }
  | { waived: true; because: "named"; guest: WaivedGuest; matchedBy: "email" | "name" };

/**
 * What the payment processor charges, for working out what was actually
 * received.
 *
 * Only ever an **estimate**. A live PayPal capture reports its own fee and that
 * figure wins; this is for imported history and manually recorded payments,
 * where the real number was never written down. Per year, because rates change
 * and because a year's accounts should be reckoned at the rate that applied to
 * it rather than at today's.
 *
 * Both parts matter. The flat fee is charged per transaction, so a year of many
 * small carts costs proportionally more than the percentage alone suggests.
 */
export interface PaymentFeeRate {
  /** Basis points. 349 is 3.49%. */
  percentBps: number;
  /** Charged once per transaction. */
  fixedCents: Cents;
  note?: string;
}

export interface Pricing {
  year: string;
  currency: "USD";
  items: PriceItem[];
  feeWaiver: FeeWaiverRule;
  /** Absent means fees are not estimated and net is simply not reported. */
  paymentFeeEstimate?: PaymentFeeRate;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Dojos
// ─────────────────────────────────────────────────────────────────────────────
