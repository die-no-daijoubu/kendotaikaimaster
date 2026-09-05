/**
 * Checks the setup wizard's division generator.
 *
 *   npm run verify:setup
 *
 * Pure — no server, no Firestore. This is the code that turns "the usual, minus
 * Women's Senior" into the divisions a tournament actually runs, so its
 * mistakes are not crashes: they are a division nobody can enter, a gender
 * split that produced one bracket instead of two, or a removed division
 * quietly coming back when an unrelated age band changed.
 */
import assert from "node:assert/strict";

import { RANK_VALUE } from "@/types";
import { divisionSchema } from "@/lib/schemas";
import {
  PRESETS,
  divisionKey,
  generateDivisions,
  presetById,
  ruleProblems,
} from "@/lib/setup/presets";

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

const standard = () => structuredClone(presetById("standard").rules);
const names = (out) => out.map((o) => o.division.name);

// ── The presets themselves ──────────────────────────────────────────────────

check("every preset generates divisions and has no rule problems", () => {
  for (const p of PRESETS) {
    assert.deepEqual(ruleProblems(p.rules), [], `${p.id} has rule problems`);
    assert.ok(generateDivisions(p.rules).length > 0, `${p.id} generated nothing`);
  }
});

check("preset ids are unique and findable", () => {
  const ids = PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(presetById("standard").label, "A standard taikai");
  assert.equal(presetById("nope"), undefined);
});

check("teams-only really has no individual divisions", () => {
  const out = generateDivisions(presetById("teams").rules);
  assert.ok(out.every((o) => o.division.kind === "team"), names(out).join(", "));
});

check("youth-only runs no adult or senior divisions", () => {
  const out = generateDivisions(presetById("youth").rules);
  const individual = out.filter((o) => o.division.kind === "individual");
  assert.ok(individual.length > 0);
  assert.ok(
    individual.every((o) => (o.division.eligibility.ageMax ?? 99) <= 15),
    names(individual).join(", ")
  );
});

// ── The gender split ────────────────────────────────────────────────────────

check("a split band becomes two divisions, women's first", () => {
  const rules = standard();
  rules.youth = [];
  rules.senior = [];
  rules.adult = [rules.adult.find((b) => b.id === "kyu")];
  rules.teams.enabled = false;

  const out = generateDivisions(rules);
  assert.deepEqual(names(out), ["Women's Kyu", "Men's Kyu"]);
  assert.deepEqual(out[0].division.eligibility.gender, ["W"]);
  assert.deepEqual(out[1].division.eligibility.gender, ["M"]);
});

check("an unsplit band becomes one open division with no gender bound", () => {
  const rules = standard();
  rules.youth = [];
  rules.senior = [];
  rules.adult = [rules.adult.find((b) => b.id === "3-dan")];
  rules.teams.enabled = false;

  const out = generateDivisions(rules);
  assert.deepEqual(names(out), ["3 Dan"]);
  assert.equal(out[0].division.eligibility.gender, undefined, "open means no gender bound at all");
});

check("turning the split off collapses two divisions into one", () => {
  const rules = standard();
  const before = generateDivisions(rules).length;
  rules.adult.find((b) => b.id === "kyu").gender = "open";
  assert.equal(generateDivisions(rules).length, before - 1);
});

check("a band can be one gender only, which the boolean could not say", () => {
  /*
   * The case the old shape had no room for: an event that runs a Women's Kyu
   * and no Men's Kyu. `splitByGender` could say two divisions or one open
   * one, so this had to be built by generating both and excluding one — which
   * left the excluded key sitting in the config forever.
   */
  const rules = standard();
  const kyu = rules.adult.find((b) => b.id === "kyu");
  kyu.gender = "women";
  const names = generateDivisions(rules).map((d) => d.division.name);
  assert.ok(names.includes("Women's Kyu"), names.join(", "));
  assert.ok(!names.includes("Men's Kyu"), "a women-only band must not produce a men's division");
});

check("renaming a band renames what it generates, on both sides of a split", () => {
  const rules = standard();
  const band = rules.adult.find((b) => b.id === "3-dan");
  band.label = "3 & 4 Dan";
  band.gender = "split";
  const names = generateDivisions(rules).map((d) => d.division.name);
  assert.ok(names.includes("Women's 3 & 4 Dan"), names.join(", "));
  assert.ok(names.includes("Men's 3 & 4 Dan"), names.join(", "));
});

// ── Exclusions survive rule edits ───────────────────────────────────────────

check("an excluded division stays gone", () => {
  const rules = standard();
  const key = divisionKey(rules.senior[0], "womens");
  const out = generateDivisions(rules, [key]);
  assert.ok(!names(out).includes("Women's Senior"), names(out).join(", "));
  assert.ok(names(out).includes("Men's Senior"), "only the one half is removed");
});

check("an excluded division does NOT come back when an unrelated band changes", () => {
  // The reason exclusions are keyed on the band id rather than on an index or
  // a generated name: an organizer who removes Women's Senior and then edits a
  // youth age band should not find it back.
  const rules = standard();
  const key = divisionKey(rules.senior[0], "womens");
  rules.youth[0].ageMax = 8;
  rules.youth.push({ id: "extra", label: "Extra", ageMin: 16, ageMax: 17, splitByGender: false });

  const out = generateDivisions(rules, [key]);
  assert.ok(!names(out).includes("Women's Senior"), names(out).join(", "));
  assert.ok(names(out).includes("Extra"), "the new band still appears");
});

