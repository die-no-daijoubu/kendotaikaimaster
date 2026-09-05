import "server-only";

import { getBracket } from "@/lib/brackets-admin";
import { tournamentRef } from "@/lib/config";
import { placeholderPatches } from "@/lib/placeholders-resolve";
import type { Division, Match } from "@/types";

/**
 * Turning "winner of a-r1m2" and "A1" into names.
 *
 * A **derivation from the completed matches**, re-run after every write, rather
 * than a chain of incremental updates. That is the whole design, and it is
 * deliberate:
 *
 *   - A result gets corrected. Somebody enters the wrong winner, the shinpan
 *     puts it right ten minutes later, and two rounds have already been filled
 *     in from the wrong answer. Re-deriving fixes the whole subtree; unwinding
 *     an incremental update does not.
 *   - An override lands on a match that was already scored. Same problem.
 *   - Two courts finish at once. Incremental propagation from two writes racing
 *     each other is how a semifinal ends up with the same person on both sides.
 *
 * It costs one read of a division's matches per write, which for ~16 divisions
 * of at most a few dozen matches is nothing.
 */

/**
 * Re-derive every placeholder in a division and write back what changed.
 *
 * The deciding is `placeholders-resolve.ts`; this is the half that touches
 * Firestore. Splitting them let the demo seed reach the same answers without a
 * second implementation of the standings rules living in `scripts/`.
 */
export async function fillPlaceholders(
  year: string,
  division: Division,
  matches: Match[]
): Promise<number> {
  const bracket = await getBracket(year, division.id);
  if (!bracket) return 0;

  const patches = placeholderPatches(division, bracket, matches);
  if (!patches.length) return 0;

  const root = tournamentRef(year);
  const now = new Date().toISOString();
  const batch = root.firestore.batch();

  for (const { matchId, ...sides } of patches) {
    batch.set(root.collection("matches").doc(matchId), { ...sides, updatedAt: now }, { merge: true });
  }

  await batch.commit();
  return patches.length;
}
