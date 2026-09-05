import "server-only";

import { canActAsRegistrant, getSession } from "@/lib/session";
import { hasRole } from "@/lib/roles-client";
import type { AuthSession, StaffRole } from "@/types";

/**
 * Server-side authorization guards.
 *
 * Route guards in `src/proxy.ts` are UX — they send a signed-out visitor to
 * the login page instead of a broken screen. These are the security boundary,
 * and every API route and Server Function must call one. Next 16 routes Server
 * Functions as POSTs to whatever route they live on, so a proxy matcher that
 * misses a path silently removes its protection; only these checks are
 * reliable.
 */

export type Guard<T> = { ok: true; session: T } | { ok: false; status: 401 | 403; error: string };

function deny(status: 401 | 403, error: string): { ok: false; status: 401 | 403; error: string } {
  return { ok: false, status, error };
}

/** Any signed-in Firebase user. Rarely the right guard on its own. */
export async function requireSession(): Promise<Guard<AuthSession>> {
  const session = await getSession();
  if (!session) return deny(401, "Not signed in");
  return { ok: true, session };
}

async function requireStaffRole(minimum: StaffRole): Promise<Guard<AuthSession>> {
  const session = await getSession();

  // A real staff session, which is every request on the live event.
  if (session?.staff && hasRole(session.staff.role, minimum)) {
    return { ok: true, session };
  }

  if (!session) return deny(401, "Not signed in");
  if (!session.staff) return deny(403, "Not authorized for the organizer app");
  return deny(403, `Requires ${minimum} or above`);
}

export const requireViewer = () => requireStaffRole("viewer");
export const requireStaff = () => requireStaffRole("staff");
export const requireAdmin = () => requireStaffRole("admin");

/**
 * An admin, for the two things that live outside any event's tree.
 * * The root `users/` collection decides who may sign in to this deployment, and
 * `settings/global` decides which year the public site shows. Neither belongs
 * to an event, so neither should be reachable by anything scoped to one.
 *
 * Separate from `requireAdmin` rather than an alias for it, because the
 * distinction is about *what is being written* rather than who is writing. A
 * guard named for the boundary it protects survives a change to the role
 * ladder; one that is merely "admin" does not.
 */
export async function requireGlobalAdmin(): Promise<Guard<AuthSession>> {
  const session = await getSession();
  if (!session) return deny(401, "Not signed in");
  if (!session.staff) return deny(403, "Not authorized for the organizer app");
  if (!hasRole(session.staff.role, "admin")) return deny(403, "Requires admin or above");
  return { ok: true, session };
}

/**
 * A registrant acting on their own submissions.
 *
 * Deliberately not a rank check: registrants are an orthogonal audience, not
 * the bottom of the staff ladder. Being an admin does not, by itself, make you
 * a registrant — and it must not, or an organizer's session would silently
 * pass the ownership checks that protect other people's registrations.
 */
export async function requireRegistrant(): Promise<Guard<AuthSession>> {
  const session = await getSession();
  if (session && canActAsRegistrant(session)) return { ok: true, session };

  if (!session) return deny(401, "Not signed in");
  return deny(403, "Confirm your email address before continuing");
}

/** Turn a failed guard into a JSON response. */
export function guardResponse(result: { status: number; error: string }): Response {
  return Response.json({ error: result.error }, { status: result.status });
}
