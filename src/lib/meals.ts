import { qualifiesForYouthPrice } from "@/lib/eligibility";
import { isLive } from "@/lib/participation";
import {
  RANK_VALUE,
  type AgeAnswer,
  type LineItem,
  type MealSelection,
  type PriceItem,
  type Rank,
  type RankValue,
  type RegistrationStatus,
} from "@/types";

/**
 * Summing what has been ordered, for whoever runs catering.
 *
 * Every registration carries `meals: MealSelection[]` and nothing had ever
 * summed them before this — the caterer's number came from a hand-built
 * spreadsheet, not the app. This is the aggregation, and it is pure: no
 * Firestore, no React, so `npm run verify:meals` checks it against the real
 * printed sheet without a server, and `/admin/meals`, `/print/meals`, the
 * dashboard and roster portal all read the same answer.
 *
 * Three things had to be got right, and the first two turn out to have the
 * same fix.
 *
 * **Head count and portion count are different numbers.** `MealSelection`
 * carries a `quantity`, and a person can also hold two entries for the same
 * item — one beef, one salmon, the real case in a Sunday lunch sheet.
 * So every total here is three numbers, not one: `headCount` (people),
 * `portionCount` (`quantity` summed), and `revenueCents`. A caterer plating
 * Sunday lunch wants the portion count; an organizer checking who is fed at
 * all wants the head count; nobody wants them silently conflated.
 *
 * **Revenue is read off `registration.lineItems`, never recomputed.** Two
 * things can make one person's meal cost a different amount from another's:
 * age-tiered pricing (a Saturday dinner at $40 adult, $25 for children
 * 12 and under) and the fee waiver, which covers meals unless
 * `FeeWaiverRule.includesMeals` is switched off — a rule that was itself
 * wrong once and corrected by an organizer (see `lib/pricing.ts`). Both are
 * already resolved, per person, in `lineItems[].amountCents` at the moment
 * `priceCart` ran. Recomputing from today's price list and today's waiver
 * setting would silently disagree with what somebody actually paid the
 * moment either is next reconfigured. So a waived sensei needs **no special
 * case** for *money*: they carry a real `lineItems` entry reading
 * `amountCents: 0` for that meal, which is exactly "count for catering, not
 * for revenue" — the requirement falls out of reading the right field rather
 * than being coded for.
 *
 * **The sensei table is an accounting split, not a heading.** This is the part
 * that changed, and it changed because an organizer's numbers and this app's
 * disagreed by exactly the guest sensei. A paper process kept three books:
 * each dojo's sheet counted **club members only**, a `sensei_lunches` tab
 * counted the guest sensei, and the grand total was both. The organizer's *"28
 * beef and 23 chicken for Saturday lunch"* is the dojo sheets' 25 and 20 plus
 * the sensei tab's 3 and 3. Sunday's printed 141 against the per-person rows'
 * 148 is the same thing seven times over — seven of the twenty-four `Sun
 * Lunch` dojo blocks carry a hand-typed `=sum(...)-1`, always against a row
 * reading *"(lunch @ sensei tbl)"* Measured against the real workbook, not
 * assumed.
 *
 * Until now this file kept **one** book: a guest sensei was an ordinary
 * registration counted once inside their dojo, which made the grand total
 * right and every per-dojo figure run high. Both are now produced, and the
 * invariant is the point rather than the presentation:
 *
 *     byDojo + senseiTable === the overall totals, per item and per option
 *
 * `verify:meals` asserts that, and asserts it against Clearwater Kendo Dojo's real
 * twenty-five rows: 10 / 9 / **12 = 31** overall, 10 / 9 / 11 = **30** in the
 * dojo block and one salmon at the sensei table, which is `Lunch_Sun`'s
 * printed total reproduced by the model rather than by deleting a row.
 *
 * Who sits there is `sitsAtSenseiTable` below — 7 Dan and above by default,
 * with a per-registration override, because "special guest" is not a grade.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Who eats at the sensei table
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The grade that seats somebody at the sensei table by default.
 *
 * **Deliberately its own constant rather than `FeeWaiverRule.minRankValue`,
 * even though both read 7 Dan for 2026.** Being a guest of the tournament and
 * being seated at the top table are two decisions that happen to agree this
 * year: a comped local volunteer is waived and eats with their club, and a
 * visiting sensei who insists on paying still sits at the sensei table. Tying
 * the seating plan to the fee rule would mean an organizer lowering the
 * waiver to 6 Dan silently re-caters two tables.
 */
