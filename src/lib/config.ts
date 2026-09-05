import "server-only";

import { db } from "@/lib/firebase/admin";
import { eventIdProblem, isEventId } from "@/lib/events";
import { rehearsalYear } from "@/lib/rehearsal-session";
import type { GlobalSettings } from "@/types";

/**
 * Which tournament year the app is currently operating on.
 *
 * Read from `settings/global` so it can be advanced without a deploy, cached
 * briefly because nearly every request needs it. Callers that receive an
 * explicit year (a query param, an archive route) should prefer that — this is
 * only the default.
 *
 * **Two functions since the difference matters.**
 * `getLiveTournamentYear()` is what `settings/global` says and is what the
 * public gets. `getTournamentYear()` is what *this request* operates on, which
 * for an organizer inside a rehearsal is the rehearsal year. Anything that
 * means "which tournament is actually happening" — the year list's active
 * marker, the year switch itself — must ask for the live one by name.
 */

const CACHE_MS = 60_000;
let cached: { year: string; at: number } | null = null;

export const FALLBACK_YEAR = process.env.NEXT_PUBLIC_TOURNAMENT_YEAR ?? "2026";

/**
 * The year `settings/global` names. **Never affected by a rehearsal.**
 *
 * The cache lives entirely inside this function, and that is a deliberate piece
 * of structure rather than a convention to remember. The cache is one
 * module-scoped slot shared by every request the instance serves; if a
 * rehearsal-resolved year could ever be written into it, the next anonymous
 * visitor would be served the rehearsal for up to a minute — the exact failure
 * the whole design exists to prevent, arriving through the one mechanism nobody
 * would think to look at. Keeping the rehearsal in the *caller* means it cannot
 * reach the slot at all.
 */
export async function getLiveTournamentYear(): Promise<string> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.year;

  try {
    const snap = await db().collection("settings").doc("global").get();
    const year = (snap.data() as GlobalSettings | undefined)?.currentYear;
    /*
     * Belt and braces on the one value that matters.
     *
     * `setActiveYear` already refuses to write a malformed id here, so this can only
     * fire if that refusal is bypassed or the document is edited by hand. It is
     * still worth the line: this is what every anonymous request resolves, and
     * the failure it prevents is serving one visitor's throwaway copy to the
     * public. A refusal at the write is a rule; a refusal at the read as well
     * is the rule holding even when something else went wrong.
     */
    if (year && !isEventId(year)) {
      cached = { year: FALLBACK_YEAR, at: Date.now() };
      return FALLBACK_YEAR;
    }
    if (year) {
      cached = { year, at: Date.now() };
      return year;
    }
  } catch {
    // Firestore unreachable or not yet provisioned. Fall through rather than
    // failing the request — the fallback is right for the common case.
  }

  cached = { year: FALLBACK_YEAR, at: Date.now() };
  return FALLBACK_YEAR;
}

/**
 * The year this request reads — the rehearsal year for an organizer inside one,
 * the live year for everybody else.
 *
 * The rehearsal is resolved **first**, so it never touches the cache above; and
 * it resolves to null for anybody who is not `admin` or above, so an anonymous
 * request carrying the cookie is identical to one without it. See
 * `lib/rehearsal.ts` for why that is the whole of the boundary.
 */
export async function getTournamentYear(): Promise<string> {
  // A rehearsal first, then the live year.
  const rehearsal = await rehearsalYear();
  if (rehearsal) return rehearsal;
  return getLiveTournamentYear();
}

/**
 * Forget the cached year.
 *
 * Called by whatever changes `settings/global.currentYear`. Without it an
 * organizer switching years watches the app keep showing the old one for up to
 * a minute — and, far worse, a write made in that minute lands under the year
 * they thought they had left.
 *
 * This only clears the cache in *this* server instance. App Hosting may be
 * running several, so another instance can still serve the previous year until
 * its own minute is up. That is why the switch is deliberately a rare,
 * deliberate action on a screen that says which year is active, rather than
 * something sprinkled through the app.
 */
export function clearTournamentYearCache(): void {
  cached = null;
}

/**
 * Whether mail is being held rather than sent, and who said so.
 *
 * Read on every send. **Not cached**, unlike the year above: the year changes
 * once a season and a stale minute is survivable, whereas this is switched on
 * precisely because somebody is about to do something they do not want mailed
 * to 200 people, and a minute of stale "not paused" is 200 emails. One extra
 * document read per email is the right price for that.
 */
export async function mailPause(): Promise<GlobalSettings["mailPaused"] | null> {
  try {
    const snap = await db().collection("settings").doc("global").get();
    return (snap.data() as GlobalSettings | undefined)?.mailPaused ?? null;
  } catch {
    // Unreachable Firestore means we cannot prove mail is paused. Fail towards
    // *sending*, which is the behaviour every flow was written against — a
    // registrant who paid and got no receipt is a worse failure than a test
    // email nobody wanted.
    return null;
  }
}

/**
 * Root of one event's tree: `tournaments/{eventId}`.
 *
 * **The argument is an event id, not a year.** For every event created before
 * 2026-09-02 those are the same four digits, which is exactly why this is
 * spelled out: an id that happens to look like a year is the reason a mistake
 * here would keep working until the day a club runs two events in one year.
 *
 * It is checked rather than trusted. The id reaches Firestore as a path
 * segment, and `YEAR` used to be the thing making that safe — four digits
 * cannot contain a separator, a dot, or a traversal. `EVENT_ID` inherited that
 * job and this is the chokepoint where it is enforced, so no caller can skip
 * it by holding a plain string.
 */
export function tournamentRef(eventId: string) {
  const problem = eventIdProblem(eventId);
  if (problem) throw new Error(`Refusing to build a tournament path: ${problem}`);
  return db().collection("tournaments").doc(eventId);
}

/**
 * Which event this request operates on.
 *
 * The counterpart to `getTournamentYear()`, and the two are not the same
 * question any more: the id says *where the documents are*, the year says
 * *when the event is* — which sets the age cutoff, sorts the archive and prints
 * on the flyer. One event has both, and a club running a spring and an autumn
 * event has two ids sharing a year.
 *
 * Falls back to the year when `settings/global` names no event, so a project
 * written before this existed resolves to `tournaments/2026` exactly as it did.
 */
export async function getEventId(): Promise<string> {
  const rehearsal = await rehearsalYear();
  if (rehearsal) return rehearsal;
  return getLiveEventId();
}

/** The event `settings/global` names. **Never affected by a rehearsal.** */
export async function getLiveEventId(): Promise<string> {
  try {
    const snap = await db().collection("settings").doc("global").get();
    const data = snap.data() as GlobalSettings | undefined;
    if (data?.currentEventId && isEventId(data.currentEventId)) {
      return data.currentEventId;
    }
  } catch {
    // Same reasoning as `getLiveTournamentYear()` — fall through rather than
    // failing the request.
  }
  return getLiveTournamentYear();
}
