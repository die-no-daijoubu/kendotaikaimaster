/**
 * Checks the division formatters and the seeded division data.
 *
 *   npm run verify:divisions
 *
 * The data checks matter more than the formatter ones. Sixteen divisions were
 * transcribed by hand from a printed program; a swapped age bound or a rank
 * range that excludes everybody would not throw anywhere — it would quietly
 * hide a division from the people entitled to enter it, and nobody would
 * notice until registration closed.
 */
import assert from "node:assert/strict";

import { SEED_DIVISIONS } from "@/lib/seed/divisions";
import { SEED_DOJOS } from "@/lib/seed/dojos";
import { SEED_SETTINGS, SEED_PRICE_ITEMS, SEED_FEE_WAIVER } from "@/lib/seed/event";
import {
  ADULT_TEAM_CAP,
  YOUTH_TEAM_CAP,
  codesFor,
  divisionCode,
  matchCode,
  formatEligibility,
  formatShiai,
  formatFormat,
  divisionCourts,
  isStranded,
  isYouthDivision,
  reassignmentTargets,
  sortDivisions,
  teamCap,
  youthTeamBand,
} from "@/lib/divisions";
import { RANK_VALUE, COURT_IDS } from "@/types";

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

// ── Seeded division data ────────────────────────────────────────────────────

check("the seeded division set is complete", () => {
  assert.equal(SEED_DIVISIONS.length, 16, "13 individual + 3 team divisions");
  assert.equal(SEED_DIVISIONS.filter((d) => d.kind === "individual").length, 13);
  assert.equal(SEED_DIVISIONS.filter((d) => d.kind === "team").length, 3);
});

check("the youngest division is Freshman Youth, not Sophomore", () => {
  // A registration form and a program can disagree. Freshman is correct.
  const names = SEED_DIVISIONS.map((d) => d.name);
  assert.ok(names.includes("Freshman Youth"), "expected a Freshman Youth division");
  assert.ok(!names.some((n) => /sophomore/i.test(n)), "Sophomore Youth is the wrong name");
});

check("division names are unique", () => {
  const names = SEED_DIVISIONS.map((d) => d.name);
  assert.equal(new Set(names).size, names.length);
});

check("sort order is unique and ascending", () => {
  const orders = SEED_DIVISIONS.map((d) => d.order);
  assert.equal(new Set(orders).size, orders.length, "duplicate order values");
  assert.deepEqual([...orders].sort((a, b) => a - b), orders, "seed list is not in order");
});

check("age bounds are the right way round", () => {
  for (const d of SEED_DIVISIONS) {
    const { ageMin, ageMax } = d.eligibility;
    if (ageMin != null && ageMax != null) {
      assert.ok(ageMin <= ageMax, `${d.name}: ageMin ${ageMin} > ageMax ${ageMax}`);
    }
  }
});

check("rank bounds are the right way round and admit somebody", () => {
  for (const d of SEED_DIVISIONS) {
    const { rankMin, rankMax } = d.eligibility;
    if (rankMin != null && rankMax != null) {
      assert.ok(rankMin <= rankMax, `${d.name}: rankMin ${rankMin} > rankMax ${rankMax}`);
    }
  }
});

check("every rank division covers the whole ladder with no gap", () => {
  // Men's kyu / 1-2 / 3 / 4+ must tile the range without leaving, say, a
  // 3 Dan with nowhere to enter.
  for (const gender of ["M", "W"]) {
    const banded = SEED_DIVISIONS.filter(
      (d) =>
        d.kind === "individual" &&
        d.eligibility.gender?.includes(gender) &&
        (d.eligibility.rankMin != null || d.eligibility.rankMax != null)
    ).sort((a, b) => (a.eligibility.rankMin ?? -99) - (b.eligibility.rankMin ?? -99));

    assert.ok(banded.length >= 3, `${gender}: expected several rank bands`);

    for (let i = 1; i < banded.length; i += 1) {
      const prevMax = banded[i - 1].eligibility.rankMax;
      const thisMin = banded[i].eligibility.rankMin;
      if (prevMax == null || thisMin == null) continue;
      // Dan grades are contiguous integers; 1 Kyu (-1) is followed by 1 Dan (1).
      const expected = prevMax === RANK_VALUE["1-kyu"] ? RANK_VALUE["1-dan"] : prevMax + 1;
      assert.equal(
        thisMin,
        expected,
        `${gender}: gap between ${banded[i - 1].name} and ${banded[i].name}`
      );
    }
  }
});

