/**
 * Checks the dashboard's arithmetic.
 *
 *   npm run verify:dashboard
 *
 * The organizer's ask for `/admin` is one long sentence of counting — *"how
 * many Fri, how many Sat (whole day vs half), how many Sunday … Sun indivs
 * (youth vs adult), Sun teams (youth vs adult, how many teams + extra/looking
 * for team), Sun other (shinpan/staff)"* — and every number on that screen is
 * one an organizer will check against a spreadsheet. So they are checked here,
 * against the shapes stored registrations actually hold rather than against
 * tidy inventions:
 *
 *   - **Nobody filled in the gender field** and 25 of the 204 hold no grade,
 *     so every predicate has to survive an absent field rather than assume one.
 *   - **The age bands overlap on purpose.** `45+` and `50+` are open-ended and
 *     `18–45` straddles the youth cutoff at neither end — so "youth" can only
 *     ever mean *known* to be under it, which is the same line
 *     `qualifiesForYouthPrice` draws for money. A head count that disagreed
 *     with the invoice about the same person is the bug this prevents.
 *   - **A mixed team belongs to more than one dojo.** `CVW Mixed` carries
 *     both clubs in `Team.dojoIds` and counts for both.
 *   - **There is no half-day field**, and there never was one — a half-day
 *     Saturday is a note on the registration. `dayAttendance` answers the
 *     organizer's question from what people *bought*, which is the only form of
 *     it that stays true when next year's products differ.
 */
import assert from "node:assert/strict";

import {
  dayAttendance,
  dojoBreakdown,
  livePeople,
  shinpanCounts,
  teamCounts,
  youthCutoff,
} from "@/lib/dashboard";
import { SEED_PRICE_ITEMS, SEED_SETTINGS } from "@/lib/seed/event";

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

const DAYS = SEED_SETTINGS.days.map((d) => ({ id: d.id, label: d.label }));
const ITEMS = SEED_PRICE_ITEMS;
const DOJO_LABEL = new Map([
  ["clk", "Alderbrook Kendo Club"],
  ["bay", "Bayside Kenyukai"],
]);

const YOUTH = { optionId: "12", label: "12", minYears: 12, maxYears: 12 };
const SIXTEEN = { optionId: "16", label: "16", minYears: 16, maxYears: 16 };
const ADULT = { optionId: "18-45", label: "18–45 years old", minYears: 18, maxYears: 45 };
const OPEN = { optionId: "45plus", label: "45+ years old", minYears: 45 };

let counter = 0;
/** One registration, with only the fields the dashboard reads. */
function reg(over = {}) {
  counter += 1;
  return {
    id: `r${counter}`,
    dojoId: "clk",
    status: "confirmed",
    dayIds: [],
    lineItems: [],
    teamPreference: "none",
    ...over,
  };
}

/** A day pass or bundle on somebody's cart, by price-item id. */
const bought = (...ids) =>
  ids.map((id) => {
    const item = ITEMS.find((i) => i.id === id);
    return {
      priceItemId: id,
      label: item.label,
      quantity: 1,
      unitAmountCents: item.amountCents,
      amountCents: item.amountCents,
    };
  });

// ── The youth cutoff comes off the price list ───────────────────────────────

check("the youth cutoff is whatever the price list says, not a constant", () => {
  assert.equal(youthCutoff(ITEMS), 15, "the seed's day passes all carry 15");
  assert.equal(youthCutoff(ITEMS.filter((i) => i.youthMaxAge == null)), null);
  assert.equal(youthCutoff([]), null, "no rate configured is null, never a guess");
});

check("a year with no youth rate reports no youth, rather than defaulting to 15", () => {
  const people = [reg({ age: YOUTH, dayIds: ["sun"] })];
  const [, , sun] = dayAttendance(people, DAYS, ITEMS, null);
  assert.equal(sun.people.total, 1);
  assert.equal(sun.people.youth, 0);
  assert.equal(sun.people.adult, 1, "unknown-to-be-a-child counts as an adult");
});

// ── How many on each day ────────────────────────────────────────────────────

check("each day counts everybody attending it, youth against adult", () => {
  const people = [
    reg({ age: YOUTH, dayIds: ["sat", "sun"] }),
    reg({ age: ADULT, dayIds: ["fri", "sat", "sun"] }),
    reg({ age: OPEN, dayIds: ["sun"] }),
  ];
  const [fri, sat, sun] = dayAttendance(people, DAYS, ITEMS, 15);
  assert.deepEqual({ ...fri.people }, { youth: 0, adult: 1, total: 1 });
  assert.deepEqual({ ...sat.people }, { youth: 1, adult: 1, total: 2 });
  assert.deepEqual({ ...sun.people }, { youth: 1, adult: 2, total: 3 });
});

