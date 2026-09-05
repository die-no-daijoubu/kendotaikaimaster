import { findPreviousEvent } from "@/lib/events-store";
import "server-only";

import { recordAudit } from "@/lib/audit";
import { assumedTeamStrengths, drawDivision, type DrawEntrant } from "@/lib/brackets";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { bracketReady, missingForBrackets, teamCap } from "@/lib/divisions";
import { getDojos } from "@/lib/dojos";
import { applyPriorPlacings } from "@/lib/prior-placings";
import { requireAdmin } from "@/lib/roles";
import { getArchive } from "@/lib/system-admin";
import { getAllDivisions, LIVE_REGISTRATION_STATUSES } from "@/lib/tournament";
import {
  RANK_VALUE,
  type Bracket,
  type Division,
  type Match,
  type Registration,
  type Team,
} from "@/types";

/**
 * Generating, storing and publishing a draw.
 *
 * The generation itself is in `lib/brackets.ts` and is pure. This file is the
 * part that touches Firestore, and it exists to enforce three rules the
 * generator cannot:
 *
 *   1. **A division that is not ready does not get a bracket.** `format` and
 *      `shiai` are optional until somebody sets them, so `missingForBrackets`
 *      is the gate — otherwise the first draw of the year would invent a format.
 *   2. **Regenerating never silently destroys a result.** Once a match has been
 *      scored, the draw is history, and rebuilding it would throw away the only
 *      record of what happened on the floor.
 *   3. **Publishing is a separate act from generating.** A draft exists to be
 *      reviewed. Competitors refresh the brackets page all morning, and a draw
 *      that appears there the instant it is generated cannot be reviewed at all.
 */

export type MutationResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; problems: string[] };

const fail = (...messages: string[]): MutationResult<never> => ({ ok: false, problems: messages });

// ─────────────────────────────────────────────────────────────────────────────
// Reads
// ─────────────────────────────────────────────────────────────────────────────

export async function getBracket(year: string, divisionId: string): Promise<Bracket | null> {
  try {
    const snap = await tournamentRef(year).collection("brackets").doc(divisionId).get();
    return snap.exists ? ({ id: snap.id, ...snap.data() } as Bracket) : null;
  } catch {
    return null;
  }
}

export async function getBrackets(year: string): Promise<Bracket[]> {
  try {
    const snap = await tournamentRef(year).collection("brackets").get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Bracket);
  } catch {
    return [];
  }
}

/** Every match in the year, in playing order within each court. */
export async function getMatches(year: string, divisionId?: string): Promise<Match[]> {
  try {
    const collection = tournamentRef(year).collection("matches");
    const snap = divisionId
      ? await collection.where("divisionId", "==", divisionId).get()
      : await collection.get();
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Match)
      .sort((a, b) => a.court.localeCompare(b.court) || a.sequence - b.sequence);
  } catch {
    return [];
  }
}

/**
 * Who is in a division, ready to be drawn.
 *
 * A team's seed comes from its **strongest member**, not an average. Kendo
 * teams are not symmetric — a club fields its best player at Taisho and the
 * draw is trying to keep the two strongest teams apart until the final, which
 * an average would smear away.
 */
