import { isYouthDivision } from "@/lib/divisions";
import { occupiedRows, rowTime, type ScheduleGrid } from "@/lib/schedule-grid";
import { finalsHeldToEnd } from "@/lib/schedule-plan";
import type { CourtId, Division } from "@/types";

/**
 * The two rules a day has to obey, checked against the grid rather than assumed.
 *
 * Warnings, never refusals: an organizer standing in the hall may have a
 * reason, and the app's job is to make sure it is a decision rather than an
 * accident. Both are checked against whatever grid is on the screen — one
 * dragged together by hand, or loaded from before a rule existed.
 *
 * **There were three, and the third was a different question wearing this
 * one's clothes.** `lunchProblems` reported courts breaking at different times,
 * which was a symptom of a layout generator producing ragged lunches; lunch is
 * now a row across every column and cannot be ragged. What is left is the two
 * rules both printed programs actually obey.
 *
 * Pure, and checked by `npm run verify:schedule`.
 */

export interface RuleDivision {
  id: string;
  name: string;
  status: Division["status"];
  kind?: Division["kind"];
  order?: number;
  eligibility?: {
    ageMin?: number;
    ageMax?: number;
    rankMin?: number;
    rankMax?: number;
    gender?: string[];
  };
  /** Entrants who are also on the shinpan roster. */
  shinpanEntrants?: number;
}

export interface RuleInput {
  grid: ScheduleGrid;
  divisions: RuleDivision[];
  courts: CourtId[];
  /** How many can referee at all. Only used to soften a warning, never to raise one. */
  shinpanAvailable?: number;
  /** How many a running court needs. Three, typically. */
  shinpanPerCourt: number;
}

/** One definition, in `lib/divisions.ts`. This used to be a second copy of it. */
const isYouth = (d: RuleDivision) => isYouthDivision(d);
const isAdultTeam = (d: RuleDivision) => d.kind === "team" && !isYouth(d);

/**
 * The divisions whose entrants are the people refereeing everything else.
 *
 * **Derived, not thresholded.** The obvious implementation is "rank floor of 4
 * dan or above", because every one of five court panels is 4 Dan and
 * above. But a magic 4 gets Women's 3 Dan and above wrong — a division whose
 * entrants are largely 4 dan and up, and which are held to the end with the
 * other four — and it breaks in the first year the grade bands move.
 *
 * `finalsHeldToEnd` already picks exactly this set from eligibility: the top
 * grade for each gender, plus both seniors. Those are the five, they are
 * the divisions the whole hall watches, and they are the divisions made of the
 * people in the panel boxes. It is the same question, so it is the same answer.
 */
function highGradeIds(divisions: RuleDivision[]): Set<string> {
  return new Set(
    finalsHeldToEnd(divisions)
      .filter((d) => d.kind !== "team")
      .map((d) => d.id)
  );
}

/** Every division on the grid, by id, so a rule can ask what a block is. */
function divisionsOnGrid(input: RuleInput) {
  const byId = new Map(input.divisions.map((d) => [d.id, d]));
  return { byId, highGrade: highGradeIds(input.divisions) };
}

/**
 * Every individual division finishes before the first team match.
 *
 * A team is five people who have each fought their own division first. A team
 * match called while another court is still running individuals is a match
 * somebody has to be in two places for — and the person it strands is usually
 * the strongest competitor in the hall, who is in both.
 *
 * **Checked from position, not from projected minutes.** Both printed programs
 * put TEAM A–E as the last row on every court without exception, and "the teams
 * are not last on court C" is true in February, when no minute of the day is
 * known yet. The old version compared block start times, which meant the rule
 * could only fire once the estimate was good enough to be compared.
 */
export function teamOverlapProblems(input: RuleInput): string[] {
  const { byId } = divisionsOnGrid(input);
  const isTeamCell = (divisionId: string | undefined) => {
    const division = divisionId ? byId.get(divisionId) : undefined;
    return division ? isAdultTeam(division) : false;
  };

  const anyTeams = input.grid.cells.some((c) => isTeamCell(c.block.divisionId));
  if (!anyTeams) return [];

  const out: string[] = [];
  for (const court of input.courts) {
    const column = input.grid.cells
      .filter((c) => c.court === court)
      .sort((a, b) => a.row - b.row);
    if (!column.length) continue;

    // Everything after the first team block on this court that is not itself a
    // team block. A break is allowed to be there; a division is not.
    const firstTeam = column.findIndex((c) => isTeamCell(c.block.divisionId));
    if (firstTeam < 0) continue;

    const after = column
      .slice(firstTeam + 1)
      .filter((c) => c.block.kind === "division" && !isTeamCell(c.block.divisionId))
      .map((c) => byId.get(c.block.divisionId!)?.name ?? c.block.divisionId!);

    if (after.length) {
      out.push(
        `Court ${court} runs ${after.join(", ")} after the teams have started. A team is five people who each have their own division to fight first.`
      );
    }
  }

  return out;
}

