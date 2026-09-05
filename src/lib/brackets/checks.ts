/**
 * What is wrong with a draw, and what it still needs before publishing.
 *
 * Split out of `brackets.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { RANK_VALUE, type Bracket, type BracketEntrant, type CourtId, type MatchSide, type MatchStage, type RoundRobinGroup } from "@/types";


import { dojosOf, type DrawMatch } from "./seeding";

// ─────────────────────────────────────────────────────────────────────────────
// Reviewing a draw
// ─────────────────────────────────────────────────────────────────────────────

export interface DojoCollision {
  matchId: string;
  court: CourtId;
  sequence: number;
  stage: MatchStage;
  redLabel: string;
  whiteLabel: string;
  dojo: string;
}

/** Two people from one club drawn into the same pool. */
export interface PoolCollision {
  label: string;
  dojo: string;
  /** Everybody from that club in that pool, in draw order. */
  entrantLabels: string[];
}

/**
 * Clubmates sharing a pool.
 *
 * **A different question from `dojoCollisions`, and the reason both exist.**
 * Once two clubmates are in the same pool they *will* fight — everybody meets
 * everybody, and no arrangement of the pool avoids it. So the match is not the
 * mistake and reporting it is the noise `dojoCollisions` deliberately filters
 * out. What was avoidable is the assignment: which pool somebody was put in.
 * That is what this reports, and it is the thing an organizer building pools by
 * hand spends the afternoon on.
 *
 * Reported, never prevented — same as everywhere else. `spreadDojosAcrossSplits`
 * has already tried, and a division where one club has more entrants than there
 * are pools has no arrangement without a shared pool. The organizer is the one
 * who knows whether this particular pair is a problem.
 *
 * Silent for a single group, where there is no other pool to have used.
 */
export function poolCollisions(
  entrants: BracketEntrant[],
  groups: RoundRobinGroup[] | undefined
): PoolCollision[] {
  if (!groups || groups.length < 2) return [];
  const byId = new Map(entrants.map((e) => [e.id, e]));

  const found: PoolCollision[] = [];
  for (const group of groups) {
    /** Club → everybody in this pool who counts as belonging to it. */
    const members = new Map<string, string[]>();
    for (const id of group.entrantIds) {
      const entrant = byId.get(id);
      if (!entrant) continue;
      for (const dojo of dojosOf(entrant.dojoAbbrev)) {
        members.set(dojo, [...(members.get(dojo) ?? []), entrant.label]);
      }
    }
    for (const [dojo, entrantLabels] of members) {
      if (entrantLabels.length < 2) continue;
      found.push({ label: group.label, dojo, entrantLabels });
    }
  }

  return found.sort((a, b) => a.label.localeCompare(b.label) || a.dojo.localeCompare(b.dojo));
}

/**
 * Matches that pair two people from the same dojo.
 *
 * Reported rather than prevented. Some are unavoidable — a division of six
 * where four are AKC has to pair two of them somewhere — and the organizer is
 * the one who knows whether this particular pair is a problem (siblings, or a
 * teacher and their student) or simply the arithmetic. What the screen owes
 * them is the list, in playing order, not a silent reshuffle.
 *
 * The dojo is resolved from the bracket's entrant list rather than stored on
 * the match side: denormalizing the abbreviation into both places is how a
 * corrected abbreviation ends up right on the participants page and wrong on
 * the bracket sheet.
 */
export function dojoCollisions(
  entrants: BracketEntrant[],
  matches: DrawMatch[]
): DojoCollision[] {
  const byId = new Map(entrants.map((e) => [e.id, e.dojoAbbrev]));
  const dojoOf = (side: MatchSide): string =>
    side.entrantId ? (byId.get(side.entrantId) ?? "") : "";

  const found: DojoCollision[] = [];

  for (const match of matches) {
    if (match.red.kind === "bye" || match.white.kind === "bye") continue;
    if (match.red.kind === "tbd" || match.white.kind === "tbd") continue;
    /**
     * A group is not a collision.
     *
     * In a round-robin everybody meets everybody, so two clubmates in the same
     * group *will* be drawn against each other and no arrangement avoids it.
     * Reporting those buried the ones that matter: across a full card they
     * were most of the count, and a warning that is mostly noise is a warning
     * nobody reads. Only knockout pairings are avoidable, and only those are
     * reported.
     */
    if (match.stage === "pool" || match.stage === "seeding") continue;

    const redDojos = new Set(dojosOf(dojoOf(match.red)));
    const shared = dojosOf(dojoOf(match.white)).filter((d) => redDojos.has(d));
    if (!shared.length) continue;

    found.push({
      matchId: match.id,
      court: match.court,
      sequence: match.sequence,
      stage: match.stage,
      redLabel: match.red.label,
      whiteLabel: match.white.label,
      dojo: shared.join(", "),
    });
  }

  return found;
}