check("team divisions declare a team size and individual ones do not", () => {
  for (const d of SEED_DIVISIONS) {
    if (d.kind === "team") assert.ok(d.teamSize, `${d.name} has no teamSize`);
    else assert.equal(d.teamSize, undefined, `${d.name} is individual but has a teamSize`);
  }
});

check("every referenced court exists", () => {
  for (const d of SEED_DIVISIONS) {
    for (const court of divisionCourts(d.format)) {
      assert.ok(COURT_IDS.includes(court), `${d.name} uses unknown court ${court}`);
    }
  }
});

check("special rules default to off", () => {
  // A youth-team handicap is optional. It is a per-year decision made before
  // brackets are generated, not a standing rule, so seeding it on would be
  // silently applying a scoring change nobody asked for.
  for (const d of SEED_DIVISIONS) {
    assert.deepEqual(d.specialRules, [], `${d.name} seeds a special rule`);
  }
});

check("shiai times are plausible", () => {
  for (const d of SEED_DIVISIONS) {
    assert.ok(d.shiai.minutes >= 2 && d.shiai.minutes <= 5, `${d.name}: ${d.shiai.minutes} minutes`);
    for (const stage of ["semifinal", "final"]) {
      const s = d.shiai[stage];
      if (s?.minutes != null) {
        assert.ok(s.minutes >= 2 && s.minutes <= 5, `${d.name} ${stage}: ${s.minutes} minutes`);
      }
    }
  }
});

check("round-robin divisions advance at least two per group", () => {
  for (const d of SEED_DIVISIONS) {
    if (d.format.type !== "round-robin") continue;
    assert.ok(d.format.groups >= 1, `${d.name}: ${d.format.groups} groups`);
    if (d.format.knockout !== "none") {
      assert.ok(d.format.advancePerGroup >= 1, `${d.name}: nobody advances`);
    }
  }
});

// ── Seeded event data ───────────────────────────────────────────────────────

check("dojo abbreviations are unique", () => {
  const abbrevs = SEED_DOJOS.map((d) => d.abbrev);
  assert.equal(new Set(abbrevs).size, abbrevs.length, "duplicate abbreviation");
  for (const a of abbrevs) assert.match(a, /^[A-Z]{2,4}$/, `odd abbreviation: ${a}`);
});

check("host dojos all exist in the dojo list", () => {
  const abbrevs = new Set(SEED_DOJOS.map((d) => d.abbrev));
  for (const id of SEED_SETTINGS.hostDojoIds) {
    assert.ok(abbrevs.has(id), `hostDojoIds references unknown dojo ${id}`);
  }
});

check("event days are in order and match the 2026 dates", () => {
  const dates = SEED_SETTINGS.days.map((d) => d.date);
  assert.deepEqual(dates, ["2026-04-17", "2026-04-18", "2026-04-19"]);
  assert.equal(SEED_SETTINGS.days.filter((d) => d.kind === "tournament").length, 1);
  assert.equal(SEED_SETTINGS.days.at(-1).kind, "tournament", "the tournament is the last day");
});

check("every day references a real venue", () => {
  const venues = new Set(SEED_SETTINGS.venues.map((v) => v.id));
  for (const d of SEED_SETTINGS.days) assert.ok(venues.has(d.venueId), `${d.id}: ${d.venueId}`);
});

check("the age cutoff falls before the event", () => {
  assert.ok(SEED_SETTINGS.ageCutoffDate < SEED_SETTINGS.days[0].date);
});

check("registration windows do not overlap and run in order", () => {
  const w = SEED_SETTINGS.registrationWindows;
  for (let i = 1; i < w.length; i += 1) {
    assert.ok(
      w[i - 1].closesAt < w[i].opensAt,
      `${w[i - 1].id} closes ${w[i - 1].closesAt} but ${w[i].id} opens ${w[i].opensAt}`
    );
  }
});

