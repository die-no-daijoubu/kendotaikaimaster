import "server-only";

import { recordAudit } from "@/lib/audit";
import { getBracket, getMatches, type MutationResult } from "@/lib/brackets-admin";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { codesFor } from "@/lib/divisions";
import { fillPlaceholders } from "@/lib/placeholders";
import { requireAdmin } from "@/lib/roles";
import { problems, tiebreakMatchSchema } from "@/lib/schemas";
import { groupStandings, poolMatchesOf, tiedRuns } from "@/lib/standings";
import type { Division, Match, MatchSide } from "@/types";

/**
 * Adding a daihyosen to a bracket that is already public, step 5.
 *
 * *"The organizer can either choose to add 3 matches, 2 matches, or no match
 * (designate who advances) at that time."* The first two are this. One
 * mechanism used a variable number of times: **a tiebreaker between these two,
 * repeatable**. A two-way tie has one possible pairing and is one click; a
 * three-way has three and the organizer adds however many the situation
 * deserves. Nothing here decides what a three-way "is".
 *
 * **This is the first thing in the app that adds a match to a published
 * bracket.** Every other match is written by `drawDivision` at generation, and
 * `swapBracketEntrants` refuses outright once a division has a scored match in
 * it — "the draw is now a record". That refusal is right for reshuffling a draw
 * and would be exactly wrong here: a tiebreaker can only ever be created after
 * the pool has been fought, so the same guard would refuse the one thing this
 * exists to do. What replaces it is narrower and stricter — the pairing must be
 * a dead heat the table itself could not separate.
 *
 * Its own module rather than more of `group-order.ts` because that one settles
 * a tie *without* a match and this one settles it *with* one; they share the
 * standings and nothing else.
 */

const fail = (...messages: string[]): MutationResult<never> => ({ ok: false, problems: messages });
const missing = (message: string) => ({ ok: false as const, problems: [message] });

async function loadGroup(divisionId: string, groupLabel: string) {
  const year = await getTournamentYear();

  const divisionSnap = await tournamentRef(year).collection("divisions").doc(divisionId).get();
  if (!divisionSnap.exists) return missing("That division no longer exists.");
  const division = { id: divisionSnap.id, ...divisionSnap.data() } as Division;

  const bracket = await getBracket(year, divisionId);
  if (!bracket) return missing("That division has not been drawn yet.");

  const group = bracket.groups?.find((g) => g.label === groupLabel);
  if (!group) return missing(`There is no group ${groupLabel} in this division.`);

  return { ok: true as const, year, division, bracket, group };
}

/**
 * Where a tiebreaker goes in the running order.
 *
 * *"Tie breakers happen after all pool matches are done before semifinals."*
 * **All of them, not just the tied group's** — Junior Youth has two groups and
 * nine pool matches, so a Group A tiebreaker is fought after match 9 rather
 * than after match 3.
 *
 * It takes the sequence straight after the last pool or seeding match and every
 * knockout match moves back one. **That renumbering is safe only because the
 * last matches are named**: `matchCode` ignores `sequence` for a semifinal,
 * third-place or final, so `JYSF1`, `JYSF2` and `JYFinal` keep the codes printed
 * on the sheet in everybody's hand while the pool's own `JYD1`–`JYD9` are below
 * the insertion point and never move. A division whose knockout matches were
 * *numbered* would have every one of them silently renamed, which is why
 * `renumbersAKnockout` refuses rather than trusting that no such division
 * exists.
 */
function placeAfterPool(matches: Match[]) {
  const table = matches.filter((m) => m.stage === "pool" || m.stage === "seeding");
  const lastPool = table.reduce((n, m) => Math.max(n, m.sequence), 0);
  const after = matches.filter((m) => m.sequence > lastPool);
  const renumbersAKnockout = after.some(
    (m) => m.stage !== "semifinal" && m.stage !== "third-place" && m.stage !== "final"
  );
  return { sequence: lastPool + 1, after, renumbersAKnockout };
}

function sideFor(entrantId: string, label: string, kind: "individual" | "team"): MatchSide {
  // **No `sourceRef`.** Both sides are named facts decided after the draw, and
  // `fillPlaceholders` only touches a side that has one — so a tiebreaker is
  // left alone by the re-derivation without that function changing at all.
  return { kind, entrantId, label };
}

export interface TiebreakResult {
  code: string;
  redLabel: string;
  whiteLabel: string;
}

/**
 * Create one tiebreaker between two entrants the table could not separate.
 *
 * The pairing is checked against the live standings rather than trusted: both
 * must sit in the **same dead heat**, which is what stops this becoming a way
 * to add an arbitrary match between two people whose result already separated
 * them.
 */
