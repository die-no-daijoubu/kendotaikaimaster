import { FieldValue } from "firebase-admin/firestore";
import { cookies } from "next/headers";
import { adminAuth, db } from "@/lib/firebase/admin";
import { bootstrapRoleFor } from "@/lib/bootstrap";
import { getTournamentYear } from "@/lib/config";
import { claimUnclaimedRegistrations } from "@/lib/registration";
import { SESSION_COOKIE, SESSION_MAX_AGE_MS } from "@/lib/session";
import { isStaffRole } from "@/lib/roles-client";
import type { StaffUser } from "@/types";

/**
 * Mint and clear the session cookie. This route *is* the authentication, so it
 * has no guard of its own — the ID token it receives is the credential.
 *
 * `intent` decides which door is being knocked on. Staff sign-in demands a
 * `users/{email}` record (or a bootstrap entry); registrant sign-in demands a
 * verified email. Neither grants the other: signing in as a registrant can
 * never produce staff access, whatever the caller asks for.
 */

type Intent = "staff" | "registrant";

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_MAX_AGE_MS / 1000,
} as const;

export async function POST(request: Request) {
  let body: { idToken?: string; intent?: Intent };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const { idToken, intent = "staff" } = body;
  if (!idToken) {
    return Response.json({ error: "Missing idToken" }, { status: 400 });
  }

  // Verify before anything else. This uses Google's public keys rather than
  // the service account, so a token problem and a credentials problem produce
  // different errors instead of one indistinguishable 500.
  let decoded;
  try {
    decoded = await adminAuth().verifyIdToken(idToken);
  } catch (err) {
    // Never silently swallow this. A configuration fault here — a missing
    // project id, an unusable credential — is indistinguishable from a bad
    // token to the caller, and diagnosing it from a bare 401 in production
    // costs a deploy cycle. The client still gets nothing useful.
    console.error("[auth] verifyIdToken failed:", err);
    return Response.json({ error: "Sign-in could not be verified" }, { status: 401 });
  }

  const email = decoded.email?.toLowerCase();
  if (!email) {
    return Response.json({ error: "That account has no email address" }, { status: 403 });
  }

  if (intent === "staff") {
    const denied = await resolveStaff(email, decoded.name, decoded.picture);
    if (denied) return denied;
  } else {
    if (decoded.email_verified !== true) {
      return Response.json(
        { error: "Confirm your email address before continuing" },
        { status: 403 }
      );
    }
    await db()
      .collection("registrants")
      .doc(decoded.uid)
      .set(
        {
          uid: decoded.uid,
          email,
          ...(decoded.name ? { name: decoded.name } : {}),
          createdAt: FieldValue.serverTimestamp(),
          lastSignInAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    /**
     * Hand over any door entry taken in this person's name.
     *
     * Here rather than on `/register/manage`, because this is the moment the
     * address is proved: `email_verified` was checked three lines up, and the
     * whole rule is that claiming happens on a verified address and nothing
     * else. It is also a *write*, and a page render is the wrong place for one.
     *
     * Idempotent, so running it on every sign-in costs two indexed queries and
     * writes nothing once there is nothing left to claim. It never throws — see
     * `claimUnclaimedRegistrations`; a claim that fails must not cost somebody the
     * ability to sign in.
     */
    const year = await getTournamentYear();
    await claimUnclaimedRegistrations(year, { uid: decoded.uid, email });
  }

  let sessionCookie: string;
  try {
    sessionCookie = await adminAuth().createSessionCookie(idToken, {
      expiresIn: SESSION_MAX_AGE_MS,
    });
  } catch (err) {
    // Signing a session cookie needs the service account to be able to sign
    // blobs. If that permission is missing in production this is the only
    // place it shows up.
    console.error("[auth] createSessionCookie failed:", err);
    return Response.json({ error: "Could not start a session" }, { status: 500 });
  }

  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionCookie, cookieOptions);

  return Response.json({ ok: true, email });
}

/**
 * Returns a denial response, or null when the staff record is good. Also
 * stamps the profile fields Google gives us so the user list stays readable.
 */
async function resolveStaff(
  email: string,
  name?: string,
  picture?: string
): Promise<Response | null> {
  const ref = db().collection("users").doc(email);
  const snap = await ref.get();

  if (!snap.exists) {
    const role = bootstrapRoleFor(email);
    if (!role) {
      return Response.json(
        { error: `${email} is not authorized for the organizer app` },
        { status: 403 }
      );
    }
    const user: StaffUser = {
      email,
      role,
      active: true,
      createdAt: new Date().toISOString(),
      ...(name ? { name } : {}),
      ...(picture ? { picture } : {}),
    };
    await ref.set({ ...user, lastSignInAt: FieldValue.serverTimestamp() });
    return null;
  }

  const user = snap.data() as StaffUser;
  if (!user.active) {
    return Response.json({ error: `Access for ${email} has been turned off` }, { status: 403 });
  }
  if (!isStaffRole(user.role)) {
    // A hand-edited or partially-migrated document. Refusing is safer than
    // guessing which role was meant.
    return Response.json({ error: `${email} has an unrecognized role` }, { status: 403 });
  }

  await ref.update({
    lastSignInAt: FieldValue.serverTimestamp(),
    ...(name ? { name } : {}),
    ...(picture ? { picture } : {}),
  });
  return null;
}

export async function DELETE() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
