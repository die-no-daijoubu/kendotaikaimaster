
/**
 * How big a division is, and which courts it runs on.
 *
 * This is the module that makes the schedule a *setup* screen rather than a
 * day-of one. Two things have to be answerable before a single match exists:
 *
 *   1. **How long will this division take?** Otherwise the grid is a list of
 *      names and the organizer is back to guessing, which is what the paper
 *      grid already did.
 *   2. **Which courts does it run on, and in how many pieces?** That is the
 *      decision the grid is *for*, and it is the same decision the bracket
 *      generator needs — so it is made here, once, and written into the
 *      division's format rather than typed into two screens.
 *
 * Both are estimates from the entry count, because in February there is no
 * draw yet. Once matches exist the projection uses them instead; see
 * `lib/schedule.ts`.
 *
 * Pure, and checked by `npm run verify:schedule`.
 */

/** Pairs in a round robin of n: 3 people is 3 matches, 4 is 6. */
export function roundRobinMatches(entrants: number): number {
  return entrants < 2 ? 0 : (entrants * (entrants - 1)) / 2;
}

/** n people into g groups, as evenly as the draw would split them. */
export function groupSizes(entrants: number, groups: number): number[] {
  const g = Math.max(1, groups);
  const base = Math.floor(entrants / g);
  const spare = entrants % g;
  return Array.from({ length: g }, (_, i) => base + (i < spare ? 1 : 0));
}

export {
  assignmentProblems,
  cleanSplits,
  courtsByDivision,
  estimatedBlockMinutes,
  estimatedMatches,
  formatForCourts,
  labelBlocks,
  matchesPerCourt,
  splitLabelFor,
} from "./estimates";
export type {
  PlanDivision,
} from "./estimates";
export {
  WOMENS_COURT,
  fillEmptyCourts,
  finalsHeldToEnd,
  planTheDay,
  sortForRunning,
  unplacedDivisions,
  womensCourtDivisions,
  youthCourtFor,
  youthDivisions,
} from "./ordering";
export type {
  DayPlan,
  DivisionPlan,
  FillDivision,
  FillOptions,
} from "./ordering";
export {
  ENTRANTS_PER_COURT,
  FORMAT_THRESHOLDS_LONG,
  FORMAT_THRESHOLDS_SHORT,
  alternativeFormat,
  proposeFormat,
  suggestedCourts,
} from "./proposals";
export type {
  FormatProposal,
  FormatThresholds,
} from "./proposals";
