/**
 * Checks what a dojo rep may do to a team.
 *
 *   npm run verify:dojo-teams
 *
 * Three things are worth the file, and the second is the reason it exists at
 * all:
 *
 * 1. **Ownership**, which is the security question. `repOwnsTeam` is what
 *    decides whether a rep may rename, fill or delete a team, and it is asked
 *    once on the read side to draw the buttons and again on the server before
 *    every write. An empty team is the case that is easy to get wrong — nobody
 *    is standing on it, so `dojoIds` cannot answer, and "belongs to whoever is
 *    asking" would be a delete button on the organizers' empty teams.
 *
 * 2. **One cap, in one place.** Three separate pieces of work all enforce five
 *    for adults and three for youth, and three implementations of a cap is three
 *    chances to disagree. The assertions here go through `teamCap` on purpose
 *    rather than restating 5 and 3, so that a change to the rule fails
 *    `verify:divisions` and nothing else — this file would still pass, which is
 *    the point of having one predicate.
 *
 * 3. **The stale-board refusal still works when the second writer is a rep.**
 *    `/admin/teams` rewrites the whole board and deletes what it was not sent,
 * so made it refuse a board that has moved underneath it. A rep on
 *    a phone is now one of the things that can move it, and the assertions at
 *    the bottom are the proof that `boardDrift` sees a rep's create, rename and
 *    delete rather than letting an organizer's Save silently undo them.
 */
import assert from "node:assert/strict";

import { ADULT_TEAM_CAP, YOUTH_TEAM_CAP, teamCap, youthTeamBand } from "@/lib/divisions";
import {
  MAX_TEAM_NAME,
  fullTeamMessage,
  newTeamProblem,
  repOwnsTeam,
  teamNameProblem,
  ADULT_TEAM_MIN,
  YOUTH_TEAM_MIN,
  teamMin,
  teamRange,
  planTeamDivision,
  unresolvedTeamDivisions,
  nearlyATeam,
  describeTeamProblem,
  teamProblemSentence,
  teamCountOptions,
  reconcileTeamCount,
} from "@/lib/dojo-teams";
import { parseTeamChoice } from "@/lib/dojo-access";
import { suggestTeamName } from "@/lib/team-name";
import { boardDrift, hasDrifted } from "@/lib/team-version";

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

const adult = { teamSize: undefined, eligibility: { ageMin: 18 } };
const juniorYouth = { eligibility: { ageMax: 12 } };
const seniorYouth = { eligibility: { ageMax: 17 } };

// ── Who owns a team ─────────────────────────────────────────────────────────

check("a team of only this dojo's people is theirs", () => {
  assert.equal(repOwnsTeam({ dojoIds: ["akc"] }, "akc"), true);
});

check("a team with another club on it is not", () => {
  assert.equal(repOwnsTeam({ dojoIds: ["akc", "bay"] }, "akc"), false);
  // The composite case is the one that matters: a bracket is full of these
  // and a rep can see only their own half of one.
  assert.equal(repOwnsTeam({ dojoIds: ["bay", "akc"] }, "bay"), false);
});

check("another club's team is not", () => {
  assert.equal(repOwnsTeam({ dojoIds: ["bay"] }, "akc"), false);
});

check("an empty team belongs to whoever created it, not to whoever is asking", () => {
  assert.equal(repOwnsTeam({ dojoIds: [], ownerDojoId: "akc" }, "akc"), true);
  assert.equal(repOwnsTeam({ dojoIds: [], ownerDojoId: "bay" }, "akc"), false);
  // An organizer's empty team on `/admin/teams` carries no owner at all.
  assert.equal(repOwnsTeam({ dojoIds: [] }, "akc"), false);
  assert.equal(repOwnsTeam({}, "akc"), false);
});

check("membership outranks the owner stamp once somebody stands on the team", () => {
  // An organizer topping a rep-made team up with one person from another club
  // makes it composite, and it stops being the rep's however it started.
  assert.equal(repOwnsTeam({ dojoIds: ["akc", "clk"], ownerDojoId: "akc" }, "akc"), false);
});

