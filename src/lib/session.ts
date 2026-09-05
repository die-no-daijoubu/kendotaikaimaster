import "server-only";

import { cookies } from "next/headers";
import { adminAuth, db } from "@/lib/firebase/admin";
import { isStaffRole } from "@/lib/roles-client";
import type { AuthSession, Registrant, StaffUser } from "@/types";

export const SESSION_COOKIE = "__session";

/** Five days. Long enough to survive a tournament weekend without re-auth. */
export const SESSION_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;

/**
 * Resolve the current session from the `__session` cookie.
 *
 * Both facets are re-read from Firestore on every request rather than baked
 * into the cookie. That is deliberate and slightly expensive: it means
 * deactivating a user or changing their role takes effect on their very next
 * request, instead of whenever their cookie happens to expire.
 *
 * Returns `null` for anonymous, an unverifiable cookie, or a revoked session.
 */
export async function getSession(): Promise<AuthSession | null> {
  const jar = await cookies();
  const cookie = jar.get(SESSION_COOKIE)?.value;
  if (!cookie) return null;

  let decoded;
  try {
    // `true` checks for revocation — a signed-out or disabled account fails
    // here rather than continuing to work until the cookie expires.
    decoded = await adminAuth().verifySessionCookie(cookie, true);
  } catch {
    return null;
  }

  const email = decoded.email?.toLowerCase();
  if (!email) return null;

  const session: AuthSession = {
    uid: decoded.uid,
    email,
    emailVerified: decoded.email_verified === true,
    signInProvider: decoded.firebase?.sign_in_provider ?? "unknown",
  };

  const [staffSnap, registrantSnap] = await Promise.all([
    db().collection("users").doc(email).get(),
    db().collection("registrants").doc(decoded.uid).get(),
  ]);

  if (staffSnap.exists) {
    const staff = staffSnap.data() as StaffUser;
    // An inactive staff record grants nothing, but does not invalidate the
    // registrant facet — a former organizer can still edit her own entry.
    if (staff.active && isStaffRole(staff.role)) {
      session.staff = { role: staff.role, name: staff.name, picture: staff.picture };
    }
  }

  if (registrantSnap.exists) {
    const registrant = registrantSnap.data() as Registrant;
    session.registrant = { uid: registrant.uid, name: registrant.name };
  }

  return session;
}

/**
 * Whether this session may act as a registrant.
 *
 * Requires a verified email, not merely a signed-in one. Email-link sign-in
 * proves mailbox ownership and sets `email_verified`; a self-serve
 * email/password signup does not. Without this check, anyone could open an
 * account claiming someone else's address and reach their registration,
 * waiver and payment history.
 */
export function canActAsRegistrant(session: AuthSession | null): boolean {
  return Boolean(session?.emailVerified);
}
