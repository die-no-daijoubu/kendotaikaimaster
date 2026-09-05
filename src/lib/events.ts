/**
 * What identifies one event, and what its number is.
 *
 * Pure — no Firebase, no React, no DOM. `npm run verify:events` runs every rule
 * here with no server.
 *
 * **An event id is a Firestore document id**, and that is the whole reason this
 * file is careful. `tournaments/{eventId}` used to be `tournaments/{year}`,
 * where `YEAR` bounded the value to four digits between 2000 and 2100 — which
 * was doing more security work than it looked like, because it made a path
 * segment out of something that could not contain a separator, a dot, or a
 * traversal. A slug is friendlier and gives that up unless it is replaced, so
 * `EVENT_ID` below is at least as strict as `YEAR` was.
 *
 * **A four-digit year is still a valid id.** `2026` satisfies the slug rules,
 * so every document already sitting under `tournaments/2026` keeps working and
 * nothing has to be moved. That is not a grandfather clause anybody has to
 * remember — it falls out of the rules, and `verify:events` pins it.
 */

/** Lowercase, digits and hyphens; starts alphanumeric; 3–64 characters. */
export const EVENT_ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/;

/**
 * Why each of these is refused, since a permissive id here is a real hazard:
 *
 * - anything with `/` — a second path segment, so `tournaments/a/b/c`
 * - `.` and `..` — Firestore reserves both as document ids
 * - a leading hyphen — reads as a flag when an id reaches a CLI
 * - uppercase — Firestore ids are case-sensitive, so `Taikai` and `taikai`
 *   would be two events nobody can tell apart in a URL
 * - over 64 characters — well inside Firestore's limit, and long enough
 */
export function eventIdProblem(id: string): string | null {
  if (!id) return "An event id is required.";
  if (id === "." || id === "..") return "An event id cannot be . or ..";
  if (id.includes("/")) return "An event id cannot contain a slash.";
  if (id.length < 3) return "An event id needs at least three characters.";
  if (id.length > 64) return "An event id cannot be longer than 64 characters.";
  if (!EVENT_ID_RE.test(id)) {
    return "An event id is lowercase letters, digits and hyphens, starting with a letter or digit.";
  }
  return null;
}

export function isEventId(id: unknown): id is string {
  return typeof id === "string" && eventIdProblem(id) === null;
}

/**
 * Turn a name and a year into an id — `Kendo Tournament` + `2026` →
 * `kendo-tournament-2026`.
 *
 * **The id is generated once and then never tracks the name.** Renaming an
 * event changes what it is called and not where it lives: an id that followed a
 * rename would break every link anyone had shared, and the rename almost always
 * happens in the week people are sharing links. `/admin/settings` renames;
 * nothing renames an id.
 */
export function eventIdFor(name: string, year: string | number): string {
  const slug = String(name)
    .normalize("NFKD")
    // Strip accents rather than dropping the letters they sit on: "Kenkyūkai"
    // should become "kenkyukai", not "kenkykai".
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  const y = String(year);
  // A name that already ends in the year does not get it twice.
  const base = slug.endsWith(`-${y}`) || slug === y ? slug : slug ? `${slug}-${y}` : y;

  const trimmed = base.slice(0, 64).replace(/-+$/, "");
  return eventIdProblem(trimmed) === null ? trimmed : y;
}

/**
 * Which of the two things an event is numbered as.
 *
 * **Not what an event *contains*.** A weekend carries seminar days and
 * tournament days together — `TournamentSettings.days[].kind` says which is
 * which — and it has a seminar number *and* a tournament number. This type is
 * only for asking "the 37th what", which is why nothing below filters an event
 * list by it.
 */
export type EventKind = "tournament" | "seminar";

/** One event, as much of it as choosing between events needs. */
export interface EventSummary {
  id: string;
  year: string;
  /** `"2026-04-17"` — the first day. Absent on an event that has no days yet. */
  startDate?: string;
  name?: string;
}

/**
 * Newest first: by start date, then by year, then by id.
 *
 * **The start date leads, and that is the whole point of carrying it.** Two
 * events can now share a year, and ordering those by id would sort
 * `autumn-seminar-2026` before `kendo-tournament-2026` on the letter A — which
 * says nothing whatever about which happened first. Prior placings would then
 * seed a spring event from an autumn one that had not been held yet.
 *
 * Year is the fallback for an event with no days set up, and id is the last
 * resort so the order is at least stable and reproducible rather than dependent
 * on what Firestore happened to return first.
 */
function compareEvents(a: EventSummary, b: EventSummary): number {
  if (a.startDate && b.startDate && a.startDate !== b.startDate) {
    return b.startDate.localeCompare(a.startDate);
  }
  return b.year.localeCompare(a.year) || b.id.localeCompare(a.id);
}

export function sortEvents(events: EventSummary[]): EventSummary[] {
  return [...events].sort(compareEvents);
}

/**
 * The event immediately before this one, or nothing.
 *
 * Replaces `String(Number(year) - 1)`, which was the whole of "last year" until
 * a year could hold two events. Subtraction was wrong in two ways at once: it
 * cannot survive a slug id, and it assumed a gap of exactly one year, so a club
 * that skipped 2021 got no seeds in 2022 and nobody would have known why.
 *
 * **No filter by kind.** Prior placings want the last event that produced any,
 * and an event with none — a seminar-only weekend — simply has no archive to
 * read, which degrades to the same answer without inventing a field that no
 * existing event carries.
 *
 * `current` does not have to be in the list. A draw can run before the root
 * document is written, and losing every seed because of that would be a silent
 * wrong answer rather than an error anybody would see.
 */
export function previousEvent(
  events: EventSummary[],
  current: EventSummary
): EventSummary | undefined {
  return sortEvents(events).find(
    (e) => e.id !== current.id && compareEvents(e, current) > 0
  );
}


/**
 * "this year's tournament is the 37th" — the anchor a count is taken from.
 *
 * The app cannot count what happened before it existed, and a club adopting it
 * in its thirty-seventh year would otherwise be told it is running its first.
 * So the organizer states one year's number once and every later event counts
 * up from it.
 */
export interface EventNumberBase {
  year: number;
  number: number;
}

export type EventNumbering = Partial<Record<EventKind, EventNumberBase>>;

/**
 * The number to print, or nothing.
 *
 * Nothing is a real answer: a club that does not number its events should not
 * be handed a number, and blank must render blank rather than "1st".
 *
 * A year before the anchor counts backwards, which is right — an archive page
 * for two years before a 2026 anchor should say the 35th. It stops at 1 rather than
 * going to zero and negatives, because there is no 0th tournament and printing
 * one would be worse than printing none.
 */
export function eventNumber(
  numbering: EventNumbering | undefined,
  kind: EventKind,
  year: string | number
): number | undefined {
  const base = numbering?.[kind];
  if (!base) return undefined;

  const y = Number(year);
  if (!Number.isInteger(y)) return undefined;

  const n = base.number + (y - base.year);
  return n >= 1 ? n : undefined;
}