check("no dojo id, no ownership", () => {
  assert.equal(repOwnsTeam({ dojoIds: [], ownerDojoId: "" }, ""), false);
  assert.equal(repOwnsTeam({ dojoIds: ["akc"] }, ""), false);
});

// ── Naming ──────────────────────────────────────────────────────────────────

check("a team needs a name", () => {
  assert.equal(teamNameProblem("", []), "Give the team a name.");
  assert.equal(teamNameProblem("   ", []), "Give the team a name.");
  assert.equal(teamNameProblem(null, []), "Give the team a name.");
  assert.equal(teamNameProblem(42, []), "Give the team a name.");
});

check("a name that is already in the division is refused", () => {
  assert.match(teamNameProblem("AKC A", ["AKC A"]), /already the name/);
  // Same team to everyone but a computer — the normalization `suggestTeamName`
  // uses, so a rep cannot type a name the suggester still considers free.
  assert.match(teamNameProblem("  akc   a ", ["AKC A"]), /already the name/);
});

check("a name free in the division is allowed", () => {
  assert.equal(teamNameProblem("AKC B", ["AKC A"]), null);
  assert.equal(teamNameProblem("Eastern Combined", ["AKC A", "Mixed A"]), null);
});

check("a name longer than the limit is refused", () => {
  assert.equal(teamNameProblem("x".repeat(MAX_TEAM_NAME), []), null);
  assert.match(teamNameProblem("x".repeat(MAX_TEAM_NAME + 1), []), /characters or fewer/);
});

check("the suggested name is the one the rep is offered, and it is free", () => {
  // What `createDojoTeam` does: this club's abbreviation, every name already in
  // the division. Pressing the button twice gives A then B.
  const first = suggestTeamName(["AKC"], []);
  assert.equal(first, "AKC A");
  assert.equal(teamNameProblem(first, []), null);

  const second = suggestTeamName(["AKC"], [first]);
  assert.equal(second, "AKC B");
  assert.equal(teamNameProblem(second, [first]), null);
});

check("a suggestion never collides with another club's team", () => {
  const name = suggestTeamName(["AKC"], ["AKC A", "BAY A", "Mixed A"]);
  assert.equal(name, "AKC B");
  assert.equal(teamNameProblem(name, ["AKC A", "BAY A", "Mixed A"]), null);
});

// ── One empty team at a time ────────────────────────────────────────────────

check("a second empty team is refused, and says which one to fill", () => {
  const problem = newTeamProblem([
    { name: "AKC A", memberCount: 5 },
    { name: "AKC B", memberCount: 0 },
  ]);
  assert.match(problem, /AKC B/);
});

check("another team is allowed once every existing one has somebody on it", () => {
  assert.equal(newTeamProblem([]), null);
  assert.equal(newTeamProblem([{ name: "AKC A", memberCount: 5 }]), null);
  assert.equal(
    newTeamProblem([
      { name: "AKC A", memberCount: 5 },
      { name: "AKC B", memberCount: 1 },
    ]),
    null
  );
});

// ── One cap, said the same way everywhere ───────────────────────────────────

check("the full-team message carries the division's own cap", () => {
  assert.match(fullTeamMessage("AKC A", adult), new RegExp(`${ADULT_TEAM_CAP} is the limit`));
  assert.match(fullTeamMessage("AKC A", adult), /an adult team/);
  assert.match(fullTeamMessage("AKC Jr", juniorYouth), new RegExp(`${YOUTH_TEAM_CAP} is the limit`));
  assert.match(fullTeamMessage("AKC Jr", juniorYouth), /a youth team/);
  assert.match(fullTeamMessage("AKC Sr", seniorYouth), /a youth team/);
});

check("an organizer's explicit team size wins over the fallback rule, in the message too", () => {
  const capped = { teamSize: 4, eligibility: { ageMin: 18 } };
  assert.equal(teamCap(capped), 4);
  assert.match(fullTeamMessage("AKC A", capped), /4 is the limit/);
});

check("the message never states a number of its own", () => {
  // The regression this guards: somebody hardcoding 5 here, so the portal and
  // `/admin/teams` refuse a sixth person with different arithmetic.
  for (const division of [adult, juniorYouth, seniorYouth, { teamSize: 7 }]) {
    assert.match(fullTeamMessage("T", division), new RegExp(`${teamCap(division)} is the limit`));
  }
});

