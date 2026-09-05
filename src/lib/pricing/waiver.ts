/**
 * Who pays, who is a guest, and the unit price of a day.
 *
 * Split out of `pricing.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { qualifiesForYouthPrice } from "@/lib/eligibility";
import { emailKey, fullNameKey, nameKey } from "@/lib/names";
import { RANK_VALUE, type AgeAnswer, type Cents, type DateString, type DaySelection, type FeeWaiverRule, type LineItem, type MealSelection, type ParticipationType, type PriceItem, type Pricing, type Rank, type RankGrade, type RegistrationWindow, type WaiverReason } from "@/types";

/**
 * Why something was not priced — the machine-readable half of a refusal.
 *
 * The sentence is for the person reading the screen; this is for the code
 * deciding whether anybody may waive it. Matching on the wording is how a
 * reworded sentence silently changes who is allowed to do what, which is the
 * same reasoning as `EditResult.overridable`.
 */
export type PricingGate =
  /** Nothing is open on the date this was priced at. Nobody waives this. */
  | "no-window"
  /** A day this window's `allowedDayIds` omits. */
  | "day-off-sale"
  /** A meal after this window's catering closed. */
  | "meals-after-catering"
  /** A meal for a day they are not attending. */
  | "meal-day-not-attended"
  /**
   * Allowed through, and *still* nothing to charge for it — the price list has
   * no active item covering that day. **No latitude lifts this one**, because
   * the thing it prevents is not a rule being bent but a free entry nobody
   * decided to give away.
   */
  | "no-price"
  /**
   * A `dayChoices` entry naming something this price list will not sell for
   * that day — an item that is inactive, is not an `event-day`, does not cover
   * the day, or does not exist.
   *
   * **Refused rather than defaulted**, and no latitude lifts it. Quietly
   * falling back to the day's default item would produce a plausible total for
   * a cart nobody asked for: somebody who chose the afternoon would be billed
   * the full day, and the receipt would look entirely normal.
   */
  | "day-choice-unknown";

/**
 * Availability rules an organizer may set aside, and nothing else.
 *
 * Every gate here is *availability*: whether this window would sell the thing
 * today. None of them touches a price. Anything let through is charged at the
 * same list price as if it had been bought on time, appears in `allowed` so the
 * exception can be recorded verbatim, and is refused all over again as
 * `"no-price"` if it turns out there is no figure to charge.
 *
 * Who gets which is not decided here — see `deskLatitude` in
 * `lib/registration-changes.ts`, which is the one statement of that policy.
 */
export interface PricingLatitude {
  /** Sell a day this window does not list. */
  daysOffSale?: boolean;
  /** Sell a meal after catering closed. */
  mealsAfterCatering?: boolean;
  /** Sell a meal for a day they are not attending — the spectator's lunch. */
  mealsWithoutTheDay?: boolean;
}

export interface PricingInput {
  pricing: Pricing;
  windows: RegistrationWindow[];
  /** Today, or the date an admin is backdating an at-the-door entry to. */
  date: DateString;
  dayIds: string[];
  /**
   * Which product was bought for a day that sells more than one. Absent for a
   * day takes that day's default — see `defaultDayItem`.
   */
  dayChoices?: DaySelection[];
  meals: MealSelection[];
  age?: AgeAnswer;
  rank?: Rank;
  /** Name and address, so a guest comped by name is recognised. */
  identity?: WaiverIdentity;
  /** Availability rules the caller is permitted to set aside. Default: none. */
  latitude?: PricingLatitude;
  /** What they are here to do. Absent means competing. */
  participation?: ParticipationType;
  /**
   * The days the divisions run on — `competitionDayIds(settings.days)`.
   *
   * Deliberately a list of ids rather than the days themselves. `priceCart` has
   * never been handed `settings.days`, which is what keeps `dayLabel` naming a
   * day the way the *price list* calls it; passing the whole array would put a
   * second source of day names one line away. Absent means no day is a
   * competition day, which prices a non-competitor exactly like a competitor —
   * the safe direction, since it charges rather than gives away.
   */
  competitionDayIds?: readonly string[];
  /**
   * Sitting the promotion exam, reduced to the two facts that move the total.
   *
   * The grade decides which fee item applies; federation membership decides
   * whether the surcharge is added. Everything else a candidate answers —
   * their rank date, where it was granted, whether this is a kata retest —
   * costs nothing and is not passed here, for the same reason
   * `competitionDayIds` is a list of ids rather than the days themselves.
   *
   * Absent means not sitting the exam, which is nearly everybody.
   */
  shinsa?: { testingFor: RankGrade; federationMember: boolean };
}

