import "server-only";

import { recordAudit } from "@/lib/audit";
import { getBracket, getMatches } from "@/lib/brackets-admin";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { requireAdmin } from "@/lib/roles";
import { problems, resultsSchema } from "@/lib/schemas";
import { derivePlacings } from "@/lib/standings";
import { getAllDivisions } from "@/lib/tournament";
import type { DivisionResult, Placement, SpecialAward } from "@/types";

/**
 * Placings, and the awards that are not placings.
 *
 * Results are **stated, not computed**. The app proposes what the brackets say
 * and an organizer confirms it, because the day produces outcomes a bracket
 * cannot model: a withdrawal between the semifinal and the final, a division
 * merged at 9am, a placing agreed by the shinpan-cho after a double hantei. The
 * results sheets are full of exactly those.
 *
 * So this file stores a document an organizer owns, seeded from
 * `derivePlacings`. Nothing here silently overwrites a stated result with a
 * derived one — refreshing the proposal is a button somebody presses.
 */

export type MutationResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; problems: string[] };

const fail = (...messages: string[]): MutationResult<never> => ({ ok: false, problems: messages });

export interface StoredResults {
  divisionResults: DivisionResult[];
  specialAwards: SpecialAward[];
  updatedAt?: string;
}

export async function getResults(year: string): Promise<StoredResults> {
  try {
    const snap = await tournamentRef(year).collection("meta").doc("results").get();
    if (!snap.exists) return { divisionResults: [], specialAwards: [] };
    const data = snap.data() as Partial<StoredResults>;
    return {
      divisionResults: data.divisionResults ?? [],
      specialAwards: data.specialAwards ?? [],
      ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
    };
  } catch {
    return { divisionResults: [], specialAwards: [] };
  }
}

export async function saveResults(input: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = resultsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const now = new Date().toISOString();

  try {
    await tournamentRef(year)
      .collection("meta")
      .doc("results")
      .set(
        {
          year,
          divisionResults: parsed.data.divisionResults,
          specialAwards: parsed.data.specialAwards,
          updatedAt: now,
        },
        { merge: true }
      );
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  const placed = parsed.data.divisionResults.filter((r) => r.first).length;
  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "results.saved",
    target: "meta/results",
    note: `${placed} of ${parsed.data.divisionResults.length} division(s) have a winner, ${parsed.data.specialAwards.length} special award(s).`,
  });

  return { ok: true, value: undefined };
}

export interface ProposedDivisionResult extends DivisionResult {
  /** Why each placing was proposed, shown next to it. */
  reasons: Record<string, string>;
  /** True when the bracket has decided everything it can. */
  complete: boolean;
}

/**
 * What the brackets say, for every division, right now.
 *
 * Read fresh on every page load rather than stored: a proposal that went stale
 * the moment a match was re-scored would be worse than no proposal at all.
 */
export async function proposeResults(year: string): Promise<ProposedDivisionResult[]> {
  const divisions = await getAllDivisions(year);
  const out: ProposedDivisionResult[] = [];

  for (const division of divisions) {
    if (division.status !== "active") continue;

    const [bracket, matches] = await Promise.all([
      getBracket(year, division.id),
      getMatches(year, division.id),
    ]);
    if (!bracket) continue;

    const placings = derivePlacings(division, bracket, matches);
    const byId = new Map(bracket.entrants.map((e) => [e.id, e]));

    const toPlacement = (entrantId: string): Placement | undefined => {
      const entrant = byId.get(entrantId);
      if (!entrant) return undefined;
      return {
        name: entrant.label,
        dojoAbbrev: entrant.dojoAbbrev,
        ...(entrant.registrationId ? { registrationId: entrant.registrationId } : {}),
        ...(entrant.teamId ? { teamId: entrant.teamId } : {}),
      };
    };

    const first = placings.find((p) => p.place === "first");
    const second = placings.find((p) => p.place === "second");
    const thirds = placings.filter((p) => p.place === "third");

    const reasons: Record<string, string> = {};
    for (const placing of placings) reasons[placing.label] = placing.because;

    out.push({
      divisionName: division.name,
      divisionId: division.id,
      ...(first ? { first: toPlacement(first.entrantId) } : {}),
      ...(second ? { second: toPlacement(second.entrantId) } : {}),
      third: thirds.map((t) => toPlacement(t.entrantId)).filter((p): p is Placement => Boolean(p)),
      reasons,
      complete: Boolean(first && second),
    });
  }

  return out;
}

/**
 * Publish or withdraw the results page.
 *
 * A single switch on the settings document rather than a per-division one. The
 * results page is read as a whole — half of it appearing is worse than none of
 * it, because a competitor whose division is missing assumes they were
 * forgotten rather than that the page is still being written.
 */
export async function setResultsPublished(published: boolean): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const year = await getTournamentYear();

  try {
    await tournamentRef(year)
      .collection("meta")
      .doc("settings")
      .set(
        { published: { results: Boolean(published) }, updatedAt: new Date().toISOString() },
        { merge: true }
      );
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: published ? "results.published" : "results.withdrawn",
    target: "meta/settings",
  });

  return { ok: true, value: undefined };
}
