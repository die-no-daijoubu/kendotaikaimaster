/**
 * Checks the public venue list says what each venue is for.
 *
 *   npm run verify:venues
 *
 * Pure — no server, no Firestore. Worth pinning because the failure is silent
 * and only visible to somebody who does not already know the answer: four
 * correct addresses in an arbitrary order, two of them restaurants, and no way
 * to tell which one to turn up at on Sunday morning.
 */
import assert from "node:assert/strict";

import { townOf, venuesWithUses } from "@/lib/venues";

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

const venues = [
  { id: "gourmet", name: "Gourmet Garden", address: "95 Sample Ave" },
  { id: "hall-b", name: "Northgate Community Gym", address: "42 Sample St" },
  { id: "hall-a", name: "Riverside Sports Hall", address: "100 Example Rd" },
];

const days = [
  { id: "fri", label: "Friday — Welcome Seminar", date: "2025-10-10", kind: "seminar", venueId: "hall-a" },
  { id: "sat", label: "Saturday — Kendo Seminar", date: "2025-10-11", kind: "seminar", venueId: "hall-b" },
  { id: "sun", label: "Sunday — Kendo Tournament", date: "2025-10-12", kind: "tournament", venueId: "hall-b" },
];

const meal = (over = {}) => ({
  id: "dinner",
  label: "Saturday dinner",
  kind: "meal",
  amountCents: 4000,
  dayIds: ["sat"],
  active: true,
  order: 1,
  ...over,
});

check("A venue lists the days held there, in the order they happen", () => {
  const out = venuesWithUses(venues, days);
  const hallB = out.find((v) => v.id === "hall-b");
  assert.deepEqual(hallB.uses, ["Saturday — Kendo Seminar", "Sunday — Kendo Tournament"]);
});

check("Venues are ordered by when they are first used, not as stored", () => {
  // Stored order puts the restaurant first; the reader wants Friday's hall.
  const out = venuesWithUses(venues, days, [meal({ venueId: "gourmet" })]);
  assert.deepEqual(out.map((v) => v.id), ["hall-a", "hall-b", "gourmet"]);
});

check("A meal elsewhere names its own venue", () => {
  const out = venuesWithUses(venues, days, [meal({ venueId: "gourmet" })]);
  assert.deepEqual(out.find((v) => v.id === "gourmet").uses, ["Saturday dinner"]);
});

check("A meal with a time says the time, in wall clock", () => {
  const out = venuesWithUses(venues, days, [meal({ venueId: "gourmet", servedAt: "18:30" })]);
  assert.deepEqual(out.find((v) => v.id === "gourmet").uses, ["Saturday dinner · 6:30 PM"]);
});

check("Noon and midnight do not come out as 0", () => {
  const at = (t) =>
    venuesWithUses(venues, days, [meal({ venueId: "gourmet", servedAt: t })]).find(
      (v) => v.id === "gourmet"
    ).uses[0];
  assert.match(at("12:00"), /12:00 PM$/);
  assert.match(at("00:15"), /12:15 AM$/);
});

check("A meal at the day's own venue is not repeated", () => {
  // No `venueId` means "wherever that day is", which the day line already says.
  const out = venuesWithUses(venues, days, [meal({ label: "Saturday lunch" })]);
  assert.deepEqual(out.find((v) => v.id === "hall-b").uses, [
    "Saturday — Kendo Seminar",
    "Sunday — Kendo Tournament",
  ]);
});

check("Last year's menu is not advertised", () => {
  const out = venuesWithUses(venues, days, [meal({ venueId: "gourmet", active: false })]);
  assert.equal(out.find((v) => v.id === "gourmet"), undefined);
});

check("Only meals name a venue this way — a day-priced item does not", () => {
  const out = venuesWithUses(venues, days, [
    meal({ kind: "event-day", venueId: "gourmet", label: "Sunday entry" }),
  ]);
  assert.equal(out.find((v) => v.id === "gourmet"), undefined);
});