export interface PricedCart {
  lineItems: LineItem[];
  subtotalCents: Cents;
  feeWaived: boolean;
  /** On what grounds, for the admin view and the audit trail. */
  waiver: WaiverReason;
  windowId: RegistrationWindow["id"] | null;
  /** Things the registrant asked for that this window does not sell. */
  rejected: { label: string; reason: string; gate: PricingGate }[];
  /**
   * Things priced *only* because `latitude` allowed them. Empty without it.
   * These are the sentences an override is recorded against.
   */
  allowed: { label: string; reason: string; gate: PricingGate }[];
}

/** Enough of a registration to decide whether they are a named guest. */
export interface WaiverIdentity {
  email?: string;
  firstName?: string;
  lastName?: string;
}

/**
 * Whether this person is a guest of the tournament, and on what grounds.
 *
 * Three routes in — grade, shogo, or being named — and they are checked in
 * that order so the *reason* reported is the most durable one. Somebody who is
 * 8 Dan and also on the guest list is waived "because rank": the named entry
 * could be deleted next year and nothing about their fee would change.
 *
 * Named matching prefers email, which is exact. It falls back to the full
 * normalised name only when the guest entry carries no address, because an
 * organizer usually has a name months before they have an address — but see
 * `lib/names.ts` for why that fallback is as strict as it is.
 */
export function feeWaiverReason(
  rule: FeeWaiverRule | undefined,
  rank: Rank | undefined,
  identity?: WaiverIdentity
): WaiverReason {
  if (!rule?.enabled) return { waived: false };

  const value = rank ? RANK_VALUE[rank.grade] : undefined;
  if (typeof value === "number") {
    if (value >= rule.minRankValue) return { waived: true, because: "rank" };
    if (rule.titledMinRankValue != null && rank?.title && value >= rule.titledMinRankValue) {
      return { waived: true, because: "shogo" };
    }
  }

  if (identity && rule.guests?.length) {
    const email = emailKey(identity.email);
    const name = fullNameKey(identity.firstName, identity.lastName);

    for (const guest of rule.guests) {
      const guestEmail = emailKey(guest.email);
      if (guestEmail) {
        // An entry with an address is matched on the address and nothing else.
        // Falling through to the name here would let a guest's namesake be
        // comped by an entry that was written precisely to be unambiguous.
        if (email && guestEmail === email) {
          return { waived: true, because: "named", guest, matchedBy: "email" };
        }
        continue;
      }
      if (name && nameKey(guest.name) === name) {
        return { waived: true, because: "named", guest, matchedBy: "name" };
      }
    }
  }

  return { waived: false };
}

/**
 * Senior grades and invited guests are not charged.
 *
 * The boolean form. Callers that need to explain the decision — the admin's
 * view of a cart, an audit entry — should use `feeWaiverReason` instead.
 */
export function isFeeWaived(
  rule: FeeWaiverRule | undefined,
  rank: Rank | undefined,
  identity?: WaiverIdentity
): boolean {
  return feeWaiverReason(rule, rank, identity).waived;
}

