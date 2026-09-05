import { qualifiesForYouthPrice } from "@/lib/eligibility";
import {
  derivesShinpan,
  isCompeting,
  isLive,
  participationOf,
} from "@/lib/participation";
import type {
  AgeAnswer,
  LineItem,
  ParticipationType,
  PriceItem,
  Rank,
  RegistrationStatus,
  TeamPreference,
} from "@/types";

/**
 * The counts the organizer actually reads off the dashboard.
 *
 * Pure, so `npm run verify` can check it, and separate from
 * `lib/dashboard-admin.ts` for the usual reason: that file fetches, this file
 * decides. Written to answer one long sentence of arithmetic —
 * *"how many Fri, how many Sat (whole day vs half), how many Sunday … Sun
 * indivs (youth vs adult), Sun teams (youth vs adult, how many teams +
 * extra/looking for team), Sun other (shinpan/staff)"* — and every one of
 * those numbers had to come from a predicate that already exists somewhere
 * else in this app, or it becomes a second opinion.
 *
 * So nothing here invents a rule:
 *
 *   - **Who is a referee** is `derivesShinpan`, the one answer the shinpan
 *     board, the schedule's availability check and the coverage count all use.
 *   - **Who is a child** is `qualifiesForYouthPrice`, the same line the money
 *     draws, against the cutoff **the price list itself carries** rather than a
 *     constant — the precedent is `lib/pricing-examples.ts`. "Adult" therefore
 *     means *not known to be a child*: an open-ended or straddling age band
 *     pays the adult rate and is counted as an adult here, so the head count
 *     and the invoice cannot describe the same person differently.
 *   - **Who is competing** is `isCompeting` and `isLive`, as everywhere else.
 *
 * ## Whole day against half day
 *
 * The organizer asked for Saturday split whole-day against half-day. **The app
 * cannot know that from a field, because there is no such field** — one year sold a
 * half-day Saturday seminar, the importer records it as a note, and the current
 * price list sells one Saturday and one price. Inventing a boolean for it would
 * be a number nobody typed.
 *
 * What `dayAttendance` does instead is the generalisation `lib/check-in.ts`
 * already uses for `alsoHere`: group the day's attendees by **which day pass or
 * bundle they actually bought that covers it**. Today that answers "37 on the
 * three-day bundle, 40 on the Saturday seminar". The moment a half-day Saturday
 * goes back on the price list it answers the organizer's question exactly, with
 * no code change and no field — which is the only version of this that stays
 * true when next year's products differ again.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Input
// ─────────────────────────────────────────────────────────────────────────────

/** Just enough of a registration to count it. */
export interface DashboardRegistration {
  id: string;
  dojoId: string;
  status: RegistrationStatus;
  rank?: Rank;
  age?: AgeAnswer;
  dayIds: string[];
  lineItems: LineItem[];
  participation?: ParticipationType;
  individualDivisionId?: string;
  teamDivisionId?: string;
  teamPreference: TeamPreference;
  teamId?: string;
  volunteerCanHelp?: boolean;
}

