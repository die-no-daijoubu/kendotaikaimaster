"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  GripVertical,
  Loader2,
  Redo2,
  Trash2,
  Undo2,
  UtensilsCrossed,
  Wand2,
} from "lucide-react";

import { Problems, TextField, useDraft } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  clockTime,
  formatDuration,
  parseClock,
  projectSchedule,
  scheduleProblems,
  type ScheduleMatch,
} from "@/lib/schedule";
import {
  finalsRowBlock,
  LUNCH_LABEL,
  LUNCH_MINUTES,
  LUNCH_TARGET,
  onCourt,
} from "@/lib/schedule-day";
import { breakPositionFor, CELL_MINUTES, layOutGrid } from "@/lib/schedule-grid";
import { hallProblems, troubledRows } from "@/lib/schedule-rules";
import {
  assignmentProblems,
  courtsByDivision,
  fillEmptyCourts,
  finalsHeldToEnd,
  labelBlocks,
  unplacedDivisions,
  WOMENS_COURT,
  youthCourtFor,
} from "@/lib/schedule-plan";
import type {
  BracketFormat,
  CourtId,
  DivisionKind,
  DivisionStatus,
  ScheduleBlock,
  ShiaiRules,
  TournamentSchedule,
} from "@/types";
import { CourtsCard } from "./courts-card";
import { DivisionDialog } from "./division-dialog";
import { FormatPanel } from "./format-panel";
import { Grid } from "./grid";
import { useGrid } from "./use-grid";
import { saveScheduleAction } from "./actions";

/**
 * The schedule: a configuration screen with seven jobs, in order.
 *
 *   1. What shape is each division, for the number who registered and the time
 *      there is — the format panel.
 *   2. How many courts is it split across — the same panel, and the scissors on
 *      a block.
 *   3. Which courts — the grid. Dragging is the answer.
 *   4. What order each court runs them in — the grid, top to bottom.
 *   5. Are the high-grade divisions all running at once — shaded rows.
 *   6. When will lunch be — where the lunch row lands.
 *   7. How long is the day — the column footers and the total.
 *
 * It owns one decision the rest of the app depends on: **which courts a
 * division runs on, and in how many pieces.** Saving writes that into the
 * division's format, which is what the draw reads. Two screens setting the same
 * fact is how the printed grid and the bracket sheets end up disagreeing.
 *
 * **What this is not is a day-of screen.** The live board is `/admin/matches`.
 * The projection is here because jobs 6 and 7 need it, and because once real
 * matches exist it answers them from timestamps instead of estimates — which is
 * the same arithmetic with better inputs, and it means the grid stays true
 * through the afternoon without anybody maintaining it.
 */

export interface ScheduleDivision {
  id: string;
  name: string;
  shortName?: string;
  status: DivisionStatus;
  kind: DivisionKind;
  order?: number;
  /**
   * Age, rank and gender bounds — what decides which divisions are the
   * children's, which are the high grades, and what runs when.
   */
  eligibility?: {
    ageMin?: number;
    ageMax?: number;
    rankMin?: number;
    rankMax?: number;
    gender?: string[];
  };
  entrants: number;
  /** Entrants who are also on the shinpan roster. */
  shinpanEntrants?: number;
  shiai?: ShiaiRules;
  format?: BracketFormat;
  /** Courts it occupies on the grid. Derived from the blocks, never typed. */
  courts: CourtId[];
}

export type ScheduleDraft = Pick<
  TournamentSchedule,
  "blocks" | "startsAt" | "turnaroundMinutes" | "endsBy"
>;