/** The price of one item for this participant, honouring any youth rate. */
/**
 * The fee for examining one grade, or `undefined` where nothing prices it.
 *
 * By grade, never by label: an item called "1 Dan test" that says
 * `shinsaGrade: "2-dan"` charges for 2 Dan, and the grade is the thing the
 * schema makes it state. A grade the event examines but has no *active* fee
 * for is a gap the price screen reports rather than a free exam.
 *
 * **One kyu fee covers every kyu grade at or below it**, and that is the fix
 * for a real refusal: the shipped list prices `1-kyu` and labels it "Kyu grades
 * examination", because federations publish one price for the whole kyu ladder
 * and a separate one per dan grade. An exact-match lookup found nothing for a 6
 * Kyu candidate and the form told them *"There is no fee listed for 6 Kyu yet —
 * please write to the organizers"*, which is a dead end in the middle of a
 * registration for a price list that was not actually missing anything.
 * Reported 2026-09-04.
 *
 * The coverage is deliberately one-directional and kyu-only:
 *
 *   - **Exact wins.** An organizer who prices 6 Kyu separately gets 6 Kyu.
 *   - **Kyu falls upward to the nearest kyu fee**, so 6 Kyu finds the 1 Kyu fee
 *     when nothing closer exists. "Nearest" and not "cheapest": with fees at 3
 *     Kyu and 1 Kyu, a 4 Kyu pays the 3 Kyu one.
 *   - **Dan grades stay exact.** Dan fees escalate per grade, so letting a 2
 *     Dan candidate fall upward to a 4 Dan fee would overcharge them by fifty
 *     dollars on the strength of a gap in the list. A missing dan fee is a
 *     half-finished price list and is still reported as one.
 */
export function shinsaFeeFor(
  items: readonly PriceItem[],
  grade: RankGrade
): PriceItem | undefined {
  const byOrder = (a: PriceItem, b: PriceItem) => a.order - b.order || a.id.localeCompare(b.id);
  const fees = items.filter((i) => i.active && i.kind === "shinsa" && i.shinsaGrade != null);

  const exact = fees.filter((i) => i.shinsaGrade === grade).sort(byOrder)[0];
  if (exact) return exact;

  // Dan grades are exact or nothing — see above.
  if (RANK_VALUE[grade] >= 0) return undefined;

  return fees
    .filter((i) => {
      const priced = RANK_VALUE[i.shinsaGrade as RankGrade];
      return priced < 0 && priced >= RANK_VALUE[grade];
    })
    // Nearest above the grade being tested, then an organizer's own order.
    .sort((a, b) =>
      RANK_VALUE[a.shinsaGrade as RankGrade] - RANK_VALUE[b.shinsaGrade as RankGrade] ||
      byOrder(a, b)
    )[0];
}

export function unitPrice(item: PriceItem, age?: AgeAnswer): Cents {
  if (item.youthAmountCents != null && item.youthMaxAge != null) {
    if (qualifiesForYouthPrice(age, item.youthMaxAge)) return item.youthAmountCents;
  }
  return item.amountCents;
}

/**
 * Everything this price list sells for one day, cheapest-listed first.
 *
 * More than one is the case this exists for: one year sold a full Saturday at $50
 * and a Saturday afternoon at $25, one product with two variants, and the app
 * could not say it. Two `event-day` items covering the same day is how it says
 * it now.
 */
