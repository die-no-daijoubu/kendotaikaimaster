import { effectiveWinner, isDecided, losingEntrantId, winningEntrantId } from "@/lib/scoring";
import type { Bracket, BracketEntrant, Division, Match, StatedGroupOrder } from "@/types";

/**
 * Reading a finished match: the round-robin table, and what the results screen
 * proposes from it.
 *
 * Split from `lib/scoring.ts` because it works at a different altitude —
 * scoring decides one match from its marks, this decides a division from its
 * matches — and because these are the only two functions the bracket and
 * results screens need. Pure, and checked by `npm run verify:brackets`.
 */

export interface StandingRow {
  entrantId: string;
  label: string;
  dojoAbbrev: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  /** "Total Points" on the printed matrix — ippons, not match wins. */
  points: number;
  /** 1-based, after sorting. Absent while the group is still being decided. */
  place?: number;
  /** True when this row cannot be separated from the one above it. */
  tied: boolean;
}

/**
 * The matches a group's table is allowed to read: its own pool, and nothing else.
 *
 * **Single-sourced 2026-08-25, because it was not, and the copy that did not
 * exist was a bug.** `standingAt` has always filtered to `pool | seeding` before
 * building a table; `program-day.ts` handed `groupStandings` *every match in the
 * division*, so a knockout match between two people out of the same group
 * counted as a pool win on the public matrix. Freshman Youth is the live case:
 * one group of four, a final between R. Kim and A. Hotei, and Kim's Total Wins
 * reading 2 for a pool he won one match in.
 *
 * That is the same fault refused for tiebreaker matches —
 * *"it would print Total Wins 2 against somebody who won one pool match, on a
 * matrix that shows three cells and can only account for one of them"* — and it
 * was already happening for finals. The pool table is the record of the pool.
 */
export function poolMatchesOf(entrantIds: string[], matches: Match[]): Match[] {
  const inGroup = new Set(entrantIds);
  return matches.filter(
    (m) =>
      (m.stage === "pool" || m.stage === "seeding") &&
      m.red.entrantId != null &&
      m.white.entrantId != null &&
      inGroup.has(m.red.entrantId) &&
      inGroup.has(m.white.entrantId)
  );
}

/**
 * The Total Wins / Total Points table, exactly as the sheet prints it.
 *
 * Ranked on wins, then on ippons — the order a printed program states in its own
 * header: "Round Robin Ranking: 1) # of match wins, 2) # of total points". No
 * third tiebreak is invented here. Two people genuinely level on both is a
 * decision for the **shunin** — the shunin governs their court, the shinpan-cho
 * governs the tournament, and a pool tie is a court's call. `tied` says so
 * rather than sorting by name and pretending somebody came second.
 *
 * **First point is not the third criterion, and was checked rather than
 * assumed.** It is a real tiebreak in some rulesets, and `firstPoint` in
 * `lib/scoring.ts` can now answer it for any bout — but a printed program prints
 * exactly two criteria at the head of every matrix page it has, and another
 * shiai-time page adds nothing. Sorting on a rule the printed sheet does not
 * state would separate two people the shunin is entitled to be asked about,
 * and would do it invisibly. `verify:brackets` asserts that a
 * first-point difference does *not* reorder a level table, so this stays a
 * decision somebody made rather than one nobody noticed.
 */