check("A venue nothing points at is not listed at all", () => {
  /**
   * **Reversed**, at an organizer's request. It used to be listed with an
   * empty `uses`, which is how a landing page came to
   * announce a hall for a weekend whose halls were unconfirmed — the venue's
   * id had been renamed and every day's reference dropped with it.
   */
  const out = venuesWithUses(venues, days);
  assert.equal(out.find((v) => v.id === "gourmet"), undefined);
  for (const v of out) assert.ok(v.uses.length > 0, `${v.id} is listed without a use`);
});

check("Name and address survive untouched", () => {
  const out = venuesWithUses(venues, days);
  const hallA = out.find((v) => v.id === "hall-a");
  assert.equal(hallA.name, "Riverside Sports Hall");
  assert.equal(hallA.address, "100 Example Rd");
  assert.ok(!("rank" in hallA), "the sort key must not leak into the page");
});

check("No days and no meals is an empty list, not a crash", () => {
  assert.deepEqual(venuesWithUses([], [], []), []);
  // Nothing points at anything, so nothing is listed — the section renders
  // no heading rather than three addresses with no reason given.
  assert.deepEqual(venuesWithUses(venues, []), []);
});

check("A day with no venue yet claims nothing and consumes no rank", () => {
  // Friday is unplaced; Saturday's venue must still sort first — the
  // unplaced day ahead of it must not claim a rank of its own.
  const unplaced = [{ ...days[0], venueId: undefined }, days[1], days[2]];
  const out = venuesWithUses(venues, unplaced);
  assert.equal(out[0].id, "hall-b");
  assert.deepEqual(out[0].uses, ["Saturday — Kendo Seminar", "Sunday — Kendo Tournament"]);
});

check("A year where no day has a venue lists no venue at all", () => {
  // A part-built configuration: three halls typed in, no day pointing
  // at any of them. The page says nothing rather than naming one.
  const unplaced = days.map(({ venueId, ...rest }) => (void venueId, rest));
  assert.deepEqual(venuesWithUses(venues, unplaced), []);
});

check("A meal names its own venue even when its day has none", () => {
  const unplaced = [{ id: "sat", label: "Saturday — Kendo Seminar", date: "2025-10-11", kind: "seminar" }];
  const out = venuesWithUses(venues, unplaced, [meal({ venueId: "gourmet" })]);
  assert.deepEqual(out.find((v) => v.id === "gourmet").uses, ["Saturday dinner"]);
});

check("The town comes out of a three-part address", () => {
  assert.equal(townOf("42 Sample Street, Northgate, IL 60001"), "Northgate");
  assert.equal(townOf("1374 N Main St, Springfield, MA 02368"), "Springfield");
  // Extra parts are fine — the town is always second from the end.
  assert.equal(townOf("Suite 3, 200 Example Avenue, Riverton, MA 02026"), "Riverton");
});

check("An address that never separated street from town yields no town", () => {
  // A full stop where the comma after "St." belongs leaves two parts, and the
  // old inline slice put the whole street address in the hero's town line:
  // "April 13–15, 2026 · 800 N Main St. Springfield, MA". Saying nothing is
  // the same rule an unconfirmed venue follows.
  assert.equal(townOf("100 Example Rd. Springfield, IL 60000"), null);
  assert.equal(townOf("Springfield IL 60000"), null);
  assert.equal(townOf(""), null);
});

check("A part carrying a postcode is not offered as a town", () => {
  // Two commas but the town half still has the zip attached to it.
  assert.equal(townOf("800 N Main St, Springfield IL 60000, USA"), null);
});

check("The venues it was handed are not mutated", () => {
  const before = JSON.stringify(venues);
  venuesWithUses(venues, days, [meal({ venueId: "gourmet" })]);
  assert.equal(JSON.stringify(venues), before);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:venues — ${passed} checks passed`);
