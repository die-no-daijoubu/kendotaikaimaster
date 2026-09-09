import type { DateString, IsoTimestamp } from "@/types";

/**
 * Calendar-date helpers that never touch `Date`.
 *
 * `new Date("2026-04-19")` parses as UTC midnight, and in Eastern time renders
 * as April 18 — the tournament would advertise itself on the wrong day.
 * Every function here works on the string's parts directly.
 *
 * Pure, so `npm run verify` can check the off-by-one that would otherwise only
 * show up to someone in the wrong timezone.
 */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function parseDate(date: DateString): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/**
 * Today in the given IANA zone, as "YYYY-MM-DD".
 *
 * The default is a fallback for callers with nothing better to pass. Anything
 * the event itself is measured against passes `TOURNAMENT_TIME_ZONE`, which a
 * deployment can set.
 */
export function today(timeZone = "America/New_York"): DateString {
  // `en-CA` formats as YYYY-MM-DD, which is exactly the shape we store.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * The calendar day an ISO **timestamp** fell on, as `"YYYY-MM-DD"`.
 *
 * `at.slice(0, 10)` is the obvious version and it is wrong for a fifth of the
 * day: the server stores UTC, so anything submitted after early evening in the
 * hall's zone carries tomorrow's date in its own string. A registration made at
 * 10:54pm on the Sunday is listed as having arrived on the Monday, which is the
 * kind of error nobody checks because the number looks plausible.
 *
 * The default is the same fallback `today()` above carries. A caller that knows
 * which event the timestamp belongs to should pass `TOURNAMENT_TIME_ZONE`, so a
 * deployment that set its own zone is not read against somebody else's.
 * `Intl` rather than `getDate()`, per this file's opening note.
 */
export function dayOf(at: IsoTimestamp, timeZone = "America/New_York"): DateString {
  // A bare `"YYYY-MM-DD"` is already a calendar day and has no zone to convert
  // from. Handing it to `Date` is the exact bug at the top of this file —
  // it would parse as UTC midnight and come back as the day before.
  if (parseDate(at)) return at;
  const parsed = new Date(at);
  // A stored value that is not a timestamp is handed back as far as it goes,
  // rather than rendered as the string a bad date produces, or silently blanked.
  if (Number.isNaN(parsed.getTime())) return at.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

/** Sakamoto's algorithm — no Date, no timezone. 0 = Sunday. */
function dayOfWeek(year: number, month: number, day: number): number {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = month < 3 ? year - 1 : year;
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1] + day) % 7;
}

export function weekdayName(date: DateString): string {
  const p = parseDate(date);
  return p ? DAYS[dayOfWeek(p.year, p.month, p.day)] : "";
}

/** "April 19, 2026" */
export function formatLong(date: DateString): string {
  const p = parseDate(date);
  return p ? `${MONTHS[p.month - 1]} ${p.day}, ${p.year}` : date;
}

/** "Apr 19" */
export function formatShort(date: DateString): string {
  const p = parseDate(date);
  return p ? `${MONTHS[p.month - 1].slice(0, 3)} ${p.day}` : date;
}

/**
 * `"18:30"` → `"6:30 PM"`. Wall-clock text, never a `Date`.
 *
 * Here rather than beside each caller because it had already been written
 * three times — `lib/venues.ts`, `lib/mail-templates.ts` and, nearly, the
 * public price list. Three private copies of one twelve-hour clock is how a
 * page ends up printing "Doors 18:30" beside "Dinner 6:00 PM", which is what
 * the landing page did until this was shared.
 *
 * Anything that is not `HH:MM` is handed back untouched: the stored value is
 * what an organizer typed into a time field, and a garbled one is better shown
 * than silently blanked.
 */
