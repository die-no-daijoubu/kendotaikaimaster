import { clockTime, type ProjectedBlock, type Projection } from "@/lib/schedule";
import type { CourtId } from "@/types";

/**
 * The day as half-hour rows, which is how the organizers actually build it.
 *
 * **The working method is Excel with one cell per thirty minutes**, courts
 * across and time down, so the columns can be read against each other. This
 * module is that sheet: it takes the projection — which knows, to the minute,
 * when everything starts — and quantises it into rows.
 *
 * That quantisation is the point, not a limitation. The screen this replaces
 * drew every card at two pixels per minute, which asserts that a February
 * estimate knows a division ends at 16:47. It does not. It knows the division
 * takes about four half-hours. Rounding to the cell is the honest form of what
 * is actually known, and it has two consequences worth having:
 *
 *   - **Every block has room for its own name.** A one-cell division and a
 *     six-cell one are both at least a cell tall. Sizing a card by its duration
 *     is what made every card in a four-column grid read "Men's 4…", which is
 *     the one thing a card must not do.
 *   - **A row is a thing you can ask a question about.** "What is running
 *     between 11:00 and 11:30, on every court" is a row read, and it is how
 *     three of the seven jobs this screen exists for get answered: whether the
 *     high-grade divisions collide, when lunch lands, when the day ends.
 *
 * Nothing here is stored. Every cell count is recomputed from the projection on
 * each render — from entry counts in February, from match timestamps on the
 * day, and the grid does not know or care which.
 *
 * Pure, and checked by `npm run verify:schedule`.
 */

/**
 * Thirty minutes to a cell.
 *
 * A constant rather than a setting, because it is what the organizers already
 * use and nobody has asked for another. Fifteen would put thirty-six rows on a
 * nine-hour day, which stops fitting on a screen — and reading across the row
 * is the whole reason the grid is drawn against time at all. If it ever does
 * need to move, this is the only place it is written down.
 */
export const CELL_MINUTES = 30;

/** Which row a minute falls in, counting from the start of the day. */
export function cellIndex(minutes: number, dayStart: number): number {
  return Math.floor((minutes - dayStart) / CELL_MINUTES);
}

/**
 * How many cells something of this length occupies.
 *
 * Rounded **up**, always, and never below one. Up is the direction that does
 * not surprise anybody at four in the afternoon, and the spare minutes inside
 * the last cell are what absorbs the next division starting a little late. A
 * division short enough to round to nothing still has to be somewhere.
 */
export function cellSpan(minutes: number): number {
  return Math.max(1, Math.ceil(minutes / CELL_MINUTES));
}

/** The clock time a row starts at. Row 0 is the first match of the day. */
export function rowTime(row: number, dayStart: number): string {
  return clockTime(dayStart + row * CELL_MINUTES);
}

export interface GridCell {
  block: ProjectedBlock;
  court: CourtId;
  /** The row it starts in. */
  row: number;
  /** How many rows it covers. At least one. */
  span: number;
  /** Its real estimated length, for the label. Not the same as `span × 30`. */
  minutes: number;
}

export interface ScheduleGrid {
  /** Minutes since midnight the first row starts at. */
  dayStart: number;
  /** How many rows the day needs. At least one screenful. */
  rows: number;
  /** Every block, placed. Ordered by court, then row. */
  cells: GridCell[];
  /** When the busiest court is expected to finish. Job 7. */
  end: number;
}

/**
 * Lay the projection out as cells.
 *
 * **A block's row comes from its projected start. Its span comes from its own
 * length, clamped so it cannot reach its successor.** Both halves are
 * corrections to something that looked right and was not.
 *
 * Taking the row from the *cumulative span* rather than the start is what drew
 * lunch on four different rows on four courts, all of them projected to start
 * at the same minute — each block reserved its whole rounded-up duration and
 * the block after it was pushed below that reservation instead of sitting where
 * its own time said. The rounding, not the schedule, was disagreeing.
 *
 * Taking the span from *where the successor starts* fixes that but overstates:
 * a twenty-five-minute division above a lunch held at noon drew two cells tall,
 * as though the idle half hour before the break were work. The floor really is
 * empty and the grid should show it — that is how somebody notices the court
 * could have taken more.
 *
 * The clamp is only for rounding. Two blocks never share a row: a fifteen-minute
 * division starting at 11:20 and the one after it starting at 11:35 both fall in
 * the 11:00 row, and the second is given the next one down. The grid is a
 * picture of the day, and two things drawn on top of each other is not one.
 */
