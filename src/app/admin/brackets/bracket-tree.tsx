"use client";

import * as React from "react";
import { ArrowLeftRight } from "lucide-react";

import { BracketSheet, type SheetMatch } from "@/components/bracket-sheet";
import { isElimination } from "@/lib/brackets";
import type { RoundRobinGroup } from "@/types";

import type { BoardEntrantRow, BoardGroupTie, BoardMatchRow } from "./board-types";

/**
 * The draw as a sheet.
 *
 * A seeding list answers "who is seeded where"; only the drawn sheet answers
 * "who does this person actually meet, and when". Those are different questions
 * and the second is the one an organizer is trying to answer when they move
 * somebody — the whole reason for a swap is usually that two people meet too
 * early, and that is a fact about lines, not about a list.
 *
 * Nothing is drawn here. A knockout is `BracketSheet` and a group is
 * `RoundRobinMatrix`, both of which the printed sheet at `/print/brackets` uses
 * unchanged — so what an organizer reviews on screen and what a competitor reads
 * on paper cannot drift apart. This file is the interactive half: which name is
 * picked, and what a second click means.
 *
 * **Click a name, then click another, to swap them.** The same gesture as the
 * seeding list, on purpose: it works with a keyboard, it works on a phone at a
 * venue, and it cannot half-happen the way a dropped drag can. Swapping seeds
 * regenerates the pairings, so the sheet redraws around the change.
 */
export function BracketTree({
  divisionId,
  entrants,
  matches,
  groups,
  standings,
  groupTies,
  locked,
  busy,
  onSwap,
}: {
  divisionId: string;
  entrants: BoardEntrantRow[];
  matches: BoardMatchRow[];
  /** Set for a round-robin or a seeded division: the printed matrix. */
  groups?: RoundRobinGroup[];
  /**
   * The matrix's two right-hand columns and its tie line.
   *
   * Passed straight through from the server — `groupStandings` over
   * `poolMatchesOf`, the same pair that decides who advances. This screen used
   * not to pass it, so a hand-drawn matrix prints neither the totals
   * nor the tie the public page was already showing.
   */
  standings?: Record<string, { wins: number; points: number; tied: boolean }>;
  /** Per group: who is level, and the shunin's order over it if there is one. */
  groupTies?: BoardGroupTie[];
  locked: boolean;
  busy: boolean;
  onSwap: (a: string, b: string) => void;
}) {
  const [picked, setPicked] = React.useState<string | null>(null);

  const sheetMatches = React.useMemo<SheetMatch[]>(
    () =>
      matches.map((m) => ({
        id: m.id,
        sequence: m.sequence,
        code: m.code,
        stage: m.stage,
        court: m.court,
        redLabel: m.redLabel,
        whiteLabel: m.whiteLabel,
        ...(m.redSourceRef ? { redSourceRef: m.redSourceRef } : {}),
        ...(m.whiteSourceRef ? { whiteSourceRef: m.whiteSourceRef } : {}),
        ...(m.splitLabel ? { splitLabel: m.splitLabel } : {}),
        // Rebuilt field by field rather than spread, so anything new on the row
        // has to be added here by hand — and a missing one is invisible to
        // `tsc`, because every extra field of `SheetMatch` is optional.
        ...(m.winner ? { winner: m.winner } : {}),
      })),
    [matches]
  );

  const elimination = React.useMemo(
    () => isElimination(divisionId, sheetMatches),
    [divisionId, sheetMatches]
  );

  /**
   * The shunin's order per group, in the shape the shared matrix takes.
   *
   * Narrowed rather than passed whole: `BoardGroupTie` carries who stated it
   * and when, and the matrix is the component the public page renders too. Only
   * the names and which state they are in cross over.
   */
  const statedOrders = React.useMemo(() => {
    const decidedTies = (groupTies ?? []).filter((tie) => tie.state !== "open");
    if (!decidedTies.length) return undefined;
    // Keyed by group label, and a group can hold two dead heats — so the lines
    // are collected per group rather than one per group.
    const out: Record<
      string,
      { settled: string[][]; decided: { order: string[]; codes: string[] }[]; stale: string[][] }
    > = {};
    for (const tie of decidedTies) {
      const entry = (out[tie.label] ??= { settled: [], decided: [], stale: [] });
      /*
        **Three buckets, not two.** `fought` used to fall through to `stale`,
        which printed *"a stated order no longer matches the pool result"* over
        a group that had just been settled on the floor — the loudest possible
        way to say the opposite of what happened.
      */
      if (tie.state === "settled") entry.settled.push(tie.tiedIds);
      else if (tie.state === "fought") {
        entry.decided.push({
          order: tie.tiedIds,
          codes: tie.tiebreaks.filter((m) => m.winner).map((m) => m.code),
        });
      } else entry.stale.push(tie.tiedIds);
    }
    return out;
  }, [groupTies]);

  function pick(entrantId: string) {
    if (locked || busy) return;
    if (!picked) return setPicked(entrantId);
    if (picked === entrantId) return setPicked(null);
    onSwap(picked, entrantId);
    setPicked(null);
  }

  if (!matches.length) {
    return (
      <p className="p-6 text-center text-sm text-muted-foreground">No matches to draw yet.</p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {locked ? (
          <span className="text-destructive">
            Locked — matches have been scored, so the draw can no longer be changed.
          </span>
        ) : picked ? (
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeftRight className="size-3.5" />
            Click somebody else to swap them
            <button
              type="button"
              onClick={() => setPicked(null)}
              className="underline underline-offset-2"
            >
              cancel
            </button>
          </span>
        ) : groups?.length ? (
          "A group: everybody meets everybody. The cell where two names cross is the match they meet in. Click two names to swap their places."
        ) : elimination ? (
          "Click two names to swap their seeds. Byes are not shown — nobody fights one, so a competitor who drew one simply starts a round later."
        ) : (
          "Click two names to swap their places in the order."
        )}
      </p>

      <BracketSheet
        divisionId={divisionId}
        matches={sheetMatches}
        entrants={entrants}
        // This board sits on the page, not on a card — so the frozen entry
        // column has to paint `--background` or the lines scroll through it.
        surface="background"
        {...(groups?.length ? { groups } : {})}
        {...(standings ? { standings } : {})}
        {...(statedOrders ? { statedOrders } : {})}
        pickedId={picked}
        disabled={locked || busy}
        onPick={pick}
      />
    </div>
  );
}
