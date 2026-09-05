import "server-only";

import { db } from "@/lib/firebase/admin";
import { isEventId, previousEvent, sortEvents, type EventSummary } from "@/lib/events";

/**
 * Reading the list of events — the request-bound half of `lib/events.ts`.
 *
 * `events.ts` next door is pure and decides everything about ordering and
 * which event precedes which; this file only talks to Firestore. Same split as
 * `setup/model.ts` beside `setup/store.ts`, and for the same reason:
 * `verify:events` can check the rules with no server.
 *
 * **One read, not one per event.** `tournaments/{eventId}` is a real document
 * carrying `{ year }` — both `npm run seed` and `createYear` write it — so the
 * whole list comes back from a single collection read. `listArchivedYears()` in
 * `lib/program.ts` deliberately does N+1 instead, because it needs each event's
 * `meta/archive` and only wants events that have one; this needs neither.
 */

/**
 * Every event, newest first.
 *
 * An event whose root document is missing its `year` is skipped rather than
 * guessed at. That document is written by both creation paths, so a missing one
 * means something wrote a tree by hand — and inferring the year from an id that
 * is no longer required to contain one would be a guess presented as a fact.
 */
export async function listEvents(): Promise<EventSummary[]> {
  try {
    const snap = await db().collection("tournaments").get();
    const events: EventSummary[] = [];

    for (const doc of snap.docs) {
      if (!isEventId(doc.id)) continue;
      const data = doc.data() as
        | { year?: string; name?: string; startDate?: string }
        | undefined;
      if (!data?.year) continue;
      events.push({
        id: doc.id,
        year: data.year,
        // Omitted rather than defaulted when absent: `sortEvents` falls back to
        // the year, and inventing a date would order two events confidently
        // and wrongly.
        ...(data.startDate ? { startDate: data.startDate } : {}),
        ...(data.name ? { name: data.name } : {}),
      });
    }

    return sortEvents(events);
  } catch {
    // Firestore unreachable. An empty list is the honest answer and every
    // caller already handles "there is no previous event".
    return [];
  }
}

/**
 * The event before this one, read from Firestore.
 *
 * Returns nothing when there is no earlier event, which is the first year of a
 * fresh install and is not an error — the caller draws without seeds.
 */
export async function findPreviousEvent(current: {
  id: string;
  year: string;
}): Promise<EventSummary | undefined> {
  return previousEvent(await listEvents(), current);
}

/**
 * The calendar year of an event, from its id.
 *
 * The id and the year used to be the same four digits, so every function that
 * received one had the other for free and dozens of them quietly relied on it
 * — writing it into a `year` field, printing it in a mail subject, putting it
 * in an error message. Once an id can be `kendo-tournament-2026` that stops
 * being true, and the failure is not a crash: it is a receipt that says
 * "Taikai kendo-tournament-2026".
 *
 * This is the cheap way back to the year without changing every signature in
 * the app to carry both. One document read, cached for a minute, and the id
 * itself is the fallback so a caller can always print *something* rather than
 * an empty string.
 */
const YEAR_CACHE_MS = 60_000;
const yearCache = new Map<string, { year: string; at: number }>();

export async function eventYear(eventId: string): Promise<string> {
  const hit = yearCache.get(eventId);
  if (hit && Date.now() - hit.at < YEAR_CACHE_MS) return hit.year;

  try {
    const snap = await db().collection("tournaments").doc(eventId).get();
    const year = (snap.data() as { year?: string } | undefined)?.year;
    if (year) {
      yearCache.set(eventId, { year, at: Date.now() });
      return year;
    }
  } catch {
    // Unreachable Firestore. Fall through to the id rather than failing a
    // request that was only going to print a year in a heading.
  }

  // A four-digit id *is* its year, which covers every event created before ids
  // existed. Anything else returns the id, which is wrong but visible — far
  // better than an empty string nobody can trace back to a cause.
  return eventId;
}

/** Forget a cached year. For tests and for whatever rewrites an event's year. */
export function clearEventYearCache(): void {
  yearCache.clear();
}
