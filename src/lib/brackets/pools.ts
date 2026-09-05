/**
 * Small pools, feeding a single elimination draw.
 *
 * Pure. Contributed by an organizer who runs this format every year — see
 * `docs/TRAPS.md` for why the pairing rule looks backwards.
 *
 * The shape, in his words: 24 entrants make 8 pools. Seeds 1–8 go into pools
 * 1–8, seeds 9–16 into pools 8–1, the rest sprinkled the same way, so every
 * pool holds one strong, one middling and one weak competitor. The top two of
 * each pool go through and third is out. In the knockout the pool winners are
 * placed *as if the pools had not happened* — winner of pool 1 at the top of
 * the draw, winner of pool 2 at the bottom — and each winner meets the
 * runner-up from the pool at the far end: 1 v 8, 2 v 7, 3 v 6, 4 v 5.
 *
 * All of that reduces to one rule this module implements:
 *
 *   **Pool winners take seed slots 1…P. Runners-up take slots P+1…2P.**
 *
 * Feed those to the ordinary `seedOrder` and his pairing falls out on its own,
 * because the partner of seed slot `s` in a draw of `size` is `size+1-s`: with
 * eight pools, W1 sits at slot 1, its partner slot 16 is R8, and so on down.
 * Nothing here re-derives a bracket — the tree, the byes and the round names
 * are the same code every other format uses.
 */

import { nextPowerOfTwo, seedOrder } from "./seeding";

/**
 * How many pools a field of this size makes.
 *
 * Floor, not round: 25 entrants at a pool size of three make **eight** pools —
 * seven of three and one of four — rather than nine pools one of which holds a
 * single person with nobody to fight. `snakeSplit` distributes the remainder
 * for us, so the only decision here is the count.
 *
 * Two is the floor. One pool is a round-robin, which is a format this codebase
 * already has and runs better.
 */
export function poolCountFor(entrants: number, poolSize: number): number {
  if (poolSize < 2) return 2;
  return Math.max(2, Math.floor(entrants / poolSize));
}

/** One qualifier's place in the knockout, before the tree is folded. */
export interface QualifierSlot {
  /** 1-based pool number, in draw order. */
  pool: number;
  /** 1 for the pool winner, 2 for the runner-up. */
  place: number;
  /** 1-based seed slot in the knockout draw. */
  seedSlot: number;
}

/**
 * Who stands on which seed slot of the knockout.
 *
 * The base assignment is the rule in the header: winners at 1…P, runners-up at
 * P+1…2P, both in pool order.
 *
 * **The repair pass exists because the rule has a fixed point.** When the pool
 * count is a power of two the pairing is a perfect crossing and no qualifier
 * ever meets somebody from its own pool. When it is not — seven pools, say,
 * drawn on a sheet built for sixteen — the arithmetic folds back on itself and
 * the winner of pool 5 is paired against the runner-up of pool 5, a rematch of
 * a pool match in the first round of the knockout. That is the one outcome the
 * whole crossing exists to prevent, so it is repaired rather than reported:
 * the offending runner-up is exchanged with the first other runner-up whose
 * slot leaves neither pairing a rematch.
 *
 * Only runners-up are ever moved. The winners' slots *are* the seeding — moving
 * one would put the strongest pool winner somewhere other than the top of the
 * draw, which is the property the organizer asked for by name.
 */
export function qualifierSlots(poolCount: number, advancePerPool: number): QualifierSlot[] {
  const slots: QualifierSlot[] = [];
  for (let place = 1; place <= advancePerPool; place += 1) {
    for (let pool = 1; pool <= poolCount; pool += 1) {
      slots.push({ pool, place, seedSlot: (place - 1) * poolCount + pool });
    }
  }

  if (advancePerPool < 2) return slots;

  const size = nextPowerOfTwo(slots.length);
  const bySlot = new Map<number, QualifierSlot>();
  for (const slot of slots) bySlot.set(slot.seedSlot, slot);

  /** The seed slot this one meets in the first round. */
  const partnerOf = (seedSlot: number) => size + 1 - seedSlot;

  /** A pairing nobody wants: two qualifiers out of the same pool. */
  const clashes = (seedSlot: number) => {
    const here = bySlot.get(seedSlot);
    const there = bySlot.get(partnerOf(seedSlot));
    return Boolean(here && there && here.pool === there.pool);
  };

  const movable = slots.filter((s) => s.place === 2).map((s) => s.seedSlot);

  for (const seedSlot of movable) {
    if (!clashes(seedSlot)) continue;

    for (const candidate of movable) {
      if (candidate === seedSlot) continue;
      const a = bySlot.get(seedSlot)!;
      const b = bySlot.get(candidate)!;

      bySlot.set(seedSlot, b);
      bySlot.set(candidate, a);
      if (!clashes(seedSlot) && !clashes(candidate)) break;
      bySlot.set(seedSlot, a);
      bySlot.set(candidate, b);
    }
  }

  return [...bySlot.entries()]
    .map(([seedSlot, slot]) => ({ ...slot, seedSlot }))
    .sort((a, b) => a.seedSlot - b.seedSlot);
}

/**
 * The knockout's first-round pairings, as pool references.
 *
 * Exported for the checks and for `verify:brackets`, which asserts the thing
 * the format is *for*: that no first-round match is a rematch of a pool match.
 */
export function qualifierPairings(
  slots: QualifierSlot[]
): { red: QualifierSlot | undefined; white: QualifierSlot | undefined }[] {
  const size = nextPowerOfTwo(Math.max(slots.length, 1));
  const bySlot = new Map(slots.map((s) => [s.seedSlot, s]));
  const order = seedOrder(size);
  const pairs: { red: QualifierSlot | undefined; white: QualifierSlot | undefined }[] = [];
  for (let line = 0; line < size; line += 2) {
    pairs.push({ red: bySlot.get(order[line]), white: bySlot.get(order[line + 1]) });
  }
  return pairs;
}

/** "A1", "C2" — how a pool qualifier is named on a sheet before it is known. */
export function qualifierRef(label: string, place: number): string {
  return `${label}${place}`;
}
