/**
 * Seeding and line assignment: who meets whom, and where the byes go.
 *
 * Split out of `brackets.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import type { Bracket, BracketEntrant, CourtId, Match, MatchSide, MatchStage, RankValue } from "@/types";

/** One competitor or team, before the draw decides where they go. */
export interface DrawEntrant {
  kind: "individual" | "team";
  registrationId?: string;
  teamId?: string;
  /** "Kei Watanabe" or "AKC A". Denormalized onto the bracket for print. */
  label: string;
  /** "AKC", or "AKC/BAY" for a composite team. */
  dojoAbbrev: string;
  rankValue: RankValue;
  /**
   * Where they finished in this division last year: 1, 2 or 3.
   *
   * Outranks grade in the draw. Last year's final four are the closest thing to
   * a real seeding anybody has — grade is a proxy for strength and a placing is
   * a measurement of it — and putting the returning champion and runner-up in
   * the same half is the one draw everybody notices. Kendo awards two thirds,
   * so a division can have four seeds and only three distinct places.
   *
   * Absent for anybody who did not place, did not enter last year, or could not
   * be matched to a name on the sheet. See `matchPriorPlacings`.
   */
  priorPlace?: 1 | 2 | 3;
}

/** A match as generated: the stored shape minus the fields Firestore adds. */
export type DrawMatch = Omit<Match, "createdAt" | "updatedAt">;

export interface DrawResult {
  bracket: Bracket;
  matches: DrawMatch[];
  /**
   * Things worth saying out loud about the draw that produced. Never a refusal
   * — a bracket an organizer can see and fix beats an error message.
   */
  problems: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Seeding
// ─────────────────────────────────────────────────────────────────────────────

export function nextPowerOfTwo(n: number): number {
  let size = 1;
  while (size < n) size *= 2;
  return size;
}

/**
 * Standard bracket slot order: which seed sits in each line of the sheet.
 *
 * `seedOrder(8)` is `[1, 8, 4, 5, 2, 7, 3, 6]` — seed 1 meets seed 8, and the
 * top two seeds cannot meet before the final. Built by reflection rather than
 * written out, because a hand-typed table for 32 is a transcription error
 * waiting to put two 7 Dans in the first round.
 */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const round = order.length * 2;
    const next: number[] = [];
    for (const seed of order) {
      next.push(seed, round + 1 - seed);
    }
    order = next;
  }
  return order;
}

/**
 * Rank descending, then name. Ties broken by label so the draw is stable —
 * `Array.prototype.sort` is not required to preserve the order of equal
 * elements across engines, and an unstable draw is a draw that changes when
 * nothing did.
 */
/**
 * Draw order: last year's placings first, then grade, then the name.
 *
 * A placing is a measurement of strength; a grade is a proxy for it. Where both
 * exist the measurement wins, so the returning 1st, 2nd and two 3rds take seeds
 * one to four whatever their grades are — which is what keeps the champion and
 * the runner-up in opposite halves.
 *
 * The name is the final tiebreak, and it is what makes the draw *deterministic*:
 * the same entrants always produce the same bracket, so regenerating after a
 * withdrawal does not silently reshuffle everybody else.
 */
export function bySeedStrength(a: DrawEntrant, b: DrawEntrant): number {
  const placeA = a.priorPlace ?? Number.POSITIVE_INFINITY;
  const placeB = b.priorPlace ?? Number.POSITIVE_INFINITY;
  return (
    placeA - placeB || b.rankValue - a.rankValue || a.label.localeCompare(b.label)
  );
}

/** Every dojo an entrant draws on. "AKC/BAY" is two clubs, not one. */
export function dojosOf(abbrev: string): string[] {
  return abbrev
    .split(/[/+]/)
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean);
}

function sharesDojo(a: string, b: string): boolean {
  const left = new Set(dojosOf(a));
  return dojosOf(b).some((d) => left.has(d));
}

/**
 * Deal the field across split brackets so each court gets comparable strength.
 *
 * Snaked — 1,2,3,4 then 4,3,2,1 — rather than dealt straight round-robin. A
 * straight deal gives split A seeds 1, 5, 9 and split D seeds 4, 8, 12, which
 * stacks one court and hollows out another. Snaking is what every seeded
 * multi-pool draw does, for exactly this reason.
 */
