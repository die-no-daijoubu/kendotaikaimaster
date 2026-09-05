import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";

import { getTournamentYear } from "@/lib/config";
import { chooseDojo, dojosForContact, type RepDojo } from "@/lib/dojo-access";
import { getDojos } from "@/lib/dojos";
import { canActAsRegistrant, getSession } from "@/lib/session";
import type { DojoSession } from "@/types";

/**
 * Request-bound half of the dojo portal's access control.
 *
 * The decisions are in `dojo-access.ts` and are pure, so they can be verified
 * without a server. Everything here needs a request or the database, and
 * therefore cannot be.
 *
 * ## A rep is a person now, not a link
 *
 * Until 2026-08-11 the emailed link *was* the credential: a bearer token, only
 * its hash stored, forwarded freely to co-leads and consequently unable to say
 * who had done anything. replaced it with the email-link sign-in
 * registrants already use, on the organizer's decision — see
 * `lib/dojo-access.ts` states the trade-off that was agreed, including what it
 * costs a rep checking a roster on a phone.
 *
 * What that buys, and what the rest of the portal now relies on:
 *
 *   - **A static URL.** `/dojo` is the same address for every dojo, every year.
 *     Nothing in it is secret, so it can be printed, bookmarked and forwarded.
 *   - **Attribution.** Every write records the contact's name and address.
 *   - **Per-person revocation, immediately.** Membership is recomputed from
 *     `contacts` on every request rather than baked into a cookie, for the same
 *     reason `getSession` re-reads a staff role: removing somebody should take
 *     effect on their next request, not whenever a cookie expires.
 */

/**
 * Which dojo a multi-dojo contact last opened. **A preference, not a
 * credential** — see `chooseDojo`. It is readable, forgeable and worth
 * nothing: the value only ever selects among dojos the verified address
 * already grants.
 */
export const DOJO_CHOICE_COOKIE = "dojo_choice";

export const DOJO_CHOICE_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/dojo",
  maxAge: 180 * 24 * 60 * 60,
} as const;

export interface DojoAccess {
  email: string;
  /** Every dojo this address may open. Empty means signed in but not a contact. */
  dojos: RepDojo[];
  /** The one being looked at, resolved from the preference cookie. */
  current: RepDojo | null;
  year: string;
}

/**
 * What this request's visitor may open.
 *
 * `cache()` because every portal function calls it and a page calls several —
 * without it one roster page would verify the session cookie and re-read the
 * dojo collection four times over. React's per-request cache is the right
 * scope: it must not survive into the next request, when the contact list may
 * have changed.
 */
export const getDojoAccess = cache(async (): Promise<DojoAccess | null> => {
  const session = await getSession();
  // A verified mailbox, not merely a signed-in one. Email-link sign-in sets
  // `email_verified`; a self-serve password signup does not, and without this
  // anybody could claim a contact's address and read their club's roster.
  if (!canActAsRegistrant(session) || !session?.email) return null;

  const year = await getTournamentYear();
  const dojos = dojosForContact(session.email, await getDojos(year));

  const jar = await cookies();
  const preferred = jar.get(DOJO_CHOICE_COOKIE)?.value;

  return {
    email: session.email,
    dojos,
    current: chooseDojo(dojos, preferred),
    year,
  };
});

/**
 * The dojo this request is acting for, or null.
 *
 * **The single source of the dojo id for the whole portal.** Every function in
 * `dojo-portal.ts` re-derives from this and none accepts a dojo id from its
 * caller — a Server Function is a public POST endpoint, so a `dojoId` parameter
 * would be a parameter an attacker chooses. That property is unchanged by the
 * move away from tokens; only where the id comes from has changed.
 */
export async function getDojoSession(): Promise<DojoSession | null> {
  const access = await getDojoAccess();
  if (!access?.current) return null;

  return {
    dojoId: access.current.dojoId,
    year: access.year,
    email: access.email,
    contactName: access.current.contactName,
  };
}
