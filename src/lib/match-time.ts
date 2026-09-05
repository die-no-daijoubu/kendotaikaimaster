import { rulesForStage } from "@/lib/divisions";
import type { Division, Match, ShiaiRule, TournamentSchedule } from "@/types";

/**
 * How long a match takes.
 *
 * Its own module because both halves of the schedule need it and neither can
 * own it: `lib/schedule.ts` projects the day from it and `lib/schedule-plan.ts`
 * sizes the blocks with it. Pure, and checked by `npm run verify:schedule`.
 *
 * **One number, not four.** This used to be a weighted average over three
 * percentages — what share of bouts end early on a clean men, go the distance,
 * or go to encho — with a fourth constant for how long a decisive bout runs
 * compared to a full one. The model was not wrong. It asked for real knowledge
 * in a form nobody has it in: no one who has scheduled a tournament on paper
 * has ever decided what fraction of bouts end early, and everyone who has knows
 * that a three-minute match takes about four and a half, door to door.
 *
 * That is `turnaroundMinutes`. The two models agree to within six tenths of a
 * minute at every bout length the tournament runs, and it matters less than
 * even that suggests, because `observedMinutes` replaces the estimate with what
 * the court is actually doing as soon as the day gives it five matches to
 * measure.
 */

/**
 * What a match costs beyond its bout time, before anybody has tuned anything.
 *
 * Ninety seconds. A 3′ bout comes out at 4.5 minutes and a 2′ youth bout at
 * 3.5, which is what the three-percentage model returned for the same bouts
 * (4.4 and 3.6) and what both printed programs imply across a day.
 */
export const TURNAROUND_DEFAULT = 1.5;

export type PaceInput = Pick<TournamentSchedule, "turnaroundMinutes">;

/**
 * What one match under this rule is expected to take.
 *
 * The bout plus the turnaround. A division with no shiai time set gets the
 * default bout length rather than zero: a block estimated at no time at all
 * would pull every later block on that court forward.
 *
 * **The encho allowance went with the percentages, and deliberately.** Under
 * the old model, permitting encho at a stage added 0.45 minutes to the average
 * match — fifteen per cent of bouts running three minutes longer. That is a
 * second knob modelling an effect a half-hour cell cannot draw: it takes
 * sixty-six matches of it to move a block by one cell. Where the difference
 * between divisions is real it is already captured by the thing the printed
 * program actually varies and the organizers actually set — the bout length,
 * per division, 2′ for the children and 4′ for a final.
 */
export function expectedMatchMinutes(
  rule: ShiaiRule | undefined,
  schedule: PaceInput
): number {
  return (rule?.minutes ?? 3) + schedule.turnaroundMinutes;
}

/** What one match of a division is expected to take, at a given stage. */
export function stageMatchMinutes(
  division: Pick<Division, "shiai"> | undefined,
  stage: Match["stage"],
  schedule: PaceInput
): number {
  return expectedMatchMinutes(rulesForStage(division?.shiai, stage), schedule);
}
