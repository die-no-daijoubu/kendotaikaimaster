import "server-only";

/**
 * The three surfaces that change during the day: schedule, brackets, results.
 *
 * Split from `lib/program.ts` because these are the reads that are expensive
 * and the ones whose answers move — a participants list is the same at 9am and
 * at 4pm, and a court's running order is not. Same rule as that file: nothing
 * here returns a stored document, and no page re-derives what may be shown.
 *
 * Everything about *what is visible* comes from `lib/publication.ts`. This file
 * decides only what the visible things say.
 */

// ─────────────────────────────────────────────────────────────────────────────
// The running order
// ─────────────────────────────────────────────────────────────────────────────

export {
  getPublicDraw,
  getPublicDraws,
} from "./draws";
export type {
  PublicDraw,
  PublicDrawResult,
  PublicDrawSummary,
  PublicSheetEntrant,
  PublicSheetMatch,
} from "./draws";
export {
  getPublicResults,
} from "./results";
export type {
  PublicDivisionResult,
  PublicPlacement,
  PublicResults,
} from "./results";
export {
  getPublicSchedule,
} from "./schedule";
export type {
  PublicBlock,
  PublicCourtColumn,
  PublicDivisionWhen,
  PublicMove,
  PublicSchedule,
  RunState,
} from "./schedule";
export {
  getPublicScores,
} from "./scores";
export type {
  PublicBout,
  PublicMark,
  PublicScoreCourt,
  PublicScoreLine,
  PublicScores,
} from "./scores";
