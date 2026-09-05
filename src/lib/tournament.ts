import "server-only";

import { tournamentRef } from "@/lib/config";
import { sortDivisions } from "@/lib/divisions";
import {
  competingDivisionIds,
  competingIndividualDivisionId,
  derivesShinpan,
  isLive,
  LIVE_REGISTRATION_STATUSES,
} from "@/lib/participation";
import type {
  AgeAnswer,
  Cart,
  Division,
  Gender,
  Official,
  Pricing,
  Rank,
  Registration,
  RegistrationStatus,
  Team,
  TournamentSchedule,
  TournamentSettings,
} from "@/types";

/**
 * Reads of the year-scoped configuration.
 *
 * Each returns null / an empty list rather than throwing when Firestore is
 * unreachable or the year has not been seeded. Public pages are the first
 * thing a visitor sees, and a stack trace is a worse answer than "details to
 * be announced".
 */

export async function getSettings(year: string): Promise<TournamentSettings | null> {
  try {
    const snap = await tournamentRef(year).collection("meta").doc("settings").get();
    return snap.exists ? (snap.data() as TournamentSettings) : null;
  } catch {
    return null;
  }
}

export async function getPricing(year: string): Promise<Pricing | null> {
  try {
    const snap = await tournamentRef(year).collection("meta").doc("pricing").get();
    return snap.exists ? (snap.data() as Pricing) : null;
  } catch {
    return null;
  }
}

/**
 * The day's running order, or null before anybody has laid one out.
 *
 * Null rather than an empty schedule so the screen can tell "not set up yet"
 * from "set up as an empty day", and so the projection is never run against a
 * grid nobody has written.
 */
export async function getSchedule(year: string): Promise<TournamentSchedule | null> {
  try {
    const snap = await tournamentRef(year).collection("meta").doc("schedule").get();
    return snap.exists ? (snap.data() as TournamentSchedule) : null;
  } catch {
    return null;
  }
}

/**
 * How many of each division's entrants are also the hall's referees.
 *
 * The constraint nobody writes down: the people qualified to referee are the
 * same people entered in the senior and high-grade divisions. Two of those
 * running at once leaves the courts beside them without a panel.
 *
 * Counted here rather than on the schedule screen because it is one narrow
 * read — division, rank, status and participation — over the registrations, and
 * the screen has no business loading the roster to draw a grid.
 *
 * Who counts as a referee is `derivesShinpan`, the same predicate the shinpan
 * board derives its list from. It has to be: the schedule warns when the hall is
 * short, and a hall that is short by this file's reckoning and staffed by the
 * board's would produce a warning nobody could act on. Somebody marked
 * volunteer-only is not available however senior, and somebody marked
 * shinpan-only is available whatever the bar says.
 */
export async function getShinpanLoad(
  year: string,
  minRankValue: number
): Promise<{ available: number; byDivision: Record<string, number> }> {
  try {
    const snap = await tournamentRef(year)
      .collection("registrations")
      .select("individualDivisionId", "teamDivisionId", "rank", "status", "participation")
      .get();

    const byDivision: Record<string, number> = {};
    let available = 0;

    for (const doc of snap.docs) {
      const data = doc.data() as Partial<Registration>;
      if (!derivesShinpan(data, minRankValue)) continue;

      available += 1;
      // Their individual division only: somebody fighting a team match is not
      // refereeing either, but the team divisions run alone at the end of the
      // day and have nothing to conflict with. Empty for anybody not competing,
      // which is exactly what makes a shinpan-only referee free all day.
      const individual = competingIndividualDivisionId(data);
      if (individual) byDivision[individual] = (byDivision[individual] ?? 0) + 1;
    }

    return { available, byDivision };
  } catch {
    return { available: 0, byDivision: {} };
  }
}

export async function getDivisions(year: string): Promise<Division[]> {
  try {
    const snap = await tournamentRef(year).collection("divisions").get();
    const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Division);
    return sortDivisions(all.filter((d) => d.status === "active"));
  } catch {
    return [];
  }
}

/** Including cancelled and merged ones — the admin editor has to show those. */
export async function getAllDivisions(year: string): Promise<Division[]> {
  try {
    const snap = await tournamentRef(year).collection("divisions").get();
    return sortDivisions(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Division));
  } catch {
    return [];
  }
}

/**
 * Every payment taken this year, for reckoning what the tournament actually
 * received.
 *
 * Only the three fields the arithmetic needs. Fee is per *transaction* — the
 * flat component is charged once per cart — so this returns the payments
 * individually rather than a sum somebody would have to un-sum.
 */
export async function getPayments(
  year: string
): Promise<{ amountCents: number; feeCents?: number; feeEstimated?: boolean }[]> {
  try {
    const snap = await tournamentRef(year)
      .collection("carts")
      .where("status", "==", "paid")
      .select("payment")
      .get();

    return snap.docs.map((doc) => {
      const p = (doc.data() as Partial<Cart>).payment;
      return {
        amountCents: p?.amountCents ?? 0,
        ...(p?.feeCents != null ? { feeCents: p.feeCents } : {}),
        ...(p?.feeEstimated != null ? { feeEstimated: p.feeEstimated } : {}),
      };
    });
  } catch {
    return [];
  }
}

