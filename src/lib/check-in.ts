import { sitsAtSenseiTable } from "@/lib/meals";
import { nameKey, termsMatch } from "@/lib/names";
import { isLive, participationOf } from "@/lib/participation";
import { RANK_LABEL } from "@/types";
import type {
  CheckInConfig,
  CheckInHandout,
  CheckInMode,
  CheckInRecord,
  CheckInCheckpointConfig,
  EventDay,
  LineItem,
  MealSelection,
  ParticipationType,
  PriceItem,
  Rank,
  RegistrationStatus,
} from "@/types";

/**
 * The door.
 *
 * Modelled from a real check-in workbook,
 * which is the sheet that was actually carried there, and pure so that
 * `npm run verify:check-in` can check its arithmetic against that workbook
 * without a server — including the two blocks the brief names,
 * `Clearwater Kendo Dojo 10/9/11 = 30` and `Alderbrook Kendo Club 5/4/4 = 13`.
 *
 * Four decisions are worth reading before changing anything here.
 *
 * ## 1. A checkpoint is derived, never listed
 *
 * There is no collection of checkpoints and no place to type one in. A year's
 * doors *are* its `TournamentSettings.days` and its active meal `PriceItem`s,
 * so a 2026 with two dinners or four days needs no code and no migration. All
 * an organizer stores is a mode, an on/off switch and which handouts go out —
 * `CheckInCheckpointConfig`, keyed by the derived id.
 *
 * ## 2. Mode is a property of the checkpoint
 *
 * Not of the app, and not a branch between two screens. One event ran both on one
 * weekend: Friday, Saturday and all three dinners by individual; the Sunday
 * tournament and both lunches by dojo. `defaultCheckpointMode` reproduces that
 * split exactly *without naming a single stored id* — see its own note.
 *
 * ## 3. Expected is read from the registration; arrived is read from the log
 *
 * Nothing here stores a tick. `expectedAt` says who the door should see, folded
 * out of `dayIds` and `meals` the same way `lib/meals.ts` does it; `foldCheckIns`
 * says what the door has actually done, folded out of an append-only
 * `CheckInRecord[]`. They are two different questions and the whole value of the
 * printed sheet is that it answers both — `FRIDAY` ends the day with 30 ticked and
 * 22 not, and the 22 are half of what the sheet is for.
 *
 * ## 4. Portions, not people
 *
 * A meal checkpoint counts `MealSelection.quantity`, so the number matches what
 * the caterer plated. `Lunch_Sun`'s `Clearwater Kendo Dojo … 30` is 30 bentos across 21
 * people, because Rowan Lockhart-Ashford took two salmon and four others took
 * none. Head count is carried alongside it and neither can stand in for the
 * other — the same rule, and the same reason, as `lib/meals.ts`.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Checkpoint ids
// ─────────────────────────────────────────────────────────────────────────────

const DAY_PREFIX = "day:";
const MEAL_PREFIX = "meal:";

export function dayCheckpointId(dayId: string): string {
  return `${DAY_PREFIX}${dayId}`;
}

export function mealCheckpointId(priceItemId: string): string {
  return `${MEAL_PREFIX}${priceItemId}`;
}

/** `"meal:meal-sun-lunch"` → `{ kind: "meal", ref: "meal-sun-lunch" }`. */
export function parseCheckpointId(
  id: string
): { kind: "day" | "meal"; ref: string } | null {
  if (id.startsWith(DAY_PREFIX)) {
    const ref = id.slice(DAY_PREFIX.length);
    return ref ? { kind: "day", ref } : null;
  }
  if (id.startsWith(MEAL_PREFIX)) {
    const ref = id.slice(MEAL_PREFIX.length);
    return ref ? { kind: "meal", ref } : null;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Checkpoints
// ─────────────────────────────────────────────────────────────────────────────

export interface CheckpointOption {
  id: string;
  label: string;
}

export interface Checkpoint {
  id: string;
  kind: "day" | "meal";
  mode: CheckInMode;
  enabled: boolean;
  /** "Sunday tournament", "Saturday lunch". */
  label: string;
  dayId: string;
  /** "Sunday" — the day's label with its subtitle trimmed. */
  dayLabel: string;
  date: string;
  /** Meal checkpoints only. */
  priceItemId?: string;
  /** The meal's choices. Empty for a day, and for a meal with one fixed menu. */
  options: CheckpointOption[];
  handoutIds: string[];
}

/**
 * Which mode a checkpoint starts in, before anybody configures it.
 *
 * Two rules, both read off properties the model already has, and together they
 * reproduce a printed sheet exactly — `FRIDAY`/`SATURDAY` individual,
 * `SUNDAY` by dojo, the three dinners individual, `Lunch_Sat`/`Lunch_Sun` by
 * dojo — without this file knowing that any particular year existed:
 *
 *   - **A tournament day is by dojo; a seminar day is individual.** That is
 *     `EventDay.kind`, and it matches what the door is actually doing: a
 *     seminar admits a person, a tournament admits a club that has already been
 *     drawn into brackets as a club.
 *   - **A meal with choices is by dojo; a meal with one menu is individual.**
 *     A hundred and thirty bentos in three flavours are stacked per club and
 *     sorted at the table, which is precisely the shape of `Lunch_Sat` and
 *     `Lunch_Sun`; a dinner with one menu is handed to whoever is in front of
 *     you. This is the same predicate the dojo portal's lunch view already uses
 *     to decide what to show (`item.options.length > 0`) rather than a check for
 *     "Saturday" or "Sunday" by name, and for the same reason: a future item
 *     with a choice gets the right behaviour automatically.
 *
 * Both are defaults, not rules. An organizer overrides either on
 * `/admin/check-in`, and the override is what is stored.
 */
export function defaultCheckpointMode(
  subject: { kind: "day"; day: EventDay } | { kind: "meal"; item: PriceItem }
): CheckInMode {
  if (subject.kind === "day") return subject.day.kind === "tournament" ? "dojo" : "individual";
  return (subject.item.options ?? []).length > 0 ? "dojo" : "individual";
}

/** `"Sunday — Kendo Tournament"` → `"Sunday"`. The full label is a page title, not a chip. */
function shortDayLabel(label: string): string {
  return label.split("—")[0].trim() || label;
}

export interface DeriveCheckpointsInput {
  days: EventDay[];
  /** The whole price list. Meal items are picked out here so the caller cannot filter differently. */
  priceItems: PriceItem[];
  config?: Pick<CheckInConfig, "checkpoints"> | null;
}

/**
 * Every door this year has, in the order the weekend runs.
 *
 * Days in `settings.days` order, and each day's meals immediately beneath it,
 * because that is how a volunteer reads it: Saturday, then Saturday lunch, then
 * Saturday dinner. A meal whose `dayIds` name a day that no longer exists is
 * dropped rather than floated to the end — an orphan door is a configuration
 * mistake, and showing it as a live checkpoint invites somebody to work it.
 *
 * Disabled checkpoints are still returned, and marked. A screen listing only
 * the enabled ones gives an organizer no way to turn one back on.
 */
export function deriveCheckpoints(input: DeriveCheckpointsInput): Checkpoint[] {
  const { days, priceItems } = input;
  const overrides = new Map<string, CheckInCheckpointConfig>(
    (input.config?.checkpoints ?? []).map((c) => [c.id, c])
  );

  const meals = priceItems
    .filter((item) => item.kind === "meal" && item.active)
    .sort((a, b) => a.order - b.order);

  const out: Checkpoint[] = [];

  const apply = (base: Omit<Checkpoint, "mode" | "enabled" | "handoutIds">, fallback: CheckInMode) => {
    const override = overrides.get(base.id);
    out.push({
      ...base,
      mode: override?.mode ?? fallback,
      enabled: override?.enabled ?? true,
      handoutIds: override?.handoutIds ?? [],
    });
  };

  for (const day of days) {
    apply(
      {
        id: dayCheckpointId(day.id),
        kind: "day",
        label: shortDayLabel(day.label),
        dayId: day.id,
        dayLabel: shortDayLabel(day.label),
        date: day.date,
        options: [],
      },
      defaultCheckpointMode({ kind: "day", day })
    );

    for (const item of meals) {
      // A meal belongs to the first of its days. Every meal in the price list
      // names exactly one, and a bundle is never a meal.
      if (item.dayIds[0] !== day.id) continue;
      apply(
        {
          id: mealCheckpointId(item.id),
          kind: "meal",
          label: item.label,
          dayId: day.id,
          dayLabel: shortDayLabel(day.label),
          date: day.date,
          priceItemId: item.id,
          options: (item.options ?? []).map((o) => ({ id: o.id, label: o.label })),
        },
        defaultCheckpointMode({ kind: "meal", item })
      );
    }
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Who the door should see
// ─────────────────────────────────────────────────────────────────────────────

/** Just enough of a registration to run a door. */
export interface CheckInRegistration {
  id: string;
  firstName: string;
  lastName: string;
  dojoId: string;
  status: RegistrationStatus;
  rank?: Rank;
  dayIds: string[];
  meals: MealSelection[];
  lineItems: LineItem[];
  feeWaived?: boolean;
  participation?: ParticipationType;
  /** The organizer's override. Absent means "decide from the grade". */
  atSenseiTable?: boolean;
}

export interface ExpectedChoice {
  optionId?: string;
  optionLabel?: string;
  quantity: number;
}

export interface ExpectedEntry {
  registrationId: string;
  dojoId: string;
  firstName: string;
  lastName: string;
  /** Surname first, the order printed sheets are sorted in. */
  sortKey: string;
  /** Normalised, both name orders and the dojo, for the search box. */
  searchKey: string;
  rankLabel?: string;
  /** A guest sensei, in this app, is an ordinary registration with a waiver. */
  feeWaived: boolean;
  /**
   * Whether the caterer counted this person's food at the sensei table.
   *
   * Carried so the door and the catering sheet can be reconciled without
   * anybody re-deriving the rule — `sitsAtSenseiTable` in `lib/meals.ts` is
   * the one statement of who sits there. It does **not** move the row: see the
   * note on `DojoTally.senseiPortions`.
   */
  atSenseiTable: boolean;
  participation: ParticipationType;
  /** 1 at a day checkpoint; portions at a meal checkpoint. */
  quantity: number;
  /** One per meal selection. Empty at a day checkpoint. */
  choices: ExpectedChoice[];
  /**
   * What else this person bought that touches this day — the generalisation of
   * a `SATURDAY` tab's `Saturday Seminar` column. See `expectedAt`.
   */
  alsoHere: string[];
}

/**
 * "Kyoshi 7 Dan". Absent for somebody with no grade, rather than "No rank" —
 * a door row is scanned, not read, and the 25 unranked beginners in the real
 * stored registrations would each carry a line saying nothing.
 */
function rankLabelOf(rank: Rank | undefined): string | undefined {
  if (!rank || rank.grade === "none") return undefined;
  const grade = RANK_LABEL[rank.grade] ?? rank.grade;
  return rank.title ? `${rank.title} ${grade}` : grade;
}

/**
 * Who is expected at one door.
 *
 * A **day** checkpoint expects everybody whose `dayIds` include it. A **meal**
 * checkpoint expects everybody holding a `MealSelection` for its price item.
 * Those are different sets on purpose: somebody registered for Sunday who
 * ordered no lunch still checks in for Sunday, which printed sheets show
 * plainly — `SUNDAY` counts Clearwater Kendo Dojo at 25 while `Lunch_Sun` counts 21 of
 * them eating.
 *
 * `alsoHere` is the answer to "which of today's things is this person here
 * for", and it is deliberately *derived from what they bought* rather than from
 * a named field. A `SATURDAY` tab carries a `Saturday Seminar` column
 * reading `Yes` or `Half`, because that year sold a half-day seminar; this
 * year's price list does not have one. Listing the line items whose price item
 * covers this day, plus the meals ordered on it, answers the same question from
 * data the app actually holds — and if 2026 puts a half-day seminar back on the
 * price list, it appears here without a line of code.
 *
 * Cancelled and withdrawn entries are absent. They are records of what somebody
 * signed up for, not people to expect at a door.
 */
export function expectedAt(
  checkpoint: Checkpoint,
  registrations: CheckInRegistration[],
  priceItems: PriceItem[],
  /**
   * dojoId → name, folded into `searchKey`. Optional so the pure checks can run
   * without one, and supplied by every real caller — the ids are three-letter
   * codes (`CDK`, `AKC`) and nobody at a door types those. They say
   * "Clearwater Kendo Dojo".
   */
  dojoLabel?: Map<string, string>
): ExpectedEntry[] {
  const itemById = new Map(priceItems.map((i) => [i.id, i]));
  const optionLabel = new Map<string, string>();
  for (const option of checkpoint.options) optionLabel.set(option.id, option.label);

  const out: ExpectedEntry[] = [];

  for (const r of registrations) {
    if (!isLive(r.status)) continue;

    let quantity = 0;
    const choices: ExpectedChoice[] = [];

    if (checkpoint.kind === "day") {
      if (!r.dayIds?.includes(checkpoint.dayId)) continue;
      quantity = 1;
    } else {
      for (const meal of r.meals ?? []) {
        if (meal.priceItemId !== checkpoint.priceItemId) continue;
        quantity += meal.quantity;
        choices.push({
          ...(meal.optionId ? { optionId: meal.optionId } : {}),
          ...(meal.optionId && optionLabel.has(meal.optionId)
            ? { optionLabel: optionLabel.get(meal.optionId) }
            : {}),
          quantity: meal.quantity,
        });
      }
      // A zero-quantity selection is not somebody to feed. `Sun Lunch` has four
      // Clearwater Kendo Dojo rows totalling 0, and none of them is on the bento table.
      if (quantity <= 0) continue;
    }

    const alsoHere: string[] = [];
    for (const line of r.lineItems ?? []) {
      const item = itemById.get(line.priceItemId);
      if (!item || !item.dayIds.includes(checkpoint.dayId)) continue;
      // At a meal door the meal itself is the row, not a footnote to it.
      if (checkpoint.kind === "meal" && item.id === checkpoint.priceItemId) continue;
      alsoHere.push(line.optionLabel ? `${line.label} — ${line.optionLabel}` : line.label);
    }

    out.push({
      registrationId: r.id,
      dojoId: r.dojoId || "",
      firstName: r.firstName,
      lastName: r.lastName,
      sortKey: `${nameKey(r.lastName)} ${nameKey(r.firstName)}`,
      searchKey: [r.lastName, r.firstName, r.dojoId, dojoLabel?.get(r.dojoId) ?? ""]
        .map((p) => nameKey(p ?? ""))
        .join(" ")
        .trim(),
      ...(rankLabelOf(r.rank) ? { rankLabel: rankLabelOf(r.rank) } : {}),
      feeWaived: Boolean(r.feeWaived),
      atSenseiTable: sitsAtSenseiTable(r),
      participation: participationOf(r),
      quantity,
      choices,
      alsoHere,
    });
  }

  // Dojo then surname, exactly as every printed tab is sorted — a volunteer holding
  // a phone scans down a club, and the person in front of them said their club
  // before they said their name.
  return out.sort((a, b) => a.dojoId.localeCompare(b.dojoId) || a.sortKey.localeCompare(b.sortKey));
}

// ─────────────────────────────────────────────────────────────────────────────
// What the door has actually done
// ─────────────────────────────────────────────────────────────────────────────

export interface SubjectState {
  checkedIn: boolean;
  at?: string;
  by?: string;
  /** handout id → quantity issued. */
  handouts: Record<string, number>;
  arrivedCount?: number;
  fixesNeeded?: string;
  pointPerson?: string;
  /** Every record touching this subject, ticks and undos alike. */
  recordCount: number;
}

/** Individual: `reg:<registrationId>`. By dojo: `dojo:<dojoId>`. */
export function subjectKeyOf(record: Pick<CheckInRecord, "registrationId" | "dojoId">): string {
  return record.registrationId ? `reg:${record.registrationId}` : `dojo:${record.dojoId}`;
}

export const registrationSubjectKey = (registrationId: string) => `reg:${registrationId}`;
export const dojoSubjectKey = (dojoId: string) => `dojo:${dojoId}`;

function emptySubject(): SubjectState {
  return { checkedIn: false, handouts: {}, recordCount: 0 };
}

/**
 * The append-only log, folded into the state of each subject.
 *
 * Records are applied oldest first, and **each field is carried forward from
 * the newest record that carried it**. That is what makes an undo safe: a
 * volunteer un-ticking a dojo at 11:00 must not blank the *"add 1 tenugui,
 * remove 1 program"* somebody typed at 09:20, so a record that says nothing
 * about a field says nothing about it. Clearing is an explicit empty string,
 * which is a value a record can carry — Firestore's refusal of `undefined` is
 * what keeps the two apart on the way in.
 *
 * Ties are broken by record id so two phones writing in the same millisecond
 * fold to the same answer on every reader. Handouts are the latest issue, not a
 * running total: a second record for the same handout is a correction ("no,
 * two"), because a volunteer who taps twice meant the number they can see.
 */
export function foldCheckIns(records: CheckInRecord[]): Map<string, SubjectState> {
  const ordered = [...records].sort(
    (a, b) => (a.at ?? "").localeCompare(b.at ?? "") || a.id.localeCompare(b.id)
  );
  return ordered.reduce(applyCheckIn, new Map<string, SubjectState>());
}

/**
 * One record folded onto an existing state, returning a new map.
 *
 * Split out so the browser can apply a record it has just written without
 * re-reading the collection or re-rendering the page from the server. A door
 * runs on wifi that cannot be trusted; sending the whole list back down after
 * every tick is the sort of thing that works perfectly in an office.
 *
 * Only correct for a record that is **newer than everything already folded**,
 * which a record the caller has just made always is. Anything else goes
 * through `foldCheckIns`, which sorts first.
 */
export function applyCheckIn(
  states: Map<string, SubjectState>,
  record: CheckInRecord
): Map<string, SubjectState> {
  const key = subjectKeyOf(record);
  const previous = states.get(key) ?? emptySubject();

  const state: SubjectState = {
    ...previous,
    checkedIn: record.action === "in",
    at: record.at,
    by: record.by,
    handouts: { ...previous.handouts },
    recordCount: previous.recordCount + 1,
  };

  for (const issue of record.handouts ?? []) state.handouts[issue.id] = issue.quantity;
  if (record.arrivedCount !== undefined) state.arrivedCount = record.arrivedCount;
  if (record.fixesNeeded !== undefined) state.fixesNeeded = record.fixesNeeded;
  if (record.pointPerson !== undefined) state.pointPerson = record.pointPerson;

  const next = new Map(states);
  next.set(key, state);
  return next;
}

export function subjectState(states: Map<string, SubjectState>, key: string): SubjectState {
  return states.get(key) ?? emptySubject();
}

// ─────────────────────────────────────────────────────────────────────────────
// Per dojo — the number the caterer and the organizer both read
// ─────────────────────────────────────────────────────────────────────────────

export interface DojoTally {
  dojoId: string;
  dojoLabel: string;
  /** People. A person who ordered two bentos is one. */
  expectedHeads: number;
  /** Servings. `Lunch_Sun`'s totals are these. */
  expectedPortions: number;
  /** optionId → portions. Every one of the checkpoint's options, including zeroes. */
  expectedByOption: Record<string, number>;
  /**
   * How many of the above are counted at the sensei table by the caterer.
   *
   * **A subset, not a deduction** — `expectedPortions` still includes them,
   * and this row is still the club's. That is the deliberate half of the
   * accounting split: at a door you find a person by their club, and the
   * club's rep collects, so moving a 7 Dan onto a row of their own would be a
   * screen describing something that does not happen. What the split *is* for
   * is the caterer's sheet, where the sensei table is a real table with its
   * own box (`/admin/meals`, `/print/meals`).
   *
   * It is here so the two documents reconcile in the open. Clearwater Kendo Dojo's
   * Sunday bentos are 31 on this board; `Lunch_Sun` printed 30 because Casey
   * Halloway's salmon was counted on `sensei_lunches`, and `senseiPortions: 1` is
   * exactly that difference stated rather than left to be rediscovered — which
   * is what cost an hour to.
   */
  senseiHeads: number;
  senseiPortions: number;
  /** Individual mode: how many of this dojo's people are ticked. */
  arrivedHeads: number;
  /** By-dojo mode: the club's own record. */
  checkedIn: boolean;
  arrivedCount?: number;
  fixesNeeded?: string;
  pointPerson?: string;
  handouts: Record<string, number>;
}

/**
 * One row per dojo, expected against arrived.
 *
 * This is the function checked against a printed sheet, and the assertion is
 * strict: `expectedByOption` for `meal:meal-sun-lunch` must read
 * `{ beef: 10, chicken: 9, salmon: 12 }` for Clearwater Kendo Dojo and total 31 — its
 * twenty-five rows in full — of which `senseiPortions` is 1. `Lunch_Sun`
 * printed 30 for that block, and the difference is the one salmon it counted
 * on `sensei_lunches` instead. It is the real check on the meal model: the
 * same `MealSelection.quantity` that `lib/meals.ts` sums for the caterer is
 * what gets handed over a table here, and if the two ever disagree the food
 * arrives in the wrong numbers.
 *
 * Every option is present at zero. `Lunch_Sat` prints `Doshikai 0 1 1`, and a
 * blank where a nought belongs is how a volunteer loses their place.
 *
 * Only dojos with somebody expected get a row — plus any dojo the door has a
 * record for, which is how an at-the-door registration whose club was not on
 * the sheet still appears rather than being silently dropped.
 */
export function tallyByDojo(
  checkpoint: Checkpoint,
  expected: ExpectedEntry[],
  states: Map<string, SubjectState>,
  dojoLabel: Map<string, string>
): DojoTally[] {
  const rows = new Map<string, DojoTally>();

  const row = (dojoId: string): DojoTally => {
    let existing = rows.get(dojoId);
    if (!existing) {
      existing = {
        dojoId,
        dojoLabel: dojoLabel.get(dojoId) ?? dojoId ?? "",
        expectedHeads: 0,
        expectedPortions: 0,
        expectedByOption: Object.fromEntries(checkpoint.options.map((o) => [o.id, 0])),
        senseiHeads: 0,
        senseiPortions: 0,
        arrivedHeads: 0,
        checkedIn: false,
        handouts: {},
      };
      rows.set(dojoId, existing);
    }
    return existing;
  };

  for (const entry of expected) {
    const tally = row(entry.dojoId);
    tally.expectedHeads += 1;
    tally.expectedPortions += entry.quantity;
    if (entry.atSenseiTable) {
      tally.senseiHeads += 1;
      tally.senseiPortions += entry.quantity;
    }
    for (const choice of entry.choices) {
      if (!choice.optionId) continue;
      // An option no longer on the price list is still a portion somebody
      // ordered; it just has no column to sit in.
      if (!(choice.optionId in tally.expectedByOption)) continue;
      tally.expectedByOption[choice.optionId] += choice.quantity;
    }
    if (subjectState(states, registrationSubjectKey(entry.registrationId)).checkedIn) {
      tally.arrivedHeads += 1;
    }
  }

  for (const [key, state] of states) {
    if (!key.startsWith("dojo:")) continue;
    const tally = row(key.slice("dojo:".length));
    tally.checkedIn = state.checkedIn;
    tally.arrivedCount = state.arrivedCount;
    tally.fixesNeeded = state.fixesNeeded;
    tally.pointPerson = state.pointPerson;
    tally.handouts = state.handouts;
  }

  return [...rows.values()].sort((a, b) => a.dojoLabel.localeCompare(b.dojoLabel));
}

// ─────────────────────────────────────────────────────────────────────────────
// Handouts, counted
// ─────────────────────────────────────────────────────────────────────────────

export interface HandoutTotal {
  id: string;
  label: string;
  issued: number;
}

/**
 * How many of each handout have gone out at this checkpoint.
 *
 * Summed from the folded state rather than from the records, so a correction
 * ("no, two") replaces rather than adds. Handouts configured for the checkpoint
 * are always present, at zero, for the same reason `lib/meals.ts` always emits
 * every configured option: a caterer or a stock table wants to see the nought.
 */
export function handoutTotals(
  checkpoint: Checkpoint,
  handouts: CheckInHandout[],
  states: Map<string, SubjectState>
): HandoutTotal[] {
  const wanted = handouts
    .filter((h) => checkpoint.handoutIds.includes(h.id))
    .sort((a, b) => a.order - b.order);

  const totals = new Map(wanted.map((h) => [h.id, 0]));
  for (const state of states.values()) {
    for (const [id, quantity] of Object.entries(state.handouts)) {
      if (!totals.has(id)) continue;
      totals.set(id, (totals.get(id) ?? 0) + quantity);
    }
  }

  return wanted.map((h) => ({ id: h.id, label: h.label, issued: totals.get(h.id) ?? 0 }));
}

// ─────────────────────────────────────────────────────────────────────────────
// The whole picture for one door
// ─────────────────────────────────────────────────────────────────────────────

export interface CheckpointProgress {
  /** Individual: people expected. By dojo: clubs expected. */
  expected: number;
  arrived: number;
  /** Servings, at a meal door. Equal to `expected` at a day door. */
  expectedPortions: number;
}

export function checkpointProgress(
  checkpoint: Checkpoint,
  expected: ExpectedEntry[],
  tallies: DojoTally[],
  states: Map<string, SubjectState>
): CheckpointProgress {
  const expectedPortions = expected.reduce((sum, e) => sum + e.quantity, 0);

  if (checkpoint.mode === "dojo") {
    return {
      expected: tallies.filter((t) => t.expectedHeads > 0).length,
      arrived: tallies.filter((t) => t.checkedIn).length,
      expectedPortions,
    };
  }

  const arrived = expected.filter(
    (e) => subjectState(states, registrationSubjectKey(e.registrationId)).checkedIn
  ).length;
  return { expected: expected.length, arrived, expectedPortions };
}

// ─────────────────────────────────────────────────────────────────────────────
// Search
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Whether a name matches what somebody typed with one thumb, standing up.
 *
 * Every term has to hit the start of *some* word in the entry's key, which is
 * surname, forename and dojo id normalised through `nameKey` — so "chin"
 * finds Dakota Quimby, "dak qui" finds them too, and so does "qui dak". That
 * last one matters more than it looks: a `FRIDAY` tab's own headers are
 * `First Name | Last Name` above columns holding the surname and then the
 * forename, so even the people who built the sheet were not sure which order
 * they were in.
 *
 * Prefixes, never edit distance. A door has a real person standing at it who
 * can spell their own name if the first guess misses, and a fuzzy match that
 * confidently offers the wrong K. Oda is worse than one that offers nobody —
 * the same line `lib/names.ts` draws, for the same reason.
 */
export function matchesQuery(entry: Pick<ExpectedEntry, "searchKey">, query: string): boolean {
  // The comparison moved to `termsMatch` in `lib/names.ts` when `/next` needed
  // the same one over published names. The policy stayed here: an empty query
  // at the desk shows the whole expected list, which is the opposite of what a
  // public search box should do with one.
  return termsMatch(entry.searchKey, query);
}

// ─────────────────────────────────────────────────────────────────────────────
// Filters
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The four ways a volunteer needs to cut the list.
 *
 * `waived` is how the `sensei Sat` and `sensei_lunches` tabs are met — the
 * organizers plainly wanted the guest sensei visible as a group, and in this
 * app they are ordinary registrations with a fee waiver. A filter gives them
 * that group without a second list that can disagree with the first, which is
 * exactly the bug the derived shinpan roster replaced.
 */
export type CheckInFilter = "all" | "waiting" | "in" | "waived";

export const CHECK_IN_FILTER_LABEL: Record<CheckInFilter, string> = {
  all: "Everyone",
  waiting: "Not in yet",
  in: "Checked in",
  waived: "Guests",
};

export function passesFilter(
  entry: ExpectedEntry,
  filter: CheckInFilter,
  checkedIn: boolean
): boolean {
  switch (filter) {
    case "waiting":
      return !checkedIn;
    case "in":
      return checkedIn;
    case "waived":
      return entry.feeWaived;
    default:
      return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// What a record is allowed to be
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Client-generated ids are what make a retry idempotent, so they are checked
 * rather than trusted: the id lands in a Firestore document path.
 */
export const CHECK_IN_RECORD_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function checkInRecordProblems(input: {
  recordId: string;
  checkpoint: Checkpoint | undefined;
  mode: CheckInMode;
  registrationId?: string;
  dojoId: string;
}): string[] {
  const out: string[] = [];
  if (!CHECK_IN_RECORD_ID.test(input.recordId)) out.push("That is not a usable record id.");
  if (!input.checkpoint) out.push("That checkpoint is not part of this year.");
  else if (!input.checkpoint.enabled) out.push(`${input.checkpoint.label} is not being run this year.`);
  if (!input.dojoId) out.push("A check-in has to belong to a dojo.");

  // The mode decides the *unit*, so a record from the wrong one would fold into
  // a subject nothing else reads — a tick that appears to save and then is not
  // there, which is the failure this whole screen is built to avoid.
  if (input.mode === "individual" && !input.registrationId) {
    out.push("This door checks people in one at a time — the record needs a person.");
  }
  if (input.mode === "dojo" && input.registrationId) {
    out.push("This door checks whole dojos in — the record must not name one person.");
  }

  return out;
}
