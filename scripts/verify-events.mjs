/**
 * Checks what identifies an event, and what its number is.
 *
 *   npm run verify:events
 *
 * Pure — no server, no Firestore.
 *
 * **The id is a Firestore path segment**, and that is why half this file is
 * about refusing things rather than accepting them. `tournaments/{year}` was
 * safe partly by accident: `YEAR` allowed four digits between 2000 and 2100, so
 * the value could not contain a separator, a dot, or a traversal. Replacing it
 * with a friendlier slug gives all of that back unless the rules are written
 * down and held, so they are held here.
 *
 * The rules:
 *
 * - An id is lowercase letters, digits and hyphens, starts alphanumeric, 3–64
 *   characters. Nothing else, ever.
 * - A four-digit year is still a valid id, so no existing document moves.
 * - An id is generated once from the name and then never tracks a rename.
 * - A number is optional, counts from a stated anchor, and never prints 0th.
 */
import assert from "node:assert/strict";

import {
  EVENT_ID_RE,
  eventIdFor,
  eventIdProblem,
  eventNumber,
  isEventId,
  previousEvent,
  sortEvents,
} from "@/lib/events";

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

// ── What an id may be ───────────────────────────────────────────────────────

check("A plain slug is accepted", () => {
  for (const id of ["kendo-tournament-2026", "taikai-2026", "spring-cup-2027", "abc"]) {
    assert.equal(eventIdProblem(id), null, id);
  }
});

check("A four-digit year is still a valid id", () => {
  // The whole reason no existing document has to move.
  for (const year of ["2024", "2026", "2099"]) {
    assert.equal(eventIdProblem(year), null, year);
  }
});

check("The rehearsal year is a valid id", () => {
  // 2099 is a real document root today; the event-id work replaces the sentinel
  // but must not be blocked by the id rules in the meantime.
  assert.ok(isEventId("2099"));
});

// ── What an id may never be ─────────────────────────────────────────────────

check("A path separator is refused", () => {
  // The one that matters: `tournaments/a/b` is a different tree entirely.
  for (const id of ["a/b", "../secrets", "kendo/2026", "/2026", "2026/"]) {
    assert.notEqual(eventIdProblem(id), null, id);
  }
});

check("Firestore's reserved ids are refused", () => {
  assert.notEqual(eventIdProblem("."), null);
  assert.notEqual(eventIdProblem(".."), null);
});

check("A leading hyphen is refused", () => {
  // Reads as a flag the moment an id reaches a command line.
  assert.notEqual(eventIdProblem("-2026"), null);
});

check("Uppercase is refused", () => {
  // Firestore ids are case-sensitive, so Taikai and taikai would be two events
  // nobody could tell apart in a URL.
  assert.notEqual(eventIdProblem("Taikai-2026"), null);
});

check("Empty, too short and too long are refused", () => {
  assert.notEqual(eventIdProblem(""), null);
  assert.notEqual(eventIdProblem("ab"), null);
  assert.notEqual(eventIdProblem("a".repeat(65)), null);
  assert.equal(eventIdProblem("a".repeat(64)), null);
});

check("Whitespace and dots inside are refused", () => {
  for (const id of ["kendo 2026", "kendo.2026", "kendo\t2026", "kendo\n2026"]) {
    assert.notEqual(eventIdProblem(id), null, JSON.stringify(id));
  }
});

check("Every problem message is something a person could act on", () => {
  for (const id of ["", "..", "a/b", "-x", "AB-2026", "ab"]) {
    const problem = eventIdProblem(id);
    assert.ok(problem && problem.length > 15, `unhelpful message for ${JSON.stringify(id)}`);
  }
});

check("isEventId agrees with eventIdProblem, and rejects non-strings", () => {
  assert.equal(isEventId("kendo-2026"), true);
  for (const junk of [undefined, null, 2026, {}, [], true]) {
    assert.equal(isEventId(junk), false, JSON.stringify(junk));
  }
});

