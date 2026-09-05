/**
 * Checks the referee logic.
 *
 *   npm run verify:shinpan
 *
 * Two things here are decisions with consequences on the day: where the rank
 * bar falls, and which court somebody stands on. Both are computed, both are
 * pure, and neither is visible as wrong until the Sunday morning — a court
 * three referees short cannot start a match, and a shushin judging their own
 * student is the one thing that makes a loss impossible to accept.
 */
import assert from "node:assert/strict";

import {
  autoAssignCourts,
  awayFromTheirCourt,
  courtBalance,
  courtCoverage,
  courtFit,
  rankBands,
  sortShinpan,
  shinpanConflicts,
  SHINPAN_FLOOR_RANK_VALUE,
  SHINPAN_PER_COURT,
} from "@/lib/shinpan";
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

const COURTS = ["A", "B", "C", "D"];
const referee = (id, over = {}) => ({
  id,
  year: "2025",
  firstName: id,
  lastName: "R",
  rank: { grade: "4-dan" },
  role: "shinpan",
  availableDayIds: [],
  order: 0,
  ...over,
});

// ── Where the line falls ────────────────────────────────────────────────────

check("the floor is 3 Dan and no band is offered below it", () => {
  // 2 Dan and below is not a judging grade.
  assert.equal(SHINPAN_FLOOR_RANK_VALUE, RANK_VALUE["3-dan"]);
  const bands = rankBands([RANK_VALUE["1-dan"], RANK_VALUE["8-dan"]], COURTS);
  assert.ok(bands.every((b) => b.value >= RANK_VALUE["3-dan"]));
});

check("each band counts everyone at or above it", () => {
  const ranks = [
    RANK_VALUE["2-dan"], // below the floor entirely
    RANK_VALUE["3-dan"],
    RANK_VALUE["4-dan"],
    RANK_VALUE["4-dan"],
    RANK_VALUE["7-dan"],
  ];
  const bands = rankBands(ranks, COURTS);
  const at = (grade) => bands.find((b) => b.value === RANK_VALUE[grade]).count;

  assert.equal(at("3-dan"), 4, "3 Dan and above");
  assert.equal(at("4-dan"), 3);
  assert.equal(at("5-dan"), 1);
  assert.equal(at("7-dan"), 1);
  assert.equal(at("8-dan"), 0);
});

check("a band knows whether it staffs every court", () => {
  const needed = COURTS.length * SHINPAN_PER_COURT;
  const plenty = rankBands(Array(needed).fill(RANK_VALUE["6-dan"]), COURTS);
  assert.equal(plenty.find((b) => b.value === RANK_VALUE["6-dan"]).enough, true);

  const thin = rankBands(Array(needed - 1).fill(RANK_VALUE["6-dan"]), COURTS);
  assert.equal(thin.find((b) => b.value === RANK_VALUE["6-dan"]).enough, false);
});

// ── First-pass court assignment ─────────────────────────────────────────────

check("somebody is put on a court they are competing on", () => {
  const out = autoAssignCourts([referee("a")], COURTS, { a: ["C"] });
  assert.equal(out[0].court, "C");
});

check("a referee competing nowhere still gets a court", () => {
  // Otherwise the people not entered in anything — often the most senior — are
  // the ones left off the sheet.
  const out = autoAssignCourts([referee("a")], COURTS, {});
  assert.ok(COURTS.includes(out[0].court));
});

check("an existing assignment is left alone unless a redo is asked for", () => {
  const placed = referee("a", { court: "D" });
  assert.equal(autoAssignCourts([placed], COURTS, { a: ["A"] })[0].court, "D");
  assert.equal(
    autoAssignCourts([placed], COURTS, { a: ["A"] }, { reassign: true })[0].court,
    "A"
  );
});

check("somebody switched off is never given a court", () => {
  const out = autoAssignCourts([referee("a", { excluded: true })], COURTS, { a: ["B"] });
  assert.equal(out[0].court, undefined);
});

check("a court is not stacked past what it needs while another is empty", () => {
  // Six people who all compete on A. Three fill it; the rest spill.
  const people = ["a", "b", "c", "d", "e", "f"].map((id) => referee(id));
  const competing = Object.fromEntries(people.map((p) => [p.id, ["A"]]));
  const out = autoAssignCourts(people, COURTS, competing);

  const onA = out.filter((s) => s.court === "A").length;
  assert.equal(onA, SHINPAN_PER_COURT, `${onA} ended up on A`);
  assert.equal(out.filter((s) => s.court).length, 6, "everybody placed");
});

