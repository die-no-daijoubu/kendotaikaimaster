import {
  applyStatedOrder,
  groupStandings,
  poolMatchesOf,
} from "@/lib/standings";
import { isDecided, losingEntrantId, winningEntrantId } from "@/lib/scoring";
import type {
  Bracket,
  BracketEntrant,
  Division,
  Match,
  MatchSide,
  StatedGroupOrder,
} from "@/types";

/**
 * Turning "winner of a-r1m2" and "A1" into names — the pure half.
 *
 * No Firebase, no React, no DOM. `placeholders.ts` next door reads the bracket,
 * calls this, and writes back what changed; the same split as `setup/model.ts`
 * beside `setup/store.ts`.
 *
 * Split out because a seed script needs the same answers and a script cannot
 * import a `server-only` module. The alternative was a second implementation
 * of the standings rules living in `scripts/`, which is the one outcome worth
 * avoiding: two things deciding who is seeded first, agreeing until the day
 * they do not.
 *
 * The derivation itself is unchanged and its reasoning still lives next door —
 * it is re-run from the completed matches after every write rather than
 * propagated incrementally, so a corrected result fixes its whole subtree.
 */

const TBD_LABEL = "—";

function sideFromEntrant(entrant: BracketEntrant, sourceRef: string): MatchSide {
  return {
    kind: entrant.kind,
    entrantId: entrant.id,
    ...(entrant.registrationId ? { registrationId: entrant.registrationId } : {}),
    ...(entrant.teamId ? { teamId: entrant.teamId } : {}),
    label: entrant.label,
    sourceRef,
  };
}

function emptySide(sourceRef: string): MatchSide {
  return { kind: "tbd", label: TBD_LABEL, sourceRef };
}

/**
 * Work out who belongs in a placeholder slot, or nobody yet.
 *
 * Returns `undefined` when the answer is not known — which is different from
 * "the slot is empty". A group that is still being fought has no A1, and
 * guessing from a partial table would put somebody on the sheet and then take
 * them off again.
 */
function resolveRef(
  sourceRef: string,
  context: {
    division: Division;
    bracket: Bracket;
    matches: Match[];
    byId: Map<string, BracketEntrant>;
  }
): BracketEntrant | undefined {
  const { bracket, matches, byId } = context;

  const winnerOf = /^winner of (.+)$/.exec(sourceRef);
  if (winnerOf) {
    const source = matches.find((m) => m.id === `${bracket.divisionId}__${winnerOf[1]}`);
    if (!source || !isDecided(source)) return undefined;
    const id = winningEntrantId(source);
    return id ? byId.get(id) : undefined;
  }

  const loserOf = /^loser of (.+)$/.exec(sourceRef);
  if (loserOf) {
    const source = matches.find((m) => m.id === `${bracket.divisionId}__${loserOf[1]}`);
    if (!source || !isDecided(source)) return undefined;
    const id = losingEntrantId(source);
    return id ? byId.get(id) : undefined;
  }

  /*
   * "A1", "B2" — a placing in a round-robin group or a pool.
   *
   * **Any letter, not A–D.** The range used to stop at D because a round-robin
   * runs at most four groups, which quietly made this pattern a second copy of
   * that limit. Pools of three run up to sixteen, so "E1" matched nothing and
   * resolved to no name — the slot stayed blank on the sheet with nothing
   * anywhere saying why. The group list is the only thing that knows which
   * labels exist, so let it be asked: a label with no group behind it falls
   * through on the next line, which is what an unknown reference should do.
   */
  const groupPlace = /^([A-Z])(\d)$/.exec(sourceRef);
  if (groupPlace) {
    const group = bracket.groups?.find((g) => g.label === groupPlace[1]);
    if (!group) return undefined;
    return standingAt(group.entrantIds, Number(groupPlace[2]), context, group.statedOrders);
  }

  // "seed 3" — a placing in the seeding round of the seeded format.
  const seed = /^seed (\d)$/.exec(sourceRef);
  if (seed) {
    const group = bracket.groups?.[0];
    if (!group) return undefined;
    return standingAt(group.entrantIds, Number(seed[1]), context, group.statedOrders);
  }

  // "1st in the table" / "2nd in the table" — a single-group round-robin.
  const table = /^(\d)(?:st|nd|rd|th) in the table$/.exec(sourceRef);
  if (table) {
    const group = bracket.groups?.[0];
    if (!group) return undefined;
    return standingAt(group.entrantIds, Number(table[1]), context, group.statedOrders);
  }

  return undefined;
}

