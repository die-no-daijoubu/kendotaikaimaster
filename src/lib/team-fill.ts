import { suggestTeamName } from "@/lib/team-name";
import { RANK_VALUE, type RankGrade } from "@/types";
import type { BoardEntrant } from "@/lib/teams";

/**
 * Drawing teams from who has entered.
 *
 * Pure, and in its own file because `lib/teams.ts` is `server-only` and the
 * board that calls this is a Client Component. The types come from there as an
 * `import type`, which is erased — no runtime import of a server module.
 *
 * **The shape of the problem is a full adult team division.** Thirty-two
 * adult teams: twenty-six full single-club teams, four clubs that brought four
 * people, two that brought three, and thirteen individuals on a
 * looking-for-a-team list. Every one of those six short clubs was topped up
 * from the list, and what remained of the list became `Mixed A`. Nobody was
 * left out.
 *
 * That is the gesture the board has to make cheap: **a mixed team usually
 * starts with three or four people from one club.** The earlier version of this
 * file made complete single-club teams and stopped, so a club with four of the
 * five needed got nothing at all and every composite team was assembled by hand
 * from a dropdown.
 */

/**
 * What drawing teams needs from a division.
 *
 * Narrower than `BoardDivision` on purpose: the board calls this with its
 * *draft*, which holds unsaved teams that have no id and no derived fields yet.
 */
export interface FillDivision {
  id: string;
  teamSize: number;
  /** What is already drawn — only the name and the membership matter here. */
  teams: { name: string; memberIds: string[] }[];
  entrants: BoardEntrant[];
}

/** Everybody spare from one club. */
export interface SpareGroup {
  dojoAbbrev: string;
  entrants: BoardEntrant[];
}

export interface AutoTeam {
  name: string;
  divisionId: string;
  memberIds: string[];
}

export interface AutoFillResult {
  teams: AutoTeam[];
  /** Per club, who could not be placed in a full team of their own. */
  leftover: SpareGroup[];
}

/**
 * How it was arrived at, so the board can say so.
 *
 * `dojo` — a club's own five. `topped-up` — a club's three or four, filled out
 * from elsewhere. `pooled` — assembled from people no club could build around.
 */
export type ProposedKind = "dojo" | "topped-up" | "pooled";

export interface ProposedTeam extends AutoTeam {
  kind: ProposedKind;
}