export const SENSEI_TABLE_RANK_VALUE: RankValue = RANK_VALUE["7-dan"];

/**
 * Why somebody is, or is not, at the sensei table.
 *
 * The override is a plain boolean on the registration rather than a named
 * list on the year, and that is the one design decision worth defending here.
 * `FeeWaiverRule.guests` — the existing named-guest mechanism — was the
 * obvious candidate and is the wrong key twice over: it is a *money* list
 * edited on Configuration, so moving one person's bento would mean editing
 * the fee rule, and it cannot express the opposite move at all. The organizer
 * asked for both directions from the meals screen ("we might move some non 7
 * Dan people (special guests) from dojo to sensei table"), and a per-person
 * flag is reversible, auditable against that person, and cannot change what
 * anybody is charged.
 *
 * `atSenseiTable === false` is therefore meaningful and is **not** the same
 * as the field being absent: it is an organizer saying an 8 Dan eats with
 * their club, which is a thing that happens when a club brings its own head
 * sensei and sits together.
 */
export type SenseiSeat =
  | { at: true; because: "rank" }
  | { at: true; because: "moved-in" }
  | { at: false; because: "rank" }
  | { at: false; because: "moved-out" };

export function senseiSeat(r: { rank?: Rank; atSenseiTable?: boolean }): SenseiSeat {
  const value = r.rank ? RANK_VALUE[r.rank.grade] : undefined;
  const bySeniority = typeof value === "number" && value >= SENSEI_TABLE_RANK_VALUE;

  if (r.atSenseiTable === true) return { at: true, because: bySeniority ? "rank" : "moved-in" };
  if (r.atSenseiTable === false) return { at: false, because: bySeniority ? "moved-out" : "rank" };
  return bySeniority ? { at: true, because: "rank" } : { at: false, because: "rank" };
}

export function sitsAtSenseiTable(r: { rank?: Rank; atSenseiTable?: boolean }): boolean {
  return senseiSeat(r).at;
}

/** The sentence the meals screen shows against a row an organizer has moved. */
export function senseiSeatNote(seat: SenseiSeat): string | null {
  if (seat.because === "rank") return null;
  return seat.at
    ? "Moved to the sensei table by an organizer."
    : "Kept with their dojo by an organizer.";
}

// ─────────────────────────────────────────────────────────────────────────────
// Input
// ─────────────────────────────────────────────────────────────────────────────

/** Just enough of a registration to sum its meals. */
export interface MealAggregationRegistration {
  id: string;
  dojoId: string;
  status: RegistrationStatus;
  meals: MealSelection[];
  lineItems: LineItem[];
  /**
   * Whether this person's food is counted at the sensei table rather than in
   * their dojo's block. Decided by `sitsAtSenseiTable` at the read boundary
   * rather than in here, so the rule is testable on its own and a caller that
   * has no rank data (the roster portal, which shows one dojo everything it
   * ordered) can simply leave it off.
   */
  atSenseiTable?: boolean;
  /**
   * The stored override, untouched, as against the resolved answer above.
   *
   * Carried only so the screen can offer the *tidy* write: somebody who is at
   * the sensei table because an organizer put them there is taken back with
   * `"default"` — clearing the field — rather than with an explicit `false`
   * that would then sit pinned to them for the rest of the year saying
   * nothing. Absent means nobody has overridden anything.
   */
  seatOverride?: boolean;
  /** For the expanded per-person rows. Absent renders as the registration id. */
  name?: string;
  rankLabel?: string;
  /** Sorts the sensei list the way the program prints it: seniors first. */
  rankValue?: number;
  /**
   * Where an organizer has placed this person at the sensei table. See
   * `orderedSenseiPeople` — absent means "not placed", which sorts last.
   */
  senseiOrder?: number;
  /** Splits an age-priced item into adult and child. See `MealItemTotal.byAge`. */
  age?: AgeAnswer;
}

