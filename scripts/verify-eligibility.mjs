/**
 * Checks the eligibility engine against real registrants.
 *
 *   npm run verify:eligibility
 *
 * The cases below are taken from a real season's 201 submissions, so
 * a regression shows up as "Juno Underhill can no longer enter the division
 * she actually entered" rather than as an abstract failure.
 *
 * The rule this file mostly defends: **the filter must never over-filter.**
 * Showing someone a division they will discuss with an organizer costs a
 * conversation; hiding one they were entitled to enter costs them the
 * tournament, silently, with nobody noticing until it is too late.
 */
import assert from "node:assert/strict";

import {
  ageMismatch,
  checkEligibility,
  eligibleDivisions,
  evaluateDivisions,
  qualifiesForYouthPrice,
  isMinor,
} from "@/lib/eligibility";
import { SEED_DIVISIONS } from "@/lib/seed/divisions";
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

// Give the seed divisions the id/year the store would add.
const DIVISIONS = SEED_DIVISIONS.map((d, i) => ({ ...d, id: `d${i}`, year: "2026" }));
const byName = (name) => DIVISIONS.find((d) => d.name === name);

const age = (id) => {
  const o = SEED_SETTINGS.ageOptions.find((a) => a.id === id);
  if (!o) throw new Error(`no age option ${id}`);
  return { optionId: o.id, label: o.label, minYears: o.minYears, maxYears: o.maxYears };
};
/**
 * A band rather than an exact age.
 *
 * The sample offers one option per year now, so these are built here rather
 * than looked up — but `lib/eligibility.ts` still supports bands and a
 * deployment may configure them, so the behaviour keeps its tests. That is the
 * whole reason these two checks exist: an age that spans a division's floor is
 * *uncertain*, and must be offered and flagged rather than silently refused.
 */
const band = (minYears, maxYears) => ({
  optionId: maxYears == null ? `${minYears}plus` : `${minYears}-${maxYears}`,
  label: maxYears == null ? `${minYears}+ years old` : `${minYears}–${maxYears} years old`,
  minYears,
  ...(maxYears == null ? {} : { maxYears }),
});

const rank = (grade, title) => (title ? { grade, title } : { grade });

const names = (list) => list.map((d) => d.name).sort();

// ── Real registrants ────────────────────────────────────────────────────────

check("Juno Underhill (Kyoshi 7 Dan, 55, woman) can enter Women's Senior", () => {
  const p = { age: age("55"), rank: rank("7-dan", "Kyoshi"), gender: "woman" };
  const r = checkEligibility(byName("Women's Senior"), p);
  assert.equal(r.eligible, true, r.reasons.join(" "));
});

check("she can also enter Women's 3 Dan and above — seniors are not confined", () => {
  const p = { age: age("55"), rank: rank("7-dan", "Kyoshi"), gender: "woman" };
  assert.equal(checkEligibility(byName("Women's 3 Dan and above"), p).eligible, true);
});

check("a 3 Dan man gets Men's 3 & 4 Dan and not Men's 5 Dan+", () => {
  const p = { age: age("30"), rank: rank("3-dan"), gender: "man" };
  assert.equal(checkEligibility(byName("Men's 3 & 4 Dan"), p).eligible, true);
  assert.equal(checkEligibility(byName("Men's 5 Dan and above"), p).eligible, false);
  assert.equal(checkEligibility(byName("Men's 1–2 Dan"), p).eligible, false);
});

check("a 4 Dan man joins the 3 Dan in the same division", () => {
  // The point of merging them: 4 Dan used to be the floor of the top division.
  const p = { age: age("30"), rank: rank("4-dan"), gender: "man" };
  assert.equal(checkEligibility(byName("Men's 3 & 4 Dan"), p).eligible, true);
  assert.equal(checkEligibility(byName("Men's 5 Dan and above"), p).eligible, false);
});

check("a 30-year-old is not offered Men's Senior", () => {
  const p = { age: age("30"), rank: rank("4-dan"), gender: "man" };
  const r = checkEligibility(byName("Men's Senior"), p);
  assert.equal(r.eligible, false);
  assert.match(r.reasons[0], /50 and over/);
});