check("the youth band a rep sees is the division's, not the team's name", () => {
  assert.equal(youthTeamBand(juniorYouth), "Junior");
  assert.equal(youthTeamBand(seniorYouth), "Senior");
  assert.equal(youthTeamBand(adult), null);
});

// ── The dropdown still only sends four shapes ───────────────────────────────

check("creating a team does not widen what the team control accepts", () => {
  // `parseTeamChoice` is the parser on a public POST endpoint. added
  // teams a rep can make; it must not have added a fifth shape of input.
  assert.deepEqual(parseTeamChoice("team:abc"), { kind: "team", teamId: "abc" });
  assert.deepEqual(parseTeamChoice("own-dojo"), { kind: "preference", preference: "own-dojo" });
  assert.equal(parseTeamChoice("team:"), null);
  assert.equal(parseTeamChoice("teams/abc"), null);
  assert.equal(parseTeamChoice("team:a/b"), null);
  assert.equal(parseTeamChoice("delete"), null);
});

// ── The admin board still refuses a board a rep moved ───────────────────────

const opened = [
  { id: "t1", updatedAt: "2026-08-11T10:00:00.000Z" },
  { id: "t2", updatedAt: "2026-08-11T10:00:00.000Z" },
];

check("a team a rep created is drift the organizer's board refuses", () => {
  const live = [...opened, { id: "t3", updatedAt: "2026-08-11T10:05:00.000Z" }];
  const drift = boardDrift(opened, live);
  assert.deepEqual(drift.added, ["t3"]);
  assert.equal(hasDrifted(drift), true);
});

check("a team a rep renamed is drift", () => {
  const live = [{ ...opened[0], updatedAt: "2026-08-11T10:05:00.000Z" }, opened[1]];
  const drift = boardDrift(opened, live);
  assert.deepEqual(drift.changed, ["t1"]);
  assert.equal(hasDrifted(drift), true);
});

check("a team a rep deleted is drift", () => {
  const drift = boardDrift(opened, [opened[0]]);
  assert.deepEqual(drift.removed, ["t2"]);
  assert.equal(hasDrifted(drift), true);
});

check("a rep drawing several teams at once is drift, once", () => {
  const live = [
    ...opened,
    { id: "t3", updatedAt: "2026-08-11T10:05:00.000Z" },
    { id: "t4", updatedAt: "2026-08-11T10:05:00.000Z" },
  ];
  const drift = boardDrift(opened, live);
  assert.deepEqual(drift.added, ["t3", "t4"]);
});

check("a board nobody touched is not drift", () => {
  assert.equal(hasDrifted(boardDrift(opened, opened)), false);
});

// ── How many teams a dojo is entering ───────────────────────────────────────
//
// Stated as a range rather than a number, which is what keeps the screen quiet:
// most rosters have exactly one possible answer and are never asked. The cases
// worth asserting are the three that are not obvious — a short team that is
// still legal, a count too small to field anything, and a count that genuinely
// has two answers.

const ADULT = { cap: 5, min: 3 };
const YOUTH = { cap: 3, min: 2 };
const range = (n, { cap, min }) => teamRange(n, cap, min);

check("nobody wanting a dojo team is settled, not a problem", () => {
  const r = range(0, ADULT);
  assert.deepEqual([r.fewest, r.most, r.feasible, r.determined], [0, 0, true, true]);
});

check("a full team, and a short one that is still legal", () => {
  // 4 of 5 is allowed — the floor is 3, not the cap.
  assert.deepEqual([range(5, ADULT).fewest, range(5, ADULT).most], [1, 1]);
  assert.deepEqual([range(4, ADULT).fewest, range(4, ADULT).most], [1, 1]);
  assert.equal(range(4, ADULT).determined, true);
});

check("seven adults is two teams and cannot be one", () => {
  // The organizer's worked case. 4+3, never 5+2 — a 2 is not a team.
  const r = range(7, ADULT);
  assert.deepEqual([r.fewest, r.most], [2, 2]);
  assert.equal(r.determined, true);
});

check("two adults cannot field anything", () => {
  const r = range(2, ADULT);
  assert.equal(r.feasible, false);
});

