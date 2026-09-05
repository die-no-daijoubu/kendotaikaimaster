/**
 * How long a division takes and how many courts it wants.
 *
 * Split out of `schedule-plan.ts`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { poolCountFor } from "@/lib/brackets";
import { groupSizes, roundRobinMatches } from "./index";
import { stageMatchMinutes, type PaceInput } from "@/lib/match-time";
import { SPLIT_LABELS, type BracketFormat, type CourtId, type Division, type ScheduleBlock, type SplitLabel } from "@/types";

/**
 * Every match this division will produce, drawn or not.
 *
 * Deliberately the *whole* division, including the finals, whichever court
 * they end up on. What lands on one court is `matchesPerCourt` below.
 */
export function estimatedMatches(
  division: Pick<Division, "format">,
  entrants: number
): number {
  const format = division.format;
  if (!format || entrants < 2) return 0;

  switch (format.type) {
    case "single-elim":
      // A knockout of n is always n-1 matches, however it is split: every
      // match eliminates exactly one person and all but one are eliminated.
      return entrants - 1 + (format.thirdPlace ? 1 : 0);

    case "double-elim": {
      /*
       * A qualifying round, a crossing round, then a knockout.
       *
       * n entrants pair into floor(n/2) qualifying matches and the same number
       * of crossing matches — everybody fights twice. The floor(n/2) survivors
       * then fight a knockout, which is one match fewer than its entrants. An
       * odd entrant byes into that knockout, so they add to it without adding a
       * qualifying match.
       */
      const pairs = Math.floor(entrants / 2);
      const survivors = pairs + (entrants % 2);
      return pairs * 2 + Math.max(0, survivors - 1);
    }

    case "round-robin": {
      const pools = groupSizes(entrants, format.groups).reduce(
        (n, size) => n + roundRobinMatches(size),
        0
      );
      const knockout =
        format.knockout === "semis-and-final" ? 3 : format.knockout === "final" ? 1 : 0;
      return pools + knockout;
    }

    case "seeded": {
      const seeding = format.seedingMatches === "round-robin" ? roundRobinMatches(entrants) : 0;
      return seeding + Math.max(0, Math.min(format.seedCount, entrants) - 1);
    }

    case "seeded-pools": {
      // Every pool played out, then a knockout between the qualifiers. The
      // knockout is one match short of its field however the byes fall, so the
      // pool count and the advancement rule are all it takes.
      const pools = poolCountFor(entrants, format.poolSize);
      const poolMatches = groupSizes(entrants, pools).reduce(
        (n, size) => n + roundRobinMatches(size),
        0
      );
      const qualifiers = Math.min(pools * format.advancePerPool, entrants);
      return poolMatches + Math.max(0, qualifiers - 1) + (format.thirdPlace ? 1 : 0);
    }
  }
}

/**
 * What one of its courts is expected to run.
 *
 * A knockout split in two does not halve into two independent halves — the
 * final still has to be fought somewhere — so the pieces are sized from the
 * bucket each court actually draws and the leftover rounds are counted once.
 */
export function matchesPerCourt(
  division: Pick<Division, "format">,
  entrants: number,
  courts: number
): number {
  const total = estimatedMatches(division, entrants);
  const pieces = Math.max(1, courts);
  if (pieces === 1 || total === 0) return total;

  if (division.format?.type === "single-elim") {
    // Each court draws its share and fights it down to one, which is
    // (bucket - 1) matches. Whatever is left over is the cross-court rounds.
    const bucket = Math.ceil(entrants / pieces);
    return Math.max(1, bucket - 1);
  }

  return Math.ceil(total / pieces);
}

/**
 * The match counts a court's share can be cut at without cutting a round open.
 *
 * A division paused for lunch runs as many matches as fit before the break, and
 * that boundary usually lands in the middle of something: a knockout with three
 * of its eight first-round matches still to fight, or a pool with two pairs left
 * to meet. It is legal — the bracket does not care — but it is worse to run,
 * because the round cannot be posted, the next round cannot be called, and the
 * people in it cannot be told when to come back.
 *
 * So the screen says where the tidy cuts are and lets an organizer take one.
 * Cumulative counts, in order: after 8 matches a first round of sixteen is
 * complete; after 12, the quarters as well.
 *
 * Returns an empty list where the question does not arise — a division with no
 * shape set, or one small enough that the whole thing is one round.
 */
export function cleanSplits(
  division: Pick<Division, "format">,
  entrants: number,
  courts: number
): number[] {
  const format = division.format;
  if (!format || entrants < 2) return [];

  const out: number[] = [];
  let running = 0;

  if (format.type === "single-elim") {
    // What one court draws, fought down to one. Rounds halve each time.
    let inRound = Math.ceil(entrants / Math.max(1, courts));
    while (inRound > 1) {
      const matches = Math.floor(inRound / 2);
      running += matches;
      out.push(running);
      inRound = Math.ceil(inRound / 2);
    }
    // The last entry is the whole thing, which is not a *split*.
    out.pop();
    return out;
  }

  if (format.type === "round-robin") {
    // A group at a time. Everybody in a group has to meet everybody, so the
    // only tidy cut is between groups.
    for (const size of groupSizes(entrants, format.groups)) {
      running += roundRobinMatches(size);
      out.push(running);
    }
    out.pop();
    return out;
  }

  if (format.type === "double-elim") {
    // Two clean cuts: after everybody has qualified, and after the crossing
    // round. Neither can be split further — the next round's names come from
    // the previous one's results.
    const pairs = Math.floor(entrants / 2);
    return pairs > 0 ? [pairs, pairs * 2] : [];
  }

  if (format.type === "seeded-pools") {
    // A pool at a time, same as a round-robin: everybody in a pool has to meet
    // everybody, so the tidy cuts are between pools. The knockout after them
    // cannot start until the last pool is totalled, which is the final cut.
    for (const size of groupSizes(entrants, poolCountFor(entrants, format.poolSize))) {
      running += roundRobinMatches(size);
      out.push(running);
    }
    return out;
  }

  // A seeded draw is the seeding round, then the knockout. One clean cut.
  const seeding = format.seedingMatches === "round-robin" ? roundRobinMatches(entrants) : 0;
  return seeding > 0 ? [seeding] : [];
}