export function groupStandings(
  entrants: BracketEntrant[],
  entrantIds: string[],
  matches: Match[]
): StandingRow[] {
  const byId = new Map(entrants.map((e) => [e.id, e]));

  const rows = new Map<string, StandingRow>(
    entrantIds.map((id) => {
      const entrant = byId.get(id);
      return [
        id,
        {
          entrantId: id,
          label: entrant?.label ?? "—",
          dojoAbbrev: entrant?.dojoAbbrev ?? "",
          played: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          points: 0,
          tied: false,
        },
      ];
    })
  );

  for (const match of matches) {
    const red = match.red.entrantId;
    const white = match.white.entrantId;
    if (!red || !white) continue;
    const redRow = rows.get(red);
    const whiteRow = rows.get(white);
    if (!redRow || !whiteRow) continue;
    if (match.state !== "completed" && !match.override) continue;

    redRow.played += 1;
    whiteRow.played += 1;
    redRow.points += match.score?.redIpponTotal ?? 0;
    whiteRow.points += match.score?.whiteIpponTotal ?? 0;

    const winner = effectiveWinner(match);
    if (winner === "red") {
      redRow.wins += 1;
      whiteRow.losses += 1;
    } else if (winner === "white") {
      whiteRow.wins += 1;
      redRow.losses += 1;
    } else {
      redRow.draws += 1;
      whiteRow.draws += 1;
    }
  }

  /**
   * Wins, then points, then **fewer losses** — the organizer's order, 2026-08-25.
   *
   * The third criterion is not redundant with the first two, which is why it
   * was worth adding. A draw is neutral, so two people can hold the same wins
   * and the same ippons and still have split their remaining matches
   * differently: one drew twice, the other lost twice. Fewer losses is the
   * better record and places higher.
   *
   * The name is the last resort and decides nothing real — it only keeps the
   * sort stable so a table does not reshuffle itself between two reads.
   */
  const sorted = [...rows.values()].sort(
    (a, b) =>
      b.wins - a.wins ||
      b.points - a.points ||
      a.losses - b.losses ||
      a.label.localeCompare(b.label)
  );

  sorted.forEach((row, index) => {
    row.place = index + 1;
    const above = sorted[index - 1];
    // Tied on **every** criterion that decides anything. A pair separated only
    // by their names is still a dead heat, and `resolveRef` leaves the slot
    // they qualify for blank so the shunin settles it rather than the
    // alphabet.
    if (
      above &&
      above.wins === row.wins &&
      above.points === row.points &&
      above.losses === row.losses
    ) {
      row.tied = true;
      above.tied = true;
    }
  });

  return sorted;
}

// ─────────────────────────────────────────────────────────────────────────────
// A stated order, step 3
// ─────────────────────────────────────────────────────────────────────────────

export interface StatedOrderResult {
  /** The table, with each settled run reordered and nothing else moved. */
  rows: StandingRow[];
  /** Runs a stated order decided, in the order it gave. */
  settled: { entrantIds: string[] }[];
  /**
   * Runs the **tiebreaker matches** decided, in the order they gave.
   *
   * Reported separately from `settled` because the two need different things
   * said about them: a daihyosen is on the page as a match and needs no line,
   * while a stated order is a judgement that has to be attributed. And a run in
   * here is not finished with — the organizer can still add another pairing,
   * and can still place a non-participant whose last place is a default rather
   * than a result.
   */
  decided: { entrantIds: string[] }[];
  /** Runs the record could not separate and nobody has settled. */
  unsettled: { entrantIds: string[] }[];
  /**
   * Orders that no longer apply, as they were stored.
   *
   * A corrected pool result has moved the tie out from under them. The record
   * decides again and the screen says so rather than the decision vanishing out
   * of a re-derivation.
   */
  stale: { entrantIds: string[] }[];
}

/** Level on every criterion the sort uses — which is what `tied` means. */
function level(a: StandingRow, b: StandingRow): boolean {
  return a.wins === b.wins && a.points === b.points && a.losses === b.losses;
}

/**
 * The dead heats in a table, as separate runs.
 *
 * **A group can hold more than one, and merging them would be the one thing
 * this feature must never do.** `groupStandings` flags a row `tied` when it
 * cannot be separated from the row *above* it, so in a four-person group where
 * the top two are level and the bottom two are level as well, all four rows
 * come back flagged. Reading that as a single tied set would let an order place
 * somebody who lost every match above somebody who won them — an order is only
 * safe because it can never move a row the record separated, and two runs
 * treated as one are exactly that.
 *
 * Runs are contiguous by construction: rows level on every criterion sort
 * adjacently, so nothing separated can sit between two rows that are not.
 */
export function tiedRuns(table: StandingRow[]): StandingRow[][] {
  const runs: StandingRow[][] = [];
  let current: StandingRow[] = [];
  for (const row of table) {
    if (current.length && level(current[current.length - 1], row)) {
      current.push(row);
      continue;
    }
    if (current.length > 1) runs.push(current);
    current = [row];
  }
  if (current.length > 1) runs.push(current);
  return runs;
}

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && new Set([...a, ...b]).size === a.length;

/** The run a stored order was given for, if the table still holds that run. */
function runFor(order: StatedGroupOrder, runs: StandingRow[][]): StandingRow[] | undefined {
  const run = runs.find((r) => sameSet(r.map((row) => row.entrantId), order.entrantIds));
  if (!run) return undefined;

  // And the same numbers it was stated against. A correction to a match between
  // two people *outside* the tie leaves a valid decision alone; one that changes
  // the tie discards it. That is the organizer's rule: *"if the pool result is
  // updated, then that should be the source of truth."*
  const now = [...run]
    .map((row) => ({
      entrantId: row.entrantId,
      wins: row.wins,
      points: row.points,
      losses: row.losses,
    }))
    .sort((a, b) => a.entrantId.localeCompare(b.entrantId));
  const then = [...order.against].sort((a, b) => a.entrantId.localeCompare(b.entrantId));
  const unchanged =
    now.length === then.length &&
    now.every(
      (row, i) =>
        row.entrantId === then[i].entrantId &&
        row.wins === then[i].wins &&
        row.points === then[i].points &&
        row.losses === then[i].losses
    );
  return unchanged ? run : undefined;
}

