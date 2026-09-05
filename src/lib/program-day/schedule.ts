/**
 * The running order as the public sees it.
 *
 * Split out of `program-day.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { getMatches } from "@/lib/brackets-admin";
import { divisionCourts } from "@/lib/divisions";
import type { ProgramContext } from "@/lib/program";
import { forPublic, whereToStand, type PublicNotice } from "@/lib/publication";
import { SCHEDULE_DEFAULTS, clockTime, projectSchedule, type ProjectedBlock, type ScheduleMatch } from "@/lib/schedule";
import { getDivisionCounts, getSchedule } from "@/lib/tournament";
import type { CourtId } from "@/types";

/** How far through a division or a court's block the day has got. */
export type RunState = "upcoming" | "live" | "done";

export interface PublicBlock {
  label: string;
  divisionId?: string;
  /** Wall clock, "HH:MM". A projection, never a called time. */
  start: string;
  state: RunState;
  matchesDone: number;
  matchesExpected: number;
}

export interface PublicCourtColumn {
  court: CourtId;
  blocks: PublicBlock[];
}

/**
 * One division, answering the question the whole page exists for: where am I
 * fighting and when.
 *
 * **Once a division is drawn, its matches are the answer and the grid is not.**
 * `Match.court` means "where is this being fought" — that is the whole reason a
 * day-of move overwrites it rather than shadowing it — so the courts here are
 * read off the matches, and only a division nobody has drawn falls back to
 * `format.splits[].court`. The two disagree whenever a division was moved on the
 * grid after its draw, which `/admin/brackets` reports as a mismatch and an
 * organizer fixes by redrawing. Until they do, sending a competitor to the court
 * the grid *intended* is sending them to an empty court.
 *
 * `startsAt` is absent where the projection covers none of this division's
 * matches. That is a real state rather than an error, and the page says "to be
 * announced" and points at the court. It does **not** repeat what
 * `projectSchedule` calls it — "unscheduled" is an organizer's problem with
 * their own grid, not a sentence to put in front of a competitor.
 */
export interface PublicDivisionWhen {
  divisionId: string;
  name: string;
  courts: CourtId[];
  startsAt?: string;
  state: RunState;
  matchesDone: number;
  matchesExpected: number;
  /** True once a draw exists, so the counts mean matches rather than an estimate. */
  drawn: boolean;
}

/**
 * A match an organizer sent to another court today., made visible.
 *
 * **Two sources, one shape.** `/schedule` reads them off the projection, which
 * knows what time the match is expected; `/brackets` reads them straight off
 * `Match.movedFrom`, which needs no grid at all. The second is why `start` is
 * optional — a move is a fact about a match, and it must not stop being visible
 * because nobody has laid out a running order.
 */
export interface PublicMove {
  matchId: string;
  divisionId: string;
  divisionName: string;
  /** The number on the bracket sheet, which a move deliberately does not change. */
  code?: string;
  /** "Moved from court C to court B." — `whereToStand`, verbatim. */
  notice: string;
  court: CourtId;
  movedFrom: CourtId;
  /** Absent where no projection covers this match — see above. */
  start?: string;
  state: RunState;
}

export interface PublicSchedule {
  divisions: PublicDivisionWhen[];
  courts: PublicCourtColumn[];
  moves: PublicMove[];
  notices: PublicNotice[];
  /** When the hall is projected to finish. Null before anybody has laid out a grid. */
  end: string | null;
}

function runState(block: Pick<ProjectedBlock, "done" | "live">): RunState {
  if (block.live) return "live";
  return block.done ? "done" : "upcoming";
}

/**
 * The day, projected, with everything an offline division would have said
 * removed and replaced by the reason.
 *
 * The projection is `projectSchedule` and is not re-implemented here — it is
 * the same function `/admin/schedule` and `/print/schedule` run, fed the same
 * entry counts, which is what stops a competitor's phone and the organizer's
 * screen giving two different answers about when Men's Kyu starts. The one
 * thing this adds is the filter: a division taken offline contributes no block,
 * no row and no move, and its name appears once in `notices` instead.
 */
