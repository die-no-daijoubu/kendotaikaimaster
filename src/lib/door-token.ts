import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { DoorSession } from "@/types";

/**
 * Token and cookie crypto for a door pass.
 *
 * Pure — no `next/headers`, no Firestore — because this decides who may tick
 * somebody in, so `npm run verify:check-in` has to be able to check it without
 * a server. The request-bound half is `door-session.ts`.
 *
 * ## Why a pass and not an account
 *
 * A door volunteer is recruited on the morning, works one shift, uses their own
 * phone and is not an organizer. `StaffRole.staff` also opens the match board,
 * the score screens and the results; `viewer` is no use and still needs a
 * Google account and an invitation. So here the link **is** the credential.
 *
 * **This is now the only surface in the app where that is true.** The dojo
 * roster portal worked the same way once and no longer does — a rep signs in
 * as a person, because the organizers needed to know who confirmed a roster. A
 * door pass does not have that problem, for two reasons that are worth keeping
 * straight:
 *
 *   - **It expires**, at a time the organizer picks — hours, not a season — so
 *     a screenshot in somebody's camera roll stops working on its own.
 *   - **It is named**, and the name is written onto every record it makes.
 *     "Saturday front desk" is the honest answer to who ticked this person in,
 *     it survives the volunteer going home, and it is what a check-in record is
 *     actually asked afterwards. A roster confirmation is asked something else.
 *
 * ## Domain separation
 *
 * The signing input is prefixed `door.`, so a pass cannot be reused as any
 * other kind of session even though it may be signed with a shared secret —
 * which it is by default, because adding a second required environment variable
 * to App Hosting is a deploy failure waiting for whoever forgets it.
 * `DOOR_TOKEN_SECRET` is honoured if it is set; `DOJO_TOKEN_SECRET`, whose own
 * portal is gone, remains the fallback and is still deployed.
 */

/** A shift, not a season. Long enough for a two-day weekend if an organizer asks for it. */
export const DOOR_SESSION_TTL_MS = 18 * 60 * 60 * 1000;

/** What an organizer gets by default when issuing a pass: today and tomorrow. */
export const DOOR_PASS_DEFAULT_HOURS = 36;
export const DOOR_PASS_MAX_HOURS = 24 * 5;

const DOMAIN = "door";

function secret(): Buffer {
  const value = process.env.DOOR_TOKEN_SECRET || process.env.DOJO_TOKEN_SECRET;
  if (!value) {
    throw new Error(
      "Neither DOOR_TOKEN_SECRET nor DOJO_TOKEN_SECRET is set. Generate one with:\n" +
        `  node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
    );
  }
  return Buffer.from(value, "utf8");
}

function equal(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  // timingSafeEqual throws on a length mismatch, which would itself leak length.
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// ── Pass tokens ─────────────────────────────────────────────────────────────

export function hashDoorToken(token: string): string {
  return createHash("sha256").update(`${DOMAIN}.${token}`).digest("hex");
}

/**
 * Mint a pass token. The plaintext is returned once and never recoverable
 * afterwards, only verifiable — so revoking a pass is issuing a new one, or
 * setting `revokedAt`, and never "show me the old link".
 */
export function issueDoorToken(passId: string): { token: string; hash: string } {
  // The pass id prefix makes verification one document read rather than a scan
  // of every pass ever issued, and keeps a leaked token obviously scoped.
  const token = `${passId}.${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashDoorToken(token) };
}

export function doorTokenMatchesHash(token: string, hash: string): boolean {
  return equal(hashDoorToken(token), hash);
}

export function passIdFromToken(token: string): string | null {
  const id = token.split(".")[0];
  if (!id || id.length > 128) return null;
  return id;
}

// ── Session cookie ──────────────────────────────────────────────────────────

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

/**
 * `expiresAt` is the pass's own expiry. The cookie never outlives it: a pass
 * that stopped working at midnight must not keep working because somebody
 * opened it at 23:59 and left the tab open.
 */
export function createDoorCookie(passId: string, year: string, expiresAt: number): string {
  const expiry = Math.min(expiresAt, Date.now() + DOOR_SESSION_TTL_MS);
  const payload = `${DOMAIN}.${passId}.${year}.${expiry}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyDoorCookie(value: string): DoorSession | null {
  const parts = value.split(".");
  if (parts.length !== 5) return null;

  const [domain, passId, year, expiry, mac] = parts;
  if (domain !== DOMAIN) return null;

  const payload = `${domain}.${passId}.${year}.${expiry}`;
  if (!equal(sign(payload), mac)) return null;

  const expiresAt = Number(expiry);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return null;

  return { passId, year };
}

// ── What a pass may do ──────────────────────────────────────────────────────

/**
 * Whether a pass opens a given door.
 *
 * An **empty** `checkpointIds` means all of them, which is the right pass for
 * the organizer running the desk and the wrong one for a volunteer on the lunch
 * table. Stated here rather than at the call sites so there is one answer.
 */
export function passOpens(
  pass: { checkpointIds: string[] },
  checkpointId: string
): boolean {
  if (!pass.checkpointIds.length) return true;
  return pass.checkpointIds.includes(checkpointId);
}

/** Live means issued, not revoked, and not past its expiry. */
export function passIsLive(
  pass: { expiresAt: string; revokedAt?: string },
  now: Date = new Date()
): boolean {
  if (pass.revokedAt) return false;
  return new Date(pass.expiresAt).getTime() > now.getTime();
}
