/**
 * The order divisions run in, and which are held to the end.
 *
 * Split out of `schedule-plan.ts`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import type { PaceInput } from "@/lib/match-time";
import type { BracketFormat, CourtId, Division, ScheduleBlock } from "@/types";


import { courtsByDivision, estimatedBlockMinutes, labelBlocks, type PlanDivision } from "./estimates";
import { FORMAT_THRESHOLDS_LONG, FORMAT_THRESHOLDS_SHORT, isSenior, isYouth, proposeFormat, rankFloor, type FormatProposal, type FormatThresholds } from "./proposals";

/**
 * The top adult individual division for each gender.
 *
 * Whichever of a gender's adult, non-senior individual divisions has the
 * highest rank floor — which picks Women's 3 Dan and above and Men's 5 Dan and
 * above without either being named anywhere, and keeps picking the right pair
 * in a year where the grade bands move. An open division has no gender and is
 * not "the top men's" or "the top women's" anything.
 *
 * One definition, read by both the running order and the finals held to the
 * end, because in both cases it is the same question: which divisions hold the
 * people the rest of the hall is refereed by.
 */
function topGradePerGender<
  T extends {
    kind?: Division["kind"];
    eligibility?: {
      ageMin?: number;
      ageMax?: number;
      rankMin?: number;
      rankMax?: number;
      gender?: string[];
    };
  },
>(divisions: T[]): Set<T> {
  const byGender = new Map<string, T[]>();
  for (const division of divisions) {
    if (division.kind === "team" || isYouth(division) || isSenior(division)) continue;
    for (const gender of division.eligibility?.gender ?? []) {
      byGender.set(gender, [...(byGender.get(gender) ?? []), division]);
    }
  }

  const out = new Set<T>();
  for (const group of byGender.values()) {
    const top = [...group].sort((a, b) => rankFloor(b) - rankFloor(a))[0];
    if (top) out.add(top);
  }
  return out;
}

/**
 * Put divisions in the order they should be called.
 *
 * **One order, and it is the organizers' own.** This was once a selector
 * offering "lowest rank first", "4 Dan and above first" and "seniors first",
 * each with a sentence arguing for it; that became a single order read off the
 * two printed programs — the children, then up the grades, the teams last.
 * Asked directly, the organizers gave an order that is all three of the
 * selector's options in sequence, and it is this:
 *
 *   - **The children first**, together, on a court of their own. They cannot
 *     spend nine hours in a gym and their families leave when they are done.
 *     Youngest to oldest, then the youth teams, which the division order
 *     already gives.
 *   - **Then the seniors**, then **the top grade for each gender**. Reading it
 *     off the printed grid got this backwards — those divisions *finish* last,
 *     so they looked as though they ran last. They start first.
 *   - **Then lowest to highest rank**, kyu opening.
 *   - **The adult teams last.** A team match needs five people who have each
 *     finished their own division, and the team final is what the hall stays to
 *     watch. The youth team divisions are children's divisions fought in
 *     threes, and are caught by the first rule.
 *
 * The best kendo still closes the hall: the divisions that open the day are
 * exactly the ones whose **finals** are held to the end — see
 * `finalsHeldToEnd`, which is the other half of this decision.
 *
 * **What it costs, said out loud.** Those same divisions hold the people the
 * other courts referee with, so opening the day with all of them puts several
 * on the floor in the same half hour. That is what `shinpanRowProblems` reports
 * — a warning against this very order, and correctly. It is not resolved here,
 * because it is not this function's to resolve: the sequence is the organizers'
 * and the rule tells them what it will cost on the morning.
 *
 * This decides the *sequence*, never which court anything is on. That is job 3
 * and it is done by dragging.
 */
export function sortForRunning<
  T extends {
    id: string;
    order?: number;
    kind?: Division["kind"];
    eligibility?: {
      ageMin?: number;
      ageMax?: number;
      rankMin?: number;
      rankMax?: number;
      gender?: string[];
    };
  },
