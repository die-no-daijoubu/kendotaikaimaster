/**
 * What a team is called.
 *
 * None of this is invented. It is read off the `Teams` tab of
 * a real registration workbook, which is the organizers'
 * own answer for the thirty-three teams they ran:
 *
 * ```
 *   CLK A, CLK B      a club's own teams, lettered
 *   CVW Mixed        four from CVW topped up with one from FRK
 *   OKD Mixed         four from OKD  + one WND
 *   ORC Mixed         four from ORC  + one LKS
 *   GLK / MPL         three from GLK + two from MPL
 *   SUM / PIN         three from SUM + two from Shidogakuin
 *   FXG / HAR         two clubs merged
 *   Mixed A           pooled, no club with a claim on the name
 *                     (CDK 1, CLK 2, MRD 1, IRO 1)
 *   Eastern Combined       a region — never derivable from membership, always typed
 * ```
 *
 * The line between `<X> Mixed` and `<A> / <B>` is **the size of the smaller
 * contribution**: one person from elsewhere is a top-up and the team keeps its
 * club's name; two is a merge and both clubs get named. A printed sheet does
 * that six times out of six and never once the other way round.
 *
 * `Eastern Combined` has no rule because there cannot be one — a region is knowledge
 * about clubs that the registration data does not hold. The board suggests; the
 * name is always editable.
 */

/**
 * A name for a team, from the clubs its members come from.
 *
 * `existing` is every name already used in the division. The suggestion is
 * always free of it, so accepting one can never produce two `AKC A`s on the
 * same bracket sheet.
 */
export function suggestTeamName(
  dojoAbbrevs: readonly string[],
  existing: readonly string[]
): string {
  const counts = new Map<string, number>();
  for (const abbrev of dojoAbbrevs) {
    const key = abbrev.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  // Biggest contribution first, alphabetical to break ties — two organizers
  // looking at the same membership have to be offered the same name.
  const clubs = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = clubs.reduce((n, [, count]) => n + count, 0);

  // Nobody on it yet. An empty team is most often the start of a pooled one,
  // and the moment somebody is placed the board offers the real name.
  if (!clubs.length) return nextLettered("Mixed", existing);

  if (clubs.length === 1) return nextLettered(clubs[0][0], existing);

  const [lead, second] = clubs;

  if (clubs.length === 2) {
    return second[1] >= 2
      ? firstFree(`${lead[0]} / ${second[0]}`, existing)
      : firstFree(`${lead[0]} Mixed`, existing);
  }

  // Three clubs or more. One with more than half the team still owns the name;
  // when none does, nobody can claim it and it is a pooled team.
  return lead[1] * 2 > total
    ? firstFree(`${lead[0]} Mixed`, existing)
    : nextLettered("Mixed", existing);
}

/** `A`, `B`, … `Z`, then `AA`. A club with 27 teams is not a naming problem. */
export function letter(index: number): string {
  let out = "";
  let n = index;
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

const LIMIT = 702; // A…ZZ. Past that the name is not the problem.

/** `AKC A`, then `AKC B` — the first letter this division has not used. */
function nextLettered(base: string, existing: readonly string[]): string {
  const taken = new Set(existing.map(normalizeTeamName));
  for (let i = 0; i < LIMIT; i += 1) {
    const candidate = `${base} ${letter(i)}`;
    if (!taken.has(normalizeTeamName(candidate))) return candidate;
  }
  return base;
}

/**
 * `CVW Mixed`, then `CVW Mixed B`.
 *
 * The unlettered form comes first because that is what a printed sheet uses —
 * a second CVW-plus-one only ever arises when a club is short twice over.
 */
function firstFree(base: string, existing: readonly string[]): string {
  const taken = new Set(existing.map(normalizeTeamName));
  if (!taken.has(normalizeTeamName(base))) return base;
  for (let i = 1; i < LIMIT; i += 1) {
    const candidate = `${base} ${letter(i)}`;
    if (!taken.has(normalizeTeamName(candidate))) return candidate;
  }
  return base;
}

/**
 * `  akc   a ` and `AKC A` are the same team name to everyone but a computer.
 *
 * Exported because the dojo portal has to answer "is this name already taken in
 * this division?" when a rep types one, and a second definition of
 * sameness would let a rep create a team the naming rule here still considers
 * free — two `AKC A`s on one bracket sheet, which is the exact outcome
 * `suggestTeamName` exists to prevent.
 */
export function normalizeTeamName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toUpperCase();
}
