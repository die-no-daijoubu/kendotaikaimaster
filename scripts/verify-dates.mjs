/**
 * Checks the date helpers and the registration-window resolver.
 *
 *   npm run verify:dates
 *
 * The date checks exist because of one specific bug: `new Date("2026-04-19")`
 * parses as UTC midnight and renders as April 18 anywhere west of
 * Greenwich. It is invisible to whoever wrote the code if they are on UTC, and
 * it would put the wrong day on the front page of the tournament. Several
 * cases below are anchored on real tournament dates so a regression is obvious.
 */
import assert from "node:assert/strict";
import process from "node:process";

import {
  formatClock,
  formatClockRange,
  parseDate,
  weekdayName,
  formatLong,
  formatShort,
  formatRange,
  daysBetween,
  isWithin,
  today,
  dayOf,
} from "@/lib/dates";
import {
  resolveRegistrationState,
  activeWindow,
  dayIsAvailable,
  mealsAvailable,
} from "@/lib/registration-window";
import { SEED_SETTINGS } from "@/lib/seed/event";

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split("\n")[0]}`);
  }
}

// ── Parsing ─────────────────────────────────────────────────────────────────

check("a valid date parses to its own parts", () => {
  assert.deepEqual(parseDate("2026-04-19"), { year: 2026, month: 4, day: 19 });
});

check("malformed dates return null rather than a wrong date", () => {
  for (const bad of ["", "2026-11", "2026/11/15", "15-11-2026", "2026-13-01", "2026-11-00", "abc"]) {
    assert.equal(parseDate(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

// ── The timezone bug this file exists for ───────────────────────────────────

check("formatting never shifts the day, whatever the timezone", () => {
  // Run each case under a timezone west of UTC, where the bug appears, and one
  // east of it, where a naive fix can overshoot the other way.
  const original = process.env.TZ;
  try {
    for (const tz of ["America/Los_Angeles", "America/New_York", "UTC", "Asia/Tokyo"]) {
      process.env.TZ = tz;
      assert.equal(formatLong("2026-04-19"), "April 19, 2026", `formatLong under ${tz}`);
      assert.equal(formatShort("2026-04-19"), "Apr 19", `formatShort under ${tz}`);
      assert.equal(weekdayName("2026-04-19"), "Sunday", `weekdayName under ${tz}`);
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

check("dayOf reads a timestamp in the hall's zone, not the stored UTC one", () => {
  // The case that made this exist: a registration stored at 02:54Z was
  // submitted at 10:54pm Eastern the evening before. `slice(0, 10)` lists it
  // as having arrived a day later than it did, and nobody checks a date that
  // looks plausible.
  assert.equal("2026-04-19T02:54:22.441Z".slice(0, 10), "2026-04-19", "what the naive version says");
  assert.equal(dayOf("2026-04-19T02:54:22.441Z"), "2026-04-18");
  // Midday is the same day either way, in both halves of the year.
  assert.equal(dayOf("2026-04-16T13:40:32.377Z"), "2026-04-16");
  assert.equal(dayOf("2026-01-15T13:00:00.000Z"), "2026-01-15");
  // Standard time, so the offset is five hours rather than four: 00:30Z on the
  // 15th is still 7:30pm on the 14th.
  assert.equal(dayOf("2026-01-15T00:30:00.000Z"), "2026-01-14");
  // The reader's own timezone must not change the answer — this renders on a
  // UTC server and again in a browser anywhere, and the two must agree or the
  // page hydrates to different text than it was sent as.
  const original = process.env.TZ;
  try {
    for (const tz of ["America/Los_Angeles", "America/New_York", "UTC", "Asia/Tokyo"]) {
      process.env.TZ = tz;
      assert.equal(dayOf("2026-04-19T02:54:22.441Z"), "2026-04-18", `dayOf under ${tz}`);
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
  // Anything that is not a timestamp is handed back, never a bad-date string.
  assert.equal(dayOf("2026-04-19"), "2026-04-19");
  assert.equal(dayOf("not a date"), "not a date");
});

check("weekdays are right for real tournament dates", () => {
  // The sample event: Friday 17th, Saturday 18th, Sunday 19th of April.
  assert.equal(weekdayName("2026-04-17"), "Friday");
  assert.equal(weekdayName("2026-04-18"), "Saturday");
  assert.equal(weekdayName("2026-04-19"), "Sunday");
  // A Sunday: 12 October 2025.
  assert.equal(weekdayName("2025-10-12"), "Sunday");
  // A three-day weekend: 25–27 October 2024, Friday to Sunday.
  assert.equal(weekdayName("2024-10-25"), "Friday");
  assert.equal(weekdayName("2024-10-27"), "Sunday");
  // A leap day, where the algorithm's month table earns its keep.
  assert.equal(weekdayName("2024-02-29"), "Thursday");
});

check("ranges collapse a shared month and year", () => {
  assert.equal(formatRange("2026-04-17", "2026-04-19"), "April 17–19, 2026");
});

check("ranges spanning a month keep both months", () => {
  assert.equal(formatRange("2026-10-30", "2026-11-02"), "October 30 – November 2, 2026");
});

check("ranges spanning a year keep both years", () => {
  assert.equal(formatRange("2026-12-30", "2027-01-02"), "December 30, 2026 – January 2, 2027");
});

check("daysBetween counts whole days in both directions", () => {
  assert.equal(daysBetween("2026-04-17", "2026-04-19"), 2);
  assert.equal(daysBetween("2026-04-19", "2026-04-17"), -2);
  assert.equal(daysBetween("2026-04-19", "2026-04-19"), 0);
  // Across a leap day.
  assert.equal(daysBetween("2024-02-28", "2024-03-01"), 2);
  // Across a DST boundary in US Eastern, where a naive hour-based difference
  // would come out at 1.958 days and round wrong.
  assert.equal(daysBetween("2026-03-07", "2026-03-09"), 2);
});

check("today() returns a well-formed date", () => {
  assert.ok(parseDate(today()), `today() gave ${today()}`);
});

check("isWithin is inclusive at both ends", () => {
  assert.equal(isWithin("2026-02-03", "2026-02-03", "2026-04-04"), true);
  assert.equal(isWithin("2026-04-04", "2026-02-03", "2026-04-04"), true);
  assert.equal(isWithin("2026-08-31", "2026-02-03", "2026-04-04"), false);
  assert.equal(isWithin("2026-04-05", "2026-02-03", "2026-04-04"), false);
});

// ── Registration windows ────────────────────────────────────────────────────

const WINDOWS = SEED_SETTINGS.registrationWindows;

check("before anything opens, the next window is named", () => {
  const state = resolveRegistrationState(WINDOWS, "2026-01-05");
  assert.equal(state.status, "before");
  assert.equal(state.next.id, "regular");
});

check("the regular window is open on its first and last day", () => {
  for (const date of ["2026-02-03", "2026-03-15", "2026-04-04"]) {
    const state = resolveRegistrationState(WINDOWS, date);
    assert.equal(state.status, "open", `expected open on ${date}`);
    assert.equal(state.window.id, "regular");
  }
});

check("the day after the deadline is the late window, not closed", () => {
  const state = resolveRegistrationState(WINDOWS, "2026-04-05");
  assert.equal(state.status, "open");
  assert.equal(state.window.id, "late");
});

check("the event days themselves are the at-the-door window", () => {
  const state = resolveRegistrationState(WINDOWS, "2026-04-18");
  assert.equal(state.status, "open");
  assert.equal(state.window.id, "day-of");
});

check("after the event, registration is closed", () => {
  const state = resolveRegistrationState(WINDOWS, "2026-04-20");
  assert.equal(state.status, "closed");
  assert.equal(state.last.id, "day-of");
});

check("no windows at all is reported, not treated as closed", () => {
  assert.equal(resolveRegistrationState([], "2026-04-18").status, "unconfigured");
});

check("a gap between windows is distinguishable from being closed", () => {
  const gapped = [
    { ...WINDOWS[0], closesAt: "2026-02-26" },
    { ...WINDOWS[1], opensAt: "2026-04-02" },
  ];
  const state = resolveRegistrationState(gapped, "2026-03-15");
  assert.equal(state.status, "between");
  assert.equal(state.previous.id, "regular");
  assert.equal(state.next.id, "late");
});

check("overlapping windows resolve to the earlier one", () => {
  // A misconfiguration must not silently charge the higher late fee.
  const overlapping = [
    { ...WINDOWS[1] },
    { ...WINDOWS[0], closesAt: "2026-04-02" },
  ];
  const state = resolveRegistrationState(overlapping, "2026-03-30");
  assert.equal(state.status, "open");
  assert.equal(state.window.id, "regular", "the cheaper, earlier window should win");
});

check("the resolver does not reorder its input", () => {
  const input = [...WINDOWS].reverse();
  const copy = [...input];
  resolveRegistrationState(input, "2026-02-26");
  assert.deepEqual(input, copy);
});

// ── What each window permits ────────────────────────────────────────────────

check("meals are only orderable during regular registration", () => {
  assert.equal(mealsAvailable(WINDOWS, "2026-02-26"), true);
  assert.equal(mealsAvailable(WINDOWS, "2026-04-09"), false, "catering is ordered by then");
  assert.equal(mealsAvailable(WINDOWS, "2026-04-18"), false);
  assert.equal(mealsAvailable(WINDOWS, "2026-01-05"), false, "nothing is open yet");
});

check("the tournament day cannot be bought at the door", () => {
  const tournamentDay = SEED_SETTINGS.days.find((d) => d.kind === "tournament").id;
  assert.equal(dayIsAvailable(WINDOWS, "2026-02-26", tournamentDay), true);
  assert.equal(dayIsAvailable(WINDOWS, "2026-04-02", tournamentDay), true, "late still allows it");
  assert.equal(
    dayIsAvailable(WINDOWS, "2026-04-18", tournamentDay),
    false,
    "brackets and shinpan are fixed by the day itself"
  );
});

check("seminar days are still available at the door", () => {
  assert.equal(dayIsAvailable(WINDOWS, "2026-04-18", "sat"), true);
});

check("nothing is available when no window is open", () => {
  assert.equal(activeWindow(WINDOWS, "2026-01-05"), null);
  assert.equal(dayIsAvailable(WINDOWS, "2026-12-01", "sat"), false);
});

// ── The wall clock ──────────────────────────────────────────────────────────
//
// Shared because it had been written three times privately. The boundary cases
// are the ones a naive `h % 12` gets wrong, and they are both real times a
// tournament uses: noon is when a Saturday half-day starts and midnight is
// what an empty field turns into.

check("noon and midnight are 12, not 0", () => {
  assert.equal(formatClock("12:00"), "12:00 PM");
  assert.equal(formatClock("00:00"), "12:00 AM");
  assert.equal(formatClock("00:30"), "12:30 AM");
});

check("the real doors and dinner times read as people say them", () => {
  assert.equal(formatClock("18:30"), "6:30 PM");
  assert.equal(formatClock("08:00"), "8:00 AM");
  assert.equal(formatClock("21:45"), "9:45 PM");
  assert.equal(formatClock("23:59"), "11:59 PM");
});

check("anything that is not a wall clock is handed back untouched", () => {
  // What an organizer typed is better shown than silently blanked.
  for (const junk of ["", "tbc", "6pm", "24:00", "1830", "18:3"]) {
    assert.equal(formatClock(junk), junk);
  }
});

check("the flyer's three days read the way the flyer prints them", () => {
  // Both ends in the same half of the day: say the meridiem once.
  assert.equal(formatClockRange("18:45", "20:45"), "6:45 – 8:45 PM");
  // Across noon: say it twice, because dropping either one is ambiguous.
  assert.equal(formatClockRange("09:00", "16:00"), "9:00 AM – 4:00 PM");
  assert.equal(formatClockRange("08:30", "18:00"), "8:30 AM – 6:00 PM");
});

check("a half-set pair of hours never invents the missing end", () => {
  // No start is not a range. `eventDaySchema` refuses an end without a start,
  // and this agrees with it rather than rendering a state that cannot be saved.
  assert.equal(formatClockRange(undefined, undefined), null);
  assert.equal(formatClockRange(undefined, "16:00"), null);
  // A start alone is the honest half and prints as a plain time.
  assert.equal(formatClockRange("09:00", undefined), "9:00 AM");
});

check("hours that are not wall clocks are not collapsed", () => {
  // `formatClock` hands junk back untouched, so trimming a meridiem off it
  // would corrupt what an organizer typed.
  assert.equal(formatClockRange("tbc", "16:00"), "tbc – 4:00 PM");
  assert.equal(formatClockRange("09:00", "tbc"), "9:00 AM – tbc");
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-dates: ${passed} checks passed`);
