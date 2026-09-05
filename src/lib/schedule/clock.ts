/**
 * Times of day, durations, and the court ordering.
 *
 * Split out of `schedule.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { TURNAROUND_DEFAULT, stageMatchMinutes, type PaceInput } from "@/lib/match-time";
import type { CourtId, Division, IsoTimestamp, Match, TournamentSchedule } from "@/types";

/**
 * Everything in this app happens in one hall, in one zone.
 *
 * **Set `NEXT_PUBLIC_TIME_ZONE` if your event is not US Eastern.** Every
 * printed time on the schedule is rendered in this zone, so a wrong one is
 * wrong on the paper somebody is holding, and nothing warns you: the times
 * still look like times.
 *
 * An IANA name — "Europe/London", "Asia/Tokyo". Not an offset, because an
 * offset is wrong for half the year.
 */
export const TOURNAMENT_TIME_ZONE =
  process.env.NEXT_PUBLIC_TIME_ZONE || "America/New_York";

/** Sensible before anybody has tuned anything. See `TournamentSchedule`. */
export const SCHEDULE_DEFAULTS = {
  startsAt: "09:00",
  turnaroundMinutes: TURNAROUND_DEFAULT,
  /** Finals called at 5:30, doors closed at 6. */
  endsBy: "17:30",
} as const;

/**
 * How many completed matches a court needs before its own timings are believed.
 *
 * Five is a compromise: enough that one slow first bout does not set the tone
 * for the day, few enough that the projection starts tracking reality inside
 * the first half hour.
 */
export const OBSERVED_AFTER = 5;

// ─────────────────────────────────────────────────────────────────────────────
// Clock arithmetic
// ─────────────────────────────────────────────────────────────────────────────

/**
 * `"13:05"` from minutes since midnight.
 *
 * Past midnight wraps rather than reading "25:10", which should never happen at
 * a one-day tournament but reads as a bug rather than as a very long day.
 */
