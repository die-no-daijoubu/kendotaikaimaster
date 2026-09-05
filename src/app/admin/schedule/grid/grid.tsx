"use client";

/**
 * The grid: the whole day, one column per court.
 *
 * Split out of `grid.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import * as React from "react";
import { courtClass } from "@/lib/courts";
import { CELL_MINUTES, rowTime, type GridCell, type ScheduleGrid } from "@/lib/schedule-grid";
import { cn } from "@/lib/utils";
import type { CourtId, ScheduleBlock } from "@/types";
import type { GridOps } from "../use-grid";
import type { ScheduleDivision } from "../schedule-editor";
import { Column } from "./column";
import { HallBar } from "./hall-bar";

/** Every row is this tall. Enough for a name and the figures under it. */
const ROW_HEIGHT = 46;

export function Grid({
  grid,
  courts,
  blocks,
  divisions,
  ops,
  dragging,
  troubled,
  onDragBlock,
  onDropAt,
  onOpenDivision,
}: {
  grid: ScheduleGrid;
  courts: CourtId[];
  blocks: ScheduleBlock[];
  divisions: Map<string, ScheduleDivision>;
  ops: GridOps;
  dragging: string | null;
  /** Rows a rule is unhappy about, shaded rather than described. */
  troubled: Set<number>;
  onDragBlock: (payload: string | null) => void;
  onDropAt: (court: CourtId, index: number) => void;
  onOpenDivision: (divisionId: string) => void;
}) {
  const [hovered, setHovered] = React.useState<number | null>(null);

  // A row of headroom under the last block, so a court's footer has somewhere
  // to sit and there is always something to drop onto below everything.
  const height = (grid.rows + 1) * ROW_HEIGHT;

  const byCourt = React.useMemo(() => {
    const out = new Map<CourtId, GridCell[]>();
    for (const court of courts) {
      out.set(
        court,
        grid.cells.filter((c) => c.court === court).sort((a, b) => a.row - b.row)
      );
    }
    return out;
  }, [grid.cells, courts]);

  /**
   * One cell per hall-wide break, taken from the first court that carries it.
   *
   * Every court has its own copy — it has to, or that court's clock would not
   * stop — but they are one event, they are projected to one time, and they are
   * drawn as one bar.
   */
  const hallRows = React.useMemo(() => {
    const seen = new Set<string>();
    const out: GridCell[] = [];
    for (const cell of [...grid.cells].sort((a, b) => a.row - b.row)) {
      const groupId = blocks.find((b) => b.id === cell.block.blockId)?.groupId;
      if (!groupId || seen.has(groupId)) continue;
      seen.add(groupId);
      out.push(cell);
    }
    return out;
  }, [grid.cells, blocks]);

  const inHallRow = React.useMemo(
    () => new Set(blocks.filter((b) => b.groupId).map((b) => b.id)),
    [blocks]
  );

  return (
    <div className="overflow-x-auto rounded-lg border">
      <div
        className="grid min-w-fit"
        style={{
          // 11rem, not 9.5: a court column narrower than this cannot hold
          // "Men's 1-2 Dan" and the split label beside it, and the whole grid
          // scrolls sideways anyway — so a phone scrolls a readable column
          // instead of fitting an unreadable one.
          gridTemplateColumns: `4rem repeat(${courts.length}, minmax(11rem, 1fr))`,
          gridTemplateRows: "auto auto",
        }}
      >
        {/*
          **Every child of this grid is placed explicitly**, and that is a rule
          rather than a style. A CSS grid auto-places children around whatever
          has been positioned by hand, so adding one hand-placed item — the
          hall-wide bar, in row 2 — pushed the four court columns into row 3,
          below everything, with court A landing in the 4rem time column. The
          screen still rendered, and every card still had a sensible top, so
          nothing short of looking at it caught it. Nothing here may rely on
          source order.
        */}
        <div
          className="sticky top-0 z-20 border-b border-r bg-card p-2 text-xs font-medium text-muted-foreground"
          style={{ gridRow: 1, gridColumn: 1 }}
        >
          Time
        </div>
        {courts.map((court, i) => (
          <div
            key={court}
            className="sticky top-0 z-20 border-b bg-card p-2 text-center"
            style={{ gridRow: 1, gridColumn: i + 2 }}
          >
            <span className={cn("rounded px-2 py-0.5 text-sm font-semibold", courtClass(court))}>
              Court {court}
            </span>
          </div>
        ))}

        {/*
          The hall-wide rows, drawn as **one bar across every court** rather
          than as a card per column. Lunch is one announcement to the whole
          room, and both printed programs draw it as a single band spanning the
          table — four separate cards that happen to line up is a different
          claim about the day.

          Placed in the same grid cell area as the court columns, so it overlays
          them without needing a second grid whose column widths could drift.
        */}
        <div
          className="pointer-events-none relative"
          style={{ gridRow: 2, gridColumn: `2 / -1`, height }}
        >
          {hallRows.map((cell) => (
            <HallBar
              key={cell.block.blockId}
              cell={cell}
              rowHeight={ROW_HEIGHT}
              block={blocks.find((b) => b.id === cell.block.blockId)}
              ops={ops}
            />
          ))}
        </div>

        <div className="relative border-r" style={{ gridRow: 2, gridColumn: 1, height }}>
          {Array.from({ length: grid.rows }, (_, row) => (
            <div
              key={row}
              className={cn(
                "absolute inset-x-0 border-b px-2 pt-0.5 text-right text-[0.7rem] tabular-nums",
                // The hour reads darker, so the eye finds 12:00 without counting.
                (grid.dayStart + row * CELL_MINUTES) % 60 === 0
                  ? "font-medium text-foreground"
                  : "text-muted-foreground",
                hovered === row && "bg-muted"
              )}
              style={{ top: row * ROW_HEIGHT, height: ROW_HEIGHT }}
              onMouseEnter={() => setHovered(row)}
              onMouseLeave={() => setHovered(null)}
            >
              {rowTime(row, grid.dayStart)}
            </div>
          ))}
        </div>

        {courts.map((court, i) => (
          <Column
            key={court}
            court={court}
            columnIndex={i}
            cells={byCourt.get(court) ?? []}
            hidden={inHallRow}
            blocks={blocks.filter((b) => b.court === court).sort((a, b) => a.order - b.order)}
            grid={grid}
            courts={courts}
            divisions={divisions}
            ops={ops}
            dragging={dragging}
            troubled={troubled}
            hovered={hovered}
            height={height}
            rowHeight={ROW_HEIGHT}
            onHover={setHovered}
            onDragBlock={onDragBlock}
            onDropAt={onDropAt}
            onOpenDivision={onOpenDivision}
          />
        ))}
      </div>
    </div>
  );
}