>(divisions: T[]): T[] {
  // Identity, not id: the set holds members of this very array.
  const top = topGradePerGender(divisions);

  const band = (division: T): number => {
    if (isYouth(division)) return 0;
    if (division.kind === "team") return 4;
    if (isSenior(division)) return 1;
    if (top.has(division)) return 2;
    return 3;
  };

  return [...divisions].sort(
    (a, b) =>
      band(a) - band(b) ||
      // Inside a band, always up the grades. The division order breaks a tie so
      // two divisions at the same grade keep the program's sequence.
      rankFloor(a) - rankFloor(b) ||
      (a.order ?? 0) - (b.order ?? 0)
  );
}


/**
 * The divisions whose finals are held back to the end of the day.
 *
 * A printed program's own list, and the organizers': **the senior divisions, the top grade
 * for each of men and women, and the adult team final** — 5:30 PM on court A,
 * "Women's 3 Dan+, Women's Senior, Men's 4 Dan+, Men's Senior, Team".
 *
 * Worked out from the eligibility rather than from names, so it survives a
 * rename and a year where the grade bands move: the top grade for a gender is
 * whichever of its adult individual divisions has the highest rank floor, which
 * picks Women's 3 Dan and above and Men's 4 Dan and above without either being
 * named anywhere.
 *
 * Everything else keeps its final in place, on its own court, when the bracket
 * reaches it — which is the whole reason this is a short list.
 *
 * These are the same divisions `sortForRunning` opens the day with — one set,
 * asked from both ends. They run first and their finals are held back, which is
 * how the hall can close on the best kendo without the best kendo being the
 * last thing to *start*.
 */
export function finalsHeldToEnd<
  T extends {
    id: string;
    kind?: Division["kind"];
    status: Division["status"];
    order?: number;
    eligibility?: {
      ageMin?: number;
      ageMax?: number;
      rankMin?: number;
      rankMax?: number;
      gender?: string[];
    };
  },