/**
 * Roughly how long one court's share of a division takes.
 *
 * The same arithmetic the day-of projection uses for a nominal match, times
 * the matches that court is expected to run. It is what sizes the cards on the
 * grid, so a division that will take three hours looks like three hours.
 */
export function estimatedBlockMinutes(
  division: Pick<Division, "format" | "shiai">,
  entrants: number,
  courts: number,
  schedule: PaceInput
): number {
  const perMatch = stageMatchMinutes(division, "pool", schedule);
  return matchesPerCourt(division, entrants, courts) * perMatch;
}

// ─────────────────────────────────────────────────────────────────────────────
// Which courts a division runs on
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The courts each division sits on, left to right.
 *
 * Court order, not block order: the split labels follow the grid the way it is
 * read, so the A half is on the leftmost court it occupies. That is what the
 * printed program prints — "Men's kyu A" on court A, "Men's kyu B" on court B —
 * and it means an organizer never has to be told which piece is which.
 */
export function courtsByDivision(blocks: ScheduleBlock[]): Map<string, CourtId[]> {
  const out = new Map<string, CourtId[]>();
  for (const block of blocks) {
    if (block.kind !== "division" || !block.divisionId) continue;
    const courts = out.get(block.divisionId) ?? [];
    if (!courts.includes(block.court)) courts.push(block.court);
    out.set(block.divisionId, courts);
  }
  for (const [id, courts] of out) out.set(id, [...courts].sort());
  return out;
}

/** The label a block carries, from its position in its division's court list. */
export function splitLabelFor(courts: CourtId[], court: CourtId): SplitLabel | undefined {
  if (courts.length < 2) return undefined;
  const index = courts.indexOf(court);
  return index < 0 ? undefined : SPLIT_LABELS[index];
}

/**
 * Stamp every block with the label its position implies.
 *
 * Derived rather than chosen, because a hand-picked label is a second opinion
 * about something the grid already states. Done on save, so what is stored
 * matches what the screen showed.
 */
export function labelBlocks(blocks: ScheduleBlock[]): ScheduleBlock[] {
  const courts = courtsByDivision(blocks);
  return blocks.map((block) => {
    const label =
      block.kind === "division" && block.divisionId
        ? splitLabelFor(courts.get(block.divisionId) ?? [], block.court)
        : undefined;
    // Rebuilt rather than patched: a division pulled back onto one court has to
    // *lose* its label, and Firestore will not take an explicit undefined.
    const rest = { ...block };
    delete rest.splitLabel;
    return label ? { ...rest, splitLabel: label } : rest;
  });
}

/**
 * A division's format, updated to match where the grid puts it.
 *
 * Returns `undefined` when nothing needs to change, so a save can write only
 * the divisions that actually moved.
 */
export function formatForCourts(
  format: BracketFormat | undefined,
  courts: CourtId[]
): BracketFormat | undefined {
  if (!format || !courts.length) return undefined;

  if (format.type === "single-elim") {
    const splits = courts.slice(0, SPLIT_LABELS.length).map((court, i) => ({
      label: SPLIT_LABELS[i],
      court,
    }));
    const same =
      splits.length === format.splits.length &&
      splits.every((s, i) => format.splits[i]?.court === s.court && format.splits[i]?.label === s.label);
    return same ? undefined : { ...format, splits };
  }

  // A matrix and a seeded draw run on one court: their whole point is that
  // everybody in the group meets everybody, which cannot happen in two halls.
  return format.court === courts[0] ? undefined : { ...format, court: courts[0] };
}

export interface PlanDivision {
  id: string;
  name: string;
  status: Division["status"];
  format?: BracketFormat;
  entrants: number;
}

/**
 * What is wrong with the grid as an *assignment*, in words.
 *
 * Separate from `scheduleProblems`, which is about the grid as a running order.
 * These are the ones that would produce a bracket nobody can fight.
 */
export function assignmentProblems(
  blocks: ScheduleBlock[],
  divisions: PlanDivision[]
): string[] {
  const courts = courtsByDivision(blocks);
  const out: string[] = [];

  for (const division of divisions) {
    if (division.status !== "active") continue;
    const on = courts.get(division.id);
    if (!on?.length) continue;

    if (division.format && division.format.type !== "single-elim" && on.length > 1) {
      out.push(
        `${division.name} is a ${division.format.type === "round-robin" ? "matrix" : "seeded draw"} and cannot be split — it is on ${on.length} courts.`
      );
    }
    if (on.length > 1 && division.entrants > 0 && division.entrants < on.length * 2) {
      out.push(
        `${division.name} has ${division.entrants} entered across ${on.length} courts — some would have nobody to fight.`
      );
    }
    if (division.format?.type === "single-elim" && on.length > 1) {
      const power = Math.log2(on.length);
      if (!Number.isInteger(power)) {
        out.push(
          `${division.name} is split across ${on.length} courts, which cannot meet evenly — 2 or 4 can.`
        );
      }
    }
    if (!division.format) {
      out.push(`${division.name} is on the grid but has no bracket shape set yet.`);
    }
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Proposing a format
// ─────────────────────────────────────────────────────────────────────────────
