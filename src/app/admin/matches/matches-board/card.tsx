"use client";

/**
 * One match, and everything that can be done to it from the board.
 *
 * Split out of `matches-board.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { Gavel, MoveRight, Play, UserX, X } from "lucide-react";
import { toast } from "sonner";
import { MatchWalkoverNotice } from "@/components/match-forfeit";
import { SideBadge } from "@/components/side-badge";
import { ScoreSheet } from "@/components/score-sheet";
import { Button } from "@/components/ui/button";
import { courtClass } from "@/lib/courts";
import { clockTime } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import type { CourtId } from "@/types";
import { clearMatchForfeitAction, releaseMatchToCourtAction, clearMatchOverrideAction, holdMatchAction, saveMatchScoreAction, setMatchStateAction } from "../actions";
import { STAGE_LABEL, type MatchRow } from "./board";
import { MoveToCourt, OverrideForm } from "./dialogs";

export function MatchCard({
  match,
  courts,
  at,
  viewerEmail,
  open,
  onToggle,
}: {
  match: MatchRow;
  courts: CourtId[];
  /**
   * When it started, or is projected to. Absent when the grid has no block for
   * this match's division on the court it is drawn on — in which case there is
   * no honest time to show, and none is shown.
   */
  at?: { start: number; actual: boolean };
  viewerEmail: string;
  open: boolean;
  onToggle: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [overriding, setOverriding] = React.useState(false);

  // A slot still waiting on an earlier result. Scoring it would record a bout
  // between two people who have not been decided yet.
  const undecided = !match.ready;

  return (
    <div
      className={cn(
        "rounded-lg border",
        match.state === "active" && "border-primary/50 bg-primary/5",
        open && "ring-1 ring-primary/20"
      )}
    >
      <div className="flex flex-wrap items-center gap-2 p-3">
        <span
          className={cn(
            "shrink-0 rounded px-1.5 py-0.5 text-xs font-medium tabular-nums",
            courtClass(match.court)
          )}
        >
          {match.court}
          {match.code}
        </span>

        {/*
          `basis-64` is what makes the row wrap instead of squeezing. A
          `flex-1 min-w-0` item can always shrink, so it never triggers
          `flex-wrap` — on a phone the two buttons on the right held their
          160px and the names got 82, a quarter of what "Rajagopalan
          Subrahmanian" needs. With a basis, the buttons drop to their own line
          and the names get the width back.
        */}
        <button type="button" onClick={onToggle} className="min-w-0 flex-1 basis-64 text-left">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {/* Red first, white second, everywhere in the app — the swatch is
                what says which is which, not the position. */}
            {/* `min-w-0` here is what lets `SideBadge`'s `truncate` do its job:
                without it these wrappers size to the longest name, and on a
                phone the names ran out over the court and time beside them. */}
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-medium">
              <SideBadge side="red" name={match.redLabel} />
              <span className="text-muted-foreground">vs</span>
              <SideBadge side="white" name={match.whiteLabel} />
            </span>
            {match.override && (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent/25 px-2 py-0.5 text-xs">
                <Gavel className="size-3" />
                declared
              </span>
            )}
            {match.forfeit && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warn/20 px-2 py-0.5 text-xs">
                <UserX className="size-3" />
                walkover
              </span>
            )}
            {/* The code beside it still reads its drawn court, on purpose —
                that is what is printed on the sheet. This says where to go. */}
            {match.movedFrom && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-accent/25 px-2 py-0.5 text-xs"
                title={match.movedFrom.reason}
              >
                <MoveRight className="size-3" />
                {match.movedFrom.court} → {match.court}
              </span>
            )}
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {/* A time it was actually fought at is a fact; a time it is expected
                at is not, and the two must not read alike on a board somebody is
                making decisions from. Hence the `~`. */}
            {at && (
              <span className="tabular-nums">
                {at.actual ? "" : "~"}
                {clockTime(at.start)}
                {" · "}
              </span>
            )}
            {match.divisionName} · {STAGE_LABEL[match.stage]}
            {match.resultLabel && ` · ${match.resultLabel}`}
          </span>
          {/* The order of the points, which the event list has always held and
              no screen has ever shown. */}
          {match.firstPointLabel && (
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {match.firstPointLabel}
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {/*
            **Standing down is offered even for a match nobody is in.**
            Calling one on is not — there is nobody to call — but an *active*
            match with a dash on one side is a state the app itself could
            produce until 2026-08-26, and hiding the only control that clears it
            left a court reading as though it were fighting nobody with no way
            out. The server allows `upcoming` from any state for the same
            reason.
          */}
          {match.state !== "completed" && (!undecided || match.state === "active") && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await setMatchStateAction(
                    match.id,
                    match.state === "active" ? "upcoming" : "active"
                  );
                  if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Play className="size-3.5" />
              {match.state === "active" ? "Stand down" : "Call on"}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onToggle} disabled={undecided}>
            {match.state === "completed" ? "Review" : "Score"}
          </Button>
        </div>
      </div>

      {open && (
        <div className="space-y-4 border-t p-4">
          {match.override && (
            <div className="space-y-1 rounded-lg border border-accent/60 bg-accent/10 p-3 text-xs">
              <p className="font-medium">
                Declared by {match.overrideBy}
                {match.winnerLabel ? `: ${match.winnerLabel}` : ""}
              </p>
              <p className="text-muted-foreground">{match.overrideReason}</p>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const result = await clearMatchOverrideAction(match.id);
                    if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
                    else toast.success("Override removed");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <X className="size-3.5" />
                Remove the override
              </Button>
            </div>
          )}

          {/*
            The "unless" in *"volunteers can't undo what admins write unless
            admins say ok"* — the one control that hands a result back to a court
            table. Audited, and admin-only on the server too.
          */}
          {match.organizerScored && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-xs">
              <span className="flex-1">
                Locked to organizers — <strong>{match.organizerScored.byEmail}</strong> entered
                this result, so court {match.court} cannot change it.
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const result = await releaseMatchToCourtAction(match.id);
                  if (!result.ok) toast.error(result.problems?.[0] ?? "That did not work");
                  else toast.success(`Court ${match.court} can score this again`);
                }}
              >
                Let court {match.court} edit this
              </Button>
            </div>
          )}

          {!match.override && !match.forfeit && (
            <ScoreSheet
              match={match}
              viewerEmail={viewerEmail}
              // This screen is `requireAdmin`, so everybody on it outranks the
              // lock their own saves create.
              canOverrideLock
              onSave={saveMatchScoreAction}
              onHold={holdMatchAction}
              onCancel={onToggle}
            />
          )}

          {/* A no-show is not a mark on a sheet, so it sits beside the sheet
              rather than in it — see the note on `MatchForfeitPanel`. */}
          {!match.override && (
            <MatchWalkoverNotice match={match} onClear={clearMatchForfeitAction} />
          )}

          <MoveToCourt match={match} courts={courts} />

          {overriding ? (
            <OverrideForm match={match} onDone={() => setOverriding(false)} />
          ) : (
            !match.override &&
            !match.forfeit && (
              <div className="flex justify-end border-t pt-3">
                <Button variant="ghost" size="sm" onClick={() => setOverriding(true)}>
                  <Gavel className="size-3.5" />
                  Declare the result instead
                </Button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