>(divisions: T[]): T[] {
  const adults = divisions.filter((d) => d.status === "active" && !isYouth(d));
  const out = new Set<T>();

  for (const division of adults) {
    // The adult team final. The youth team divisions are already excluded.
    if (division.kind === "team") out.add(division);
    // Both senior divisions: an age band rather than a grade band.
    if (isSenior(division)) out.add(division);
  }

  // The top grade for each gender — the same set `sortForRunning` opens the day
  // with, because it is the same question asked from the other end.
  for (const division of topGradePerGender(adults)) out.add(division);

  return [...out].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/**
 * The children's divisions, in the order they are run.
 *
 * Identified by having an **upper age limit**, which is what actually makes a
 * division a youth one — matching on the word "Youth" in the name would break
 * the first time somebody renames one, and the age rule is already the thing
 * registration enforces. Ordered by the division order, which is the order the
 * printed program prints: Freshman, Junior, Senior girls, Senior boys, then the
 * youth teams.
 *
 * They are run together, on one court, to be finished before lunch: the
 * children are the ones who cannot spend nine hours in a gym, and their
 * families leave once they are done.
 */
export function youthDivisions<T extends { status: Division["status"]; order?: number }>(
  divisions: (T & { eligibility?: { ageMax?: number } })[]
): T[] {
  return divisions
    .filter((d) => d.status === "active" && (d.eligibility?.ageMax ?? 99) <= 17)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/**
 * The adult women's individual divisions — women's court.
 *
 * A preference, not a rule: one year ran every one of these on court C, another spread
 * them across A and B, so `fillEmptyCourts` only clusters them when asked.
 * Gender alone is not enough — an open division has no gender and a women's
 * *team* is not a thing this app models, `Teams` is open — so this is adult,
 * individual, and bound to women only.
 *
 * Callers pass divisions already through `sortForRunning`; filtering that list
 * rather than re-sorting is what keeps the women's court running the same order
 * as the rest of the hall — the senior, then the top grade, then up from kyu —
 * without a second copy of `rankFloor` here.
 */
export function womensCourtDivisions<
  T extends {
    status: Division["status"];
    kind?: Division["kind"];
    eligibility?: { ageMax?: number; gender?: string[] };
  },
>(divisions: T[]): T[] {
  return divisions.filter(
    (d) =>
      d.status === "active" &&
      d.kind !== "team" &&
      !isYouth(d) &&
      d.eligibility?.gender?.length === 1 &&
      d.eligibility.gender[0] === "W"
  );
}

/**
 * The court the children run on: **the last one in use**.
 *
 * D in a four-court hall, E in a five-court one. The organizers' convention is
 * a *position* and not a letter — the children's court is the far end of the
 * row, wherever that is in a given year — so it is read off the courts in use
 * rather than named.
 */
export function youthCourtFor(courts: CourtId[]): CourtId | undefined {
  return courts[courts.length - 1];
}

/**
 * The court the adult women's divisions run on: **court B**.
 *
 * This one *is* a letter. One year ran them on C and the organizers have since
 * settled on B, so it is stated rather than derived; a year that drops B from
 * the courts in use falls back to the emptiest court, the way it worked before.
 */
export const WOMENS_COURT: CourtId = "B";

/** Divisions the grid has not placed yet. The tray on the schedule screen. */
export function unplacedDivisions(
  blocks: ScheduleBlock[],
  divisions: PlanDivision[]
): PlanDivision[] {
  const courts = courtsByDivision(blocks);
  return divisions.filter((d) => d.status === "active" && !courts.get(d.id)?.length);
}

// ─────────────────────────────────────────────────────────────────────────────
// Filling the empty courts
// ─────────────────────────────────────────────────────────────────────────────

export interface FillDivision {
  id: string;
  status: Division["status"];
  order?: number;
  kind?: Division["kind"];
  eligibility?: {
    ageMin?: number;
    ageMax?: number;
    rankMin?: number;
    rankMax?: number;
    gender?: string[];
  };
  entrants: number;
  format?: BracketFormat;
  shiai?: Division["shiai"];
}

export interface FillOptions {
  /**
   * Cluster the adult women's divisions onto one court.
   *
   * On by default — it is what the organizers usually want, and it is what
   * `womensCourtDivisions` exists for. Off falls back to the ordinary
   * least-loaded packing, which is what one year actually ran.
   */
  womensCourt?: boolean;
}

/**
 * Deal the unplaced divisions onto the emptiest courts.
 *
 * **It only ever adds.** Nothing already on the grid moves, changes court, or
 * changes shape. That is the whole difference between this and the three
 * whole-day layout generators it replaces, each of which threw the entire grid
 * away and rebuilt it — which is the most destructive act the screen offered,
 * offered three times, under labels that read like suggestions.
 *
 * It also never touches a division's *format* or how many courts it is split
 * across. Those are jobs 1 and 2, they are decisions with reasons attached, and
 * a button that silently re-decides them for sixteen divisions produces a grid
 * nobody can argue with. It answers jobs 3 and 4 only: which court, and in what
 * order.
 *
 * Emptiest-first, longest-first: packing the big divisions before the short
 * ones is what keeps the courts level, and dealing in division order leaves one
 * court finishing at three and another at six.
 *
 * **Two groups get a court to themselves first.** The children —
 * always, because they cannot spend nine hours in a gym and their families
 * leave once they are done — and the adult women's divisions, when
 * `options.womensCourt` is not switched off. Both were the old whole-day
 * proposer's job and were dropped with it when that file went; this is them
 * coming back as a fill preference rather than a generator. Reserving needs at
 * least two courts spare, so a single-court or two-court hall gets none of
 * this and everybody shares.
 *
 * **Which court each of them gets is fixed,**, and no longer
 * whichever happened to be emptiest: the children take the last court in use
 * (`youthCourtFor`) and the women's divisions take court B (`WOMENS_COURT`).
 * The organizers lay the hall out that way and the printed program is read
 * against it, so a fill that moved the children to a different court each year
 * was answering a question nobody had asked. Emptiest-first survives only as
 * the fallback for a hall that does not have the court in question.
 */
export function fillEmptyCourts(
  blocks: ScheduleBlock[],
  divisions: FillDivision[],
  courts: CourtId[],
  schedule: PaceInput,
  options: FillOptions = {}
): ScheduleBlock[] {
  if (!courts.length) return blocks;

  const placed = courtsByDivision(blocks);
  const active = divisions.filter((d) => d.status === "active" && !placed.get(d.id)?.length);
  const todo = sortForRunning(active);
  if (!todo.length) return blocks;

  // What each court already carries, so the fill lands beside the existing work
  // rather than on top of it.
  const load = new Map<CourtId, number>(courts.map((court) => [court, 0]));
  for (const block of blocks) {
    if (!load.has(block.court)) continue;
    const division =
      block.kind === "division" && block.divisionId
        ? divisions.find((d) => d.id === block.divisionId)
        : undefined;
    const minutes = division
      ? estimatedBlockMinutes(
          division,
          division.entrants,
          placed.get(division.id)?.length ?? 1,
          schedule
        )
      : (block.minutes ?? 30);
    load.set(block.court, (load.get(block.court) ?? 0) + minutes);
  }

  // Reserved courts, picked once, each to the court the organizers put it on
  // — never leaving fewer than one main court for everything else. `todo`
  // already carries these divisions in the right internal order (band, then
  // grade), so placing them as they come is "youngest to oldest, girls then
  // boys, then teams" for the children and "the senior, the top grade, then up
  // from kyu" for the women's court, for free; no second sort is needed.
  const youthIds = new Set(youthDivisions(todo).map((d) => d.id));
  const womensIds = new Set(
    options.womensCourt === false ? [] : womensCourtDivisions(todo).map((d) => d.id)
  );
  // The named court when the hall has it and nothing else has claimed it;
  // otherwise the emptiest of what is left, which is what this did for every
  // reservation.
  const reserveCourt = (
    ids: Set<string>,
    wanted: CourtId | undefined,
    taken: Set<CourtId>
  ): CourtId | undefined => {
    if (!ids.size) return undefined;
    const spare = courts.filter((c) => !taken.has(c));
    if (spare.length < 2) return undefined;
    if (wanted && spare.includes(wanted)) return wanted;
    return [...spare].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
  };
  const reservedCourts = new Set<CourtId>();
  const youthCourt = reserveCourt(youthIds, youthCourtFor(courts), reservedCourts);
  if (youthCourt) reservedCourts.add(youthCourt);
  const womensCourt = reserveCourt(womensIds, WOMENS_COURT, reservedCourts);
  if (womensCourt) reservedCourts.add(womensCourt);

  const next = [...blocks];
  let counter = 0;
  const nextId = () => {
    const used = new Set(next.map((b) => b.id));
    while (used.has(`blk-${(counter += 1)}`)) {
      /* keep going */
    }
    return `blk-${counter}`;
  };

  for (const division of todo) {
    // How many courts it asks for is read off its format, which job 2 already
    // decided — never re-derived here.
    const wanted = Math.min(divisionCourtCount(division.format), courts.length);

    // A reserved group's division goes to its own court, and only its own —
    // unless its format genuinely needs more than one, which nothing youth or
    // women's-court sized does today. Forcing a split bracket onto a single
    // court would be job 2's decision overruled by job 3, so it falls back to
    // ordinary packing instead of corrupting the split.
    const reservedFor =
      wanted === 1 && youthCourt && youthIds.has(division.id)
        ? youthCourt
        : wanted === 1 && womensCourt && womensIds.has(division.id)
          ? womensCourt
          : undefined;

    const pool = reservedFor ? [reservedFor] : courts.filter((c) => !reservedCourts.has(c));
    const targets = [...pool]
      .sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))
      .slice(0, Math.max(1, wanted));
    const minutes = estimatedBlockMinutes(
      division,
      division.entrants,
      targets.length,
      schedule
    );

    for (const court of targets) {
      const column = next.filter((b) => b.court === court);
      next.push({
        id: nextId(),
        court,
        order: (column.length + 1) * 10,
        kind: "division",
        divisionId: division.id,
      });
      load.set(court, (load.get(court) ?? 0) + minutes);
    }
  }

  return labelBlocks(next);
}