export function snakeSplit<T>(ordered: T[], splits: number): T[][] {
  const buckets: T[][] = Array.from({ length: splits }, () => []);
  ordered.forEach((item, index) => {
    const row = Math.floor(index / splits);
    const column = index % splits;
    buckets[row % 2 === 0 ? column : splits - 1 - column].push(item);
  });
  return buckets;
}

/**
 * Spread each club across the split brackets, without disturbing the snake.
 *
 * `snakeSplit` balances *strength* across the courts and is blind to clubs, so
 * four BRC entrants can land two-and-two or four-and-nothing depending only on
 * where they sorted. A printed program is not blind to it: in Men's Kyu every
 * club with more than one entrant is split across the two courts — seven clubs,
 * seven splits, no exceptions — and that is the strongest single pattern in the
 * whole printed draw.
 *
 * The repair swaps two entrants **at the same index in their buckets**, which
 * is what makes it safe: index k in bucket i and index k in bucket j came off
 * the same pass of the snake, so exchanging them leaves every court's strength
 * profile exactly as it was and changes only which club is where.
 *
 * Hill-climbing on the number of same-club pairs sharing a court, taking any
 * swap that reduces it. Capped rather than solved: a division that is three
 * clubs deep has no arrangement without a shared court, and must not spin
 * looking for one.
 */
export function spreadDojosAcrossSplits<T extends { dojoAbbrev: string }>(
  buckets: T[][]
): T[][] {
  if (buckets.length < 2) return buckets;
  const out = buckets.map((bucket) => [...bucket]);

  /** Same-club pairs sharing a bucket, summed over every bucket. */
  const cost = () => {
    let total = 0;
    for (const bucket of out) {
      for (let i = 0; i < bucket.length; i += 1) {
        for (let j = i + 1; j < bucket.length; j += 1) {
          if (sharesDojo(bucket[i].dojoAbbrev, bucket[j].dojoAbbrev)) total += 1;
        }
      }
    }
    return total;
  };

  const rows = Math.max(...out.map((b) => b.length));
  for (let pass = 0; pass < 4; pass += 1) {
    const before = cost();
    if (before === 0) break;

    for (let row = 0; row < rows; row += 1) {
      for (let i = 0; i < out.length; i += 1) {
        for (let j = i + 1; j < out.length; j += 1) {
          if (out[i][row] == null || out[j][row] == null) continue;
          const was = cost();
          [out[i][row], out[j][row]] = [out[j][row], out[i][row]];
          if (cost() >= was) [out[i][row], out[j][row]] = [out[j][row], out[i][row]];
        }
      }
    }

    if (cost() >= before) break;
  }

  return out;
}

/**
 * The round two slots of a bracket would meet in. 1 is the first round.
 *
 * Slot 0 and slot 1 meet immediately; slot 0 and slot 2 meet one round later.
 * Halving both until they land in the same sub-tree counts the rounds between
 * them, which is the only thing "as far apart as possible" can mean on a tree.
 */
export function meetRound(slotA: number, slotB: number): number {
  let a = slotA;
  let b = slotB;
  let round = 0;
  while (a !== b) {
    a = Math.floor(a / 2);
    b = Math.floor(b / 2);
    round += 1;
  }
  return round;
}

/**
 * Push same-dojo entrants apart within one bracket.
 *
 * Seeding alone does not do it: two AKC 3 Dans of equal grade land next to each
 * other in the ordering and then meet in round one, which is the one match the
 * draw exists to avoid — they train together every week and one of them is out
 * of the tournament before meeting anybody else.
 *
 * **The target is the round they first *could* meet, pushed as deep as the
 * bracket allows**, rather than clearing round one and stopping. The sample
 * program is the argument: BRC is the only club with two entrants on one Men's
 * Kyu court, twice over, and both times they sit in opposite halves and can
 * only meet in that court's own final. Men's 3 Dan spreads three TKC and three
 * AKC entrants across four quarters.
 *
 * The repair stays small and explicable: swap two entrants, nearest in
 * strength first, and keep the swap only if the whole arrangement improves.
 * An organizer still reviews the collision matrix and can swap by hand — a
 * clever global optimiser produces draws nobody can explain to the dojo that
 * lost the argument, so this hill-climbs and stops rather than solving.
 */