export async function getPublicSchedule(context: ProgramContext): Promise<PublicSchedule> {
  const { year, divisions, published, courts } = context;
  const { shown, notices } = forPublic({ surface: "schedule", published, divisions });
  const visibleIds = new Set(shown.map((d) => d.id));

  const [stored, matches, counts] = await Promise.all([
    getSchedule(year),
    getMatches(year),
    getDivisionCounts(year, divisions),
  ]);

  const sized = divisions.map((d) => ({
    ...d,
    entrants: d.kind === "team" ? (counts[d.id]?.teams ?? 0) : (counts[d.id]?.entrants ?? 0),
  }));

  const scheduleMatches: ScheduleMatch[] = matches.map((m) => ({
    id: m.id,
    court: m.court,
    ...(m.movedFrom ? { movedFrom: m.movedFrom } : {}),
    divisionId: m.divisionId,
    sequence: m.sequence,
    stage: m.stage,
    state: m.state,
    ...(m.splitLabel ? { splitLabel: m.splitLabel } : {}),
    ...(m.startedAt ? { startedAt: m.startedAt } : {}),
    ...(m.completedAt ? { completedAt: m.completedAt } : {}),
  }));

  const projection = stored?.blocks.length
    ? projectSchedule({
        schedule: {
          blocks: stored.blocks,
          startsAt: stored.startsAt ?? SCHEDULE_DEFAULTS.startsAt,
          turnaroundMinutes: stored.turnaroundMinutes ?? SCHEDULE_DEFAULTS.turnaroundMinutes,
        },
        matches: scheduleMatches,
        divisions: sized,
        now: new Date().toISOString(),
      })
    : null;

  const nameById = new Map(divisions.map((d) => [d.id, d.name]));

  const courtColumns: PublicCourtColumn[] = courts.map((court) => {
    const projected = projection?.courts.find((c) => c.court === court);
    return {
      court,
      blocks: (projected?.blocks ?? [])
        // A break or a ceremony has no division and stays — lunch is on the
        // public page because "when is lunch" is the second question anybody
        // asks. A division block only stays if its division may be shown.
        .filter((b) => !b.divisionId || visibleIds.has(b.divisionId))
        .map((b) => ({
          label: b.label,
          ...(b.divisionId ? { divisionId: b.divisionId } : {}),
          start: clockTime(b.start),
          state: runState(b),
          matchesDone: b.completedCount,
          matchesExpected: b.expectedMatches,
        })),
    };
  });

  const projectedStarts = new Map<string, number>();
  for (const court of projection?.courts ?? []) {
    for (const projected of court.matches) projectedStarts.set(projected.matchId, projected.start);
  }

  const divisionRows: PublicDivisionWhen[] = shown.map((division) => {
    const own = matches.filter((m) => m.divisionId === division.id);
    const blocks = (projection?.courts ?? [])
      .flatMap((c) => c.blocks)
      .filter((b) => b.divisionId === division.id);

    if (!own.length) {
      // Not drawn. The grid is all there is, and it is enough: a block has a
      // court and a projected start months before anybody is paired off.
      const earliest = blocks.length ? Math.min(...blocks.map((b) => b.start)) : null;
      return {
        divisionId: division.id,
        name: division.name,
        courts: divisionCourts(division.format),
        ...(earliest != null ? { startsAt: clockTime(earliest) } : {}),
        state: "upcoming",
        matchesDone: 0,
        matchesExpected: blocks.reduce((n, b) => n + b.expectedMatches, 0),
        drawn: false,
      } satisfies PublicDivisionWhen;
    }

    // Drawn. Everything comes from the matches — including the time, which is
    // taken from the earliest of *this division's* projected matches rather
    // than from a block that may be sitting on a court they have all left.
    const starts = own.map((m) => projectedStarts.get(m.id)).filter((s): s is number => s != null);

    return {
      divisionId: division.id,
      name: division.name,
      courts: [...new Set(own.map((m) => m.court))].sort(),
      ...(starts.length ? { startsAt: clockTime(Math.min(...starts)) } : {}),
      state: own.some((m) => m.state === "active")
        ? "live"
        : own.every((m) => m.state === "completed")
          ? "done"
          : "upcoming",
      matchesDone: own.filter((m) => m.state === "completed").length,
      matchesExpected: own.length,
      drawn: true,
    } satisfies PublicDivisionWhen;
  });

  const moves: PublicMove[] = (projection?.moved ?? [])
    .filter((m) => visibleIds.has(m.divisionId))
    .map((m) => {
      const match = matches.find((x) => x.id === m.matchId);
      const location = whereToStand({
        court: m.court,
        ...(match?.movedFrom ? { movedFrom: match.movedFrom } : {}),
      });
      return {
        matchId: m.matchId,
        divisionId: m.divisionId,
        divisionName: nameById.get(m.divisionId) ?? m.divisionId,
        // The sentence is `whereToStand`'s, not this file's. Somebody holding a
        // program that says court C has to be told the match went to B, not
        // shown a different letter and left to conclude the app is wrong.
        notice: location.notice ?? `On court ${m.court}.`,
        court: m.court,
        movedFrom: m.from,
        start: clockTime(m.start),
        state: m.state === "completed" ? "done" : m.state === "active" ? "live" : "upcoming",
      } satisfies PublicMove;
    });

  return {
    divisions: divisionRows,
    courts: courtColumns,
    moves,
    notices,
    end: projection ? clockTime(projection.end) : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// The draws
// ─────────────────────────────────────────────────────────────────────────────
