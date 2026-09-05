import "server-only";

import { tournamentRef } from "@/lib/config";
import { ADULT_TEAM_CAP, teamCap, youthTeamBand } from "@/lib/divisions";
import { requireDojo, type PortalResult } from "@/lib/dojo-portal-guard";
import {
  ADULT_TEAM_MIN,
  planTeamDivision,
  repOwnsTeam,
  teamMin,
  type TeamPlan,
} from "@/lib/dojo-teams";
import { collectDojoChanges, type DojoChange } from "@/lib/dojo-changes";
import { needsWaiver } from "@/lib/dojo-entry";
import { formatRank } from "@/lib/ranks";
import { isRehearsalYear } from "@/lib/rehearsal";
import { aggregateMeals, sitsAtSenseiTable, type MealSummary } from "@/lib/meals";
import { listYears } from "@/lib/system-admin";
import { compareByName } from "@/lib/roster-sort";
import { getAllDivisions, getPricing, LIVE_REGISTRATION_STATUSES } from "@/lib/tournament";
import { RANK_VALUE } from "@/types";
import type {
  AuditLogEntry,
  Dojo,
  DojoContact,
  Registration,
  RegistrationFlag,
  Team,
  TeamPosition,
  TeamPreference,
} from "@/types";

/**
 * What a dojo rep may read.
 *
 * The writes are in `dojo-portal-writes.ts` and the two guards both sides call
 * are in `dojo-portal-guard.ts`. One rule spans all three and is the whole
 * security model of this surface: **every function re-derives the dojo from the
 * session, and none accepts a dojo id from the caller.** It survived
 * unchanged even though everything underneath it moved — a rep is now
 * identified by a verified email address appearing in the dojo's `contacts`
 * (see `dojo-session.ts`), where before the emailed link was the credential.
 * Adding a `dojoId` parameter to any of these would quietly turn the portal
 * into a way to read every dojo.
 *
 * What a rep may *see* is everything about their own club's entrants except
 * money: whether somebody has paid, never what anything costs.
 */

/** One meal, resolved to what a rep reads rather than what Firestore stores. */
export interface PortalMealChoice {
  priceItemId: string;
  itemLabel: string;
  optionId?: string;
  optionLabel?: string;
  quantity: number;
}

export interface PortalEntrant {
  registrationId: string;
  name: string;
  /**
   * Carried apart from `name`, which is composed, purely so the roster can
   * sort on surname — an organizer's report was that it did not.
   *
   * Sent rather than parsed back out of `name`. Splitting a composed string on
   * whitespace guesses, and it guesses worst on the names this tournament is
   * mostly made of: a two-part surname, a middle name and a Japanese name given
   * family-first are three different answers to "which word is the surname" and
   * the string cannot tell them apart. Firestore has both fields; use them.
   */
  lastName: string;
  firstName: string;
  rank: string;
  /**
   * `RANK_VALUE` for the grade — 8 Dan is 8, 1 Kyu is -1, no rank is -8.
   *
   * `rank` above is a display string ("Renshi 6 Dan"), and ordering on it puts
   * 3 Kyu above 3 Dan and files every Renshi under R. See `lib/roster-sort.ts`.
   */
  rankValue: number;
  age: string;
  dayLabels: string[];
  /**
   * "Fri", "Sat", "Sun" — the same days, short enough for a five-column table.
   *
   * The roster's Days cell was rendering "Friday, Saturday, Sunday" in 14% of
   * the width. The full labels stay for the lunch list, where there is one per
   * heading and the room for it.
   */
  dayShortLabels: string[];
  individualDivision?: string;
  teamDivision?: string;
  teamDivisionId?: string;
  teamPreference: TeamPreference;
  teamId?: string;
  teamName?: string;
  /**
   * Their team includes another club, so it is the organizers' to change.
   * Composite teams are how an organizer places everybody who cannot field five —
   * `AKC / BAY`, `Mixed A` — and a rep pulling somebody out of one would break
   * a team they cannot see the rest of.
   */
  teamShared: boolean;
  paid: boolean;
  /**
   * Nobody has signed their waiver yet.
   *
   * Only ever true for somebody the club entered on an event that has each
   * person sign for themselves — see `dojoEntryWaiver`. It is on the rep's
   * roster because the rep is who can actually chase it: they know these people
   * and see them at practice, where the organizers know an address that has not
   * replied to an email.
   *
   * A *fact about the entry*, not money and not a permission. The boundary this
   * file draws — a rep sees whether somebody is paid, never what anything costs
   * — is untouched by it.
   */
  waiverOutstanding: boolean;
  isMinor: boolean;
  /**
   * Which position they fight, when somebody has said.
   *
   * Set from the planner by a rep, or on the day by a court table, and it is
   * the same field either way: the planner is a head start and never an
   * authority. Absent almost always, and every reader falls back to the bare
   * position label.
   */
  position?: TeamPosition;
  /**
   * Their food is counted at the sensei table rather than in their dojo's block.
   *
   * `MealSummary` has always split `byDay` from `senseiTable`, and the rep's
   * handout list never said which of their own people were in the other bucket
   * — so somebody carrying lunch to their club's table goes looking for a
   * sensei who is sitting somewhere else. 7 Dan and above by default, with an
   * organizer's override; `sitsAtSenseiTable` is the one statement of it.
   */
  atSenseiTable: boolean;
  openFlags: RegistrationFlag[];
  meals: PortalMealChoice[];
}

