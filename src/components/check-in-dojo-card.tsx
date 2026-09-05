"use client";

import * as React from "react";
import { Loader2, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Checkpoint, DojoTally, SubjectState } from "@/lib/check-in";
import { cn } from "@/lib/utils";
import type { CheckInHandout } from "@/types";

/**
 * One club at a door that takes clubs.
 *
 * This is the part a from-scratch design gets wrong. A `SUNDAY` tab is
 * `Dojo | Sunday Count | Fixes Needed | Point Person`, and the middle column is
 * the most-used one on the sheet — *"remove 2"*, *"remove 4"*, *"add 1 tenugui,
 * remove 1 program"*. **The count that arrives is never the count that
 * registered**, and the door is where that gets reconciled. A card with a tick
 * and no box to write in pushes the discrepancy onto a piece of paper that
 * nobody ever types back up.
 *
 * So the card carries four things, and all four are on the same record:
 *
 *   - **How many actually came**, seeded from what registered so the common
 *     case is one tap. Kept beside the registered number rather than replacing
 *     it, because "14 expected, 12 here" is the fact, not "12".
 *   - **Fixes needed**, free text, no structure imposed on it. A printed
 *     entries mix people, tenugui and programs in one sentence, and a set of
 *     tidy numeric fields would have refused every one of them.
 *   - **Point person** — whoever actually turned up to collect. Dakota, Sean
 *     Dubey, Micah Yates, Uemoto. Deliberately free text and deliberately *not*
 *     the dojo's contact on file: it is a different person most of the time,
 *     and picking it from a list of contacts would be wrong more often than
 *     right.
 *   - **Handouts**, counted rather than ticked. A club collects fourteen
 *     programs, not one.
 *
 * The draft is local until it is sent. **Undo carries none of the fields**, so
 * un-ticking a club preserves the note somebody typed an hour ago — the fold in
 * `lib/check-in.ts` only takes a field from a record that carried it.
 */

interface Draft {
  arrivedCount: string;
  fixesNeeded: string;
  pointPerson: string;
  handouts: Record<string, string>;
}

function draftFrom(tally: DojoTally, state: SubjectState, handouts: CheckInHandout[]): Draft {
  return {
    arrivedCount: String(state.arrivedCount ?? tally.expectedHeads),
    fixesNeeded: state.fixesNeeded ?? "",
    pointPerson: state.pointPerson ?? "",
    handouts: Object.fromEntries(
      handouts.map((h) => [h.id, String(state.handouts[h.id] ?? "")])
    ),
  };
}

const numberOr = (value: string, fallback: number): number => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

