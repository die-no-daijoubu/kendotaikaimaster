/**
 * Checks seeding from last year's placings.
 *
 *   npm run verify:prior-placings
 *
 * The results sheet records "K Oda CDK" — an initial, a surname and a club,
 * typed for a printed page, with no id to join on. Matching it to this year's
 * entrants is therefore a guess unless it is made strict, and a wrong guess is
 * loud: it puts a beginner on the top line of a bracket and a former champion
 * in the middle of the draw, in front of everybody in the hall.
 */
import assert from "node:assert/strict";

import { applyPriorPlacings, matchPriorPlacings } from "@/lib/prior-placings";
import { RANK_VALUE } from "@/types";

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

const entrant = (label, dojoAbbrev, rank = "3-dan") => ({
  kind: "individual",
  registrationId: label.replace(/\s+/g, "-"),
  label,
  dojoAbbrev,
  rankValue: RANK_VALUE[rank],
});

const team = (label, dojoAbbrev) => ({
  kind: "team",
  teamId: label,
  label,
  dojoAbbrev,
  rankValue: RANK_VALUE["3-dan"],
});

const result = (over = {}) => ({ divisionName: "Men's 3 Dan", divisionId: "mens-3-dan", third: [], ...over });

// ── Matching ────────────────────────────────────────────────────────────────

check("an initial, a surname and a club is a match", () => {
  const { seeds, unmatched } = matchPriorPlacings(
    result({ first: { name: "K Oda", dojoAbbrev: "CDK" } }),
    [entrant("Amy Smith", "AKC"), entrant("Kenji Oda", "CDK")],
    "individual"
  );
  assert.equal(unmatched.length, 0);
  assert.deepEqual(seeds, [{ entrantIndex: 1, place: 1, as: "K Oda" }]);
});

check("a different club is not a match", () => {
  // The club is the discriminator that makes the initial safe to trust.
  const { seeds, unmatched } = matchPriorPlacings(
    result({ first: { name: "K Oda", dojoAbbrev: "CDK" } }),
    [entrant("Kenji Oda", "AKC")],
    "individual"
  );
  assert.equal(seeds.length, 0);
  assert.equal(unmatched[0].why, "not entered this year");
});

check("a different initial is not a match", () => {
  const { seeds } = matchPriorPlacings(
    result({ first: { name: "K Oda", dojoAbbrev: "CDK" } }),
    [entrant("Taro Oda", "CDK")],
    "individual"
  );
  assert.equal(seeds.length, 0);
});

check("two people who both fit are dropped, not guessed", () => {
  // Comping the wrong K. Oda is a revenue loss; seeding the wrong one is
  // visible to the whole hall. Same discipline either way.
  const { seeds, unmatched } = matchPriorPlacings(
    result({ first: { name: "K Oda", dojoAbbrev: "CDK" } }),
    [entrant("Kenji Oda", "CDK"), entrant("Kaito Oda", "CDK")],
    "individual"
  );
  assert.equal(seeds.length, 0);
  assert.match(unmatched[0].why, /2 entrants/);
});

check("case and accents do not matter", () => {
  const { seeds } = matchPriorPlacings(
    result({ first: { name: "s ōtsuru", dojoAbbrev: "grv" } }),
    [entrant("Sora Ōtsuru", "GRV")],
    "individual"
  );
  assert.equal(seeds.length, 1);
});

check("one entrant is never given two placings", () => {
  // The sheet lists two thirds; if both parsed to the same person the second
  // must fall through rather than overwrite the first.
  const { seeds, unmatched } = matchPriorPlacings(
    result({
      first: { name: "K Oda", dojoAbbrev: "CDK" },
      third: [{ name: "K Oda", dojoAbbrev: "CDK" }],
    }),
    [entrant("Kenji Oda", "CDK")],
    "individual"
  );
  assert.equal(seeds.length, 1);
  assert.equal(seeds[0].place, 1, "the better placing is taken first");
  assert.equal(unmatched.length, 1);
});

check("a team is matched on its name", () => {
  // "CDK A" is the same line on the sheet even though its five people changed.
  const { seeds } = matchPriorPlacings(
    result({ first: { name: "CDK A", dojoAbbrev: "CDK" } }),
    [team("AKC A", "AKC"), team("CDK A", "CDK")],
    "team"
  );
  assert.deepEqual(seeds, [{ entrantIndex: 1, place: 1, as: "CDK A" }]);
});

check("all four placings become seeds one to four", () => {
  const entrants = [
    entrant("Zoe Adams", "AAA"),
    entrant("First Winner", "AAA"),
    entrant("Second Place", "BBB"),
    entrant("Third One", "CCC"),
    entrant("Third Two", "DDD"),
  ];
  const { seeds } = matchPriorPlacings(
    result({
      first: { name: "F Winner", dojoAbbrev: "AAA" },
      second: { name: "S Place", dojoAbbrev: "BBB" },
      third: [
        { name: "T One", dojoAbbrev: "CCC" },
        { name: "T Two", dojoAbbrev: "DDD" },
      ],
    }),
    entrants,
    "individual"
  );
  assert.deepEqual(
    seeds.map((s) => s.place),
    [1, 2, 3, 3],
    "kendo awards two thirds"
  );
});

// ── Applying ────────────────────────────────────────────────────────────────

