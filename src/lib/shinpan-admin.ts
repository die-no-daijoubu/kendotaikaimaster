import "server-only";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { divisionCourts } from "@/lib/divisions";
import { getDojos } from "@/lib/dojos";
import {
  competingDivisionIds,
  competingIndividualDivisionId,
  competingTeamDivisionId,
  derivesShinpan,
  isLive,
  rankValueOf,
} from "@/lib/participation";
import { requireAdmin } from "@/lib/roles";
import { problems, shinpanListSchema } from "@/lib/schemas";
import { sortShinpan, type CompetingCourts, type CourtDojo } from "@/lib/shinpan";
import { getAllDivisions, getSettings } from "@/lib/tournament";
import type { Bracket, CourtId, RankValue, Registration, Shinpan, Team } from "@/types";

/**
 * Reads and writes for the shinpan list.
 *
 * The list itself is unremarkable. What this file is really for is
 * `getCourtDojos` — working out which clubs are actually competing on each
 * court, which is the fact the conflict check needs and the one nobody can hold
 * in their head. It is derived rather than recorded: a division's court comes
 * from its format, and who is in it comes from the registrations. Asking an
 * organizer to maintain that mapping by hand would guarantee it was stale by
 * the time it mattered.
 */

export type MutationResult = { ok: true } | { ok: false; problems: string[] };

const fail = (...messages: string[]): MutationResult => ({ ok: false, problems: messages });

/**
 * The shinpan list, derived from the registrations.
 *
 * Everyone registered at or above `shinpanMinRankValue` is a referee, plus
 * anyone an organizer has marked **shinpan-only**, minus anyone marked
 * **volunteer-only** — one predicate, `derivesShinpan`, shared with the schedule
 * screen's referee-availability check so the two cannot disagree about how many
 * people the hall has. Identity — name, rank, dojo — is read from the
 * registration every time; only the assignment (court, role, availability,
 * order, excluded) is stored, under the registration's own id.
 *
 * `excluded` and `volunteer-only` are not the same thing and both stay.
 * `excluded` is this board's own note that somebody at the bar is not refereeing
 * after all; participation is the registration desk's statement about what the
 * person is at the tournament for. The first is undone on this screen, the
 * second on theirs.
 *
 * The alternative, which this replaced, was a second hand-typed roster of
 * people who were already registered. It meant the same person existed twice
 * with no link between the copies, so a rank corrected on one was wrong on the
 * other, and a referee's meals lived on a record the shinpan screen could not
 * see.
 *
 * Returns an empty list when no bar is set, rather than guessing one: silently
 * defaulting to 4 Dan would fill the screen with people nobody has asked to
 * referee.
 */
export async function getShinpan(year: string): Promise<Shinpan[]> {
  try {
    const [settings, dojos] = await Promise.all([getSettings(year), getDojos(year)]);
    const bar = settings?.shinpanMinRankValue;
    if (bar == null) return [];

    const abbrevById = new Map(dojos.map((d) => [d.id, d.abbrev || d.name]));
    const root = tournamentRef(year);

    const [registrationSnap, assignmentSnap] = await Promise.all([
      root
        .collection("registrations")
        .select("firstName", "lastName", "rank", "dojoId", "status", "dayIds", "participation")
        .get(),
      root.collection("shinpan").get(),
    ]);

    const assignments = new Map(assignmentSnap.docs.map((d) => [d.id, d.data()]));

    const derived: Shinpan[] = [];
    for (const doc of registrationSnap.docs) {
      const r = doc.data() as Partial<Registration>;
      if (!derivesShinpan(r, bar)) continue;

      const a = assignments.get(doc.id) ?? {};
      const abbrev = r.dojoId ? abbrevById.get(r.dojoId) : undefined;

      derived.push({
        id: doc.id,
        year,
        firstName: r.firstName ?? "",
        lastName: r.lastName ?? "",
        rank: r.rank ?? { grade: "none" },
        ...(abbrev ? { dojoAffiliation: abbrev } : {}),
        ...(a.excluded ? { excluded: true } : {}),
        ...(a.court ? { court: a.court as CourtId } : {}),
        role: (a.role as Shinpan["role"]) ?? "shinpan",
        // Default to the days they actually registered for. A referee cannot
        // judge on a day they are not in the building, and that is already
        // recorded rather than worth asking twice.
        availableDayIds: (a.availableDayIds as string[]) ?? r.dayIds ?? [],
        order: typeof a.order === "number" ? a.order : 0,
      });
    }

    return sortShinpan(derived);
  } catch {
    return [];
  }
}