check("an open-ended or straddling band is an adult, the same line the money draws", () => {
  // 16 is over the cutoff; `18–45` and `45+` cannot be known to be under it.
  const people = [
    reg({ age: SIXTEEN, dayIds: ["sun"] }),
    reg({ age: ADULT, dayIds: ["sun"] }),
    reg({ age: OPEN, dayIds: ["sun"] }),
    reg({ dayIds: ["sun"] }),
  ];
  const sun = dayAttendance(people, DAYS, ITEMS, 15)[2];
  assert.equal(sun.people.youth, 0);
  assert.equal(sun.people.adult, 4);
});

check("whole against half is a real split now that the price list can say it", () => {
  // was answered with a promise: "the moment a half-day Saturday
  // goes back on the price list it answers the organizer's question exactly,
  // with no code change". This is that moment, and this is the assertion that
  // the promise was true — `dayAttendance` is untouched.
  const people = [
    reg({ age: ADULT, dayIds: ["sat"], lineItems: bought("day-sat") }),
    reg({ age: ADULT, dayIds: ["sat"], lineItems: bought("day-sat") }),
    reg({ age: ADULT, dayIds: ["sat"], lineItems: bought("day-sat-half") }),
  ];
  const items = [
    ...ITEMS,
    {
      id: "day-sat-half",
      label: "Saturday seminar \u2014 afternoon only",
      kind: "event-day",
      amountCents: 2_500,
      dayIds: ["sat"],
      active: true,
      order: 35,
    },
  ];
  const sat = dayAttendance(people, DAYS, items, 15)[1];
  assert.equal(sat.people.total, 3);
  assert.deepEqual(
    sat.purchases.map((p) => [p.priceItemId, p.headCount]),
    [
      ["day-sat", 2],
      ["day-sat-half", 1],
    ],
    "two whole days and one afternoon, split by what was bought"
  );
});

check("a non-competitor's zeroed day still counts as attendance and as a purchase", () => {
  // The zeroed line has to be *on* the cart for this to work: without it the
  // volunteer is in the head count and in none of the purchase buckets, and the
  // two numbers on one screen disagree.
  const people = [
    reg({ age: ADULT, dayIds: ["sun"], lineItems: bought("day-sun") }),
    reg({
      age: ADULT,
      dayIds: ["sun"],
      participation: "volunteer-only",
      lineItems: [
        { priceItemId: "day-sun", label: "Sunday", quantity: 1, unitAmountCents: 0, amountCents: 0, zeroedBecause: "not-competing" },
      ],
    }),
  ];
  const sun = dayAttendance(people, DAYS, ITEMS, 15)[2];
  assert.equal(sun.people.total, 2);
  assert.equal(sun.purchases.find((p) => p.priceItemId === "day-sun").headCount, 2);
});

check("whole day against half day is what people bought, because there is no such field", () => {
  // The seminar-and-tournament bundle and the Saturday day pass are two ways
  // into Saturday, and a half-day seminar added to the price list would be a
  // third with no code change — which is the whole design. See
  // `lib/dashboard.ts`.
  const people = [
    reg({ age: ADULT, dayIds: ["sat", "sun"], lineItems: bought("seminar-and-tournament") }),
    reg({ age: ADULT, dayIds: ["sat"], lineItems: bought("day-sat") }),
    reg({ age: ADULT, dayIds: ["sat"], lineItems: bought("day-sat") }),
  ];
  const sat = dayAttendance(people, DAYS, ITEMS, 15)[1];
  assert.equal(sat.people.total, 3);
  assert.deepEqual(
    sat.purchases.map((p) => [p.priceItemId, p.headCount]),
    [
      ["day-sat", 2],
      ["seminar-and-tournament", 1],
    ],
    "most-bought first"
  );
});

check("a meal is not a way of attending a day", () => {
  // Meals carry `dayIds` too. Counting one as a day pass would say somebody
  // bought Saturday twice.
  const people = [
    reg({
      age: ADULT,
      dayIds: ["sat"],
      lineItems: [
        ...bought("day-sat"),
        { priceItemId: "meal-sat-lunch", label: "Saturday lunch", quantity: 1, unitAmountCents: 1000, amountCents: 1000 },
      ],
    }),
  ];
  const sat = dayAttendance(people, DAYS, ITEMS, 15)[1];
  assert.deepEqual(sat.purchases.map((p) => p.priceItemId), ["day-sat"]);
});

