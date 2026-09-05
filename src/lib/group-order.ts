import "server-only";

import { recordAudit } from "@/lib/audit";
import { getBracket, getMatches, type MutationResult } from "@/lib/brackets-admin";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { fillPlaceholders } from "@/lib/placeholders";
import { requireAdmin } from "@/lib/roles";
import { problems, statedGroupOrderSchema } from "@/lib/schemas";
import { groupStandings, poolMatchesOf, tiedRuns } from "@/lib/standings";
import type { Division, Match, RoundRobinGroup, StatedGroupOrder } from "@/types";

/**
 * Settling a pool tie without a match, step 3.
 *
 * *"If a 3 way tie, call it out and note it — then organizer can either choose
 * to add 3 matches, 2 matches, or no match (designate who advances) at that
 * time."* This is the third of those. The other two need a tiebreaker match,
 * which is steps 4–6; this needs no new match, no new stage and no new code
 * shape, and it is the only thing that survives a cycle that repeats.
 *
 * **Its own module rather than a function on `brackets-admin.ts`,** because it
 * has to write the bracket *and* re-derive the placeholders, and
 * `placeholders.ts` already imports `brackets-admin.ts` for `getBracket`.
 * `matches-admin.ts` sits in the same spot in the graph for the same reason and
 * is 1,400 lines; a fourth responsibility does not belong there.
 *
 * The decision itself — whether an order applies, and to whom — is pure and
 * lives in `applyStatedOrder` (`lib/standings.ts`), so `verify:brackets` checks
 * it without a server. This file is the guards, the write and the log.
 */

const fail = (...messages: string[]): MutationResult<never> => ({ ok: false, problems: messages });

/**
 * The group's own matches, and whether every one of them is in.
 *
 * Shared by both writes because "the group is finished" is the precondition for
 * stating an order at all: **a tie with matches outstanding is not a tie, it is
 * a table halfway through**, and an order stated over one would be a guess
 * dressed as a decision. The same rule already gates the tie call-out on the
 * matrix and `standingAt`'s refusal to fill a slot early.
 */
function groupMatchesOf(group: RoundRobinGroup, matches: Match[]) {
  const played = poolMatchesOf(group.entrantIds, matches);
  return {
    played,
    finished: played.length > 0 && played.every((m) => m.state === "completed" || m.override),
  };
}

/** `fail`'s shape, but as its own type so the caller narrows cleanly. */
const missing = (message: string) => ({ ok: false as const, problems: [message] });

async function loadGroup(divisionId: string, groupLabel: string) {
  const year = await getTournamentYear();

  const divisionSnap = await tournamentRef(year).collection("divisions").doc(divisionId).get();
  if (!divisionSnap.exists) return missing("That division no longer exists.");
  const division = { id: divisionSnap.id, ...divisionSnap.data() } as Division;

  const bracket = await getBracket(year, divisionId);
  if (!bracket) return missing("That division has not been drawn yet.");

  const groups = bracket.groups;
  const index = groups?.findIndex((g) => g.label === groupLabel) ?? -1;
  if (!groups || index < 0) return missing(`There is no group ${groupLabel} in this division.`);

  return { ok: true as const, year, division, bracket, groups, index };
}

/**
 * Write the groups array back with one group replaced.
 *
 * Firestore cannot patch inside an array, so the whole array is rewritten —
 * which is safe here because nothing else on a group changes after the draw:
 * `label`, `entrantIds` and `matchOrder` are what the sheet printed.
 */
function withGroup(groups: RoundRobinGroup[], index: number, group: RoundRobinGroup) {
  return groups.map((g, i) => (i === index ? group : g));
}

/** Same entrants, in any order. */
const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && new Set([...a, ...b]).size === a.length;

/**
 * Record the shunin's order for a tied group.
 *
 * Four refusals, and every one of them is the difference between a decision and
 * a way to advance somebody the record contradicts:
 *
 *   1. **The group must be finished.** See `groupMatchesOf`.
 *   2. **There must be a tie.** Nothing to settle otherwise, and an order over a
 *      table that separated everybody would be a silent override of a result.
 *   3. **Exactly the tied set, all of it, once each.** Not the whole group — the
 *      organizer's answer was *"tied set only"* — and not part of it.
 *   4. **`requireAdmin`**, like every other bracket mutation.
 *
 * Deliberately **not** guarded by the "matches in this division have already
 * been scored" refusal that `swapBracketEntrants` carries. That guard protects a
 * draw from being reshuffled after it became a record; this is a decision that
 * can only ever be made *after* the pool is fought, so the same check would
 * refuse the one thing the feature exists to do.
 */
