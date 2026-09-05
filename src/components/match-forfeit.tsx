"use client";

import * as React from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { ScoreSheetMatch } from "@/lib/score-sheet";

/**
 * A whole match recorded as a walkover — read, and undone by an organizer.
 *
 * **It no longer records one.** Until 2026-08-15 this was also the "One side did
 * not appear" button, and the score sheet took that away: a no-show is a
 * forfeit, and a forfeit is a mark on a bout like any other. An individual
 * no-show is *Forfeit* on the single bout; a team that did not appear is
 * `TeamNoShow`, which forfeits every position at once. One model, one set of
 * words, and the marks say `OO` either way.
 *
 * `match.forfeit` is still written, by the **withdrawal** path — somebody pulling
 * out at the desk forfeits every match they were entered in, in one batch. That
 * is an administrative fact about a person rather than something observed at a
 * court, which is exactly why it stays a field on the match and not a mark on a
 * sheet. So this panel remains: those matches exist, and an organizer has to be
 * able to see one and take it back.
 *
 * Nothing is scored. It says "walkover" and never a number: a 2–0 against
 * somebody who was withdrawn before the day is a scoreline the app invented, and
 * it would sit in their record for good. A forfeit *entered at a court* is the
 * opposite case — two people were called and one did not fight — and that one is
 * 2–0, on the bout, where a scorekeeper can see it.
 */
export function MatchWalkoverNotice({
  match,
  onClear,
}: {
  match: Pick<ScoreSheetMatch, "id" | "redLabel" | "whiteLabel" | "forfeit">;
  /** Absent for a court table — clearing one is an organizer's correction. */
  onClear?: (matchId: string) => Promise<{ ok: boolean; problems?: string[] }>;
}) {
  const [busy, setBusy] = React.useState(false);

  if (!match.forfeit) return null;

  const absent = match.forfeit.side === "red" ? match.redLabel : match.whiteLabel;
  const advancing = match.forfeit.side === "red" ? match.whiteLabel : match.redLabel;

  return (
    <div className="space-y-1 rounded-lg border border-warn/50 bg-warn/5 p-3 text-xs">
      <p className="font-medium">
        Walkover to {advancing} — {absent} did not fight
      </p>
      <p className="text-muted-foreground">
        {match.forfeit.reason} · recorded by {match.forfeit.byEmail}
      </p>
      {onClear ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const result = await onClear(match.id);
              if (!result.ok) toast.error(result.problems?.[0] ?? "That did not work");
              else toast.success("Forfeit removed — the match is back to upcoming");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
          Remove the forfeit
        </Button>
      ) : (
        <p className="text-muted-foreground">
          {/* A court table can correct what a court table entered. This was not
              entered at a court — it came from a withdrawal at the desk, and it
              is undone where it was made. */}
          Ask an organizer if this needs undoing.
        </p>
      )}
    </div>
  );
}
