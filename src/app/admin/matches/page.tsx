import { boardClock } from "@/lib/board-clock";
import { getTournamentYear } from "@/lib/config";
import { getMatchBoard } from "@/lib/matches-admin";
import { codesFor } from "@/lib/divisions";
import { requireAdmin } from "@/lib/roles";
import { projectSchedule, SCHEDULE_DEFAULTS, type ScheduleMatch } from "@/lib/schedule";
import { toScoreSheetMatch } from "@/lib/score-sheet";
import {
  getAllDivisions,
  getDivisionCounts,
  getSchedule,
  getSettings,
} from "@/lib/tournament";
import { MatchesBoard, type MatchRow } from "./matches-board";

export const metadata = { title: "Match Board" };
export const dynamic = "force-dynamic";

export default async function MatchesPage() {
  /**
   * Admin, not staff.
   *
   * This screen used to be `requireStaff()` on the reasoning that the people
   * running a court table are not organizers and should still be able to score.
   * Two things were wrong with it. **Five of its controls are `requireAdmin()`**
   * — declare, remove the override, un-record a walkover, move to another court,
   * refill blanks — so a court volunteer was shown them, given a reason box, and
   * refused; that is the one thing a refusal must never do.
   *
   * And it defeated the thing the organizer values about `/score`: **it isolates
   * you to one court, so there is no risk of pulling up the wrong match.** A
   * result entered against the wrong match does not merely look wrong, it
   * propagates — the next round's names are derived from it. That protection was
   * a screen somebody chose to open rather than a rule, because the same account
   * could open this one and act on any match on any court.
   *
   * A court table scores at `/score/[court]`, which is still `requireStaff()`.
   * The confinement is a property of the
   * screen and not yet of the server.
   */
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [board, divisions, settings, stored] = await Promise.all([
    getMatchBoard(year),
    getAllDivisions(year),
    getSettings(year),
    getSchedule(year),
  ]);

  const divisionById = new Map(divisions.map((d) => [d.id, d]));

  /**
   * When each court is going to finish, and how far behind it is.
   *
   * This board answered "where is court C up to" in
   * matches and never in time — and the arithmetic for time has existed since
   * 2026-07-31, on `/admin/schedule`, which is the February setup grid.
   *
   * Run **here on the server** rather than in the browser: the projection needs
   * the schedule, every division's rules and every match's timestamps, and none
   * of that belongs in a client bundle to work out that court C ends at 17:10.
   * The entry counts are included for the same reason the grid uses them — a
   * division whose block is on the grid but not yet drawn is sized from them,
   * and a board estimating that differently from the grid would be two answers
   * to one question, which is the whole subject of this request.
   */
  const counts = await getDivisionCounts(year, divisions);
  const clock = boardClock(
    projectSchedule({
      schedule: {
        blocks: stored?.blocks ?? [],
        startsAt: stored?.startsAt ?? SCHEDULE_DEFAULTS.startsAt,
        turnaroundMinutes: stored?.turnaroundMinutes ?? SCHEDULE_DEFAULTS.turnaroundMinutes,
      },
      matches: board.flatMap((court) =>
        court.matches.map(
          (match) =>
            ({
              id: match.id,
              court: match.court,
              // Without this the projection reads a match an organizer moved as
              // a division drawn on the wrong court, and calls it a mistake.
              ...(match.movedFrom ? { movedFrom: match.movedFrom } : {}),
              divisionId: match.divisionId,
              sequence: match.sequence,
              stage: match.stage,
              state: match.state,
              ...(match.splitLabel ? { splitLabel: match.splitLabel } : {}),
              ...(match.startedAt ? { startedAt: match.startedAt } : {}),
              ...(match.completedAt ? { completedAt: match.completedAt } : {}),
              redLabel: match.red.label,
              whiteLabel: match.white.label,
            }) satisfies ScheduleMatch
        )
      ),
      divisions: divisions.map((d) => ({
        id: d.id,
        name: d.name,
        ...(d.shiai ? { shiai: d.shiai } : {}),
        ...(d.format ? { format: d.format } : {}),
        entrants: d.kind === "team" ? (counts[d.id]?.teams ?? 0) : (counts[d.id]?.entrants ?? 0),
      })),
      now: new Date().toISOString(),
    })
  );

  /**
   * "M4B1" — division, court, and which match it is on that court.
   *
   * Numbered per court because a court manager runs one court and calls its
   * matches in order. Built across the whole board first, so a division split
   * over four courts numbers each court's share from 1.
   */
  const byDivision = new Map<string, typeof board[number]["matches"]>();
  for (const match of board.flatMap((c) => c.matches)) {
    const list = byDivision.get(match.divisionId) ?? [];
    list.push(match);
    byDivision.set(match.divisionId, list);
  }

  const codes = new Map<string, string>();
  for (const [divisionId, list] of byDivision) {
    const division = divisionById.get(divisionId);
    if (!division) continue;
    for (const [id, code] of codesFor(division, list)) codes.set(id, code);
  }

  // Built by the same function `/score` uses, so an organizer and a court table
  // looking at one match are never offered different rules for it.
  const rows: MatchRow[] = board.flatMap((court) =>
    court.matches.map(
      (match) =>
        ({
          ...toScoreSheetMatch(match, divisionById.get(match.divisionId)),
          code: codes.get(match.id) ?? String(match.sequence),
          divisionId: match.divisionId,
          ...(match.override?.reason ? { overrideReason: match.override.reason } : {}),
          ...(match.override?.byEmail ? { overrideBy: match.override.byEmail } : {}),
        }) satisfies MatchRow
    )
  );

  const live = rows.filter((r) => r.state === "active").length;
  const done = rows.filter((r) => r.state === "completed").length;

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Match Board</h1>
        <p className="text-sm text-muted-foreground">
          Every court at once, in playing order.{" "}
          {rows.length === 0
            ? `No matches drawn for ${year} yet.`
            : `${done} of ${rows.length} fought${live > 0 ? `, ${live} on now` : ""}.`}{" "}
          Paper stays the source of truth — an organizer can declare any result. To score one
          court at a time, use Score a Court instead.
        </p>
      </header>

      <MatchesBoard
        courts={settings?.courts ?? ["A", "B", "C", "D"]}
        matches={rows}
        clock={clock}
        viewerEmail={guard.session.email}
        // The board says how old it is, and the poll and the refresh button are
        // measured from here. `force-dynamic`, so this is genuinely the moment
        // the data was read.
        renderedAt={new Date().toISOString()}
      />
    </main>
  );
}
