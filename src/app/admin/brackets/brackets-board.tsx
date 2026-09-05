"use client";

import * as React from "react";
import { AlertTriangle, ChevronDown, UserX, Wand2, WifiOff } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { Stat, StatusPill } from "./board-pills";
import type { BracketRow } from "./board-types";
import { Draw } from "./division-draw";
import { OnPaper } from "./on-paper";
import { Actions } from "./row-actions";
import {
  generateAllBracketsAction,
  generateBracketAction,
  setBracketPublishedAction,
  clearStatedGroupOrderAction,
  generateTiebreakAction,
  removeTiebreakAction,
  setStatedGroupOrderAction,
  swapEntrantsAction,
} from "./actions";

/**
 * The bracket screen: generate a draft, look at what it produced, adjust it,
 * publish it.
 *
 * The order of those four verbs is the whole design. Generation is cheap and
 * repeatable; publication is the irreversible-feeling one, so it is a separate
 * button that never happens as a side effect. In between is the part organizers
 * actually spend time on — reading the collision list and deciding which
 * clashes matter.
 *
 * The pieces live next door: `board-types.ts` for what the server hands over,
 * `row-actions.tsx` for the header buttons, `on-paper.tsx` for the offline
 * switch, `division-draw.tsx` for the opened panel, and `seeding-list.tsx` /
 * `withdraw-entrant.tsx` beneath that.
 */