export async function getDrawEntrants(
  year: string,
  division: Division
): Promise<DrawEntrant[]> {
  const root = tournamentRef(year);
  const dojos = await getDojos(year);
  const abbrevById = new Map(dojos.map((d) => [d.id, d.abbrev || d.name]));

  if (division.kind === "team") {
    const [teamSnap, entrantSnap] = await Promise.all([
      root.collection("teams").where("divisionId", "==", division.id).get(),
      // Everybody the *clubs* entered in this division, which is what the seed
      // is assumed from — not the teams' own membership. Scoped to the division
      // rather than reading every registration in the year, which is what this
      // used to do.
      root
        .collection("registrations")
        .where("teamDivisionId", "==", division.id)
        .select("rank", "dojoId", "status")
        .get(),
    ]);

    /** Each club's grades in this division, and each person's, by id. */
    const gradesByDojo = new Map<string, number[]>();
    const gradeById = new Map<string, number>();
    for (const doc of entrantSnap.docs) {
      const r = doc.data() as Partial<Registration>;
      if (r.status && !LIVE_REGISTRATION_STATUSES.includes(r.status)) continue;
      const value = RANK_VALUE[r.rank?.grade ?? "none"] ?? 0;
      gradeById.set(doc.id, value);
      if (!r.dojoId) continue;
      gradesByDojo.set(r.dojoId, [...(gradesByDojo.get(r.dojoId) ?? []), value]);
    }

    const cap = teamCap(division);
    const teams = teamSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Team);

    /**
     * A club's own teams in letter order, so slice *n* lands on the *n*th team.
     *
     * Keyed on `ownerDojoId` — `dojoIds` is derived from membership and is empty
     * on a team a roster confirmation created, which is now the common case.
     */
    const lettersByDojo = new Map<string, string[]>();
    for (const team of [...teams].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))) {
      const owner = team.ownerDojoId;
      if (!owner || (team.dojoIds ?? []).length > 1) continue;
      lettersByDojo.set(owner, [...(lettersByDojo.get(owner) ?? []), team.id]);
    }

    const assumedById = new Map<string, number>();
    for (const [dojoId, teamIds] of lettersByDojo) {
      const strengths = assumedTeamStrengths(gradesByDojo.get(dojoId) ?? [], cap, teamIds.length);
      teamIds.forEach((id, i) => assumedById.set(id, strengths[i] ?? 0));
    }

    return teamSnap.docs
      .map((doc) => {
        const team = { id: doc.id, ...doc.data() } as Team;
        return {
          kind: "team" as const,
          teamId: team.id,
          label: team.name,
          /**
           * `ownerDojoId` when nobody is on it yet.
           *
           * `dojoIds` is derived from membership, so a team created by a roster
           * confirmation has none — and without a club the draw cannot keep two
           * of a dojo's teams apart, which is the one thing team separation
           * exists to do. That was a real hole the moment confirmations started
           * creating empty teams (2026-08-24).
           */
          dojoAbbrev: ((team.dojoIds ?? []).length
            ? (team.dojoIds ?? [])
            : team.ownerDojoId
              ? [team.ownerDojoId]
              : []
          )
            .map((id) => abbrevById.get(id) ?? id)
            .join("/"),
          /**
           * **Seeded on the club, not on who is standing on the team** —
           * 2026-08-24.
           *
           * This used to be the strongest member's grade, which was the one
           * thing still reading `members` for the draw. Three reasons it is
           * gone, and the last is the one that settles it:
           *
           *   1. The organizers deliberately no longer collect team
           *      composition, so for most teams this was reading an empty array
           *      and returning 0 anyway — a seed computed from nothing.
           *   2. Composition is decided on the day, after the bracket is drawn.
           *      Seeding on a membership that will change is seeding on noise.
           *   3. The organizer's rule replaces it: *"assume that A team is
           *      strongest and so on."* Within a club that ordering falls out of
           *      `bySeedStrength`'s label tiebreak for free — "CDK A" sorts
           *      before "CDK B" — and it was asked to reach no further than one
           *      club.
           *
           * So the seed order for teams is: last year's placing (the club's,
           * inherited by its A team), then the club's assumed strength sliced by
           * letter. A composite keeps its own members' best grade, because it
           * has real members and no single club to assume from.
           */
          rankValue:
            assumedById.get(team.id) ??
            (team.members ?? []).reduce(
              (best, m) => Math.max(best, gradeById.get(m.registrationId) ?? 0),
              0
            ),
        } satisfies DrawEntrant;
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  const snap = await root
    .collection("registrations")
    .where("individualDivisionId", "==", division.id)
    .get();

  return snap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }) as Registration)
    .filter((r) => LIVE_REGISTRATION_STATUSES.includes(r.status))
    .map((r) => ({
      kind: "individual" as const,
      registrationId: r.id,
      label: `${r.firstName} ${r.lastName}`.trim() || "(no name)",
      dojoAbbrev: abbrevById.get(r.dojoId) ?? r.dojoId,
      rankValue: RANK_VALUE[r.rank?.grade ?? "none"] ?? 0,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export interface BracketSummary {
  division: Division;
  entrantCount: number;
  missing: string[];
  bracket: Bracket | null;
  matchCount: number;
  scoredCount: number;
  publishedAt?: string;
}

/** The list the brackets screen renders, in one pass over the year. */
export async function getBracketOverview(year: string): Promise<BracketSummary[]> {
  const [divisions, brackets, matches] = await Promise.all([
    getAllDivisions(year),
    getBrackets(year),
    getMatches(year),
  ]);

  const bracketById = new Map(brackets.map((b) => [b.divisionId, b]));
  const counts = new Map<string, { total: number; scored: number }>();
  for (const match of matches) {
    const entry = counts.get(match.divisionId) ?? { total: 0, scored: 0 };
    entry.total += 1;
    if (match.state === "completed" || match.override) entry.scored += 1;
    counts.set(match.divisionId, entry);
  }

  const root = tournamentRef(year);
  let registrations: Registration[] = [];
  let teams: Team[] = [];
  try {
    const [registrationSnap, teamSnap] = await Promise.all([
      root
        .collection("registrations")
        .select("individualDivisionId", "teamDivisionId", "status")
        .get(),
      root.collection("teams").select("divisionId").get(),
    ]);
    registrations = registrationSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Registration);
    teams = teamSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Team);
  } catch {
    // No registrations yet. Zeroes are the honest answer.
  }

  return divisions
    .filter((d) => d.status === "active")
    .map((division) => {
      const entrantCount =
        division.kind === "team"
          ? teams.filter((t) => t.divisionId === division.id).length
          : registrations.filter(
              (r) =>
                r.individualDivisionId === division.id &&
                LIVE_REGISTRATION_STATUSES.includes(r.status)
            ).length;

      const bracket = bracketById.get(division.id) ?? null;
      const count = counts.get(division.id) ?? { total: 0, scored: 0 };

      return {
        division,
        entrantCount,
        missing: missingForBrackets(division),
        bracket,
        matchCount: count.total,
        scoredCount: count.scored,
        ...(bracket?.publishedAt ? { publishedAt: bracket.publishedAt } : {}),
      } satisfies BracketSummary;
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Writes
// ─────────────────────────────────────────────────────────────────────────────

export interface GenerateResult {
  entrantCount: number;
  matchCount: number;
  drawProblems: string[];
}

/**
 * The archive of the event before this one, or nothing.
 *
 * This was `String(Number(year) - 1)`, which was wrong in two ways that only
 * became visible when an event stopped being identified by its year. It cannot
 * survive a slug id at all, and it assumed a gap of exactly one year — so a
 * club that skipped a year got no seeds the next time, and nothing said why.
 *
 * `findPreviousEvent` asks the list of events instead, which answers both.
 */
async function priorArchive(eventId: string, year: string) {
  const previous = await findPreviousEvent({ id: eventId, year });
  return previous ? getArchive(previous.id) : null;
}

function ordinalPlace(place: 1 | 2 | 3): string {
  return place === 1 ? "1st" : place === 2 ? "2nd" : "3rd";
}

/**
 * Draw a division, replacing whatever was there.
 *
 * Refuses when any match already carries a result, unless the caller explicitly
 * says to discard them. That refusal is the whole safety model: the draw is
 * regenerated freely all through March, and then on the Sunday it becomes the
 * only record of who beat whom.
 */
export async function generateBracket(
  divisionId: unknown,
  options: { discardResults?: boolean } = {}
): Promise<MutationResult<GenerateResult>> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof divisionId !== "string" || !divisionId.trim()) return fail("Missing division");

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const divisionSnap = await root.collection("divisions").doc(divisionId).get();
  if (!divisionSnap.exists) return fail("That division no longer exists.");
  const division = { id: divisionSnap.id, ...divisionSnap.data() } as Division;

  if (division.status !== "active") {
    return fail(`${division.name} is ${division.status}, so it has no bracket to draw.`);
  }
  if (!bracketReady(division)) {
    return fail(
      `${division.name} is missing its ${missingForBrackets(division).join(" and ")}.`,
      "Set them on Divisions first — a draw cannot invent a format."
    );
  }

  const existing = await getMatches(year, division.id);
  const scored = existing.filter((m) => m.state === "completed" || m.override);
  if (scored.length && !options.discardResults) {
    return fail(
      `${scored.length} ${scored.length === 1 ? "match has" : "matches have"} already been scored in ${division.name}.`,
      "Regenerating would discard those results. Confirm on the division to go ahead anyway."
    );
  }

  const raw = await getDrawEntrants(year, division);

  /**
   * Seed from last year's placings where they can be matched.
   *
   * The previous year's archive, not this one's. Unmatched lines are surfaced
   * as draw problems rather than swallowed: "last year's champion is not
   * entered" is worth knowing, and so is "this line matches two people".
   */
  const { entrants, result: prior } = applyPriorPlacings(
    raw,
    // Twice on purpose: at this call site `year` is still carrying both the
    // event id and the year, because they are the same string until the
    // call-site migration separates them. Written as two arguments so that
    // separation is a one-line change here rather than a re-reading.
    await priorArchive(year, year),
    division.id,
    division.kind
  );

  const { bracket, matches, problems: drawProblems } = drawDivision({ year, division, entrants });

  for (const miss of prior.unmatched) {
    drawProblems.push(`Last year's ${ordinalPlace(miss.place)}, ${miss.as}: ${miss.why}.`);
  }

  const now = new Date().toISOString();

  try {
    const batch = root.firestore.batch();

    // Every previous match for this division goes, including ones the new draw
    // does not replace by id — a division that shrank would otherwise keep a
    // ghost round nobody is fighting.
    for (const match of existing) {
      batch.delete(root.collection("matches").doc(match.id));
    }

    batch.set(root.collection("brackets").doc(division.id), {
      ...bracket,
      // A regenerated draw is a new draft. Keeping `published` would push an
      // unreviewed draw straight onto the public page.
      status: "draft",
      generatedAt: now,
      manualEdits: 0,
    });

    for (const match of matches) {
      batch.set(root.collection("matches").doc(match.id), {
        ...match,
        createdAt: now,
        updatedAt: now,
      });
    }

    await batch.commit();
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.generated",
    target: `brackets/${division.id}`,
    note:
      `${division.name}: ${entrants.length} entrant(s), ${matches.length} match(es)` +
      (scored.length ? `, discarding ${scored.length} scored match(es)` : "") +
      (drawProblems.length ? ` — ${drawProblems.join(" ")}` : ""),
  });

  return {
    ok: true,
    value: { entrantCount: entrants.length, matchCount: matches.length, drawProblems },
  };
}

export interface GenerateAllResult {
  drawn: { divisionId: string; divisionName: string; entrants: number; matches: number }[];
  skipped: { divisionName: string; why: string }[];
  drawProblems: string[];
}

/**
 * Draw every division that is ready, in one go.
 *
 * Sixteen divisions drawn one button at a time is sixteen page loads and a
 * mental note about which ones are done. This does the whole card and reports
 * per division.
 *
 * **It never discards a result.** A division with a scored match is skipped and
 * named, not regenerated — on the Sunday the bracket is the only record of who
 * beat whom, and a bulk button that could wipe that is a bulk button nobody
 * should press. Regenerating one of those stays a deliberate, single-division
 * act with its own confirmation.
 *
 * Divisions missing a format or match times are skipped the same way, because
 * a draw cannot invent them.
 */
export async function generateAllBrackets(): Promise<MutationResult<GenerateAllResult>> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const year = await getTournamentYear();
  const divisions = await getAllDivisions(year);

  const out: GenerateAllResult = { drawn: [], skipped: [], drawProblems: [] };

  for (const division of divisions) {
    if (division.status !== "active") {
      out.skipped.push({ divisionName: division.name, why: division.status });
      continue;
    }
    if (!bracketReady(division)) {
      out.skipped.push({
        divisionName: division.name,
        why: `no ${missingForBrackets(division).join(" or ")}`,
      });
      continue;
    }

    // Sequential, not `Promise.all`. Each draw writes a batch and reads the
    // archive; sixteen at once is a burst of contention for no gain on a page
    // somebody is watching anyway.
    const result = await generateBracket(division.id);

    if (!result.ok) {
      out.skipped.push({ divisionName: division.name, why: result.problems.join(" ") });
      continue;
    }

    out.drawn.push({
      divisionId: division.id,
      divisionName: division.name,
      entrants: result.value.entrantCount,
      matches: result.value.matchCount,
    });
    for (const problem of result.value.drawProblems) {
      out.drawProblems.push(`${division.name}: ${problem}`);
    }
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "brackets.generated-all",
    target: "brackets",
    note: `${out.drawn.length} drawn, ${out.skipped.length} skipped.`,
  });

  return { ok: true, value: out };
}