export function separateDojos(ordered: DrawEntrant[]): DrawEntrant[] {
  const seats = [...ordered];
  const size = nextPowerOfTwo(seats.length);
  /**
   * Entrant index — line, from the same function the tree is drawn with.
   *
   * One statement of it, because two were a bug: this measured how far apart
   * clubmates were straight off `seedOrder` while `eliminationTree` drew the
   * tree from `byeLines`, so the moment the two disagreed the separation was
   * optimising an arrangement nobody was going to fight. The map is a
   * property of the bracket's shape, not of who is in it, so it does not
   * change as entrants are swapped between indices.
   */
  const lines = lineAssignment(size, seats.length);


  /**
   * Push every clubmate meeting as late as the bracket allows.
   *
   * Round one is the collision worth most — they train together daily and one
   * of them is out immediately — but it is not the only one worth anything,
   * which is what an earlier version of this rule assumed.
   *
   * Candidate swaps are tried **nearest in strength first**, so the fix costs
   * as little seeding integrity as it can: swapping two 4 Dans changes nothing
   * anybody would notice, and swapping a 4 Dan for a 7 Dan changes the shape of
   * the draw. An equal-rank swap is free and is always preferred.
   *
   * Repeated until nothing improves, because one swap can create a collision
   * elsewhere — the single pass this replaced left eleven of them across the
   * full card. Capped, because a division where every entrant is from one dojo
   * has no arrangement without a collision and must not spin.
   */
  /**
   * What this arrangement costs, in clubmates meeting early.
   *
   * Weighted `4 ** (rounds - round)`, and the base is load-bearing. At base 2
   * one round-one clash costs exactly what two round-two clashes cost, so the
   * swap trading one for two is not an *improvement*, and a hill-climb that
   * needs strict improvement stops with a clubmate pairing still on the sheet.
   * At base 4 an earlier meeting outweighs any number of later ones, so the
   * earliest collision is always the one being fixed.
   *
   * A pair that cannot meet at all is not in this bracket together and costs
   * nothing.
   */
  const rounds = Math.max(1, Math.round(Math.log2(size)));
  const cost = () => {
    let total = 0;
    for (let a = 0; a < seats.length; a += 1) {
      for (let b = a + 1; b < seats.length; b += 1) {
        if (!sharesDojo(seats[a].dojoAbbrev, seats[b].dojoAbbrev)) continue;
        const slotA = lines[a];
        const slotB = lines[b];
        if (slotA == null || slotB == null) continue;
        total += 4 ** (rounds - meetRound(slotA, slotB));
      }
    }
    return total;
  };

  /**
   * The top two seeds never move.
   *
   * Their positions are the one thing the standard slot order exists to
   * guarantee — opposite halves — and they are already as far apart as the
   * bracket goes, so a dojo repair that relocates them has fixed the smaller
   * problem by causing the larger one.
   */
  const pinned = (index: number) => index < 2;

  for (let pass = 0; pass < 6; pass += 1) {
    if (cost() === 0) break;
    let improved = false;

    for (let a = 0; a < seats.length; a += 1) {
      if (pinned(a)) continue;

      /** Nearest in strength first, so a fix costs as little seeding as it can. */
      const candidates = seats
        .map((_, index) => index)
        .filter((index) => index !== a && !pinned(index))
        .sort(
          (x, y) =>
            Math.abs(seats[x].rankValue - seats[a].rankValue) -
            Math.abs(seats[y].rankValue - seats[a].rankValue)
        );

      for (const b of candidates) {
        const was = cost();
        [seats[a], seats[b]] = [seats[b], seats[a]];
        if (cost() < was) {
          improved = true;
          break;
        }
        [seats[a], seats[b]] = [seats[b], seats[a]];
      }
    }

    if (!improved) break;
  }

  return seats;
}

