/**
 * Proposing a format, and the alternative to it.
 *
 * Split out of `schedule-plan.ts`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { isYouthDivision } from "@/lib/divisions";
import { SPLIT_LABELS, type BracketFormat, type CourtId, type Division } from "@/types";

/**
 * Where the matrix stops and the knockout starts.
 *
 * Two sets, because it is a trade the organizers make rather than a rule:
 * The long thresholds give the small divisions more kendo, and the shorter
 * set gets the hall home earlier. Both are offered; neither is applied on its
 * own.
 */
export interface FormatThresholds {
  /** Up to this many run as one matrix. */
  matrix: number;
  /** Up to this many run as two groups feeding a cross-over. */
  groups: number;
}

/** What a printed program actually ran: 3, 4, 4 and 5 as matrices, 7 as groups. */
export const FORMAT_THRESHOLDS_LONG: FormatThresholds = { matrix: 5, groups: 8 };

/** Knockouts from seven, for a day that has to end sooner. */
export const FORMAT_THRESHOLDS_SHORT: FormatThresholds = { matrix: 4, groups: 6 };

export interface FormatProposal {
  format: BracketFormat;
  /** Why, in one line, shown next to the button that applies it. */
  because: string;
  /** How many courts it is worth giving this, at this size. */
  courts: number;
}

/**
 * How many entrants one court is expected to get through comfortably.
 *
 * Sixteen is a printed program's own answer: 16 on one court, 21 and
 * 22 and 27 on two, 41 on four. Twelve is the number for a day that has to end
 * sooner, at the cost of more shinpan panels.
 */
export const ENTRANTS_PER_COURT = 16;

/**
 * Roughly one court per sixteen, rounded to something that can meet evenly.
 *
 * A printed program's own answer: 16 on one court, 21 and 22 and 27 on
 * two, 41 on four. Powers of two because the halves have to meet — three
 * courts leaves one piece waiting while the other two fight.
 */
export function suggestedCourts(entrants: number, available = 4, per = ENTRANTS_PER_COURT): number {
  const wanted = Math.ceil(entrants / per);
  const power = 2 ** Math.ceil(Math.log2(Math.max(1, wanted)));
  // Round *down* to a power of two that fits, rather than taking whatever is
  // left. Three courts is worse than two: A and B meet while C waits, and the
  // bracket cannot be drawn evenly. With three courts free, a big division
  // takes two of them and the third runs something else.
  const fits = 2 ** Math.floor(Math.log2(Math.max(1, available)));
  return Math.max(1, Math.min(power, fits));
}

/**
 * What shape this division should be, for the number who entered.
 *
 * The thresholds are a printed program's, not invented: its four smallest
 * divisions (3, 4, 4 and 5 entered) all ran as a matrix, its seven-person
 * Junior Youth ran as two groups feeding a cross-over, and everything from nine
 * up was a knockout. The reasoning behind that is what makes it worth keeping —
 * **a knockout of four gives half the field one match**, and a child who
 * travelled two hours to fight once does not come back.
 *
 * A proposal, never applied on its own: it fills the format in and says why,
 * and an organizer can change it. The alternative is sixteen divisions each
 * needing the same decision made from scratch every year.
 */
export function proposeFormat(
  division: Pick<Division, "kind" | "format">,
  entrants: number,
  available = 4,
  thresholds: FormatThresholds = FORMAT_THRESHOLDS_LONG
): FormatProposal | null {
  if (entrants < 2) return null;
  const finalStage = division.format?.finalStage ?? "inline";

  if (entrants <= thresholds.matrix) {
    return {
      format: {
        type: "round-robin",
        court: "A",
        groups: 1,
        advancePerGroup: 2,
        knockout: entrants > 2 ? "final" : "none",
        finalStage,
      },
      because: `${entrants} entered — a matrix so everybody fights everybody; a knockout would send half of them home after one match.`,
      courts: 1,
    };
  }

  if (entrants <= thresholds.groups) {
    return {
      format: {
        type: "round-robin",
        court: "A",
        groups: 2,
        advancePerGroup: 2,
        knockout: "semis-and-final",
        finalStage,
      },
      because: `${entrants} entered — two groups feeding a cross-over, which is what Junior Youth ran. Everybody gets at least ${Math.ceil(entrants / 2) - 1} matches.`,
      courts: 1,
    };
  }

  const courts = suggestedCourts(entrants, available);
  return {
    format: {
      type: "single-elim",
      splits: Array.from({ length: courts }, (_, i) => ({
        label: SPLIT_LABELS[i],
        court: "A" as CourtId,
      })),
      finalStage,
      thirdPlace: division.format?.type === "single-elim" ? division.format.thirdPlace : false,
    },
    because:
      courts === 1
        ? `${entrants} entered — a straight knockout, about ${entrants - 1} matches.`
        : `${entrants} entered — a knockout split across ${courts} courts, about ${Math.ceil(entrants / courts) - 1} matches on each.`,
    courts,
  };
}

/**
 * The alternative worth offering, where there is one.
 *
 * A five-person Women's Kyu is the case this exists for: five entered, and rather
 * than a matrix they ran seeding matches into a four-person knockout, so the
 * table decided the seeds and the medals were still fought for. It is a real
 * choice, not a mistake, and the app should be able to say so.
 */
export function alternativeFormat(
  division: Pick<Division, "kind" | "format">,
  entrants: number
): FormatProposal | null {
  if (entrants < 4 || entrants > 8) return null;
  return {
    format: {
      type: "seeded",
      court: "A",
      seedingMatches: "round-robin",
      seedCount: 4,
      finalStage: division.format?.finalStage ?? "inline",
    },
    because:
      "Seeding matches, then the top four into a knockout. More matches each than a straight knockout, and the medals are still fought for.",
    courts: 1,
  };
}


// ─────────────────────────────────────────────────────────────────────────────
// What order a court runs its divisions in
// ─────────────────────────────────────────────────────────────────────────────

/** A division's rank floor, for ordering. Kyu grades are negative. */
export function rankFloor(division: { eligibility?: { rankMin?: number; rankMax?: number } }): number {
  const { rankMin, rankMax } = division.eligibility ?? {};
  // An open division — no floor and no ceiling — sorts with the dan grades
  // rather than the kyu ones: Teams and the senior divisions are not beginner
  // events.
  if (rankMin != null) return rankMin;
  if (rankMax != null) return rankMax;
  return 3;
}

/** Age-defined adult divisions: Men's Senior at 50, Women's Senior at 45. */
export function isSenior(division: { eligibility?: { ageMin?: number; ageMax?: number } }): boolean {
  const { ageMin, ageMax } = division.eligibility ?? {};
  return ageMax == null && (ageMin ?? 0) >= 40;
}

/** One definition, in `lib/divisions.ts`. This used to be a third copy of it. */
export const isYouth = isYouthDivision;