export async function setStatedGroupOrder(input: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = statedGroupOrderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const loaded = await loadGroup(parsed.data.divisionId, parsed.data.groupLabel);
  if (!loaded.ok) return loaded;
  const { year, division, bracket, groups, index } = loaded;
  const group = groups[index];

  const matches = await getMatches(year, division.id);
  const { played, finished } = groupMatchesOf(group, matches);
  if (!finished) {
    return fail(
      "Group " +
        group.label +
        " is not finished — a tie with matches still to run is a table halfway through, not a tie."
    );
  }

  const table = groupStandings(bracket.entrants, group.entrantIds, played);
  const runs = tiedRuns(table);
  if (!runs.length) return fail(`Nothing is tied in group ${group.label}.`);

  const given = parsed.data.entrantIds;
  if (new Set(given).size !== given.length) return fail("That order names somebody twice.");

  // **One dead heat, whole.** Not the group, not part of a run, and never
  // across two runs — a group of four can be level at the top *and* level at
  // the bottom, and an order spanning both would place somebody who lost every
  // match above somebody who won them.
  const run = runs.find((r) => sameSet(r.map((row) => row.entrantId), given));
  if (!run) {
    const names = runs
      .map((r) =>
        r
          .map((row) => bracket.entrants.find((e) => e.id === row.entrantId)?.label ?? row.entrantId)
          .join(" / ")
      )
      .join("; ");
    return fail(`An order has to place exactly the entrants of one dead heat: ${names}.`);
  }

  const statedOrder: StatedGroupOrder = {
    entrantIds: given,
    against: run.map((row) => ({
      entrantId: row.entrantId,
      wins: row.wins,
      points: row.points,
      losses: row.losses,
    })),
    byEmail: guard.session.email,
    at: new Date().toISOString(),
  };

  // Replace this run's order and keep any other. A group can hold two dead
  // heats, and settling one must not silently discard the other.
  const kept = (group.statedOrders ?? []).filter(
    (existing) => !sameSet(existing.entrantIds, given)
  );

  const labels = given
    .map((id) => bracket.entrants.find((e) => e.id === id)?.label ?? id)
    .join(", ");

  try {
    await tournamentRef(year)
      .collection("brackets")
      .doc(division.id)
      .set(
        { groups: withGroup(groups, index, { ...group, statedOrders: [...kept, statedOrder] }) },
        { merge: true }
      );

    // **Stating an order is not a match write, so nothing else re-derives.**
    // Without this the slots it decides stay blank until somebody presses
    // "Refill blanks" on `/admin/matches` — which is exactly the trap
    // recorded against the team re-tally.
    await fillPlaceholders(year, division, await getMatches(year, division.id));
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.group.orderStated",
    target: `brackets/${division.id}`,
    note: `${division.name}, group ${group.label}: shunin-determined order — ${labels}.`,
  });

  return { ok: true, value: undefined };
}

/**
 * Take it off again.
 *
 * The slots it filled go back to blank and the group reads as tied again, which
 * is the truthful state — the same thing that happens on its own when a
 * corrected pool result moves the tie out from under it.
 */
export async function clearStatedGroupOrder(
  divisionId: unknown,
  groupLabel: unknown,
  entrantIds: unknown
): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof divisionId !== "string" || !divisionId.trim()) return fail("Missing division");
  if (typeof groupLabel !== "string" || !groupLabel.trim()) return fail("Missing group");
  const naming = Array.isArray(entrantIds) ? entrantIds.filter((id) => typeof id === "string") : [];
  if (!naming.length) return fail("Missing which order to remove");

  const loaded = await loadGroup(divisionId, groupLabel);
  if (!loaded.ok) return loaded;
  const { year, division, groups, index } = loaded;
  const group = groups[index];

  // Named by the run it settles, because a group can hold two of them.
  const remaining = (group.statedOrders ?? []).filter(
    (order) => !sameSet(order.entrantIds, naming)
  );
  if (remaining.length === (group.statedOrders?.length ?? 0)) {
    return fail(`Group ${group.label} has no stated order for those entrants.`);
  }

  // Rebuilt without the key rather than set to `undefined` — Firestore rejects
  // `undefined`, and a stored `null` would be a third state to read for.
  const cleared: RoundRobinGroup = {
    label: group.label,
    entrantIds: group.entrantIds,
    matchOrder: group.matchOrder,
    ...(remaining.length ? { statedOrders: remaining } : {}),
  };

  try {
    await tournamentRef(year)
      .collection("brackets")
      .doc(division.id)
      .set({ groups: withGroup(groups, index, cleared) }, { merge: true });

    await fillPlaceholders(year, division, await getMatches(year, division.id));
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.group.orderCleared",
    target: `brackets/${division.id}`,
    note: `${division.name}, group ${group.label}: shunin-determined order removed.`,
  });

  return { ok: true, value: undefined };
}