/**
 * The nth place in a group, but only once the group has finished.
 *
 * Refusing to answer early is the point. A table read at 60% played would
 * promote whoever happened to have played the weakest opponents so far.
 */
function standingAt(
  entrantIds: string[],
  place: number,
  context: {
    bracket: Bracket;
    matches: Match[];
    byId: Map<string, BracketEntrant>;
  },
  statedOrders?: StatedGroupOrder[]
): BracketEntrant | undefined {
  const groupMatches = poolMatchesOf(entrantIds, context.matches);

  if (!groupMatches.length) return undefined;
  const allIn = groupMatches.every((m) => m.state === "completed" || m.override);
  if (!allIn) return undefined;

  const table = groupStandings(context.bracket.entrants, entrantIds, groupMatches);
  // Layers two and three of ladder: the tiebreaker matches over
  // whoever the pool left level, then the shunin's order over whoever the
  // matches still left level. Both move only rows the table itself flagged, so
  // a slot filled this way is always something that was decided, never a sort
  // order that got its way.
  const settled = applyStatedOrder(table, statedOrders, {
    entrants: context.bracket.entrants,
    matches: context.matches,
  });
  const row = settled.rows[place - 1];
  if (!row) return undefined;
  // A dead heat at the qualifying line is a decision for the shunin, not for a
  // sort order. Leaving the slot blank is what makes them make it — and it is
  // still what happens when nobody has made it, or when a corrected result has
  // moved the record out from under the one they made.
  // Settled runs have been reordered; an unsettled one is still a dead heat
  // and the slot stays blank, which is what makes somebody decide it.
  const unsettled = new Set(settled.unsettled.flatMap((run) => run.entrantIds));
  if (unsettled.has(row.entrantId)) return undefined;
  return context.byId.get(row.entrantId);
}

/** What one match's sides should become. Empty when nothing changes. */
export interface PlaceholderPatch {
  matchId: string;
  red?: MatchSide;
  white?: MatchSide;
}

/**
 * Every placeholder in a division, re-derived from the completed matches.
 *
 * Only slots that *have* a `sourceRef` are touched, so a name an organizer put
 * in by hand is never overwritten — a side with no sourceRef is a stated fact,
 * not a derivation. A match already under way keeps whoever is standing on the
 * floor.
 */
export function placeholderPatches(
  division: Division,
  bracket: Bracket,
  matches: Match[]
): PlaceholderPatch[] {
  const byId = new Map(bracket.entrants.map((e) => [e.id, e]));
  const context = { division, bracket, matches, byId };
  const patches: PlaceholderPatch[] = [];

  for (const match of matches) {
    if (match.state === "completed" || match.override) continue;

    const patch: PlaceholderPatch = { matchId: match.id };
    let changed = false;

    for (const which of ["red", "white"] as const) {
      const side = match[which];
      if (!side.sourceRef) continue;

      const resolved = resolveRef(side.sourceRef, context);
      const nextSide = resolved
        ? sideFromEntrant(resolved, side.sourceRef)
        : emptySide(side.sourceRef);

      if (nextSide.entrantId === side.entrantId && nextSide.label === side.label) continue;
      patch[which] = nextSide;
      changed = true;
    }

    if (changed) patches.push(patch);
  }

  return patches;
}