/**
 * Publish or withdraw a draw.
 *
 * Withdrawing is deliberately as easy as publishing. A draw that turns out to
 * be wrong at 8:40 on the Sunday has to come down in one click, and an
 * organizer who has to think about whether that is allowed will leave it up.
 */
export async function setBracketPublished(
  divisionId: unknown,
  published: boolean
): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof divisionId !== "string" || !divisionId.trim()) return fail("Missing division");

  const year = await getTournamentYear();
  const ref = tournamentRef(year).collection("brackets").doc(divisionId);
  const snap = await ref.get();
  if (!snap.exists) return fail("There is no bracket for that division yet.");

  const bracket = snap.data() as Bracket;
  if (published && !bracket.entrants?.length) {
    return fail("That bracket has nobody in it.");
  }

  const now = new Date().toISOString();
  await ref.set(
    {
      status: published ? "published" : "draft",
      ...(published ? { publishedAt: now } : {}),
    },
    { merge: true }
  );

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: published ? "bracket.published" : "bracket.withdrawn",
    target: `brackets/${divisionId}`,
  });

  return { ok: true, value: undefined };
}

/**
 * Swap two entrants in a drawn bracket.
 *
 * The manual escape hatch, and the reason `manualEdits` is on the model. A
 * generated draw is a proposal; the organizer knows things it does not — that
 * two of these people are siblings, that one is only there until noon. What the
 * count buys is the ability to answer "was this draw generated or arranged?" in
 * April, which is a question that gets asked.
 *
 * Implemented as an exchange of **identities between two seats**, not as a
 * redraw. An entrant record is a seat (`id`, `seed`, `splitLabel`) with a person
 * attached to it, and every match already points at the seat. So swapping the
 * people leaves the whole tree — rounds, courts, sequence numbers, who meets the
 * winner of what — completely untouched, which is what an organizer asking for
 * "these two, the other way round" actually means.
 *
 * Feeding a reordered list back through `drawDivision` was the first attempt and
 * is wrong: seeds restart at 1 inside each split, so a bracket split across four
 * courts has four seed 1s, and reconstructing a global order from them
 * reshuffles the division instead of swapping two people.
 */
