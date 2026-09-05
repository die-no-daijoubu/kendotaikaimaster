"use client";

/**
 * The bench of unassigned shinpan, and the bands they are grouped by.
 *
 * Split out of `shinpan-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { Loader2 } from "lucide-react";
import { shinpanName, SHINPAN_PER_COURT, type CompetingCourts, type RankBand } from "@/lib/shinpan";
import { cn } from "@/lib/utils";
import { type Shinpan } from "@/types";
import { PersonRow } from "./court";

/** Nobody on a court yet, and the people who are not refereeing at all. */
export function Bench({
  people,
  off,
  picked,
  highlight,
  morning,
  onPick,
  onMoveHere,
  onUpdate,
}: {
  people: Shinpan[];
  off: Shinpan[];
  picked: string[];
  highlight: (s: Shinpan) => boolean;
  morning: CompetingCourts;
  onPick: (id: string) => void;
  onMoveHere: () => void;
  onUpdate: (id: string, patch: Partial<Shinpan>) => void;
}) {
  if (!people.length && !off.length) return null;

  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      <button
        type="button"
        onClick={onMoveHere}
        disabled={!picked.length}
        className={cn(
          "flex w-full items-baseline justify-between gap-2 text-left text-sm font-medium",
          picked.length > 0 && "hover:underline"
        )}
      >
        <span>Not on a court · {people.length}</span>
        {picked.length > 0 && (
          <span className="text-xs font-normal text-muted-foreground">
            take {picked.length === 1 ? "them" : "all " + picked.length} off their court
          </span>
        )}
      </button>

      {people.length > 0 && (
        <div className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-4">
          {people.map((s) => (
            <PersonRow
              key={s.id}
              person={s}
              picked={picked.includes(s.id)}
              dimmed={!highlight(s)}
              afternoon={[]}
              competing={morning[s.id] ?? []}
              fit="unplaced"
              onPick={() => onPick(s.id)}
              onUpdate={(patch) => onUpdate(s.id, patch)}
            />
          ))}
        </div>
      )}

      {off.length > 0 && (
        <div className="border-t pt-2">
          <p className="text-xs text-muted-foreground">Not refereeing · {off.length}</p>
          {/*
            Selected like anybody else, rather than put back by their own click.
            One gesture across the whole screen is worth more than saving a
            click here: *put back* on the selection bar takes a whole club at
            once, which is the case that actually happens — a dojo says on the
            Thursday that none of them can referee after all.
          */}
          <div className="mt-1 flex flex-wrap gap-1.5">
            {off.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onPick(s.id)}
                title={
                  picked.includes(s.id)
                    ? "Selected — use put back to return them to the list"
                    : "Select them, then put back"
                }
                className={cn(
                  "rounded px-1.5 py-0.5 text-xs",
                  picked.includes(s.id)
                    ? "bg-primary/20 text-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                {shinpanName(s)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * How many referees each possible bar would give — and where the bar is set.
 *
 * The bar is the decision this screen cannot make for anybody: high enough that
 * the judging is trusted, low enough that every court can actually run. Setting
 * it to 5 Dan and discovering in April that it yields eleven people for four
 * courts is the mistake this prevents — so it is set here, next to the numbers
 * it changes, rather than a screen away with no yield shown.
 */
export function Bands({
  bands,
  bar,
  courts,
  saving,
  onChoose,
}: {
  bands: RankBand[];
  bar?: number;
  courts: number;
  saving: boolean;
  onChoose: (value: number | null) => void;
}) {
  if (!bands.length) return null;
  const needed = courts * SHINPAN_PER_COURT;

  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium">Where the line could fall</p>
        <p className="text-xs text-muted-foreground">
          {courts} court{courts === 1 ? "" : "s"} needs {needed} referees
          {saving && <Loader2 className="ml-1.5 inline size-3 animate-spin" />}
        </p>
      </div>

      <div className="mt-2 flex flex-wrap gap-2">
        {bands.map((band) => {
          const chosen = bar === band.value;
          return (
            <button
              key={band.value}
              type="button"
              disabled={saving}
              onClick={() => onChoose(chosen ? null : band.value)}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 text-left disabled:opacity-60",
                chosen && "border-primary bg-primary/10",
                !chosen && !band.enough && "opacity-60"
              )}
            >
              <p className="text-xs text-muted-foreground">{band.label}</p>
              <p className="text-sm font-medium tabular-nums">
                {band.count}
                {!band.enough && (
                  <span className="ml-1.5 text-xs font-normal text-warn">
                    short by {needed - band.count}
                  </span>
                )}
                {chosen && <span className="ml-1.5 text-xs font-normal">· in use</span>}
              </p>
            </button>
          );
        })}
      </div>

      <p className="mt-2 text-xs text-muted-foreground">
        Click a bar to use it — everyone registered at that grade or above becomes shinpan.
        Counted from everyone registered, not from the board below, which is already filtered by
        the bar. 2 Dan and below cannot referee.
      </p>
    </div>
  );
}