check("a 45+ adult IS offered Women's Senior even though the band is open-ended", () => {
  // The band has no upper bound, so a containment test would refuse it. This
  // is the case that makes overlap the right comparison.
  const p = { age: band(45), rank: rank("3-dan"), gender: "woman" };
  assert.equal(checkEligibility(byName("Women's Senior"), p).eligible, true);
});

check("a 13-year-old girl gets Senior Youth Girls, not Boys or Junior Youth", () => {
  const p = { age: age("13"), rank: rank("1-kyu"), gender: "woman" };
  assert.equal(checkEligibility(byName("Senior Youth, Girls"), p).eligible, true);
  assert.equal(checkEligibility(byName("Senior Youth, Boys"), p).eligible, false);
  assert.equal(checkEligibility(byName("Junior Youth"), p).eligible, false);
});

check("an 8-year-old gets Freshman Youth only", () => {
  const p = { age: age("8"), rank: rank("none") };
  const youth = eligibleDivisions(DIVISIONS, p, "individual");
  assert.deepEqual(names(youth), ["Freshman Youth"]);
});

check("a 16-year-old mudansha gets Men's Kyu — the 16+ boundary is inclusive", () => {
  const p = { age: age("16"), rank: rank("3-kyu"), gender: "man" };
  assert.equal(checkEligibility(byName("Men's Kyu"), p).eligible, true);
});

check("a 15-year-old does NOT get Men's Kyu", () => {
  const p = { age: age("15"), rank: rank("3-kyu"), gender: "man" };
  assert.equal(checkEligibility(byName("Men's Kyu"), p).eligible, false);
});

// ── Rank boundaries ─────────────────────────────────────────────────────────

check("1 kyu is the top of the kyu division and 1 Dan the bottom of the next", () => {
  const kyu = { age: age("30"), rank: rank("1-kyu"), gender: "man" };
  const shodan = { age: age("30"), rank: rank("1-dan"), gender: "man" };
  assert.equal(checkEligibility(byName("Men's Kyu"), kyu).eligible, true);
  assert.equal(checkEligibility(byName("Men's 1–2 Dan"), kyu).eligible, false);
  assert.equal(checkEligibility(byName("Men's Kyu"), shodan).eligible, false);
  assert.equal(checkEligibility(byName("Men's 1–2 Dan"), shodan).eligible, true);
});

check("every rank lands in exactly one men's rank division", () => {
  // The real distribution: none, <1 kyu, 1 kyu, 1–7 Dan.
  for (const grade of [
    "none",
    "6-kyu",
    "5-kyu",
    "4-kyu",
    "3-kyu",
    "2-kyu",
    "1-kyu",
    "1-dan",
    "2-dan",
    "3-dan",
    "4-dan",
    "5-dan",
    "6-dan",
    "7-dan",
  ]) {
    const p = { age: age("30"), rank: rank(grade), gender: "man" };
    const hits = eligibleDivisions(DIVISIONS, p, "individual").filter((d) =>
      // Kyu, 1–2 Dan, 3 & 4 Dan, 5 Dan and above — the four rank divisions a
      // man falls into, which must partition the scale with no gaps and no
      // overlaps.
      /^Men's (Kyu|1–2 Dan|3 & 4 Dan|5 Dan)/.test(d.name)
    );
    assert.equal(hits.length, 1, `${grade} matched ${hits.length}: ${names(hits).join(", ")}`);
  }
});

// ── Failing open ────────────────────────────────────────────────────────────

check("no answers at all offers everything rather than nothing", () => {
  const all = evaluateDivisions(DIVISIONS, {}, "individual");
  assert.ok(all.every((r) => r.eligible), "an empty form must not exclude anyone");
  assert.ok(all.some((r) => r.uncertain), "…but it should say the answer is unconfirmed");
});

check("an unanswered gender still offers the gendered divisions", () => {
  // Not one of those 201 people answered this question. If a blank meant
  // "exclude", the form would have shown nobody any division at all.
  const p = { age: age("30"), rank: rank("2-dan") };
  const offered = eligibleDivisions(DIVISIONS, p, "individual");
  assert.ok(offered.some((d) => d.name === "Men's 1–2 Dan"));
  assert.ok(offered.some((d) => d.name === "Women's 1–2 Dan"));
});

