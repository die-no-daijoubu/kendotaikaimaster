"use client";

/**
 * One court's column, and where a dragged block may land in it.
 *
 * Split out of `grid.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import * as React from "react";
import { clockTime } from "@/lib/schedule";
import { CELL_MINUTES, type GridCell, type ScheduleGrid } from "@/lib/schedule-grid";
import { cn } from "@/lib/utils";
import type { CourtId, ScheduleBlock } from "@/types";
import type { GridOps } from "../use-grid";
import type { ScheduleDivision } from "../schedule-editor";
import { BlockCard } from "./block";

export function Column({
  court,
  columnIndex,
  cells,
  hidden,
  blocks,
  grid,
  courts,
  divisions,
  ops,
  dragging,
  troubled,
  hovered,
  height,
  rowHeight,
  onHover,
  onDragBlock,
  onDropAt,
  onOpenDivision,
}: {
  court: CourtId;
  /** Which grid column this court is, so it lands under its own header. */
  columnIndex: number;
  cells: GridCell[];
  /** Blocks drawn by the hall-wide bar instead of in this column. */
  hidden: Set<string>;
  blocks: ScheduleBlock[];
  grid: ScheduleGrid;
  courts: CourtId[];
  divisions: Map<string, ScheduleDivision>;
  ops: GridOps;
  dragging: string | null;
  troubled: Set<number>;
  hovered: number | null;
  height: number;
  rowHeight: number;
  onHover: (row: number | null) => void;
  onDragBlock: (payload: string | null) => void;
  onDropAt: (court: CourtId, index: number) => void;
  onOpenDivision: (divisionId: string) => void;
}) {
  const body = React.useRef<HTMLDivElement>(null);
  const [over, setOver] = React.useState<number | null>(null);

  /** Which position in this court's order a drop would land in. */
  const indexAt = (clientY: number): number => {
    const box = body.current?.getBoundingClientRect();
    if (!box) return blocks.length;
    const row = (clientY - box.top) / rowHeight;
    let index = 0;
    for (const cell of cells) {
      if (row < cell.row + cell.span / 2) break;
      index += 1;
    }
    return Math.min(index, blocks.length);
  };

  const last = cells.at(-1);
  const endsRow = last ? last.row + last.span : 0;

  return (
    <div
      ref={body}
      className={cn("relative", dragging && "bg-primary/5")}
      // Placed explicitly. The hall-wide bar and the time gutter are placed by
      // hand into row 2, and a grid with *any* explicitly placed item stops
      // auto-placing the rest around it -- so these columns flowed into row 3
      // instead, under everything, with court A landing in the 4rem time column.
      style={{ height, gridRow: 2, gridColumn: columnIndex + 2 }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(indexAt(e.clientY));
      }}
      onDragLeave={(e) => {
        if (!body.current?.contains(e.relatedTarget as Node | null)) setOver(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        const index = indexAt(e.clientY);
        setOver(null);
        onDropAt(court, index);
      }}
    >
      {/* The bands. Drawn per column, but each is the same row at the same
          height in every column, so they read as one stripe across the hall. */}
      {Array.from({ length: grid.rows }, (_, row) => (
        <div
          key={row}
          className={cn(
            "absolute inset-x-0 border-b",
            hovered === row && "bg-muted/60",
            // Job 5, drawn rather than described: the band where two high-grade
            // divisions are running at once.
            troubled.has(row) && "bg-warn/15"
          )}
          style={{ top: row * rowHeight, height: rowHeight }}
          onMouseEnter={() => onHover(row)}
          onMouseLeave={() => onHover(null)}
        />
      ))}

      {cells.map((cell, index) =>
        hidden.has(cell.block.blockId) ? null : (
        <BlockCard
          key={cell.block.blockId}
          cell={cell}
          index={index}
          count={cells.length}
          rowHeight={rowHeight}
          block={blocks.find((b) => b.id === cell.block.blockId)}
          columnBlocks={blocks}
          breakStart={
            cells.slice(index + 1).find((c) => c.block.kind !== "division")?.block.start
          }
          division={cell.block.divisionId ? divisions.get(cell.block.divisionId) : undefined}
          courts={courts}
          ops={ops}
          onDragStart={() => onDragBlock(`block:${cell.block.blockId}`)}
          onDragEnd={() => onDragBlock(null)}
          onOpenDivision={onOpenDivision}
        />
      ))}

      {over != null && (
        <div
          className="pointer-events-none absolute inset-x-1 z-10 h-1 rounded-full bg-primary"
          style={{ top: (cells[over]?.row ?? endsRow) * rowHeight - 2 }}
        />
      )}

      {/* Job 7, per court. Sits under the last block, where the eye ends up. */}
      {cells.length > 0 && (
        <p
          className="absolute inset-x-1 truncate rounded border border-dashed px-1.5 py-1 text-[0.7rem] text-muted-foreground"
          style={{ top: endsRow * rowHeight + 3 }}
        >
          Ends about{" "}
          <strong className="tabular-nums text-foreground">
            {clockTime(grid.dayStart + endsRow * CELL_MINUTES)}
          </strong>
        </p>
      )}

      {!cells.length && (
        <p className="absolute inset-x-0 top-4 text-center text-xs text-muted-foreground">
          {dragging ? "Drop here" : "Empty"}
        </p>
      )}
    </div>
  );
}
