import { qualifiesForYouthPrice } from "@/lib/eligibility";
import type { AgeAnswer, MealSelection, PriceItem } from "@/types";

/**
 * Turning "the family wants three Saturday dinners" into meals on people.
 *
 * Pure, and it exists because of one arithmetic fact with a price attached:
 * **`unitPrice(item, age)` reads the youth rate off the person the meal is
 * attached to.** Saturday dinner is $40 adult and $25 youth, so three dinners
 * hung on one adult are billed at 3 × $40 — silently overcharging every family
 * with children, on a line nobody re-reads.
 *
 * The registration form asks for food once for the whole party,
 * which is what a paper form does and what an organizer asked for. That
 * framing is a presentation choice; this module is what keeps it from being a
 * pricing choice as well. Nothing below the form changes — `Registration.meals`
 * keeps its shape exactly, and every portion still hangs on some participant's
 * own `MealSelection`. What changes is *which* participant, and it is decided
 * here rather than by "the first one".
 *
 * Two rules do the work, and the second one is the less obvious:
 *
 *  1. **A band's portions go to people in that band.** Youth portions to youth
 *     participants, adult to adult. This is the overcharge above.
 *  2. **A chargeable person is preferred to a waived one.** A 7 Dan is a guest
 *     of the tournament and `priceCart` zeroes their meals too, so a dinner
 *     parked on a waived sensei is a dinner nobody pays for. That is the same
 *     bug with the sign reversed, and it is the one the plan did not name.
 *
 * Both are checked by `verify:pricing`, which prices real carts through
 * `priceCart` rather than asserting on the allocation alone — the allocation is
 * only interesting because of what it costs.
 */

/** A band a price item can charge at. `"all"` is an item with no youth rate. */
export type MealBand = "youth" | "adult" | "all";

/** Enough of a participant to decide which portions may hang on them. */
export interface MealCandidate {
  /** Position in the party. Ties break on it, so allocation is deterministic. */
  index: number;
  age?: AgeAnswer;
  /** The days this person is attending — a meal for a day they are not */
  dayIds: readonly string[];
  /** Whether `priceCart` will zero their lines. See rule 2 above. */
  feeWaived: boolean;
}

/**
 * One line of the party's order: an item, optionally a named choice, a band,
 * and how many.
 *
 * A `(priceItemId, optionId, band)` triple, which is exactly the granularity
 * `/admin/meals` already aggregates at — see `mealKey` in `lib/meals.ts`. The
 * food screen draws one quantity box per triple, the way a paper form draws
 * "Adult [qty] $40.00" beside "Child (12 and under) [qty] $25.00".
 */
export interface PartyMealOrder {
  priceItemId: string;
  optionId?: string;
  band: MealBand;
  quantity: number;
}

/** Which band this participant falls in for this item. */
export function bandOf(item: PriceItem, age: AgeAnswer | undefined): MealBand {
  if (item.youthAmountCents == null || item.youthMaxAge == null) return "all";
  return qualifiesForYouthPrice(age, item.youthMaxAge) ? "youth" : "adult";
}

/** Whether an item has a youth rate at all, and so asks two quantities. */
export function hasYouthBand(item: PriceItem): boolean {
  return item.youthAmountCents != null && item.youthMaxAge != null;
}

/**
 * The bands this party can actually be charged at, for this item.
 *
 * **Only bands somebody in the party belongs to**, which is the organizer's
 * decision of 2026-08-27 and the only answer that cannot take the wrong money.
 * A portion in a band nobody occupies has nowhere correct to hang: put it on an
 * adult and a child's $25 dinner is billed at $40; put it on a child and an
 * adult's $40 dinner is billed at $25. The form therefore does not offer it,
 * and a spectator's meal is a note to the organizers — judged rare enough not
 * to design around, and recoverable at the desk, which prices with latitude.
 *
 * Returns `["all"]` for an item with no youth rate, provided anybody is
 * attending a day it covers, and `[]` when nobody is.
 */
export function bandsAvailable(
  item: PriceItem,
  people: readonly MealCandidate[]
): MealBand[] {
  const attending = people.filter((p) => item.dayIds.some((d) => p.dayIds.includes(d)));
  if (!attending.length) return [];
  if (!hasYouthBand(item)) return ["all"];

  const bands = new Set(attending.map((p) => bandOf(item, p.age)));
  // Adult before youth: the order a paper form prints them, and the order a
  // parent reads them in.
  return (["adult", "youth"] as const).filter((b) => bands.has(b));
}