check("only the regular window sells meals, and it charges no late fee", () => {
  for (const w of SEED_SETTINGS.registrationWindows) {
    if (w.id === "regular") {
      assert.equal(w.mealsEnabled, true);
      assert.equal(w.lateFeePerEvent, 0);
    } else {
      assert.equal(w.mealsEnabled, false, `${w.id} should not sell meals`);
      assert.ok(w.lateFeePerEvent > 0, `${w.id} should charge a late fee`);
    }
  }
});

check("at-the-door registration is seminar only", () => {
  const dayOf = SEED_SETTINGS.registrationWindows.find((w) => w.id === "day-of");
  const tournamentDay = SEED_SETTINGS.days.find((d) => d.kind === "tournament").id;
  assert.ok(
    !dayOf.allowedDayIds.includes(tournamentDay),
    "the tournament roster is fixed before the day"
  );
});

check("prices are whole cents and reference real days", () => {
  const dayIds = new Set(SEED_SETTINGS.days.map((d) => d.id));
  for (const item of SEED_PRICE_ITEMS) {
    assert.ok(Number.isInteger(item.amountCents), `${item.id}: ${item.amountCents} is not an integer`);
    assert.ok(item.amountCents > 0, `${item.id} is free`);
    if (item.youthAmountCents != null) {
      assert.ok(Number.isInteger(item.youthAmountCents), `${item.id}: youth price not an integer`);
      assert.ok(item.youthAmountCents <= item.amountCents, `${item.id}: youth costs more`);
    }
    for (const d of item.dayIds) assert.ok(dayIds.has(d), `${item.id} references day ${d}`);
  }
});

check("the fee waiver is 7 Dan and above, title or no title", () => {
  // Changed for 2026. A previous year also comped a Renshi 6 Dan; this year the line is
  // the grade alone, so a shogo title must not move it.
  const waived = (grade, titled) =>
    SEED_FEE_WAIVER.enabled &&
    (RANK_VALUE[grade] >= SEED_FEE_WAIVER.minRankValue ||
      (titled &&
        SEED_FEE_WAIVER.titledMinRankValue != null &&
        RANK_VALUE[grade] >= SEED_FEE_WAIVER.titledMinRankValue));

  assert.equal(waived("7-dan", false), true, "a plain 7 Dan is a guest");
  assert.equal(waived("7-dan", true), true, "Kyoshi 7 Dan is a guest");
  assert.equal(waived("8-dan", true), true, "Hanshi 8 Dan is a guest");
  assert.equal(waived("6-dan", true), false, "Renshi 6 Dan pays for 2026");
  assert.equal(waived("6-dan", false), false, "a plain 6 Dan pays");
  assert.equal(waived("5-dan", true), false, "a titled 5 Dan pays");
  assert.equal(waived("4-dan", false), false);

  assert.equal(
    SEED_FEE_WAIVER.titledMinRankValue,
    undefined,
    "the shogo threshold must stay unset — setting it reinstates the old rule"
  );
});