check("the inflexible are placed before the flexible", () => {
  /**
   * Two people who can only take A, and one who can take A or B. If the
   * flexible one is placed first it may take A's last slot and strand one of
   * the others somewhere they are not competing.
   */
  const people = [referee("flex"), referee("fixed1"), referee("fixed2")];
  const out = autoAssignCourts(people, ["A", "B"], {
    flex: ["A", "B"],
    fixed1: ["A"],
    fixed2: ["A"],
  });
  const byId = Object.fromEntries(out.map((s) => [s.id, s.court]));
  assert.equal(byId.fixed1, "A");
  assert.equal(byId.fixed2, "A");
});

check("a short court is reported, never prevented", () => {
  /**
   * Deliberate. A tournament sometimes cannot field three on every court, and
   * the shinpan-cho decides what to do about it — pull somebody across, or run
   * short. The screen alerts; nothing blocks.
   */
  const [coverage] = courtCoverage([referee("a", { court: "A" })], ["A"]);
  assert.equal(coverage.assigned, 1);
  assert.equal(coverage.short, SHINPAN_PER_COURT - 1);
});

check("assignment leaves coverage reporting the truth", () => {
  const people = ["a", "b", "c", "d"].map((id) => referee(id));
  const out = autoAssignCourts(people, ["A"], {});
  const [coverage] = courtCoverage(out, ["A"]);
  assert.equal(coverage.assigned, 4);
  assert.equal(coverage.short, 0);
  assert.equal(coverage.hasShunin, false, "nobody is shunin — that is a human decision");
});

check("the dojo-conflict check still measures, though the board does not show it", () => {
  /**
   * Kept, not surfaced. At most events a shinpan judging their own club is normal
   * and expected — the tournament is not big enough for anything else — so the
   * board deliberately does not warn about it, and a permanent warning about
   * something nobody intends to fix is one everybody scrolls past.
   *
   * The function stays because it is a real concern at larger tournaments, and
   * because following the competitor around *guarantees* the condition, which
   * is worth being able to measure even when it is not worth showing.
   */
  const out = autoAssignCourts([referee("a", { dojoAffiliation: "AKC" })], COURTS, { a: ["A"] });
  const conflicts = shinpanConflicts(out, {
    A: [{ dojoAbbrev: "AKC", divisions: ["Men's 4 Dan and above"] }],
  });
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].court, "A");
});

check("no courts means nothing is assigned rather than a crash", () => {
  const out = autoAssignCourts([referee("a")], [], { a: ["A"] });
  assert.equal(out[0].court, undefined);
});

check("a court sorts by rank, highest first, then by title, then by surname", () => {
  // The order the program prints and the order somebody reviews a court in.
  const people = [
    referee("a", { firstName: "Zoe", lastName: "Adams", rank: { grade: "4-dan" } }),
    referee("b", { firstName: "Bob", lastName: "Baker", rank: { grade: "7-dan" } }),
    referee("c", { firstName: "Cal", lastName: "Ash", rank: { grade: "4-dan" } }),
    referee("d", { firstName: "Dee", lastName: "Zane", rank: { grade: "7-dan", title: "Kyoshi" } }),
  ];
  assert.deepEqual(
    sortShinpan(people).map((s) => s.lastName),
    ["Zane", "Baker", "Adams", "Ash"],
    "the Kyoshi 7 Dan leads the 7 Dans, then the 4 Dans by surname"
  );
});

check("a title outranks no title at the same grade", () => {
  // Corrected by the organizer 2026-08-14: this used to assert the opposite,
  // that shogo lifts nobody. A Renshi 6 Dan comes before a 6 Dan.
  const people = [
    referee("plain", { lastName: "Aaa", rank: { grade: "6-dan" } }),
    referee("renshi", { lastName: "Bbb", rank: { grade: "6-dan", title: "Renshi" } }),
    referee("kyoshi", { lastName: "Ccc", rank: { grade: "6-dan", title: "Kyoshi" } }),
    referee("hanshi", { lastName: "Ddd", rank: { grade: "6-dan", title: "Hanshi" } }),
  ];
  assert.deepEqual(sortShinpan(people).map((s) => s.lastName), ["Ddd", "Ccc", "Bbb", "Aaa"]);
});

check("a title does not lift somebody over a higher grade", () => {
  // The half of the old rule that was right: grade decides first, and the
  // title only orders people it cannot separate.
  const people = [
    referee("renshi-6", { lastName: "Aaa", rank: { grade: "6-dan", title: "Renshi" } }),
    referee("plain-7", { lastName: "Bbb", rank: { grade: "7-dan" } }),
  ];
  assert.deepEqual(sortShinpan(people).map((s) => s.lastName), ["Bbb", "Aaa"]);
});

// ── Balance ────────────────────────────────────────────────────────────────

const packed = (court, n, grade = "4-dan") =>
  Array.from({ length: n }, (_, i) => referee(`${court}${i}`, { court, rank: { grade } }));

