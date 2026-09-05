"use client";

import * as React from "react";
import { Loader2, RotateCcw, UserX } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { BoardEntrantRow, BracketRow } from "./board-types";
import { reinstateEntrantAction, withdrawEntrantAction } from "./actions";

/**
 * Mark somebody who was drawn and did not turn up — and put them back.
 *
 * **Available whether or not the division is locked**, which is the whole
 * point. The seeding list goes read-only the moment a match is scored, because
 * by then the draw is the record of who beat whom; a dropout at 10:40 is
 * exactly the case where that matters and exactly the case a redraw must not
 * be the answer to. This changes nobody's seat.
 *
 * The consequence is named before the button is pressed, the same way redrawing
 * names how many results it discards: "records 3 walkovers" is a decision,
 * "are you sure?" is a shrug. Matches whose other side is still a dash are
 * counted separately and left alone — a walkover against a placeholder would
 * advance one.
 *
 * **This is not where somebody is withdrawn from the tournament.** It says they
 * are not in the hall; the desk says their entry has ended, and the desk's act
 * reaches here on its own (`BracketWithdrawal.source`). A seat the desk marked
 * says so and links back, because putting it back from this screen leaves a
 * cancelled registration in the draw — legal, occasionally right, and never
 * something to do without noticing.
 */
export function Withdraw({ row, entrant }: { row: BracketRow; entrant: BoardEntrantRow }) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const affected = React.useMemo(() => {
    let walkovers = 0;
    let pending = 0;
    for (const match of row.matches) {
      const isRed = match.redEntrantId === entrant.id;
      const isWhite = match.whiteEntrantId === entrant.id;
      if (!isRed && !isWhite) continue;
      if (match.scored) continue;
      if (isRed ? match.whiteEntrantId : match.redEntrantId) walkovers += 1;
      else pending += 1;
    }
    return { walkovers, pending };
  }, [row.matches, entrant.id]);

  if (entrant.withdrawn) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0"
        disabled={busy}
        title={
          `Withdrawn — ${entrant.withdrawn.reason}` +
          (entrant.withdrawn.source === "desk"
            ? " (marked from their registration; putting them back here does not reinstate the entry)"
            : "")
        }
        onClick={async () => {
          setBusy(true);
          try {
            const result = await reinstateEntrantAction(row.divisionId, entrant.id);
            if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
            else {
              toast.success(`${result.value.entrantLabel} is back in the draw`, {
                description: result.value.walkoversStanding
                  ? `${result.value.walkoversStanding} recorded walkover(s) still stand — clear each on Matches.`
                  : undefined,
              });
            }
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
        <span className="sr-only">Reinstate {entrant.label}</span>
      </Button>
    );
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0"
        title={`${entrant.label} did not turn up`}
        onClick={() => setOpen(true)}
      >
        <UserX className="size-3.5" />
        <span className="sr-only">Mark {entrant.label} as withdrawn</span>
      </Button>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 rounded-md border bg-muted/30 p-1.5">
      <span className="text-xs">
        <strong>{entrant.label}</strong> did not turn up.{" "}
        <span className="text-muted-foreground">
          {affected.walkovers === 0
            ? "No unfought match to settle."
            : `Records ${affected.walkovers} walkover${affected.walkovers === 1 ? "" : "s"}.`}
          {affected.pending > 0 &&
            ` ${affected.pending} waiting on an opponent, left alone.`}
        </span>
      </span>
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why — “did not appear”"
        className="h-7 min-w-40 flex-1 text-xs"
      />
      <Button
        size="sm"
        disabled={busy || reason.trim().length === 0}
        onClick={async () => {
          setBusy(true);
          try {
            const result = await withdrawEntrantAction({
              divisionId: row.divisionId,
              entrantId: entrant.id,
              reason: reason.trim(),
              recordWalkovers: true,
            });
            if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
            else {
              toast.success(`${result.value.entrantLabel} marked as withdrawn`, {
                description: [
                  `${result.value.walkovers} walkover(s) recorded`,
                  result.value.pending ? `${result.value.pending} waiting on an opponent` : "",
                  result.value.fought ? `${result.value.fought} already fought and left alone` : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              });
              setOpen(false);
              setReason("");
            }
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 className="size-3.5 animate-spin" />}
        Withdraw
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </div>
  );
}
