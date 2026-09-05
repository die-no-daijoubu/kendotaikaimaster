/**
 * Checks the rank list.
 *
 *   npm run verify:ranks
 *
 * Rank is the one piece of vocabulary shared by a competitor, a referee, a
 * guest sensei and the printed program, and it is stored two ways: as a
 * `{grade, title}` pair on people, and as an ordinal `RankValue` in division
 * eligibility. Both have a way of going quietly wrong — an illegal shogo
 * pairing prints a title nobody holds, and a renumbered ordinal changes who may
 * enter a division without changing a single division document.
 */
import assert from "node:assert/strict";

import {
  RANK_OPTIONS,
  GRADE_OPTIONS,
  formatRank,
  printRankLabel,
  tightRankLabel,
  titleValue,
  isValidRank,
  rankFromOptionId,
  rankOptionFor,
  rankOptionId,
} from "@/lib/ranks";
import { RANK_LABEL, RANK_VALUE } from "@/types";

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

// ── The list itself ─────────────────────────────────────────────────────────

check("the list is exactly the twenty ranks that exist, in order", () => {
  assert.deepEqual(
    RANK_OPTIONS.map((o) => o.label),
    [
      "No rank",
      "6 Kyu",
      "5 Kyu",
      "4 Kyu",
      "3 Kyu",
      "2 Kyu",
      "1 Kyu",
      "1 Dan",
      "2 Dan",
      "3 Dan",
      "4 Dan",
      "5 Dan",
      "6 Dan",
      "Renshi 6 Dan",
      "7 Dan",
      "Renshi 7 Dan",
      "Kyoshi 7 Dan",
      "8 Dan",
      "Kyoshi 8 Dan",
      "Hanshi 8 Dan",
    ]
  );
});

check("no option is listed twice", () => {
  const ids = RANK_OPTIONS.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
});

// ── Which shogo pairings exist ──────────────────────────────────────────────

check("Renshi 8 Dan and Hanshi 7 Dan are not offered", () => {
  // An 8 Dan holding shogo holds Kyoshi or Hanshi, never Renshi; Hanshi
  // requires 8 Dan. Adding either "for flexibility" is how the program ends up
  // claiming a title nobody holds.
  const labels = RANK_OPTIONS.map((o) => o.label);
  assert.ok(!labels.includes("Renshi 8 Dan"));
  assert.ok(!labels.includes("Hanshi 7 Dan"));
});

check("a shogo title below its floor is rejected", () => {
  assert.equal(isValidRank({ grade: "3-dan", title: "Hanshi" }), false);
  assert.equal(isValidRank({ grade: "5-dan", title: "Renshi" }), false);
  assert.equal(isValidRank({ grade: "6-dan", title: "Kyoshi" }), false);
  assert.equal(isValidRank({ grade: "1-kyu", title: "Renshi" }), false);
});

check("every pairing the picker offers passes the schema's own check", () => {
  // The two must agree, or the form offers something the server refuses.
  for (const option of RANK_OPTIONS) {
    assert.ok(isValidRank(rankFromOptionId(option.id)), `${option.label} was rejected`);
  }
});

check("an untitled grade is always valid", () => {
  for (const grade of Object.keys(RANK_VALUE)) {
    assert.equal(isValidRank({ grade }), true);
  }
});

// ── Round-tripping ──────────────────────────────────────────────────────────

check("a rank survives being turned into an id and back", () => {
  for (const option of RANK_OPTIONS) {
    assert.equal(rankOptionId(rankFromOptionId(option.id)), option.id);
  }
});

check("an unknown id falls back to no rank rather than inventing a grade", () => {
  assert.deepEqual(rankFromOptionId("9-dan"), { grade: "none" });
  assert.deepEqual(rankFromOptionId("8-dan:renshi"), { grade: "none" });
});

check("formatRank prints what the picker shows", () => {
  for (const option of RANK_OPTIONS) {
    assert.equal(formatRank(rankFromOptionId(option.id)), option.label);
  }
  assert.equal(formatRank(undefined), "No rank");
});

// ── The ordinal scale ───────────────────────────────────────────────────────

check("1 Kyu is pinned at -1", () => {
  // Division eligibility stores the *number*: `mens-kyu` is `rankMax: -1` in
  // Firestore. Moving this silently changes who may enter, and nothing reports
  // it. Checked against live data before the kyu grades were added — every
  // stored bound was -1 or positive.
  assert.equal(RANK_VALUE["1-kyu"], -1);
});

check("the scale is strictly ordered, no rank lowest", () => {
  const order = [
    "none",
    "below-1-kyu",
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
    "8-dan",
  ];
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(
      RANK_VALUE[order[i]] > RANK_VALUE[order[i - 1]],
      `${order[i]} is not above ${order[i - 1]}`
    );
  }
});

check("no two grades share an ordinal", () => {
  const values = Object.values(RANK_VALUE);
  assert.equal(new Set(values).size, values.length);
});

check("below-1-kyu exists but is never offered", () => {
  // A legacy grade: 25 of 201 registrations answered "< 1 kyu", because
  // that form offered nothing between "none" and "1 kyu". It has to keep
  // existing or the import invents a grade for those people — but no new
  // entry can choose it.
  assert.equal(RANK_VALUE["below-1-kyu"], -7);
  assert.equal(RANK_LABEL["below-1-kyu"], "Below 1 Kyu");
  assert.ok(!RANK_OPTIONS.some((o) => o.grade === "below-1-kyu"), "it must not be offered");
  assert.ok(!GRADE_OPTIONS.some((o) => o.label === "Below 1 Kyu"));
});