check("somebody registered for a day with nothing on their cart is still in the hall", () => {
  // A comped guest sensei's lines can all be zero, and an imported row can
  // carry a day and no matching item. Neither is a reason to leave them out of
  // a head count.
  const people = [reg({ age: ADULT, dayIds: ["fri"] })];
  const fri = dayAttendance(people, DAYS, ITEMS, 15)[0];
  assert.equal(fri.people.total, 1);
  assert.deepEqual(fri.purchases, [], "and no purchase breakdown is shown");
});

// ── Referees and helpers ────────────────────────────────────────────────────

check("eligible shinpan is derivesShinpan, not a second reading of the rank bar", () => {
  const people = [
    reg({ rank: { grade: "6-dan" } }),
    reg({ rank: { grade: "4-dan" } }),
    reg({ rank: { grade: "3-dan" } }),
    reg({ rank: { grade: "1-kyu" } }),
    reg({}),
  ];
  assert.equal(shinpanCounts(people, 4).eligible, 2, "6 Dan and 4 Dan");
  assert.equal(shinpanCounts(people, 3).eligible, 3);
  assert.equal(
    shinpanCounts(people, null).eligible,
    0,
    "no bar set means nobody has decided who referees"
  );
});

check("a volunteer-only 7 Dan is not an available referee, and a shinpan-only 4 Dan is", () => {
  const people = [
    reg({ rank: { grade: "7-dan" }, participation: "volunteer-only" }),
    reg({ rank: { grade: "4-dan" }, participation: "shinpan-only" }),
  ];
  const counts = shinpanCounts(people, 5);
  assert.equal(counts.eligible, 1, "the 4 Dan, by the named exception");
  assert.equal(counts.shinpanOnly, 1);
  assert.equal(counts.volunteerOnly, 1);
});

check("offering to help is a different question from being here only to help", () => {
  const people = [
    reg({ rank: { grade: "3-dan" }, volunteerCanHelp: true }),
    reg({ rank: { grade: "3-dan" }, participation: "volunteer-only", volunteerCanHelp: true }),
  ];
  const counts = shinpanCounts(people, 3);
  assert.equal(counts.offeredToHelp, 1, "the competitor who ticked the box");
  assert.equal(counts.volunteerOnly, 1);
});

check("the bar is reported so the screen can name it rather than hardcode 4 Dan", () => {
  assert.equal(shinpanCounts([], 4).minRankValue, 4);
  assert.equal(shinpanCounts([], undefined).minRankValue, null);
});

// ── Teams ───────────────────────────────────────────────────────────────────

const team = (id, dojoIds, memberCount = 5) => ({ id, divisionId: "teams", dojoIds, memberCount });

check("teams counts the teams, and who is still to be placed on one", () => {
  const people = [
    reg({ teamDivisionId: "teams", teamId: "t1", teamPreference: "own-dojo" }),
    reg({ teamDivisionId: "teams", teamPreference: "own-dojo" }),
    reg({ teamDivisionId: "teams", teamPreference: "looking-for-open-team" }),
    reg({ teamPreference: "none" }),
  ];
  const counts = teamCounts(people, [team("t1", ["clk"])]);
  assert.equal(counts.teamCount, 1);
  assert.equal(counts.unplaced, 2, "the organizer's \"extra\"");
  assert.equal(counts.lookingForTeam, 1, "a subset of it, not a separate group");
});

check("somebody not competing is not waiting for a team", () => {
  // The desk clears divisions on the way in, but this must not depend on that.
  const people = [
    reg({ teamDivisionId: "teams", participation: "shinpan-only" }),
    reg({ teamDivisionId: "teams", participation: "volunteer-only" }),
  ];
  assert.equal(teamCounts(people, []).unplaced, 0);
});

// ── Per dojo ────────────────────────────────────────────────────────────────

const breakdown = (registrations, teams = [], confirmed = []) =>
  dojoBreakdown({
    registrations,
    teams,
    days: DAYS,
    dojoLabel: DOJO_LABEL,
    rosterConfirmed: new Set(confirmed),
    cutoff: 15,
  });

