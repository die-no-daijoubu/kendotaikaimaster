/**
 * Turning a draw into something printable — rounds, blocks and the diagram geometry.
 *
 * Split out of `brackets.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import type { BracketEntrant, MatchSide, MatchStage } from "@/types";


import { TBD, sideFor } from "./seeding";

/** Just enough of a match to lay it out. Keeps this usable from the client. */
export interface TreeMatch {
  id: string;
  sequence: number;
  redLabel: string;
  whiteLabel: string;
  redSourceRef?: string;
  whiteSourceRef?: string;
  splitLabel?: string;
  /**
   * How it ended, where it has ended — `effectiveWinner`'s answer, so an
   * override beats a forfeit beats the arithmetic.
   *
   * **The winner's *name* is not a second field.** It is `redLabel` or
   * `whiteLabel`, chosen by this, because two fields that must agree about who
   * won are two chances to disagree — and a bracket that names one winner on
   * the line and bolds the other is worse than one that says nothing.
   *
   * `"draw"` writes nothing on the line. It is a real outcome in pool play and
   * never in a knockout, where somebody has to advance; the slot the draw feeds
   * stays waiting, which is true and is what makes an organizer settle it.
   */
  winner?: "red" | "white" | "draw";
}

export interface TreeColumn {
  /** 1 is the first matches played, counting up toward the final. */
  round: number;
  matches: TreeMatch[];
}

/**
 * The match a `sourceRef` points at, if it is one.
 *
 * `"winner of a-r1m2"` names a *slot*; match ids are `"<division>__<slot>"`.
 * Exported because the sheet has to print "Winner of 3" against an empty line —
 * a blank tells a court manager nothing, and the number is what the printed
 * bracket has always used.
 */
export function feederIdOf(divisionId: string, sourceRef: string | undefined): string | null {
  const slot = sourceRef && /^winner of (.+)$/.exec(sourceRef)?.[1];
  return slot ? `${divisionId}__${slot}` : null;
}

/**
 * Whether these matches form a tree at all.
 *
 * A round-robin has no `sourceRef` anywhere: every match is two named people,
 * and the printed sheet is a *matrix* with a match order beneath it, not a
 * ladder. Rendering it as one column and calling that column "Final" — which is
 * what naming columns by position does — is worse than saying plainly that it
 * is a group.
 */
export function isElimination(divisionId: string, matches: TreeMatch[]): boolean {
  return matches.some(
    (m) =>
      feederIdOf(divisionId, m.redSourceRef) !== null ||
      feederIdOf(divisionId, m.whiteSourceRef) !== null
  );
}

/**
 * A lookup from a `sourceRef` to the match it names, for one division's set.
 *
 * The same three lines were being written in every function that walks a draw,
 * and each copy had to remember that a ref like `"A1"` or `"seed 4"` names a
 * *position* rather than a match and must come back undefined.
 */
function feederLookup(divisionId: string, matches: TreeMatch[]) {
  const byId = new Map(matches.map((m) => [m.id, m]));
  return (ref: string | undefined): TreeMatch | undefined => {
    const id = feederIdOf(divisionId, ref);
    return id ? byId.get(id) : undefined;
  };
}

/**
 * How many matches deep each match sits: its column on the sheet.
 *
 * A match that only ever meets entrants is 1, and one fed by a round-2 match is
 * 3. Derived from `sourceRef` — `"winner of <slot>"` — rather than from `stage`,
 * because stage names the *importance* of a match and not its position. A
 * two-split division has two semifinals in different columns of their own
 * sub-brackets and one final after both, and grouping by stage would put the
 * first-round matches of a four-entry split beside the first round of a
 * sixteen-entry one.
 *
 * Byes never appear, which is why a column can be shorter than a power of two:
 * "K. Oda vs Bye" is not a match anybody fights.
 */
