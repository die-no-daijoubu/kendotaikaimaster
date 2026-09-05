/**
 * Drawing a bracket.
 *
 * Pure — no React, no Firestore, no clock. Everything here is a function of the
 * division's format and the list of entrants, which is what makes
 * `npm run verify:brackets` able to check a draw against a printed program
 * without a server or a database.
 *
 * The single most important property: **generation is deterministic**. The same
 * entrants and the same format produce the same draw, every time. An organizer
 * who regenerates after fixing a typo in somebody's name must not get a
 * different tournament, and a draw that shuffles on every click is one nobody
 * can review — which is the whole point of generating a *draft*.
 *
 * Three shapes, taken from the real program rather than invented:
 *
 *   - **Single elimination**, optionally split across courts. One split is an
 *     ordinary bracket; two are Men's Kyu A/B feeding a cross-court final; four
 *     are Men's 4 Dan+ and Teams feeding SF1, SF2, Final.
 *   - **Round-robin**, one or two groups, printed as the matrix with a
 *     Total Wins / Total Points column, then an optional knockout.
 *   - **Seeded** — the sample's Women's Kyu and Women's Senior. Seeding matches
 *     produce a table, the top `seedCount` go into a small knockout.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Inputs
// ─────────────────────────────────────────────────────────────────────────────

export {
  assumedTeamStrengths,
  byeEntrantIds,
  dojoCollisions,
  missingForPublish,
  poolCollisions,
} from "./checks";
export type {
  DojoCollision,
  PoolCollision,
} from "./checks";
export {
  bracketBlocks,
  bracketDiagram,
  bracketRounds,
  feederIdOf,
  isElimination,
  knockoutMatches,
} from "./diagram";
export type {
  BracketDiagram,
  DiagramJoin,
  DiagramSlot,
  TreeBlock,
  TreeColumn,
  TreeMatch,
} from "./diagram";
export {
  drawDivision,
} from "./draw";
export {
  poolCountFor,
  qualifierPairings,
  qualifierRef,
  qualifierSlots,
} from "./pools";
export type {
  QualifierSlot,
} from "./pools";
export type {
  DrawInput,
} from "./draw";
export {
  byeLines,
  dojosOf,
  foldTree,
  lineAssignment,
  meetRound,
  nextPowerOfTwo,
  roundRobinOrder,
  seedOrder,
  snakeSplit,
  spreadDojosAcrossSplits,
} from "./seeding";
export type {
  DrawEntrant,
  DrawMatch,
  DrawResult,
  TreeSeat,
} from "./seeding";
