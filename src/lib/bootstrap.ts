import "server-only";

import { isStaffRole } from "@/lib/roles-client";
import type { StaffRole } from "@/types";

/**
 * The bootstrap escape hatch.
 *
 * An empty `users` collection is a locked door with the key inside. This lets
 * named emails create their own staff record on first sign-in, and nothing
 * else — an address not listed here gets a 403 no matter what it presents.
 *
 * Format is a comma-separated list, each entry optionally `email:role`:
 *
 *   ALLOWED_EMAILS=robin@example.com:admin,scorer@example.org:staff
 *
 * A bare email defaults to `admin`, because the one thing this exists to
 * guarantee is that somebody can get in and grant everyone else access. Admin
 * is the top role — it was `superadmin` until that role was removed on
 * 2026-09-03.
 *
 * It only ever *creates* a record. Once `users/{email}` exists, Firestore is
 * authoritative — removing someone from this list does not demote them, and
 * leaving them in it does not restore a role an admin took away.
 */
export function bootstrapRoleFor(email: string): StaffRole | null {
  const raw = process.env.ALLOWED_EMAILS;
  if (!raw) return null;

  const target = email.trim().toLowerCase();

  for (const entry of raw.split(",")) {
    const [listed, role] = entry.split(":").map((part) => part.trim());
    if (!listed || listed.toLowerCase() !== target) continue;
    if (role && isStaffRole(role)) return role;
    return "admin";
  }

  return null;
}
