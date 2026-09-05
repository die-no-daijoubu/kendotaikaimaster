import { nameKey } from "@/lib/names";
import type { ArchiveEntry, DivisionResult, Placement } from "@/types";
import type { DrawEntrant } from "@/lib/brackets";

/**
 * Last year's final four, matched to this year's entrants.
 *
 * Pure. Seeds a division from who actually won it rather than from who holds
 * the highest grade — the closest thing to a real seeding a kendo tournament
 * has, and the reason the returning champion and runner-up end up in opposite
 * halves.
 *
 * **The results sheet is not a database.** It records "K Oda CDK": an initial,
 * a surname and a club, typed by hand for a printed page. There is no id to
 * join on and never will be for the imported years, so this matches on what is
 * there — and matches *strictly*, for the same reason `lib/pricing.ts` refuses
 * to comp a guest fuzzily. Seeding the wrong K. Oda puts a beginner on the top
 * line of a bracket and a former champion in the middle of the draw, and both
 * are visible to everybody in the hall.
 *
 * So all three must agree: the surname, the first initial, and the club. Two
 * out of three is not a match. Anything ambiguous — two entrants who both fit
 * one line of the sheet — is dropped rather than guessed, and reported so an
 * organizer can seed by hand.
 */

export interface PriorSeed {
  /** Index into the entrants passed in. */
  entrantIndex: number;
  place: 1 | 2 | 3;
  /** The sheet's own text, for showing what it matched against. */
  as: string;
}

export interface PriorSeedResult {
  seeds: PriorSeed[];
  /** Placings from the sheet that no current entrant matched. */
  unmatched: { place: 1 | 2 | 3; as: string; why: string }[];
}

/** "K Oda" → { initial: "k", surname: "oda" }. Empty when it is not a name. */
function parsePerson(name: string): { initial: string; surname: string } | null {
  const parts = nameKey(name).split(" ").filter(Boolean);
  if (parts.length < 2) return null;
  const surname = parts[parts.length - 1];
  const initial = parts[0][0];
  if (!surname || !initial) return null;
  return { initial, surname };
}

const dojoKey = (abbrev: string) => abbrev.trim().toUpperCase();

/**
 * A team's placing belongs to the **dojo**, and this year's A team inherits it.
 *
 * Changed 2026-08-24, on the organizer's instruction: *"if CDK B won, then give
 * that the seeding to CDK A (so for teams think dojo)."*
 *
 * It used to match on the team *name* — "CDK A" last year is "CDK A" this year —
 * which reads well and is wrong about how a club actually enters. The letter is
 * not an identity that persists: a club that fielded two teams last year and
 * whose B team won has simply had a good year, and the strength that produced
 * that result turns up this year in whichever team they call A. Matching the
 * letter would seed their *second* team off last year's win and leave the first
 * unseeded.
 *
 * So: the placing attaches to the club, and the club's teams take this year's
 * placings **in letter order** — best placing to A, next to B. The letter is the
 * assumption the organizer asked for, and it is only ever applied within one
 * club (`bySeedStrength`'s label tiebreak does the rest).
 *
 * A composite — "Mix A", "AKC/BAY" — has several clubs or none, and is
 * deliberately not matched: last year's Mix A is not this year's, and there is
 * no single club to inherit anything.
 */
function matchTeam(placement: Placement, entrants: DrawEntrant[]): number[] {
  const club = dojoKey(placement.dojoAbbrev);
  if (!club) return [];

  // One club only. `dojosOf` is the same split the draw uses for separation, so
  // a composite is recognised here exactly as it is there.
  const single = (abbrev: string) => {
    const clubs = abbrev
      .split("/")
      .map((part) => dojoKey(part))
      .filter(Boolean);
    return clubs.length === 1 ? clubs[0] : null;
  };

  return entrants
    .map((entrant, i) => (single(entrant.dojoAbbrev) === club ? i : -1))
    .filter((i) => i >= 0)
    // Letter order, so the best placing lands on A. `label` is "CDK A", and
    // alphabetical on the whole name puts A before B within one club.
    .sort((a, b) => entrants[a].label.localeCompare(entrants[b].label));
}

function matchPerson(placement: Placement, entrants: DrawEntrant[]): number[] {
  const parsed = parsePerson(placement.name);
  if (!parsed) return [];
  const dojo = dojoKey(placement.dojoAbbrev);
  if (!dojo) return [];

  return entrants
    .map((entrant, i) => {
      const them = parsePerson(entrant.label);
      if (!them) return -1;
      if (them.surname !== parsed.surname) return -1;
      if (them.initial !== parsed.initial) return -1;
      // A composite team abbreviation is several clubs; an individual's is one.
      if (dojoKey(entrant.dojoAbbrev) !== dojo) return -1;
      return i;
    })
    .filter((i) => i >= 0);
}

export function matchPriorPlacings(
  result: DivisionResult | undefined,
  entrants: DrawEntrant[],
  kind: "individual" | "team"
): PriorSeedResult {
  const seeds: PriorSeed[] = [];
  const unmatched: PriorSeedResult["unmatched"] = [];
  if (!result) return { seeds, unmatched };

  const lines: { place: 1 | 2 | 3; placement: Placement }[] = [
    ...(result.first ? [{ place: 1 as const, placement: result.first }] : []),
    ...(result.second ? [{ place: 2 as const, placement: result.second }] : []),
    ...result.third.map((placement) => ({ place: 3 as const, placement })),
  ];

  const taken = new Set<number>();

  for (const { place, placement } of lines) {
    const hits = (kind === "team" ? matchTeam : matchPerson)(placement, entrants).filter(
      (i) => !taken.has(i)
    );

    if (hits.length === 0) {
      unmatched.push({ place, as: placement.name, why: "not entered this year" });
      continue;
    }
    if (hits.length > 1 && kind === "individual") {
      // Two people this line could mean. Guessing would seed one of them off
      // somebody else's result.
      unmatched.push({
        place,
        as: placement.name,
        why: `matches ${hits.length} entrants — seed by hand`,
      });
      continue;
    }
    /*
      A club with several teams is not ambiguous any more — it is the ordinary
      case. `matchTeam` returns them in letter order and `taken` has already
      removed anybody an earlier line claimed, so the best remaining placing
      falls to the earliest unclaimed letter: a club placing first and third
      seeds A and B, in that order.
    */

    taken.add(hits[0]);
    seeds.push({ entrantIndex: hits[0], place, as: placement.name });
  }

  return { seeds, unmatched };
}

/** Stamp `priorPlace` onto the entrants a prior placing identifies. */
export function applyPriorPlacings(
  entrants: DrawEntrant[],
  archive: ArchiveEntry | null,
  divisionId: string,
  kind: "individual" | "team"
): { entrants: DrawEntrant[]; result: PriorSeedResult } {
  const previous = archive?.divisionResults.find((d) => d.divisionId === divisionId);
  const result = matchPriorPlacings(previous, entrants, kind);
  if (!result.seeds.length) return { entrants, result };

  const byIndex = new Map(result.seeds.map((s) => [s.entrantIndex, s.place]));
  return {
    entrants: entrants.map((entrant, i) => {
      const place = byIndex.get(i);
      return place ? { ...entrant, priorPlace: place } : entrant;
    }),
    result,
  };
}