/**
 * Entrants the draw seated straight into a later round.
 *
 * The structural bye of an odd draw — nobody was there to fight, so no match
 * was printed. **Derived, never stored.** The draw already expresses it by not
 * printing a match, and a stored flag would be a second place for the same fact
 * to be wrong the moment two people are swapped.
 *
 * The round comes off the slot the generator assigned — `a-r2m1` is round two
 * of split A — because **it is the only place the information survives**. Two
 * shortcuts look right and are not:
 *
 *   - *"Not in a match where both sides are already known."* Five entrants in
 *     an eight-wide draw give three byes, and two of those three are drawn
 *     against each other in round two, in a match with two real names and no
 *     `sourceRef` anywhere on it.
 *   - *"Not at depth 1"*, the column `bracketDiagram` lays the sheet out by.
 *     Depth is counted from feeders, and that same round-two match has none —
 *     both its feeders were byes, so nothing was printed to feed it.
 *
 * Rounds restart within each split, which is what makes this work for a
 * division drawn across four courts. A slot with no round in it — a pool
 * match, a seeding match, a final — counts as round one, so a round-robin and
 * a seeding group correctly produce nothing: the ghost that rotates through an
 * odd group is a rest between matches, not a bye.
 */
export function byeEntrantIds(
  entrants: Pick<BracketEntrant, "id">[],
  matches: Pick<DrawMatch, "id" | "red" | "white">[]
): string[] {
  const roundOf = (matchId: string): number => Number(/r(\d+)m\d+$/.exec(matchId)?.[1] ?? 1);

  /** The earliest round each entrant appears in. */
  const earliest = new Map<string, number>();
  for (const match of matches) {
    const round = roundOf(match.id);
    for (const side of [match.red, match.white]) {
      if (!side.entrantId) continue;
      earliest.set(side.entrantId, Math.min(earliest.get(side.entrantId) ?? round, round));
    }
  }

  return entrants.filter((e) => (earliest.get(e.id) ?? Infinity) > 1).map((e) => e.id);
}

/** What is still missing before this bracket can be published. */
export function missingForPublish(bracket: Bracket, matches: DrawMatch[]): string[] {
  const missing: string[] = [];
  if (!bracket.entrants.length) missing.push("nobody has entered");
  if (!matches.length) missing.push("no matches were generated");
  if (bracket.entrants.length === 1) missing.push("only one entrant, so there is nothing to fight");
  return missing;
}

/**
 * How strong each of a dojo's teams is assumed to be, in letter order.
 *
 * The organizer's rule, 2026-08-24: *"seed teams by last years place and then by
 * assumed ranking (based on the dojos highest ranked members etc)."*
 *
 * **The strength comes from the dojo, not from the team.** That is the whole
 * point and it is what an earlier attempt got wrong: a team's own `members` are
 * usually empty, because the organizers deliberately stopped collecting team
 * composition and a roster confirmation creates teams with nobody on them.
 * Reading a seed off that gives every team zero. The dojo's *registered people*
 * are known months ahead — grades and all — whoever ends up standing where.
 *
 * So: take everybody the dojo entered in this team division, sort by grade,
 * and deal them into teams of `cap` in letter order. A gets the top slice, B the
 * next. Each team's seed is the best grade in its slice, which is a real,
 * comparable number across clubs — a club with a 7 Dan outseeds one with only
 * kyu grades — while inside a club it falls out that A ≥ B ≥ C without the
 * letter needing to be encoded anywhere.
 *
 * It is an assumption and it is allowed to be wrong. A dojo that puts its
 * strongest five on the team it calls C is followed, not corrected — the
 * organizer was explicit about that. This only decides where the sheet is drawn
 * before anybody arrives.
 */
export function assumedTeamStrengths(
  gradesInDivision: readonly number[],
  cap: number,
  teamCount: number
): number[] {
  const sorted = [...gradesInDivision].sort((a, b) => b - a);
  const out: number[] = [];
  for (let i = 0; i < teamCount; i += 1) {
    const slice = sorted.slice(i * cap, (i + 1) * cap);
    /*
      Nothing left to assume from — a club entering three teams from six people,
      or none entered at all. It seeds at the **floor**, not at zero.

      Zero looked right and is not: kyu grades are negative in `RANK_VALUE`
      (1 Kyu is -1, no rank is -8), so a zero would seed a team nobody is
      entered for *above* a team of kyu grades. Caught by asserting that A is
      never weaker than B, which zero broke at the tail.
    */
    out.push(slice.length ? slice[0] : RANK_VALUE.none);
  }
  return out;
}