check("meal names do not promise a particular caterer", () => {
  // "Saturday lunch (banh mi)" is a promise on a receipt, and the caterer is
  // picked each year. What is being served belongs in the options.
  for (const item of SEED_PRICE_ITEMS) {
    if (item.kind !== "meal") continue;
    assert.ok(!/\(/.test(item.label), `${item.id}: "${item.label}" names a dish in the label`);
  }
});

check("there is no Sunday dinner price item, and that is the answer", () => {
  // This used to assert the opposite: a seeded-inactive Sunday dinner carrying
  // a $40 guess, on the reasoning that turning it on should be a switch rather
  // than a conversation. An organizer settled it — *"Sun dinner
  // has no price and is only available for certain dojos (who help organize)"*
  // — and the importer had said the same thing all along: it is the
  // organizers' dinner, not a meal anybody buys. `VolunteerAnswers.
  // organizerDinner` is where it lives, asked of host dojos only.
  //
  // A priced item sitting here switched off is an invitation to sell something
  // that does not exist, which is why the assertion is now its absence.
  assert.equal(
    SEED_PRICE_ITEMS.find((i) => i.id === "meal-sun-dinner"),
    undefined,
    "Sunday dinner is an RSVP, not a product"
  );
  // The rule the old check was really protecting still holds for anything that
  // *is* seeded off: unset is not the same as free.
  for (const item of SEED_PRICE_ITEMS.filter((i) => !i.active)) {
    assert.ok(item.amountCents > 0, `${item.id}: priced at zero rather than seeded off`);
  }
});

// ── Formatters ──────────────────────────────────────────────────────────────

check("eligibility reads the way the program does", () => {
  const mensKyu = SEED_DIVISIONS.find((d) => d.name === "Men's Kyu");
  const text = formatEligibility(mensKyu.eligibility);
  assert.match(text, /Men/);
  assert.match(text, /16 and over/);
  assert.match(text, /1 Kyu/);
});

check("an open division says so rather than showing nothing", () => {
  assert.equal(formatEligibility({}), "Open");
});

check("shiai formatting shows stage overrides only when they differ", () => {
  const freshman = SEED_DIVISIONS.find((d) => d.name === "Freshman Youth");
  const text = formatShiai(freshman.shiai);
  assert.match(text, /^2′, no encho/);
  assert.match(text, /final 3′, encho/);

  const mens3 = SEED_DIVISIONS.find((d) => d.name === "Men's 3 & 4 Dan");
  // No overrides, so no redundant "final ..." clause.
  assert.equal(formatShiai(mens3.shiai), "3′, encho");
});

check("encho with a fixed length reports it", () => {
  const w12 = SEED_DIVISIONS.find((d) => d.name === "Women's 1–2 Dan");
  assert.match(formatShiai(w12.shiai), /2′ encho/);
});

check("split brackets name every court they use", () => {
  const mens4 = SEED_DIVISIONS.find((d) => d.name === "Men's 5 Dan and above");
  assert.deepEqual(divisionCourts(mens4.format), ["A", "B", "C", "D"]);
  assert.match(formatFormat(mens4.format), /split A\/B\/C\/D/);

  const mens3 = SEED_DIVISIONS.find((d) => d.name === "Men's 3 & 4 Dan");
  assert.equal(formatFormat(mens3.format), "Single elimination");
});

check("the seeded format is described as such", () => {
  const wk = SEED_DIVISIONS.find((d) => d.name === "Women's Kyu");
  assert.equal(wk.format.type, "seeded");
  assert.match(formatFormat(wk.format), /Seeding matches/);
});

// ── Cancelling and merging ──────────────────────────────────────────────────

check("a cancelled or merged division with entrants is stranded", () => {
  const d = (status) => ({ ...SEED_DIVISIONS[0], id: "x", status });
  assert.equal(isStranded(d("active"), 12), false, "an active division is where people belong");
  assert.equal(isStranded(d("cancelled"), 12), true);
  assert.equal(isStranded(d("merged"), 12), true);
  assert.equal(isStranded(d("cancelled"), 0), false, "nobody to strand");
});

check("reassignment offers only active divisions of the same kind", () => {
  const all = SEED_DIVISIONS.map((d, i) => ({ ...d, id: `d-${i}` }));
  const from = all.find((d) => d.name === "Men's 3 & 4 Dan");

  const targets = reassignmentTargets(all, from);
  assert.ok(targets.length > 0);
  assert.ok(!targets.some((t) => t.id === from.id), "a division is not its own destination");
  assert.ok(
    targets.every((t) => t.kind === "individual"),
    "moving an individual into a team division would draw somebody with nobody to fight"
  );

  // A cancelled destination is not a destination.
  const withCancelled = all.map((d) =>
    d.name === "Men's 1–2 Dan" ? { ...d, status: "cancelled" } : d
  );
  const narrowed = reassignmentTargets(withCancelled, from);
  assert.ok(!narrowed.some((t) => t.name === "Men's 1–2 Dan"));
});

check("a team division only offers team divisions", () => {
  const all = SEED_DIVISIONS.map((d, i) => ({ ...d, id: `d-${i}` }));
  const from = all.find((d) => d.kind === "team");
  const targets = reassignmentTargets(all, from);
  assert.ok(targets.length > 0);
  assert.ok(targets.every((t) => t.kind === "team"));
});

check("sortDivisions does not mutate its input", () => {
  const input = [...SEED_DIVISIONS].reverse();
  const copy = [...input];
  sortDivisions(input);
  assert.deepEqual(input, copy);
});

// ── Report ──────────────────────────────────────────────────────────────────

// ── Match numbering ─────────────────────────────────────────────────────────

check("a division's code is short, distinct and derived from its name", () => {
  const code = (name) => divisionCode({ name });
  assert.equal(code("Men's 4 Dan and above"), "M4");
  assert.equal(code("Women's 3 Dan and above"), "W3");
  assert.equal(code("Men's 1–2 Dan"), "M12");
  assert.equal(code("Freshman Youth"), "FY");
  assert.equal(code("Junior Youth Teams"), "JYT");
  assert.equal(code("Senior Youth, Girls"), "SYG");
});

check("Kyu keeps a marker once the grade words are stripped", () => {
  // Otherwise "Men's Kyu" and "Men's Senior" both reduce to M-something with
  // nothing to tell them apart on a sheet.
  assert.equal(divisionCode({ name: "Men's Kyu" }), "MK");
  assert.equal(divisionCode({ name: "Women's Kyu" }), "WK");
  assert.notEqual(divisionCode({ name: "Men's Kyu" }), divisionCode({ name: "Men's Senior" }));
});

check("every seeded division gets a distinct code", () => {
  // Two divisions sharing a code would make two different matches print the
  // same number, which is the one thing this scheme exists to prevent.
  const codes = SEED_DIVISIONS.map((d) => divisionCode(d));
  assert.equal(new Set(codes).size, codes.length, codes.join(", "));
});

check("a shortName is used only when it is actually a code", () => {
  /**
   * `shortName` is a display abbreviation for a program heading. The seeded
   * ones are "Freshman", "Men's 4 Dan+", "Adult Teams" — short for a heading
   * and useless on a match number, which is how "FRESHMAND1" happened.
   */
  assert.equal(divisionCode({ name: "Men's 4 Dan and above", shortName: "m4d" }), "M4D");
  assert.equal(divisionCode({ name: "Freshman Youth", shortName: "Freshman" }), "FY");
  assert.equal(divisionCode({ name: "Men's 4 Dan and above", shortName: "Men's 4 Dan+" }), "M4");
  assert.equal(divisionCode({ name: "Teams", shortName: "Adult Teams" }), divisionCode({ name: "Teams" }));
});

check("the last matches are named, not numbered", () => {
  /**
   * "MSFinal" is what somebody calls out and writes on a results sheet; "MSA9"
   * is a number they then have to look up. The finals are also the matches most
   * likely to move court — a program can run every final on court A at 5:30 — so a code
   * built from the court they were drawn on would be wrong by the time it was
   * used.
   */
  const ms = { name: "Men's Senior" };
  assert.equal(matchCode(ms, "A", 9, "final"), "MSFinal");
  assert.equal(matchCode(ms, "A", 7, "semifinal", 1), "MSSF1");
  assert.equal(matchCode(ms, "B", 8, "semifinal", 2), "MSSF2");
  assert.equal(matchCode(ms, "A", 10, "third-place"), "MS3rd");
});

check("codesFor numbers the rounds and names the finals in one pass", () => {
  // `sequence` is dealt per court by the draw, so it is already the number the
  // sheet prints — court B's first match is B1 because its sequence is 1.
  const division = { name: "Men's 4 Dan and above" };
  const codes = codesFor(division, [
    { id: "m1", court: "A", sequence: 1, stage: "elimination" },
    { id: "m2", court: "B", sequence: 1, stage: "elimination" },
    { id: "m3", court: "A", sequence: 2, stage: "elimination" },
    { id: "sf1", court: "A", sequence: 10, stage: "semifinal" },
    { id: "sf2", court: "B", sequence: 10, stage: "semifinal" },
    { id: "f", court: "A", sequence: 11, stage: "final" },
  ]);
  assert.equal(codes.get("m1"), "M4A1");
  assert.equal(codes.get("m2"), "M4B1", "each court counts from 1");
  assert.equal(codes.get("m3"), "M4A2");
  assert.equal(codes.get("sf1"), "M4SF1");
  assert.equal(codes.get("sf2"), "M4SF2");
  assert.equal(codes.get("f"), "M4Final");
  assert.equal(new Set(codes.values()).size, 6, "no duplicates");
});

check("a named stage in the middle of the order does not shift the numbers after it", () => {
  /**
   * The sample's Men's Senior, which is one bracket of 21 drawn as two halves: the
   * program numbers the left half's own final 10 and carries straight on with
   * 11 on the right. The app names that match SF1 — and the numbers after it
   * must still be the numbers on the paper, or a competitor looking for match
   * 11 finds a sheet calling it 10.
   */
  const codes = codesFor({ name: "Men's Senior" }, [
    { id: "a", court: "B", sequence: 9, stage: "quarterfinal" },
    { id: "half", court: "B", sequence: 10, stage: "semifinal" },
    { id: "b", court: "B", sequence: 11, stage: "elimination" },
  ]);
  assert.equal(codes.get("a"), "MSB9");
  assert.equal(codes.get("half"), "MSSF1");
  assert.equal(codes.get("b"), "MSB11", "the number after a named stage is still its own");
});

check("a match number restarts on each court", () => {
  /**
   * A court manager runs one court and calls matches off it in order. A number
   * counting across four courts at once says nothing about what is next in
   * front of them.
   */
  assert.equal(matchCode({ name: "Men's 4 Dan and above" }, "B", 1), "M4B1");
  assert.equal(matchCode({ name: "Women's Kyu" }, "A", 3), "WKA3");
  assert.equal(matchCode({ name: "Freshman Youth" }, "C", 1), "FYC1");
});

// ── Youth, and team caps ───────────────────────────────────────

check("a youth division is one with an upper age bound, whatever it is called", () => {
  // Read off eligibility rather than the name, because the names drift: the
  // A registration form saying "Sophomore Youth" where the program says "Freshman".
  const youth = SEED_DIVISIONS.filter(isYouthDivision).map((d) => d.name);
  assert.deepEqual(youth.sort(), [
    "Freshman Youth",
    "Junior Youth",
    "Junior Youth Teams",
    "Senior Youth Teams",
    "Senior Youth, Boys",
    "Senior Youth, Girls",
  ]);
  // Seniors have a floor and no ceiling, and are emphatically not youth.
  assert.equal(isYouthDivision({ eligibility: { ageMin: 50 } }), false);
  assert.equal(isYouthDivision({}), false);
});

check("five for adults, three for youth", () => {
  assert.equal(ADULT_TEAM_CAP, 5);
  assert.equal(YOUTH_TEAM_CAP, 3);
  for (const division of SEED_DIVISIONS.filter((d) => d.kind === "team")) {
    assert.equal(
      teamCap(division),
      isYouthDivision(division) ? YOUTH_TEAM_CAP : ADULT_TEAM_CAP,
      `${division.name} should cap at the rule`
    );
  }
});

check("an organizer's own team size wins over the rule", () => {
  // `/admin/divisions` offers 3 or 5 deliberately; this is not the screen to
  // overrule them. The rule is the fallback for a division that has not been
  // given one yet — never a number that would let a sixth person on.
  assert.equal(teamCap({ teamSize: 3, eligibility: { ageMin: 16 } }), 3);
  assert.equal(teamCap({ eligibility: { ageMin: 16 } }), ADULT_TEAM_CAP);
  assert.equal(teamCap({ eligibility: { ageMax: 12 } }), YOUTH_TEAM_CAP);
});

check("youth teams are noted junior or senior, adult teams are not", () => {
  const junior = SEED_DIVISIONS.find((d) => d.name === "Junior Youth Teams");
  const senior = SEED_DIVISIONS.find((d) => d.name === "Senior Youth Teams");
  const adult = SEED_DIVISIONS.find((d) => d.kind === "team" && !isYouthDivision(d));
  assert.equal(youthTeamBand(junior), "Junior");
  assert.equal(youthTeamBand(senior), "Senior");
  assert.equal(youthTeamBand(adult), null, "adult teams carry only their letter");
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-divisions: ${passed} checks passed`);