check("an even board reports nothing", () => {
  // Silence is what makes the panel worth reading. One that always says
  // something is one nobody reads.
  const people = COURTS.flatMap((c) => [
    ...packed(c, 2),
    referee(`${c}s`, { court: c, rank: { grade: "6-dan" }, role: "shinpan-shunin" }),
  ]);
  const { issues } = courtBalance(people, COURTS);
  assert.deepEqual(issues, [], issues.join(" | "));
});

check("a count spread of more than two is reported", () => {
  const people = [...packed("A", 8), ...packed("B", 3), ...packed("C", 3), ...packed("D", 3)];
  const { issues } = courtBalance(people, COURTS);
  assert.ok(issues.some((i) => /Court A has 8 and court B has 3/.test(i)), issues.join(" | "));
});

check("a spread of two is tolerated", () => {
  // Any odd headcount leaves one court with an extra body. Flagging that makes
  // the warning permanent.
  const people = [...packed("A", 5), ...packed("B", 3), ...packed("C", 3), ...packed("D", 3)];
  const { issues } = courtBalance(people, COURTS);
  assert.ok(!issues.some((i) => /has 5 and/.test(i)), issues.join(" | "));
});

check("a court with no senior is reported when another has spares", () => {
  const people = [
    ...packed("A", 3, "7-dan"),
    ...packed("B", 3, "4-dan"),
    ...packed("C", 3, "6-dan"),
    ...packed("D", 3, "6-dan"),
  ];
  const { issues } = courtBalance(people, COURTS);
  assert.ok(issues.some((i) => /Court B.*6 Dan or above/.test(i)), issues.join(" | "));
});

check("a short court is named", () => {
  const people = [...packed("A", 1), ...packed("B", 3), ...packed("C", 3), ...packed("D", 3)];
  const { issues, courts } = courtBalance(people, COURTS);
  assert.equal(courts.find((c) => c.court === "A").short, SHINPAN_PER_COURT - 1);
  assert.ok(issues.some((i) => /cannot run a match/.test(i)), issues.join(" | "));
});

check("somebody switched off counts for nothing", () => {
  const people = [
    ...packed("A", 3),
    referee("ghost", { court: "A", excluded: true, rank: { grade: "8-dan" } }),
  ];
  const [a] = courtBalance(people, ["A"]).courts;
  assert.equal(a.count, 3);
  assert.equal(a.seniors, 0, "an excluded 8 Dan is not on the court");
});

check("mean and top rank describe the court", () => {
  const people = [
    referee("x", { court: "A", rank: { grade: "4-dan" } }),
    referee("y", { court: "A", rank: { grade: "6-dan" } }),
  ];
  const [a] = courtBalance(people, ["A"]).courts;
  assert.equal(a.meanRank, 5);
  assert.equal(a.topRank, 6);
  assert.equal(a.seniors, 1);
});

check("a referee is away when their court is not one they compete on", () => {
  const competing = { one: ["A"], two: ["B", "C"], three: [] };
  assert.equal(courtFit({ id: "one", court: "A" }, competing), "own");
  assert.equal(courtFit({ id: "one", court: "C" }, competing), "away");
  assert.equal(courtFit({ id: "two", court: "C" }, competing), "own", "either of their courts");
  assert.equal(
    courtFit({ id: "three", court: "A" }, competing),
    "elsewhere",
    "not competing at all is not being away from anything"
  );
  assert.equal(courtFit({ id: "one" }, competing), "unplaced");
  assert.equal(courtFit({ id: "nobody", court: "A" }, competing), "elsewhere", "unknown id");
});

check("the away list is who the board marks, and excludes the excluded", () => {
  const people = [
    referee("own", { court: "A" }),
    referee("away", { court: "B" }),
    referee("bench", {}),
    referee("off", { court: "B", excluded: true }),
    referee("spectator", { court: "D" }),
  ];
  const competing = { own: ["A"], away: ["A"], bench: ["A"], off: ["A"], spectator: [] };
  assert.deepEqual(
    awayFromTheirCourt(people, competing).map((s) => s.id),
    ["away"],
    "only somebody placed on a court they do not compete on"
  );
});

check("the first pass leaves as few people away as the courts allow", () => {
  // The property that ties the badge to the button: everybody `autoAssignCourts`
  // could put on their own court is on it, so anybody the board marks as away
  // was a compromise the coverage rule forced, not an oversight.
  const people = ["a", "b", "c", "d", "e", "f"].map((id) => referee(id));
  const competing = { a: ["A"], b: ["A"], c: ["A"], d: ["A"], e: ["A"], f: ["A"] };
  const assigned = autoAssignCourts(people, COURTS, competing);
  const away = awayFromTheirCourt(assigned, competing);
  assert.equal(away.length, 3, "three stay on A, the rest cover the courts that cannot run");
  assert.ok(
    assigned.every((s) => s.court),
    "and everybody still has a court"
  );
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-shinpan: ${passed} checks passed`);