export function formatClock(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  if (h > 23) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${m[2]} ${suffix}`;
}

/**
 * The advertised hours of a day: `"09:00"`, `"16:00"` → `"9:00 AM – 4:00 PM"`.
 *
 * The meridiem is collapsed when both ends share one, so Friday reads
 * `"6:45 – 8:45 PM"` rather than repeating PM twice in six characters. That is
 * how the flyer prints it and how anybody would say it aloud.
 *
 * `null` when there is no start, because a finishing time with no start is not
 * a range and printing a bare `"8:45 PM"` would read as one — `eventDaySchema`
 * refuses that combination, and this agrees with it rather than inventing a
 * rendering for a state that cannot be saved. A start with no end is the
 * honest half of a range and is printed as the plain time.
 */
export function formatClockRange(
  start: string | undefined,
  end: string | undefined
): string | null {
  if (!start) return null;
  if (!end) return formatClock(start);

  const from = formatClock(start);
  const to = formatClock(end);
  // Only collapse when both were understood as clock times. `formatClock`
  // hands back anything else untouched, and trimming " AM" off a value an
  // organizer typed by hand would corrupt it.
  const fromParts = /^(.*) (AM|PM)$/.exec(from);
  const toParts = /^(.*) (AM|PM)$/.exec(to);
  if (fromParts && toParts && fromParts[2] === toParts[2]) {
    return `${fromParts[1]} – ${to}`;
  }
  return `${from} – ${to}`;
}

/**
 * "April 17–19, 2026", collapsing whatever the two dates share.
 * Falls back to two full dates when they share nothing.
 */
export function formatRange(start: DateString, end: DateString): string {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b) return `${start} – ${end}`;
  if (a.year === b.year && a.month === b.month) {
    return `${MONTHS[a.month - 1]} ${a.day}–${b.day}, ${a.year}`;
  }
  if (a.year === b.year) {
    return `${MONTHS[a.month - 1]} ${a.day} – ${MONTHS[b.month - 1]} ${b.day}, ${a.year}`;
  }
  return `${formatLong(start)} – ${formatLong(end)}`;
}

/**
 * Whole days from `from` to `to`, negative if `to` is earlier.
 *
 * Uses UTC deliberately: both ends are constructed at UTC midnight, so the
 * offsets cancel and the difference is exact. This is the one place a Date is
 * safe, because no value is ever formatted for display.
 */
export function daysBetween(from: DateString, to: DateString): number | null {
  const a = parseDate(from);
  const b = parseDate(to);
  if (!a || !b) return null;
  const ms = Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day);
  return Math.round(ms / 86_400_000);
}

/**
 * `n` calendar months on from a date, clamped to the end of the month.
 *
 * Calendar months, not thirty-day blocks, because that is what the rule being
 * measured says: a waiting period of "3 months after 1 Kyu" granted on the 15th
 * is satisfied on the 15th three months later, whatever those months contain.
 * Ninety days would make a grade granted in December wait longer than one
 * granted in July, which nobody's published table means.
 *
 * **Clamped, not rolled over.** 31 January plus one month is 28 February (29 in
 * a leap year), not 3 March. `new Date(2026, 0, 31)` rolled forward is how a
 * waiting period comes out three days long for exactly the people whose
 * certificate is dated the 31st.
 *
 * Negative `n` goes backwards, by the same rule.
 */
export function addMonths(date: DateString, n: number): DateString | null {
  const p = parseDate(date);
  if (!p) return null;

  const total = (p.year * 12 + (p.month - 1)) + n;
  const year = Math.floor(total / 12);
  const month = total - year * 12 + 1;
  const day = Math.min(p.day, daysInMonth(year, month));

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Days in a month, Gregorian leap rule and all. No `Date`. */
function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** ISO date strings sort lexicographically, so plain comparison is correct. */
export function isBefore(a: DateString, b: DateString): boolean {
  return a < b;
}

export function isOnOrAfter(a: DateString, b: DateString): boolean {
  return a >= b;
}

/** True when `date` falls within [start, end] inclusive. */
export function isWithin(date: DateString, start: DateString, end: DateString): boolean {
  return date >= start && date <= end;
}
