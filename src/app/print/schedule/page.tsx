import { BRAND } from "@/lib/branding";
import { getTournamentYear } from "@/lib/config";
import { formatClock, formatClockRange } from "@/lib/dates";
import { divisionCourts, finalAtEnd, formatShiai } from "@/lib/divisions";
import { getMatchBoard } from "@/lib/matches-admin";
import { requireAdmin } from "@/lib/roles";
import { clockTime, projectSchedule, SCHEDULE_DEFAULTS, type ScheduleMatch } from "@/lib/schedule";
import { getAllDivisions, getDivisionCounts, getSchedule, getSettings } from "@/lib/tournament";
import type { CourtId } from "@/types";
import { PrintButton } from "../print-chrome";

export const metadata = { title: "Schedule — print" };
export const dynamic = "force-dynamic";

/**
 * The court grid and the shiai-time table, laid out the way a printed program
 * did it: which divisions run on which court, in order, then the rules for each
 * underneath.
 *
 * A division appears in every court column it uses. Men's 4 Dan+ ran across all
 * four of them, and a schedule that listed it once would send three quarters of
 * the field to the wrong side of the hall.
 */
export default async function PrintSchedulePage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [divisions, settings, stored, board] = await Promise.all([
    getAllDivisions(year),
    getSettings(year),
    getSchedule(year),
    getMatchBoard(year),
  ]);

  const courts = settings?.courts ?? (["A", "B", "C", "D"] as CourtId[]);
  const active = divisions.filter((d) => d.status === "active");

  const byCourt = new Map<CourtId, typeof active>(courts.map((c) => [c, []]));
  const unscheduled: typeof active = [];

  for (const division of active) {
    const on = divisionCourts(division.format);
    if (!on.length) {
      unscheduled.push(division);
      continue;
    }
    for (const court of on) byCourt.get(court)?.push(division);
  }

  /**
   * The projected clock, where a running order has been laid out.
   *
   * A printed program gives no times at all beyond lunch and the finals, and
   * that is still the fallback — but a grid that has been ordered can say when
   * each block is expected to start, and printing that the night before is
   * exactly what the organizers asked for.
   */
  const matches: ScheduleMatch[] = board.flatMap((court) =>
    court.matches.map((match) => ({
      id: match.id,
      court: match.court,
      ...(match.movedFrom ? { movedFrom: match.movedFrom } : {}),
      divisionId: match.divisionId,
      sequence: match.sequence,
      stage: match.stage,
      state: match.state,
      ...(match.splitLabel ? { splitLabel: match.splitLabel } : {}),
      ...(match.startedAt ? { startedAt: match.startedAt } : {}),
      ...(match.completedAt ? { completedAt: match.completedAt } : {}),
    }))
  );

  /**
   * Entry counts, which the printed times are wrong without.
   *
   * A division nobody has drawn is sized from how many entered; with no count
   * it projects as taking no time at all, and every block after it on that
   * court pulls forward onto the same minute. The printed sheet showed three
   * divisions all starting at 09:00 on court A because of this — the admin grid
   * passed counts and this page did not, so the two disagreed about the same
   * day. The projection is shared; its inputs have to be too.
   */
  const counts = await getDivisionCounts(year, divisions);
  const sized = divisions.map((d) => ({
    ...d,
    entrants: d.kind === "team" ? (counts[d.id]?.teams ?? 0) : (counts[d.id]?.entrants ?? 0),
  }));

  const projection = stored?.blocks.length
    ? projectSchedule({
        schedule: {
          blocks: stored.blocks,
          startsAt: stored.startsAt ?? SCHEDULE_DEFAULTS.startsAt,
          turnaroundMinutes: stored.turnaroundMinutes ?? SCHEDULE_DEFAULTS.turnaroundMinutes,
        },
        matches,
        divisions: sized,
      })
    : null;

  const tournamentDay =
    settings?.days.find((d) => d.kind === "tournament") ?? settings?.days.at(-1);
  const venue = settings?.venues.find((v) => v.id === tournamentDay?.venueId);

  return (
    <main className="mx-auto max-w-[8in] p-6">
      <div className="no-print mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {active.length} active divisions
          {unscheduled.length > 0 && ` · ${unscheduled.length} with no court yet`}
        </p>
        <PrintButton label="Print schedule" />
      </div>

      <div className="print-sheet rounded-lg border bg-white p-8 text-black shadow-sm">
        <h1 className="mb-1 text-center text-xl font-bold">Schedule</h1>
        <p className="mb-1 text-center text-sm">{year} {BRAND.longName}</p>
        {tournamentDay && (
          <p className="mb-6 text-center text-xs">
            {tournamentDay.date}
            {venue && ` · ${venue.name}`}
            {/* `formatClock` rather than the raw value: this sheet is read
                beside a program that prints "8:30am", and "doors 07:30" on the
                one page pinned to the desk is the inconsistency that helper
                exists to stop. */}
            {tournamentDay.doorsOpen && ` · doors ${formatClock(tournamentDay.doorsOpen)}`}
            {formatClockRange(tournamentDay.startsAt, tournamentDay.endsAt) &&
              ` · ${formatClockRange(tournamentDay.startsAt, tournamentDay.endsAt)}`}
          </p>
        )}

        <p className="mb-2 text-center text-xs font-bold">
          Schedule &amp; court assignments may change; please pay attention to announcements.
        </p>

        {projection && (
          <p className="mb-2 text-center text-xs">
            Times are estimates from the running order, not fixed calls.
          </p>
        )}

        <table className="print-keep w-full border border-black text-xs">
          <thead>
            <tr>
              {courts.map((court) => (
                <th key={court} className="border border-black px-2 py-1 text-center font-bold">
                  Court {court}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="align-top">
              {courts.map((court) => (
                <td key={court} className="border border-black px-2 py-1">
                  {projection ? (
                    <ul className="space-y-1">
                      {(projection.courts.find((c) => c.court === court)?.blocks ?? []).map(
                        (block) => (
                          <li key={block.blockId} className="flex gap-2">
                            <span className="tabular-nums">{clockTime(block.start)}</span>
                            <span>
                              {block.label}
                              {finalAtEnd(
                                divisions.find((d) => d.id === block.divisionId)?.format
                              ) && <span className="align-super">*</span>}
                            </span>
                          </li>
                        )
                      )}
                      {(projection.courts.find((c) => c.court === court)?.blocks ?? []).length ===
                        0 && <li className="italic">Nothing assigned</li>}
                    </ul>
                  ) : (
                    <ul className="space-y-1">
                      {(byCourt.get(court) ?? []).map((division) => (
                        <li key={division.id}>
                          {division.shortName || division.name}
                          {finalAtEnd(division.format) && <span className="align-super">*</span>}
                        </li>
                      ))}
                      {(byCourt.get(court) ?? []).length === 0 && (
                        <li className="italic">Nothing assigned</li>
                      )}
                    </ul>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>

        <p className="mt-1 text-xs">
          <span className="align-super">*</span> Final held with the other finals at the end of
          the tournament, on court {courts[0] ?? "A"}.
        </p>

        {unscheduled.length > 0 && (
          <p className="mt-2 text-xs italic">
            No court set yet: {unscheduled.map((d) => d.name).join(", ")}.
          </p>
        )}

        <section className="print-keep mt-6">
          <h2 className="mb-1 border-b border-black pb-0.5 text-sm font-bold">Shiai time</h2>
          <table className="w-full text-xs">
            <tbody>
              {active.map((division) => (
                <tr key={division.id} className="align-top">
                  <td className="w-1/3 py-0.5 pr-3">{division.name}</td>
                  <td className="py-0.5">{formatShiai(division.shiai)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-center text-xs font-bold">
            All matches follow FIK rules and regulations.
          </p>
        </section>
      </div>
    </main>
  );
}