check("nonbinary and prefer-not-to-say are offered both, flagged uncertain", () => {
  for (const gender of ["nonbinary", "prefer-not-to-say", "other"]) {
    const p = { age: age("30"), rank: rank("2-dan"), gender };
    const mens = checkEligibility(byName("Men's 1–2 Dan"), p);
    const womens = checkEligibility(byName("Women's 1–2 Dan"), p);
    assert.equal(mens.eligible, true, `${gender} refused a men's division`);
    assert.equal(womens.eligible, true, `${gender} refused a women's division`);
    assert.equal(mens.uncertain, true, `${gender} should be flagged for an organizer`);
  }
});

check("a missing rank does not exclude a rank-banded division", () => {
  const p = { age: age("30"), gender: "man" };
  const r = checkEligibility(byName("Men's 3 & 4 Dan"), p);
  assert.equal(r.eligible, true);
  assert.equal(r.uncertain, true);
});

check("an ineligible division explains itself", () => {
  const p = { age: age("30"), rank: rank("1-kyu"), gender: "man" };
  const r = checkEligibility(byName("Men's 5 Dan and above"), p);
  assert.equal(r.eligible, false);
  assert.ok(r.reasons.length > 0);
  assert.match(r.reasons[0], /rank is below/i);
});

// ── Teams ───────────────────────────────────────────────────────────────────

check("youth get their own team division AND the adult one", () => {
  // The adult team division carries no age bar, and that is correct: dojos do
  // put a strong junior on the adult team when they are short a body. Filtering
  // it away would be the over-filtering this engine exists to avoid.
  const child = { age: age("11"), rank: rank("none") };
  const adult = { age: age("30"), rank: rank("3-dan"), gender: "man" };
  assert.deepEqual(names(eligibleDivisions(DIVISIONS, child, "team")), [
    "Junior Youth Teams",
    "Teams",
  ]);
  assert.deepEqual(names(eligibleDivisions(DIVISIONS, adult, "team")), ["Teams"]);
});

check("a 13-year-old gets Senior Youth Teams, not Junior Youth Teams", () => {
  const p = { age: age("13"), rank: rank("1-kyu") };
  assert.deepEqual(names(eligibleDivisions(DIVISIONS, p, "team")), ["Senior Youth Teams", "Teams"]);
});

check("a child is NOT offered Women's Senior", () => {
  // Regression guard. Women's Senior originally had no ageMin at all, on the
  // grounds that "around 45" should not be a hard floor — which quietly opened
  // it to nine-year-olds.
  const child = { age: age("8"), rank: rank("none") };
  assert.equal(checkEligibility(byName("Women's Senior"), child).eligible, false);
});

check("an 18–45 band woman is still offered Women's Senior, flagged for an organizer", () => {
  // This is what the age floor must not break: the band tops out at exactly 45
  // and the division starts at exactly 45, so they overlap.
  const p = { age: band(18, 45), rank: rank("4-dan"), gender: "woman" };
  const r = checkEligibility(byName("Women's Senior"), p);
  assert.equal(r.eligible, true, r.reasons.join(" "));
  assert.equal(r.uncertain, true, "a 30-year-old picking this should be queried");
});

// ── Youth pricing and guardians ─────────────────────────────────────────────

check("youth pricing applies only when the whole band is under the cutoff", () => {
  assert.equal(qualifiesForYouthPrice(age("13"), 15), true);
  assert.equal(qualifiesForYouthPrice(age("15"), 15), true);
  assert.equal(qualifiesForYouthPrice(age("16"), 15), false);
  assert.equal(qualifiesForYouthPrice(age("8"), 15), true);
  assert.equal(qualifiesForYouthPrice(age("30"), 15), false);
  // Open-ended bands pay the adult rate rather than being guessed at.
  assert.equal(qualifiesForYouthPrice(age("55"), 15), false);
  assert.equal(qualifiesForYouthPrice(undefined, 15), false);
});

check("the guardian block appears for under-18s only", () => {
  assert.equal(isMinor(age("8")), true);
  assert.equal(isMinor(age("17")), true);
  assert.equal(isMinor(age("30")), false);
  assert.equal(isMinor(age("47")), false);
  assert.equal(isMinor(undefined), false);
});