/**
 * The rank of every live registration, and the courts each one competes on.
 *
 * Two questions answered in one pass because they need the same query: how many
 * referees each possible bar would yield, and — for the ones above it — which
 * court they are already going to be standing on.
 *
 * A court comes from the *division's* format, so a division nobody has given a
 * format to contributes nothing. That is correct: an unscheduled division has
 * no court to follow anybody to.
 *
 * **From the draw where there is one.** A division split across four courts
 * made every one of its competitors "competing on A/B/C/D", which is true of
 * the division and useless about the person: they fight on exactly one of
 * those, and which one is decided by the bracket, not the format. So the
 * bracket is read first — the entrant's `splitLabel` against the format's
 * splits — and the division's court list is only the fallback for a division
 * nobody has drawn yet.
 *
 * That fallback stops at **two courts**. Beyond that "somewhere among these
 * four" is not something an organizer can place anybody by, and a badge saying
 * it on every row is noise on seventy-eight of them.
 */
export async function getShinpanContext(year: string): Promise<{
  rankValues: RankValue[];
  morning: CompetingCourts;
  afternoon: CompetingCourts;
}> {
  try {
    const divisions = await getAllDivisions(year);
    const courtsByDivision = new Map<string, CourtId[]>(
      divisions
        .filter((d) => d.status === "active")
        .map((d) => [d.id, divisionCourts(d.format)])
    );

    const root = tournamentRef(year);
    const [snap, bracketSnap] = await Promise.all([
      root
        .collection("registrations")
        .select("rank", "status", "individualDivisionId", "teamDivisionId", "participation")
        .get(),
      root.collection("brackets").get(),
    ]);

    /**
     * Registration id and division to the one court that person is drawn on.
     *
     * Keyed by both because somebody can be in an individual division and a
     * team one, on different courts, and the two questions are asked
     * separately.
     */
    const drawnCourt = new Map<string, CourtId>();
    for (const doc of bracketSnap.docs) {
      const bracket = doc.data() as Partial<Bracket>;
      const format = bracket.format;
      if (!format || format.type !== "single-elim") continue;
      const courtOfSplit = new Map<string, CourtId>(
        format.splits.map((split) => [split.label as string, split.court])
      );
      for (const entrant of bracket.entrants ?? []) {
        const court = entrant.splitLabel
          ? courtOfSplit.get(entrant.splitLabel)
          : format.splits[0]?.court;
        if (!court || !entrant.registrationId) continue;
        drawnCourt.set(`${entrant.registrationId}|${doc.id}`, court);
      }
    }

    /**
     * Where this person fights, as precisely as anything knows.
     *
     * The draw if they are in it; otherwise the division's courts, and only
     * when there are few enough of them to mean something.
     */
    const courtsFor = (registrationId: string, divisionId: string): CourtId[] => {
      const drawn = drawnCourt.get(`${registrationId}|${divisionId}`);
      if (drawn) return [drawn];
      const all = courtsByDivision.get(divisionId) ?? [];
      return all.length <= 2 ? [...new Set(all)] : [];
    };

    const rankValues: RankValue[] = [];
    const morning: CompetingCourts = {};
    const afternoon: CompetingCourts = {};

    for (const doc of snap.docs) {
      const r = doc.data() as Partial<Registration>;
      if (!isLive(r.status)) continue;

      /**
       * Every live rank, not only the referees'.
       *
       * `rankBands` is answering "how many would a bar of 5 Dan yield", so it
       * has to see the people a bar of 5 Dan would newly include. Filtering by
       * the current bar first is the circularity the panel exists to avoid.
       */
      const value = rankValueOf(r.rank);
      if (value == null) continue;
      rankValues.push(value);

      /**
       * Individual and team courts are kept apart because they answer
       * different questions, and only the first is an assignment.
       *
       * The morning is individuals, and that is what a court assignment *is* —
       * where somebody stands for the individual draws. The afternoon runs
       * itself: whoever is competing in teams referees on the court their team
       * is playing on, so there is nothing to allocate. Only the people not
       * playing stay where they were put, or get pulled across as pinch
       * hitters.
       */
      const individualId = competingIndividualDivisionId(r);
      const individual = individualId ? courtsFor(doc.id, individualId) : [];
      if (individual.length) morning[doc.id] = individual;

      // The afternoon is still the division's courts: a team's court is a fact
      // about the team, and this registration does not name which team it is
      // in. It is a tooltip rather than a badge, so a vague answer costs less.
      const teamId = competingTeamDivisionId(r);
      const team = teamId ? courtsByDivision.get(teamId) : undefined;
      if (team?.length) afternoon[doc.id] = [...new Set(team)];
    }

    return { rankValues, morning, afternoon };
  } catch {
    return { rankValues: [], morning: {}, afternoon: {} };
  }
}