function matchDepths(divisionId: string, matches: TreeMatch[]): Map<string, number> {
  const feederOf = feederLookup(divisionId, matches);
  const depth = new Map<string, number>();

  const resolve = (match: TreeMatch, seen: Set<string>): number => {
    const cached = depth.get(match.id);
    if (cached != null) return cached;
    // A cycle cannot happen in a generated draw, but a hand-edited document is
    // not worth hanging the page over.
    if (seen.has(match.id)) return 1;
    seen.add(match.id);

    const feeders = [feederOf(match.redSourceRef), feederOf(match.whiteSourceRef)].filter(
      (m): m is TreeMatch => Boolean(m)
    );
    const value = feeders.length ? 1 + Math.max(...feeders.map((f) => resolve(f, seen))) : 1;
    depth.set(match.id, value);
    return value;
  };

  for (const match of matches) resolve(match, new Set());
  return depth;
}

/**
 * Group a division's matches into the columns a bracket sheet is drawn in.
 *
 * Used for the numbered column headings above the drawn tree. The geometry —
 * which line joins which — is `bracketDiagram`; this is only the grouping.
 */
export function bracketRounds(divisionId: string, matches: TreeMatch[]): TreeColumn[] {
  const depth = matchDepths(divisionId, matches);

  const columns = new Map<number, TreeMatch[]>();
  for (const match of matches) {
    const round = depth.get(match.id) ?? 1;
    const list = columns.get(round) ?? [];
    list.push(match);
    columns.set(round, list);
  }

  return [...columns.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([round, list]) => ({
      round,
      // Playing order within a column, which is what the printed sheet numbers.
      matches: [...list].sort((a, b) => a.sequence - b.sequence),
    }));
}

export interface TreeBlock<T extends TreeMatch = TreeMatch> {
  /** "A", "B", … or `null` for everything after the splits converge. */
  splitLabel: string | null;
  matches: T[];
}

/**
 * One block per split, because that is how the sheet is drawn and read.
 *
 * A four-split division is four separate little brackets that feed two
 * semifinals and a final. Laying them out as one set of columns interleaves
 * four courts down the page: round 1 of split A sits beside round 1 of split D,
 * and the reader has to hold four sub-brackets in their head at once. The
 * printed program never did that, and neither should this.
 *
 * Finals last. The matches that belong to no split — the final, the third-place
 * — converge *after* every split, and an empty label sorts first, which put the
 * final at the top of the page above the rounds that feed it.
 */
export function bracketBlocks<T extends TreeMatch>(matches: T[]): TreeBlock<T>[] {
  const groups = new Map<string, T[]>();
  for (const match of matches) {
    const key = match.splitLabel ?? "";
    const list = groups.get(key) ?? [];
    list.push(match);
    groups.set(key, list);
  }

  return [...groups.entries()]
    .sort((a, b) => {
      if (!a[0]) return 1;
      if (!b[0]) return -1;
      return a[0].localeCompare(b[0]);
    })
    .map(([label, list]) => ({ splitLabel: label || null, matches: list }));
}

/**
 * The knockout that hangs off a group table.
 *
 * A round-robin or seeded division is a matrix *and* a small bracket: the table
 * decides who is 1st and 2nd, and then they fight. A printed program draws both
 * on the one sheet — Girls Senior Youth is the matrix with `1 — Final* — 2`
 * under it, and Women's Senior is the seeding table with `Seed #` 1/4 and 3/2
 * meeting at SF1 and SF2. The matrix alone stops at the point the division is
 * actually decided.
 *
 * Pool and seeding matches are the table; everything else is the bracket. Taken
 * from `stage` rather than from `sourceRef` because this is the one question
 * stage genuinely answers — which half of the sheet a match belongs on — and a
 * knockout's sources are positions like `"A1"`, which name no match at all.
 *
 * **A tiebreaker is neither.** It is not part of the round-robin — the matrix is
 * the record of the pool and a daihyosen is a separate layer over it — and it
 * has no line into the finals block, so drawing it would put a stray junction
 * beside the semifinals with nothing feeding it and nothing fed by it.
 *
 * This is where this function stops being the same test as `isKnockoutStage`,
 * which asks whether a match must produce a winner and answers **yes** for a
 * tiebreaker. Identical bodies, different questions; is the first
 * match that needed them to disagree.
 */
