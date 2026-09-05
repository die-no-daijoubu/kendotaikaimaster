/**
 * Who fights in which position.
 *
 *   npm run verify:lineups
 *
 * The governing requirement is not a feature, it is an absence: **every screen
 * must be complete and correct with no names entered at all.** The organizer
 * asked for the transcription and in the same breath said not to require it,
 * because a court table on a Sunday may simply be too busy. So most of what
 * follows asserts what happens when nobody has done anything.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import {
  applyAssignment,
  assignmentProblem,
  boutRowLabel,
  lineupFilled,
  lineupIsEmpty,
  lineupSlots,
  positionsFor,
} from "@/lib/lineups";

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

const ADULT = { kind: "team", teamSize: 5 };
const YOUTH = { kind: "team", teamSize: 3 };
const INDIVIDUAL = { kind: "individual" };

const fighter = (id, name, position) => ({
  registrationId: id,
  name,
  ...(position ? { position } : {}),
});

const ROSTER = [
  fighter("a", "Aya Abe"),
  fighter("b", "Ken Inoue"),
  fighter("c", "Sho Ota"),
  fighter("d", "Jun Sato"),
  fighter("e", "Yuki Watanabe"),
];

// ── Positions come from the division, not from this file ────────────────────

check("an adult team fights five positions, a youth team three", () => {
  assert.deepEqual(positionsFor(ADULT), ["Senpo", "Jiho", "Chuken", "Fukusho", "Taisho"]);
  // The middle three of the five, which is what the sheets print. Taking
  // the first three would put Jiho on the sheet and leave Taisho off, and
  // Taisho is the anchor.
  assert.deepEqual(positionsFor(YOUTH), ["Senpo", "Chuken", "Taisho"]);
});

check("an individual division has no positions at all", () => {
  assert.deepEqual(positionsFor(INDIVIDUAL), []);
});

// ── Nobody named: the normal case ───────────────────────────────────────────

check("an unnamed lineup still has every seat", () => {
  // The whole of the fallback. Five bouts are fought whether or not anybody
  // typed a name, and a sheet with three rows has lost two of them.
  const slots = lineupSlots(ADULT, ROSTER);
  assert.equal(slots.length, 5);
  assert.equal(lineupIsEmpty(slots), true);
  assert.equal(lineupFilled(slots), 0);
});

check("an unnamed seat prints its position and nothing else", () => {
  const slots = lineupSlots(ADULT, ROSTER);
  assert.deepEqual(slots.map(boutRowLabel), [
    "Senpo",
    "Jiho",
    "Chuken",
    "Fukusho",
    "Taisho",
  ]);
});

check("an empty roster is not an error", () => {
  // A team whose members could not be read still fights five bouts.
  const slots = lineupSlots(ADULT, []);
  assert.equal(slots.length, 5);
  assert.equal(lineupIsEmpty(slots), true);
});

// ── Partly named: also normal ───────────────────────────────────────────────

check("two names and three blanks is a legitimate state", () => {
  // Somebody typed two names and got called away. Not a validation failure —
  // the sheet renders two names and three position labels.
  const roster = [fighter("a", "Aya Abe", "Senpo"), fighter("b", "Ken Inoue", "Taisho")];
  const slots = lineupSlots(ADULT, roster);
  assert.equal(lineupFilled(slots), 2);
  assert.equal(lineupIsEmpty(slots), false);
  assert.deepEqual(slots.map(boutRowLabel), [
    "Senpo · Aya Abe",
    "Jiho",
    "Chuken",
    "Fukusho",
    "Taisho · Ken Inoue",
  ]);
});

check("the position is always printed, never the name alone", () => {
  // The sheet is keyed by position, the hall calls positions, and somebody
  // comparing a screen to a paper bracket is looking for one.
  const slots = lineupSlots(YOUTH, [fighter("a", "Aya Abe", "Chuken")]);
  for (const slot of slots) assert.match(boutRowLabel(slot), /Senpo|Chuken|Taisho/);
  assert.equal(boutRowLabel(slots[1]), "Chuken · Aya Abe");
});

check("a position the division does not fight is ignored, not rendered", () => {
  // A youth team carrying a stale `Jiho` from a five-person planner draft.
  const roster = [fighter("a", "Aya Abe", "Jiho"), fighter("b", "Ken Inoue", "Senpo")];
  const slots = lineupSlots(YOUTH, roster);
  assert.deepEqual(slots.map((s) => s.position), ["Senpo", "Chuken", "Taisho"]);
  assert.equal(lineupFilled(slots), 1);
});

// ── What may be saved ───────────────────────────────────────────────────────

const problem = (assignments, over = {}) =>
  assignmentProblem({ division: ADULT, roster: ROSTER, assignments, ...over });

check("a straightforward lineup saves", () => {
  assert.equal(problem({ Senpo: "a", Jiho: "b", Chuken: "c", Fukusho: "d", Taisho: "e" }), null);
});

check("a partial lineup saves", () => {
  assert.equal(problem({ Senpo: "a" }), null);
});

check("an empty lineup saves — clearing is a real action", () => {
  assert.equal(problem({}), null);
  assert.equal(problem({ Senpo: undefined, Jiho: "" }), null);
});

check("nobody may fight two positions", () => {
  // The mistake a court table typing from paper actually makes.
  const said = problem({ Senpo: "a", Chuken: "a" });
  assert.match(said, /Aya Abe/);
  assert.match(said, /Senpo/);
  assert.match(said, /Chuken/);
});

check("somebody not on the team may not be named", () => {
  assert.match(problem({ Senpo: "zzz" }), /not on this team/);
});

check("a position from another division may not be named", () => {
  assert.match(
    assignmentProblem({ division: YOUTH, roster: ROSTER, assignments: { Jiho: "a" } }),
    /not a position/
  );
});

check("an individual division refuses the whole idea", () => {
  assert.match(
    assignmentProblem({ division: INDIVIDUAL, roster: ROSTER, assignments: { Senpo: "a" } }),
    /does not fight in positions/
  );
});

// ── Applying it ─────────────────────────────────────────────────────────────

check("applying a lineup keeps everybody on the team", () => {
  // Members are membership; positions are an ordering over them. Assigning
  // three of five must not drop the other two off the team.
  const members = applyAssignment(ROSTER, { Senpo: "a", Chuken: "c" });
  assert.equal(members.length, 5);
  assert.deepEqual(
    members.map((m) => m.position ?? "-"),
    ["Senpo", "-", "Chuken", "-", "-"]
  );
});

check("a lineup replaces the previous one rather than accumulating", () => {
  // The state that would otherwise leave somebody holding Chuken from an hour
  // ago while the new Chuken is also stored — a sheet claiming two Chukens.
  const before = [fighter("a", "Aya Abe", "Chuken"), fighter("b", "Ken Inoue")];
  const members = applyAssignment(before, { Chuken: "b" });
  assert.deepEqual(
    members.map((m) => [m.registrationId, m.position ?? "-"]),
    [
      ["a", "-"],
      ["b", "Chuken"],
    ]
  );
});

check("clearing every seat leaves the team intact and unnamed", () => {
  const before = ROSTER.map((f, i) => ({ ...f, position: positionsFor(ADULT)[i] }));
  const members = applyAssignment(before, {});
  assert.equal(members.length, 5);
  assert.equal(
    members.every((m) => m.position === undefined),
    true
  );
  // And the sheet goes back to bare positions, which is where it started.
  assert.equal(lineupIsEmpty(lineupSlots(ADULT, members.map((m) => ({ ...m, name: "x" })))), true);
});

// ── What the draw does and does not read ───────────────────────────────────
//
// The planner tells a dojo rep that the *order* they set does not affect the
// draw. That sentence has been wrong twice, once by claiming the organizers do
// not hold the data and once by claiming bracket generation ignores `members` —
// which it does not; it seeds a team on its strongest member's grade.
//
// So the surviving half is pinned here rather than trusted. This is a source
// check rather than a behavioural one, which is unusual in this file and is the
// point: what it guards is a promise made to somebody about fairness, and the
// way it would break is a future edit reading `position` in a draw.

check("no bracket code reads TeamMember.position", () => {
  // Enumerated rather than listed by filename. `src/lib/brackets.ts` was split
  // into `src/lib/brackets/` and this check went looking for a
  // file that no longer existed — it threw, which is the right failure, but a
  // narrower assertion would have quietly stopped covering the code it names.
  const roots = [
    ...readdirSync("src/lib/brackets").map((f) => `src/lib/brackets/${f}`),
    "src/lib/brackets-admin.ts",
    "src/lib/prior-placings.ts",
  ].filter((f) => f.endsWith(".ts"));

  for (const file of roots) {
    const source = readFileSync(file, "utf8");
    // `position` appears in these files in unrelated senses (a seat's index in
    // an array). What must never appear is a read of a *member's* position.
    assert.doesNotMatch(
      source,
      /member\s*\.\s*position|\.members[\s\S]{0,120}position/,
      `${file} appears to read a team member's position — the planner promises the order does not affect the draw`
    );
  }
});

check("a team's seed comes from its club, not from who is on it", () => {
  // 2026-08-24. Team seeding was the strongest member's grade; it is now the
  // club's prior placing and then the letter, and nothing else. This is what
  // makes the planner's promise true again — and it is the exact line that
  // would come back if somebody decided empty teams "should" seed by grade.
  const source = readFileSync("src/lib/brackets-admin.ts", "utf8");
  // Grades *are* read — a team's seed is its club's assumed strength. What must
  // not come back is seeding an own-dojo team off the people standing on it:
  // that is what `assumedById` replaced, and it is keyed by club.
  assert.match(source, /assumedTeamStrengths/);
  assert.match(source, /gradesByDojo/);
});

check("an empty team still carries its club into the draw", () => {
  // `dojoIds` is derived from membership, so a team created by a roster
  // confirmation has none. Without the `ownerDojoId` fallback the draw cannot
  // keep two of one club's teams apart, which is the one job team separation
  // has.
  const source = readFileSync("src/lib/brackets-admin.ts", "utf8");
  assert.match(source, /ownerDojoId/);
});

check("the promise the planner makes is the narrow one", () => {
  // If somebody rewrites this copy back to "who is on them", the assertion
  // fails and they find out why here rather than from a dojo rep.
  const page = readFileSync("src/app/dojo/roster/team-planner-view.tsx", "utf8");
  // Both halves, as the page now states them: neither membership nor order
  // reaches the draw. Each is separately checked above against the source that
  // would make it false.
  assert.match(page, /Who you put on each team does not affect/i);
  assert.match(page, /neither does the order you set/i);
  // And it must not have crept back to claiming nothing at all reaches the
  // draw: a club's overall strength and its last result both do.
  assert.doesNotMatch(page, /nothing here (?:affects|reaches) the draw/i);
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-lineups: ${passed} checks passed`);