check("The exported pattern matches the predicate", () => {
  // Two statements of the same rule; they must not drift.
  for (const id of ["kendo-2026", "2026", "abc", "-x", "AB", "a/b", "ab"]) {
    const byRe = EVENT_ID_RE.test(id);
    const byFn = eventIdProblem(id) === null;
    assert.equal(byRe, byFn, id);
  }
});

// ── Generating one ──────────────────────────────────────────────────────────

check("A name and a year become a slug", () => {
  assert.equal(eventIdFor("Kendo Tournament", 2026), "kendo-tournament-2026");
  assert.equal(eventIdFor("Spring Cup", "2027"), "spring-cup-2027");
});

check("Accents are folded rather than dropped", () => {
  // "Kenkyukai", not "Kenkykai" — the letter survives, the mark does not.
  assert.equal(eventIdFor("Kenkyūkai", 2026), "kenkyukai-2026");
  assert.equal(eventIdFor("Ōsaka Cup", 2026), "osaka-cup-2026");
});

check("A name that already ends in the year does not repeat it", () => {
  assert.equal(eventIdFor("Taikai 2026", 2026), "taikai-2026");
});

check("Punctuation collapses to single hyphens with no trailing one", () => {
  assert.equal(eventIdFor("Kendo -- Tournament!!", 2026), "kendo-tournament-2026");
  assert.equal(eventIdFor("Kendo (Open)", 2026), "kendo-open-2026");
});

check("A name with nothing usable in it still yields a valid id", () => {
  // A club whose name is entirely non-Latin must not produce an empty path.
  for (const name of ["", "   ", "!!!", "剣道"]) {
    const id = eventIdFor(name, 2026);
    assert.equal(eventIdProblem(id), null, `${JSON.stringify(name)} -> ${id}`);
  }
});

check("Every generated id is a valid id", () => {
  const names = [
    "Kendo Tournament", "A", "The Very Long Annual Championship Of Somewhere Rather Distant",
    "Ōsaka", "2026", "---", "a-b-c",
  ];
  for (const name of names) {
    const id = eventIdFor(name, 2026);
    assert.equal(eventIdProblem(id), null, `${JSON.stringify(name)} -> ${JSON.stringify(id)}`);
  }
});

check("A very long name is cut to a valid length", () => {
  const id = eventIdFor("x".repeat(200), 2026);
  assert.ok(id.length <= 64, `${id.length} characters`);
  assert.equal(eventIdProblem(id), null);
});

// ── Numbering ───────────────────────────────────────────────────────────────

const numbering = { tournament: { year: 2026, number: 37 }, seminar: { year: 2026, number: 20 } };

check("No anchor means no number, not a first", () => {
  // A club that does not number its events must not be handed "1st".
  assert.equal(eventNumber(undefined, "tournament", 2026), undefined);
  assert.equal(eventNumber({}, "tournament", 2026), undefined);
  assert.equal(eventNumber({ seminar: { year: 2026, number: 5 } }, "tournament", 2026), undefined);
});

check("The anchor year returns the anchor number", () => {
  assert.equal(eventNumber(numbering, "tournament", 2026), 37);
  assert.equal(eventNumber(numbering, "seminar", 2026), 20);
});

check("Later years count up, and the two kinds count separately", () => {
  assert.equal(eventNumber(numbering, "tournament", 2027), 38);
  assert.equal(eventNumber(numbering, "tournament", 2030), 41);
  assert.equal(eventNumber(numbering, "seminar", 2027), 21);
});

check("Earlier years count back, which is what an archive page needs", () => {
  assert.equal(eventNumber(numbering, "tournament", 2024), 35);
});

check("It stops at 1 rather than printing a 0th", () => {
  const base = { tournament: { year: 2026, number: 2 } };
  assert.equal(eventNumber(base, "tournament", 2025), 1);
  assert.equal(eventNumber(base, "tournament", 2024), undefined);
  assert.equal(eventNumber(base, "tournament", 2000), undefined);
});

check("A year that is not a year yields nothing", () => {
  for (const y of ["", "abc", undefined, null, {}]) {
    assert.equal(eventNumber(numbering, "tournament", y), undefined, JSON.stringify(y));
  }
});