check("a legacy grade survives a round trip through the picker", () => {
  // Opening an imported registration and saving it must not downgrade anybody.
  const rank = { grade: "below-1-kyu" };
  assert.deepEqual(rankFromOptionId(rankOptionId(rank)), rank);
  assert.equal(rankOptionFor(rank).label, "Below 1 Kyu");
  assert.equal(formatRank(rank), "Below 1 Kyu");
});

// ── What the program prints ─────────────────────────────────────────────────

check("the printed label shortens Below 1 Kyu, and no other grade", () => {
  // The program's column is narrow and its reader is scanning; the app's own
  // screens keep the long form, because a registrant picking their grade
  // should not have to decode a "<". Only the grade is checked here — the
  // title has its own abbreviation, asserted below.
  assert.equal(printRankLabel({ grade: "below-1-kyu" }), "< 1 Kyu");
  assert.equal(RANK_LABEL["below-1-kyu"], "Below 1 Kyu", "the spoken form is unchanged");
  for (const option of RANK_OPTIONS) {
    const rank = rankFromOptionId(option.id);
    if (rank.grade === "below-1-kyu" || rank.title) continue;
    assert.equal(printRankLabel(rank), formatRank(rank), option.label);
  }
});

check("the tight label drops the unit from a dan and keeps it on a kyu", () => {
  // The shinpan board is four columns of names on one screen; "Renshi 6 Dan"
  // is wider than the surname beside it, and every referee is a dan grade, so
  // the unit says nothing. A kyu grade keeps it, or the number would read as
  // a dan and mean the opposite.
  assert.equal(tightRankLabel({ grade: "6-dan", title: "Renshi" }), "R 6");
  assert.equal(tightRankLabel({ grade: "7-dan", title: "Kyoshi" }), "K 7");
  assert.equal(tightRankLabel({ grade: "8-dan", title: "Hanshi" }), "H 8");
  assert.equal(tightRankLabel({ grade: "5-dan" }), "5");
  assert.equal(tightRankLabel({ grade: "1-kyu" }), "1 Kyu", "a kyu keeps its unit");
  assert.equal(tightRankLabel({ grade: "below-1-kyu" }), "< 1 Kyu");
  assert.equal(tightRankLabel(undefined), "");
  // Everybody who can referee reads as a bare number or an initial and a
  // number — nothing on that board is wider than four characters.
  for (const grade of ["3-dan", "4-dan", "5-dan", "6-dan", "7-dan", "8-dan"]) {
    assert.ok(tightRankLabel({ grade }).length <= 1, grade);
    assert.ok(tightRankLabel({ grade, title: "Kyoshi" }).length <= 3, grade);
  }
});

check("the printed label abbreviates the shogo title", () => {
  // Three titles, three different initials, one narrow column on a page split
  // into thirds. The screens still spell them out.
  assert.equal(printRankLabel({ grade: "7-dan", title: "Kyoshi" }), "K 7 Dan");
  assert.equal(printRankLabel({ grade: "6-dan", title: "Renshi" }), "R 6 Dan");
  assert.equal(printRankLabel({ grade: "8-dan", title: "Hanshi" }), "H 8 Dan");
  assert.equal(formatRank({ grade: "7-dan", title: "Kyoshi" }), "Kyoshi 7 Dan", "the screen is unchanged");
  assert.equal(printRankLabel({ grade: "below-1-kyu", title: "Renshi" }), "R < 1 Kyu");
  assert.equal(printRankLabel(undefined), "", "an absent rank prints nothing at all");
});

check("a shogo title ranks Hanshi, Kyoshi, Renshi, then nobody", () => {
  // What `sortShinpan` breaks a tie with — asserted here because it is the
  // rank vocabulary, and used there.
  assert.ok(titleValue({ grade: "6-dan", title: "Hanshi" }) > titleValue({ grade: "6-dan", title: "Kyoshi" }));
  assert.ok(titleValue({ grade: "6-dan", title: "Kyoshi" }) > titleValue({ grade: "6-dan", title: "Renshi" }));
  assert.ok(titleValue({ grade: "6-dan", title: "Renshi" }) > titleValue({ grade: "6-dan" }));
  assert.equal(titleValue(undefined), 0);
});

// ── Eligibility bounds ──────────────────────────────────────────────────────

check("the grade list for division bounds carries no shogo", () => {
  // "4 Dan and above" includes every Kyoshi and Hanshi in the room. Offering a
  // title here would suggest a division could exclude them.
  // Every grade except the legacy one, which is not a bound anybody would set.
  assert.equal(GRADE_OPTIONS.length, Object.keys(RANK_VALUE).length - 1);
  for (const option of GRADE_OPTIONS) {
    assert.ok(!/Renshi|Kyoshi|Hanshi/.test(option.label), option.label);
  }
});

check("every bound value is a real rank value", () => {
  const known = new Set(Object.values(RANK_VALUE));
  for (const option of GRADE_OPTIONS) assert.ok(known.has(option.value));
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-ranks: ${passed} checks passed`);