check("a dojo row splits its people the way the organizer reads them", () => {
  const people = [
    reg({
      dojoId: "clk",
      age: YOUTH,
      dayIds: ["sat", "sun"],
      individualDivisionId: "junior-youth",
      teamDivisionId: "junior-youth-teams",
      teamId: "t1",
      teamPreference: "own-dojo",
    }),
    reg({
      dojoId: "clk",
      age: ADULT,
      dayIds: ["fri", "sat", "sun"],
      individualDivisionId: "mens-4-dan",
      teamDivisionId: "teams",
      teamPreference: "looking-for-open-team",
    }),
    reg({ dojoId: "clk", age: ADULT, dayIds: ["sun"], participation: "shinpan-only", rank: { grade: "6-dan" } }),
    reg({ dojoId: "clk", age: ADULT, dayIds: ["sun"], participation: "volunteer-only" }),
  ];

  const [row] = breakdown(people, [team("t1", ["clk"])], ["clk"]);
  assert.equal(row.dojoLabel, "Alderbrook Kendo Club");
  assert.equal(row.entrantCount, 4);

  const day = (id) => row.days.find((d) => d.dayId === id);
  assert.deepEqual({ ...day("fri") }, { dayId: "fri", youth: 0, adult: 1, total: 1 });
  assert.deepEqual({ ...day("sat") }, { dayId: "sat", youth: 1, adult: 1, total: 2 });
  assert.deepEqual({ ...day("sun") }, { dayId: "sun", youth: 1, adult: 3, total: 4 });

  assert.deepEqual({ ...row.individuals }, { youth: 1, adult: 1, total: 2 });
  assert.deepEqual({ ...row.teamPlayers }, { youth: 1, adult: 1, total: 2 });
  assert.equal(row.teams.teamCount, 1);
  assert.equal(row.teams.unplaced, 1);
  assert.equal(row.teams.lookingForTeam, 1);
  assert.equal(row.shinpanOnly, 1);
  assert.equal(row.volunteerOnly, 1);
  assert.equal(row.rosterConfirmed, true);
});

check("somebody not competing is in the day count and in no division count", () => {
  const people = [
    reg({
      dojoId: "clk",
      age: ADULT,
      dayIds: ["sun"],
      participation: "shinpan-only",
      // Stale ids, the case `competingDivisionIds` exists for.
      individualDivisionId: "mens-4-dan",
      teamDivisionId: "teams",
    }),
  ];
  const [row] = breakdown(people);
  assert.equal(row.days.find((d) => d.dayId === "sun").total, 1);
  assert.equal(row.individuals.total, 0);
  assert.equal(row.teamPlayers.total, 0);
  assert.equal(row.shinpanOnly, 1);
});

check("a mixed team counts for both of its clubs", () => {
  const people = [reg({ dojoId: "clk" }), reg({ dojoId: "bay" })];
  const rows = breakdown(people, [team("mixed", ["clk", "bay"])]);
  assert.equal(rows.find((r) => r.dojoId === "clk").teams.teamCount, 1);
  assert.equal(rows.find((r) => r.dojoId === "bay").teams.teamCount, 1);
});

check("a duplicated dojo id on one team is still one team", () => {
  const [row] = breakdown([reg({ dojoId: "clk" })], [team("t", ["clk", "clk"])]);
  assert.equal(row.teams.teamCount, 1);
});

check("a team whose club has nobody registered does not create a row", () => {
  const rows = breakdown([reg({ dojoId: "clk" })], [team("t", ["ghost"])]);
  assert.deepEqual(rows.map((r) => r.dojoId), ["clk"]);
});

check("rows are sorted by label, not by id or registration order", () => {
  const rows = breakdown([reg({ dojoId: "bay" }), reg({ dojoId: "clk" })]);
  assert.deepEqual(rows.map((r) => r.dojoLabel), ["Alderbrook Kendo Club", "Bayside Kenyukai"]);
});

check("an unknown dojo id falls back to the id, never to a blank cell", () => {
  const [row] = breakdown([reg({ dojoId: "mystery" })]);
  assert.equal(row.dojoLabel, "mystery");
});

// ── Who counts at all ───────────────────────────────────────────────────────

check("cancelled and withdrawn entries are records, not people at the tournament", () => {
  const people = [
    reg({ status: "confirmed" }),
    reg({ status: "draft" }),
    reg({ status: "awaiting-payment" }),
    reg({ status: "cancelled" }),
    reg({ status: "withdrawn" }),
  ];
  assert.equal(livePeople(people).length, 3);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-dashboard: ${passed} checks passed`);