/**
 * Who may carry a portion of this item in this band, best first.
 *
 * Attending a day the item covers is a hard filter rather than a preference:
 * `priceCart` refuses a meal for a day somebody is not attending
 * (`meal-day-not-attended`), so parking a Saturday dinner on a Sunday-only
 * parent does not merely mis-price it — it drops it, and the caterer is a
 * dinner short.
 */
export function candidatesFor(
  item: PriceItem,
  band: MealBand,
  people: readonly MealCandidate[]
): MealCandidate[] {
  return people
    .filter((p) => item.dayIds.some((d) => p.dayIds.includes(d)))
    .filter((p) => bandOf(item, p.age) === band)
    .sort((a, b) => Number(a.feeWaived) - Number(b.feeWaived) || a.index - b.index);
}

/**
 * The party's order, spread across the people who can carry it.
 *
 * **One portion each, in candidate order, then the remainder on the first.**
 * The one-each pass is what makes the common family correct without anybody
 * having to say who is eating what: three dinners across three eaters land one
 * apiece, each priced at that person's own band and honouring that person's own
 * waiver. The remainder is the honest home for extras — a spectator's plate
 * bought alongside your own — and it goes to the first candidate, who is the
 * first person in the party who will actually be charged for it.
 *
 * An order with no candidate is **dropped**. The screen never offers one (see
 * `bandsAvailable`), so this is the case where the party changed underneath a
 * quantity that was already typed — a day unticked, a child removed. Dropping
 * is right: the alternative is charging somebody for a meal the form has
 * stopped showing them.
 *
 * Returned as one `MealSelection[]` per person, indexed the same way the party
 * was handed in, so the caller can splice it straight into their drafts.
 */
export function allocateMeals(
  orders: readonly PartyMealOrder[],
  items: readonly PriceItem[],
  people: readonly MealCandidate[]
): MealSelection[][] {
  const byIndex = new Map(people.map((p, i) => [p.index, i]));
  const out: MealSelection[][] = people.map(() => []);
  const itemById = new Map(items.map((i) => [i.id, i]));

  for (const order of orders) {
    const quantity = Math.floor(order.quantity || 0);
    if (quantity <= 0) continue;

    const item = itemById.get(order.priceItemId);
    if (!item || !item.active || item.kind !== "meal") continue;

    const candidates = candidatesFor(item, order.band, people);
    if (!candidates.length) continue;

    // One each, then the rest on the first. `share` is at least 1 for everybody
    // who gets a turn, so nobody is handed a zero-quantity selection — the
    // schema's `quantity` minimum is 1 and a zero would be refused rather than
    // ignored.
    const turns = Math.min(quantity, candidates.length);
    for (let i = 0; i < turns; i += 1) {
      const share = i === 0 ? quantity - (turns - 1) : 1;
      const slot = byIndex.get(candidates[i].index);
      if (slot == null) continue;
      out[slot].push({
        priceItemId: item.id,
        ...(order.optionId ? { optionId: order.optionId } : {}),
        quantity: share,
      });
    }
  }

  return out;
}

/**
 * What the party actually ordered, after the drops above.
 *
 * The food screen shows this back rather than echoing the boxes, so a quantity
 * that no longer has anywhere to go is visibly gone instead of silently
 * ignored. Same triples, summed over people.
 */
export function orderedPortions(
  allocated: readonly MealSelection[][]
): { priceItemId: string; optionId?: string; quantity: number }[] {
  const totals = new Map<string, { priceItemId: string; optionId?: string; quantity: number }>();
  for (const person of allocated) {
    for (const meal of person) {
      const key = `${meal.priceItemId}:${meal.optionId ?? ""}`;
      const found = totals.get(key);
      if (found) found.quantity += meal.quantity;
      else
        totals.set(key, {
          priceItemId: meal.priceItemId,
          ...(meal.optionId ? { optionId: meal.optionId } : {}),
          quantity: meal.quantity,
        });
    }
  }
  return [...totals.values()];
}
