import "server-only";

import { cookies } from "next/headers";
import { tournamentRef } from "@/lib/config";
import {
  DOOR_SESSION_TTL_MS,
  doorTokenMatchesHash,
  passIdFromToken,
  passIsLive,
  passOpens,
  verifyDoorCookie,
} from "@/lib/door-token";
import { requireViewer } from "@/lib/roles";
import type { DoorPass } from "@/types";

/**
 * Request-bound half of the door's access control.
 *
 * The crypto is in `door-token.ts` and is pure so it can be verified without a
 * server; everything here needs a request or the database. Same split as
 * `dojo-token.ts` / `dojo-session.ts`, and for the same reason.
 *
 * ## Who may work a door
 *
 * Two answers, and both are real:
 *
 *   - **An organizer**, from `/admin/check-in`. They are already signed in and
 *     standing in the same hall; making them scan a QR code to tick somebody
 *     off would be theatre.
 *   - **A volunteer holding a pass**, from `/door`. They have no Firebase
 *     account, they were recruited this morning, and the pass expires tonight.
 *
 * `staff` is the bar for the organizer half rather than `admin`, because
 * ticking a name is the same weight of act as scoring a match — and the two
 * screens that do that are already `staff`. Issuing and revoking a pass is
 * `admin`; that is in `door-admin.ts`.
 *
 * The pass document is re-read on **every** request rather than baked into the
 * cookie, so revoking one takes effect on the volunteer's next tap instead of
 * whenever their cookie happens to expire. A door pass is the credential most
 * likely to end up in somebody's camera roll.
 */

export const DOOR_COOKIE = "door_session";

export const DOOR_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  // Scoped so it is never sent to /admin, /api/admin or /dojo.
  path: "/door",
  maxAge: DOOR_SESSION_TTL_MS / 1000,
} as const;

/**
 * Verify a pass token against the pass it names.
 *
 * Returns null for a malformed, unknown, revoked or expired token without
 * distinguishing between them — the difference is only useful to somebody
 * guessing.
 */
export async function verifyDoorToken(
  year: string,
  token: string
): Promise<{ pass: DoorPass } | null> {
  const passId = passIdFromToken(token);
  if (!passId) return null;

  try {
    const snap = await tournamentRef(year).collection("doorPasses").doc(passId).get();
    if (!snap.exists) return null;

    const pass = { id: snap.id, ...snap.data() } as DoorPass;
    if (!pass.tokenHash) return null;
    if (!doorTokenMatchesHash(token, pass.tokenHash)) return null;
    if (!passIsLive(pass)) return null;

    return { pass };
  } catch {
    return null;
  }
}

/** The pass a visitor is currently holding, or null. Re-read every request. */
export async function getDoorPassSession(year: string): Promise<DoorPass | null> {
  const jar = await cookies();
  const value = jar.get(DOOR_COOKIE)?.value;
  if (!value) return null;

  let session;
  try {
    session = verifyDoorCookie(value);
  } catch {
    // The secret is missing or has been rotated — treat as signed out.
    return null;
  }
  if (!session || session.year !== year) return null;

  try {
    const snap = await tournamentRef(year).collection("doorPasses").doc(session.passId).get();
    if (!snap.exists) return null;
    const pass = { id: snap.id, ...snap.data() } as DoorPass;
    return passIsLive(pass) ? pass : null;
  } catch {
    return null;
  }
}

/**
 * Who is working this door, if anybody may.
 *
 * The one guard both surfaces call, so `/admin/check-in` and `/door` cannot
 * drift apart about what a volunteer is allowed to do. `actor` is what gets
 * written onto the record: an organizer's email, or `door:<pass label>`, which
 * is the honest answer to "who ticked this person in" and survives the
 * volunteer going home.
 */
export type DoorAccess =
  | { ok: true; actor: string; actorKind: "staff" | "door"; passId?: string }
  | { ok: false; status: 401 | 403; error: string };

export async function requireDoorAccess(
  year: string,
  checkpointId?: string
): Promise<DoorAccess> {
  const staff = await requireViewer();
  if (staff.ok) return { ok: true, actor: staff.session.email, actorKind: "staff" };

  const pass = await getDoorPassSession(year);
  if (!pass) {
    return {
      ok: false,
      status: 401,
      error: "This door needs the link you were sent, or an organizer's sign-in.",
    };
  }

  if (checkpointId && !passOpens(pass, checkpointId)) {
    return {
      ok: false,
      status: 403,
      error: `${pass.label} does not cover that door.`,
    };
  }

  return { ok: true, actor: `door:${pass.label}`, actorKind: "door", passId: pass.id };
}