/** One of this dojo's own teams, as a rep needs to choose between them. */
export interface PortalTeam {
  id: string;
  name: string;
  divisionId: string;
  divisionName: string;
  /**
   * "Junior" or "Senior" for a youth division, null for an adult one — the
   * organizer's *"for teams if kids note jr or sr; adult leave as is"*. A club with a
   * team in both youth divisions has two teams the naming rule calls `AKC A`.
   */
  youthBand: "Junior" | "Senior" | null;
  memberCount: number;
  /** Five for adults, three for youth. One rule, in `lib/divisions.ts`. */
  cap: number;
  /** Includes another club. Shown, never offered. */
  shared: boolean;
  /**
   * This rep may rename, fill or delete it — `repOwnsTeam`.
   *
   * Not the negation of `shared`: an *empty* team is on nobody's `dojoIds`, so
   * an organizer's empty team and this dojo's own empty team look identical
   * until you ask who made it. The server asks the same function again before
   * every write; this is what the screen draws buttons from.
   */
  editable: boolean;
}

/*
 * Who is on a team is deliberately **not** a field here.
 *
 * Every entrant already carries their own `teamId`, so the screen reads
 * membership by asking which of *its own dojo's* people point at a team — which
 * is the only membership a rep may be shown anyway, and which stays correct
 * through an optimistic move without anything having to keep two lists in step.
 * A `members` array here would be that second list, and the first thing it would
 * do is disagree with the row the rep just changed.
 */

/**
 * A team division this dojo has somebody in, and what a team in it holds.
 *
 * The list a rep starts a team from. Only divisions their own people entered,
 * because a team in any other one would be refused by the same check
 * `setTeamChoice` and `saveTeams` both make — and offering it would be offering
 * a mistake that is invisible once written.
 */
export interface PortalTeamDivision {
  id: string;
  name: string;
  /** Five for adults, three for youth. `lib/divisions.ts`. */
  cap: number;
  /** Three for adults, two for youth — what a team may not go below. */
  min: number;
  youthBand: "Junior" | "Senior" | null;
  /** How many of this dojo's people entered it. */
  entered: number;
  /** Of those, wanting one of this dojo's own teams. */
  onDojoTeams: number;
  /** Of those, for the organizers to place with other clubs. */
  lookingForOpen: number;
  /** Already on a composite the organizers built. Never part of the arithmetic. */
  onSharedTeam: number;
}