export function knockoutMatches<T extends { stage: MatchStage }>(matches: T[]): T[] {
  return matches.filter(
    (m) => m.stage !== "pool" && m.stage !== "seeding" && m.stage !== "tiebreak"
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Drawing a draw as a tree
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A line on the left of the sheet: somebody's name, or a slot waiting on one.
 *
 * `y` is in **rows**, measured from the top of the block, and is the centre of
 * the row — so a line drawn at `y` meets the middle of the name box.
 */
export interface DiagramSlot {
  /** 0-based, and every slot has one of its own. */
  row: number;
  y: number;
  /** The match this slot feeds, and which corner of it. */
  matchId: string;
  side: "red" | "white";
  label: string;
  /** "A1", "seed 4", "winner of A" — set when no one is known yet. */
  sourceRef?: string;
}

/** Where two lines meet: one match, drawn as a bracket's junction. */
export interface DiagramJoin {
  id: string;
  /** 1 is the leftmost column of junctions. Column 0 is the names. */
  column: number;
  /** Centre of the junction, in rows. Where the winner's line leaves. */
  y: number;
  /** Where each incoming line meets the junction, and the column it comes from. */
  redY: number;
  redFrom: number;
  whiteY: number;
  whiteFrom: number;
  /** Nothing else feeds from this one, so it draws its own outgoing line. */
  root: boolean;
  /**
   * The winner, to be written along the line leaving this junction — which is
   * what a court table does to a paper bracket with a pen.
   *
   * Absent while the match is unfought, and absent on a draw. `side` is which
   * corner of the **next** match they take, so the sheet can say which tasuki
   * to wear in a round nobody has been drawn into yet; absent on a root, where
   * there is no next match.
   */
  advance?: { label: string; side?: "red" | "white" };
}

export interface BracketDiagram {
  slots: DiagramSlot[];
  joins: DiagramJoin[];
  /** Height of the block, in rows. One row per slot, always. */
  rows: number;
  /** How many columns of junctions sit to the right of the names. */
  columns: number;
}

/**
 * The geometry of a drawn bracket: where every name sits and what joins what.
 *
 * **Positions come from the leaves, never from the round.** That is the whole
 * trick, and it is what an earlier version got wrong. Spacing a round evenly and
 * assuming the next one is half its size works only for a full draw: byes are
 * absent, because nobody fights one, so eleven entrants produce rounds of 3, 4,
 * 2, 1 and a round is routinely *larger* than the one before it. Any layout
 * derived from "round `n` has 2^k matches" tears itself apart on the first
 * division with an odd entry, which here is most of them.
 *
 * Laying out by leaves has no such assumption. Every slot — a person, or a
 * position like "A1" still waiting on a table — takes exactly one row, in the
 * order a depth-first walk of the tree reaches it. A junction then sits at the
 * midpoint of the two things it joins, whatever those are. A competitor who drew
 * a bye is simply a leaf whose parent is a second-round match: on the printed
 * Men's Kyu sheet that is Emery Cromwell, one name in the left-hand column
 * like everybody else, with a line running straight across to match 5. Nothing
 * about that case is special, and nothing here treats it as such.
 *
 * Pure, and deliberately so — `npm run verify:brackets` checks the shape of the
 * drawing without a browser, and the screen and the printed sheet are the same
 * component reading the same numbers.
 */
export function bracketDiagram(divisionId: string, matches: TreeMatch[]): BracketDiagram {
  const feederOf = feederLookup(divisionId, matches);
  const depth = matchDepths(divisionId, matches);

  // A match nothing else feeds from is the top of a tree, and draws the line
  // that leaves it. There can be more than one per block: the third-place match
  // hangs off the same finals block as the final and feeds nothing.
  const consumed = new Set<string>();
  for (const match of matches) {
    for (const ref of [match.redSourceRef, match.whiteSourceRef]) {
      const feeder = feederOf(ref);
      if (feeder) consumed.add(feeder.id);
    }
  }

  const slots: DiagramSlot[] = [];
  const joins: DiagramJoin[] = [];
  const placed = new Map<string, number>();
  let nextRow = 0;

  /**
   * Which corner of the next match a feeder's winner takes.
   *
   * Recorded on the way *down*, because that is the only moment both halves are
   * in hand: `place` knows the side it is descending into, and the feeder's own
   * join is pushed before its parent's exists. Read back in one pass at the end
   * rather than threaded through the recursion.
   */
  const nextSideOf = new Map<string, "red" | "white">();
  const byId = new Map(matches.map((m) => [m.id, m]));

  /** Lay a match out, and everything feeding it, returning its centre. */
  const place = (match: TreeMatch, open: Set<string>): number => {
    const already = placed.get(match.id);
    if (already != null) return already;
    open.add(match.id);

    const ends = (["red", "white"] as const).map((side) => {
      const ref = side === "red" ? match.redSourceRef : match.whiteSourceRef;
      const feeder = feederOf(ref);
      // `open` is the cycle guard: a hand-edited document that feeds itself
      // gets drawn as an ordinary waiting slot rather than hanging the page.
      if (feeder && !open.has(feeder.id)) {
        nextSideOf.set(feeder.id, side);
        return { y: place(feeder, open), from: depth.get(feeder.id) ?? 1 };
      }
      const row = nextRow;
      nextRow += 1;
      slots.push({
        row,
        y: row + 0.5,
        matchId: match.id,
        side,
        label: side === "red" ? match.redLabel : match.whiteLabel,
        ...(ref ? { sourceRef: ref } : {}),
      });
      return { y: row + 0.5, from: 0 };
    });

    open.delete(match.id);
    const y = (ends[0].y + ends[1].y) / 2;
    placed.set(match.id, y);
    joins.push({
      id: match.id,
      column: depth.get(match.id) ?? 1,
      y,
      redY: ends[0].y,
      redFrom: ends[0].from,
      whiteY: ends[1].y,
      whiteFrom: ends[1].from,
      root: !consumed.has(match.id),
    });
    return y;
  };

  // Roots in playing order, so a block reads top to bottom the way it is fought.
  const roots = matches
    .filter((m) => !consumed.has(m.id))
    .sort((a, b) => a.sequence - b.sequence);
  for (const root of roots) place(root, new Set());
  // Anything a root could not reach is still somebody's match, and a sheet that
  // silently drops it is worse than one that draws it on its own.
  for (const match of matches) if (!placed.has(match.id)) place(match, new Set());

  // Who to write on each outgoing line. One pass at the end, because a join is
  // pushed before the match that consumes it has been laid out.
  for (const join of joins) {
    const match = byId.get(join.id);
    const label =
      match?.winner === "red"
        ? match.redLabel
        : match?.winner === "white"
          ? match.whiteLabel
          : undefined;
    if (!label) continue;
    const side = nextSideOf.get(join.id);
    join.advance = { label, ...(side ? { side } : {}) };
  }

  return {
    slots,
    joins,
    rows: nextRow,
    columns: joins.reduce((widest, join) => Math.max(widest, join.column), 0),
  };
}

/** Turn a `winnerRef` from `eliminationTree` back into a side of a later match. */
export function refToSide(ref: string, entrants: BracketEntrant[], describe: string): MatchSide {
  if (ref.startsWith("entrant:")) {
    const entrant = entrants.find((e) => e.id === ref.slice("entrant:".length));
    if (entrant) return sideFor(entrant);
  }
  return TBD(describe);
}
