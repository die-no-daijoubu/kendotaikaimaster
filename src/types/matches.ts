/**
 * Scoring: bouts, ippon, overrides, and the state of a court.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { TeamPosition } from "./divisions";
import type { CourtId, IsoTimestamp } from "./primitives";

export type MatchStage =
  | "pool"
  | "seeding"
  /**
   * A daihyosen fought to settle a dead heat the pool could not,
   * steps 4–6.
   *
   * **Its own stage, because it is the one match that answers the two stage
   * questions differently.** `isKnockoutStage` asks whether a match must
   * produce a winner (**yes** — deciding is its entire purpose) and
   * `knockoutMatches` asks whether it is drawn on the bracket tree (**no** — it
   * has no line into the finals block and would render as a stray junction).
   * Both are `not pool, not seeding` for every other match, so nothing has ever
   * needed them to disagree.
   *
   * It is also the one stage that does not inherit `encho` and `hantei` from
   * the division: it always has both. Junior Youth's base rule is two minutes
   * with neither, which would make every tiebreaker `unresolvable` — a match
   * that must be decided with no rule to decide it.
   */
  | "tiebreak"
  | "elimination"
  | "quarterfinal"
  | "semifinal"
  | "third-place"
  | "final";

export interface MatchSide {
  kind: "individual" | "team" | "bye" | "tbd";
  entrantId?: string;
  registrationId?: string;
  teamId?: string;
  label: string;
  /** How this slot gets filled: "winner of 3", "A1", "B2", "seed 4". */
  sourceRef?: string;
}

/** Men, Kote, Do, Tsuki. */
export type IpponSymbol = "M" | "K" | "D" | "T";

/**
 * Everything that can appear on a bout sheet, which is more than a shinpan can
 * call.
 *
 * `IpponSymbol` is what somebody strikes for. The other three are **folded, not
 * stored** — see `MARK_LABEL` — and never enter `ScoreEvent`:
 *
 *   - `I` — the point two hansoku gave the opponent
 *   - `O` — fusensho; a forfeited bout is worth two of them
 *   - `H` — the flags, on a hantei
 */
export type MarkSymbol = IpponSymbol | "I" | "O" | "H";

export type SideId = "red" | "white";

export type BoutOutcome = SideId | "draw" | null;

/**
 * One thing a shinpan did, in the order they did it.
 *
 * Interleaved across both competitors rather than kept in a column each,
 * because "who scored first" is a question a score sheet has to be able to
 * answer and two parallel arrays cannot.
 *
 * `at` is stamped by the server on save and is never read to decide a result —
 * it exists so the schedule projection can measure a court at bout granularity.
 */
export type ScoreEvent =
  | { kind: "ippon"; side: SideId; symbol: IpponSymbol; at?: IsoTimestamp }
  /** Two hansoku give the opponent a point. Recorded where it happened. */
  | { kind: "hansoku"; side: SideId; at?: IsoTimestamp }
  /**
   * A point awarded and then taken back. `index` is the position of the ippon
   * it cancels in the same list — the point stays on the record, struck
   * through, because it is a thing that happened.
   */
  | { kind: "torikeshi"; side: SideId; index: number; at?: IsoTimestamp };

/**
 * The marks on one bout sheet.
 *
 * **No stored totals.** `redIppons`, the hansoku counts and the winner are all
 * folded out of `events` by `lib/scoring.ts` — a stored total that disagrees
 * with the events it came from is the bug this shape exists to prevent. It is
 * also what makes "at most two standing points" expressible: any number of
 * events, at most two points still held.
 */
export interface BoutScore {
  events: ScoreEvent[];
  /**
   * How it ended.
   *
   * Only `hantei`, `forfeit` and `draw` can be recorded now — they are the three
   * that decide something. `ippon` and `encho` stay in the union because bouts
   * were scored with them before this was understood, and dropping a value from
   * the type is how a real record stops loading.
   */
  decision?: "ippon" | "encho" | "hantei" | "forfeit" | "draw";
  /**
   * This bout went to overtime. A data point and nothing else — it decides
   * nothing, anywhere.
   *
   * **Its own field rather than a `decision`**, because a bout goes to encho
   * *and then* ends on a point or on the flags. That is the normal pair, not two
   * alternatives, and one `decision` field could only ever say one of them.
   */
  encho?: boolean;
  winner: BoutOutcome;
  completed: boolean;
}

