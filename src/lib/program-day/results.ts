/**
 * Placings.
 *
 * Split out of `program-day.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { getNameIndex, type ProgramContext } from "@/lib/program";
import { forPublic, type PublicNotice } from "@/lib/publication";
import { getResults } from "@/lib/results-admin";
import type { DivisionResult, SpecialAward } from "@/types";

// ─────────────────────────────────────────────────────────────────────────────
// Results
// ─────────────────────────────────────────────────────────────────────────────

export interface PublicPlacement {
  name: string;
  dojoAbbrev: string;
}

export interface PublicDivisionResult {
  divisionName: string;
  first?: PublicPlacement;
  second?: PublicPlacement;
  /** Kendo awards two thirds, and a page that offers one drops a medal. */
  third: PublicPlacement[];
  note?: string;
}

export interface PublicResults {
  divisions: PublicDivisionResult[];
  specialAwards: { title: string; recipients: PublicPlacement[] }[];
  notices: PublicNotice[];
  updatedAt?: string;
}

/**
 * The placings an organizer has stated, for the divisions a visitor may see.
 *
 * **Stated, never derived.** `proposeResults` is the organizer's screen's
 * proposal from the brackets and has no business here — the day produces
 * outcomes a bracket cannot model, and a public page showing what the draw
 * implies rather than what the shinpan-cho decided would contradict the medal
 * somebody is holding.
 *
 * A result whose division has no `divisionId` — an imported year, or a division
 * deleted since — is shown as it is stored. There is nothing to match it
 * against, and the alternative is dropping a placing.
 */
export async function getPublicResults(context: ProgramContext): Promise<PublicResults> {
  const { year, divisions, published } = context;
  const [stored, index] = await Promise.all([getResults(year), getNameIndex(context)]);

  const { shown, notices } = forPublic({ surface: "results", published, divisions });
  const shownIds = new Set(shown.map((d) => d.id));
  const divisionById = new Map(divisions.map((d) => [d.id, d]));

  const rows = stored.divisionResults
    .filter((r: DivisionResult) => !r.divisionId || shownIds.has(r.divisionId))
    .map((r) => {
      const division = r.divisionId ? divisionById.get(r.divisionId) : undefined;
      /**
       * **A placing with no division is printed as it is stored.** An imported
       * year, or a division deleted since, leaves nothing to say whether the
       * name is a person's or a team's — and "Clearwater A" through the abbreviator
       * comes back "C. A". Where the division is known, a person is abbreviated
       * like everybody else and a team is left whole.
       *
       * Idempotent either way: a placing typed off a printed page as "K. Oda"
       * comes back unchanged, which is why this is safe to point at rows that
       * predate.
       */
      const named = (name: string): string =>
        division && division.kind !== "team" ? index.short(name) : name;
      const place = (p: DivisionResult["first"]): PublicPlacement | undefined =>
        p ? { name: named(p.name), dojoAbbrev: p.dojoAbbrev } : undefined;

      const first = place(r.first);
      const second = place(r.second);
      return {
        divisionName: r.divisionName,
        ...(first ? { first } : {}),
        ...(second ? { second } : {}),
        third: r.third.map(place).filter((p): p is PublicPlacement => Boolean(p)),
        ...(r.note ? { note: r.note } : {}),
      } satisfies PublicDivisionResult;
    })
    // A division with nobody placed in it yet is not a result; it is a row
    // waiting to be filled in, and printing it says the division had no winner.
    .filter((r) => r.first || r.second || r.third.length > 0);

  return {
    divisions: rows,
    // Printed as typed. A special award belongs to no division — "Youth
    // Fighting Spirit" is a tournament-level award an organizer types a name
    // into — so there is nothing on the record to say whether the recipient is
    // a person or a team, and "Clearwater A" through the abbreviator comes back
    // "C. A". The placings above have a division to ask; this has nothing, and
    // guessing from the title's wording would abbreviate some years and not
    // others.
    specialAwards: stored.specialAwards.map((a: SpecialAward) => ({
      title: a.title,
      recipients: a.recipients.map((p) => ({ name: p.name, dojoAbbrev: p.dojoAbbrev })),
    })),
    notices,
    ...(stored.updatedAt ? { updatedAt: stored.updatedAt } : {}),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Scores
// ─────────────────────────────────────────────────────────────────────────────
