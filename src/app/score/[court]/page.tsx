import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { getTournamentYear } from "@/lib/config";
import { courtClass } from "@/lib/courts";
import { codesFor } from "@/lib/divisions";
import { getMatchBoard } from "@/lib/matches-admin";
import { hasRole } from "@/lib/roles-client";
import { requireStaff } from "@/lib/roles";
import { toScoreSheetMatch } from "@/lib/score-sheet";
import { getAllDivisions } from "@/lib/tournament";
import { cn } from "@/lib/utils";
import { COURT_IDS, type CourtId } from "@/types";
import { CourtBoard, type CourtMatchRow } from "./court-board";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ court: string }> }) {
  const { court } = await params;
  return { title: `Court ${court.toUpperCase()}` };
}

export default async function CourtPage({ params }: { params: Promise<{ court: string }> }) {
  const guard = await requireStaff();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  // `params` is async in Next 16 — see AGENTS.md.
  const { court: raw } = await params;
  const court = raw.toUpperCase() as CourtId;
  if (!COURT_IDS.includes(court)) notFound();

  const year = await getTournamentYear();
  const [board, divisions] = await Promise.all([getMatchBoard(year), getAllDivisions(year)]);

  const divisionById = new Map(divisions.map((d) => [d.id, d]));
  const matches = board.find((c) => c.court === court)?.matches ?? [];

  /**
   * The number printed on the bracket sheet, not the raw sequence.
   *
   * Derived across the **whole division**, exactly as `/admin/matches` does, and
   * for the reason a moved match makes obvious: numbering restarts per court, so
   * a match sent here from court C is "MK C4" and calling it "4" at court B
   * would collide with court B's own fourth match. Both screens number a match
   * alike or a result gets written on the wrong line.
   */
  const codes = new Map<string, string>();
  for (const division of divisions) {
    const its = board.flatMap((c) => c.matches).filter((m) => m.divisionId === division.id);
    if (!its.length) continue;
    for (const [id, code] of codesFor(division, its)) codes.set(id, code);
  }

  // Built by the same function the organizer's board uses, so a court table and
  // an organizer looking at one match are never offered different rules for it.
  const rows: CourtMatchRow[] = matches.map(
    (match) =>
      ({
        ...toScoreSheetMatch(match, divisionById.get(match.divisionId)),
        code: codes.get(match.id) ?? String(match.sequence),
        declared: Boolean(match.override),
      }) satisfies CourtMatchRow
  );

  const done = rows.filter((r) => r.state === "completed").length;

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <span className={cn("rounded px-2 py-1 text-sm font-semibold", courtClass(court))}>
          Court {court}
        </span>
        <p className="text-sm text-muted-foreground">
          {rows.length === 0 ? "Nothing scheduled" : `${done} of ${rows.length} fought`}
        </p>
        <Button variant="ghost" size="sm" className="ml-auto" nativeButton={false} render={<Link href="/score" />}>
          Change court
        </Button>
      </header>

      <CourtBoard
        court={court}
        matches={rows}
        viewerEmail={guard.session.email}
        // An organizer helping at a court is not locked out by their own desk
        // entry. The server decides for real; this keeps the screen honest.
        canOverrideLock={hasRole(guard.session.staff?.role, "admin")}
      />
    </main>
  );
}
