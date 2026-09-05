import "server-only";

import { tournamentRef } from "@/lib/config";
import {
  dayAttendance,
  dojoBreakdown,
  livePeople,
  shinpanCounts,
  teamCounts,
  youthCutoff,
  type DashboardRegistration,
  type DashboardTeam,
  type DayAttendance,
  type DojoBreakdown,
  type ShinpanCounts,
  type TeamCounts,
} from "@/lib/dashboard";
import { getDojos } from "@/lib/dojos";
import { mailSummary, type MailSummary } from "@/lib/mail";
import type { MealSummary } from "@/lib/meals";
import { getMealSummary, getOrganizerDinner, type OrganizerDinner } from "@/lib/meals-admin";
import { competingDivisionIds } from "@/lib/participation";
import { takings, type Takings } from "@/lib/pricing";
import { getAdminQueue } from "@/lib/registration-admin";
import { getAllRegistrations } from "@/lib/registration";
import { getAllDivisions, getPayments, getPricing, getSettings } from "@/lib/tournament";
import type { DivisionKind, Team } from "@/types";

/**
 * "Where does this tournament stand" — the question `/admin` could not answer.
 *
 * The setup checklist says what is *configured*; this says what has *happened*
 * — an organizer's own framing, and written for the numbers they said they
 * actually read.
 *
 * Nothing here is re-derived. Every figure comes from the function that
 * already answers it on some other screen — `takings()` for money, the pure
 * `lib/dashboard.ts` for every count, `getMealSummary()` for catering,
 * `getAdminQueue()` for what is waiting on somebody. A second copy of any of
 * these rules is a second place for it to quietly disagree with the original.
 *
 * **Money is now one figure and one only: what is in hand.** The organizer
 * asked for net large and collected underneath, and the per-dojo *billed*
 * column is gone entirely — it was the biggest number on the screen and the
 * least useful, since an unpaid cart counted in it and never counted in
 * `takings()`. Nobody was reading it and two people asked what it meant.
 */

export interface DivisionTally {
  id: string;
  name: string;
  count: number;
}

export interface DashboardMoney extends Takings {
  outstandingCents: number;
  refundPendingCents: number;
  refundedCents: number;
}

export interface DashboardQueue {
  flagCount: number;
  owedCount: number;
  refundPendingCount: number;
}

export interface DashboardSummary {
  entrantCount: number;
  divisions: Record<DivisionKind, DivisionTally[]>;
  teams: TeamCounts;
  shinpan: ShinpanCounts;
  days: DayAttendance[];
  dojos: {
    withEntrants: number;
    rosterConfirmed: number;
    rows: DojoBreakdown[];
  };
  /** `null` when no price item carries a youth rate — the split is then hidden. */
  youthCutoff: number | null;
  money: DashboardMoney;
  /** Head counts only on this screen. The money lives in one place, above. */
  meals: MealSummary | null;
  /** Sunday dinner is an RSVP, not a sale — see `getOrganizerDinner`. */
  organizerDinner: OrganizerDinner;
  mail: MailSummary;
  queue: DashboardQueue;
}

async function getTeamsForDashboard(year: string): Promise<DashboardTeam[]> {
  try {
    const snap = await tournamentRef(year).collection("teams").select("divisionId", "dojoIds", "members").get();
    return snap.docs.map((doc) => {
      const d = doc.data() as Partial<Team>;
      return {
        id: doc.id,
        divisionId: d.divisionId ?? "",
        dojoIds: d.dojoIds ?? [],
        memberCount: (d.members ?? []).length,
      };
    });
  } catch {
    return [];
  }
}

export async function getDashboardSummary(year: string): Promise<DashboardSummary> {
  const [
    { registrations },
    allDivisions,
    dojoRecords,
    teams,
    settings,
    pricing,
    payments,
    mealSummaryResult,
    organizerDinner,
    queue,
    mail,
  ] = await Promise.all([
    getAllRegistrations(year),
    getAllDivisions(year),
    getDojos(year),
    getTeamsForDashboard(year),
    getSettings(year),
    getPricing(year),
    getPayments(year),
    getMealSummary(year),
    getOrganizerDinner(year),
    getAdminQueue(year),
    mailSummary(year),
  ]);

  const live = livePeople(registrations);
  const people: DashboardRegistration[] = live.map((r) => ({
    id: r.id,
    dojoId: r.dojoId,
    status: r.status,
    ...(r.rank ? { rank: r.rank } : {}),
    ...(r.age ? { age: r.age } : {}),
    dayIds: r.dayIds ?? [],
    lineItems: r.lineItems ?? [],
    ...(r.participation ? { participation: r.participation } : {}),
    ...(r.individualDivisionId ? { individualDivisionId: r.individualDivisionId } : {}),
    ...(r.teamDivisionId ? { teamDivisionId: r.teamDivisionId } : {}),
    teamPreference: r.teamPreference,
    ...(r.teamId ? { teamId: r.teamId } : {}),
    ...(r.volunteer?.canHelp ? { volunteerCanHelp: true } : {}),
  }));

  const divisionCounts = new Map<string, number>();
  for (const registration of live) {
    for (const id of competingDivisionIds(registration)) {
      divisionCounts.set(id, (divisionCounts.get(id) ?? 0) + 1);
    }
  }

  const divisionTallies: Record<DivisionKind, DivisionTally[]> = { individual: [], team: [] };
  for (const division of allDivisions) {
    if (division.status !== "active") continue;
    divisionTallies[division.kind].push({
      id: division.id,
      name: division.shortName ?? division.name,
      count: divisionCounts.get(division.id) ?? 0,
    });
  }

  const priceItems = pricing?.items ?? [];
  const cutoff = youthCutoff(priceItems);
  const days = (settings?.days ?? []).map((d) => ({ id: d.id, label: d.label }));

  const dojoRows = dojoBreakdown({
    registrations: people,
    teams,
    days,
    dojoLabel: new Map(dojoRecords.map((d) => [d.id, d.abbrev || d.name])),
    rosterConfirmed: new Set(dojoRecords.filter((d) => d.rosterConfirmedAt).map((d) => d.id)),
    cutoff,
  });

  const collected = takings(payments, pricing?.paymentFeeEstimate);

  return {
    entrantCount: live.length,
    divisions: divisionTallies,
    teams: teamCounts(people, teams),
    shinpan: shinpanCounts(people, settings?.shinpanMinRankValue),
    days: dayAttendance(people, days, priceItems, cutoff),
    dojos: {
      withEntrants: dojoRows.length,
      rosterConfirmed: dojoRows.filter((d) => d.rosterConfirmed).length,
      rows: dojoRows,
    },
    youthCutoff: cutoff,
    money: {
      ...collected,
      outstandingCents: queue.owed.reduce((sum, c) => sum + c.amountCents, 0),
      refundPendingCents: queue.money.refundPendingCents,
      refundedCents: queue.money.refundedCents,
    },
    meals: mealSummaryResult,
    organizerDinner,
    mail,
    queue: {
      flagCount: queue.flags.length,
      owedCount: queue.owed.length,
      refundPendingCount: queue.refunds.length,
    },
  };
}
