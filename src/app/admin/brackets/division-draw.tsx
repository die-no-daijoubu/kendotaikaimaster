"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";

import { courtClass } from "@/lib/courts";
import { cn } from "@/lib/utils";
import type { MatchStage } from "@/types";

import type { BracketRow } from "./board-types";
import { BracketTree } from "./bracket-tree";
import { MIN_RANK_VALUE, SeedingList } from "./seeding-list";
import { TieSettler } from "./tie-settler";

const STAGE_LABEL: Record<MatchStage, string> = {
  pool: "Pool",
  seeding: "Seeding",
  tiebreak: "Tiebreaker",
  elimination: "Round",
  quarterfinal: "Quarterfinal",
  semifinal: "Semifinal",
  "third-place": "Third place",
  final: "Final",
};

function ViewToggle({
  view,
  onChange,
}: {
  view: "list" | "tree";
  onChange: (v: "list" | "tree") => void;
}) {
  return (
    <div className="flex gap-1">
      {(["list", "tree"] as const).map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn(
            "rounded-md px-2 py-1 text-xs",
            view === v ? "bg-primary/10 font-medium text-foreground" : "text-muted-foreground hover:bg-accent"
          )}
        >
          {v === "list" ? "Seeding list" : "Bracket"}
        </button>
      ))}
    </div>
  );
}

function Collisions({ row }: { row: BracketRow }) {
  return (
    <div className="space-y-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <AlertTriangle className="size-4 shrink-0 text-destructive" />
        Same-dojo pairings
      </p>
      <ul className="space-y-0.5 text-xs text-muted-foreground">
        {row.collisions.map((c) => (
          <li key={c.matchId}>
            Court {c.court} #{c.sequence}: {c.redLabel} vs {c.whiteLabel} — both {c.dojo}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {/* Some are pure arithmetic — four AKC in a field of six have to
            meet somebody. The organizer knows which ones matter. */}
        Unavoidable when a dojo fills a division. Swap below if this one matters.
      </p>
    </div>
  );
}

/**
 * Clubmates sharing a pool.
 *
 * Its own call-out, not a row in `Collisions`, because it asks for a different
 * action. A same-dojo pairing on the tree is fixed by swapping two names; a
 * same-dojo *pool* is fixed by moving somebody to another pool, and nothing in
 * the knockout can undo it. Warned in the softer colour for the same reason the
 * draw does not prevent it: the spread has already been tried, and a club with
 * more entrants than there are pools has no arrangement without one.
 */
function PoolCollisions({ row }: { row: BracketRow }) {
  return (
    <div className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <AlertTriangle className="size-4 shrink-0 text-amber-600" />
        Clubmates in one pool
      </p>
      <ul className="space-y-0.5 text-xs text-muted-foreground">
        {row.poolCollisions.map((c) => (
          <li key={`${c.label}-${c.dojo}`}>
            Pool {c.label}: {c.entrantLabels.join(", ")} — all {c.dojo}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        They will meet in the pool. Swap one into another pool below if it matters.
      </p>
    </div>
  );
}

function MatchOrder({ row }: { row: BracketRow }) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">
        Matches in playing order
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <tbody className="divide-y">
            {row.matches.map((match) => (
              <tr key={match.id} className={cn(match.scored && "bg-muted/40")}>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-xs font-medium",
                      courtClass(match.court)
                    )}
                  >
                    {match.court}
                    {match.sequence}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                  {STAGE_LABEL[match.stage]}
                  {match.groupLabel && ` ${match.groupLabel}`}
                  {match.splitLabel && ` ${match.splitLabel}`}
                </td>
                <td className="px-2 py-1.5">
                  {match.redLabel} <span className="text-muted-foreground">vs</span>{" "}
                  {match.whiteLabel}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Draw({
  row,
  busy,
  onSwap,
  onStateOrder,
  onClearOrder,
  onAddTiebreak,
  onRemoveTiebreak,
}: {
  row: BracketRow;
  busy: boolean;
  onSwap: (a: string, b: string) => void;
  onStateOrder: (groupLabel: string, entrantIds: string[]) => void;
  onClearOrder: (groupLabel: string, entrantIds: string[]) => void;
  onAddTiebreak: (groupLabel: string, redEntrantId: string, whiteEntrantId: string) => void;
  onRemoveTiebreak: (matchId: string) => void;
}) {
  const [selected, setSelected] = React.useState<string | null>(null);
  const [find, setFind] = React.useState("");
  const [floor, setFloor] = React.useState(MIN_RANK_VALUE);
  /**
   * The list answers "who is seeded where"; the tree answers "who do they
   * meet". Both are wanted, at different moments — the list to find somebody
   * in forty-one names, the tree to see why moving them matters.
   */
  const [view, setView] = React.useState<"list" | "tree">("list");

  if (!row.matches.length) {
    return (
      <div className="border-t p-6 text-center text-sm text-muted-foreground">
        {row.entrantCount === 0
          ? "Nobody has entered this division yet."
          : row.entrantCount === 1
            ? "One entrant, so there is nothing to draw. They advance by walkover."
            : "No draw yet — press Generate."}
      </div>
    );
  }

  const locked = row.scoredCount > 0;

  function pick(entrantId: string) {
    if (!selected) return setSelected(entrantId);
    if (selected === entrantId) return setSelected(null);
    onSwap(selected, entrantId);
    setSelected(null);
  }

  /*
    Shown under the sheet on both views, not only the bracket one. A tie is the
    reason two slots are blank, and an organizer who is looking at the seeding
    list is just as entitled to be told — the seeding list is the view this
    screen opens on.
  */
  const ties = (row.groupTies ?? []).filter(
    (tie) => tie.state !== "open" || (tie.finished && tie.tiedIds.length > 1)
  );
  const settlers = ties.length > 0 && (
    <div className="space-y-2">
      {ties.map((tie) => (
        <TieSettler
          key={`${tie.label}-${tie.tiedIds.join("-")}`}
          tie={tie}
          busy={busy}
          onState={(entrantIds) => onStateOrder(tie.label, entrantIds)}
          onClear={() => onClearOrder(tie.label, tie.tiedIds)}
          onAddTiebreak={(red, white) => onAddTiebreak(tie.label, red, white)}
          onRemoveTiebreak={onRemoveTiebreak}
        />
      ))}
    </div>
  );

  if (view === "tree") {
    return (
      <div className="space-y-3 border-t p-4">
        <ViewToggle view={view} onChange={setView} />
        <BracketTree
          divisionId={row.divisionId}
          entrants={row.entrants}
          matches={row.matches}
          {...(row.groups ? { groups: row.groups } : {})}
          {...(row.standings ? { standings: row.standings } : {})}
          {...(row.groupTies ? { groupTies: row.groupTies } : {})}
          locked={locked}
          busy={busy}
          onSwap={onSwap}
        />
        {settlers}
      </div>
    );
  }

  return (
    <div className="space-y-4 border-t p-4">
      <ViewToggle view={view} onChange={setView} />
      {settlers}
      {row.poolCollisions.length > 0 && <PoolCollisions row={row} />}
      {row.collisions.length > 0 && <Collisions row={row} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <SeedingList
          row={row}
          find={find}
          floor={floor}
          onFind={setFind}
          onFloor={setFloor}
          locked={locked}
          busy={busy}
          selected={selected}
          onPick={pick}
        />
        <MatchOrder row={row} />
      </div>
    </div>
  );
}