export async function saveShinpan(input: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = shinpanListSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  try {
    const existing = await root.collection("shinpan").get();
    const batch = root.firestore.batch();

    // Rewritten wholesale, like the officials list: the editor is a list, and
    // reconciling adds, edits, reorders and deletes one document at a time is a
    // lot of machinery for at most a hundred rows.
    const keep = new Set(parsed.data.map((s) => s.id));
    for (const doc of existing.docs) {
      if (!keep.has(doc.id)) batch.delete(doc.ref);
    }

    /**
     * Only the assignment is written.
     *
     * Name, rank and dojo belong to the registration and are re-read on every
     * load — storing a copy here is what let the two disagree. `set` without
     * merge drops what is absent, which is what clearing a court should do.
     */
    for (const referee of parsed.data) {
      batch.set(root.collection("shinpan").doc(referee.id), {
        year,
        registrationId: referee.id,
        ...(referee.excluded ? { excluded: true } : {}),
        ...(referee.court ? { court: referee.court } : {}),
        role: referee.role,
        availableDayIds: referee.availableDayIds,
        order: referee.order,
      });
    }

    await batch.commit();

    const assigned = parsed.data.filter((s) => s.court).length;
    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "shinpan.saved",
      target: "shinpan",
      note: `${parsed.data.length} on the list, ${assigned} assigned to a court.`,
    });

    return { ok: true };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/**
 * Which dojos compete on which court.
 *
 * One pass over the year rather than a query per division. The court comes from
 * the division's *format* — a division with no format set has no court yet and
 * simply does not appear here, which is correct: nobody can conflict with a
 * division that has not been scheduled.
 *
 * A split division occupies several courts and every one of them counts. Men's
 * 4 Dan+ can run across all four courts, so its dojos conflict everywhere, and a
 * check that only looked at the first court would clear a shinpan who is about
 * to judge their own student.
 */
export async function getCourtDojos(
  year: string
): Promise<Partial<Record<CourtId, CourtDojo[]>>> {
  const [divisions, dojos] = await Promise.all([getAllDivisions(year), getDojos(year)]);
  const abbrevById = new Map(dojos.map((d) => [d.id, d.abbrev || d.name]));
  const root = tournamentRef(year);

  let registrations: Registration[] = [];
  let teams: Team[] = [];
  try {
    const [registrationSnap, teamSnap] = await Promise.all([
      root
        .collection("registrations")
        .select("dojoId", "individualDivisionId", "teamDivisionId", "status", "participation")
        .get(),
      root.collection("teams").select("divisionId", "dojoIds").get(),
    ]);
    registrations = registrationSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Registration);
    teams = teamSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Team);
  } catch {
    return {};
  }

  /** divisionId → the dojo abbreviations entered in it. */
  const dojosByDivision = new Map<string, Set<string>>();
  const add = (divisionId: string | undefined, dojoId: string | undefined) => {
    if (!divisionId || !dojoId) return;
    const abbrev = abbrevById.get(dojoId);
    if (!abbrev) return;
    const set = dojosByDivision.get(divisionId) ?? new Set<string>();
    set.add(abbrev);
    dojosByDivision.set(divisionId, set);
  };

  for (const registration of registrations) {
    if (!isLive(registration.status)) continue;
    // A referee who is not competing brings no dojo onto a court.
    for (const divisionId of competingDivisionIds(registration)) {
      add(divisionId, registration.dojoId);
    }
  }
  for (const team of teams) {
    for (const dojoId of team.dojoIds ?? []) add(team.divisionId, dojoId);
  }

  const byCourt: Partial<Record<CourtId, Map<string, Set<string>>>> = {};

  for (const division of divisions) {
    if (division.status !== "active") continue;
    const courts = divisionCourts(division.format);
    const entered = dojosByDivision.get(division.id);
    if (!courts.length || !entered?.size) continue;

    for (const court of courts) {
      const map = byCourt[court] ?? new Map<string, Set<string>>();
      for (const abbrev of entered) {
        const names = map.get(abbrev) ?? new Set<string>();
        names.add(division.name);
        map.set(abbrev, names);
      }
      byCourt[court] = map;
    }
  }

  const out: Partial<Record<CourtId, CourtDojo[]>> = {};
  for (const [court, map] of Object.entries(byCourt) as [CourtId, Map<string, Set<string>>][]) {
    out[court] = [...map.entries()]
      .map(([dojoAbbrev, divisionNames]) => ({
        dojoAbbrev,
        divisions: [...divisionNames].sort(),
      }))
      .sort((a, b) => a.dojoAbbrev.localeCompare(b.dojoAbbrev));
  }

  return out;
}