/** How many courts a format says it runs on. One unless it is a split knockout. */
function divisionCourtCount(format: BracketFormat | undefined): number {
  if (format?.type === "single-elim") return Math.max(1, format.splits.length);
  return 1;
}

// ─────────────────────────────────────────────────────────────────────────────
// Jobs 1 and 2, for every division at once
// ─────────────────────────────────────────────────────────────────────────────

export interface DivisionPlan {
  id: string;
  name: string;
  entrants: number;
  /** What it is set to now, and how long that takes on the courts it has. */
  current?: BracketFormat;
  currentMinutes: number;
  /** What is suggested at this size and this day length, or null if too small. */
  proposal: FormatProposal | null;
  /** How long the suggestion would take, on the courts it suggests. */
  proposedMinutes: number;
  /** True when the two are the same shape and there is nothing to apply. */
  settled: boolean;
}

export interface DayPlan {
  divisions: DivisionPlan[];
  thresholds: FormatThresholds;
  /** Which set is in use, for saying so on the screen. */
  thresholdsLabel: string;
  /** Court-minutes the whole day needs, spread over the courts available. */
  courtMinutes: number;
  /** Minutes the busiest court runs, if the work were spread evenly. */
  perCourtMinutes: number;
}

/**
 * Jobs 1 and 2 for the whole card at once: format and court count per division,
 * with the day's length as an input.
 *
 * *"Determine format of division depending on how many ppl registered **and
 * time constraints**"* — which is what the two threshold sets have always been
 * for and what neither of them said out loud. The long thresholds give the
 * small divisions more kendo; the shorter set reaches a knockout at seven and
 * gets the hall home earlier. Which one applies is not a constant somebody
 * chose, it is a consequence of how long the day is allowed to be.
 *
 * So this takes the target, works out whether the long thresholds fit inside it,
 * and returns the set that does along with the arithmetic behind the answer.
 * That is the loop a person runs on a spreadsheet: change a format, look at the
 * bottom of the column, change another.
 */
