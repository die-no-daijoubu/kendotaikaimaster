"use client";

/**
 * Moving a match to another court, and overriding its result.
 *
 * Split out of `matches-board.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { Loader2, MoveRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { CourtId } from "@/types";
import { moveMatchAction, overrideMatchAction } from "../actions";
import { type MatchRow } from "./board";

/**
 * Send this match to another court.
 *
 * **Here, on the day-of board, and not on `/admin/schedule`.** The grid decides
 * which courts a division is *drawn* on, in February; this is two in the
 * afternoon and one court running long. Keeping them apart is what stops the
 * exception turning into a second court-assignment screen — and the copy says
 * so, because an organizer who thinks this is where courts are set will use it
 * as one.
 *
 * One match at a time, from the match's own card. There is deliberately no
 * "move the rest of court C": that is a sentence about a division, and it
 * belongs on the grid followed by a redraw.
 */
export function MoveToCourt({ match, courts }: { match: MatchRow; courts: CourtId[] }) {
  const [open, setOpen] = React.useState(false);
  const [to, setTo] = React.useState<CourtId | "">("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  // Fought is fought. A decided match is a record of something that happened on
  // a particular court, and that court's observed pace is measured from it.
  const settled = match.state === "completed" || Boolean(match.override) || Boolean(match.forfeit);
  const drawnOn = match.movedFrom?.court ?? match.court;

  async function send(court: CourtId, why: string) {
    setBusy(true);
    try {
      const result = await moveMatchAction({ matchId: match.id, to: court, reason: why });
      if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
      else {
        toast.success(
          court === drawnOn ? `Back on court ${court}` : `Moved to court ${court}`,
          { description: result.value.code ? `${result.value.code} keeps its number.` : undefined }
        );
        setOpen(false);
        setReason("");
        setTo("");
      }
    } finally {
      setBusy(false);
    }
  }

  if (settled) return null;

  if (match.movedFrom && !open) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/60 bg-accent/10 p-3 text-xs">
        <MoveRight className="size-4 shrink-0" />
        <p className="min-w-0 flex-1">
          <span className="font-medium">
            Drawn on court {match.movedFrom.court}, being fought on court {match.court}.
          </span>{" "}
          {match.movedFrom.reason} · moved by {match.movedFrom.byEmail}. It keeps the number on
          its bracket sheet.
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => send(match.movedFrom!.court, "Returned to the court it was drawn on")}
        >
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          Send it back
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(true)}>
          Somewhere else
        </Button>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" disabled={match.state === "active"} onClick={() => setOpen(true)}>
          <MoveRight className="size-3.5" />
          Move to another court
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">
        {/* The rule, stated where somebody might otherwise assume the opposite. */}
        Moves <strong>this match only</strong>, for today. Which courts the division is drawn on
        is set on Schedule; if this should be permanent, change it there and redraw.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {courts
          .filter((court) => court !== match.court)
          .map((court) => (
            <button
              key={court}
              type="button"
              aria-pressed={to === court}
              onClick={() => setTo(court)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs transition-colors",
                to === court
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input text-muted-foreground hover:bg-accent"
              )}
            >
              Court {court}
              {court === drawnOn && " (drawn here)"}
            </button>
          ))}
      </div>

      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why — e.g. “court C running long”"
        className="h-8"
      />

      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={busy || !to || reason.trim().length === 0}
          onClick={() => send(to as CourtId, reason.trim())}
        >
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          Move it
        </Button>
      </div>
    </div>
  );
}

/**
 * Declaring a result directly.
 *
 * The reason box is required, and it is not bureaucracy: paper is the source of
 * truth for the 24th so this will be used routinely, and three weeks later an
 * override with no reason is indistinguishable from a mis-tap.
 */
export function OverrideForm({ match, onDone }: { match: MatchRow; onDone: () => void }) {
  const [winner, setWinner] = React.useState<"red" | "white" | "draw" | "">("");
  const [reason, setReason] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  return (
    <div className="space-y-3 border-t pt-3">
      <p className="text-xs font-medium text-muted-foreground">
        Declare the result — recorded as an organizer&rsquo;s decision, not as a score
      </p>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { value: "red", label: match.redLabel },
            { value: "white", label: match.whiteLabel },
            { value: "draw", label: "Draw" },
          ] as const
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={winner === option.value}
            onClick={() => setWinner(option.value)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs transition-colors",
              winner === option.value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input text-muted-foreground hover:bg-accent"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why — e.g. “paper sheet, shinpan-cho confirmed”"
        className="h-8"
      />

      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={saving || !winner || reason.trim().length === 0}
          onClick={async () => {
            setSaving(true);
            try {
              const result = await overrideMatchAction({
                matchId: match.id,
                winner: winner === "draw" ? "draw" : winner,
                reason: reason.trim(),
              });
              if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
              else {
                toast.success("Result declared");
                onDone();
              }
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving && <Loader2 className="size-3.5 animate-spin" />}
          Declare
        </Button>
      </div>
    </div>
  );
}