check("A string year works the same as a number", () => {
  assert.equal(eventNumber(numbering, "tournament", "2027"), 38);
});

// ── Choosing the previous event ──────────────────────────────────────
//
// This replaced `String(Number(year) - 1)`, which was the whole of "last year"
// until a year could hold two events. The subtraction was wrong twice over: it
// cannot survive a slug id, and it assumed a gap of exactly one year, so a club
// that skipped a year silently got no seeds.

const EVENTS = [
  { id: "kendo-tournament-2024", year: "2024", startDate: "2024-11-16" },
  { id: "spring-cup-2026", year: "2026", startDate: "2026-04-11" },
  { id: "kendo-tournament-2026", year: "2026", startDate: "2026-04-17" },
  { id: "kendo-tournament-2027", year: "2027", startDate: "2027-11-12" },
];

check("Events sort newest first", () => {
  assert.deepEqual(
    sortEvents(EVENTS).map((e) => e.id),
    ["kendo-tournament-2027", "kendo-tournament-2026", "spring-cup-2026", "kendo-tournament-2024"]
  );
});

check("Sorting does not mutate what it was handed", () => {
  const original = EVENTS.map((e) => e.id);
  sortEvents(EVENTS);
  assert.deepEqual(EVENTS.map((e) => e.id), original);
});

check("The previous event is the one before, not the year minus one", () => {
  // That year does not exist. Subtraction returned nothing and said nothing.
  assert.equal(
    previousEvent(EVENTS, { id: "spring-cup-2026", year: "2026", startDate: "2026-04-11" })?.id,
    "kendo-tournament-2024"
  );
});

check("Two events in one year are ordered by date, not by name", () => {
  // The bug this ordering exists to prevent: by id, `spring-cup-2026` sorts
  // before `kendo-tournament-2026` on the letter S, so April's tournament
  // would have been seeded from April's — which is right — but April's would
  // have been seeded from April's, an event that had not happened yet.
  assert.equal(
    previousEvent(EVENTS, { id: "kendo-tournament-2026", year: "2026", startDate: "2026-04-17" })?.id,
    "spring-cup-2026"
  );
});

check("An event never precedes itself", () => {
  for (const e of EVENTS) {
    assert.notEqual(previousEvent(EVENTS, e)?.id, e.id, e.id);
  }
});

check("The earliest event has no predecessor", () => {
  assert.equal(
    previousEvent(EVENTS, { id: "kendo-tournament-2024", year: "2024", startDate: "2024-11-16" }),
    undefined
  );
});

check("An empty list has no predecessor, and does not throw", () => {
  assert.equal(previousEvent([], { id: "kendo-tournament-2026", year: "2026" }), undefined);
});

check("An event not in the list still finds what precedes it", () => {
  // A draw can run before the root document is written; losing every seed
  // because of that would be a silent wrong answer.
  assert.equal(
    previousEvent(EVENTS, { id: "spring-cup-2028", year: "2028", startDate: "2028-04-08" })?.id,
    "kendo-tournament-2027"
  );
});

check("An event with no start date falls back to its year", () => {
  const mixed = [
    { id: "old-event-2024", year: "2024" },
    { id: "new-event-2026", year: "2026" },
  ];
  assert.equal(previousEvent(mixed, { id: "new-event-2026", year: "2026" })?.id, "old-event-2024");
});

check("A dated event and an undated one in the same year still order stably", () => {
  // Nothing here is *correct* — there is no information to be correct with —
  // but it must be deterministic rather than depending on Firestore's order.
  const mixed = [
    { id: "a-event-2026", year: "2026" },
    { id: "b-event-2026", year: "2026", startDate: "2026-04-11" },
  ];
  assert.deepEqual(sortEvents(mixed).map((e) => e.id), sortEvents([...mixed].reverse()).map((e) => e.id));
});

check("Years are compared as strings without falling over on width", () => {
  const wide = [{ id: "old-999", year: "0999" }, { id: "new-2026", year: "2026" }];
  assert.equal(previousEvent(wide, { id: "new-2026", year: "2026" })?.id, "old-999");
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:events — ${passed} checks passed`);