export interface PortalView {
  dojo: Dojo;
  year: string;
  entrants: PortalEntrant[];
  /** This dojo's teams in the divisions its people entered. */
  teams: PortalTeam[];
  /** The divisions those teams may be started in. */
  teamDivisions: PortalTeamDivision[];
  /** Whether each of them adds up, and what to say when it does not. */
  teamPlans: TeamPlan[];
  /**
   * Started registering and never paid, so they are **not** on the roster.
   *
   * Named rather than counted. "1 incomplete registration" tells a rep
   * nothing they can do; a name lets them mention it at practice. Nothing here
   * is actionable in the portal and the screen says so.
   */
  startedNotPaid: { registrationId: string; name: string; startedAt: string }[];
  /** Drops, additions, and day or meal moves. Newest first. */
  changes: DojoChange[];
  /** Who is signed in, and every contact who may open this roster. */
  contact: { name: string; email: string };
  contacts: DojoContact[];
  confirmedAt?: string;
  confirmedBy?: string;
  confirmedByName?: string;
  /**
   * This dojo's own meal totals — head count and portion count per item and
   * option, by day. Built by handing `aggregateMeals` (pure
   * function, `lib/meals.ts`) only *this dojo's* registrations, so it is not a
   * slice of a tournament-wide read: the query never touches another dojo's
   * data, matching the security model the rest of this file states.
   *
   * Never carries `revenueCents` to the screen. A rep can see whether someone
   * is paid, never what anything costs — the same boundary `PortalEntrant.paid`
   * already draws — so the UI must not read that field even though the type
   * technically has it.
   */
  mealSummary: MealSummary;
}

