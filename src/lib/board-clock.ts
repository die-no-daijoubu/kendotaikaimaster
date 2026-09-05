import type { Projection } from "@/lib/schedule";
import type { CourtId } from "@/types";

/**
 * The day's clock, as the Match Board needs it.
 *
 * The board has always answered *"where is court C up to?"* in **matches** —
 * `12 of 31 fought` — and never in **time**. Whether a court is running forty
 * minutes behind, and whether the finals will start when they are pinned to,
 * is the question an organizer actually asks at 2pm, and the answer lives on
 * `/admin/schedule`: the setup grid, admin-only, the screen you drag division
 * cards around on.
 *
 * None of the arithmetic is new. `projectSchedule()` already reads what has
 * happened, what is happening and what is left, and already switches a court
 * from the nominal estimate to its **own observed median** once it has completed
 * enough matches. This reduces its output to the handful of numbers a board
 * shows, so the page does not do that itself.
 *
 * Pure. Checked by `npm run verify:schedule`.
 *
 * **Read-only, and that is the design.** Court assignment stays on the grid and
 * a day-of exception stays a per-match move. A board that could edit times would
 * be a second schedule screen, which is the split that took eight commits over
 * three days to *not* converge before it was settled.
 */

export interface CourtClock {
  court: CourtId;
  /** Projected finish, minutes since midnight. `clockTime()` renders it. */
  end: number;
  /**
   * How far past a time it was pinned to hold. The single most useful number
   * here: *"the finals are 40 minutes late"* is a decision to make at 3pm, not
   * at 5:30. Absent when this court has nothing pinned, or is holding it.
   */
  lateBy?: number;
  /** What one match is actually taking on this court. */
  perMatchMinutes: number;
  /**
   * Whether that figure is this court's own measured pace or a guess.
   *
   * Worth showing rather than hiding: a projection built from five real matches
   * deserves more trust than one built from `shiai.minutes` plus a turnaround
   * nobody has tuned, and an organizer deciding whether to move a division is
   * entitled to know which they are looking at.
   */
  basis: "observed" | "nominal";
  /**
   * This court has blocks, so its end time means something.
   *
   * A court running matches the grid has no block for is **not** projected, and
   * says so rather than inventing a time. That follows from `formatForCourts`
   * reading blocks and never matches — the rule that stops a day-of move
   * becoming a permanent court assignment, which `verify:schedule` asserts.
   */
  projected: boolean;
}

export interface BoardClock {
  courts: CourtClock[];
  /** The latest any court is projected to finish. */
  end: number;
  /** Projected start per match id, and whether it is a fact or an estimate. */
  startOf: Record<string, { start: number; actual: boolean }>;
  /**
   * Matches on a court the grid does not run their division on, and which
   * nobody moved there. A mistake worth surfacing, not a time to invent.
   */
  unscheduled: number;
}

export function boardClock(projection: Projection): BoardClock {
  const startOf: BoardClock["startOf"] = {};
  for (const court of projection.courts) {
    for (const match of court.matches) {
      startOf[match.matchId] = { start: match.start, actual: match.actual };
    }
  }

  return {
    courts: projection.courts.map((court) => {
      // The largest overrun on the court, not the first. Two pinned blocks both
      // running late is one court running late by the worse of them.
      const late = court.blocks
        .map((block) => block.lateBy)
        .filter((value): value is number => value != null);

      return {
        court: court.court,
        end: court.end,
        ...(late.length ? { lateBy: Math.max(...late) } : {}),
        perMatchMinutes: court.perMatchMinutes,
        basis: court.basis,
        projected: court.blocks.length > 0,
      };
    }),
    end: projection.end,
    startOf,
    unscheduled: projection.unscheduled.length,
  };
}
