/**
 * Competitive categories, their eligibility, match rules and bracket format.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { DivisionGender } from "./event";
import type { CourtId, IsoTimestamp } from "./primitives";
import type { RankValue } from "./ranks";

export type DivisionKind = "individual" | "team";

export type DivisionStatus = "active" | "merged" | "cancelled";

/**
 * A division taken off the public pages on the day, while its court runs on
 * paper.
 *
 * **Deliberately not a fourth `DivisionStatus`.** A division whose court has
 * reverted to paper is still active in every sense the app's own machinery
 * cares about: it still gets drawn, scored, printed and placed. Only what the
 * public sees changes. Making it a status would have `generateBracket` refuse
 * it, drop it off `/admin/brackets` entirely, and have `isStranded` announce
 * that twenty people are stuck in a division that is in fact running
 * perfectly well — the opposite of what an organizer taking it offline meant.
 *
 * It is also not cancellation. Cancelling says the division will not take
 * place; this says *stop reading the app about it*, which is the more useful
 * thing to be able to say at two in the afternoon.
 *
 * Read by `lib/publication.ts`. See `Bracket.status` for the other, narrower
 * switch: that one holds a *draw* back before the day; this one takes a
 * running division off every surface during it.
 */
export interface DivisionOffline {
  at: IsoTimestamp;
  byEmail: string;
  /**
   * Shown to the public in place of whatever is hidden, after the standing
   * "running on paper" sentence. "Back around 3pm", "ask at the desk".
   */
  note?: string;
}

export interface DivisionEligibility {
  /** Omitted means open to all. */
  gender?: DivisionGender[];
  /** Inclusive, measured on `TournamentSettings.ageCutoffDate`. */
  ageMin?: number;
  ageMax?: number;
  rankMin?: RankValue;
  rankMax?: RankValue;
  /**
   * Free text shown to registrants for the cases the numbers cannot express —
   * A Women's Senior reading "Around 45 years old and over, open rank".
   */
  note?: string;
}

export interface ShiaiRule {
  minutes: number;
  /** `false` = no encho. `{}` = encho with no fixed limit (sudden death). */
  encho: false | { minutes?: number };
  hantei: boolean;
}

/**
 * Every division can have different rules, and finals differ from pool play.
 * Men's Kyu was 3' with hantei, but 3' with encho from the semifinals on.
 */
export interface ShiaiRules extends ShiaiRule {
  semifinal?: Partial<ShiaiRule>;
  final?: Partial<ShiaiRule>;
}

/** Labels for the pieces a division is split into, in court order. */
export const SPLIT_LABELS = ["A", "B", "C", "D", "E", "F"] as const;

export type SplitLabel = (typeof SPLIT_LABELS)[number];

/**
 * One piece of a split bracket, and the court it runs on.
 *
 * **Set from `/admin/schedule`, not from the division.** Which court a division
 * runs on is a fact about the day's grid — it depends on what else is on that
 * court and how long the rest of the morning takes — so it is decided there and
 * written back here, where the draw reads it. Editing it in two places is how
 * the grid and the bracket sheets end up disagreeing about where to stand.
 */
export interface BracketSplit {
  label: SplitLabel;
  court: CourtId;
}

/**
 * Standard format. One split = one bracket on one court. Two = Men's Kyu A/B
 * feeding a cross-court final. Four = Men's 4 Dan+ / Teams feeding SF1, SF2,
 * Final.
 */
export interface SingleElimFormat {
  type: "single-elim";
  splits: BracketSplit[];
  /** Most finals are held together at the end of the day, not in place. */
  finalStage: "inline" | "end-of-tournament";
  thirdPlace: boolean;
}

/** Standard format. The printed matrix: rows are players, cells are match numbers. */
export interface RoundRobinFormat {
  type: "round-robin";
  court: CourtId;
  /** A Junior Youth division may run two groups; most run one. */
  groups: number;
  advancePerGroup: number;
  knockout: "none" | "final" | "semis-and-final";
  finalStage: "inline" | "end-of-tournament";
}

/**
 * Exception format — the sample's Women's Kyu and Women's Senior. A listed set of
 * seeding matches produces a Total Wins / Total Points table, which seeds a
 * small knockout: SF1 = 1v4, SF2 = 3v2, then the final.
 */
export interface SeededFormat {
  type: "seeded";
  court: CourtId;
  seedingMatches: "round-robin" | "manual";
  seedCount: number;
  finalStage: "inline" | "end-of-tournament";
}