check("an exact multiple of the cap is not a question", () => {
  // An organizer's worked example. Thirty spans six teams to ten by the raw
  // arithmetic, and asking a club that plainly wants six fives to choose
  // between five answers is the kind of prompt that teaches people to distrust
  // a screen.
  const thirty = range(30, ADULT);
  assert.deepEqual([thirty.fewest, thirty.most], [6, 6]);
  assert.equal(thirty.determined, true);

  // The cases this also settles, which were ambiguous before it.
  assert.equal(range(10, ADULT).fewest, 2);
  assert.equal(range(10, ADULT).determined, true);
  assert.equal(range(15, ADULT).fewest, 3);
  assert.equal(range(15, ADULT).determined, true);

  // Youth counts in threes.
  assert.deepEqual([range(6, YOUTH).fewest, range(6, YOUTH).determined], [2, true]);
  assert.deepEqual([range(9, YOUTH).fewest, range(9, YOUTH).determined], [3, true]);
});

check("nine adults is still a real question", () => {
  // 5+4 or 3+3+3. Both legal, and the difference is the dojo's to state.
  const r = range(9, ADULT);
  assert.deepEqual([r.fewest, r.most], [2, 3]);
  assert.equal(r.determined, false);
});

check("youth counts on three and two, not five and three", () => {
  assert.equal(range(3, YOUTH).fewest, 1);
  assert.deepEqual([range(4, YOUTH).fewest, range(4, YOUTH).most], [2, 2]);
  assert.equal(range(1, YOUTH).feasible, false);
});

check("the floor comes from the division, and never exceeds its cap", () => {
  // Restated through the predicates rather than as 3 and 2, so a change to the
  // rule fails in one place. A `teamSize` of 2 must not produce a floor of 3,
  // which would refuse every possible answer.
  const adultDivision = { eligibility: {} };
  const youthDivision = { eligibility: { ageMax: 17 } };
  assert.equal(teamMin(adultDivision), ADULT_TEAM_MIN);
  assert.equal(teamMin(youthDivision), YOUTH_TEAM_MIN);
  assert.equal(teamMin({ teamSize: 2, eligibility: {} }), 2);
  assert.ok(teamMin({ teamSize: 2, eligibility: {} }) <= teamCap({ teamSize: 2, eligibility: {} }));
});

// ── The plan, and what blocks Confirm ───────────────────────────────────────

const plan = (over) =>
  planTeamDivision({
    divisionId: "teams",
    divisionName: "Men's Teams",
    cap: 5,
    min: 3,
    entered: 0,
    onDojoTeams: 0,
    lookingForOpen: 0,
    ...over,
  });

check("a settled division reports how many teams it comes to", () => {
  assert.deepEqual(
    [plan({ entered: 7, onDojoTeams: 7 }).resolved, plan({ entered: 7, onDojoTeams: 7 }).teams],
    [true, 2]
  );
});

check("a multiple of the cap settles even where the floor would allow more", () => {
  // 30 could legally be ten teams of three. It is six, and nobody is asked.
  const p = plan({ entered: 30, onDojoTeams: 30 });
  assert.equal(p.resolved, true);
  assert.equal(p.teams, 6);
  assert.equal(p.problem, undefined);
});

check("everybody on the open list settles it without a team", () => {
  const p = plan({ entered: 4, onDojoTeams: 0, lookingForOpen: 4 });
  assert.equal(p.resolved, true);
  assert.equal(p.teams, 0);
});

check("somebody on a composite is outside the arithmetic entirely", () => {
  // The dead-end that 19 of the sample's 41 dojo/division blocks are in. A club with
  // one person, already placed by the organizers on a composite, was told it
  // could not field a team — and offered two fixes it could not take, because
  // there was nobody to add and the person's control is locked.
  const p = plan({ entered: 1, onDojoTeams: 0, onSharedTeam: 1 });
  assert.equal(p.resolved, true);
  assert.equal(p.teams, 0);
  assert.equal(p.problem, undefined);
});

check("a composite member does not drag a real team below the floor", () => {
  const p = plan({ entered: 5, onDojoTeams: 4, onSharedTeam: 1 });
  assert.equal(p.resolved, true);
  assert.equal(p.teams, 1);
});

