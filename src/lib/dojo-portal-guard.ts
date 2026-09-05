import "server-only";

import { getTournamentYear, tournamentRef } from "@/lib/config";
import { getDojoSession } from "@/lib/dojo-session";
import { viewAsDojoId } from "@/lib/view-as-session";
import { getSession } from "@/lib/session";
import type { Registration } from "@/types";

/**
 * The two checks every dojo-portal function starts with.
 *
 * Extracted so the read side (`dojo-portal.ts`) and the write side
 * (`dojo-portal-writes.ts`) cannot drift into asking different questions — and
 * so the answer to "what stops one dojo reading another's roster?" is a file
 * somebody can read in a minute rather than a rule spread across two.
 *
 * Both take **no dojo id from the caller**. A Server Function is a public POST
 * endpoint, so any id in its arguments is an id an attacker chooses; the dojo
 * comes from the session and the registration is checked against it.
 */

export type PortalResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface RepSession {
  dojoId: string;
  year: string;
  email: string;
  contactName: string;
  /**
   * An admin looking at this dojo's portal rather than a rep signed into
   * it. D.
   *
   * **Reading only.** Nothing that writes may accept a session carrying this —
   * that is `requireDojoWrite()`'s entire job, and it is why the write side
   * calls a different function from the read side.
   */
  readOnly?: true;
}

/**
 * The session, or a refusal. Never takes a dojo id from the caller.
 *
 * The refusal is the same whether nobody is signed in, the session has expired,
 * or the address is not a contact for any dojo. `/dojo` explains all three; a
 * distinction here would only tell somebody probing which addresses are on a
 * contact list.
 */
export async function requireDojo(): Promise<PortalResult<RepSession>> {
  const session = await getDojoSession();
  if (session) return { ok: true, value: session };

  /*
   * An admin previewing this dojo's portal.
   *
   * Checked *after* a real rep session, never instead of it, so a rep signed
   * into their own dojo is never diverted by a stale preview cookie. The role
   * check itself is `viewAsDojoId()`'s, which resolves to null for everybody
   * who is not an admin — so this branch cannot be reached by the cookie
   * alone.
   *
   * The session it returns is marked `readOnly`, and `requireDojoWrite()`
   * refuses it. An organizer's own address is on it so that anything which
   * did slip through would be attributed to them and not to the dojo.
   */
  const previewDojoId = await viewAsDojoId();
  if (previewDojoId) {
    const staff = await getSession();
    return {
      ok: true,
      value: {
        dojoId: previewDojoId,
        year: await getTournamentYear(),
        email: staff!.email,
        contactName: staff?.staff?.name ?? staff!.email,
        readOnly: true,
      },
    };
  }

  return { ok: false, error: "You are not signed in to a dojo's roster. Open /dojo and sign in again." };
}

/**
 * The same session, but only when it may change something.
 *
 * **Every write in `dojo-portal-writes.ts` calls this instead of
 * `requireDojo()`**, which is the one line of difference between the read side
 * and the write side and the only place a preview is turned away. Enforcing it
 * here rather than by hiding buttons is deliberate: a Server Function is a
 * public POST endpoint, so a hidden button is not a control.
 *
 * The refusal names the preview rather than being vague. An admin who
 * clicked *Confirm roster* while previewing needs to know why nothing happened,
 * and "you are previewing" is the only useful answer.
 */
export async function requireDojoWrite(): Promise<PortalResult<RepSession>> {
  const guard = await requireDojo();
  if (!guard.ok) return guard;
  if (guard.value.readOnly) {
    return {
      ok: false,
      error:
        "You are previewing this dojo's roster, which is read-only. Stop previewing to make changes as an organizer.",
    };
  }
  return guard;
}

/**
 * Check that a registration belongs to the session's dojo.
 *
 * The one function that makes every write safe. A rep can put any id in a POST
 * body; this is what stops that id being somebody else's.
 */
export async function ownedRegistration(
  year: string,
  dojoId: string,
  registrationId: unknown
): Promise<PortalResult<Registration>> {
  if (typeof registrationId !== "string" || !registrationId) {
    return { ok: false, error: "Missing registration" };
  }
  const snap = await tournamentRef(year).collection("registrations").doc(registrationId).get();
  if (!snap.exists) return { ok: false, error: "That person could not be found." };

  const registration = { id: snap.id, ...snap.data() } as Registration;
  if (registration.dojoId !== dojoId) {
    // Same wording as not-found. Telling a rep that a registration exists but
    // belongs elsewhere is itself a disclosure.
    return { ok: false, error: "That person could not be found." };
  }
  return { ok: true, value: registration };
}