/**
 * The tiebreaker matches a group has been given, over one dead heat.
 *
 * `poolMatchesOf` is the pool; this is its opposite number — the matches that
 * exist *because* the pool could not decide, restricted to the entrants of one
 * run so a second group's daihyosen can never speak about this one.
 */
export function tiebreakMatchesOf(entrantIds: string[], matches: Match[]): Match[] {
  const inRun = new Set(entrantIds);
  return matches.filter(
    (m) =>
      m.stage === "tiebreak" &&
      m.red.entrantId != null &&
      m.white.entrantId != null &&
      inRun.has(m.red.entrantId) &&
      inRun.has(m.white.entrantId)
  );
}

/**
 * Layer two: the order the tiebreaker matches decided, within one dead heat.
 *
 * Returns the run re-ordered, or `undefined` when the matches settle nothing —
 * in which case layer three is asked, which is how a cycle that comes back
 * A–B–C–A still ends with somebody advancing.
 *
 * **Whoever did not fight is placed last.** The organizer's rule, 2026-08-26:
 * *"if you don't play in a 3 way tie, you are automatically lowest position
 * unless organizer changes it."* It also has to be stated explicitly, because
 * the arithmetic gets it backwards on its own: run `groupStandings` over two
 * tiebreak matches in a three-way and the person who never fought has **zero
 * losses** against the one who fought and lost, so a table that cannot tell
 * "did not lose" from "was not there" would rank the absentee higher.
 *
 * That last place is a **default, not a result**, which is the distinction the
 * whole ladder rests on: a stated order may move it, and may never contradict a
 * pairing that was actually fought.
 */
export function tiebreakOrder(
  entrants: BracketEntrant[],
  run: string[],
  matches: Match[]
): { order: string[]; decided: boolean } {
  const own = tiebreakMatchesOf(run, matches).filter(
    (m) => m.state === "completed" || m.override
  );
  if (!own.length) return { order: run, decided: false };

  const fought = new Set<string>();
  for (const m of own) {
    if (m.red.entrantId) fought.add(m.red.entrantId);
    if (m.white.entrantId) fought.add(m.white.entrantId);
  }

  const contenders = run.filter((id) => fought.has(id));
  const absent = run.filter((id) => !fought.has(id));

  // Read with the same function the pool uses, over the tiebreak matches alone
  // and over the people who actually fought them.
  const table = groupStandings(entrants, contenders, own);
  const stillLevel = tiedRuns(table).length > 0;
  if (stillLevel) return { order: run, decided: false };

  return { order: [...table.map((row) => row.entrantId), ...absent], decided: true };
}

/**
 * What the fought tiebreakers forbid: winner before loser, for each pairing.
 *
 * **Direct head-to-head only, never an inference.** *"The stated order is
 * always worse than actual match results"* — and a result is a thing that
 * happened between two people. That A beat B and B beat C is two results; that
 * A therefore beats C is a deduction, and deducing it here would forbid the
 * shunin from placing a cycle in the order they judge right, which is the one
 * case layer three exists for.
 */
export function tiebreakConstraints(run: string[], matches: Match[]): [string, string][] {
  const out: [string, string][] = [];
  for (const m of tiebreakMatchesOf(run, matches)) {
    if (m.state !== "completed" && !m.override) continue;
    const winner = effectiveWinner(m);
    if (winner !== "red" && winner !== "white") continue;
    const won = winner === "red" ? m.red.entrantId : m.white.entrantId;
    const lost = winner === "red" ? m.white.entrantId : m.red.entrantId;
    if (won && lost) out.push([won, lost]);
  }
  return out;
}

/** True when an order puts a loser above the person who beat them. */
function contradictsAResult(order: string[], constraints: [string, string][]): boolean {
  const at = new Map(order.map((id, i) => [id, i]));
  return constraints.some(([won, lost]) => {
    const w = at.get(won);
    const l = at.get(lost);
    return w != null && l != null && w > l;
  });
}

