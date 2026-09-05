import { getTournamentYear } from "@/lib/config";
import { getMatchBoard } from "@/lib/matches-admin";
import { requireAdmin } from "@/lib/roles";
import { SCHEDULE_DEFAULTS, type ScheduleMatch } from "@/lib/schedule";
import { SHINPAN_FLOOR_RANK_VALUE, SHINPAN_PER_COURT } from "@/lib/shinpan";
import {
  getAllDivisions,
  getDivisionCounts,
  getSchedule,
  getSettings,
  getShinpanLoad,
} from "@/lib/tournament";
import type { CourtId, TournamentSchedule } from "@/types";
import { ScheduleEditor } from "./schedule-editor";

export const metadata = { title: "Schedule" };
export const dynamic = "force-dynamic";

/**
 * The day, as a running order per court.
 *
 * Its own screen rather than another card on Configuration: it is a grid, it is
 * the thing an organizer stands over on the morning of, and Configuration is
 * already five cards long.
 *
 * Nothing here stores a time except the start of the day and the handful of
 * pinned blocks. Everything else on the screen is projected from the match
 * timestamps the scorekeeping writes — which is what makes it still true at
 * 2pm.
 */
export default async function SchedulePage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [stored, divisions, settings, board] = await Promise.all([
    getSchedule(year),
    getAllDivisions(year),
    getSettings(year),
    getMatchBoard(year),
  ]);

  // Entry counts, because in February there is no draw: they are what sizes a
  // division's card and what says whether splitting it across four courts
  // would leave somebody with nobody to fight.
  const counts = await getDivisionCounts(year, divisions);
  const shinpan = await getShinpanLoad(
    year,
    settings?.shinpanMinRankValue ?? SHINPAN_FLOOR_RANK_VALUE
  );

  const courts = settings?.courts ?? (["A", "B", "C", "D"] as CourtId[]);

  const schedule: Pick<
    TournamentSchedule,
    "blocks" | "startsAt" | "turnaroundMinutes" | "endsBy"
  > = {
    blocks: stored?.blocks ?? [],
    startsAt: stored?.startsAt ?? SCHEDULE_DEFAULTS.startsAt,
    turnaroundMinutes: stored?.turnaroundMinutes ?? SCHEDULE_DEFAULTS.turnaroundMinutes,
    endsBy: stored?.endsBy ?? SCHEDULE_DEFAULTS.endsBy,
  };

  // Only what the projection needs. The board carries whole matches with scores
  // and rosters on them, and none of that belongs in a client bundle to work
  // out when a division is likely to finish.
  const matches: ScheduleMatch[] = board.flatMap((court) =>
    court.matches.map((match) => ({
      id: match.id,
      court: match.court,
      // Without this the projection cannot tell a match an organizer moved
      // here from one drawn in the wrong place, and reports both as a mistake.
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
    }))
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Schedule</h1>
        <p className="text-sm text-muted-foreground">
          Courts across, half an hour to a row — the sheet this gets built on, with the arithmetic
          shown. Set each division&rsquo;s shape and how many courts it needs, then drag it onto
          one: <strong>that is what decides where it is drawn</strong>. Nothing here is typed except
          the two times at the bottom. Everything else is worked out from the entry counts, and from
          what the courts have actually done once the day starts.
        </p>
      </header>

      <ScheduleEditor
        schedule={schedule}
        courts={courts}
        divisions={divisions.map((d) => ({
          id: d.id,
          name: d.name,
          ...(d.shortName ? { shortName: d.shortName } : {}),
          status: d.status,
          order: d.order,
          // Every field the layout rules read. `kind` and `gender` were missing
          // and it cost two rules: without `kind` the team divisions looked
          // like ordinary ones and got scheduled in the middle of the day, and
          // without `gender` there was no way to find the women's divisions.
          kind: d.kind,
          eligibility: {
            ...(d.eligibility?.ageMin != null ? { ageMin: d.eligibility.ageMin } : {}),
            ...(d.eligibility?.ageMax != null ? { ageMax: d.eligibility.ageMax } : {}),
            ...(d.eligibility?.rankMin != null ? { rankMin: d.eligibility.rankMin } : {}),
            ...(d.eligibility?.rankMax != null ? { rankMax: d.eligibility.rankMax } : {}),
            ...(d.eligibility?.gender?.length ? { gender: d.eligibility.gender } : {}),
          },
          entrants:
            d.kind === "team" ? (counts[d.id]?.teams ?? 0) : (counts[d.id]?.entrants ?? 0),
          shinpanEntrants: shinpan.byDivision[d.id] ?? 0,
          courts: [],
          ...(d.shiai ? { shiai: d.shiai } : {}),
          ...(d.format ? { format: d.format } : {}),
        }))}
        matches={matches}
        shinpanAvailable={shinpan.available}
        shinpanPerCourt={SHINPAN_PER_COURT}
      />
    </main>
  );
}
