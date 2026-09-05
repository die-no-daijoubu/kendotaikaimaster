import { RANK_VALUE } from "@/types";
import type {
  Cents,
  DateString,
  EventDay,
  PriceItem,
  Pricing,
  RankValue,
  RegistrationWindow,
} from "@/types";

/**
 * What the public page is allowed to say about money.
 *
 * The landing page has never carried a price, which made it the one page that
 * could not answer the first question anybody brings to it. The rule that
 * makes putting one there safe is that **the page reads the price list and
 * never restates it**: every figure below comes out of `/admin/pricing`, so an
 * organizer changing a number changes the page, and there is no `$110`
 * anywhere in the components that render this.
 *
 * Shaping happens here rather than in the components for two reasons. It is
 * the same reasoning as `lib/venues.ts`: the decisions — what is on sale, in
 * what order, and what the fee waiver is willing to admit in public — are
 * domain decisions with consequences, and a decision made inside a `.tsx` file
 * cannot be checked without a browser. `verify:pricing` checks these.
 *
 * Pure: no Firestore, no React, and **no money formatting**. Cents come out as
 * cents and are formatted at the edge by `formatCents`.
 */

/** One sellable thing, with the days it covers already resolved. */
export interface PublicPriceItem {
  item: PriceItem;
  /** The event days it covers, in the weekend's own order. Bundles list several. */
  days: EventDay[];
}

/** A window that charges more than the regular one, and what it will still sell. */
export interface PublicLateFee {
  window: RegistrationWindow;
  perEventCents: Cents;
  /** The days that window still sells, in the weekend's order. */
  days: EventDay[];
  /** True when it sells fewer days than the weekend has — "seminar only". */
  partial: boolean;
}

/**
 * The waiver, narrowed to what may be printed.
 *
 * **`guests` is deliberately not on this type.** A named exemption is a list of
 * people the tournament is not charging, by name, and publishing it is both a
 * privacy failure and an invitation. Narrowing here rather than guarding in the
 * component is what makes that structural: there is no field to leak.
 */
export interface PublicFeeWaiver {
  minRankValue: RankValue;
  /** The lower bar for shogo holders, when a year sets one. */
  titledMinRankValue?: RankValue;
  /** Absent on the rule means yes — see `FeeWaiverRule.includesMeals`. */
  includesMeals: boolean;
  /** An organizer's own wording, when they have written any. */
  note?: string;
}

export interface PublicPriceList {
  /** Bundles and single days, in the organizer's order. */
  tuition: PublicPriceItem[];
  /** Meals, in the organizer's order. */
  meals: PublicPriceItem[];
  /**
   * The promotion exam's fees, one per grade, cheapest grade first.
   *
   * Printed because a candidate decides whether to enter on the strength of
   * it, and the figure differs by grade far more than anything else on the
   * page — a federation might charge $30 for a youth kyu and $80 for 4 Dan. Empty where the
   * event examines nothing, and the section then does not render.
   */
  shinsa: PublicPriceItem[];
  /** Windows that add a per-day fee, earliest first. */
  lateFees: PublicLateFee[];
  /**
   * The last date meals can be ordered, when a later window stops selling them.
   *
   * Null when nothing changes — if every window takes meal orders, "meals close
   * on the 31st" is not true and saying it would cost somebody their bento.
   */
  mealsCloseAfter: DateString | null;
  waiver: PublicFeeWaiver | null;
  /** Nothing is on sale, so the section does not render at all. */
  isEmpty: boolean;
}

/** The organizer's order, with a stable tie-break — see `dayItemsFor`. */
function byOrder(a: PriceItem, b: PriceItem) {
  return a.order - b.order || a.id.localeCompare(b.id);
}