export function layOutGrid(
  projection: Projection,
  dayStart: number,
  courts: CourtId[]
): ScheduleGrid {
  const cells: GridCell[] = [];

  for (const court of courts) {
    const column = projection.courts.find((c) => c.court === court);
    if (!column) continue;

    const ordered = [...column.blocks].sort((a, b) => a.order - b.order);

    const rows: number[] = [];
    let previous = -1;
    for (const block of ordered) {
      const row = Math.max(cellIndex(block.start, dayStart), previous + 1, 0);
      rows.push(row);
      previous = row;
    }

    ordered.forEach((block, i) => {
      const minutes = Math.max(0, block.end - block.start);
      const next = rows[i + 1];
      // Its own length, but never into the block below it. The gap that is left
      // when it finishes early is idle floor, and drawing it is the point.
      const span =
        next != null ? Math.min(cellSpan(minutes), next - rows[i]) : cellSpan(minutes);
      cells.push({ block, court, row: rows[i], span: Math.max(1, span), minutes });
    });
  }

  const lastRow = cells.reduce((n, cell) => Math.max(n, cell.row + cell.span), 0);

  return {
    dayStart,
    // A day always draws at least six hours of floor, so an empty grid is
    // something to drag onto rather than a single empty row.
    rows: Math.max(12, lastRow),
    cells,
    end: projection.end,
  };
}

export interface RowOccupant {
  court: CourtId;
  block: ProjectedBlock;
}

/** What is running in one row, on every court. The unit three jobs read. */
export function occupantsOfRow(grid: ScheduleGrid, row: number): RowOccupant[] {
  return grid.cells
    .filter((cell) => cell.row <= row && row < cell.row + cell.span)
    .map((cell) => ({ court: cell.court, block: cell.block }));
}

/**
 * Where a break belongs in one court's order, to land near a given time.
 *
 * Job 6 is *"get an estimate of when lunch will be"*, which means the time is an
 * output — but a button that adds lunch still has to put it somewhere, and the
 * bottom of the column is not it. This finds the position where the court
 * crosses the target: after the last block that finishes before it.
 *
 * Deliberately not a pin. The hall announces "LUNCH will be around 12:00pm"
 * *after* the grid is laid out, and a court that gets there at 12:08 has a
 * slightly later lunch rather than a problem. Placing it here and letting the
 * grid report where it lands is that sentence, in the right order.
 */
export function breakPositionFor(
  grid: ScheduleGrid,
  court: CourtId,
  targetMinutes: number
): number {
  const column = grid.cells
    .filter((cell) => cell.court === court)
    .sort((a, b) => a.row - b.row);
  if (!column.length) return 0;

  /**
   * Nearest, not "before the first block that runs past it".
   *
   * *"Aim for noon but it can be earlier or later depending on that year's
   * numbers."* Always breaking before the straddling block means a court whose
   * morning ends at 11:20 eats forty minutes early when finishing that block
   * would have put lunch at 12:05 — five minutes late and much closer to what
   * was asked for. Both are legal; the closer one is the answer.
   */
  let best = 0;
  let bestGap = Infinity;
  for (let index = 0; index <= column.length; index += 1) {
    // Where lunch would start if it went here: when the block before it ends.
    const start = index === 0 ? grid.dayStart : column[index - 1].block.end;
    const gap = Math.abs(start - targetMinutes);
    if (gap < bestGap) {
      bestGap = gap;
      best = index;
    }
  }

  // Never first: a court that breaks before it has fought anything is a court
  // that has not started, whatever the arithmetic says.
  return Math.max(1, best);
}

/**
 * Every row that has anything on it, with what is on it.
 *
 * The shape the rule checks walk. Rows with nothing running are skipped rather
 * than reported: an empty band is spare floor, which the grid already draws.
 */
export function occupiedRows(grid: ScheduleGrid): { row: number; on: RowOccupant[] }[] {
  const out: { row: number; on: RowOccupant[] }[] = [];
  for (let row = 0; row < grid.rows; row += 1) {
    const on = occupantsOfRow(grid, row);
    if (on.length) out.push({ row, on });
  }
  return out;
}
