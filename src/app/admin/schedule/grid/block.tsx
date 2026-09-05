"use client";

/**
 * One block on the grid, and the menu that edits it.
 *
 * Split out of `grid.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import * as React from "react";
import { AlertTriangle, ChevronDown, ChevronUp, GripVertical, MoreHorizontal, PauseCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { clockTime, formatDuration, partsOf } from "@/lib/schedule";
import { cleanSplits } from "@/lib/schedule-plan";
import { type GridCell } from "@/lib/schedule-grid";
import { cn } from "@/lib/utils";
import type { CourtId, ScheduleBlock } from "@/types";
import type { GridOps } from "../use-grid";
import type { ScheduleDivision } from "../schedule-editor";

export function BlockCard({
  cell,
  index,
  count,
  rowHeight,
  block,
  columnBlocks,
  breakStart,
  division,
  courts,
  ops,
  onDragStart,
  onDragEnd,
  onOpenDivision,
}: {
  cell: GridCell;
  index: number;
  count: number;
  rowHeight: number;
  block: ScheduleBlock | undefined;
  /** Everything on this court, so a block can count its own pieces. */
  columnBlocks: ScheduleBlock[];
  /** When the next break below it is projected to start, if there is one. */
  breakStart: number | undefined;
  division: ScheduleDivision | undefined;
  courts: CourtId[];
  ops: GridOps;
  onDragStart: () => void;
  onDragEnd: () => void;
  onOpenDivision: (divisionId: string) => void;
}) {
  const { block: projected, span, minutes } = cell;
  const isDivision = projected.kind === "division";
  const splitCount = division?.courts.length ?? 1;
  const everyCourt = Boolean(block?.groupId);
  const parts = block ? partsOf(columnBlocks, block) : { index: 0, total: 1 };
  // Only where there is a break below to pause at. A division cut in half with
  // nothing between the halves is just the same division twice.
  const nextBreak = block
    ? columnBlocks.find((b) => b.order > block.order && b.kind !== "division")
    : undefined;
  const canPause = block != null && nextBreak != null && parts.total === 1;
  /** Where the break would be held, if pausing here holds it. */
  const breakAt = nextBreak?.pinnedStart ?? clockTime(breakStart ?? projected.end);
  /**
   * What this block is called, in one place.
   *
   * The name, its tooltip and the actions menu all say the same thing — the
   * menu because a popover that acts on "this block" should name the block.
   */
  const label = isDivision
    ? (division?.shortName ?? division?.name ?? projected.divisionId ?? "Division")
    : projected.label || "Break";

  /** Match counts this court's share can be cut at without opening a round. */
  const cuts = division?.format
    ? cleanSplits({ format: division.format }, division.entrants, splitCount)
    : [];
  const onARound = cuts.includes(projected.expectedMatches);

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", projected.blockId);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      title={`${clockTime(projected.start)}–${clockTime(projected.end)} · ${formatDuration(minutes)} · ${span} cell${span === 1 ? "" : "s"}`}
      style={{ top: cell.row * rowHeight + 2, height: span * rowHeight - 4 }}
      className={cn(
        "group absolute inset-x-1 z-10 flex cursor-grab flex-col overflow-hidden rounded-md border px-1.5 py-1 shadow-sm active:cursor-grabbing",
        isDivision ? "bg-card" : "border-dashed bg-muted",
        everyCourt && "border-solid bg-accent/30",
        projected.live && "border-primary/60 bg-primary/5",
        projected.done && "opacity-70"
      )}
    >
      <div className="flex min-w-0 items-start gap-1">
        <GripVertical className="mt-0.5 size-3 shrink-0 text-muted-foreground" />

        <div className="min-w-0 flex-1">
          {/*
            The name gets the line, at every size. A one-cell division and a
            six-cell one both read — which the version sized by duration could
            not manage, and it is the only thing a block has to say.
          */}
          {isDivision ? (
            <button
              type="button"
              onClick={() => projected.divisionId && onOpenDivision(projected.divisionId)}
              title={division?.name ?? label}
              className="block w-full truncate text-left text-xs font-medium leading-tight hover:underline"
            >
              {label}
              {block?.splitLabel && (
                <span className="ml-1 font-normal text-muted-foreground">
                  {block.splitLabel}
                  {splitCount > 1 && `/${splitCount}`}
                </span>
              )}
              {/* Which half of a division paused for lunch this is. The total
                  is counted from the grid, never stored. */}
              {parts.total > 1 && (
                <span className="ml-1 font-normal text-muted-foreground">
                  · {parts.index + 1} of {parts.total}
                </span>
              )}
            </button>
          ) : (
            <span title={label} className="block truncate text-xs font-medium leading-tight">
              {label}
            </span>
          )}

          {/*
            The arithmetic, on the block. The cell count rounds the estimate, so
            the estimate is printed beside it rather than hidden behind it — a
            number you can check is a number you can argue with.
          */}
          <p className="flex flex-wrap items-baseline gap-x-1.5 text-[0.7rem] tabular-nums text-muted-foreground">
            <span>{formatDuration(minutes)}</span>
            {projected.matchCount > 0 ? (
              <span>
                {projected.completedCount}/{projected.matchCount}
              </span>
            ) : (
              isDivision && <span>{division?.entrants ?? 0} in</span>
            )}
            {everyCourt && <span>all courts</span>}
            {projected.live && <span className="text-primary">on now</span>}
            {projected.lateBy != null && (
              <span className="inline-flex items-center gap-0.5 text-destructive">
                <AlertTriangle className="size-3" />
                {formatDuration(projected.lateBy)} late
              </span>
            )}
            {/*
              Where a tidy cut would be, on a piece that has been cut.
              "As many as fit before lunch" usually lands mid-round, which is
              legal and worse to run: the round cannot be posted, the next
              cannot be called, and nobody in it can be told when to come back.
              So the grid says where the round ends and lets somebody take it.
            */}
            {parts.total > 1 && projected.expectedMatches === 0 && (
              <span className="text-warn" title="Everything fits before the break, so this piece has nothing to run. Remove the pause.">
                nothing left — pause not needed
              </span>
            )}
            {parts.total > 1 && parts.index === 0 && cuts.length > 0 && (
              <span
                className={onARound ? "text-success" : "text-warn"}
                title={`A round ends after ${cuts.join(" or ")} matches on this court. This piece runs ${projected.expectedMatches}.`}
              >
                {onARound
                  ? `round ends at ${projected.expectedMatches}`
                  : `mid-round · clean at ${cuts.join(", ")}`}
              </span>
            )}
          </p>
        </div>

        {/*
          One control, not five. The five icon buttons here were `opacity-0`
          until hover — invisible, and still 112px wide in a 216px card, so the
          name they were sitting beside got 71px and every division read
          "Men's…". Invisible is not the same as absent: a hidden button holds
          its column open at every width, and on a phone there was no hover to
          reveal it with either. Folding them into one menu gives the name the
          card back and makes the actions reachable by touch, with words on
          them instead of a scissors icon nobody could read.
        */}
        <BlockMenu
          label={label}
          blockId={projected.blockId}
          divisionId={isDivision ? projected.divisionId : undefined}
          splitCount={splitCount}
          courts={courts}
          canPause={canPause}
          breakAt={breakAt}
          cuts={cuts}
          index={index}
          count={count}
          ops={ops}
        />
      </div>

      {/*
        A break says how long it is and, optionally, when to hold it. Blank is
        the normal case and the useful one: where lunch lands is the answer the
        grid gives — "LUNCH will be around 12:00pm" — not a time somebody has to
        know in advance.
      */}
      {!isDivision && block && span > 1 && (
        <div className="mt-auto flex flex-wrap items-center gap-1">
          <Input
            value={block.label ?? ""}
            onChange={(e) => ops.patch(block.id, { label: e.target.value })}
            placeholder="Lunch"
            className="h-6 min-w-14 flex-1 text-xs"
          />
          <Input
            type="number"
            value={String(block.minutes ?? 30)}
            onChange={(e) => ops.patch(block.id, { minutes: Number(e.target.value) || 0 })}
            aria-label="Minutes"
            className="h-6 w-12 text-xs"
          />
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
            title="Blank means wherever it falls. A time holds it there."
            className="h-6 w-20 text-xs"
          />
        </div>
      )}
    </div>
  );
}

