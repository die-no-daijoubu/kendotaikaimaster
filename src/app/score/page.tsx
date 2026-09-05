import Link from "next/link";

import { getBracketOverview } from "@/lib/brackets-admin";
import { getTournamentYear } from "@/lib/config";
import { courtClass } from "@/lib/courts";
import { getMatchBoard } from "@/lib/matches-admin";
import { requireStaff } from "@/lib/roles";
import { getSettings } from "@/lib/tournament";
import { cn } from "@/lib/utils";

export const metadata = { title: "Score a Court" };
export const dynamic = "force-dynamic";

export default async function ScorePickerPage() {
  const guard = await requireStaff();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [board, settings, overview] = await Promise.all([
    getMatchBoard(year),
    getSettings(year),
    getBracketOverview(year),
  ]);

  const courts = settings?.courts ?? ["A", "B", "C", "D"];
  const byCourt = new Map(board.map((c) => [c.court, c.matches]));
  const drawn = overview.filter((s) => s.matchCount > 0).length;

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Score a Court</h1>
        <p className="text-sm text-muted-foreground">
          Pick the court you are standing at.{" "}
          {drawn === 0
            ? `No brackets have been drawn for ${year} yet, so there is nothing to score.`
            : "Everything you record here is provisional until an organizer confirms it — this screen never declares a winner. Paper stays the source of truth."}{" "}
          {/* Deliberately does not point at the Match Board any more: that is an
              organizer's screen since half the people reading
              this cannot open it. Showing one court is the point — a result
              entered against a match on another court propagates into the next
              round. */}
          One court at a time, so a result cannot land on the wrong match.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        {courts.map((court) => {
          const matches = byCourt.get(court) ?? [];
          const done = matches.filter((m) => m.state === "completed").length;
          const live = matches.find((m) => m.state === "active");

          return (
            <Link
              key={court}
              href={`/score/${court}`}
              className={cn(
                "rounded-lg border p-4 transition-colors hover:bg-muted/50",
                live && "border-primary/50 bg-primary/5"
              )}
            >
              <span
                className={cn(
                  "inline-block rounded px-2 py-1 text-sm font-semibold",
                  courtClass(court)
                )}
              >
                Court {court}
              </span>
              <p className="mt-2 text-sm">
                {matches.length === 0
                  ? "Nothing scheduled"
                  : `${done} of ${matches.length} fought`}
              </p>
              {live && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  On now: {live.red.label} vs {live.white.label}
                </p>
              )}
            </Link>
          );
        })}
      </div>
    </main>
  );
}
