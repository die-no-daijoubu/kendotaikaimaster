import { SCHEDULE_DEFAULTS, parseClock, projectSchedule } from "@/lib/schedule";
import { breakPositionFor, layOutGrid } from "@/lib/schedule-grid";
import {
  fillEmptyCourts,
  finalsHeldToEnd,
  type FillDivision,
  type FillOptions,
} from "@/lib/schedule-plan";
import type { CourtId, ScheduleBlock, TournamentSchedule } from "@/types";

/**
 * A whole day, laid out from nothing — and the block-order primitives the
 * schedule screen shares with it.
 *
 * **This is not a fourth layout generator.** The three that were removed each
 * threw an existing grid away and rebuilt it, under labels that read like
 * suggestions; `fillEmptyCourts` replaced them precisely because it only ever
 * adds. What is here is the three buttons on the schedule screen — *Fill the
 * empty courts*, *Lunch*, *Finals row* — pressed in order against an **empty**
 * grid, which is a different thing: there is nothing of anybody's to destroy.
 *
 * It exists because two callers need the same answer. A demo tournament has to
 * arrive with a day already laid out or its schedule page is a blank grid, and
 * a demo laid out by a rule the app does not have is a shop window showing
 * something the app itself would never produce. So the seed presses the same
 * three buttons, through the same functions, and the grid it writes is the grid
 * an organizer would get.
 *
 * The order primitives — `onCourt`, `renumberCourt`, `insertBlock`,
 * `nextBlockId` — live here rather than in the editor's hook because both need
 * them and two implementations of "insert between 10 and 20" would eventually
 * disagree about where the block went.
 *
 * Pure, and checked by `npm run verify:schedule`.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Block order
// ─────────────────────────────────────────────────────────────────────────────

/** One court's blocks, in order. */
export function onCourt(blocks: ScheduleBlock[], court: CourtId): ScheduleBlock[] {
  return blocks.filter((b) => b.court === court).sort((a, b) => a.order - b.order);
}

/** Renumber one court so its blocks read 10, 20, 30 whatever happened to them. */
export function renumberCourt(blocks: ScheduleBlock[], court: CourtId): ScheduleBlock[] {
  const ordered = onCourt(blocks, court);
  const numbered = new Map(ordered.map((block, i) => [block.id, (i + 1) * 10]));
  return blocks.map((b) => (numbered.has(b.id) ? { ...b, order: numbered.get(b.id)! } : b));
}

/**
 * Insert `block` into `court` before the block at `index`, then tidy the
 * court's numbers.
 *
 * Half-steps, then renumber: inserting "between 10 and 20" needs a number that
 * exists, and 15 always does. Gaps and ties are the two ways a hand-maintained
 * order goes wrong, and both are invisible until two blocks swap places on
 * their own.
 */
export function insertBlock(
  blocks: ScheduleBlock[],
  block: ScheduleBlock,
  court: CourtId,
  index: number
): ScheduleBlock[] {
  const column = onCourt(blocks, court);
  const before = column[index - 1]?.order ?? 0;
  const after = column[index]?.order ?? before + 20;
  return renumberCourt([...blocks, { ...block, court, order: (before + after) / 2 }], court);
}