export async function getOfficials(year: string): Promise<Official[]> {
  try {
    const snap = await tournamentRef(year).collection("officials").get();
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Official)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** How many have entered each division so far. Keyed by division id. */
export interface DivisionCount {
  /** Registrations naming this division. Individuals, or team members. */
  entrants: number;
  /** Teams formed in this division. Zero for individual divisions. */
  teams: number;
}

/**
 * A registration is only "in" a division if it is still live.
 *
 * Re-exported from `lib/participation.ts`, where it is defined so that the pure
 * predicates and `npm run verify` can use it. Dozens of callers import it from
 * here; the two must never be separate lists.
 */
export { LIVE_REGISTRATION_STATUSES };

/** Just enough of a registration to move it somewhere else. */
export interface RosterEntrant {
  registrationId: string;
  name: string;
  dojoId: string;
  rank: Rank;
  age?: AgeAnswer;
  gender?: Gender;
  status: RegistrationStatus;
  /** The team they are on, when they are on one. */
  teamId?: string;
}

export interface RosterTeam {
  id: string;
  name: string;
  dojoIds: string[];
  memberCount: number;
}

/**
 * Entry counts per division.
 *
 * One query for the year's registrations rather than two aggregations per
 * division: sixteen divisions meant thirty-two round trips to produce sixteen
 * small numbers, and an aggregate cannot exclude a withdrawn entry without a
 * composite index anyway. `.select()` keeps the payload to the handful of
 * fields needed — the admin divisions screen has no business pulling two
 * hundred people's home addresses and signed waivers to print a heading.
 *
 * `entrants` counts registrations that named the division. For a team division
 * that is people who said they want to enter it — deliberately not the same as
 * `teams`, because in March most of them have not been put on a team yet,
 * and "0 teams" next to twenty willing competitors is the single most useful
 * thing this screen can say.
 */
export async function getDivisionCounts(
  year: string,
  divisions: Division[]
): Promise<Record<string, DivisionCount>> {
  const counts: Record<string, DivisionCount> = Object.fromEntries(
    divisions.map((d) => [d.id, { entrants: 0, teams: 0 }])
  );

  try {
    const root = tournamentRef(year);
    const [registrations, teams] = await Promise.all([
      root
        .collection("registrations")
        .select("individualDivisionId", "teamDivisionId", "status", "participation")
        .get(),
      root.collection("teams").select("divisionId").get(),
    ]);

    for (const doc of registrations.docs) {
      const data = doc.data() as Partial<Registration>;
      if (!isLive(data.status)) continue;
      // Not `data.individualDivisionId` directly: a referee who is not competing
      // must not be counted in the division they came out of. The desk clears
      // those ids, so this is the second lock rather than the first.
      for (const id of competingDivisionIds(data)) {
        if (counts[id]) counts[id].entrants += 1;
      }
    }

    for (const doc of teams.docs) {
      const id = (doc.data() as Partial<Team>).divisionId;
      if (id && counts[id]) counts[id].teams += 1;
    }

    return counts;
  } catch {
    // Before any registration exists the collections do not either. Zeroes are
    // the honest answer and the page still renders.
    return counts;
  }
}

/**
 * Who is actually in a division, for the screen that moves them out of it.
 *
 * Loaded on demand rather than with the page: this is the only place names
 * are needed, and there is no reason for two hundred of them to cross the wire
 * every time somebody opens Divisions to check a match time.
 */
export async function getDivisionRoster(
  year: string,
  division: Division
): Promise<{ entrants: RosterEntrant[]; teams: RosterTeam[] }> {
  const root = tournamentRef(year);
  const field = division.kind === "team" ? "teamDivisionId" : "individualDivisionId";

  try {
    const [registrations, teams] = await Promise.all([
      root
        .collection("registrations")
        .where(field, "==", division.id)
        .select("firstName", "lastName", "dojoId", "rank", "age", "gender", "status", "teamId")
        .get(),
      division.kind === "team"
        ? root.collection("teams").where("divisionId", "==", division.id).get()
        : null,
    ]);

    const entrants: RosterEntrant[] = registrations.docs
      .map((doc) => {
        const d = doc.data() as Partial<Registration>;
        return {
          registrationId: doc.id,
          name: [d.firstName, d.lastName].filter(Boolean).join(" ") || "(no name)",
          dojoId: d.dojoId ?? "",
          rank: d.rank ?? { grade: "none" },
          ...(d.age ? { age: d.age } : {}),
          ...(d.gender ? { gender: d.gender } : {}),
          status: (d.status ?? "draft") as RegistrationStatus,
          ...(d.teamId ? { teamId: d.teamId } : {}),
        };
      })
      .filter((e) => isLive(e.status))
      .sort((a, b) => a.name.localeCompare(b.name));

    const rosterTeams: RosterTeam[] = (teams?.docs ?? [])
      .map((doc) => {
        const t = doc.data() as Team;
        return {
          id: doc.id,
          name: t.name,
          dojoIds: t.dojoIds ?? [],
          memberCount: t.members?.length ?? 0,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return { entrants, teams: rosterTeams };
  } catch {
    return { entrants: [], teams: [] };
  }
}