// ── Shape of what comes out ─────────────────────────────────────────────────

check("order ascends, is spaced, and never repeats", () => {
  const out = generateDivisions(standard());
  const orders = out.map((o) => o.division.order);
  assert.deepEqual([...orders].sort((a, b) => a - b), orders, "not ascending");
  assert.equal(new Set(orders).size, orders.length, "orders repeat");
  assert.equal(orders[1] - orders[0], 10, "spaced by ten so an insert needs no renumber");
});

check("keys are unique across a whole generated set", () => {
  const keys = generateDivisions(standard()).map((o) => o.key);
  assert.equal(new Set(keys).size, keys.length);
});

check("team divisions carry a team size, individuals do not", () => {
  const out = generateDivisions(standard());
  for (const o of out) {
    if (o.division.kind === "team") assert.ok([3, 5].includes(o.division.teamSize), o.division.name);
    else assert.equal(o.division.teamSize, undefined, o.division.name);
  }
});

check("youth divisions get the shorter youth shiai", () => {
  const out = generateDivisions(standard());
  const freshman = out.find((o) => o.division.name === "Freshman Youth");
  const kyu = out.find((o) => o.division.name === "Men's Kyu");
  assert.equal(freshman.division.shiai.minutes, 2);
  assert.equal(freshman.division.shiai.encho, false, "a two-minute youth match does not run encho");
  assert.equal(kyu.division.shiai.minutes, 3);
});

check("grade bounds land on real rank values", () => {
  const out = generateDivisions(standard());
  const kyu = out.find((o) => o.division.name === "Men's Kyu");
  assert.equal(kyu.division.eligibility.rankMax, RANK_VALUE["1-kyu"]);
  const dan4 = out.find((o) => o.division.name === "4 Dan and above");
  assert.equal(dan4.division.eligibility.rankMin, RANK_VALUE["4-dan"]);
  assert.equal(dan4.division.eligibility.rankMax, undefined, "and above means no upper bound");
});

// ── Rule problems ───────────────────────────────────────────────────────────

check("a rule set that would create nothing is caught", () => {
  const rules = { youth: [], adult: [], senior: [], teams: { enabled: false, size: 5, youth: false, adult: false } };
  assert.ok(ruleProblems(rules).some((p) => p.includes("nobody could enter")), ruleProblems(rules).join(" | "));
});

check("an inverted age band is caught", () => {
  const rules = standard();
  rules.youth[1].ageMin = 14;
  rules.youth[1].ageMax = 12;
  assert.ok(ruleProblems(rules).some((p) => p.includes("is above the maximum")));
});

check("an inverted grade band is caught", () => {
  const rules = standard();
  const band = rules.adult.find((b) => b.id === "1-2-dan");
  band.rankMin = RANK_VALUE["5-dan"];
  band.rankMax = RANK_VALUE["2-dan"];
  assert.ok(ruleProblems(rules).some((p) => p.includes("lowest grade is above the highest")));
});

check("duplicate band ids are caught", () => {
  const rules = standard();
  rules.youth.push({ ...rules.youth[0] });
  assert.ok(ruleProblems(rules).some((p) => p.includes('share the id "youth-u9"')));
});

check("teams on with neither youth nor adult is caught", () => {
  const rules = standard();
  rules.teams.youth = false;
  rules.teams.adult = false;
  assert.ok(ruleProblems(rules).some((p) => p.includes("neither youth nor adult")));
});

check("a team size other than three or five is caught", () => {
  // Division.teamSize is typed `3 | 5`, and lineup, ordering and scoring all
  // assume one of the two. A four-person team is not a smaller five.
  const rules = standard();
  rules.teams.adultSize = 4;
  assert.ok(ruleProblems(rules).some((p) => p.includes("three or five people")));
});

check("youth and adult teams can be different sizes", () => {
  /*
   * Youth threes alongside adult fives is an ordinary arrangement and one
   * `size` for the whole event could not describe it. Each generated team
   * division has to carry its own group's number, because `teamSize` is what
   * the lineup editor and the scoring code read.
   */
  const rules = standard();
  rules.teams.adultSize = 5;
  rules.teams.youthSize = 3;
  const teams = generateDivisions(rules).filter((d) => d.division.kind === "team");
  const sizeOf = (key) => teams.find((d) => d.key === key)?.division.teamSize;
  assert.equal(sizeOf("teams-adult"), 5);
  assert.equal(sizeOf("teams-youth"), 3);
});

// ── The app's own schema, not just ours ─────────────────────────────────────

check("every preset generates divisions the app's schema accepts", () => {
  // `divisionSchema` is what /admin/divisions writes through. A division the
  // wizard generates has to survive the same check, or the two paths disagree
  // about what a division is and only one of them says so.
  for (const p of PRESETS) {
    for (const { division } of generateDivisions(p.rules)) {
      const parsed = divisionSchema.safeParse(division);
      assert.equal(
        parsed.success,
        true,
        `${p.id} / ${division.name}: ${parsed.error?.issues?.[0]?.message ?? ""}`
      );
    }
  }
});

check("an individual division never carries a team size", () => {
  // divisionSchema refuses it, so a generator that set one would write nothing
  // rather than something subtly wrong.
  const bad = { ...generateDivisions(presetById("standard").rules)[0].division, teamSize: 5 };
  assert.equal(divisionSchema.safeParse(bad).success, false);
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify:setup — ${passed} checks passed`);