/** The first `blk-n` nothing on the grid is using. */
export function nextBlockId(blocks: ScheduleBlock[]): string {
  const used = new Set(blocks.map((b) => b.id));
  for (let n = 1; n < 1000; n += 1) {
    if (!used.has(`blk-${n}`)) return `blk-${n}`;
  }
  return `blk-${used.size + 1000}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// The two fixed points in a day
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The time lunch aims for.
 *
 * A target for *placing* the lunch row, never a time written onto it. The
 * program's own words are "LUNCH will be around 12:00pm — please wait for
 * announcement", and *"aim for noon but it can be earlier or later depending on
 * that year's numbers"*. `breakPositionFor` takes it from here and returns a
 * position; where lunch actually lands is what the grid then reports.
 */
export const LUNCH_TARGET = 12 * 60;

/** How long the hall eats for. */
export const LUNCH_MINUTES = 45;

/** What the row is called, on the grid and on the public page. */
export const LUNCH_LABEL = "Lunch";

/**
 * How long the finals row is allowed, per division held back to it.
 *
 * One four-minute final plus its bowing, its announcement and the walk on, for
 * each of the five. It sizes a row on a grid; it is not a promise.
 */
export const FINALS_MINUTES_EACH = 8;

/**
 * The finals row: the divisions the whole hall watches, at a called time.
 *
 * A **ceremony** rather than a set of division blocks, and deliberately so. It
 * claims no matches — the finals themselves are drawn wherever their format
 * says, and a block that reabsorbed them would be claiming to run matches that
 * are on another court's sheet. What this row carries is the announcement:
 * these five, here, at this time.
 *
 * `pinnedRule: "fixed"` because it is a *called* time. A court that cannot
 * reach it is a problem somebody has to know about at 3pm, which is what
 * `lateBy` on the projection is for — unlike lunch, which is "around noon" and
 * where arriving late is simply a later lunch.
 */
export function finalsRowBlock(input: {
  id: string;
  court: CourtId;
  order: number;
  held: { name: string; shortName?: string }[];
  at?: string;
}): ScheduleBlock {
  return {
    id: input.id,
    court: input.court,
    order: input.order,
    kind: "ceremony",
    label: `Finals — ${input.held.map((d) => d.shortName ?? d.name).join(", ")}`,
    minutes: input.held.length * FINALS_MINUTES_EACH,
    pinnedStart: input.at ?? SCHEDULE_DEFAULTS.endsBy,
    pinnedRule: "fixed",
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// The whole day
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Everything the three steps need about one division, and nothing more.
 *
 * `FillDivision` is the court decision's half — status, kind, eligibility,
 * entrants, format. The name is the finals row's, and `shiai` (already on
 * `FillDivision`) is what the projection sizes a block with.
 */
export type DayDivision = FillDivision & { name: string; shortName?: string };

export interface LayOutDayInput {
  divisions: DayDivision[];
  courts: CourtId[];
  /** The two numbers the projection needs, and the time the hall is called for. */
  schedule: Pick<TournamentSchedule, "startsAt" | "turnaroundMinutes"> & { endsBy?: string };
  /** Passed straight to `fillEmptyCourts` — the women's court is a preference. */
  fill?: FillOptions;
  /** Where lunch aims for. Only moved by a check that wants to prove it moves. */
  lunchTarget?: number;
  lunchMinutes?: number;
}

/**
 * Fill the courts, put lunch where each court crosses noon, and call the finals.
 *
 * Three steps, in the order an organizer does them, because each needs the one
 * before it:
 *
 *   1. **Fill.** `fillEmptyCourts` deals the divisions in `sortForRunning`'s
 *      order onto the courts, reserving one for the children and one for the
 *      adult women's divisions. It decides court and sequence and nothing else.
 *   2. **Lunch.** Where a court crosses noon is only knowable once that court
 *      has something on it, so this projects the filled grid — with no matches,
 *      which is the February case and the honest one for a day nobody has
 *      drawn — and asks `breakPositionFor` where in each column the row goes.
 *      One block per court, tied by a `groupId`, because lunch is one
 *      announcement to the whole room but each court's clock has to stop for it.
 *   3. **The finals.** One ceremony row on the first court, at `endsBy`.
 *
 * Returns blocks only. It writes nothing, touches no division's format, and
 * has no opinion about what has already been laid out — pass it an empty hall
 * or do not pass it anything.
 */
export function layOutDay(input: LayOutDayInput): ScheduleBlock[] {
  const { divisions, courts, schedule } = input;
  if (!courts.length) return [];

  const filled = fillEmptyCourts([], divisions, courts, schedule, input.fill ?? {});

  // Where each court crosses noon. No matches: in February there are none, and
  // the estimate from the entry counts is what the whole grid is built on.
  const projection = projectSchedule({
    schedule: {
      blocks: filled,
      startsAt: schedule.startsAt,
      turnaroundMinutes: schedule.turnaroundMinutes,
    },
    matches: [],
    divisions,
  });
  const dayStart = parseClock(schedule.startsAt) ?? parseClock(SCHEDULE_DEFAULTS.startsAt)!;
  const grid = layOutGrid(projection, dayStart, courts);

  const groupId = "lunch";
  let blocks = filled;
  for (const court of courts) {
    // Read off the grid built from the *filled* columns, not from the blocks as
    // they grow: a court whose lunch has already been inserted would otherwise
    // be measured with the break in it and put the next one somewhere else.
    const at = breakPositionFor(grid, court, input.lunchTarget ?? LUNCH_TARGET);
    blocks = insertBlock(
      blocks,
      {
        id: nextBlockId(blocks),
        court,
        order: 0,
        kind: "break",
        label: LUNCH_LABEL,
        minutes: input.lunchMinutes ?? LUNCH_MINUTES,
        groupId,
      },
      court,
      at
    );
  }

  const held = finalsHeldToEnd(divisions);
  if (held.length) {
    const court = courts[0];
    blocks = [
      ...blocks,
      finalsRowBlock({
        id: nextBlockId(blocks),
        court,
        order: (onCourt(blocks, court).at(-1)?.order ?? 0) + 10,
        held,
        ...(schedule.endsBy ? { at: schedule.endsBy } : {}),
      }),
    ];
  }

  return blocks;
}