check("the 27 guardian signatures are consistent with the under-18 options", () => {
  // 27 of 201 submissions filled the guardian columns. Every age option below
  // 18 must therefore trigger the block, or those registrations could not
  // have been completed.
  const minorOptions = SEED_SETTINGS.ageOptions.filter(
    (o) => o.maxYears != null && o.maxYears < 18
  );
  assert.ok(minorOptions.length >= 9, "expected 9-and-under plus each year to 17");
  for (const o of minorOptions) {
    assert.equal(
      isMinor({ optionId: o.id, label: o.label, minYears: o.minYears, maxYears: o.maxYears }),
      true,
      `${o.label} should require a guardian`
    );
  }
});

// ── The age answered against the date of birth typed ────────────────────────
//
// Added 2026-09-03. Two fields answer the same question — an examination
// candidate gives both — and until now nothing compared them. A candidate who
// picked 34 from the age list and typed a 1974 birthday produced a record where
// divisions, youth pricing and the guardian block believed one answer and the
// examiners' list printed the other, with nothing anywhere to say they
// disagreed.

const CUTOFF = SEED_SETTINGS.ageCutoffDate;

check("an age and a date of birth that agree are not a problem", () => {
  // 2026-04-05 minus 34 years, and a day either side of the birthday.
  assert.equal(ageMismatch(age("34"), "1992-04-05", CUTOFF), null, "on the birthday itself");
  assert.equal(ageMismatch(age("34"), "1992-01-05", CUTOFF), null, "already had it this year");
  assert.equal(ageMismatch(age("33"), "1992-04-06", CUTOFF), null, "birthday one day away");
});

check("an age and a date of birth that disagree are refused, and the sentence says both", () => {
  const said = ageMismatch(age("34"), "1974-04-02", CUTOFF);
  assert.ok(said, "52 is not 34");
  assert.ok(said.includes("1974-04-02"), "names the date given");
  assert.ok(said.includes("52"), "and what it actually makes them");
  assert.ok(said.includes(CUTOFF), "and the date it is measured on");
});

check("it is measured on the cutoff, not on some other day", () => {
  // Somebody who turns 34 the day after the cutoff is 33 on it. Measuring on
  // the day of the event, or on today, would accept the wrong answer.
  assert.equal(ageMismatch(age("33"), "1992-04-06", CUTOFF), null);
  assert.ok(ageMismatch(age("34"), "1992-04-06", CUTOFF), "34 on the cutoff, they are not");
});

check("a band is satisfied by anything inside it, at either end", () => {
  // Bands are still supported configuration — see `band` above — so the check
  // has to be a range test rather than an equality one.
  assert.equal(ageMismatch(band(18, 45), "1992-01-15", CUTOFF), null, "34 is inside 18–45");
  assert.equal(ageMismatch(band(18, 45), "2008-01-15", CUTOFF), null, "18 is the floor");
  assert.equal(ageMismatch(band(18, 45), "1981-01-15", CUTOFF), null, "45 is the ceiling");
  assert.ok(ageMismatch(band(18, 45), "1980-01-15", CUTOFF), "46 is outside it");
  assert.ok(ageMismatch(band(18, 45), "2009-01-15", CUTOFF), "17 is outside it");
});

check("an open-ended band has no ceiling to breach", () => {
  assert.equal(ageMismatch(band(50, null), "1950-01-15", CUTOFF), null, "76 is still 50+");
  assert.ok(ageMismatch(band(50, null), "1992-01-15", CUTOFF), "34 is not");
});

check("nothing to compare is not a contradiction", () => {
  // A competitor gives an age and no date of birth, which is the ordinary
  // case and must never be refused. An unparseable date is refused by the
  // schema, and complaining about it twice helps nobody.
  assert.equal(ageMismatch(age("34"), undefined, CUTOFF), null);
  assert.equal(ageMismatch(undefined, "1992-01-15", CUTOFF), null);
  assert.equal(ageMismatch(age("34"), "not-a-date", CUTOFF), null);
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-eligibility: ${passed} checks passed`);