export async function getPortalView(): Promise<PortalResult<PortalView>> {
  const guard = await requireDojo();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const root = tournamentRef(year);

  const dojoSnap = await root.collection("dojos").doc(dojoId).get();
  if (!dojoSnap.exists) return { ok: false, error: "That dojo is no longer on file." };
  const dojo = { id: dojoSnap.id, ...dojoSnap.data() } as Dojo;

  const [divisions, registrationSnap, teamSnap, settingsSnap, pricing] = await Promise.all([
    getAllDivisions(year),
    root.collection("registrations").where("dojoId", "==", dojoId).get(),
    root.collection("teams").get(),
    root.collection("meta").doc("settings").get(),
    getPricing(year),
  ]);

  const divisionById = new Map(divisions.map((d) => [d.id, d]));
  const divisionName = new Map(divisions.map((d) => [d.id, d.name]));
  const allTeams = teamSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Team);
  const teamById = new Map(allTeams.map((t) => [t.id, t]));
  const teamName = new Map(allTeams.map((t) => [t.id, t.name ?? ""]));
  /**
   * Everybody's position, from whichever team holds them.
   *
   * Built across every team rather than looked up per entrant, because a
   * registration does not record its own position: `TeamMember.position` lives
   * on the team, and a person is on at most one.
   */
  const positionOf = new Map<string, TeamPosition>();
  for (const team of allTeams) {
    for (const member of team.members ?? []) {
      if (member.position) positionOf.set(member.registrationId, member.position);
    }
  }
  /** True when anybody from another club is on it — see `PortalEntrant.teamShared`. */
  const isShared = (team: Team) => (team.dojoIds ?? []).some((id) => id !== dojoId);
  const days = ((settingsSnap.data()?.days ?? []) as { id: string; label: string }[]).map((d) => ({
    id: d.id,
    label: d.label.split("—")[0].trim() || d.label,
  }));
  const dayName = new Map(days.map((d) => [d.id, d.label]));

  // Active meal items only — an inactive one is never sold and has nothing
  // for a rep to hand out. Same filter `/admin/meals` uses.
  const mealItems = (pricing?.items ?? []).filter((i) => i.kind === "meal" && i.active);
  const mealItemById = new Map(mealItems.map((i) => [i.id, i]));

  const all = registrationSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Registration);

  /**
   * **Confirmed only.**
   *
   * The roster used to show every live status, so a `draft` or an
   * `awaiting-payment` sat among the entries with a "Not yet paid" badge.
   * Registration is pay-upfront: an unpaid entry is an abandoned checkout
   * rather than a person coming to a tournament, and putting one on the roster
   * asks a rep to check a division for somebody who is not entered.
   *
   * They are not simply dropped — `startedNotPaid` below names them, because a
   * rep who knows Tanaka signed up and cannot find him has to be told why.
   */
  const live = all.filter((r) => r.status === "confirmed");

  const startedNotPaid = all
    .filter((r) => LIVE_REGISTRATION_STATUSES.includes(r.status) && r.status !== "confirmed")
    .map((r) => ({
      registrationId: r.id,
      name: `${r.firstName} ${r.lastName}`.trim() || "(no name)",
      startedAt: r.createdAt,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const entrants = live
    .map<PortalEntrant>((r) => ({
      registrationId: r.id,
      name: `${r.firstName} ${r.lastName}`.trim() || "(no name)",
      lastName: r.lastName ?? "",
      firstName: r.firstName ?? "",
      // `formatRank`, not a join of the raw fields. `rank.grade` is an id —
      // this column has been printing "5-dan" and "Renshi 6-dan" since the
      // portal was written, where every other screen in the app says "5 Dan"
      // through the helper that exists for it. Found 2026-08-23 while making
      // the column sortable.
      rank: formatRank(r.rank),
      rankValue: RANK_VALUE[r.rank.grade] ?? RANK_VALUE.none,
      age: r.age.label,
      dayLabels: r.dayIds.map((id) => dayName.get(id) ?? id),
      // First word, first three letters: "Friday" and "Friday — Seminar" both
      // give "Fri", so a label somebody rewrites in settings still abbreviates.
      dayShortLabels: r.dayIds.map((id) => (dayName.get(id) ?? id).trim().slice(0, 3)),
      ...(r.individualDivisionId
        ? { individualDivision: divisionName.get(r.individualDivisionId) ?? r.individualDivisionId }
        : {}),
      ...(r.teamDivisionId
        ? {
            teamDivision: divisionName.get(r.teamDivisionId) ?? r.teamDivisionId,
            teamDivisionId: r.teamDivisionId,
          }
        : {}),
      teamPreference: r.teamPreference,
      ...(r.teamId ? { teamId: r.teamId } : {}),
      ...(r.teamId && teamName.get(r.teamId) ? { teamName: teamName.get(r.teamId)! } : {}),
      teamShared: Boolean(r.teamId && teamById.get(r.teamId) && isShared(teamById.get(r.teamId)!)),
      ...(positionOf.get(r.id) ? { position: positionOf.get(r.id)! } : {}),
      paid: r.status === "confirmed",
      waiverOutstanding: needsWaiver(r),
      isMinor: r.isMinor,
      atSenseiTable: sitsAtSenseiTable(r),
      openFlags: (r.flags ?? []).filter((f) => !f.resolvedAt),
      meals: (r.meals ?? []).map<PortalMealChoice>((m) => {
        const item = mealItemById.get(m.priceItemId);
        const option = item?.options?.find((o) => o.id === m.optionId);
        return {
          priceItemId: m.priceItemId,
          itemLabel: item?.label ?? m.priceItemId,
          ...(m.optionId ? { optionId: m.optionId } : {}),
          ...(option ? { optionLabel: option.label } : {}),
          quantity: m.quantity,
        };
      }),
    }))
    // Surname order, the same `roster-sort.ts` the screen defaults to, so the
    // first paint is not a different order from the one a click produces.
    .sort(compareByName);

  /**
   * This dojo's meal totals, from the same registrations already loaded above
   * — never a tournament-wide read. `aggregateMeals` filters to live statuses
   * itself, so `live` (unfiltered by anything else) is the right input.
   *
   * **`atSenseiTable` is deliberately not supplied here**, so the portal's
   * `byDojo` holds everybody including the club's own sensei. The sensei-table
   * split is a *catering* arrangement — which sheet the caterer orders against
   * and which table the box is carried to — and this screen answers a
   * different question: a rep checking their roster wants every one of their
   * people accounted for. The screen reads `byDay`, which is whole on the
   * organizer's side too.
   */
  const mealSummary = aggregateMeals({
    registrations: live.map((r) => ({
      id: r.id,
      dojoId: r.dojoId,
      status: r.status,
      meals: r.meals ?? [],
      lineItems: r.lineItems ?? [],
    })),
    mealItems,
    days,
    dojoLabel: new Map([[dojoId, dojo.abbrev || dojo.name]]),
  });

  /**
   * The teams a rep may choose between, which is a narrower set than "teams".
   *
   * Only teams **this dojo is on**, and only in divisions its own people
   * entered. A team is listed even when another club is on it — a rep should be
   * able to see that Kenji is on `AKC / BAY` rather than find him missing — but
   * `shared` is what stops it being offered as a destination. Which club a team
   * belongs to is read off `dojoIds`, the field `lib/teams.ts` derives from
   * membership rather than asking anybody for, so it cannot drift from who is
   * actually on it.
   */
  const teamDivisionIds = new Set(entrants.map((e) => e.teamDivisionId).filter(Boolean));
  const teams = allTeams
    .filter(
      (t) =>
        teamDivisionIds.has(t.divisionId) &&
        // Either somebody of theirs is standing on it, or they made it and
        // nobody is standing on it yet. The second half is without
        // it a rep creates a team and the screen does not show it back.
        ((t.dojoIds ?? []).includes(dojoId) || repOwnsTeam(t, dojoId))
    )
    .map<PortalTeam>((t) => {
      const division = divisionById.get(t.divisionId);
      return {
        id: t.id,
        name: t.name,
        divisionId: t.divisionId,
        divisionName: division?.name ?? t.divisionId,
        youthBand: division ? youthTeamBand(division) : null,
        memberCount: (t.members ?? []).length,
        cap: division ? teamCap(division) : 5,
        shared: isShared(t),
        editable: repOwnsTeam(t, dojoId),
      };
    })
    .sort((a, b) => a.divisionName.localeCompare(b.divisionName) || a.name.localeCompare(b.name));

  /**
   * The team divisions this dojo is in, counted from its own entrants.
   *
   * Built from `entrants` rather than from the divisions collection, so a
   * division nobody here entered never appears — the same narrowing `teams`
   * above does, for the same reason.
   */
  const teamDivisions = [...teamDivisionIds]
    .map<PortalTeamDivision>((id) => {
      const division = divisionById.get(id!);
      const mine = entrants.filter((e) => e.teamDivisionId === id);
      return {
        id: id!,
        name: division?.name ?? id!,
        cap: division ? teamCap(division) : ADULT_TEAM_CAP,
        min: division ? teamMin(division) : ADULT_TEAM_MIN,
        youthBand: division ? youthTeamBand(division) : null,
        entered: mine.length,
        /**
         * Counted from what each person wants, not from team membership.
         *
         * The organizers hold how many teams a dojo enters and never who is
         * on them, so `teamPreference` is the whole of the input. Somebody the
         * planner has put on a team still counts here through their preference
         * — `setTeamChoice` sets `own-dojo` whenever it places anybody — which
         * is what keeps the planner optional rather than load-bearing.
         */
        /**
         * **Not counting anybody the organizers already placed.**
         *
         * `teamShared` means they stand on a composite — `AKC/BAY`, `Mix A` —
         * assembled across clubs. Their `teamPreference` still reads `own-dojo`
         * (that is what 66 of the imported rows say), but it is no longer a
         * request: the organizers settled it, and `TeamSelect` shows a lock
         * rather than a control because a rep may not pull somebody out of a
         * team they can see only half of.
         *
         * Counting them was a **dead-end block**, found 2026-08-24 by surveying
         * the real data before an organizer tested against it. A club with one
         * person on a composite was told "you have 1 person on your own teams
         * and a team needs at least 3" and offered two ways out it could not
         * take — there was nobody to add, and the person's control was locked.
         * Nineteen of the year's forty-one dojo/division blocks were in that
         * state.
         */
        onDojoTeams: mine.filter((e) => e.teamPreference === "own-dojo" && !e.teamShared).length,
        lookingForOpen: mine.filter((e) => e.teamPreference === "looking-for-open-team").length,
        /** Placed by the organizers on a composite. Stated, never counted. */
        onSharedTeam: mine.filter((e) => e.teamShared).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  /**
   * One plan per team division, decided on the server.
   *
   * The screen renders these and does not compute them. `confirmRoster` asks
   * the same function before it writes, so the sentence a rep reads and the
   * refusal they hit cannot disagree — which they would within a week if the
   * arithmetic lived in the component.
   */
  /**
   * What has moved.
   *
   * Drops and additions come from the registrations already in hand and cost
   * nothing. Day and meal changes need `auditLog`, and that read is
   * **deliberately bounded**: `target` is a path per registration, so asking for
   * this dojo's entries means an `in` query over up to thirty-four ids, which
   * Firestore caps at thirty. A recent slice filtered in memory is one read
   * whatever the club's size.
   *
   * The cost is honest and worth writing down: a day change older than the last
   * two hundred log entries for the whole tournament will not appear. Drops and
   * additions have no such limit — they are read from the registration itself —
   * and those are the ones the organizer asked for. If this bites, the fix is a
   * `dojoId` on the audit entry rather than a bigger slice.
   */
  let auditSlice: AuditLogEntry[] = [];
  try {
    const auditSnap = await root
      .collection("auditLog")
      .orderBy("createdAt", "desc")
      .limit(200)
      .get();
    auditSlice = auditSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogEntry);
  } catch {
    // A missing index or an unreachable collection must not take the roster
    // down with it — the changes list is a supplement, and the roster is the
    // page. Drops and additions still appear.
    auditSlice = [];
  }

  const changes = collectDojoChanges({
    registrations: all,
    audit: auditSlice,
    ...(dojo.rosterConfirmedAt ? { confirmedAt: dojo.rosterConfirmedAt } : {}),
  });

  const teamPlans = teamDivisions.map((d) =>
    planTeamDivision({
      divisionId: d.id,
      divisionName: d.name,
      cap: d.cap,
      min: d.min,
      entered: d.entered,
      onDojoTeams: d.onDojoTeams,
      lookingForOpen: d.lookingForOpen,
      onSharedTeam: d.onSharedTeam,
      ...(dojo.teamCounts?.[d.id] != null ? { declared: dojo.teamCounts[d.id] } : {}),
    })
  );

  return {
    ok: true,
    value: {
      dojo,
      year,
      entrants,
      teams,
      teamDivisions,
      teamPlans,
      startedNotPaid,
      changes,
      contact: { name: contactName, email },
      contacts: dojo.contacts ?? [],
      ...(dojo.rosterConfirmedAt ? { confirmedAt: dojo.rosterConfirmedAt } : {}),
      ...(dojo.rosterConfirmedBy ? { confirmedBy: dojo.rosterConfirmedBy } : {}),
      ...(dojo.rosterConfirmedByName ? { confirmedByName: dojo.rosterConfirmedByName } : {}),
      mealSummary,
    },
  };
}

/** One placing from a past year, for this dojo alone. */
export interface PastPlacement {
  place: 1 | 2 | 3;
  name: string;
  divisionName: string;
}

export interface PastRosterPerson {
  name: string;
  lastName: string;
  firstName: string;
  rank: string;
  division?: string;
  teamDivision?: string;
}

export interface PastRosterYear {
  year: string;
  /** Who this dojo entered that year, surname order. Empty years are omitted. */
  people: PastRosterPerson[];
}

const dojoKey = (abbrev: string) => abbrev.trim().toUpperCase();

/**
 * — read-only rosters from previous years, for this dojo only.
 *
 * The archive (`meta/archive`, imported by an import script or
 * written by `archiveYear`) has no concept of a dojo id — its placements carry
 * only the abbreviation the printed sheet used, the same field
 * `lib/prior-placings.ts` matches seeding on. So this matches the same way:
 * on the abbreviation alone, never on a Firestore id, because a past year's
 * dojo document usually does not exist at all (an imported year goes straight to
 * an archive entry with no `dojos` collection behind it — see the comment atop
 * an import script).
 *
 * Read-only by construction: nothing here writes, and `PastRosterYear` carries
 * only what a printed results sheet already carried — a name, a division, a
 * place. No email, phone, or anything that was not already handed out on
 * paper.
 */
export async function getPastRosters(): Promise<PortalResult<PastRosterYear[]>> {
  const guard = await requireDojo();
  if (!guard.ok) return guard;

  const { dojoId, year } = guard.value;

  const dojoSnap = await tournamentRef(year).collection("dojos").doc(dojoId).get();
  if (!dojoSnap.exists) return { ok: false, error: "That dojo is no longer on file." };
  const abbrev = dojoKey(((dojoSnap.data() as Dojo).abbrev ?? ""));
  if (!abbrev) return { ok: true, value: [] };

  /**
   * Every year that exists, except this one — and except the rehearsal.
   *
   * **This is the only reader in the app that has to know a rehearsal year
   * exists**, and it is the one place a rehearsal could reach somebody who is
   * not the organizer. It walks whatever `listYears()` returns and shows a rep
   * their own club's confirmed entries, so a test registration for
   * Bayside Kenyukai in 2099 would appear in a real rep's "Past years" tab, under a
   * heading reading 2099 — with no cookie involved and nothing they could have
   * done to cause it.
   *
   * Nothing else needs this filter, and the reason is worth keeping: every
   * other read in the app is scoped to one year, and the public's only
   * cross-year read (`listArchivedYears`) selects on `meta/archive`, which
   * `archiveYear` refuses to write for the rehearsal. See `lib/rehearsal.ts`
   * The rep's own meal view.
   */
  const years = (await listYears())
    .map((y) => y.year)
    .filter((y) => y !== year && !isRehearsalYear(y))
    .sort((a, b) => b.localeCompare(a));

  /**
   * The previous years' **roster**, not their results.
   *
   * It used to show who placed, which is a different question and one
   * `/archive/[year]` already answers — the organizer: *"past years is
   * supposed to show them the previous year's roster in a compressed table …
   * it's not about who placed last year."* What a rep wants from a past year
   * is who came, so they can see who is missing this time.
   *
   * A year with an archive but no registrations shows nothing, which is the
   * honest answer for an imported year: the results came from a printed sheet and
   * nobody's entry was. That is not a fault to hide behind a placings list.
   */
  const results: PastRosterYear[] = [];
  for (const pastYear of years) {
    const snap = await tournamentRef(pastYear)
      .collection("registrations")
      .where("dojoId", "==", dojoId)
      .get();

    const divisions = await getAllDivisions(pastYear).catch(() => []);
    const nameOfDivision = new Map(divisions.map((d) => [d.id, d.name]));

    const people: PastRosterPerson[] = snap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }) as Registration)
      .filter((r) => r.status === "confirmed")
      .map((r) => ({
        name: `${r.firstName} ${r.lastName}`.trim() || "(no name)",
        lastName: r.lastName ?? "",
        firstName: r.firstName ?? "",
        rank: formatRank(r.rank),
        ...(r.individualDivisionId
          ? {
              division:
                nameOfDivision.get(r.individualDivisionId) ?? r.individualDivisionId,
            }
          : {}),
        ...(r.teamDivisionId
          ? { teamDivision: nameOfDivision.get(r.teamDivisionId) ?? r.teamDivisionId }
          : {}),
      }))
      .sort(compareByName);

    if (people.length) {
      results.push({ year: pastYear, people });
    }
  }

  return { ok: true, value: results };
}