export function dayItemsFor(items: readonly PriceItem[], dayId: string): PriceItem[] {
  return items
    .filter((i) => i.active && i.kind === "event-day" && i.dayIds.includes(dayId))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/**
 * What a day costs when nobody said which version of it they wanted.
 *
 * **The lowest `order`.** That field already exists, is editable on the Prices
 * screen, and puts the full day above its own half without inventing a second
 * way to say the same thing. `id` breaks a tie so the answer is never a coin
 * toss — and `verify:pricing` asserts no day has one, because a tie means the
 * price list is ambiguous about what it sells.
 *
 * Nothing stored depends on this being read the same way twice: an import
 * writes an explicit `dayChoices` entry for all 204 registrations, so "absent"
 * only ever covers the moment between a form being filled in and the document
 * being written. That matters because `priceCart` re-runs on every edit, and a
 * default that moved when somebody reordered the Prices list would silently
 * re-price entries that were never touched.
 */
export function defaultDayItem(
  items: readonly PriceItem[],
  dayId: string
): PriceItem | undefined {
  return dayItemsFor(items, dayId)[0];
}

/** One day's purchase, resolved. */
interface ResolvedDay {
  dayId: string;
  item: PriceItem;
  /** False when a `dayChoices` entry picked something other than the default. */
  isDefault: boolean;
  /** False when they are not charged for a day of this kind — see `chargedForDay`. */
  charged: boolean;
}

/**
 * Which product each selected day is being bought at, and what it costs.
 *
 * Two rules beyond "look the day up", and both exist because a day may now sell
 * more than one thing:
 *
 *  1. **One item per day.** Charging every active item that touches a selected
 *     day — which is what this did while every day sold exactly one — bills a
 *     half-day Saturday at $75, full *and* half. That total is not obviously
 *     wrong on a screen, which is why it is the assertion `verify:pricing`
 *     leads with.
 *  2. **A bundle is every day at its default.** "All three days" is three full
 *     days; it has no way to express a variant inside one. On today's numbers
 *     the rule never bites — $20 + $25 + $50 already beats the $100 bundle —
 *     but if the figures ever crossed, somebody who asked for half a Saturday
 *     would be handed a receipt reading "All three days" and a full day they
 *     did not ask to pay for. A bundle covering a day they are not charged for
 *     is out on the same reasoning: it is one price, and part of it cannot be
 *     zeroed.
 *
 * Otherwise unchanged: a bundle covering every selected day replaces the day
 * passes when it is cheaper, because a registrant who ticks all three days
 * plainly means to pay the lower figure rather than to be penalised for using
 * checkboxes.
 */
export function chooseDayItems(
  items: PriceItem[],
  dayIds: string[],
  age: AgeAnswer | undefined,
  context: {
    dayChoices?: DaySelection[];
    isCharged: (dayId: string) => boolean;
  }
): { days: ResolvedDay[]; bundle: PriceItem | null; unknown: DaySelection[] } {
  const selected = new Set(dayIds);
  const unknown: DaySelection[] = [];
  const days: ResolvedDay[] = [];

  for (const dayId of dayIds) {
    const options = dayItemsFor(items, dayId);
    if (!options.length) continue; // Nothing sells it: the `no-price` refusal.

    const wanted = context.dayChoices?.find((c) => c.dayId === dayId)?.priceItemId;
    let item = options[0];
    let isDefault = true;

    if (wanted && wanted !== options[0].id) {
      const chosen = options.find((i) => i.id === wanted);
      if (!chosen) {
        unknown.push({ dayId, priceItemId: wanted });
        continue;
      }
      item = chosen;
      isDefault = false;
    }

    days.push({ dayId, item, isDefault, charged: context.isCharged(dayId) });
  }

  // An `event-day` item covering several days would otherwise be charged once
  // per day it covers. Unusual, and silently expensive.
  const seen = new Set<string>();
  const unique = days.filter((d) => !seen.has(d.item.id) && seen.add(d.item.id));

  const allDefault = unique.every((d) => d.isDefault);
  const bundles = allDefault
    ? items.filter(
        (i) =>
          i.active &&
          i.kind === "bundle" &&
          i.dayIds.length > 0 &&
          i.dayIds.every((d) => selected.has(d) && context.isCharged(d))
      )
    : [];

  if (!bundles.length) return { days: unique, bundle: null, unknown };

  // Best bundle = the one covering the most days; ties broken by price.
  const bundle = bundles.sort(
    (a, b) => b.dayIds.length - a.dayIds.length || unitPrice(a, age) - unitPrice(b, age)
  )[0];

  const covered = new Set(bundle.dayIds);
  const remainder = unique.filter((d) => !d.item.dayIds.every((x) => covered.has(x)));

  const bundled =
    unitPrice(bundle, age) + remainder.reduce((sum, d) => sum + unitPrice(d.item, age), 0);
  const separate = unique.reduce((sum, d) => sum + unitPrice(d.item, age), 0);

  return bundled <= separate
    ? { days: remainder, bundle, unknown }
    : { days: unique, bundle: null, unknown };
}