export function CheckInDojoCard({
  checkpoint,
  handouts,
  tally,
  state,
  pending,
  onSubmit,
  onRetry,
}: {
  checkpoint: Checkpoint;
  handouts: CheckInHandout[];
  tally: DojoTally;
  state: SubjectState;
  pending?: { status: "saving" | "failed"; error?: string };
  onSubmit: (fields: Record<string, unknown>) => void;
  onRetry: () => void;
}) {
  const mine = React.useMemo(
    () => handouts.filter((h) => checkpoint.handoutIds.includes(h.id)),
    [handouts, checkpoint.handoutIds]
  );

  const baseline = React.useMemo(
    () => draftFrom(tally, state, mine),
    [tally, state, mine]
  );
  const [draft, setDraft] = React.useState<Draft>(baseline);
  const [open, setOpen] = React.useState(false);

  // The server's answer wins whenever it changes — a refresh, or another
  // volunteer's record arriving on the next load, replaces the local draft
  // rather than sitting silently on top of it. Adjusted during render rather
  // than in an effect, so the boxes never paint with a value that is already
  // known to be out of date.
  const [seenBaseline, setSeenBaseline] = React.useState(baseline);
  if (seenBaseline !== baseline) {
    setSeenBaseline(baseline);
    setDraft(baseline);
  }

  const saving = pending?.status === "saving";
  const failed = pending?.status === "failed";
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const fields = () => ({
    arrivedCount: numberOr(draft.arrivedCount, tally.expectedHeads),
    // Sent even when blank: an empty string is how a note is cleared, and
    // omitting it would mean a cleared note quietly came back.
    fixesNeeded: draft.fixesNeeded.trim(),
    pointPerson: draft.pointPerson.trim(),
    ...(mine.length
      ? {
          handouts: mine
            .map((h) => ({ id: h.id, quantity: numberOr(draft.handouts[h.id] ?? "", 0) }))
            .filter((h) => h.quantity > 0 || (state.handouts[h.id] ?? 0) > 0),
        }
      : {}),
  });

  return (
    <section
      className={cn(
        "rounded-lg border",
        tally.checkedIn && "border-primary/40 bg-primary/5",
        failed && "border-destructive bg-destructive/10"
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-14 w-full items-center gap-3 p-3 text-left"
        aria-expanded={open}
      >
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs",
            tally.checkedIn && "border-primary bg-primary text-primary-foreground"
          )}
          aria-hidden
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : tally.checkedIn ? "✓" : ""}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block font-medium">{tally.dojoLabel || "No dojo"}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {checkpoint.kind === "meal"
              ? `${tally.expectedPortions} portion${tally.expectedPortions === 1 ? "" : "s"} · ${tally.expectedHeads} ${tally.expectedHeads === 1 ? "person" : "people"}`
              : `${tally.expectedHeads} registered`}
            {state.arrivedCount !== undefined && ` · ${state.arrivedCount} here`}
            {state.pointPerson ? ` · ${state.pointPerson}` : ""}
          </span>
          {/* The club still collects all of its portions — this row does not
              split. What it says is how many of them the caterer counted at
              the sensei table, so this board and the by-dojo meal sheet
              reconcile in the open rather than differing by an unexplained
              one. That difference is what cost an hour to. */}
          {checkpoint.kind === "meal" && tally.senseiPortions > 0 && (
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {tally.senseiPortions} of these {tally.senseiPortions === 1 ? "is" : "are"} counted at
              the sensei table on the catering sheet
            </span>
          )}
          {checkpoint.options.length > 0 && (
            <span className="mt-1 block text-xs tabular-nums">
              {checkpoint.options
                .map((o) => `${o.label} ${tally.expectedByOption[o.id] ?? 0}`)
                .join(" · ")}
            </span>
          )}
          {state.fixesNeeded && (
            <span className="mt-1 block text-xs font-medium">{state.fixesNeeded}</span>
          )}
          {failed && (
            <span className="mt-1 flex items-center gap-1 text-xs font-medium text-destructive">
              <TriangleAlert className="size-3.5" /> Not saved. {pending?.error}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t p-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">
                Here now <span className="tabular-nums">(of {tally.expectedHeads})</span>
              </span>
              <Input
                inputMode="numeric"
                className="h-11 text-base"
                value={draft.arrivedCount}
                onChange={(e) => setDraft({ ...draft, arrivedCount: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Point person</span>
              <Input
                className="h-11 text-base"
                placeholder="Who collected"
                value={draft.pointPerson}
                onChange={(e) => setDraft({ ...draft, pointPerson: e.target.value })}
              />
            </label>
          </div>

          {mine.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              {mine.map((handout) => (
                <label key={handout.id} className="space-y-1 text-xs">
                  <span className="text-muted-foreground">{handout.label}</span>
                  <Input
                    inputMode="numeric"
                    className="h-11 text-base"
                    placeholder="0"
                    value={draft.handouts[handout.id] ?? ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        handouts: { ...draft.handouts, [handout.id]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          )}

          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Fixes needed</span>
            <Textarea
              rows={2}
              className="text-base"
              placeholder="remove 2 · add 1 tenugui, remove 1 program"
              value={draft.fixesNeeded}
              onChange={(e) => setDraft({ ...draft, fixesNeeded: e.target.value })}
            />
          </label>

          <div className="flex flex-wrap gap-2">
            {failed ? (
              <Button onClick={onRetry} disabled={saving} className="min-h-11">
                Send again
              </Button>
            ) : tally.checkedIn ? (
              <>
                <Button
                  onClick={() => onSubmit({ action: "in", ...fields() })}
                  disabled={saving || !dirty}
                  className="min-h-11"
                >
                  Save changes
                </Button>
                <Button
                  variant="outline"
                  onClick={() => onSubmit({ action: "undo" })}
                  disabled={saving}
                  className="min-h-11"
                >
                  Undo check-in
                </Button>
              </>
            ) : (
              <Button
                onClick={() => onSubmit({ action: "in", ...fields() })}
                disabled={saving}
                className="min-h-11"
              >
                Check in {tally.dojoLabel}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