export interface MealAggregationInput {
  registrations: MealAggregationRegistration[];
  /** `pricing.items.filter(i => i.kind === "meal")`. Order and options come from here. */
  mealItems: PriceItem[];
  /** `settings.days`, in the order they should be reported. */
  days: { id: string; label: string }[];
  /** dojoId → a label to show, e.g. `dojo.abbrev || dojo.name`. */
  dojoLabel: Map<string, string>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Output
// ─────────────────────────────────────────────────────────────────────────────

export interface MealOptionTotal {
  optionId: string;
  label: string;
  headCount: number;
  portionCount: number;
  revenueCents: number;
}

/**
 * Adult against child for an item that is priced by age.
 *
 * `null` for every item with no youth rate — Saturday dinner is the only sample
 * meal that had one, and a column of "0 children" against the Sunday bento
 * says something untrue about the price list rather than something true about
 * the food.
 *
 * "Adult" here means *not known to be a child*, which is the same line
 * `qualifiesForYouthPrice` draws for money: an open-ended or straddling age
 * band pays the adult rate, so it is counted as an adult portion too. The two
 * must agree or the catering count and the invoice disagree about the same
 * person.
 */
export interface MealAgeSplit {
  youthMaxAge: number;
  youthHeadCount: number;
  youthPortionCount: number;
  adultHeadCount: number;
  adultPortionCount: number;
}

export interface MealItemTotal {
  priceItemId: string;
  label: string;
  dayIds: string[];
  headCount: number;
  portionCount: number;
  revenueCents: number;
  /** Empty for an item with no choices — the item's own totals are the whole answer. */
  options: MealOptionTotal[];
  /** Only for an item carrying `youthAmountCents` / `youthMaxAge`. */
  byAge: MealAgeSplit | null;
  /**
   * Portions somebody ordered against a choice the price list no longer has.
   *
   * Normally empty, and **found by running this against stored registrations**:
   * every stored Saturday-lunch selection reads `grilled-beef` /
   * `grilled-chicken` (the ids the importer and the seed use) while the year's
   * price item was later edited to `beef` / `chicken`. The item's own totals
   * stayed right — 46 people, 48 portions — and every option beneath it read
   * zero, which is a screen quietly saying nobody chose anything.
   *
   * Reported rather than absorbed. Bucketing an unknown id under "other" would
   * make the arithmetic add up while leaving the misconfiguration invisible,
   * and the fix is thirty seconds on Prices — but only if somebody is told.
   */
  unmatchedOptions: { optionId: string; portionCount: number }[];
}

export interface MealBucket {
  headCount: number;
  portionCount: number;
  revenueCents: number;
  /** Every configured meal item, in price-list order, even ones nobody ordered. */
  items: MealItemTotal[];
}

export interface MealDayBucket extends MealBucket {
  dayId: string;
  dayLabel: string;
}

/** One line of somebody's order, resolved to the words on the price list. */
export interface MealChoiceLine {
  priceItemId: string;
  itemLabel: string;
  optionId?: string;
  optionLabel?: string;
  quantity: number;
  dayIds: string[];
}

/**
 * One person's whole order.
 *
 * Carried so a dojo row can be expanded into the names underneath it and the
 * sensei block can show what each sensei asked for — both things a paper
 * sheets did on paper, and both things an organizer checking a caterer's
 * invoice needs. Nothing here is money: a name and a food choice is what a
 * handout table reads off, and `revenueCents` already sits on the buckets for
 * the one screen that is allowed to see it.
 */
export interface MealPersonOrder {
  registrationId: string;
  name: string;
  rankLabel?: string;
  dojoId: string;
  dojoLabel: string;
  atSenseiTable: boolean;
  /** Set only where an organizer overrode the grade rule. See the input field. */
  seatOverride?: boolean;
  /**
   * Where an organizer placed them at the sensei table. Absent means nobody
   * has — see `orderedSenseiPeople`. Carried on every person, not only the
   * sensei, because who is at that table changes and dropping the field for
   * anybody in a dojo block would lose their place the moment they moved.
   */
  senseiOrder?: number;
  /** Seniority, so a caller can re-sort without a second read. */
  rankValue?: number;
  portionCount: number;
  choices: MealChoiceLine[];
}

export interface MealDojoBucket extends MealBucket {
  dojoId: string;
  dojoLabel: string;
  /** Club members only — anybody at the sensei table is in `senseiTable`. */
  people: MealPersonOrder[];
}

export interface MealSenseiBucket extends MealBucket {
  people: MealPersonOrder[];
}

export interface MealSummary extends MealBucket {
  /**
   * Everybody, per day — sensei included. This is the grand total and it is
   * what the caterer orders against; the split below is how it is delivered.
   *
   * Only entries where somebody selected an item that falls on that day —
   * a Friday-dinner order does not appear in Saturday's numbers.
   */
  byDay: MealDayBucket[];
  /**
   * Everything a dojo ordered, across every day, **excluding anybody seated at
   * the sensei table** — this is the handout list, and handing out Saturday's
   * lunches only needs one dojo's row filtered to items whose `dayIds` include
   * Saturday, which the caller can do from `items[].dayIds` without this
   * function producing a day × dojo matrix it was not asked for. Only dojos
   * with at least one order appear.
   */
  byDojo: MealDojoBucket[];
  /** The other half of that split. `byDojo + senseiTable` is the grand total. */
  senseiTable: MealSenseiBucket;
}

// ─────────────────────────────────────────────────────────────────────────────
// Revenue: matched from lineItems, never recomputed
// ─────────────────────────────────────────────────────────────────────────────

function mealKey(priceItemId: string, optionId: string | undefined): string {
  return `${priceItemId}:${optionId ?? ""}`;
}

/**
 * What was actually billed for each of this registration's meal selections,
 * in the same order as `registration.meals`. See the long note above for why
 * this is read off `lineItems` rather than recomputed.
 *
 * Matched by `(priceItemId, optionId)` rather than by array position, because
 * `lineItems` also holds day passes and a late fee interleaved around the
 * meal lines. A queue per key handles somebody who holds two entries for the
 * same key (not expected, but cheap to make safe). Anything left unmatched —
 * which should not happen for a registration that was ever actually saved,
 * since `priceCart` refuses to save a cart with anything unpriced — costs 0
 * rather than throwing: a pure summary must not take a screen down over one
 * malformed record.
 */
function chargedAmounts(
  registration: Pick<MealAggregationRegistration, "meals" | "lineItems">,
  mealItemIds: ReadonlySet<string>
): number[] {
  const queues = new Map<string, number[]>();
  for (const line of registration.lineItems ?? []) {
    if (!mealItemIds.has(line.priceItemId)) continue;
    const key = mealKey(line.priceItemId, line.optionId);
    const list = queues.get(key) ?? [];
    list.push(line.amountCents);
    queues.set(key, list);
  }

  return (registration.meals ?? []).map((meal) => {
    const key = mealKey(meal.priceItemId, meal.optionId);
    const list = queues.get(key);
    return list?.length ? list.shift()! : 0;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Accumulation
// ─────────────────────────────────────────────────────────────────────────────

interface OptionAgg {
  optionId: string;
  label: string;
  heads: Set<string>;
  portionCount: number;
  revenueCents: number;
}

interface ItemAgg {
  priceItemId: string;
  label: string;
  dayIds: string[];
  heads: Set<string>;
  portionCount: number;
  revenueCents: number;
  options: OptionAgg[];
  /** Absent when the item has no youth rate — `byAge` stays null. */
  youthMaxAge?: number;
  youthHeads: Set<string>;
  youthPortionCount: number;
  adultHeads: Set<string>;
  adultPortionCount: number;
  /** optionId → portions, for choices the price list does not have. */
  unmatched: Map<string, number>;
}

interface BucketAgg {
  heads: Set<string>;
  portionCount: number;
  revenueCents: number;
  items: ItemAgg[];
}

/**
 * A bucket pre-populated from the price list, sorted by `PriceItem.order`.
 *
 * Populating every configured item and option up front — even ones nobody
 * ordered — is what lets a caterer see "Grilled Beef: 0" rather than wonder
 * whether it was left off by a bug. It also keeps every bucket's shape
 * identical regardless of what was actually ordered, which is what makes
 * `byDay`, `byDojo` and the sensei block safe to render with one shared
 * component.
 */
function emptyBucketAgg(mealItems: PriceItem[]): BucketAgg {
  const items = [...mealItems]
    .sort((a, b) => a.order - b.order)
    .map<ItemAgg>((item) => ({
      priceItemId: item.id,
      label: item.label,
      dayIds: item.dayIds,
      heads: new Set<string>(),
      portionCount: 0,
      revenueCents: 0,
      options: (item.options ?? []).map<OptionAgg>((option) => ({
        optionId: option.id,
        label: option.label,
        heads: new Set<string>(),
        portionCount: 0,
        revenueCents: 0,
      })),
      ...(item.youthAmountCents != null && item.youthMaxAge != null
        ? { youthMaxAge: item.youthMaxAge }
        : {}),
      youthHeads: new Set<string>(),
      youthPortionCount: 0,
      adultHeads: new Set<string>(),
      adultPortionCount: 0,
      unmatched: new Map<string, number>(),
    }));
  return { heads: new Set(), portionCount: 0, revenueCents: 0, items };
}

function finalizeBucket(agg: BucketAgg): MealBucket {
  return {
    headCount: agg.heads.size,
    portionCount: agg.portionCount,
    revenueCents: agg.revenueCents,
    items: agg.items.map((item) => ({
      priceItemId: item.priceItemId,
      label: item.label,
      dayIds: item.dayIds,
      headCount: item.heads.size,
      portionCount: item.portionCount,
      revenueCents: item.revenueCents,
      options: item.options.map((option) => ({
        optionId: option.optionId,
        label: option.label,
        headCount: option.heads.size,
        portionCount: option.portionCount,
        revenueCents: option.revenueCents,
      })),
      byAge:
        item.youthMaxAge == null
          ? null
          : {
              youthMaxAge: item.youthMaxAge,
              youthHeadCount: item.youthHeads.size,
              youthPortionCount: item.youthPortionCount,
              adultHeadCount: item.adultHeads.size,
              adultPortionCount: item.adultPortionCount,
            },
      unmatchedOptions: [...item.unmatched.entries()]
        .map(([optionId, portionCount]) => ({ optionId, portionCount }))
        .sort((a, b) => a.optionId.localeCompare(b.optionId)),
    })),
  };
}

/**
 * Fold one registration's meal selections into a bucket.
 *
 * `charged[i]` is what `registration.meals[i]` actually cost — see
 * `chargedAmounts`. An item no longer on the price list (`mealItems` reflects
 * the current one) is skipped rather than crashing, which matters for
 * historical registrations more than current ones: the price list is not
 * expected to change mid-season, and this is the narrow, accepted limit of
 * that assumption rather than something worth chasing further here.
 */
function foldRegistration(
  agg: BucketAgg,
  registration: Pick<MealAggregationRegistration, "id" | "meals" | "age">,
  charged: number[]
): void {
  const itemByCode = new Map(agg.items.map((item) => [item.priceItemId, item]));

  registration.meals.forEach((meal, i) => {
    const item = itemByCode.get(meal.priceItemId);
    if (!item) return;

    const amount = charged[i] ?? 0;

    agg.heads.add(registration.id);
    agg.portionCount += meal.quantity;
    agg.revenueCents += amount;

    item.heads.add(registration.id);
    item.portionCount += meal.quantity;
    item.revenueCents += amount;

    if (item.youthMaxAge != null) {
      const youth = qualifiesForYouthPrice(registration.age, item.youthMaxAge);
      if (youth) {
        item.youthHeads.add(registration.id);
        item.youthPortionCount += meal.quantity;
      } else {
        item.adultHeads.add(registration.id);
        item.adultPortionCount += meal.quantity;
      }
    }

    if (!meal.optionId) return;
    const option = item.options.find((o) => o.optionId === meal.optionId);
    if (!option) {
      item.unmatched.set(meal.optionId, (item.unmatched.get(meal.optionId) ?? 0) + meal.quantity);
      return;
    }
    option.heads.add(registration.id);
    option.portionCount += meal.quantity;
    option.revenueCents += amount;
  });
}

/** One person's order, resolved to labels, for the expanded rows. */
function personOrder(
  registration: MealAggregationRegistration,
  mealItemById: Map<string, PriceItem>,
  dojoLabel: Map<string, string>,
  atSenseiTable: boolean
): MealPersonOrder {
  const choices: MealChoiceLine[] = [];
  let portionCount = 0;

  for (const meal of registration.meals ?? []) {
    const item = mealItemById.get(meal.priceItemId);
    if (!item) continue;
    const option = item.options?.find((o) => o.id === meal.optionId);
    portionCount += meal.quantity;
    choices.push({
      priceItemId: item.id,
      itemLabel: item.label,
      ...(meal.optionId ? { optionId: meal.optionId } : {}),
      ...(option ? { optionLabel: option.label } : {}),
      quantity: meal.quantity,
      dayIds: item.dayIds,
    });
  }

  return {
    registrationId: registration.id,
    name: registration.name?.trim() || registration.id,
    ...(registration.rankLabel ? { rankLabel: registration.rankLabel } : {}),
    dojoId: registration.dojoId,
    dojoLabel: dojoLabel.get(registration.dojoId) ?? registration.dojoId,
    atSenseiTable,
    ...(typeof registration.seatOverride === "boolean"
      ? { seatOverride: registration.seatOverride }
      : {}),
    ...(typeof registration.senseiOrder === "number"
      ? { senseiOrder: registration.senseiOrder }
      : {}),
    ...(typeof registration.rankValue === "number" ? { rankValue: registration.rankValue } : {}),
    portionCount,
    choices,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// The whole answer
// ─────────────────────────────────────────────────────────────────────────────

export function aggregateMeals(input: MealAggregationInput): MealSummary {
  const { registrations, mealItems, days, dojoLabel } = input;
  const mealItemIds = new Set(mealItems.map((item) => item.id));
  const mealItemById = new Map(mealItems.map((item) => [item.id, item]));

  // Cancelled and withdrawn entries are records, not people to feed.
  const live = registrations.filter((r) => isLive(r.status));

  const overall = emptyBucketAgg(mealItems);
  const dayAggs = new Map(days.map((d) => [d.id, emptyBucketAgg(mealItems)]));
  const dojoAggs = new Map<string, BucketAgg>();
  const dojoPeople = new Map<string, MealPersonOrder[]>();
  const senseiAgg = emptyBucketAgg(mealItems);
  const senseiPeople: { order: MealPersonOrder }[] = [];

  for (const registration of live) {
    const charged = chargedAmounts(registration, mealItemIds);
    foldRegistration(overall, registration, charged);

    // The split. `byDay` and the overall totals stay whole — they are what the
    // caterer orders against — and only the by-dojo half loses the sensei.
    const atSenseiTable = registration.atSenseiTable === true;
    const order = personOrder(registration, mealItemById, dojoLabel, atSenseiTable);

    if (atSenseiTable) {
      foldRegistration(senseiAgg, registration, charged);
      if (order.choices.length) senseiPeople.push({ order });
    } else {
      let dojoAgg = dojoAggs.get(registration.dojoId);
      if (!dojoAgg) {
        dojoAgg = emptyBucketAgg(mealItems);
        dojoAggs.set(registration.dojoId, dojoAgg);
      }
      foldRegistration(dojoAgg, registration, charged);
      if (order.choices.length) {
        const list = dojoPeople.get(registration.dojoId) ?? [];
        list.push(order);
        dojoPeople.set(registration.dojoId, list);
      }
    }

    // Only the selections whose item falls on that day. Re-matched from
    // `lineItems` each time rather than slicing `charged` by index, because
    // the trimmed `meals` array no longer lines up positionally with it —
    // `lineItems` stays the registration's full, untrimmed set either way,
    // since that is where the queue in `chargedAmounts` is built from.
    for (const day of days) {
      const trimmedMeals = registration.meals.filter((meal) =>
        mealItemById.get(meal.priceItemId)?.dayIds.includes(day.id)
      );
      if (!trimmedMeals.length) continue;
      const trimmed = { meals: trimmedMeals, lineItems: registration.lineItems };
      foldRegistration(
        dayAggs.get(day.id)!,
        { id: registration.id, meals: trimmedMeals, age: registration.age },
        chargedAmounts(trimmed, mealItemIds)
      );
    }
  }

  return {
    ...finalizeBucket(overall),
    byDay: days.map((day) => ({
      dayId: day.id,
      dayLabel: day.label,
      ...finalizeBucket(dayAggs.get(day.id)!),
    })),
    byDojo: [...dojoAggs.entries()]
      .map(([dojoId, agg]) => ({
        dojoId,
        dojoLabel: dojoLabel.get(dojoId) ?? dojoId,
        people: (dojoPeople.get(dojoId) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
        ...finalizeBucket(agg),
      }))
      .sort((a, b) => a.dojoLabel.localeCompare(b.dojoLabel)),
    senseiTable: {
      ...finalizeBucket(senseiAgg),
      people: orderedSenseiPeople(senseiPeople.map((entry) => entry.order)),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Reading a summary the way the screens do
// ─────────────────────────────────────────────────────────────────────────────

/** The items in a bucket that belong to one day, in price-list order. */
export function itemsOnDay(bucket: MealBucket, dayId: string): MealItemTotal[] {
  return bucket.items.filter((item) => item.dayIds.includes(dayId));
}

/**
 * The items where somebody had to pick something — the lunches, this year.
 *
 * Two screens want exactly this set and neither wants it by name. The caterer's
 * recap prints a *choice* item as its option counts alone ("21 grilled chicken
 * · 26 grilled beef") because the person placing the order counts trays, not
 * people; an item with no choice has nothing to break down, so its head count
 * is the whole answer and stays. And the sensei table exists so the people
 * laying that table know which plate goes at which seat — an item everybody
 * gets the same is nothing for them to read.
 *
 * **Derived from the price list rather than from the word "lunch".** The
 * organizer's *"sensei table only matters for lunches"* is true because Friday
 * and Saturday dinner are served one way and the two lunches are not; an
 * organizer who adds a choice to a dinner has changed that fact, and this
 * follows them without an edit here. Nothing in `src/lib` may know that
 * `meal-sat-dinner` is the id of a dinner.
 */
export function itemsWithChoices(bucket: MealBucket): MealItemTotal[] {
  return bucket.items.filter((item) => item.options.length > 0);
}

/**
 * One item's totals inside a bucket, or `undefined` if the price list has no
 * such item. Every bucket carries every configured item, so a defined result
 * with a zero portion count means "nobody ordered it" and is a different
 * answer from this returning nothing.
 */
export function itemTotal(bucket: MealBucket, priceItemId: string): MealItemTotal | undefined {
  return bucket.items.find((item) => item.priceItemId === priceItemId);
}

/** Whether a bucket has anything to show for one item. Portions, as with `hasOrdersOnDay`. */
export function hasOrdersOfItem(bucket: MealBucket, priceItemId: string): boolean {
  return (itemTotal(bucket, priceItemId)?.portionCount ?? 0) > 0;
}

/**
 * Where a choice sits among its item's options — the key the dish colours use.
 *
 * `-1` for a choice against an option the price list no longer has, and for an
 * item with no choices at all, which `dishClass` renders as muted grey. Both
 * are real states: see `MealItemTotal.unmatchedOptions`.
 *
 * Here rather than inline in each screen because three surfaces colour the same
 * choice — the caterer's recap, the sensei table and the by-dojo list — and a
 * second copy of `findIndex` is how one of them starts colouring beef green.
 */
export function optionIndex(item: MealItemTotal, optionId: string | undefined): number {
  if (optionId == null) return -1;
  return item.options.findIndex((option) => option.optionId === optionId);
}

/** The line of somebody's order for one item, if they ordered it at all. */
export function choiceForItem(
  person: MealPersonOrder,
  priceItemId: string
): MealChoiceLine | undefined {
  return person.choices.find((choice) => choice.priceItemId === priceItemId);
}

/**
 * The dish column of a printed name row: the count where somebody took more
 * than one, then the dish — except where the price list offers the meal one
 * choice.
 *
 * There, every row would print the same words — a lunch sheet repeating its
 * one set against all fifty names, which is the column saying only that the
 * sheet is the sheet. So it is blank, and keeps the count, because that is the
 * one thing it still says. An order against a choice the price list no longer
 * has is not the one choice, so then every row names its dish as before.
 */
export function rowDishWords(choice: MealChoiceLine, item: MealItemTotal): string {
  const count = choice.quantity > 1 ? `${choice.quantity}×` : "";
  if (item.options.length === 1 && item.unmatchedOptions.length === 0) return count;
  const dish = choice.optionLabel ?? choice.optionId ?? "";
  return count && dish ? `${count} ${dish}` : count || dish;
}

/**
 * The sensei list in the order the table is laid, top seat first.
 *
 * Seniority is the default and it is only a default. A Japanese top table is
 * seated by grade most of the time and by something else the rest of it — a
 * visiting head sensei, a founder, whoever the hosts owe the seat to — and the
 * organizer is the only person who knows which. So `Registration.senseiOrder`
 * overrides, and **absent means "not placed", not "first"**: anybody without
 * one falls to the bottom in grade order, where they are visibly waiting to be
 * put somewhere rather than quietly inserted into an arrangement that was
 * agreed. A sensei who registers late is the case that matters, and the wrong
 * behaviour would put them mid-table with nothing to say so.
 *
 * Ties inside each half break by grade and then by name, so the list is stable
 * across reloads for two people the organizer has said nothing about.
 */
export function orderedSenseiPeople(people: MealPersonOrder[]): MealPersonOrder[] {
  return [...people].sort((a, b) => {
    const placedA = typeof a.senseiOrder === "number";
    const placedB = typeof b.senseiOrder === "number";
    if (placedA && placedB) return a.senseiOrder! - b.senseiOrder!;
    if (placedA !== placedB) return placedA ? -1 : 1;
    return (b.rankValue ?? 0) - (a.rankValue ?? 0) || a.name.localeCompare(b.name);
  });
}

/** The lines of somebody's order that belong to one day. */
export function choicesOnDay(person: MealPersonOrder, dayId: string): MealChoiceLine[] {
  return person.choices.filter((choice) => choice.dayIds.includes(dayId));
}

/**
 * Whether a bucket has anything to show for a day.
 *
 * Portions rather than head count, because an item can be on the price list
 * for a day with nobody having ordered it, and a dojo card reading "Saturday"
 * over three zero rows is noise on a printed sheet.
 */
export function hasOrdersOnDay(bucket: MealBucket, dayId: string): boolean {
  return itemsOnDay(bucket, dayId).some((item) => item.portionCount > 0);
}
