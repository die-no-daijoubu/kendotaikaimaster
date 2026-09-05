import type {
  BracketWithdrawal,
  CourtId,
  DivisionOffline,
  MatchStage,
  RoundRobinGroup,
} from "@/types";

/**
 * What the bracket screen is handed, and nothing else.
 *
 * Every one of these is built on the server in `page.tsx` and read on the
 * client. They live apart from the components for two reasons: the page is a
 * server component and should not reach into a `"use client"` module for a
 * type, and `tie-settler.tsx` needs `BoardGroupTie` while `brackets-board.tsx`
 * needs `TieSettler` — which was a cycle for as long as the types sat with the
 * board.
 */

export interface BoardEntrantRow {
  id: string;
  label: string;
  dojoAbbrev: string;
  seed?: number;
  splitLabel?: string;
  groupLabel?: string;
  /** "4 Dan". Empty for a team, whose rank is its strongest member's. */
  rankLabel: string;
  /** For the rank filter. A team carries its strongest member's grade. */
  rankValue: number;
  /** Where they finished in this division last year, if they placed. */
  priorPlace?: 1 | 2 | 3;
  /**
   * The draw seated them straight into a later round. Derived from the
   * matches, not stored — see `byeEntrantIds`.
   */
  bye?: boolean;
  /** Drawn, and did not turn up. See `BracketWithdrawal`. */
  withdrawn?: BracketWithdrawal;
  /** Their entry, so a seat can link back to the desk. Absent for a team. */
  registrationId?: string;
}

export interface BoardMatchRow {
  id: string;
  court: CourtId;
  /** "M4B1" — division, court, and which match it is on that court. */
  code: string;
  sequence: number;
  stage: MatchStage;
  redLabel: string;
  whiteLabel: string;
  splitLabel?: string;
  groupLabel?: string;
  scored: boolean;
  /** "winner of a-r1m2" — how a not-yet-known side gets filled. Feeds the tree. */
  redSourceRef?: string;
  whiteSourceRef?: string;
  /**
   * The seats, so the screen can say how many matches a withdrawal settles
   * before the button is pressed. Labels are not enough — two people can share
   * a name, and a slot reading "—" has no seat at all.
   */
  redEntrantId?: string;
  whiteEntrantId?: string;
  /**
   * How it ended, where it has — `effectiveWinner`, so an override beats a
   * forfeit beats the arithmetic. The tree writes it along the line the winner
   * leaves on, exactly as the public sheet does; `scored` above says only
   * *that* it is settled, which is a different question and drives the lock.
   */
  winner?: "red" | "white" | "draw";
}

export interface BoardCollision {
  matchId: string;
  court: CourtId;
  sequence: number;
  redLabel: string;
  whiteLabel: string;
  dojo: string;
}

/**
 * Clubmates drawn into one pool.
 *
 * **Separate from `BoardCollision` because it is a separate decision.** A
 * same-dojo *pairing* is a match that could have been drawn elsewhere on the
 * tree; a same-dojo *pool* is an assignment, and once it stands the pairing
 * inside it is forced. Showing them in one list would invite an organizer to
 * fix the second by swapping two names in the knockout, which changes nothing.
 */
export interface BoardPoolCollision {
  label: string;
  dojo: string;
  entrantLabels: string[];
}

/**
 * A group's dead heat, and the decision standing over it, step 3.
 *
 * `applied` and `stale` are `applyStatedOrder`'s own answers, computed on the
 * server beside the table itself. Nothing here re-derives whether an order
 * counts, for the same reason the matrix does not re-add the Total columns.
 */
export interface BoardGroupTie {
  label: string;
  /** Everybody in the group, so a stale order can still name people. */
  entrants: { id: string; label: string }[];
  /**
   * The dead heat this row is about — **one run, not every tied row in the
   * group**. Where it is settled, these are in the order the shunin gave.
   */
  tiedIds: string[];
  /**
   * The daihyosen this dead heat has been given, if any.
   *
   * A three-way has three possible pairings and gets however many the organizer
   * decides — so this is a list, and the panel offers whichever pairings are
   * not in it yet.
   */
  tiebreaks: {
    id: string;
    code: string;
    redLabel: string;
    whiteLabel: string;
    redEntrantId: string;
    whiteEntrantId: string;
    /** Scored at all — the line between a plan and a record. */
    scored: boolean;
    winner?: "red" | "white" | "draw";
  }[];
  /** A tie with matches outstanding is a table halfway through, not a tie. */
  finished: boolean;
  /**
   * `settled` — a stated order decided it. `fought` — the daihyosen did.
   * `stale` — an order was given and a corrected score moved the tie out from
   * under it. `open` — nobody has settled it yet.
   *
   * **`fought` still shows the panel.** The run is decided, but the organizer
   * may add another pairing, and may still place somebody whose last position
   * is a default for not fighting rather than a result.
   */
  state: "settled" | "fought" | "stale" | "open";
  /** Who gave the order, on a settled run. Organizer screens only. */
  by?: { byEmail: string; at: string };
}

export interface BracketRow {
  divisionId: string;
  divisionName: string;
  kind: "individual" | "team";
  formatLabel: string;
  entrantCount: number;
  missing: string[];
  status: "none" | "draft" | "published";
  matchCount: number;
  scoredCount: number;
  manualEdits: number;
  generatedAt?: string;
  entrants: BoardEntrantRow[];
  matches: BoardMatchRow[];
  /** Set for a round-robin or a seeded division: the printed matrix. */
  groups?: RoundRobinGroup[];
  /**
   * Wins and ippons per entrant, for the matrix's two right-hand columns and
   * its tie line.
   *
   * Computed on the server with `groupStandings` over `poolMatchesOf` — the
   * same pair that decides who advances. **This screen had neither until
   * 2026-08-25**: the tie call-out shipped into the shared matrix component and
   * only the public page was passing the standings it reads, so the organizer
   * who has to settle a tie was the one person not being shown one.
   */
  standings?: Record<string, { wins: number; points: number; tied: boolean }>;
  /** One per group: who is level, and what the shunin has said about it. */
  groupTies?: BoardGroupTie[];
  collisions: BoardCollision[];
  /** Clubmates sharing a pool, where the format draws pools. */
  poolCollisions: BoardPoolCollision[];
  /** Set while this division is off the public pages. See `DivisionOffline`. */
  offline?: DivisionOffline;
}