/**
 * The high-grade individual divisions do not all run at once.
 *
 * An organizer's own words: *"confirm we aren't playing all high level indivs
 * at the same time."* The reason is the roster. A program printed five panels of
 * nineteen to twenty-one names, one per court for the whole day, every one of
 * them 4 Dan and above — which is to say **each high-grade division's entrants
 * are the other high-grade divisions' referees.** Two of them in the same half
 * hour is two courts drawing panels from people who are on the floor.
 *
 * **Per row, not per minute.** The version this replaces walked every block
 * edge in the day, drained a global pool of referees, and reported the single
 * worst instant — *"at 12:45 the hall is 4 shinpan short"*. That is a precision
 * the estimate cannot support and a moment nobody can act on. A half-hour band
 * is a thing an organizer can look at and move something out of.
 */
export function shinpanRowProblems(input: RuleInput): string[] {
  const { byId, highGrade } = divisionsOnGrid(input);
  const out: string[] = [];

  for (const { row, on } of occupiedRows(input.grid)) {
    const running = [
      ...new Map(
        on
          .filter((o) => o.block.kind === "division" && o.block.divisionId)
          .map((o) => [o.block.divisionId!, byId.get(o.block.divisionId!)])
          .filter((entry): entry is [string, RuleDivision] => entry[1] != null)
      ).values(),
    ];

    const high = running.filter((d) => highGrade.has(d.id));
    if (high.length < 2) continue;

    out.push(
      `${rowTime(row, input.grid.dayStart)}: ${high
        .map((d) => d.name)
        .join(" and ")} are running together, and their entrants are each other's shinpan.`
    );
  }

  // One sentence per collision would be four sentences for one two-hour
  // overlap. The first is the one to act on, and the count says how long it
  // lasts.
  if (out.length <= 1) return out;
  return [`${out[0]} Same again for ${out.length - 1} more half-hour${out.length === 2 ? "" : "s"}.`];
}

/**
 * How many referees a row needs against how many are not competing in it.
 *
 * Reported alongside the collision rule rather than instead of it, and only
 * when a roster size is actually known. This is the aggregate version of the
 * same constraint and it is the weaker of the two — the hall is rarely short in
 * total, it is short *on a particular court*, which is what the rule above
 * catches.
 */
export function shinpanSupplyProblems(input: RuleInput): string[] {
  if (!input.shinpanAvailable) return [];
  const { byId } = divisionsOnGrid(input);

  for (const { row, on } of occupiedRows(input.grid)) {
    const divisions = [
      ...new Map(
        on
          .filter((o) => o.block.kind === "division" && o.block.divisionId)
          .map((o) => [o.block.divisionId!, byId.get(o.block.divisionId!)])
          .filter((entry): entry is [string, RuleDivision] => entry[1] != null)
      ).values(),
    ];
    if (!divisions.length) continue;

    const courtsRunning = new Set(
      on.filter((o) => o.block.kind === "division").map((o) => o.court)
    ).size;
    // Somebody competing cannot also be refereeing. Counted once per division,
    // not once per court, because a division split across courts is one field.
    const competing = divisions.reduce((n, d) => n + (d.shinpanEntrants ?? 0), 0);
    const short = courtsRunning * input.shinpanPerCourt - (input.shinpanAvailable - competing);

    if (short > 0) {
      return [
        `${rowTime(row, input.grid.dayStart)}: ${courtsRunning} courts running needs ${
          courtsRunning * input.shinpanPerCourt
        } shinpan, and ${competing} of the roster are competing in ${divisions
          .map((d) => d.name)
          .join(", ")} — ${short} short.`,
      ];
    }
  }

  return [];
}

/** Everything the grid is breaking, worst first. */
export function hallProblems(input: RuleInput): string[] {
  return [
    ...teamOverlapProblems(input),
    ...shinpanRowProblems(input),
    ...shinpanSupplyProblems(input),
  ];
}

/**
 * The rows a rule is unhappy about, for shading them.
 *
 * The rule text says what is wrong; this says *where*, so the grid can mark the
 * band rather than making somebody read a sentence at the bottom of the page
 * and then find the row it means. Job 5 is a thing you look at.
 */
export function troubledRows(input: RuleInput): Set<number> {
  const { byId, highGrade } = divisionsOnGrid(input);
  const out = new Set<number>();

  for (const { row, on } of occupiedRows(input.grid)) {
    const high = [
      ...new Map(
        on
          .filter((o) => o.block.kind === "division" && o.block.divisionId)
          .map((o) => [o.block.divisionId!, byId.get(o.block.divisionId!)])
          .filter((entry): entry is [string, RuleDivision] => entry[1] != null)
      ).values(),
    ].filter((d) => highGrade.has(d.id));
    if (high.length >= 2) out.add(row);
  }

  return out;
}