export function publicPriceList(
  pricing: Pricing | null | undefined,
  days: EventDay[],
  windows: RegistrationWindow[]
): PublicPriceList {
  const items = pricing?.items ?? [];

  const resolve = (item: PriceItem): PublicPriceItem => ({
    item,
    // Ordered by the weekend rather than by `dayIds`, which is typed in on the
    // Prices screen and carries no promise of being chronological.
    days: days.filter((d) => item.dayIds.includes(d.id)),
  });

  // **Inactive items are last year's menu and are not on sale.** The same rule
  // `venuesWithUses` follows, for the same reason: an item switched off is
  // kept so its history reads, not so it can be advertised.
  const onSale = items.filter((i) => i.active);

  // `kind: "other"` is not printed, and that is not an oversight. `priceCart`
  // sells `event-day`, `bundle` and `meal` and nothing else, so an "other"
  // item cannot be bought — advertising one would be offering something the
  // checkout will refuse.
  const tuition = onSale
    .filter((i) => i.kind === "bundle" || i.kind === "event-day")
    .sort(byOrder)
    .map(resolve);

  const meals = onSale
    .filter((i) => i.kind === "meal")
    .sort(byOrder)
    .map(resolve);

  /*
   * By grade, not by the organizer's order.
   *
   * Every other list on this page is in the order somebody arranged on the
   * Prices screen, because there is no natural one. An exam fee has one: the
   * grades climb, and a candidate looks for their own by running down that
   * ladder. Sorting by `order` here would let a drag on an unrelated screen
   * shuffle 3 Dan above 1 Dan.
   */
  const shinsa = onSale
    .filter((i) => i.kind === "shinsa" && i.shinsaGrade)
    .sort((a, b) => RANK_VALUE[a.shinsaGrade!] - RANK_VALUE[b.shinsaGrade!])
    .map(resolve);

  const sorted = [...windows].sort((a, b) => a.opensAt.localeCompare(b.opensAt));

  const lateFees: PublicLateFee[] = sorted
    .filter((w) => w.lateFeePerEvent > 0)
    .map((w) => {
      const sells = days.filter((d) => w.allowedDayIds.includes(d.id));
      return {
        window: w,
        perEventCents: w.lateFeePerEvent,
        days: sells,
        partial: days.length > 0 && sells.length < days.length,
      };
    });

  return {
    tuition,
    meals,
    shinsa,
    lateFees,
    mealsCloseAfter: mealsCloseAfter(sorted, meals.length > 0),
    waiver: publicFeeWaiver(pricing),
    // An event selling nothing but exam fees is a real, if odd, shape — an
    // external shinsa hosted alongside somebody else's weekend — and the
    // section should render for it rather than claiming there are no prices.
    isEmpty: tuition.length === 0 && meals.length === 0 && shinsa.length === 0,
  };
}

/**
 * When meal orders stop, said only when they actually stop.
 *
 * Catering is ordered from the head count at the deadline, so the late and
 * at-the-door windows switch meals off. That is worth printing — but only
 * where it is a change: a year whose every window takes meal orders has no
 * meal deadline, and a page that invents one has told somebody they cannot
 * order the thing they can.
 */
function mealsCloseAfter(sorted: RegistrationWindow[], hasMeals: boolean): DateString | null {
  if (!hasMeals) return null;

  const withMeals = sorted.filter((w) => w.mealsEnabled);
  if (!withMeals.length) return null;

  const last = withMeals[withMeals.length - 1];
  // Only a change. If nothing opens after the last catered window with meals
  // switched off, orders close when registration itself closes and the
  // Registering section already says when that is.
  const stops = sorted.some((w) => !w.mealsEnabled && w.opensAt > last.closesAt);
  return stops ? last.closesAt : null;
}

/**
 * The waiver as a public sentence's worth of facts, or null.
 *
 * Null when the year has no waiver configured or has switched it off — 2026
 * carried `feeWaiver: null` for a month, and a page that says "senior grades
 * are not charged" while `isFeeWaived` returns false for everybody is a page
 * that will be quoted back to an organizer at the desk.
 */
function publicFeeWaiver(pricing: Pricing | null | undefined): PublicFeeWaiver | null {
  const rule = pricing?.feeWaiver;
  if (!rule?.enabled) return null;

  return {
    minRankValue: rule.minRankValue,
    ...(rule.titledMinRankValue != null ? { titledMinRankValue: rule.titledMinRankValue } : {}),
    includesMeals: rule.includesMeals !== false,
    ...(rule.note ? { note: rule.note } : {}),
  };
}