check("applying stamps priorPlace and leaves everyone else alone", () => {
  const entrants = [entrant("Amy Smith", "AKC"), entrant("Kenji Oda", "CDK")];
  const { entrants: out } = applyPriorPlacings(
    entrants,
    {
      year: "2024",
      imported: true,
      publishedAt: "",
      specialAwards: [],
      divisionResults: [result({ first: { name: "K Oda", dojoAbbrev: "CDK" } })],
    },
    "mens-3-dan",
    "individual"
  );
  assert.equal(out[0].priorPlace, undefined);
  assert.equal(out[1].priorPlace, 1);
});

check("a different division's results are not applied", () => {
  const { entrants: out } = applyPriorPlacings(
    [entrant("Kenji Oda", "CDK")],
    {
      year: "2024",
      imported: true,
      publishedAt: "",
      specialAwards: [],
      divisionResults: [result({ divisionId: "mens-kyu", first: { name: "K Oda", dojoAbbrev: "CDK" } })],
    },
    "mens-3-dan",
    "individual"
  );
  assert.equal(out[0].priorPlace, undefined);
});

check("no archive at all is not an error", () => {
  const entrants = [entrant("Kenji Oda", "CDK")];
  const { entrants: out, result: r } = applyPriorPlacings(entrants, null, "mens-3-dan", "individual");
  assert.equal(out[0].priorPlace, undefined);
  assert.equal(r.seeds.length, 0);
});

// ── A team placing belongs to the club (2026-08-24) ────────────────────────
//
// The organizer's rule: "if CDK B won, then give that the seeding to CDK A (so
// for teams think dojo)". The letter is not an identity that persists between
// years; the club is.

check("last year's B team seeds this year's A team", () => {
  // The whole of the change. Matching on the name would have seeded CDK B off
  // last year's win and left CDK A — this year's strongest, by assumption —
  // unseeded.
  const entrants = [team("CDK A", "CDK"), team("CDK B", "CDK")];
  const { seeds } = matchPriorPlacings(
    result({ first: { name: "CDK B", dojoAbbrev: "CDK" } }),
    entrants,
    "team"
  );
  assert.equal(seeds.length, 1);
  assert.equal(entrants[seeds[0].entrantIndex].label, "CDK A");
  assert.equal(seeds[0].place, 1);
});

check("a club that placed twice seeds its teams in letter order", () => {
  const entrants = [team("AKC A", "AKC"), team("AKC B", "AKC")];
  const { seeds } = matchPriorPlacings(
    result({
      first: { name: "AKC B", dojoAbbrev: "AKC" },
      second: { name: "AKC A", dojoAbbrev: "AKC" },
    }),
    entrants,
    "team"
  );
  // Best placing to A, next to B — regardless of which letter earned which.
  const byPlace = Object.fromEntries(
    seeds.map((s) => [s.place, entrants[s.entrantIndex].label])
  );
  assert.deepEqual(byPlace, { 1: "AKC A", 2: "AKC B" });
});

check("a club with one team takes the placing whatever it was called", () => {
  const entrants = [team("BAY A", "BAY")];
  const { seeds } = matchPriorPlacings(
    result({ first: { name: "BAY C", dojoAbbrev: "BAY" } }),
    entrants,
    "team"
  );
  assert.equal(entrants[seeds[0].entrantIndex].label, "BAY A");
});

check("a club that placed more times than it now enters seeds what it can", () => {
  const entrants = [team("CDK A", "CDK")];
  const { seeds, unmatched } = matchPriorPlacings(
    result({
      first: { name: "CDK A", dojoAbbrev: "CDK" },
      second: { name: "CDK B", dojoAbbrev: "CDK" },
    }),
    entrants,
    "team"
  );
  assert.equal(seeds.length, 1);
  assert.equal(unmatched.length, 1);
});

check("a composite inherits nothing, from either side", () => {
  // Last year's "Mix A" is not this year's, and a team of two clubs has no one
  // club to inherit a result.
  const entrants = [team("AKC/BAY", "AKC/BAY"), team("Mix A", "")];
  const { seeds, unmatched } = matchPriorPlacings(
    result({ first: { name: "Mix A", dojoAbbrev: "" } }),
    entrants,
    "team"
  );
  assert.equal(seeds.length, 0);
  assert.equal(unmatched.length, 1);
});

check("a club that did not place last year is not seeded", () => {
  const entrants = [team("CDK A", "CDK"), team("AKC A", "AKC")];
  const { seeds } = matchPriorPlacings(
    result({ first: { name: "CDK A", dojoAbbrev: "CDK" } }),
    entrants,
    "team"
  );
  assert.equal(seeds.length, 1);
  assert.equal(entrants[seeds[0].entrantIndex].label, "CDK A");
});

check("two clubs' placings do not cross", () => {
  const entrants = [team("CDK A", "CDK"), team("AKC A", "AKC")];
  const { seeds } = matchPriorPlacings(
    result({
      first: { name: "AKC B", dojoAbbrev: "AKC" },
      second: { name: "CDK B", dojoAbbrev: "CDK" },
    }),
    entrants,
    "team"
  );
  const byPlace = Object.fromEntries(
    seeds.map((s) => [s.place, entrants[s.entrantIndex].label])
  );
  assert.deepEqual(byPlace, { 1: "AKC A", 2: "CDK A" });
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-prior-placings: ${passed} checks passed`);
