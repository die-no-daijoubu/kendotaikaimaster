"use client";

import Link from "next/link";
import { ArrowLeftRight, Search } from "lucide-react";

import { Choice } from "@/components/admin/editor";
import { Input } from "@/components/ui/input";
import { GRADE_OPTIONS } from "@/lib/ranks";
import { cn } from "@/lib/utils";

import type { BracketRow } from "./board-types";
import { Withdraw } from "./withdraw-entrant";

/**
 * The rank filter's floor options.
 *
 * Lowest first and starting at "any", because the filter is for finding
 * somebody in a long list rather than for expressing a rule — the eligibility
 * rules already live on the division.
 */
export const MIN_RANK_VALUE = Number.NEGATIVE_INFINITY;
const RANK_FLOORS = [
  { value: String(MIN_RANK_VALUE), label: "Any rank" },
  ...GRADE_OPTIONS.filter((o) => o.value > 0).map((o) => ({
    value: String(o.value),
    label: `${o.label}+`,
  })),
];

/**
 * Who is seeded where, and the two ways to change it: swap a pair, or mark
 * somebody who did not turn up.
 *
 * The search box and the rank floor are controlled from `Draw` rather than held
 * here, so that toggling to the bracket and back does not silently empty a
 * search somebody typed to find one name in forty-one.
 */
export function SeedingList({
  row,
  find,
  floor,
  onFind,
  onFloor,
  locked,
  busy,
  selected,
  onPick,
}: {
  row: BracketRow;
  find: string;
  floor: number;
  onFind: (v: string) => void;
  onFloor: (v: number) => void;
  locked: boolean;
  busy: boolean;
  selected: string | null;
  onPick: (entrantId: string) => void;
}) {
  const needle = find.trim().toLowerCase();
  const shown = row.entrants.filter(
    (e) =>
      e.rankValue >= floor &&
      (!needle || `${e.label} ${e.dojoAbbrev}`.toLowerCase().includes(needle))
  );

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">
        Seeding{" "}
        {locked ? (
          <span className="text-destructive">— locked, matches have been scored</span>
        ) : (
          <span>— click two to swap them</span>
        )}
        {/* Marking a dropout is never locked, and that is deliberate: the
            lock exists so a scored draw is not reshuffled, and a
            withdrawal reshuffles nothing. */}
        <span> · the person icon marks somebody who did not turn up</span>
      </p>

      {/*
        Search and a rank floor. Men's 4 Dan and above ran 41 entrants in
        a full card; finding one person in that list to move them is the thing that
        makes reseeding by hand unbearable. Filtering hides rows, it never
        reorders them — the seed numbers stay attached to the people.
      */}
      {row.entrants.length > 8 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-40 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={find}
              onChange={(e) => onFind(e.target.value)}
              placeholder="Find an entrant or dojo"
              className="h-7 pl-7 text-xs"
            />
          </div>
          <Choice
            value={String(floor)}
            options={RANK_FLOORS}
            onChange={(v) => onFloor(Number(v))}
            triggerClassName="h-7 text-xs"
            className="w-36"
          />
          {(find || floor > MIN_RANK_VALUE) && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {shown.length} of {row.entrants.length}
            </span>
          )}
        </div>
      )}

      <ol className="space-y-1">
        {shown.map((entrant) => (
          <li key={entrant.id} className="flex items-center gap-1">
            <button
              type="button"
              disabled={locked || busy}
              onClick={() => onPick(entrant.id)}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm",
                "disabled:cursor-default disabled:opacity-70",
                selected === entrant.id
                  ? "border-primary bg-primary/10"
                  : "border-transparent hover:bg-muted"
              )}
            >
              <span className="w-6 shrink-0 text-xs tabular-nums text-muted-foreground">
                {entrant.splitLabel ?? entrant.groupLabel ?? ""}
                {entrant.seed}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  entrant.withdrawn && "line-through opacity-60"
                )}
              >
                {entrant.label}
              </span>
              {/* The two reasons somebody is not fighting a match they would
                  otherwise have. A bye is the draw's arithmetic; a
                  withdrawal is a person who is not here. */}
              {entrant.bye && !entrant.withdrawn && (
                <span
                  className="shrink-0 rounded bg-muted px-1 text-xs text-muted-foreground"
                  title="An odd draw seated them straight into a later round"
                >
                  bye
                </span>
              )}
              {entrant.withdrawn && (
                <span
                  className="shrink-0 rounded bg-warn/20 px-1 text-xs"
                  title={entrant.withdrawn.reason}
                >
                  withdrawn
                </span>
              )}
              {/* Which of the two screens said so. Marked from the desk
                  means their entry has ended, and reinstating it there is
                  what puts this seat back. */}
              {entrant.withdrawn?.source === "desk" && entrant.registrationId && (
                <Link
                  href={`/admin/registrations/${entrant.registrationId}`}
                  className="shrink-0 rounded bg-muted px-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
                  title="Their entry was cancelled or taken off the tournament day. Reinstate it there and this seat comes back."
                >
                  from their entry
                </Link>
              )}
              {/* Rank on every line. Reseeding by hand is a judgement about
                  strength, and it cannot be made against a list of names. */}
              {entrant.rankLabel && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {entrant.rankLabel}
                </span>
              )}
              {entrant.priorPlace && (
                <span
                  className="shrink-0 rounded bg-highlight/15 px-1 text-xs font-medium text-highlight"
                  title={`Placed ${entrant.priorPlace} in this division last year`}
                >
                  {entrant.priorPlace === 1 ? "1st" : entrant.priorPlace === 2 ? "2nd" : "3rd"}
                </span>
              )}
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {entrant.dojoAbbrev}
              </span>
              {selected === entrant.id && <ArrowLeftRight className="size-3.5 shrink-0" />}
            </button>

            <Withdraw row={row} entrant={entrant} />
          </li>
        ))}
      </ol>
    </div>
  );
}