export interface MatchScore {
  /**
   * Keyed by `"single"` for individual matches, or by `TeamPosition` for team
   * matches. A 3-person team uses Senpo / Chuken / Taisho.
   *
   * A drawn knockout team match adds one more, keyed `"sudden-death"` — see
   * `tiebreak` below.
   */
  bouts: Record<string, BoutScore>;
  /** Bout wins for teams, ippons for individuals. */
  redPoints: number;
  whitePoints: number;
  redIpponTotal: number;
  whiteIpponTotal: number;
  winner: BoutOutcome;
  /** Only present when the division has the short-team handicap switched on. */
  handicap?: { side: SideId; penalty: number };
  /**
   * Who fought each position, as registration ids, **snapshotted when the score
   * was saved**.
   *
   * Absent whenever nobody typed a lineup, which is a normal outcome and not a
   * fault: the court table may be too busy, and every screen reads positions
   * with no names by default. A partial lineup stores what there was.
   *
   * On the score rather than read live from `Team.members` for the same reason
   * `tiebreak` is here: the result belongs to the people who fought it. A team's
   * working lineup stays editable all day — the paper is the lock, not the app —
   * so reading it back later would report whoever stands in Chuken *now* as
   * having fought a bout an hour ago.
   */
  lineups?: {
    red: Partial<Record<TeamPosition, string>>;
    white: Partial<Record<TeamPosition, string>>;
  };
  /**
   * Who fought the sudden-death bout, as registration ids — so the result
   * attaches to two people rather than to two team names.
   *
   * Held on the score rather than in a second `Match` document: the tiebreak
   * belongs to the tie it resolved, prints naturally on a team sheet, and needs
   * no new collection and no new id scheme. The captains name the
   * representatives; the app never guesses.
   */
  tiebreak?: { red: string; white: string };
}

/**
 * Paper is the source of truth for the 24th, so an admin must be able to state
 * the result directly. Recorded rather than silently applied — an overridden
 * match must never look like the ippon record was wrong.
 */
export interface MatchOverride {
  winner: BoutOutcome;
  reason: string;
  byEmail: string;
  at: IsoTimestamp;
}

/**
 * A match being fought on a court it was not drawn on.
 *
 * **The first thing in the app that disagrees with its own division on
 * purpose.** `Match.court` is otherwise implied by the division's
 * `format.splits[].court`, which `/admin/schedule` owns and writes: court
 * assignment is decided once, on the grid, in February. This is the
 * afternoon — court C is running long, court B has finished, and the next
 * three matches go across the hall.
 *
 * `Match.court` is **overwritten** rather than shadowed by a second field, and
 * that is the whole design. Every reader in the app — the score screens, the
 * live board, the projection, the per-court median — already means "where is
 * this being fought" when it reads `court`, and all of them stay right without
 * learning a new rule. What is recorded here is the exception: where it was
 * drawn, who moved it, and why.
 *
 * Two readers deliberately keep using the *drawn* court instead. `codesFor`
 * numbers a match by the court it was drawn on, because the code is printed on
 * a bracket sheet and called over a radio and must not change under somebody.
 * And `formatForCourts` — the grid's writer — never looks at matches at all, so
 * a move cannot become a permanent court assignment by accident. If the
 * exception should be permanent, the answer is to change it on the grid and
 * redraw.
 */
export interface MatchMove {
  /** The court it was drawn on, and left. */
  court: CourtId;
  /** "Court C running long", "B finished early". */
  reason: string;
  byEmail: string;
  at: IsoTimestamp;
}