export function BracketsBoard({
  rows,
  offlineEffect,
}: {
  rows: BracketRow[];
  /** One sentence saying what taking a division offline does. From `lib/publication.ts`. */
  offlineEffect: string;
}) {
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const ready = rows.filter((r) => r.missing.length === 0);
  const drawn = rows.filter((r) => r.status !== "none");
  const clashes = rows.reduce((n, r) => n + r.collisions.length + r.poolCollisions.length, 0);

  async function run(key: string, work: () => Promise<{ ok: boolean; problems?: string[] }>) {
    setBusy(key);
    try {
      const result = await work();
      if (!result.ok) toast.error(result.problems?.[0] ?? "That did not work");
      return result;
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat label="Ready to draw" value={`${ready.length} of ${rows.length}`} />
        <Stat label="Drawn" value={`${drawn.length}`} />
        <Stat
          label="Same-dojo pairings"
          value={String(clashes)}
          tone={clashes > 0 ? "warn" : "plain"}
        />
      </div>

      {ready.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
          <Wand2 className="size-4 shrink-0 text-muted-foreground" />
          <p className="mr-auto text-sm text-muted-foreground">
            {/*
              Says what it will not touch. A bulk button next to a day's results
              is frightening unless it is clear it cannot destroy them.
            */}
            Draw all {ready.length} ready {ready.length === 1 ? "division" : "divisions"} at once,
            seeded from the previous event&rsquo;s placings where a name can be matched. Divisions
            with a scored match are skipped.
          </p>
          <Button
            size="sm"
            disabled={busy === "all"}
            onClick={async () => {
              // Called directly rather than through `run`, which narrows its
              // result to ok/problems and would throw away the per-division
              // report this button exists to show.
              setBusy("all");
              try {
                const result = await generateAllBracketsAction();
                if (!result.ok) {
                  toast.error(result.problems[0] ?? "That did not work");
                  return;
                }
                const { drawn: made, skipped, drawProblems } = result.value;
                toast.success(
                  `${made.length} drawn${skipped.length ? `, ${skipped.length} skipped` : ""}`,
                  {
                    description:
                      [
                        ...skipped.map((s) => `${s.divisionName}: ${s.why}`),
                        ...drawProblems,
                      ]
                        .slice(0, 6)
                        .join(" · ") || undefined,
                  }
                );
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === "all" ? "Drawing…" : "Draw everything"}
          </Button>
        </div>
      )}

      {rows.length === 0 && (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          No active divisions for this year.
        </p>
      )}

      <div className="space-y-2">
        {rows.map((row) => (
          <div
            key={row.divisionId}
            className={cn("rounded-lg border", openId === row.divisionId && "ring-1 ring-primary/20")}
          >
            <div className="flex flex-wrap items-center gap-2 p-3">
              <button
                type="button"
                onClick={() => setOpenId(openId === row.divisionId ? null : row.divisionId)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <ChevronDown
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform",
                    openId === row.divisionId && "rotate-180"
                  )}
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-baseline gap-2">
                    <span className="font-medium">{row.divisionName}</span>
                    <StatusPill row={row} />
                    {row.offline && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-warn/20 px-2 py-0.5 text-xs">
                        <WifiOff className="size-3" />
                        on paper
                      </span>
                    )}
                    {row.entrants.some((e) => e.withdrawn) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                        <UserX className="size-3" />
                        {row.entrants.filter((e) => e.withdrawn).length} withdrawn
                      </span>
                    )}
                    {row.collisions.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs text-destructive">
                        <AlertTriangle className="size-3" />
                        {row.collisions.length}
                      </span>
                    )}
                    {row.manualEdits > 0 && (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                        {row.manualEdits} manual {row.manualEdits === 1 ? "edit" : "edits"}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {row.entrantCount} {row.kind === "team" ? "team" : "entrant"}
                    {row.entrantCount === 1 ? "" : "s"} · {row.formatLabel}
                    {row.matchCount > 0 && ` · ${row.matchCount} matches`}
                    {row.scoredCount > 0 && ` · ${row.scoredCount} scored`}
                  </span>
                </span>
              </button>

              <Actions
                row={row}
                busy={busy}
                onGenerate={(discard) =>
                  run(`gen-${row.divisionId}`, async () => {
                    const result = await generateBracketAction(row.divisionId, discard);
                    if (result.ok) {
                      const { entrantCount, matchCount, drawProblems } = result.value;
                      toast.success(
                        `${row.divisionName}: ${entrantCount} drawn into ${matchCount} matches`
                      );
                      for (const problem of drawProblems) toast.warning(problem);
                      setOpenId(row.divisionId);
                    }
                    return result;
                  })
                }
                onPublish={(published) =>
                  run(`pub-${row.divisionId}`, async () => {
                    const result = await setBracketPublishedAction(row.divisionId, published);
                    if (result.ok) {
                      toast.success(published ? "Bracket published" : "Bracket withdrawn");
                    }
                    return result;
                  })
                }
              />
            </div>

            {openId === row.divisionId && (
              <>
                <div className="border-t p-4 pb-0">
                  <OnPaper row={row} effect={offlineEffect} />
                </div>
                <Draw
                  row={row}
                  busy={busy === `swap-${row.divisionId}` || busy === `tie-${row.divisionId}`}
                  onSwap={(a, b) =>
                    run(`swap-${row.divisionId}`, async () => {
                      const result = await swapEntrantsAction(row.divisionId, a, b);
                      if (result.ok) toast.success("Swapped");
                      return result;
                    })
                  }
                  onStateOrder={(groupLabel, entrantIds) =>
                    run(`tie-${row.divisionId}`, async () => {
                      const result = await setStatedGroupOrderAction({
                        divisionId: row.divisionId,
                        groupLabel,
                        entrantIds,
                      });
                      if (result.ok) toast.success("Order recorded");
                      return result;
                    })
                  }
                  onAddTiebreak={(groupLabel, redEntrantId, whiteEntrantId) =>
                    run(`tie-${row.divisionId}`, async () => {
                      const result = await generateTiebreakAction({
                        divisionId: row.divisionId,
                        groupLabel,
                        redEntrantId,
                        whiteEntrantId,
                      });
                      if (result.ok) toast.success(`Added ${result.value.code}`);
                      return result;
                    })
                  }
                  onRemoveTiebreak={(matchId) =>
                    run(`tie-${row.divisionId}`, async () => {
                      const result = await removeTiebreakAction(matchId);
                      if (result.ok) toast.success("Tiebreaker removed");
                      return result;
                    })
                  }
                  onClearOrder={(groupLabel, entrantIds) =>
                    run(`tie-${row.divisionId}`, async () => {
                      const result = await clearStatedGroupOrderAction(
                        row.divisionId,
                        groupLabel,
                        entrantIds
                      );
                      if (result.ok) toast.success("Order removed");
                      return result;
                    })
                  }
                />
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