export async function swapBracketEntrants(
  divisionId: unknown,
  entrantIdA: unknown,
  entrantIdB: unknown
): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof divisionId !== "string" || !divisionId.trim()) return fail("Missing division");
  if (typeof entrantIdA !== "string" || typeof entrantIdB !== "string") {
    return fail("Missing entrants");
  }
  if (entrantIdA === entrantIdB) return fail("Those are the same entrant.");

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const bracketSnap = await root.collection("brackets").doc(divisionId).get();
  if (!bracketSnap.exists) return fail("There is no bracket for that division yet.");
  const bracket = { id: bracketSnap.id, ...bracketSnap.data() } as Bracket;

  const existing = await getMatches(year, divisionId);
  if (existing.some((m) => m.state === "completed" || m.override)) {
    return fail("Matches in this division have already been scored — the draw is now a record.");
  }

  const a = bracket.entrants.find((e) => e.id === entrantIdA);
  const b = bracket.entrants.find((e) => e.id === entrantIdB);
  if (!a || !b) return fail("One of those entrants is not in this bracket.");

  /** The person, without the seat. */
  const identity = (e: typeof a) => ({
    kind: e.kind,
    label: e.label,
    dojoAbbrev: e.dojoAbbrev,
    rankValue: e.rankValue,
    registrationId: e.registrationId,
    teamId: e.teamId,
  });

  const swapped = bracket.entrants.map((entrant) => {
    if (entrant.id !== a.id && entrant.id !== b.id) return entrant;
    const person = identity(entrant.id === a.id ? b : a);
    return {
      id: entrant.id,
      kind: person.kind,
      ...(person.registrationId ? { registrationId: person.registrationId } : {}),
      ...(person.teamId ? { teamId: person.teamId } : {}),
      label: person.label,
      dojoAbbrev: person.dojoAbbrev,
      rankValue: person.rankValue,
      ...(entrant.splitLabel ? { splitLabel: entrant.splitLabel } : {}),
      ...(entrant.groupLabel ? { groupLabel: entrant.groupLabel } : {}),
      ...(entrant.seed != null ? { seed: entrant.seed } : {}),
    };
  });

  const byId = new Map(swapped.map((e) => [e.id, e]));
  const now = new Date().toISOString();

  try {
    const batch = root.firestore.batch();

    batch.set(
      root.collection("brackets").doc(divisionId),
      { entrants: swapped, manualEdits: (bracket.manualEdits ?? 0) + 1 },
      { merge: true }
    );

    // The denormalized label on each side is what the sheet prints, so the two
    // affected matches have to be refreshed even though the tree is unchanged.
    for (const match of existing) {
      const touched = [match.red, match.white].some(
        (side) => side.entrantId === a.id || side.entrantId === b.id
      );
      if (!touched) continue;

      const rebuild = (side: (typeof match)["red"]) => {
        const entrant = side.entrantId ? byId.get(side.entrantId) : undefined;
        if (!entrant) return side;
        return {
          kind: entrant.kind,
          entrantId: entrant.id,
          ...(entrant.registrationId ? { registrationId: entrant.registrationId } : {}),
          ...(entrant.teamId ? { teamId: entrant.teamId } : {}),
          label: entrant.label,
          ...(side.sourceRef ? { sourceRef: side.sourceRef } : {}),
        };
      };

      batch.set(
        root.collection("matches").doc(match.id),
        { red: rebuild(match.red), white: rebuild(match.white), updatedAt: now },
        { merge: true }
      );
    }

    await batch.commit();
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.swapped",
    target: `brackets/${divisionId}`,
    note: `Swapped ${a.label} and ${b.label}.`,
  });

  return { ok: true, value: undefined };
}