export function ScheduleEditor({
  schedule,
  courts,
  divisions,
  matches,
  shinpanAvailable,
  shinpanPerCourt,
}: {
  schedule: ScheduleDraft;
  courts: CourtId[];
  divisions: ScheduleDivision[];
  matches: ScheduleMatch[];
  shinpanAvailable: number;
  shinpanPerCourt: number;
}) {
  const draft = useDraft<ScheduleDraft>(schedule, saveScheduleAction, { quiet: true });
  const value = draft.value;
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [openDivision, setOpenDivision] = React.useState<string | null>(null);

  /**
   * Auto-save, unless somebody is trying things out.
   *
   * Both halves are real. Most of the time this screen is being tidied and
   * nobody should have to find a Save button; but laying out a day is
   * *experimenting*, and doing that against a document everybody else is
   * reading is unnerving. Turning it off is a deliberate act with a visible
   * state and an explicit Save.
   */
  const [autoSave, setAutoSave] = React.useState(true);

  /** Every grid this session has been through, so anything can be taken back. */
  const [past, setPast] = React.useState<ScheduleBlock[][]>([]);
  const [future, setFuture] = React.useState<ScheduleBlock[][]>([]);

  /**
   * Fill's women's-court preference. On by default: one year ran
   * every women's division on one court and that is what most organizers want,
   * but another spread them across two, so it stays a switch rather than a rule.
   */
  const [womensCourt, setWomensCourt] = React.useState(true);

  const save = draft.save;
  const dirty = draft.dirty;
  const saving = draft.saving;
  React.useEffect(() => {
    if (!autoSave || !dirty || saving) return;
    const timer = setTimeout(() => void save(), 1500);
    return () => clearTimeout(timer);
  }, [autoSave, dirty, saving, save, value]);

  const setBlocks = React.useCallback(
    (blocks: ScheduleDraft["blocks"], remember = true) =>
      draft.set((current) => {
        if (remember) {
          setPast((stack) => [...stack.slice(-49), current.blocks]);
          setFuture([]);
        }
        return { ...current, blocks };
      }),
    [draft]
  );

  const undo = React.useCallback(() => {
    setPast((stack) => {
      const previous = stack.at(-1);
      if (!previous) return stack;
      draft.set((current) => {
        setFuture((ahead) => [current.blocks, ...ahead]);
        return { ...current, blocks: previous };
      });
      return stack.slice(0, -1);
    });
  }, [draft]);

  const redo = React.useCallback(() => {
    setFuture((stack) => {
      const next = stack[0];
      if (!next) return stack;
      draft.set((current) => {
        setPast((behind) => [...behind, current.blocks]);
        return { ...current, blocks: next };
      });
      return stack.slice(1);
    });
  }, [draft]);

  // Labelled on every edit rather than only on save, so a block reads "B/2" the
  // moment it is dropped on a second court.
  const ops = useGrid(value.blocks, (next) => setBlocks(labelBlocks(next)));

  /** Each division with the courts the grid currently gives it. */
  const withCourts = React.useMemo(() => {
    const byDivision = courtsByDivision(value.blocks);
    return divisions.map((d) => ({ ...d, courts: byDivision.get(d.id) ?? [] }));
  }, [divisions, value.blocks]);

  const divisionMap = React.useMemo(
    () => new Map(withCourts.map((d) => [d.id, d])),
    [withCourts]
  );

  const dayStart = parseClock(value.startsAt) ?? 540;

  const projection = React.useMemo(
    () =>
      projectSchedule({
        schedule: value,
        matches,
        divisions: withCourts,
        now: new Date().toISOString(),
      }),
    [value, matches, withCourts]
  );

  /** The projection, quantised to half-hour rows. Everything below reads this. */
  const grid = React.useMemo(
    () => layOutGrid(projection, dayStart, courts),
    [projection, dayStart, courts]
  );

  const ruleInput = React.useMemo(
    () => ({
      grid,
      divisions: withCourts,
      courts,
      shinpanAvailable,
      shinpanPerCourt,
    }),
    [grid, withCourts, courts, shinpanAvailable, shinpanPerCourt]
  );

  const warnings = React.useMemo(
    () => [
      // The rules first: a grid that runs the teams too early is wrong in a way
      // that a division missing from the grid is not.
      ...hallProblems(ruleInput),
      ...assignmentProblems(value.blocks, withCourts),
      ...scheduleProblems(value, withCourts),
    ],
    [ruleInput, value, withCourts]
  );

  const troubled = React.useMemo(() => troubledRows(ruleInput), [ruleInput]);

  const unplaced = React.useMemo(
    () => unplacedDivisions(value.blocks, withCourts),
    [value.blocks, withCourts]
  );

  /** Job 6: where lunch actually lands, which is the answer, not the input. */
  const lunch = React.useMemo(
    () => grid.cells.find((c) => c.block.kind === "break"),
    [grid.cells]
  );

  /** The raw block, for its `pinnedStart` — the projected cell above has none. */
  const lunchBlock = React.useMemo(
    () => (lunch ? value.blocks.find((b) => b.id === lunch.block.blockId) : undefined),
    [lunch, value.blocks]
  );

  const fill = React.useCallback(
    () => setBlocks(fillEmptyCourts(value.blocks, withCourts, courts, value, { womensCourt })),
    [setBlocks, value, withCourts, courts, womensCourt]
  );

  /**
   * Which courts the fill reserves, named in the copy under the button.
   *
   * fixed them, so the sentence can say which — a person reading it
   * should not have to press the button to find out where the children went.
   */
  const reservedNote =
    (youthCourtFor(courts) ? ` (${youthCourtFor(courts)})` : "") +
    (womensCourt
      ? `, and the women's divisions, who share court ${
          courts.includes(WOMENS_COURT) ? WOMENS_COURT : "one of their own"
        }`
      : "");

  /**
   * Lunch, on every court, where each court crosses noon.
   *
   * Placed rather than pinned: the grid then *reports* where it lands, which is
   * how "LUNCH will be around 12:00pm" gets written. Appending it to the bottom
   * of every column, which is what this did first, put lunch at half past one
   * and pushed every court's finish out with it.
   */
  const addLunch = React.useCallback(
    () =>
      ops.addBreakEverywhere(courts, LUNCH_LABEL, LUNCH_MINUTES, (court) =>
        breakPositionFor(grid, court, LUNCH_TARGET)
      ),
    [ops, courts, grid]
  );

  /**
   * The finals the whole hall watches, as one row at a called time.
   *
   * The right five, worked out from eligibility rather than from names so a
   * rename or a year where the grade bands move does not break it. It is the
   * default *label* of a row somebody adds, not something a generator emits.
   */
  const addFinals = React.useCallback(() => {
    const held = finalsHeldToEnd(withCourts);
    if (!held.length) return;
    const court = courts[0];
    const column = onCourt(value.blocks, court);
    setBlocks([
      ...value.blocks,
      finalsRowBlock({
        id: `finals-${Date.now().toString(36)}`,
        court,
        order: (column.at(-1)?.order ?? 0) + 10,
        held,
        ...(value.endsBy ? { at: value.endsBy } : {}),
      }),
    ]);
  }, [withCourts, courts, value.blocks, value.endsBy, setBlocks]);

  /** One drop handler for both payloads: an existing block, or a tray card. */
  const dropAt = React.useCallback(
    (court: CourtId, index: number) => {
      if (!dragging) return;
      const [kind, id] = dragging.split(":");
      if (kind === "block") ops.move(id, court, index);
      else ops.place(id, court, index);
      setDragging(null);
    },
    [dragging, ops]
  );

  return (
    <div className="space-y-5">
      <CourtsCard courts={courts} />

      <FormatPanel
        divisions={withCourts}
        courts={courts.length}
        schedule={value}
        endsBy={value.endsBy}
        startsAt={value.startsAt}
        onEndsByChange={(endsBy) => draft.set({ ...value, endsBy })}
        onApplied={() => undefined}
      />

      <div className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-20 shrink-0 text-xs font-medium text-muted-foreground">Add</span>
          <Button variant="outline" size="sm" onClick={fill} disabled={!unplaced.length}>
            <Wand2 className="size-3.5" />
            Fill the empty courts
            {unplaced.length > 0 && (
              <span className="ml-1 text-xs text-muted-foreground tabular-nums">
                {unplaced.length}
              </span>
            )}
          </Button>
          <Button variant="ghost" size="sm" onClick={addLunch}>
            <UtensilsCrossed className="size-3.5" />
            Lunch
          </Button>
          <Button variant="ghost" size="sm" onClick={addFinals}>
            Finals row
          </Button>
          <label
            className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"
            title="Give the adult women's divisions a court of their own. A preference, not a rule."
          >
            <input
              type="checkbox"
              checked={womensCourt}
              onChange={(e) => setWomensCourt(e.target.checked)}
            />
            Women&rsquo;s court
          </label>
        </div>
        <p className="pl-22 text-xs text-muted-foreground">
          {/* Says what it will and will not do, because the three buttons this
              replaces threw the whole grid away and did not say so. */}
          Filling places only the {unplaced.length} division
          {unplaced.length === 1 ? "" : "s"} not on the grid yet, onto the emptiest courts — except
          the children, who always share the last court{reservedNote}. It never moves anything
          already placed and never changes a division&rsquo;s shape.
        </p>

        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
          <span className="w-20 shrink-0 text-xs font-medium text-muted-foreground">This grid</span>
          <Button variant="ghost" size="sm" onClick={undo} disabled={!past.length}>
            <Undo2 className="size-3.5" />
            Undo
          </Button>
          <Button variant="ghost" size="sm" onClick={redo} disabled={!future.length}>
            <Redo2 className="size-3.5" />
            Redo
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setBlocks([])}
            disabled={!value.blocks.length}
          >
            <Trash2 className="size-3.5" />
            Clear
          </Button>

          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={autoSave}
              onChange={(e) => setAutoSave(e.target.checked)}
            />
            Save as I go
          </label>

          {!autoSave && (
            <>
              <Button variant="ghost" size="sm" onClick={draft.reset} disabled={!draft.dirty}>
                Discard
              </Button>
              <Button size="sm" onClick={() => void draft.save()} disabled={!draft.dirty}>
                Save
              </Button>
            </>
          )}

          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {draft.saving ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Saving
              </>
            ) : draft.dirty ? (
              autoSave ? (
                "Saving shortly"
              ) : (
                "Not saved"
              )
            ) : (
              <>
                <Check className="size-3.5 text-success" />
                Saved
              </>
            )}
          </span>
        </div>
      </div>

      {unplaced.length > 0 && (
        <div className="rounded-lg border bg-muted/30 p-3">
          <p className="text-sm font-medium">
            {unplaced.length} division{unplaced.length === 1 ? "" : "s"} not on the grid
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Drag one onto a court, anywhere in the column — or use Fill.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {unplaced.map((division) => (
              <div
                key={division.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", division.id);
                  setDragging(`division:${division.id}`);
                }}
                onDragEnd={() => setDragging(null)}
                className="flex cursor-grab items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-xs active:cursor-grabbing"
              >
                <GripVertical className="size-3 text-muted-foreground" />
                <span className="font-medium">{division.name}</span>
                <span className="text-muted-foreground tabular-nums">{division.entrants} in</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Jobs 6 and 7, in one line, above the thing they are read off. */}
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 rounded-lg border bg-muted/30 p-3 text-xs">
        <span className="flex items-baseline gap-1.5">
          Lunch{" "}
          {lunch ? (
            <strong className="tabular-nums">
              {lunchBlock?.pinnedStart ? "held at" : "about"} {clockTime(lunch.block.start)}
            </strong>
          ) : (
            <span className="text-muted-foreground">not on the grid</span>
          )}
          {lunch && (
            <>
              <input
                type="time"
                value={lunchBlock?.pinnedStart ?? ""}
                onChange={(e) => ops.pinBreak(lunch.block.blockId, e.target.value || null)}
                aria-label="Hold lunch at a time"
                title="Drag lunch earlier or later to see what stretches — a court ready before this time waits for it, one running late just eats later."
                className="h-6 rounded border bg-background px-1 text-xs"
              />
              {lunchBlock?.pinnedStart && (
                <button
                  type="button"
                  onClick={() => ops.pinBreak(lunch.block.blockId, null)}
                  className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Let it float
                </button>
              )}
            </>
          )}
        </span>
        <span>
          The hall finishes{" "}
          <strong className="tabular-nums">about {clockTime(grid.end)}</strong>
        </span>
        <span className="text-muted-foreground">
          One row is {CELL_MINUTES} minutes. A block is as many rows as it needs, rounded up, and
          says what it really costs.
        </span>
      </div>

      <Grid
        grid={grid}
        courts={courts}
        blocks={value.blocks}
        divisions={divisionMap}
        ops={ops}
        dragging={dragging}
        troubled={troubled}
        onDragBlock={setDragging}
        onDropAt={dropAt}
        onOpenDivision={setOpenDivision}
      />

      {warnings.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
          <div>
            <p className="font-medium">Worth a look</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <Card>
        <CardHeader className="gap-1">
          <p className="font-medium">Estimating</p>
          <p className="text-sm text-muted-foreground">
            The only two times anybody types. Every figure above is worked out from these, the entry
            counts, and — once the day starts — the match timestamps.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="First match called"
              type="time"
              value={value.startsAt}
              onChange={(startsAt) => draft.set({ ...value, startsAt })}
            />
            <TextField
              label="Minutes a match takes beyond its bout time"
              type="number"
              value={String(value.turnaroundMinutes)}
              onChange={(v) =>
                draft.set({ ...value, turnaroundMinutes: Number(v) || 0 })
              }
              hint="The bowing, the mat change, the shinpan conferring, and the fact that most bouts do not run their full time. A 3′ match takes about 4.5 minutes door to door."
            />
          </div>

          <p className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
            Projected finish{" "}
            <strong className="text-foreground tabular-nums">{clockTime(projection.end)}</strong>
            {projection.courts.map((court) => (
              <span key={court.court}>
                {" · "}
                {court.court}: {formatDuration(court.perMatchMinutes)}/match{" "}
                {court.basis === "observed" ? "(observed today)" : "(estimated)"}
              </span>
            ))}
          </p>

          <Problems problems={draft.problems} />
        </CardContent>
      </Card>

      {openDivision && divisionMap.get(openDivision) && (
        <DivisionDialog
          division={divisionMap.get(openDivision)!}
          schedule={value}
          courts={courts}
          onClose={() => setOpenDivision(null)}
        />
      )}

      {projection.unscheduled.length > 0 && (
        <p className="rounded-lg border p-3 text-xs text-muted-foreground">
          {/* Shown rather than dropped: a division drawn on a court the grid
              does not give it is exactly what this screen exists to catch. */}
          {projection.unscheduled.length} drawn match
          {projection.unscheduled.length === 1 ? "" : "es"} sit on a court with no block for their
          division, so they are not projected. Either move the division onto that court, or redraw
          its bracket from the grid.
        </p>
      )}

      {projection.moved.length > 0 && (
        <div className="space-y-1 rounded-lg border p-3 text-xs">
          {/*
            Not a mistake, and kept apart from the list above for that reason.
            A moved match is an organizer's decision about this afternoon; a
            match on a court the grid never gave its division is a division
            drawn in the wrong place. The two want opposite responses, and one
            list saying "not projected" about both taught nobody anything.
          */}
          <p className="font-medium">
            {projection.moved.length} match{projection.moved.length === 1 ? "" : "es"} moved to
            another court today
          </p>
          <ul className="space-y-0.5 text-muted-foreground">
            {projection.moved.map((m) => (
              <li key={m.matchId}>
                {divisionMap.get(m.divisionId)?.name ?? m.divisionId}: court {m.from} → {m.court},
                expected {clockTime(m.start)}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            Moved on Matches, one at a time, and projected on the court running them. Change the
            grid instead if a division should be on a different court for good.
          </p>
        </div>
      )}
    </div>
  );
}
