
/**
 * When each block and each match is expected to start.
 *
 * The organizer asked for this directly: "is there a way to automate time
 * stamps based on scorekeeping? and then estimate based on match times?" Yes,
 * and it is the right design — a schedule somebody maintains by hand is wrong
 * by 10:30 and abandoned by lunch.
 *
 * Three sources of truth, in this order, per court:
 *
 *   1. **What has happened.** A completed match has a real start and a real end,
 *      written by the server. Nothing is projected over the top of it.
 *   2. **What is happening.** The live match started at a known time; add what
 *      a match on that court is currently taking.
 *   3. **What is left.** Cumulative estimate forward from there.
 *
 * And the estimate learns. Once a court has completed a handful of matches it
 * stops using the nominal shiai time and uses that court's own observed median,
 * so a court running fast pulls its own projection down without anybody
 * touching a setting.
 *
 * Pure — no React, no Firestore, no `Date` beyond reading a timestamp. Checked
 * by `npm run verify:schedule`.
 */

export {
  OBSERVED_AFTER,
  SCHEDULE_DEFAULTS,
  TOURNAMENT_TIME_ZONE,
  byCourtOrder,
  clockTime,
  courtOrder,
  formatDuration,
  matchMoveProblems,
  minutesOfDay,
  nominalMinutes,
  observedMinutes,
  parseClock,
} from "./clock";
export type {
  ScheduleMatch,
} from "./clock";
export {
  partsOf,
  projectSchedule,
  scheduleProblems,
} from "./projection";
export type {
  MovedMatch,
  ProjectInput,
  ProjectedBlock,
  ProjectedCourt,
  ProjectedMatch,
  Projection,
} from "./projection";