check("too few to field a team blocks, and says how many short", () => {
  const p = plan({ entered: 2, onDojoTeams: 2 });
  assert.equal(p.resolved, false);
  assert.equal(p.problem.kind, "too-few");
  assert.equal(p.problem.short, 1);
});

check("an undecided division blocks and carries both answers", () => {
  const p = plan({ entered: 9, onDojoTeams: 9 });
  assert.equal(p.resolved, false);
  assert.equal(p.problem.kind, "undecided");
  // The screen cannot offer a way out without these, and a block with no way
  // out is worse than the ambiguity.
  assert.deepEqual([p.problem.fewest, p.problem.most], [2, 3]);
});

check("declaring one of the answers settles it", () => {
  const p = plan({ entered: 9, onDojoTeams: 9, declared: 3 });
  assert.equal(p.resolved, true);
  assert.equal(p.teams, 3);
});

check("an answer that stopped working is told apart from never answering", () => {
  // Said 4 teams when twelve people wanted one; three have since left. Nine can
  // only be 2 or 3, so the stored 4 no longer means anything — and that is not
  // the same sentence as "you have not told us", so not the same problem kind.
  const p = plan({ entered: 12, onDojoTeams: 9, declared: 4 });
  assert.equal(p.resolved, false);
  assert.equal(p.problem.kind, "stale");
  assert.equal(p.problem.declared, 4);
  assert.deepEqual([p.problem.fewest, p.problem.most], [2, 3]);
});

check("a stale declaration cannot override arithmetic with one answer", () => {
  // Seven adults is two teams whatever anybody declared earlier. A stored 3
  // from when there were nine must not resurface as the answer.
  const p = plan({ entered: 7, onDojoTeams: 7, declared: 3 });
  assert.equal(p.teams, 2);
});

check("unresolvedTeamDivisions is what stands between a rep and Confirm", () => {
  const blocked = [
    plan({ entered: 7, onDojoTeams: 7 }),
    plan({ entered: 2, onDojoTeams: 2 }),
    plan({ entered: 9, onDojoTeams: 9 }),
  ];
  assert.deepEqual(
    unresolvedTeamDivisions(blocked).map((p) => p.problem.kind),
    ["too-few", "undecided"]
  );
  assert.equal(unresolvedTeamDivisions([plan({ entered: 5, onDojoTeams: 5 })]).length, 0);
});

// ── What the rep is told ────────────────────────────────────────────────────
//
// Two shapes of the same fault, because two callers have different context. The
// panel prints the division as a heading and would otherwise read "Teams:
// Teams: 9 people…" — which is exactly how it read the first time it was on a
// screen.

check("the sentence carries no division name, and the full form does", () => {
  const p = plan({ entered: 9, onDojoTeams: 9 });
  assert.ok(!teamProblemSentence(p).includes("Men's Teams"));
  assert.ok(describeTeamProblem(p).startsWith("Men's Teams: "));
  assert.ok(describeTeamProblem(p).endsWith(teamProblemSentence(p)));
});

check("a resolved division has nothing to say", () => {
  assert.equal(teamProblemSentence(plan({ entered: 5, onDojoTeams: 5 })), "");
  assert.equal(describeTeamProblem(plan({ entered: 5, onDojoTeams: 5 })), "");
});

check("every problem names a number the rep can act on", () => {
  // The gate is a hard block, so a message that does not say what to do is a
  // rep emailing the organizers — the outcome the block exists to prevent.
  for (const p of [
    plan({ entered: 2, onDojoTeams: 2 }),
    plan({ entered: 9, onDojoTeams: 9 }),
    plan({ entered: 12, onDojoTeams: 9, declared: 4 }),
  ]) {
    const said = teamProblemSentence(p);
    assert.match(said, /\d/, `no number in: ${said}`);
    assert.ok(said.length > 40, `too terse to act on: ${said}`);
  }
});

