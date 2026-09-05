import "server-only";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear } from "@/lib/config";
import { db } from "@/lib/firebase/admin";
import { requireGlobalAdmin } from "@/lib/roles";
import { problems, staffUsersSchema } from "@/lib/schemas";
import type { StaffUser } from "@/types";

/**
 * Who can sign in to the organizer app, and at what role.
 *
 * The collection is `users/{email}` — the same one `lib/session.ts` reads on
 * every request to resolve the staff facet. It is a **root** collection, not a
 * year-scoped one: an organizer does not stop being an organizer when the year
 * rolls over, and scoping them to a year would lock everybody out of the new
 * one the moment it was created.
 *
 * Keyed by lowercased email, because that is what a Google sign-in returns and
 * the only stable handle available before somebody has ever signed in. Adding
 * a person here is therefore an invitation: the document exists first and the
 * account attaches to it on their first sign-in.
 *
 * `getSession` re-reads this on every request rather than trusting the cookie,
 * so a demotion or a deactivation here takes effect on that person's very next
 * page load.
 */

export type MutationResult = { ok: true } | { ok: false; problems: string[] };

const fail = (...messages: string[]): MutationResult => ({ ok: false, problems: messages });

/**
 * Whatever Firestore is holding, as the ISO string the type promises.
 *
 * `StaffUser.createdAt` and `lastSignInAt` are typed `IsoTimestamp`, but the
 * sign-in route writes them with `FieldValue.serverTimestamp()` — so every
 * record written by a real sign-in reads back as a Firestore `Timestamp`
 * object, and the type has been quietly wrong since the first person logged in.
 *
 * It never mattered until a Server Component tried to hand one to a Client
 * Component, which refuses anything that is not a plain object and takes the
 * whole page down with it. Converting here rather than changing the write is
 * deliberate: production records already hold Timestamps and will for years,
 * so the read boundary has to cope either way.
 */
function toIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && "toDate" in value) {
    const date = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  return undefined;
}

export async function getStaffUsers(): Promise<StaffUser[]> {
  try {
    const snap = await db().collection("users").get();
    return snap.docs
      .map((doc) => {
        const data = doc.data();
        return {
          ...data,
          email: doc.id,
          createdAt: toIso(data.createdAt) ?? "",
          ...(toIso(data.lastSignInAt) ? { lastSignInAt: toIso(data.lastSignInAt) } : {}),
        } as StaffUser;
      })
      .sort(
        (a, b) =>
          Number(b.active) - Number(a.active) ||
          (a.name ?? a.email).localeCompare(b.name ?? b.email)
      );
  } catch {
    return [];
  }
}

/**
 * Save the whole list.
 *
 * `requireGlobalAdmin()`, not `requireAdmin()`, and the difference is a
 * event: `users/` is a root collection the whole deployment shares, so a
 * visitor holding admin inside a throwaway copy of one event must not reach it.
 * See the guard's own note.
 *
 * The schema refuses a list with no active admin on it. That refusal is not
 * paranoia: there is no console for this and no other way back in, so the
 * mistake it prevents is permanent and its only fix is editing Firestore by
 * hand.
 *
 * Two more rules enforced here rather than in the schema, because both need to
 * know who is asking:
 *
 *   - **You cannot remove yourself.** Demoting yourself is allowed — somebody
 *     handing over deliberately should be able to — but deleting the row you
 *     are signed in as is almost always a misclick on the wrong line.
 *   - **Rows are never hard-deleted while they hold history.** Deactivating is
 *     offered instead, so `lastSignInAt` and the audit trail keep pointing at a
 *     person rather than at an address nobody recognises.
 */
export async function saveStaffUsers(input: unknown): Promise<MutationResult> {
  const guard = await requireGlobalAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = staffUsersSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const me = guard.session.email.toLowerCase();
  const emails = new Set(parsed.data.map((u) => u.email.toLowerCase()));
  if (!emails.has(me)) {
    return fail(
      "You cannot remove your own account.",
      "Change your role if you are handing over, or ask another admin to remove you."
    );
  }

  try {
    const existing = await db().collection("users").get();
    const known = new Map(existing.docs.map((d) => [d.id, d.data() as StaffUser]));
    const now = new Date().toISOString();

    const batch = db().batch();
    const added: string[] = [];
    const changed: string[] = [];

    for (const user of parsed.data) {
      const email = user.email.toLowerCase();
      const before = known.get(email);
      if (!before) added.push(email);
      else if (before.role !== user.role || before.active !== user.active) {
        changed.push(`${email} → ${user.role}${user.active ? "" : " (inactive)"}`);
      }

      batch.set(
        db().collection("users").doc(email),
        {
          email,
          ...(user.name?.trim() ? { name: user.name.trim() } : {}),
          role: user.role,
          active: user.active,
          ...(before ? {} : { createdAt: now }),
        },
        // Merged so `picture` and `lastSignInAt` — written by the sign-in path,
        // not by this form — survive an edit.
        { merge: true }
      );
    }

    for (const doc of existing.docs) {
      if (!emails.has(doc.id)) batch.delete(doc.ref);
    }

    await batch.commit();

    const removed = existing.docs.filter((d) => !emails.has(d.id)).map((d) => d.id);
    await recordAudit(await getTournamentYear(), {
      actor: guard.session.email,
      actorKind: "staff",
      action: "staff.saved",
      target: "staff",
      note: [
        `${parsed.data.length} account(s)`,
        added.length ? `added ${added.join(", ")}` : "",
        changed.length ? `changed ${changed.join(", ")}` : "",
        removed.length ? `removed ${removed.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("; "),
    });

    return { ok: true };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}