/**
 * One side did not fight the match at all — fusenshō.
 *
 * **A different thing from a forfeited bout inside a match**, which is already
 * a `BoutScore.decision` and stays that way: a team can forfeit Chuken and
 * still win 3–1. This is the whole match, and it has no bouts under it, so
 * there is nothing to write into a score sheet and nothing to total.
 *
 * Also a different thing from `MatchOverride`. An override is an organizer
 * saying what the paper says, needs an admin and needs a reason for departing
 * from the record. A forfeit is the record: a court table watched one side not
 * appear, and staff may enter it. `effectiveWinner` prefers an override over a
 * forfeit, because an organizer correcting a mistakenly-entered no-show has to
 * be able to.
 *
 * No score is written. `score` stays absent, and the sheet shows "walkover"
 * rather than a made-up 2–0 — a declared result never looks like a counted one.
 */
export interface MatchForfeit {
  /** The side that did not fight. The other advances. */
  side: SideId;
  /** "did not appear", "withdrawn — did not turn up". */
  reason: string;
  byEmail: string;
  at: IsoTimestamp;
}

export type MatchState = "upcoming" | "active" | "completed";

export interface Match {
  id: string;
  year: string;
  divisionId: string;
  bracketId: string;
  /**
   * Where this match is being fought.
   *
   * Normally the court the grid gave its division. Set to somewhere else by a
   * day-of move, in which case `movedFrom` records where it came from — see
   * `MatchMove`.
   */
  court: CourtId;
  /** Set when an organizer moved this match to another court. */
  movedFrom?: MatchMove;
  /**
   * The number printed on the bracket sheet. Playing order, not round order.
   *
   * **Restarts on each court, from the draw**, so it says nothing about where a
   * moved match belongs in its new court's order. See `byCourtOrder`.
   */
  sequence: number;
  stage: MatchStage;
  groupLabel?: string;
  splitLabel?: string;
  red: MatchSide;
  white: MatchSide;
  state: MatchState;
  score?: MatchScore;
  override?: MatchOverride;
  /** Set when one side did not fight at all. See `MatchForfeit`. */
  forfeit?: MatchForfeit;
  /**
   * An organizer entered this score, so staff may not overwrite it.
   *
   * *"volunteers can't undo what admins write unless admins say ok"* — and the
   * "unless" is `releaseMatchToCourt`, which an admin presses to hand the match
   * back. Stamped by the server on any admin save and by nothing else; a court
   * table's own saves never set it, so the ordinary case is untouched.
   *
   * Deliberately **on the match, not on each bout**: an earlier design guarded
   * individual marks by rank and took a position away from the court table every
   * time somebody at the desk helped. See `scoreSaveProblems`.
   */
  organizerScored?: { byEmail: string; at: IsoTimestamp };
  /**
   * When the match went live and when it finished. Written by the server on
   * the state change, never accepted from a client — a court table's clock is
   * not the tournament's, and these are what the schedule projection measures
   * the day with.
   */
  startedAt?: IsoTimestamp;
  completedAt?: IsoTimestamp;
  /**
   * Who has the score sheet open, refreshed while it is.
   *
   * A courtesy, not a lock: it is **stale after 90 seconds** and anybody may
   * take over, because a hard lock strands a match when somebody's phone dies
   * mid-bout and the day cannot wait for a timeout. The mechanism that
   * actually prevents a lost write is the `updatedAt` check on save.
   */
  editing?: { byEmail: string; at: IsoTimestamp };
  shinpanIds?: string[];
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

/** What is live on each court right now. Polled by the public boards. */
export interface CourtState {
  court: CourtId;
  year: string;
  currentMatchId: string | null;
  currentDivisionId: string | null;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Check-in
//
// The door. Modelled from a real check-in workbook, which is the sheet that was actually carried there, and
// the arithmetic lives in the pure `lib/check-in.ts`.
//
// Two decisions are load-bearing and both are stated on the types below:
// **a checkpoint is derived, never listed**, and **a check-in is an event, not
// a flag**.
// ─────────────────────────────────────────────────────────────────────────────