/**
 * Everybody fights once, then winners are crossed against losers.
 *
 * **Not a losers' bracket, despite the name**, and that is worth stating where
 * somebody will read it — more so because the organizer screens call it
 * "Double elimination" outright rather than describing it. The name is what
 * people say; this comment and the hint under the control are where the
 * difference gets told. A textbook double elimination carries a second draw
 * the whole way down and only puts you out on a second loss. This is the
 * version the organizers asked for and the one small taikai actually run:
 *
 *   1. A qualifying round pairs everybody by seed — A v B, C v D.
 *   2. The next round crosses them: the winner of one pair meets the *loser* of
 *      the next. A v C, D v B.
 *   3. From there it is a single elimination between whoever came through.
 *
 * What it buys is the thing that matters in a hall: **nobody travels to fight
 * once.** Everybody gets two matches, and a first-round loss to the eventual
 * champion is not the end of somebody's day.
 *
 * An odd entrant gets a bye straight into the elimination stage, which is
 * reported as a draw problem rather than hidden — it is a real advantage and
 * the organizer should see who has it.
 */
export interface DoubleElimFormat {
  type: "double-elim";
  court: CourtId;
  finalStage: "inline" | "end-of-tournament";
  thirdPlace: boolean;
}

/**
 * Small pools feeding a single elimination draw.
 *
 * Contributed by an organizer who runs this format every year.
 * Every pool gets one strong, one middling and one weak competitor by snaking
 * the seeds across the pools; the top `advancePerPool` of each go through and
 * the rest are out. In the knockout the pool winners are seeded as though the
 * pools had not happened, and each meets the runner-up from the pool at the
 * opposite end of the draw — which is what stops a first-round match being a
 * rematch of one already fought that morning.
 *
 * `poolSize` is a *target*, not a guarantee. Twenty-five entrants at a target
 * of three run as seven pools of three and one of four, because the alternative
 * is a pool of one. See `poolCountFor`.
 */
export interface SeededPoolsFormat {
  type: "seeded-pools";
  court: CourtId;
  /** Three is the format as described; four is what a remainder lands in. */
  poolSize: 3 | 4;
  /** Two in the format as described — third in the pool means you are out. */
  advancePerPool: 1 | 2;
  finalStage: "inline" | "end-of-tournament";
  thirdPlace: boolean;
}

export type BracketFormat =
  | SingleElimFormat
  | RoundRobinFormat
  | SeededFormat
  | SeededPoolsFormat
  | DoubleElimFormat;

export type TeamPosition = "Senpo" | "Jiho" | "Chuken" | "Fukusho" | "Taisho";

/** Display order. Not fill order — see `FILL_ORDER` in `lib/teams.ts`. */
export const TEAM_POSITIONS: readonly TeamPosition[] = [
  "Senpo",
  "Jiho",
  "Chuken",
  "Fukusho",
  "Taisho",
] as const;

/**
 * Opt-in exceptions, decided in admin setup *before* brackets are generated.
 * Default is none. One year used the short-team handicap for youth teams; it is
 * not on unless someone turns it on.
 */
export type SpecialRule = {
  kind: "short-team-handicap";
  /** An undersized team's spare player also fights Chuken. */
  playsTwicePosition: TeamPosition;
  /** Points deducted from that team's result. Two is typical. */
  penalty: number;
  note?: string;
};

export interface Division {
  id: string;
  year: string;
  name: string;
  shortName?: string;
  kind: DivisionKind;
  order: number;
  status: DivisionStatus;
  /** Set when this division was folded into another after registration closed. */
  mergedIntoId?: string;
  eligibility: DivisionEligibility;
  /** Youth teams are 3, adult teams 5. Absent for individual divisions. */
  teamSize?: 3 | 5;
  /**
   * Format and shiai rules are **optional on purpose**, and both are absent
   * until somebody sets them.
   *
   * Registration only needs a name and an eligibility rule: a competitor picks
   * a division months before anyone has decided whether it runs as a matrix or
   * a knockout, or how long its finals are. Requiring those up front would mean
   * inventing them in February and quietly carrying the invention into the
   * bracket sheets in April.
   *
   * So they gate bracket generation, not registration. `/admin/divisions` shows
   * which divisions are still incomplete; nothing stops registration opening
   * while they are.
   */
  format?: BracketFormat;
  shiai?: ShiaiRules;
  specialRules: SpecialRule[];
  /**
   * Set while this division is off the public pages. See `DivisionOffline` —
   * it is a day-of act, not part of the setup this screen otherwise edits, so
   * `saveDivision` carries it forward rather than reading it off a form.
   */
  offline?: DivisionOffline;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Registration
// ─────────────────────────────────────────────────────────────────────────────