// ─────────────────────────────────────────────────────────────────────────────
// Round-robin order
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The printed match order for a group: `1: A-B, 2: C-D, 3: C-A, 4: B-D, …`
 *
 * The circle method — fix the first player, rotate the rest, pair inward — with
 * **the rotation advanced one step before the first round**. That single offset
 * is not a fudge: without it the method produces the same rounds in a different
 * order, and with it the output matches the sample program *exactly* for the
 * four-player Freshman Youth matrix and for both Junior Youth groups (three
 * players and four). `npm run verify:brackets` asserts all three against the
 * transcribed numbers.
 *
 * The ordering is not cosmetic, which is why it is worth matching. Within a
 * round nobody appears twice, so every entrant gets a full round of rest
 * between matches. Pairing adjacent players instead — `(0,1), (2,3), …` —
 * reproduces the four-player sheet just as well and then silently repeats a
 * pairing at six entrants, which is the kind of bug that surfaces only in the
 * year a division grows.
 *
 * An odd group gets a ghost, whose matches are dropped. That is the bye
 * rotating through the field, which is what a real round-robin does.
 *
 * **Which side is red is meaningful, and follows two rules.** Red is whoever
 * comes first in the seeding, *unless* one of the two fought the match
 * immediately before — then that player keeps the side they were just on, and
 * the other takes the other side. Somebody fighting back to back does not swap
 * ends and change colour between them; they stay put and carry on.
 *
 * This is read off the printed sheets rather than invented. Their own
 * red-white order is `1: A-B, 2: C-D, 3: C-A, 4: B-D, 5: A-D, 6: B-C` — and
 * the only two matches whose sides do not follow the seeding are 3 and 5,
 * which are exactly the two where a player is carrying on from the match
 * before (C from 2, D from 4). The same rule reproduces both Junior Youth
 * groups' sides exactly, three players and four. `verify:brackets` asserts all
 * three **in order**, red against red; before this rule they could only be
 * asserted as unordered pairs.
 *
 * At most one player can carry over, so the two rules never argue: two matches
 * sharing *both* players would be the same pairing twice, which a round-robin
 * does not contain.
 */
export function roundRobinOrder(ids: string[]): [string, string][] {
  // A NUL prefix, written as an escape rather than a raw byte in the source:
  // the byte made every grep treat this file as binary, and "stripping the
  // corruption" silently turned the sentinel into the plausible id "ghost".
  const GHOST = "\u0000ghost";
  const field = ids.length % 2 === 1 ? [...ids, GHOST] : [...ids];
  if (field.length < 2) return [];

  const [fixed, ...rotating] = field;
  // The offset described above. Applied before the first round, not after it.
  rotating.push(rotating.shift()!);

  // The pairings first, in playing order. Which of the two is red is decided
  // afterwards, because it depends on the match before this one.
  const pairs: [string, string][] = [];

  for (let round = 0; round < field.length - 1; round += 1) {
    const arrangement = [fixed, ...rotating];
    for (let i = 0; i < arrangement.length / 2; i += 1) {
      const one = arrangement[i];
      const other = arrangement[arrangement.length - 1 - i];
      if (one === GHOST || other === GHOST) continue;
      pairs.push([one, other]);
    }
    // Rotate left, keeping the fixed player in place.
    rotating.push(rotating.shift()!);
  }

  return withSides(pairs, ids);
}

/**
 * Decide red and white for each pairing, in playing order.
 *
 * Seeding order decides it, and a player carrying on from the match before
 * overrides that by keeping the side they are already standing on. See
 * `roundRobinOrder` above for why the two rules cannot conflict.
 */