export interface ProposalResult {
  teams: ProposedTeam[];
  /** Who is still spare when the proposal has taken everyone it can. */
  leftover: SpareGroup[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Complete single-club teams
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fill each club's own teams, strongest first: A takes the top five, B the next
 * five, and so on until fewer than a full team is left.
 *
 * "Strongest" is grade, then the order they already sort in. Grade is a poor
 * predictor of who wins and a good model of what an organizer would do unaided
 * at this stage — it is a starting point to be dragged into shape, not a
 * seeding.
 *
 * Three things it will not do:
 *
 *   - **Touch anybody already on a team.** An organizer who has arranged one is
 *     the authority on it. This only ever adds.
 *   - **Make a short team.** Seven people in a five-person division get one
 *     team and two leftovers, never a five and a three. Topping a short club up
 *     is `proposeTeams`'s job, and it only ever produces full teams too.
 *   - **Mix clubs.** Whose people fill whose gap is a judgement, and this step
 *     exists to lay that judgement out rather than make it.
 */
export function autoFillDojoTeams(division: FillDivision): AutoFillResult {
  const size = division.teamSize;
  if (size < 1) return { teams: [], leftover: [] };

  const placed = new Set(division.teams.flatMap((t) => t.memberIds));
  const names = division.teams.map((t) => t.name);
  const teams: AutoTeam[] = [];
  const leftover: SpareGroup[] = [];

  const available = division.entrants.filter((e) => !placed.has(e.registrationId));

  for (const group of byDojo(available)) {
    const ranked = [...group.entrants].sort(strongestFirst);

    while (ranked.length >= size) {
      const members = ranked.splice(0, size);
      // Lettering falls out of the naming rule: the suggestion is always free
      // of every name already in play, including the ones minted a line ago, so
      // running this twice produces "AKC C" rather than a second "AKC A".
      teams.push(assemble(division.id, members, names));
    }

    if (ranked.length) leftover.push({ dojoAbbrev: group.dojoAbbrev, entrants: ranked });
  }

  return { teams, leftover: biggestFirst(leftover) };
}

// ─────────────────────────────────────────────────────────────────────────────
// The whole division, short clubs included
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Everything `autoFillDojoTeams` does, and then the mixed teams.
 *
 * Three passes, in the order an organizer works:
 *
 * 1. **Every club's own full teams.** A club that can field five of its own
 *    does, and nothing else is considered for those people.
 * 2. **Short clubs, topped up.** A club left holding at least half a team keeps
 *    the team — it is *their* team, short — and the gap is filled from the
 *    people no club can build around. **A core that cannot be filled is left
 *    alone**, so this still never produces a short team; an undersized team is
 *    a handicap decision an organizer makes on purpose, not a leftover.
 * 3. **What remains, pooled.** Full teams only, from whoever is left —
 *    a pooled `Mixed A`.
 *
 * Everyone spare is a candidate for step 2 and 3, not only those who ticked
 * "looking for an open team". A club with two people and no team of its own has
 * nowhere to put them whatever they ticked, and leaving them out would mean
 * they do not compete. Those who *did* ask come first within their club, and
 * the board labels them, so an organizer overriding this can see who is who.
 */
export function proposeTeams(division: FillDivision): ProposalResult {
  const size = division.teamSize;
  if (size < 1) return { teams: [], leftover: [] };

  const names = division.teams.map((t) => t.name);
  const teams: ProposedTeam[] = [];

  const drawn = autoFillDojoTeams(division);
  for (const team of drawn.teams) {
    teams.push({ ...team, kind: "dojo" });
    names.push(team.name);
  }

  /**
   * How much of a team a club has to bring before the team is theirs.
   *
   * Half, rounded up — three of five, two of three. It is the line a real
   * sheet drew: a club's four and another's three each kept their own name,
   * while the five-person `Mixed A` had a largest contribution of two and
   * belonged to nobody.
   */
  const minCore = Math.ceil(size / 2);

  const cores = drawn.leftover.filter((g) => g.entrants.length >= minCore);
  const pool = drawn.leftover
    .filter((g) => g.entrants.length < minCore)
    .map((g) => ({ dojoAbbrev: g.dojoAbbrev, entrants: [...g.entrants] }));

  const stranded: SpareGroup[] = [];

  // Biggest core first, which is the smallest gap first: when the pool cannot
  // cover everybody, covering the clubs that need one person makes more teams
  // than covering the club that needs two.
  for (const core of cores) {
    const need = size - core.entrants.length;
    if (poolSize(pool) < need) {
      stranded.push(core);
      continue;
    }
    const members = [...core.entrants, ...drawFrom(pool, need)];
    teams.push({ ...assemble(division.id, members, names), kind: "topped-up" });
  }

  while (poolSize(pool) >= size) {
    teams.push({ ...assemble(division.id, drawFrom(pool, size), names), kind: "pooled" });
  }

  return { teams, leftover: biggestFirst(mergeGroups([...stranded, ...pool])) };
}

/**
 * Who to offer for topping a particular team up, best first.
 *
 * Ordered by how little of a mess the choice makes. Their own club first —
 * filling a gap from inside the club is always the answer if it exists. Then a
 * club whose spares are exactly the size of the gap: one club joins and nobody
 * is left behind, which is what one year did four times out of six. Then a club big
 * enough to cover it alone, smallest such first. Then everyone else, biggest
 * first, since covering the gap will take more than one club anyway.
 */
export function topUpCandidates(
  spare: readonly SpareGroup[],
  team: { dojoAbbrevs: readonly string[]; need: number }
): SpareGroup[] {
  const own = new Set(team.dojoAbbrevs);
  const need = Math.max(team.need, 1);

  const band = (group: SpareGroup): number => {
    if (own.has(group.dojoAbbrev)) return 0;
    if (group.entrants.length === need) return 1;
    if (group.entrants.length > need) return 2;
    return 3;
  };

  return [...spare].sort((a, b) => {
    const byBand = band(a) - band(b);
    if (byBand) return byBand;
    const size = band(a) === 3 ? b.entrants.length - a.entrants.length : a.entrants.length - b.entrants.length;
    return size || a.dojoAbbrev.localeCompare(b.dojoAbbrev);
  });
}

/**
 * Everybody nobody has placed, grouped by club, biggest group first.
 *
 * The panel that shows this is the reason the board is usable at all — "CLK 2,
 * BAY 3" is the sentence that makes a mixed team obvious. Within a club those
 * who asked to be placed come first: they are who the list is for, and they are
 * the first name an organizer should reach for.
 */
export function spareGroups(
  entrants: readonly BoardEntrant[],
  placed: ReadonlySet<string>
): SpareGroup[] {
  return biggestFirst(
    byDojo(entrants.filter((e) => !placed.has(e.registrationId))).map((group) => ({
      dojoAbbrev: group.dojoAbbrev,
      entrants: [...group.entrants].sort(
        (a, b) => Number(b.lookingForTeam) - Number(a.lookingForTeam) || strongestFirst(a, b)
      ),
    }))
  );
}

// ─────────────────────────────────────────────────────────────────────────────

/** One team, named for who is on it, with the name reserved against reuse. */
function assemble(divisionId: string, members: BoardEntrant[], names: string[]): AutoTeam {
  const name = suggestTeamName(
    members.map((m) => m.dojoAbbrev),
    names
  );
  names.push(name);
  return { name, divisionId, memberIds: members.map((m) => m.registrationId) };
}

/**
 * Take `need` people out of the pool, disturbing as few clubs as possible.
 *
 * Mutates the groups it draws from — the caller is filling one team after
 * another out of one shrinking pool, and a copy per call would hand the same
 * person to two teams.
 */
function drawFrom(pool: SpareGroup[], need: number): BoardEntrant[] {
  if (need <= 0) return [];
  const live = pool.filter((g) => g.entrants.length > 0);
  const alphabetical = (a: SpareGroup, b: SpareGroup) => a.dojoAbbrev.localeCompare(b.dojoAbbrev);

  // One club, nobody left behind.
  const exact = live.filter((g) => g.entrants.length === need).sort(alphabetical)[0];
  if (exact) return exact.entrants.splice(0, need);

  // Still one club, but it leaves somebody: the smallest that can cover it.
  const alone = live
    .filter((g) => g.entrants.length > need)
    .sort((a, b) => a.entrants.length - b.entrants.length || alphabetical(a, b))[0];
  if (alone) return alone.entrants.splice(0, need);

  // Nobody can cover it alone. Whole clubs, biggest first.
  const taken: BoardEntrant[] = [];
  for (const group of [...live].sort(
    (a, b) => b.entrants.length - a.entrants.length || alphabetical(a, b)
  )) {
    if (taken.length >= need) break;
    taken.push(...group.entrants.splice(0, need - taken.length));
  }
  return taken;
}

function poolSize(pool: readonly SpareGroup[]): number {
  return pool.reduce((n, g) => n + g.entrants.length, 0);
}

/** Grouped by club, clubs in alphabetical order. */
function byDojo(entrants: readonly BoardEntrant[]): SpareGroup[] {
  const groups = new Map<string, BoardEntrant[]>();
  for (const entrant of entrants) {
    const list = groups.get(entrant.dojoAbbrev) ?? [];
    list.push(entrant);
    groups.set(entrant.dojoAbbrev, list);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dojoAbbrev, list]) => ({ dojoAbbrev, entrants: list }));
}

function mergeGroups(groups: readonly SpareGroup[]): SpareGroup[] {
  const merged = new Map<string, BoardEntrant[]>();
  for (const group of groups) {
    if (!group.entrants.length) continue;
    merged.set(group.dojoAbbrev, [...(merged.get(group.dojoAbbrev) ?? []), ...group.entrants]);
  }
  return [...merged.entries()].map(([dojoAbbrev, entrants]) => ({ dojoAbbrev, entrants }));
}

/** Biggest group of leftovers first: those are the ones a team comes out of. */
function biggestFirst(groups: SpareGroup[]): SpareGroup[] {
  return [...groups].sort(
    (a, b) => b.entrants.length - a.entrants.length || a.dojoAbbrev.localeCompare(b.dojoAbbrev)
  );
}

function strongestFirst(a: BoardEntrant, b: BoardEntrant): number {
  return grade(b.rank) - grade(a.rank) || a.name.localeCompare(b.name);
}

function grade(rank: string): number {
  return RANK_VALUE[rank as RankGrade] ?? RANK_VALUE.none;
}
