import "server-only";

import { cookies } from "next/headers";

import {
  PREVIEW_DATE_COOKIE,
  REHEARSAL_COOKIE,
  resolvePreviewDate,
  resolveRehearsalYear,
} from "@/lib/rehearsal";
import { today } from "@/lib/dates";
import { getSession } from "@/lib/session";

/**
 * The request-bound half of the rehearsal: the only place its cookie is read.
 *
 * Split from `lib/rehearsal.ts` so the decision stays pure and checkable and
 * only the plumbing needs a request — the same split as
 * `lib/view-as-session.ts`, for the same reason.
 *
 * **Nothing here is a guard.** `lib/roles.ts` and `lib/dojo-portal-guard.ts`
 * are the security boundary and neither imports this file; `verify:rehearsal`
 * asserts that at source level, because it is the regression that would
 * otherwise pass every test.
 */

/**
 * The rehearsal year this request is inside, or null.
 *
 * **Cheapest check first**, exactly as `previewSwitches()` does it: no cookie
 * means one cookie-jar read and no session lookup, which is every public
 * request in the year. `getSession()` is deliberately not memoized — it
 * verifies the session cookie against Firebase and reads two documents on every
 * call, so an organizer inside a rehearsal pays a handful of extra reads per
 * render, for two hours, twice a season. That is the right trade and it is
 * written down rather than optimised.
 *
 * Returns null rather than throwing when there is no request scope at all.
 * `getTournamentYear()` is called from 177 places and this must never be the
 * reason one of them fails — the live year is the safe answer everywhere, and
 * it is what every caller got before this existed.
 */
export async function rehearsalYear(): Promise<string | null> {
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(REHEARSAL_COOKIE)?.value;
  } catch {
    return null;
  }
  if (!raw) return null;

  const session = await getSession();
  return resolveRehearsalYear(session?.staff?.role, raw);
}

/**
 * The date presentation should use, or null for "today".
 *
 * Same shape as `rehearsalYear()` above and the same cheapest-check-first
 * pattern: no cookie means no session lookup, which is every public request.
 *
 * **Only presentation may call this.** `lib/dates.ts`'s `today()` is untouched
 * and is what every write keeps calling — see `resolvePreviewDate`'s note for
 * the four that would falsify a record, a refund decision or a price if this
 * ever reached them.
 */
export async function previewDate(): Promise<string | null> {
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(PREVIEW_DATE_COOKIE)?.value;
  } catch {
    return null;
  }
  if (!raw) return null;

  const session = await getSession();
  return resolvePreviewDate(session?.staff?.role, raw);
}

/**
 * `previewDate() ?? today()` — the one call presentation makes.
 *
 * Exists so no page writes that expression itself and gets it backwards, and so
 * the source check in `verify:rehearsal` has one name to look for. A page that
 * imports this is reading; a page that imports `today()` is writing, or is one
 * of the screens that deliberately does not follow a preview.
 */
export async function displayDate(): Promise<string> {
  return (await previewDate()) ?? today();
}