/**
 * Layer three: what the shunin said, over whoever the record could not separate.
 *
 * **Kept out of `groupStandings` on purpose.** That function is the record of
 * the pool and the organizer asked for it to stay one: *"leave the pool results
 * as is, and instead add a line."* The matrix goes on printing the pool's own
 * wins and points, and `tied` still says the pool could not separate them; this
 * decides which slot each of them fills.
 *
 * Three guards, and each is load-bearing:
 *
 *   - **Only within one tied run.** An order can never move somebody the record
 *     separated, and never reaches across two dead heats — see `tiedRuns`.
 *   - **The whole run, exactly once each.** A partial order is a second
 *     undefined state to reason about;
 *   - **The tie it was stated against, unchanged.** See `runFor`.
 *
 * When step 6 lands, the tiebreaker matches become layer two and run *before*
 * this — each layer speaks only about whoever the layer above could not
 * separate, so this one keeps working unchanged.
 */
export function applyStatedOrder(
  table: StandingRow[],
  stated: StatedGroupOrder[] | undefined,
  /**
   * The division's matches, so layer two can be asked before layer three.
   *
   * Optional because most callers have no tiebreakers to consider and the
   * answer is identical without them — but the two entrants and the whole
   * bracket are needed to read one, so they arrive together.
   */
  context?: { entrants: BracketEntrant[]; matches: Match[] }
): StatedOrderResult {
  const runs = tiedRuns(table);
  const orders = stated ?? [];

  const applied = new Map<string, string[]>();
  const fought = new Map<string, string[]>();
  const stale: { entrantIds: string[] }[] = [];

  /**
   * **Layer two runs first.** *"The tiebreaker match wins — the stated order is
   * always worse than actual match results."* A run the daihyosen settled is
   * settled, and the shunin line for it simply vanishes rather than going
   * stale: nothing was invalidated, a better answer arrived.
   *
   * But *"wins"* means **a fought pairing cannot be contradicted**, not that
   * layer three falls silent for the whole run. The other half of the
   * organizer's rule is *"if you don't play in a 3 way tie, you are
   * automatically lowest position **unless organizer changes it**"* — and being
   * placed last for not turning up is a **default, not a result**. So a stated
   * order still applies where it agrees with every pairing that was actually
   * fought, and is refused where it does not.
   */
  const constraints = new Map<string, [string, string][]>();
  if (context) {
    for (const run of runs) {
      const ids = run.map((row) => row.entrantId);
      constraints.set(run[0].entrantId, tiebreakConstraints(ids, context.matches));
      const decided = tiebreakOrder(context.entrants, ids, context.matches);
      if (decided.decided) fought.set(run[0].entrantId, decided.order);
    }
  }

  for (const order of orders) {
    const run = runFor(order, runs);
    const covers =
      run &&
      new Set(order.entrantIds).size === order.entrantIds.length &&
      sameSet(
        run.map((row) => row.entrantId),
        order.entrantIds
      );
    if (!covers || !run) {
      stale.push({ entrantIds: order.entrantIds });
      continue;
    }
    /**
     * An order that puts a loser above the person who beat them **vanishes** —
     * *"if there was a stated order, and then a match happens, then the
     * statement shunin-determined order should vanish, and the standings should
     * match what happened in the matches."*
     *
     * Not `stale`. That word is for a decision the record pulled out from under
     * — a corrected pool score — where the organizer needs telling because
     * their judgement no longer applies to anything. Here nothing is wrong and
     * nobody needs warning: the tie was settled on the floor instead, which is
     * the better answer and is already printed as a match.
     */
    if (contradictsAResult(order.entrantIds, constraints.get(run[0].entrantId) ?? [])) continue;
    applied.set(run[0].entrantId, order.entrantIds);
  }

  // Rebuild in place: each settled run is replaced by itself in the stated
  // order, and every row the record separated stays exactly where it put it.
  const byId = new Map(table.map((row) => [row.entrantId, row]));
  const rows: StandingRow[] = [];
  const settled: { entrantIds: string[] }[] = [];
  const decided: { entrantIds: string[] }[] = [];
  const unsettled: { entrantIds: string[] }[] = [];
  let index = 0;

  while (index < table.length) {
    const run = runs.find((r) => r[0].entrantId === table[index].entrantId);
    if (!run) {
      rows.push(table[index]);
      index += 1;
      continue;
    }
    // The stated order first where one survived the constraints: it is the
    // later, more specific judgement, and by now it is known to agree with
    // every pairing that was fought. Layer two otherwise.
    const byShunin = applied.get(run[0].entrantId);
    const order = byShunin ?? fought.get(run[0].entrantId);
    if (order) {
      for (const id of order) rows.push(byId.get(id)!);
      // Only a *stated* order is reported as settled — that list drives the
      // "shunin-determined order" line, and a run the daihyosen decided needs
      // no line, because its result is on the page like any other match.
      if (byShunin) settled.push({ entrantIds: order });
      else decided.push({ entrantIds: order });
    } else {
      rows.push(...run);
      unsettled.push({ entrantIds: run.map((row) => row.entrantId) });
    }
    index += run.length;
  }

  return {
    rows: rows.map((row, i) => ({ ...row, place: i + 1 })),
    settled,
    decided,
    unsettled,
    stale,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Placings
// ─────────────────────────────────────────────────────────────────────────────

export interface DerivedPlacing {
  place: "first" | "second" | "third";
  entrantId: string;
  label: string;
  dojoAbbrev: string;
  /** How the app worked it out, shown next to the proposal on the results screen. */
  because: string;
}

/**
 * What the results screen proposes, from what has actually been fought.
 *
 * A proposal, never a commitment — the results screen shows these pre-filled
 * and every one is editable, because the day produces things a bracket cannot
 * model: a withdrawal between the semifinal and the final, a division merged at
 * 9am, a placing agreed by the shinpan-cho. What this must never do is invent a
 * placing that was not decided on the floor, so an undecided match yields
 * nothing rather than a guess.
 *
 * **Kendo awards two third places.** Both losing semifinalists take third and no
 * play-off is held, unless the division explicitly asked for one.
 */
export function derivePlacings(
  division: Division,
  bracket: Bracket,
  matches: Match[]
): DerivedPlacing[] {
  const byId = new Map(bracket.entrants.map((e) => [e.id, e]));
  const describe = (entrantId: string, place: DerivedPlacing["place"], because: string) => {
    const entrant = byId.get(entrantId);
    if (!entrant) return null;
    return {
      place,
      entrantId,
      label: entrant.label,
      dojoAbbrev: entrant.dojoAbbrev,
      because,
    } satisfies DerivedPlacing;
  };

  const out: DerivedPlacing[] = [];
  const push = (placing: DerivedPlacing | null) => {
    if (placing && !out.some((p) => p.entrantId === placing.entrantId)) out.push(placing);
  };

  const final = matches.find((m) => m.stage === "final");
  if (final && isDecided(final)) {
    const winner = winningEntrantId(final);
    const loser = losingEntrantId(final);
    if (winner) push(describe(winner, "first", "won the final"));
    if (loser) push(describe(loser, "second", "lost the final"));
  }

  const thirdPlace = matches.find((m) => m.stage === "third-place");
  if (thirdPlace && isDecided(thirdPlace)) {
    const winner = winningEntrantId(thirdPlace);
    if (winner) push(describe(winner, "third", "won the third-place match"));
  } else {
    // No play-off: both losing semifinalists are third, which is what kendo
    // does and what results sheets record.
    for (const semi of matches.filter((m) => m.stage === "semifinal")) {
      if (!isDecided(semi)) continue;
      const loser = losingEntrantId(semi);
      if (loser) push(describe(loser, "third", "lost a semifinal"));
    }
  }

  // A pure round-robin with no knockout is placed off the table instead.
  if (!out.length && bracket.groups?.length === 1 && division.format?.type === "round-robin") {
    const group = bracket.groups[0];
    // **`poolMatchesOf`, not every match.** The same fault the public matrix
    // had: a final between two people from the group would count as a pool win
    // and place the wrong person first.
    const table = groupStandings(
      bracket.entrants,
      group.entrantIds,
      poolMatchesOf(group.entrantIds, matches)
    );
    // The same ladder the advancement slots use, so a proposal and a filled
    // slot cannot disagree about who came first — *"placing should be off the
    // layered order (include tiebreakers or order designation)"*.
    const settled = applyStatedOrder(table, group.statedOrders, {
      entrants: bracket.entrants,
      matches,
    });
    const decided = settled.rows.filter((row) => row.played > 0);
    const byShunin = new Set(settled.settled.flatMap((run) => run.entrantIds));
    const byDaihyosen = new Set(
      tiedRuns(table)
        .filter((run) => tiebreakOrder(bracket.entrants, run.map((r) => r.entrantId), matches).decided)
        .flatMap((run) => run.map((r) => r.entrantId))
    );
    const places = ["first", "second", "third"] as const;
    decided.slice(0, 3).forEach((row, index) => {
      push(
        describe(
          row.entrantId,
          places[index],
          byDaihyosen.has(row.entrantId)
            ? "decided by a tiebreaker"
            : byShunin.has(row.entrantId)
              ? "shunin-determined order"
              : row.tied
                ? "level on the table — needs a decision"
                : `${row.wins} wins, ${row.points} points`
        )
      );
    });
  }

  return out;
}
