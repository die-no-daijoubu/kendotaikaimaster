"use client";

import * as React from "react";
import { CheckCircle2, ChevronRight, Loader2, MoveRight, Play, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { MatchWalkoverNotice } from "@/components/match-forfeit";
import { ScoreSheet, type ScoreSheetMatch } from "@/components/score-sheet";
import { SideBadge } from "@/components/side-badge";
import { Button } from "@/components/ui/button";
import { courtQueue, nextToScore } from "@/lib/court-queue";
import { cn } from "@/lib/utils";
import type { CourtId } from "@/types";

import { callMatchOnAction, holdMatchAction, scoreMatchAction } from "../actions";

/**
 * One court, three matches.
 *
 * It used to be the court's whole day in playing order — thirty-odd rows,
 * opened on whichever was live. An organizer's scope for what a court table
 * needs is narrower and better: *"scorekeeper only needs to see current match,
 * on deck, and the following match at a time."* Everything past the third is a
 * row somebody scrolls through to find the one they are standing at.
 *
 * Three things this screen is careful about, all of them from that conversation:
 *
 *   - **Fought is collapsed, not gone.** A scorekeeper who realises at match 6
 *     that match 3 was entered wrong can open it. Without that, every correction
 *     at a court becomes an organizer's declared result.
 *   - **A change of division is announced**, because the *rules* change with it —
 *     bout length, whether encho or hantei may be called, individual against
 *     team. The division used to be grey text that read the same whether the
 *     next match was the eighth of its division or the first of a new one.
 *   - **Recording a result opens the next match.** That is what makes *Record
 *     result* worth keeping as a button now that every mark saves itself.
 *
 * A match moved here from another court keeps *that* court's number — see
 * `codesFor` — so a scorekeeper reading "MK C4" on a sheet at court B is looking
 * at the right match, and the line above the number says why.
 */

export interface CourtMatchRow extends ScoreSheetMatch {
  /** "MK C4" — what is printed on the sheet, and what gets called out. */
  code: string;
  declared: boolean;
}

export function CourtBoard({
  court,
  matches,
  viewerEmail,
  canOverrideLock = false,
}: {
  court: CourtId;
  matches: CourtMatchRow[];
  viewerEmail: string;
  /** The viewer is an organizer, so a desk-entered result is not read-only. */
  canOverrideLock?: boolean;
}) {
  const queue = React.useMemo(() => courtQueue(matches), [matches]);

  const [openId, setOpenId] = React.useState<string | null>(queue.onNow?.match.id ?? null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [showFought, setShowFought] = React.useState(false);

  const ahead = [queue.onNow, queue.onDeck, queue.after].filter((entry) => entry != null);

  /**
   * Open the next match once one has been recorded.
   *
   * The board is re-rendered from the server after the save revalidates, so by
   * the time somebody looks the recorded match has moved into `fought` and the
   * next one is on now. Setting `openId` here is what means they do not have to
   * find it.
   */
  const teeUpAfter = async (recorded: string) => {
    const next = nextToScore(matches, recorded);
    setOpenId(next?.id ?? null);
    setShowFought(false);
    if (!next) {
      toast.success(`Court ${court} is finished`);
      return;
    }
    /**
     * **A match nobody can fight is not called on — the court pauses.**
     *
     * The organizer's rule, 2026-08-26: *"if there's a tie, it should pause so
     * we can add the match and figure out next steps."* Junior Youth's Group A
     * finished level, and seven seconds after the last pool match was recorded
     * this had called `JYSF1` on with a blank red side. A court table was then
     * looking at a live match with a dash in it, told only that it was "waiting
     * on an earlier result" — which was not true and never would become true,
     * because what it waits on is somebody's decision.
     *
     * The match still shows as next. It is simply not live, and the toast says
     * why.
     */
    if (next.ready === false) {
      toast.info("Nobody is in the next match yet — it waits on a decision, not a result.");
      return;
    }

    /**
     * Call the next one on, not just open it.
     *
     * Recording a result already stood the finished match down — it is
     * `completed` — and a live match belongs to its
     * court, so this is also what *hands the finished one back to the desk*.
     * Without it an organizer with the paper cannot correct a match that ended
     * twenty minutes ago, and the Match Board still reads the court as fighting
     * it. Failing is not worth a toast: the sheet is open either way and *Call
     * on* is right there.
     */
    await callMatchOnAction(court, next.id, "active");
  };

  return (
    <div className="space-y-4">
      {queue.fought.length > 0 && (
        <div className="rounded-lg border bg-muted/30">
          <button
            type="button"
            onClick={() => setShowFought(!showFought)}
            aria-expanded={showFought}
            className="flex w-full items-center gap-2 p-3 text-left text-sm"
          >
            <CheckCircle2 className="size-4 shrink-0 text-primary" />
            <span className="flex-1">
              {queue.fought.length} fought
              {/* The sentence that says a correction is possible without
                  fetching an organizer. */}
              <span className="text-muted-foreground"> — open one to fix it</span>
            </span>
            <ChevronRight
              className={cn("size-4 shrink-0 transition-transform", showFought && "rotate-90")}
            />
          </button>

          {showFought && (
            <div className="space-y-2 border-t p-2">
              {queue.fought.map((match) => (
                <MatchCard
                  key={match.id}
                  court={court}
                  match={match}
                  viewerEmail={viewerEmail}
                  open={openId === match.id}
                  busy={busy}
                  setBusy={setBusy}
                  onToggle={() => setOpenId(openId === match.id ? null : match.id)}
                  onRecorded={teeUpAfter}
                  canOverrideLock={canOverrideLock}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {ahead.length === 0 ? (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          {matches.length === 0
            ? `Nothing is scheduled on court ${court}.`
            : `Everything on court ${court} has been fought.`}
        </p>
      ) : (
        <div className="space-y-2">
          {ahead.map((entry, at) => (
            <div key={entry.match.id} className="space-y-2">
              {entry.startsDivision && <DivisionChange match={entry.match} />}
              <MatchCard
                court={court}
                match={entry.match}
                viewerEmail={viewerEmail}
                open={openId === entry.match.id}
                busy={busy}
                setBusy={setBusy}
                onToggle={() => setOpenId(openId === entry.match.id ? null : entry.match.id)}
                onRecorded={teeUpAfter}
                canOverrideLock={canOverrideLock}
                when={at === 0 ? "On now" : at === 1 ? "On deck" : "After that"}
              />
            </div>
          ))}
        </div>
      )}

      {queue.remaining > 0 && (
        <p className="text-center text-xs text-muted-foreground">
          {/* A count, deliberately, and not a list — drawing the rest of the day
              is the thing this screen was rebuilt to stop doing. */}
          and {queue.remaining} more on court {court} today
        </p>
      )}
    </div>
  );
}

/**
 * The next match is in a different division from the one just fought.
 *
 * Worth its own banner rather than a bolder division name, because what actually
 * changes is the **rules**: how long a bout runs, whether encho or hantei may be
 * called, and whether it is one person or five. A scorekeeper who does not
 * notice the boundary will reach for the ending the last division allowed.
 */
function DivisionChange({ match }: { match: CourtMatchRow }) {
  const endings = match.rules.encho
    ? match.rules.hantei
      ? "encho or hantei"
      : "encho"
    : match.rules.hantei
      ? "hantei"
      : "neither encho nor hantei";

  return (
    <div className="flex items-start gap-2 rounded-lg border border-warn/50 bg-warn/10 p-3 text-xs">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
      <p>
        <span className="font-medium">New division — {match.divisionName}.</span> The rules change
        here: {match.kind === "team" ? `teams of ${match.teamSize ?? 5}` : "individual"}
        {match.rules.minutes != null && `, ${match.rules.minutes}′`}, {endings}.
      </p>
    </div>
  );
}

function MatchCard({
  court,
  match,
  viewerEmail,
  open,
  busy,
  setBusy,
  onToggle,
  onRecorded,
  canOverrideLock,
  when,
}: {
  court: CourtId;
  match: CourtMatchRow;
  viewerEmail: string;
  open: boolean;
  busy: string | null;
  setBusy: (id: string | null) => void;
  onToggle: () => void;
  onRecorded: (matchId: string) => void;
  canOverrideLock: boolean;
  /** "On now", "On deck", "After that". Absent for a match already fought. */
  when?: string;
}) {
  const ready = match.ready;

  return (
    <div
      className={cn(
        "rounded-lg border",
        match.state === "active" && "border-primary/60 bg-primary/5",
        match.state === "completed" && "bg-muted/40",
        open && "ring-1 ring-primary/20"
      )}
    >
      <div className="flex flex-wrap items-center gap-2 p-3">
        <span className="shrink-0 text-center font-mono text-xs font-semibold text-muted-foreground">
          {match.code}
        </span>

        <button
          type="button"
          disabled={!ready}
          onClick={onToggle}
          // `basis-64`, like the Match Board: a `flex-1 min-w-0` item shrinks
          // rather than wrapping, so on a phone at the court table the names
          // lost their width to the Call on button beside them.
          className="min-w-0 flex-1 basis-64 text-left disabled:cursor-default"
        >
          {when && (
            <span className="mb-0.5 block text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {when}
            </span>
          )}
          {/* Red first, white second, and the swatch says which is which — the
              same order on every screen in the app. */}
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
            <SideBadge side="red" name={match.redLabel} />
            <span className="text-muted-foreground">vs</span>
            <SideBadge side="white" name={match.whiteLabel} />
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {match.divisionName}
            {match.resultLabel && ` · ${match.resultLabel}`}
            {match.declared && " · declared by an organizer"}
            {!ready && " · waiting on an earlier result"}
          </span>
          {match.movedFrom && (
            <span className="mt-0.5 flex items-center gap-1 text-xs text-foreground">
              <MoveRight className="size-3 shrink-0" />
              Moved here from court {match.movedFrom.court} — {match.movedFrom.reason}
            </span>
          )}
          {match.firstPointLabel && (
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {match.firstPointLabel}
            </span>
          )}
        </button>

        {match.state === "completed" ? (
          <CheckCircle2 className="size-4 shrink-0 text-primary" />
        ) : (
          // Call on needs somebody to call; standing down needs only that the
          // court is wrongly marked as fighting. See the Match Board's note.
          (ready || match.state === "active") && (
            <Button
              variant={match.state === "active" ? "ghost" : "outline"}
              size="sm"
              disabled={busy !== null}
              onClick={async () => {
                setBusy(match.id);
                try {
                  const result = await callMatchOnAction(
                    court,
                    match.id,
                    match.state === "active" ? "upcoming" : "active"
                  );
                  if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
                  else if (match.state !== "active" && !open) onToggle();
                } finally {
                  setBusy(null);
                }
              }}
            >
              {busy === match.id ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Play className="size-3.5" />
              )}
              {match.state === "active" ? "Stand down" : "Call on"}
            </Button>
          )
        )}
      </div>

      {open && ready && (
        <div className="space-y-4 border-t p-4">
          {match.declared ? (
            <p className="text-sm text-muted-foreground">
              An organizer has declared this result. Scoring is disabled so the two cannot
              disagree — ask them to remove the override if it needs changing.
            </p>
          ) : (
            <>
              {!match.forfeit && (
                <ScoreSheet
                  match={match}
                  viewerEmail={viewerEmail}
                  canOverrideLock={canOverrideLock}
                  onSave={(submission) => scoreMatchAction(court, submission)}
                  onHold={holdMatchAction}
                  onCancel={onToggle}
                  onRecorded={onRecorded}
                />
              )}
              {/* No `onClear`: this is a withdrawal made at the desk, and it
                  is undone where it was made. A no-show *observed at a court* is
                  a forfeit on the bout now — see `MatchWalkoverNotice`. */}
              <MatchWalkoverNotice match={match} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
