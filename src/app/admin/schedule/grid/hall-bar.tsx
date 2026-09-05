"use client";

/**
 * The bar across the top: what the hall as a whole is doing.
 *
 * Split out of `grid.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import { Trash2, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clockTime, formatDuration } from "@/lib/schedule";
import { type GridCell } from "@/lib/schedule-grid";
import type { ScheduleBlock } from "@/types";
import type { GridOps } from "../use-grid";

/**
 * A hall-wide break, as one bar across every court.
 *
 * Lunch is one announcement to the whole room, and both printed programs draw
 * it as a single band spanning the table with its own sentence inside it —
 * *"LUNCH will be around 12:00pm — please wait for announcements!"* Four cards
 * that happen to line up would be a different claim about the day.
 *
 * The time on it is normally the one the grid worked out, shown as *about*,
 * because that is the order those two things happen in: the grid is laid out
 * and then the sentence is written. Typing one holds it there instead.
 */
export function HallBar({
  cell,
  rowHeight,
  block,
  ops,
}: {
  cell: GridCell;
  rowHeight: number;
  block: ScheduleBlock | undefined;
  ops: GridOps;
}) {
  if (!block) return null;
  const held = Boolean(block.pinnedStart);

  return (
    <div
      className="pointer-events-auto absolute inset-x-1 z-20 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-dashed bg-muted px-2 py-1 shadow-sm"
      style={{ top: cell.row * rowHeight + 2, height: cell.span * rowHeight - 4 }}
    >
      <UtensilsCrossed className="size-3.5 shrink-0 text-muted-foreground" />
      <Input
        value={block.label ?? ""}
        onChange={(e) => ops.patch(block.id, { label: e.target.value })}
        placeholder="Lunch"
        className="h-6 w-24 text-xs font-medium"
        aria-label="What this break is"
      />
      {/*
        The held time and the time it lands are two different facts and the bar
        has to say both. "Not before 10:30" cannot stop a court that is still
        fighting at noon, so a bar reading "held at 12:19" when 10:30 was typed
        is telling the organizer their own setting back, wrongly.
      */}
      <span className="text-xs tabular-nums">
        {held ? (
          <>
            not before <strong>{block.pinnedStart}</strong>
            {block.pinnedStart !== clockTime(cell.block.start) && (
              <> · starts <strong>{clockTime(cell.block.start)}</strong></>
            )}
          </>
        ) : (
          <>
            about <strong>{clockTime(cell.block.start)}</strong>
          </>
        )}
        {cell.block.lateBy != null && (
          <span className="ml-1 text-destructive">
            {formatDuration(cell.block.lateBy)} late
          </span>
        )}
      </span>
      <Input
        type="number"
        value={String(block.minutes ?? 45)}
        onChange={(e) => ops.patch(block.id, { minutes: Number(e.target.value) || 0 })}
        aria-label="Minutes"
        className="h-6 w-14 text-xs"
      />
      <span className="text-xs text-muted-foreground">minutes, every court</span>

      <Input
        type="time"
        value={block.pinnedStart ?? ""}
        onChange={(e) =>
          ops.patch(block.id, {
            pinnedStart: e.target.value || undefined,
            ...(e.target.value ? {} : { pinnedRule: undefined }),
          })
        }
        aria-label="Hold until"
        title="Blank means wherever it falls, which is the usual case. A time holds it there."
        // Wide enough for a meridiem — see the note in `format-panel.tsx`.
        className="ml-auto h-6 w-32 text-xs"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Remove the break"
        onClick={() => ops.remove(block.id)}
      >
        <Trash2 className="size-3" />
      </Button>
    </div>
  );
}