export async function generateTiebreak(input: unknown): Promise<MutationResult<TiebreakResult>> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = tiebreakMatchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };
  const { divisionId, groupLabel, redEntrantId, whiteEntrantId } = parsed.data;
  if (redEntrantId === whiteEntrantId) return fail("Those are the same entrant.");

  const loaded = await loadGroup(divisionId, groupLabel);
  if (!loaded.ok) return loaded;
  const { year, division, bracket, group } = loaded;

  const matches = await getMatches(year, division.id);
  const own = poolMatchesOf(group.entrantIds, matches);
  if (!own.length) return fail(`Group ${group.label} has no matches yet.`);
  if (!own.every((m) => m.state === "completed" || m.override)) {
    return fail(
      `Group ${group.label} is not finished — a tie with matches still to run is a table halfway through, not a tie.`
    );
  }

  const table = groupStandings(bracket.entrants, group.entrantIds, own);
  const run = tiedRuns(table).find((r) => {
    const ids = r.map((row) => row.entrantId);
    return ids.includes(redEntrantId) && ids.includes(whiteEntrantId);
  });
  if (!run) {
    return fail(
      "A tiebreaker settles a dead heat: both entrants have to be level with each other on wins, points and losses."
    );
  }

  const red = bracket.entrants.find((e) => e.id === redEntrantId);
  const white = bracket.entrants.find((e) => e.id === whiteEntrantId);
  if (!red || !white) return fail("One of those entrants is not in this bracket.");

  // The same pairing twice is almost always a double-click, and never useful:
  // the first one decides them, and `resolveRef` reads the pair of results.
  const already = matches.find(
    (m) =>
      m.stage === "tiebreak" &&
      m.groupLabel === group.label &&
      [m.red.entrantId, m.white.entrantId].includes(redEntrantId) &&
      [m.red.entrantId, m.white.entrantId].includes(whiteEntrantId)
  );
  if (already) return fail(`${red.label} and ${white.label} already have a tiebreaker.`);

  const { sequence, after, renumbersAKnockout } = placeAfterPool(matches);
  if (renumbersAKnockout) {
    return fail(
      "This division's later matches are numbered rather than named, so inserting a tiebreaker would rename them. Add it by hand."
    );
  }

  const now = new Date().toISOString();
  const id = `${division.id}__tb-${group.label.toLowerCase()}-${redEntrantId}-${whiteEntrantId}`;
  const kind = division.kind === "team" ? "team" : "individual";

  /**
   * The court the group has been fighting on, not the division's configured
   * one. A division whose splits were moved on the day is on whatever
   * `/admin/schedule` last said, and a tiebreaker belongs where the people in
   * it already are. `own` is non-empty by the check above, so this is the
   * group's own court in every real case.
   */
  const court = own[0]?.court ?? "A";

  const match: Match = {
    id,
    year,
    divisionId: division.id,
    bracketId: bracket.id,
    court,
    sequence,
    stage: "tiebreak",
    groupLabel: group.label,
    red: sideFor(red.id, red.label, kind),
    white: sideFor(white.id, white.label, kind),
    state: "upcoming",
    createdAt: now,
    updatedAt: now,
  };

  const root = tournamentRef(year);

  try {
    const batch = root.firestore.batch();
    batch.set(root.collection("matches").doc(id), match);
    // Everything after the pool moves back one. Named stages keep their codes.
    for (const m of after) {
      batch.set(
        root.collection("matches").doc(m.id),
        { sequence: m.sequence + 1, updatedAt: now },
        { merge: true }
      );
    }
    await batch.commit();

    // A tiebreaker changes nothing until it is fought — but the group's slots
    // may already be filled from a stated order, and adding a match that will
    // decide them is a reason to re-derive rather than wait for the next write.
    await fillPlaceholders(year, division, await getMatches(year, division.id));
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  const code =
    codesFor(division, await getMatches(year, division.id)).get(id) ?? `${group.label}-D`;

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.tiebreak.added",
    target: `matches/${id}`,
    note: `${division.name}, group ${group.label}: tiebreaker ${code} — ${red.label} vs ${white.label}.`,
  });

  return { ok: true, value: { code, redLabel: red.label, whiteLabel: white.label } };
}

/**
 * Remove a tiebreaker that has not been fought.
 *
 * *"Reasonable"* — the organizer, asked whether one added by mistake should be
 * removable. The line is the one `swapBracketEntrants` already draws: **an
 * unscored match is a plan and a scored one is a record.** Added in error, or
 * superseded because the shunin decided to designate instead; both happen
 * before anybody steps on.
 *
 * The knockout matches move back down, so removing the last tiebreaker returns
 * the division to exactly the sequence it was drawn with.
 */
export async function removeTiebreak(matchId: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof matchId !== "string" || !matchId.trim()) return fail("Missing match");

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const snap = await root.collection("matches").doc(matchId).get();
  if (!snap.exists) return fail("That match no longer exists.");
  const match = { id: snap.id, ...snap.data() } as Match;
  if (match.stage !== "tiebreak") return fail("That is not a tiebreaker.");

  // Anything recorded at all, not just a finished result: a sheet somebody has
  // started writing on is a record of something that happened on the floor.
  const scored =
    match.state === "completed" ||
    Boolean(match.override) ||
    Boolean(match.forfeit) ||
    Object.values(match.score?.bouts ?? {}).some((b) => b.events.length > 0);
  if (scored) {
    return fail("That tiebreaker has been scored, so it is a record now. Correct it instead.");
  }

  const divisionSnap = await root.collection("divisions").doc(match.divisionId).get();
  if (!divisionSnap.exists) return fail("That division no longer exists.");
  const division = { id: divisionSnap.id, ...divisionSnap.data() } as Division;

  const matches = await getMatches(year, match.divisionId);
  const after = matches.filter((m) => m.id !== match.id && m.sequence > match.sequence);
  const now = new Date().toISOString();

  try {
    const batch = root.firestore.batch();
    batch.delete(root.collection("matches").doc(match.id));
    for (const m of after) {
      batch.set(
        root.collection("matches").doc(m.id),
        { sequence: m.sequence - 1, updatedAt: now },
        { merge: true }
      );
    }
    await batch.commit();

    await fillPlaceholders(year, division, await getMatches(year, match.divisionId));
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.tiebreak.removed",
    target: `matches/${match.id}`,
    note: `${division.name}, group ${match.groupLabel ?? "?"}: tiebreaker removed — ${match.red.label} vs ${match.white.label}.`,
  });

  return { ok: true, value: undefined };
}