/**
 * Everything you can do to a block, behind one button.
 *
 * It was five icon buttons in a row, revealed on hover. That cost the name
 * more width than the name had — and a hover-only control is not a control at
 * all on the phone an organizer is holding in the hall. So: one 24px trigger
 * that is always visible, and a popover with words in it.
 *
 * Splitting stays first because it is job 2 with its cost stated, one division
 * at a time — the whole reason the three layout buttons that re-decided it for
 * sixteen divisions at once are gone.
 */
function BlockMenu({
  label,
  blockId,
  divisionId,
  splitCount,
  courts,
  canPause,
  breakAt,
  cuts,
  index,
  count,
  ops,
}: {
  label: string;
  blockId: string;
  /** Absent on a break, which cannot be split and has no draw to write back. */
  divisionId?: string;
  splitCount: number;
  courts: CourtId[];
  canPause: boolean;
  breakAt: string;
  cuts: number[];
  index: number;
  count: number;
  ops: GridOps;
}) {
  const [open, setOpen] = React.useState(false);
  const most = Math.min(6, courts.length);

  /** Every item closes the menu: acting on a block moves the card it is anchored to. */
  const act = (fn: () => void) => () => {
    fn();
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-muted-foreground"
            aria-label={`Actions for ${label}`}
            title="Split, pause, move or remove"
          >
            <MoreHorizontal className="size-3" />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-60 space-y-2 p-3">
        <p className="truncate text-xs font-medium" title={label}>
          {label}
        </p>

        {divisionId && (
          <div className="space-y-1.5 border-t pt-2">
            <p className="text-xs text-muted-foreground">Run this division on</p>
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: most }, (_, i) => i + 1).map((n) => (
                <Button
                  key={n}
                  variant={n === splitCount ? "default" : "outline"}
                  size="sm"
                  className="h-7 w-9 px-0 tabular-nums"
                  onClick={act(() => ops.setCourtCount(divisionId, n, courts))}
                >
                  {n}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Courts. Splitting writes back to the division&rsquo;s bracket, so the draw and the
              grid always agree.
            </p>
          </div>
        )}

        <div className="flex flex-col border-t pt-2">
          {/* "Men's 4Dan+ may pause halfway and resume after lunch depending on
              time" — a program's own italics, under the lunch row. Only
              offered where there is a break below to pause at. */}
          {divisionId && canPause && (
            <Button
              variant="ghost"
              size="sm"
              className="justify-start"
              title={`Run as much as fits before the break and the rest after${
                cuts.length ? `. A round ends after ${cuts.join(", ")} matches` : ""
              }`}
              onClick={act(() => ops.pauseAtBreak(blockId, breakAt))}
            >
              <PauseCircle className="size-3.5" />
              Pause for the break
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="justify-start"
            disabled={index === 0}
            onClick={act(() => ops.nudge(blockId, -1))}
          >
            <ChevronUp className="size-3.5" />
            Move up
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="justify-start"
            disabled={index === count - 1}
            onClick={act(() => ops.nudge(blockId, 1))}
          >
            <ChevronDown className="size-3.5" />
            Move down
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="justify-start text-destructive hover:text-destructive"
            onClick={act(() => ops.remove(blockId))}
          >
            <Trash2 className="size-3.5" />
            Remove from the grid
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
