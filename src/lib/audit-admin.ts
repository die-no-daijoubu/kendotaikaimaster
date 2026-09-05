import "server-only";

import type { AuditSummary } from "@/lib/audit-render";
import { parseTarget } from "@/lib/audit-render";
import { tournamentRef } from "@/lib/config";
import type { AuditLogEntry } from "@/types";

/**
 * Reading the audit log.
 *
 * It has been written to since the first commit and was, for a long while,
 * **read by nothing** — no page, no script, no export. So this file was
 * written against accumulated real data, and its shape comes from measuring
 * that rather than guessing: 221 entries, 619 KB of JSON, an average of 2.8 KB
 * each because `changes` routinely carries a whole `blocks` array twice.
 *
 * Two consequences:
 *
 * 1. **The list never loads `changes`.** `.select()` projects the six small
 *    fields the list needs, which takes the payload from 619 KB to about 33 KB.
 *    A row's diff is fetched by id when somebody opens it, which is the only
 *    time anybody wants 2.8 KB of before-and-after.
 * 2. **`hasChanges` cannot be projected**, because a projection cannot tell you
 *    whether a field it did not select exists. It is inferred from the action
 *    instead — see `MIGHT_HAVE_CHANGES` — and the expanded row is the authority.
 *
 * Nothing here deletes. The log is append-only, and there is deliberately no
 * function anywhere in the app that removes an entry: an organizer who can erase
 * the record of what they changed has a record worth nothing.
 */

/**
 * The most entries a single screen will read.
 *
 * A year of ordinary use is a few hundred; the schedule editor's autosaving put
 * 116 into nine days on its own. Five thousand is far beyond any plausible year
 * and is here as a ceiling on cost rather than as a page size — the screen shows
 * a page of matches out of however many this returns.
 */
export const AUDIT_READ_LIMIT = 5000;

export async function getAuditSummaries(
  year: string,
  limit = AUDIT_READ_LIMIT
): Promise<AuditSummary[]> {
  try {
    const snap = await tournamentRef(year)
      .collection("audit")
      // Ordering on one field uses Firestore's automatic single-field index. Any
      // *filter* combined with this ordering would need a composite index, which
      // is why filtering happens in memory — see `matchesAuditFilter`.
      .orderBy("createdAt", "desc")
      .limit(limit)
      .select("actor", "actorKind", "action", "target", "note", "createdAt")
      .get();

    return snap.docs.map((doc) => {
      const d = doc.data() as Partial<AuditLogEntry>;
      return {
        id: doc.id,
        actor: d.actor ?? "unknown",
        actorKind: d.actorKind ?? "staff",
        action: d.action ?? "unknown",
        target: d.target ?? "",
        ...(d.note ? { note: d.note } : {}),
        createdAt: d.createdAt ?? "",
        hasChanges: MIGHT_HAVE_CHANGES.has(d.action ?? ""),
      };
    });
  } catch {
    // A year with no audit collection yet, or an unreachable Firestore. An empty
    // log renders as an empty log rather than taking the page down.
    return [];
  }
}

/**
 * Actions known to write a `changes` array.
 *
 * Only used to decide whether to offer an expander, so a wrong answer costs a
 * click rather than data: a false positive opens a row that says "no field-level
 * detail was recorded", and a false negative is impossible for anything in this
 * list. Derived by reading which `recordAudit` calls pass `changes`.
 */
const MIGHT_HAVE_CHANGES = new Set([
  "registration.edited",
  "registration.cancelled",
  "registration.withdrawn",
  "registration.reinstated",
  "registration.team-assigned",
  "schedule.update",
  "settings.update",
  "settings.windows.update",
  "settings.courts.update",
  "settings.published.update",
  "settings.shinpanMinRankValue.update",
  "pricing.items.update",
  "pricing.waiver.update",
  "pricing.paymentFee.update",
  "division.update",
  "division.rules.update",
  "officials.update",
  "dojos.saved",
  "staff.saved",
]);

/** One entry in full, including the diff. Fetched only when a row is opened. */
export async function getAuditEntry(
  year: string,
  id: string
): Promise<AuditLogEntry | null> {
  try {
    const snap = await tournamentRef(year).collection("audit").doc(id).get();
    if (!snap.exists) return null;
    return { id: snap.id, ...snap.data() } as AuditLogEntry;
  } catch {
    return null;
  }
}

/**
 * Names for the targets in a set of entries.
 *
 * The log stores `registrations/abc123`, and an id nobody has ever seen cannot
 * tell an organizer what was changed — the same reasoning that makes
 * `describeChanges` resolve division ids to division names. Only the ids that
 * actually appear are fetched, with `getAll`, so a filtered view of six entries
 * costs six document reads rather than a whole collection.
 *
 * Missing documents are simply absent from the map: a division that was deleted
 * still has entries about it, and `targetLabel` falls back to a short id rather
 * than inventing a name.
 */
export async function getTargetNames(
  year: string,
  targets: string[]
): Promise<Record<string, string>> {
  /** Where to look each target up, keyed by the collection to read. */
  const wanted = new Map<string, Map<string, string>>();

  for (const target of new Set(targets)) {
    const { collection, id } = parseTarget(target);
    if (!id) continue;
    const lookIn = LOOK_UP_IN[collection];
    if (!lookIn) continue;
    const group = wanted.get(lookIn) ?? new Map<string, string>();
    // id → the original target string, so the answer lands under the right key.
    group.set(id, target);
    wanted.set(lookIn, group);
  }
  if (!wanted.size) return {};

  const root = tournamentRef(year);
  const names: Record<string, string> = {};

  await Promise.all(
    [...wanted].map(async ([collection, ids]) => {
      try {
        const docs = await root.firestore.getAll(
          ...[...ids.keys()].map((id) => root.collection(collection).doc(id)),
          { fieldMask: NAME_FIELDS[collection] ?? ["name"] }
        );
        for (const doc of docs) {
          if (!doc.exists) continue;
          const label = nameFrom(collection, doc.data() ?? {});
          const target = ids.get(doc.id);
          if (label && target) names[target] = label;
        }
      } catch {
        // Leave them unnamed. `targetLabel` degrades to "Division abc123…".
      }
    })
  );

  return names;
}

/**
 * Which collection actually holds the name for a target's collection.
 *
 * Mostly itself. `brackets` is the exception and a useful one: a bracket's
 * document id *is* its division's id, so `brackets/mens-4-dan` is named by
 * `divisions/mens-4-dan` — "Bracket drawn · Men's 4 Dan and above" rather than
 * "Bracket mens-4…".
 */
const LOOK_UP_IN: Record<string, string> = {
  registrations: "registrations",
  divisions: "divisions",
  dojos: "dojos",
  teams: "teams",
  brackets: "divisions",
};

const NAME_FIELDS: Record<string, string[]> = {
  registrations: ["firstName", "lastName"],
  dojos: ["abbrev", "name"],
  divisions: ["name"],
  teams: ["name"],
};

function nameFrom(collection: string, data: Record<string, unknown>): string {
  const str = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : "");

  switch (collection) {
    case "registrations":
      return `${str("firstName")} ${str("lastName")}`.trim();
    case "dojos":
      return str("abbrev") || str("name");
    default:
      return str("name");
  }
}