function withSides(pairs: [string, string][], ids: string[]): [string, string][] {
  const seat = new Map(ids.map((id, i) => [id, i]));
  const out: [string, string][] = [];
  let previous: [string, string] | undefined;

  for (const pair of pairs) {
    const [first, second] = [...pair].sort(
      (a, b) => (seat.get(a) ?? 0) - (seat.get(b) ?? 0)
    );
    let red = first;
    let white = second;

    if (previous) {
      const [wasRed, wasWhite] = previous;
      if (pair.includes(wasRed)) {
        red = wasRed;
        white = red === first ? second : first;
      } else if (pair.includes(wasWhite)) {
        white = wasWhite;
        red = white === first ? second : first;
      }
    }

    out.push([red, white]);
    previous = [red, white];
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Building matches
// ─────────────────────────────────────────────────────────────────────────────

export const BYE: MatchSide = { kind: "bye", label: "Bye" };
export const TBD = (sourceRef: string): MatchSide => ({ kind: "tbd", label: "—", sourceRef });

export function sideFor(entrant: BracketEntrant): MatchSide {
  return {
    kind: entrant.kind,
    entrantId: entrant.id,
    ...(entrant.registrationId ? { registrationId: entrant.registrationId } : {}),
    ...(entrant.teamId ? { teamId: entrant.teamId } : {}),
    label: entrant.label,
  };
}

/**
 * Rounds remaining → what the round is called.
 *
 * Named from the end rather than the start, because that is how a program reads
 * it: "semifinal" means one match from the final, whether the bracket had four
 * entrants or forty.
 */
function stageForRoundsRemaining(remaining: number): MatchStage {
  if (remaining <= 1) return "final";
  if (remaining === 2) return "semifinal";
  if (remaining === 3) return "quarterfinal";
  return "elimination";
}

/**
 * Sequence numbers restart on each court.
 *
 * Both halves of that rule come from the printed sheets. Two round-robin groups
 * sharing court D were numbered 1–3 and then 4–9 continuously; the four splits
 * of Men's 4 Dan+ sat on four different courts and each sheet started at 1. A
 * scorekeeper on court C calling "match 4" has to mean one match.
 */
export class Sequencer {
  private next = new Map<CourtId, number>();

  take(court: CourtId): number {
    const n = (this.next.get(court) ?? 0) + 1;
    this.next.set(court, n);
    return n;
  }
}

export interface MatchDraft {
  slot: string;
  court: CourtId;
  stage: MatchStage;
  red: MatchSide;
  white: MatchSide;
  groupLabel?: string;
  splitLabel?: string;
}

/**
 * A single-elimination tree over already-seated entrants.
 *
 * `extraRounds` is how many rounds happen *after* this sub-bracket — one when
 * two splits feed a final, two when four splits feed SF1/SF2/Final. It only
 * affects what the rounds are called: a split's last match is a semifinal when
 * its winner has one match left, not a final.
 */
/**
 * Which lines of a bracket are empty, and why the short quarter is the top
 * seed's.
 *
 * Byes go to the top seeds — that part is standard and printed sheets do it too. What
 * is not standard is where the *surplus* goes when there are more byes than
 * quarters. Eleven people in a sixteen-line bracket is five byes: the standard
 * reflection hands two of them to the quarter holding seeds 4 and 5, so the
 * middle seeds get a round-two walk and the top seed's quarter stays full.
 *
 * All three of the sample's eleven-person brackets — Men's Kyu on both courts and
 * Men's Senior court A — put the short quarter at the **top** instead, so the
 * strongest entrant has the lightest path. Every other size in the program
 * agrees with the standard placement exactly, checked at ten, thirteen and
 * fourteen, which is why this moves the shortfall rather than rewriting the
 * order: it is one swap in one case, not a different bracket.
 *
 * Ten people is the case that stops this generalising further. That is six
 * byes and *two* short quarters, and printed sheets leave them where the standard puts
 * them — so "the surplus always goes to the strongest" would break a bracket
 * the program actually ran. Hence the narrow condition: exactly one quarter
 * short, and it is not already the top seed's.
 */
export function byeLines(size: number, entrants: number): Set<number> {
  const order = seedOrder(size);
  const byes = new Set<number>();
  order.forEach((seed, line) => {
    if (seed > entrants) byes.add(line);
  });
  if (size < 8 || entrants >= size) return byes;

  const per = size / 4;
  const linesOf = (quarter: number) =>
    Array.from({ length: per }, (_, i) => quarter * per + i);
  const filled = [0, 1, 2, 3].map((q) => linesOf(q).filter((line) => !byes.has(line)).length);

  const fewest = Math.min(...filled);
  if (filled[0] === fewest) return byes;
  if (filled.filter((n) => n === fewest).length !== 1) return byes;

  // Trade the two quarters' patterns, position for position. Both are `per`
  // lines long, so the total number of byes cannot change — only which quarter
  // carries them.
  const short = filled.indexOf(fewest);
  const top = linesOf(0);
  const other = linesOf(short);
  const wasTop = top.map((line) => byes.has(line));
  const wasOther = other.map((line) => byes.has(line));
  top.forEach((line, i) => (wasOther[i] ? byes.add(line) : byes.delete(line)));
  other.forEach((line, i) => (wasTop[i] ? byes.add(line) : byes.delete(line)));

  return byes;
}

/**
 * Entrant index — the line of the bracket they stand on.
 *
 * The lines that are not byes are filled in seed order: the strongest entrant
 * takes the line the standard order ranks first, and so on down. Moving a bye
 * therefore moves only which line is empty, never the seeding of the rest.
 */
export function lineAssignment(size: number, entrants: number): number[] {
  const byes = byeLines(size, entrants);
  return seedOrder(size)
    .map((seed, line) => ({ seed, line }))
    .filter(({ line }) => !byes.has(line))
    .sort((a, b) => a.seed - b.seed)
    .map(({ line }) => line);
}

export function eliminationTree(
  seats: DrawEntrant[],
  entrantsById: BracketEntrant[],
  court: CourtId,
  slotPrefix: string,
  extraRounds: number,
  splitLabel?: string,
  /**
   * The line each seat stands on, in seat order, and the size of the sheet.
   *
   * Absent for a generated draw, where `lineAssignment` decides both. Present
   * for a transcribed one, whose printed sheets place their byes in ways
   * no rule reproduces. Everything after this point is identical either way,
   * which is the point of passing lines rather than reimplementing the tree.
   */
  placedLines?: { lines: number[]; size: number }
): { drafts: MatchDraft[]; winnerRef: string } {
  const drafts: MatchDraft[] = [];
  const size = placedLines?.size ?? nextPowerOfTwo(Math.max(seats.length, 1));

  if (seats.length === 1) {
    // One entrant is not a bracket. They advance by walkover, and saying so on
    // the sheet is better than printing a match against nobody.
    return { drafts, winnerRef: `entrant:${entrantsById[0].id}` };
  }

  const lines = placedLines?.lines ?? lineAssignment(size, seats.length);
  const entrantAtLine = new Map<number, BracketEntrant>();
  lines.forEach((line, index) => {
    const entrant = entrantsById[index];
    if (entrant) entrantAtLine.set(line, entrant);
  });

  /** Line — the side that starts there. */
  const frontier: TreeSeat[] = Array.from(
    { length: size },
    (_, line) => {
      const entrant = entrantAtLine.get(line);
      return entrant
        ? { side: sideFor(entrant), ref: `entrant:${entrant.id}` }
        : { side: BYE, ref: "bye" };
    }
  );

  return foldTree(frontier, court, slotPrefix, extraRounds, splitLabel);
}

/** One line of a half-built tree: what stands on it, and how to refer to it. */
export interface TreeSeat {
  side: MatchSide;
  ref: string;
}

/**
 * Fold a full row of bracket lines up into matches, round by round.
 *
 * Split out of `eliminationTree` so a draw whose lines hold **sources rather
 * than people** can use the same tree. A pool-fed knockout knows only "the
 * winner of pool C" when it is drawn, and re-deriving byes, round names and
 * slot ids for that case is how the two trees drift apart — one printing a
 * quarterfinal where the other prints a semifinal.
 *
 * `frontier` is the whole sheet, top line to bottom, byes included: its length
 * is the size of the draw and must be a power of two.
 */
export function foldTree(
  frontier: TreeSeat[],
  court: CourtId,
  slotPrefix: string,
  extraRounds: number,
  splitLabel?: string
): { drafts: MatchDraft[]; winnerRef: string } {
  const drafts: MatchDraft[] = [];
  let current = frontier;
  let round = 0;
  const totalRounds = Math.log2(Math.max(current.length, 1));

  while (current.length > 1) {
    round += 1;
    const remaining = totalRounds - round + 1 + extraRounds;
    const stage = stageForRoundsRemaining(remaining);
    const next: { side: MatchSide; ref: string }[] = [];

    for (let i = 0; i < current.length; i += 2) {
      const red = current[i];
      const white = current[i + 1];

      // A pairing where one side is a bye is not a match. The other side simply
      // carries forward — printing "K. Oda vs Bye" wastes a line on the sheet
      // and a slot in the running order.
      if (red.side.kind === "bye" && white.side.kind === "bye") {
        next.push({ side: BYE, ref: "bye" });
        continue;
      }
      if (red.side.kind === "bye") {
        next.push(white);
        continue;
      }
      if (white.side.kind === "bye") {
        next.push(red);
        continue;
      }

      const slot = `${slotPrefix}r${round}m${i / 2 + 1}`;
      drafts.push({
        slot,
        court,
        stage,
        red: red.side,
        white: white.side,
        ...(splitLabel ? { splitLabel } : {}),
      });
      next.push({ side: TBD(`winner of ${slot}`), ref: `match:${slot}` });
    }

    current = next;
  }

  return { drafts, winnerRef: current[0]?.ref ?? "bye" };
}

// ─────────────────────────────────────────────────────────────────────────────
// Laying a draw out as a tree
// ─────────────────────────────────────────────────────────────────────────────
