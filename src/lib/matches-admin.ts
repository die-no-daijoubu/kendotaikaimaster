import "server-only";

/**
 * Running the day.
 *
 * Reads for the boards, and every write that changes a result. Too big for one
 * file, so it is four, and this is the door onto them — every caller that
 * imported `matches-admin` before still does, and nothing here holds logic:
 *
 *   - `matches-core.ts` — what the other three share
 *   - `matches-board.ts` — the board read, match state, moving a match
 *   - `matches-scoring.ts` — scores, lineups, overrides, forfeits
 *   - `matches-withdrawal.ts` — dropouts, the desk's cascade, placeholders
 *
 * The placeholder derivation that runs after each result-changing write —
 * "winner of a-r1m2" becoming a name — lives in `lib/placeholders.ts`.
 *
 * Two rules hold across everything here. The server draws the conclusions: a
 * scorekeeper posts marks and never a winner. And paper is the source of truth
 * for the 24th, so an organizer can always declare a result — recorded as a
 * declaration, never written into the score.
 */

export { EDIT_HOLD_STALE_MS, type MutationResult } from "@/lib/matches-core";

export {
  getMatchBoard,
  holdMatch,
  moveMatch,
  releaseMatchToCourt,
  setMatchState,
  type BoardMatch,
  type CourtBoard,
} from "@/lib/matches-board";

export {
  clearMatchForfeit,
  clearMatchOverride,
  overrideMatch,
  saveMatchScore,
  setTeamLineup,
} from "@/lib/matches-scoring";

export {
  describeCascade,
  refreshPlaceholders,
  reinstateEntrant,
  reinstateSeatsFromDesk,
  withdrawEntrant,
  withdrawSeatsFromDesk,
  type CascadedSeat,
  type WithdrawalResult,
} from "@/lib/matches-withdrawal";

/** Re-export so callers do not have to know which module derives a winner. */
export { effectiveWinner } from "@/lib/scoring";