export function planTheDay(
  divisions: (PlanDivision & { kind?: Division["kind"]; shiai?: Division["shiai"] })[],
  courts: number,
  schedule: PaceInput,
  minutesAvailable?: number
): DayPlan {
  const active = divisions.filter((d) => d.status === "active");

  const under = (thresholds: FormatThresholds): DivisionPlan[] =>
    active.map((division) => {
      const on = divisionCourtCount(division.format);
      const proposal = proposeFormat(
        { kind: division.kind ?? "individual", format: division.format },
        division.entrants,
        courts,
        thresholds
      );
      const currentMinutes = estimatedBlockMinutes(division, division.entrants, on, schedule) * on;
      const proposedMinutes = proposal
        ? estimatedBlockMinutes(
            { ...division, format: proposal.format },
            division.entrants,
            proposal.courts,
            schedule
          ) * proposal.courts
        : currentMinutes;

      return {
        id: division.id,
        name: division.name,
        entrants: division.entrants,
        ...(division.format ? { current: division.format } : {}),
        currentMinutes,
        proposal,
        proposedMinutes,
        settled:
          proposal != null &&
          division.format != null &&
          division.format.type === proposal.format.type &&
          on === proposal.courts,
      };
    });

  const spread = (plans: DivisionPlan[]) => {
    // What the day costs if every division took the shape suggested for it.
    const courtMinutes = plans.reduce((n, p) => n + (p.proposal ? p.proposedMinutes : p.currentMinutes), 0);
    return { courtMinutes, perCourtMinutes: courtMinutes / Math.max(1, courts) };
  };

  const generous = under(FORMAT_THRESHOLDS_LONG);
  const generousCost = spread(generous);

  if (minutesAvailable == null || generousCost.perCourtMinutes <= minutesAvailable) {
    return {
      divisions: generous,
      thresholds: FORMAT_THRESHOLDS_LONG,
      thresholdsLabel: "the long set",
      ...generousCost,
    };
  }

  const short = under(FORMAT_THRESHOLDS_SHORT);
  return {
    divisions: short,
    thresholds: FORMAT_THRESHOLDS_SHORT,
    thresholdsLabel: "the shorter day's",
    ...spread(short),
  };
}