check("the choices offered are exactly the legal ones", () => {
  assert.deepEqual(teamCountOptions(plan({ entered: 9, onDojoTeams: 9 })), [2, 3]);
  assert.deepEqual(teamCountOptions(plan({ entered: 7, onDojoTeams: 7 })), [2]);
  // Below the floor there is no number of teams that helps, so the screen must
  // offer none and point at the rows instead.
  assert.deepEqual(teamCountOptions(plan({ entered: 2, onDojoTeams: 2 })), []);
});

// ── Making the declared count real ─────────────────────────────────────────
//
// The gate collected a number and nothing created a team from it, so a dojo
// could declare three and leave the draw with nothing to draw. These are the
// cases where getting it wrong destroys work rather than merely failing.

const team = (id, memberCount) => ({ id, memberCount });

check("a dojo with no teams gets the number it declared", () => {
  assert.deepEqual(reconcileTeamCount({ want: 3, existing: [] }), {
    create: 3,
    deleteIds: [],
    keptWithMembers: [],
  });
});

check("a dojo that already built some gets only the difference", () => {
  const r = reconcileTeamCount({ want: 3, existing: [team("a", 5), team("b", 4)] });
  assert.equal(r.create, 1);
  assert.deepEqual(r.deleteIds, []);
});

check("confirming twice creates nothing the second time", () => {
  // Re-confirming is exactly what the Changes view tells a rep to do, so this
  // is the ordinary path and not an edge case.
  const r = reconcileTeamCount({ want: 2, existing: [team("a", 0), team("b", 0)] });
  assert.deepEqual([r.create, r.deleteIds, r.keptWithMembers], [0, [], []]);
});

check("a spare empty team is removed when the count drops", () => {
  const r = reconcileTeamCount({ want: 1, existing: [team("a", 5), team("b", 0)] });
  assert.deepEqual(r.deleteIds, ["b"]);
  assert.equal(r.create, 0);
});

check("a team somebody is on is NEVER deleted by a confirmation", () => {
  // The one that would cost somebody their evening. A rep who confirms after
  // moving people to the open list must not have a built team removed.
  const r = reconcileTeamCount({ want: 1, existing: [team("a", 5), team("b", 3)] });
  assert.deepEqual(r.deleteIds, []);
  assert.equal(r.keptWithMembers.length, 1);
});

check("empties go before anybody's team is even considered", () => {
  const r = reconcileTeamCount({ want: 1, existing: [team("a", 4), team("b", 0), team("c", 0)] });
  assert.deepEqual(r.deleteIds.sort(), ["b", "c"]);
  assert.deepEqual(r.keptWithMembers, []);
});

check("entering no teams clears the empty ones and keeps the rest", () => {
  const r = reconcileTeamCount({ want: 0, existing: [team("a", 0), team("b", 2)] });
  assert.deepEqual(r.deleteIds, ["a"]);
  assert.deepEqual(r.keptWithMembers, ["b"]);
});

check("a settled plan's number is what gets reconciled", () => {
  // Ties the two halves together: whatever `planTeamDivision` decided, whether
  // derived or declared, is the number teams are created to.
  const p = plan({ entered: 30, onDojoTeams: 30 });
  const r = reconcileTeamCount({ want: p.teams, existing: [] });
  assert.equal(r.create, 6);
});

// ── Nearly a team ───────────────────────────────────────────────────────────

check("three or four on the open list is worth asking about", () => {
  assert.deepEqual(nearlyATeam(plan({ entered: 4, lookingForOpen: 4 })), { short: 1 });
  assert.deepEqual(nearlyATeam(plan({ entered: 3, lookingForOpen: 3 })), { short: 2 });
});

check("one or two on the open list is an ordinary entry and says nothing", () => {
  assert.equal(nearlyATeam(plan({ entered: 1, lookingForOpen: 1 })), null);
  assert.equal(nearlyATeam(plan({ entered: 2, lookingForOpen: 2 })), null);
});

check("a full team's worth on the open list is not 'nearly' anything", () => {
  assert.equal(nearlyATeam(plan({ entered: 5, lookingForOpen: 5 })), null);
});

check("and it never blocks confirming", () => {
  const p = plan({ entered: 4, onDojoTeams: 0, lookingForOpen: 4 });
  assert.ok(nearlyATeam(p));
  assert.equal(p.resolved, true);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-dojo-teams: ${passed} checks passed`);
