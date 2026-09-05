import "server-only";

import { diff, mergeChanges } from "@/lib/audit-render";
import { tournamentRef } from "@/lib/config";
import type { ActorKind, AuditLogEntry } from "@/types";

/**
 * Append-only record of every configuration change.
 *
 * The reason this exists rather than being deferred: the price list and the
 * division set are edited by several organizers over three months, and by
 * April nobody remembers who lowered the youth rate or when the Women's
 * Senior age floor moved. Without a log the only answer is "it has always said
 * that", which is how a division silently stops matching the printed program.
 *
 * Writing the log must never fail the write it describes. An audit entry that
 * cannot be saved is a lost note; a save that is rolled back because of a lost
 * note is a confused organizer retyping a price list.
 */

/**
 * Field-level before/after.
 *
 * Re-exported from the pure `lib/audit-render.ts`, where it lives so that
 * `npm run verify:audit` can check it without a Firestore — every caller imports
 * it from here alongside `recordAudit`, and the two must never be separate
 * implementations.
 */
export { diff };

/**
 * How long one person editing one thing counts as one sitting.
 *
 * A self-saving editor and an append-only log disagree about what an event is.
 * The schedule grid saves a second and a half after the last drag, so laying
 * out a day wrote 116 of a real log's 221 entries, seconds apart, none of
 * them a thing anybody would want to read. Ten minutes is long enough that an
 * afternoon's work is one line and short enough that coming back after lunch
 * starts a new one.
 */
const SITTING_MINUTES = 10;

export async function recordAudit(
  year: string,
  entry: {
    actor: string;
    actorKind?: ActorKind;
    action: string;
    target: string;
    changes?: AuditLogEntry["changes"];
    note?: string;
    /**
     * Fold this into the same actor's recent entry for the same target rather
     * than appending a new one.
     *
     * **Only for editors that save themselves.** The log stays append-only for
     * everything a person deliberately submitted; what this changes is which
     * writes count as one event, not whether events can be rewritten. The entry
     * always holds the *latest* state, so the log answers "what did they leave
     * it as", which is the question anybody actually asks of it.
     */
    coalesce?: boolean;
  }
): Promise<void> {
  try {
    const collection = tournamentRef(year).collection("audit");
    const now = new Date();

    if (entry.coalesce) {
      const since = new Date(now.getTime() - SITTING_MINUTES * 60_000).toISOString();
      // Its own try. This is a four-field query and it needs a composite index;
      // without one Firestore throws, and letting that reach the outer catch
      // would mean a missing index silently stops the log recording schedule
      // edits *at all*. Folding is an improvement to the log, so failing to
      // fold has to fall back to the plain append, never to nothing.
      const existing = await collection
        .where("action", "==", entry.action)
        .where("target", "==", entry.target)
        .where("actor", "==", entry.actor)
        .where("createdAt", ">=", since)
        .orderBy("createdAt", "desc")
        .limit(1)
        .get()
        .then((snap) => snap.docs[0])
        .catch((err) => {
          console.error("audit coalesce lookup failed; appending instead", err);
          return undefined;
        });

      if (existing) {
        // The sitting's *whole* change, not the last drag's. Each save carries
        // a diff against the state a second and a half ago; folding that in
        // naively would leave the log saying a nine-hour day was rearranged by
        // one block. Keep the earliest `from` per field and take the newest
        // `to`, which is what "one entry per sitting" has to mean.
        const changes = mergeChanges(
          (existing.data() as AuditLogEntry).changes,
          entry.changes
        );
        await existing.ref.set(
          {
            ...(changes.length ? { changes } : {}),
            ...(entry.note ? { note: entry.note } : {}),
            createdAt: now.toISOString(),
          },
          { merge: true }
        );
        return;
      }
    }

    await collection.add({
      actor: entry.actor,
      actorKind: entry.actorKind ?? "staff",
      action: entry.action,
      target: entry.target,
      ...(entry.changes?.length ? { changes: entry.changes } : {}),
      ...(entry.note ? { note: entry.note } : {}),
      createdAt: now.toISOString(),
    });
  } catch (err) {
    // Deliberately swallowed — see the note above.
    console.error("audit log write failed", err);
  }
}