export function clockTime(minutes: number): string {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Minutes since midnight from `"13:05"`, or null if it is not a time. */
export function parseClock(value: string | undefined): number | null {
  if (!value) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * The wall-clock minute an ISO timestamp lands on, in the hall's timezone.
 *
 * Via `Intl` rather than `getHours()` for the reason `lib/dates.ts` exists: the
 * server runs in UTC, and a match called at 9am would otherwise be projected at
 * 13:00 and every downstream time with it.
 */
export function minutesOfDay(
  at: IsoTimestamp | undefined,
  timeZone = TOURNAMENT_TIME_ZONE
): number | null {
  if (!at) return null;
  const parsed = new Date(at);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(parsed);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  return hour * 60 + minute;
}

/** "1h 20m", "45m". For "runs 20 minutes late" and block lengths. */
export function formatDuration(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  const h = Math.floor(whole / 60);
  const m = whole % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Estimating a match
// ─────────────────────────────────────────────────────────────────────────────

export interface ScheduleMatch
  extends Pick<
    Match,
    | "id"
    | "court"
    | "movedFrom"
    | "divisionId"
    | "sequence"
    | "stage"
    | "state"
    | "startedAt"
    | "completedAt"
  > {
  splitLabel?: string;
  redLabel?: string;
  whiteLabel?: string;
}

export type DivisionRules = Pick<Division, "id" | "name" | "shiai"> & {
  format?: Division["format"];
  /** How many have entered. Sizes a division nobody has drawn yet. */
  entrants?: number;
};

/**
 * The nominal length of one match, before the day has told us anything.
 *
 * `shiai.minutes` plus an encho allowance where the stage's rules permit encho,
 * plus the turnaround. A division with no shiai time set yet gets the default
 * bout length rather than zero — a block estimated at no time at all would pull
 * every later block on that court forward.
 */
export function nominalMinutes(
  division: DivisionRules | undefined,
  stage: Match["stage"],
  schedule: PaceInput
): number {
  return stageMatchMinutes(division, stage, schedule);
}

/** The middle value, which a single 20-minute stoppage cannot drag around. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * What a match on this court is actually taking, or null if too few have run.
 *
 * Measured start-to-finish and *including* the turnaround, because that is what
 * the projection needs: the question is not how long a bout lasts but how often
 * this court produces a result.
 */
export function observedMinutes(
  matches: ScheduleMatch[],
  schedule: Pick<TournamentSchedule, "turnaroundMinutes">,
  after = OBSERVED_AFTER
): number | null {
  const durations: number[] = [];
  for (const match of matches) {
    const from = minutesOfDay(match.startedAt);
    const to = minutesOfDay(match.completedAt);
    if (from == null || to == null || to < from) continue;
    durations.push(to - from + schedule.turnaroundMinutes);
  }
  if (durations.length < after) return null;
  return median(durations);
}

// ─────────────────────────────────────────────────────────────────────────────
// Moving a match on the day
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The order a court calls its matches in.
 *
 * Everything the grid gave this court first, by the number printed on its
 * sheet — then anything moved here on the day, in the order it was drawn.
 *
 * **A moved match cannot be interleaved by `sequence`.** Sequence restarts on
 * every court, from the draw, so "match 4" of court C means nothing in court
 * B's running order; slotting it between B's 3 and 5 would put a guest in front
 * of work B has been calling all morning. Guests go last, which is also what
 * the hall does: a court takes on somebody else's matches when it has finished
 * its own.
 */
export function byCourtOrder(
  a: Pick<ScheduleMatch, "movedFrom" | "sequence">,
  b: Pick<ScheduleMatch, "movedFrom" | "sequence">
): number {
  return (a.movedFrom ? 1 : 0) - (b.movedFrom ? 1 : 0) || a.sequence - b.sequence;
}

/**
 * The same order, once the grid is known — which is the one a court runs.
 *
 * `sequence` numbers a division on a court, from 1. A court that runs five
 * divisions therefore holds five matches numbered 1, and sorting on the number
 * alone deals them out round by round: every division's first match, then every
 * division's second. Court A's morning reads Men's Kyu 1, Men's 1–2 Dan 1,
 * Men's 3 Dan 1 — three divisions at once, none of them finishing, and the
 * on-deck match at the court table belonging to whichever division sorted
 * first. What the hall actually does is the grid: Men's Kyu until it is done,
 * then Men's 1–2 Dan.
 *
 * So the block a match belongs to comes first, then its number inside that
 * block. Anything the grid has no block for sorts to the end — that is the
 * end-of-tournament finals, which are held to the end, and it is also where a
 * division nobody scheduled shows up, which the board says out loud.
 *
 * Kept beside `byCourtOrder` rather than replacing it: without a schedule there
 * is no block order, and the number on the sheet is the best there is.
 */
export function courtOrder(
  schedule: Pick<TournamentSchedule, "blocks"> | null | undefined,
  court: CourtId
): (a: ScheduleMatch, b: ScheduleMatch) => number {
  if (!schedule) return byCourtOrder;

  const blocks = (schedule.blocks ?? [])
    .filter((block) => block.court === court && block.kind === "division" && block.divisionId)
    .sort((a, b) => a.order - b.order);

  /** The first block on this court that would run this match. */
  const positionOf = (match: ScheduleMatch): number => {
    const at = blocks.findIndex(
      (block) =>
        block.divisionId === match.divisionId &&
        (!block.splitLabel || block.splitLabel === match.splitLabel)
    );
    return at === -1 ? Number.POSITIVE_INFINITY : at;
  };

  return (a, b) =>
    (a.movedFrom ? 1 : 0) - (b.movedFrom ? 1 : 0) ||
    positionOf(a) - positionOf(b) ||
    a.sequence - b.sequence;
}

/**
 * What is wrong with moving this match, in words, or nothing.
 *
 * The first rule is the one that matters. A match that has been fought is a
 * record of something that happened on a particular court, and that court's
 * `observedMinutes` is measured from it — moving it afterwards would rewrite
 * how fast two courts were running. A live one is worse: somebody is standing
 * on the floor.
 */
export function matchMoveProblems(input: {
  match: Pick<Match, "court" | "state" | "score" | "override" | "forfeit">;
  to: CourtId;
  /** The courts in use this year. */
  courts: CourtId[];
}): string[] {
  const { match, to, courts } = input;
  const out: string[] = [];

  if (match.state === "completed" || match.override || match.forfeit) {
    out.push("That match has already been decided — it was fought where it was fought.");
  } else if (match.state === "active") {
    out.push("That match is on now. Stand it down before moving it.");
  }
  if (to === match.court) out.push(`That match is already on court ${to}.`);
  if (!courts.includes(to)) out.push(`Court ${to} is not in use this year.`);

  return out;
}