/** Just enough of a team to count it. */
export interface DashboardTeam {
  id: string;
  divisionId: string;
  dojoIds: string[];
  memberCount: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Youth against adult
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The year's youth cutoff, read off the price list.
 *
 * `null` when no item carries a youth rate, and that is reported rather than
 * defaulted: a tournament with one price for everybody has no youth count to
 * show, and picking 15 out of the air would put a number on the screen that
 * nothing in the year's configuration supports.
 */
export function youthCutoff(items: readonly PriceItem[]): number | null {
  const ages = items.map((i) => i.youthMaxAge).filter((n): n is number => n != null);
  return ages.length ? Math.max(...ages) : null;
}

/** Youth against adult, where adult means *not known to be a child*. */
export interface AgeSplit {
  youth: number;
  adult: number;
  total: number;
}

const emptySplit = (): AgeSplit => ({ youth: 0, adult: 0, total: 0 });

function addToSplit(split: AgeSplit, age: AgeAnswer | undefined, cutoff: number | null): void {
  split.total += 1;
  if (cutoff != null && qualifiesForYouthPrice(age, cutoff)) split.youth += 1;
  else split.adult += 1;
}

// ─────────────────────────────────────────────────────────────────────────────
// How many on each day
// ─────────────────────────────────────────────────────────────────────────────

export interface DayPurchase {
  priceItemId: string;
  label: string;
  headCount: number;
}

export interface DayAttendance {
  dayId: string;
  dayLabel: string;
  people: AgeSplit;
  /**
   * What the day's attendees bought that covers it, most-bought first. More
   * than one entry is the whole-day / half-day answer, when the price list
   * sells more than one way in. See the note at the top of this file.
   */
  purchases: DayPurchase[];
}

export function dayAttendance(
  registrations: readonly DashboardRegistration[],
  days: readonly { id: string; label: string }[],
  priceItems: readonly PriceItem[],
  cutoff: number | null
): DayAttendance[] {
  const itemById = new Map(priceItems.map((i) => [i.id, i]));

  return days.map((day) => {
    const people = emptySplit();
    const purchases = new Map<string, { label: string; heads: Set<string> }>();

    for (const r of registrations) {
      if (!r.dayIds?.includes(day.id)) continue;
      addToSplit(people, r.age, cutoff);

      for (const line of r.lineItems ?? []) {
        const item = itemById.get(line.priceItemId);
        // Only the things that *are* the day — a lunch also carries `dayIds`
        // and is not a way of attending it.
        if (!item || (item.kind !== "event-day" && item.kind !== "bundle")) continue;
        if (!item.dayIds.includes(day.id)) continue;
        const entry = purchases.get(item.id) ?? { label: item.label, heads: new Set<string>() };
        entry.heads.add(r.id);
        purchases.set(item.id, entry);
      }
    }

    return {
      dayId: day.id,
      dayLabel: day.label,
      people,
      purchases: [...purchases.entries()]
        .map(([priceItemId, entry]) => ({
          priceItemId,
          label: entry.label,
          headCount: entry.heads.size,
        }))
        .sort((a, b) => b.headCount - a.headCount || a.label.localeCompare(b.label)),
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Referees and helpers
// ─────────────────────────────────────────────────────────────────────────────

export interface ShinpanCounts {
  /** `derivesShinpan` — the bar, plus anybody marked shinpan-only above the floor. */
  eligible: number;
  /** Registered and present, not competing, refereeing. */
  shinpanOnly: number;
  /** Registered and present, not competing, helping. */
  volunteerOnly: number;
  /** Competing *and* ticked "I can help" on the form. A different question. */
  offeredToHelp: number;
  /** `null` when no bar is set — see `derivesShinpan`, which then counts nobody. */
  minRankValue: number | null;
}

export function shinpanCounts(
  registrations: readonly DashboardRegistration[],
  minRankValue: number | null | undefined
): ShinpanCounts {
  let eligible = 0;
  let shinpanOnly = 0;
  let volunteerOnly = 0;
  let offeredToHelp = 0;

  for (const r of registrations) {
    if (derivesShinpan(r, minRankValue)) eligible += 1;
    const participation = participationOf(r);
    if (participation === "shinpan-only") shinpanOnly += 1;
    if (participation === "volunteer-only") volunteerOnly += 1;
    if (participation === "competing" && r.volunteerCanHelp) offeredToHelp += 1;
  }

  return { eligible, shinpanOnly, volunteerOnly, offeredToHelp, minRankValue: minRankValue ?? null };
}

// ─────────────────────────────────────────────────────────────────────────────
// Teams
// ─────────────────────────────────────────────────────────────────────────────

export interface TeamCounts {
  teamCount: number;
  /** On a team division and not yet on a team — the organizer's "extra". */
  unplaced: number;
  /** The subset who asked to be put on an open team. */
  lookingForTeam: number;
}

export function teamCounts(
  registrations: readonly DashboardRegistration[],
  teams: readonly DashboardTeam[]
): TeamCounts {
  let unplaced = 0;
  let lookingForTeam = 0;
  for (const r of registrations) {
    if (!isCompeting(r) || !r.teamDivisionId || r.teamId) continue;
    unplaced += 1;
    if (r.teamPreference === "looking-for-open-team") lookingForTeam += 1;
  }
  return { teamCount: teams.length, unplaced, lookingForTeam };
}

// ─────────────────────────────────────────────────────────────────────────────
// Per dojo
// ─────────────────────────────────────────────────────────────────────────────

export interface DojoDayCount extends AgeSplit {
  dayId: string;
}

export interface DojoBreakdown {
  dojoId: string;
  dojoLabel: string;
  entrantCount: number;
  /** Attending, per configured day. Sunday's total is everybody in the hall. */
  days: DojoDayCount[];
  /** Competing in an individual division. */
  individuals: AgeSplit;
  /** Competing in a team division, plus how those people are placed. */
  teamPlayers: AgeSplit;
  teams: TeamCounts;
  /** In the hall on the tournament day and not competing. */
  shinpanOnly: number;
  volunteerOnly: number;
  rosterConfirmed: boolean;
}

/**
 * One row per dojo with at least one live entrant.
 *
 * The team count is *teams this dojo is part of*, which is not the same as
 * teams it owns: `Team.dojoIds` carries every club in a mixed team, so
 * `CVW Mixed` counts for both CVW and FRK. That is deliberate — a rep
 * reading their own row wants to know how many teams their people are in, and
 * the alternative (crediting a mixed team to whoever contributed most) is a
 * rule nobody asked for and would have to be explained on the screen.
 */
export function dojoBreakdown(input: {
  registrations: readonly DashboardRegistration[];
  teams: readonly DashboardTeam[];
  days: readonly { id: string }[];
  dojoLabel: Map<string, string>;
  rosterConfirmed: ReadonlySet<string>;
  cutoff: number | null;
}): DojoBreakdown[] {
  const { registrations, teams, days, dojoLabel, rosterConfirmed, cutoff } = input;
  const rows = new Map<string, DojoBreakdown>();

  const row = (dojoId: string): DojoBreakdown => {
    let existing = rows.get(dojoId);
    if (!existing) {
      existing = {
        dojoId,
        dojoLabel: dojoLabel.get(dojoId) ?? dojoId,
        entrantCount: 0,
        days: days.map((d) => ({ dayId: d.id, ...emptySplit() })),
        individuals: emptySplit(),
        teamPlayers: emptySplit(),
        teams: { teamCount: 0, unplaced: 0, lookingForTeam: 0 },
        shinpanOnly: 0,
        volunteerOnly: 0,
        rosterConfirmed: rosterConfirmed.has(dojoId),
      };
      rows.set(dojoId, existing);
    }
    return existing;
  };

  for (const r of registrations) {
    const entry = row(r.dojoId);
    entry.entrantCount += 1;

    for (const day of entry.days) {
      if (r.dayIds?.includes(day.dayId)) addToSplit(day, r.age, cutoff);
    }

    const participation = participationOf(r);
    if (participation === "shinpan-only") entry.shinpanOnly += 1;
    if (participation === "volunteer-only") entry.volunteerOnly += 1;
    if (!isCompeting(r)) continue;

    if (r.individualDivisionId) addToSplit(entry.individuals, r.age, cutoff);
    if (r.teamDivisionId) {
      addToSplit(entry.teamPlayers, r.age, cutoff);
      if (!r.teamId) {
        entry.teams.unplaced += 1;
        if (r.teamPreference === "looking-for-open-team") entry.teams.lookingForTeam += 1;
      }
    }
  }

  for (const team of teams) {
    for (const dojoId of new Set(team.dojoIds)) {
      const entry = rows.get(dojoId);
      if (entry) entry.teams.teamCount += 1;
    }
  }

  return [...rows.values()].sort((a, b) => a.dojoLabel.localeCompare(b.dojoLabel));
}

// ─────────────────────────────────────────────────────────────────────────────
// Filtering to the people who are actually here
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cancelled and withdrawn entries are records, not people at the tournament —
 * the same line `isLive` draws everywhere a head count is asked for. Exported
 * so a caller filters once and every function above can assume it.
 */
export function livePeople<T extends { status: RegistrationStatus }>(
  registrations: readonly T[]
): T[] {
  return registrations.filter((r) => isLive(r.status));
}
