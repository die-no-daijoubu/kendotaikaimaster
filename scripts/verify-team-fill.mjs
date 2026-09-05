/**
 * Checks the team draw, the naming convention, and the stale-board guard.
 *
 *   npm run verify:team-fill
 *
 * The fixture that matters most is `a full Teams tab, in shape` near the
 * bottom. Everything else here is a rule stated once; that one is last year's
 * whole adult division, and it is the only check that would notice if the three
 * passes stopped adding up to "everybody is on a full team".
 */
import assert from "node:assert/strict";

import { autoFillDojoTeams, proposeTeams, spareGroups, topUpCandidates } from "@/lib/team-fill";
import { suggestTeamName } from "@/lib/team-name";
import { boardDrift, driftMessage, hasDrifted } from "@/lib/team-version";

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

let seq = 0;
const person = (dojoAbbrev, rank = "3-dan", extra = {}) => ({
  registrationId: `r${(seq += 1)}`,
  name: `${dojoAbbrev}-${seq}`,
  dojoId: dojoAbbrev,
  dojoAbbrev,
  rank,
  lookingForTeam: false,
  status: "confirmed",
  ...extra,
});

const people = (dojoAbbrev, count, extra) =>
  Array.from({ length: count }, () => person(dojoAbbrev, "3-dan", extra));

const asking = (dojoAbbrev, count) => people(dojoAbbrev, count, { lookingForTeam: true });

const division = (entrants, teams = [], teamSize = 5) => ({
  id: "teams",
  name: "Teams",
  teamSize,
  teams,
  entrants,
});

const named = (name, memberIds = []) => ({ name, memberIds });

// ─────────────────────────────────────────────────────────────────────────────
// Complete single-club teams — the behaviour that was already here
// ─────────────────────────────────────────────────────────────────────────────

check("a dojo with exactly a team's worth gets one team", () => {
  const { teams, leftover } = autoFillDojoTeams(division(people("AKC", 5)));
  assert.equal(teams.length, 1);
  assert.equal(teams[0].name, "AKC A");
  assert.equal(teams[0].memberIds.length, 5);
  assert.equal(leftover.length, 0);
});

check("teams are lettered A, B, C in order", () => {
  const { teams } = autoFillDojoTeams(division(people("AKC", 15)));
  assert.deepEqual(teams.map((t) => t.name), ["AKC A", "AKC B", "AKC C"]);
});

check("A gets the strongest five", () => {
  // Grade is a poor predictor of who wins and a good model of what an organizer
  // does unaided. What matters is that A is not simply the first five typed in.
  const weak = people("AKC", 5).map((p) => ({ ...p, rank: "1-dan" }));
  const strong = people("AKC", 5).map((p) => ({ ...p, rank: "5-dan" }));
  const { teams } = autoFillDojoTeams(division([...weak, ...strong]));
  const strongIds = new Set(strong.map((p) => p.registrationId));
  assert.equal(teams[0].name, "AKC A");
  assert.ok(teams[0].memberIds.every((id) => strongIds.has(id)), "the 5 Dan block should be team A");
});

check("a short team is never made", () => {
  // Seven in a five-person division is one team and two leftovers. A five and a
  // three would be a scratch or a handicap, and both are deliberate decisions.
  const { teams, leftover } = autoFillDojoTeams(division(people("CLK", 7)));
  assert.equal(teams.length, 1);
  assert.equal(leftover.length, 1);
  assert.equal(leftover[0].dojoAbbrev, "CLK");
  assert.equal(leftover[0].entrants.length, 2);
});

check("dojos are never mixed by the single-club pass", () => {
  const { teams, leftover } = autoFillDojoTeams(
    division([...people("AKC", 4), ...people("BAY", 4)])
  );
  assert.equal(teams.length, 0);
  assert.deepEqual(
    leftover.map((l) => `${l.dojoAbbrev}:${l.entrants.length}`).sort(),
    ["AKC:4", "BAY:4"]
  );
});

check("anybody already on a team is untouched", () => {
  const settled = person("AKC");
  const rest = people("AKC", 5);
  const existing = named("AKC A", [settled.registrationId]);
  const { teams } = autoFillDojoTeams(division([settled, ...rest], [existing]));
  assert.equal(teams.length, 1);
  assert.ok(!teams[0].memberIds.includes(settled.registrationId), "settled person was re-drawn");
});

check("lettering continues past teams that already exist", () => {
  // Running it twice must not produce a second "AKC A".
  const { teams } = autoFillDojoTeams(division(people("AKC", 5), [named("AKC A")]));
  assert.equal(teams[0].name, "AKC B");
});

check("a composite team's name does not claim a letter", () => {
  // "AKC/BAY" is not AKC's team, so the next AKC team is still A.
  const { teams } = autoFillDojoTeams(division(people("AKC", 5), [named("AKC/BAY")]));
  assert.equal(teams[0].name, "AKC A");
});

check("leftovers are ordered biggest group first", () => {
  const { leftover } = autoFillDojoTeams(
    division([...people("AAA", 1), ...people("BBB", 4), ...people("CCC", 2)])
  );
  assert.deepEqual(leftover.map((l) => l.dojoAbbrev), ["BBB", "CCC", "AAA"]);
});

check("three-person youth teams work the same way", () => {
  const { teams, leftover } = autoFillDojoTeams(division(people("LNW", 7), [], 3));
  assert.deepEqual(teams.map((t) => t.name), ["LNW A", "LNW B"]);
  assert.equal(leftover[0].entrants.length, 1);
});

check("an empty division produces nothing rather than throwing", () => {
  const { teams, leftover } = autoFillDojoTeams(division([]));
  assert.equal(teams.length, 0);
  assert.equal(leftover.length, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// The naming convention, read off a Teams tab
// ─────────────────────────────────────────────────────────────────────────────

check("one club is lettered", () => {
  assert.equal(suggestTeamName(["CLK", "CLK", "CLK", "CLK", "CLK"], []), "CLK A");
  assert.equal(suggestTeamName(["CLK", "CLK"], ["CLK A"]), "CLK B");
});

check("four plus one is <DOJO> Mixed", () => {
  // CVW 4 + FRK (1), OKD 4 + WND (1), ORC 4 + LKS (1) — three of the six.
  assert.equal(suggestTeamName(["CVW", "CVW", "CVW", "CVW", "FRK"], []), "CVW Mixed");
});

check("three plus two is a two-club merge", () => {
  // GLK 3 + MPL (2) is written GLK / MPL, not GLK Mixed. The line is
  // the size of the smaller contribution.
  assert.equal(suggestTeamName(["GLK", "GLK", "GLK", "MPL", "MPL"], []), "GLK / MPL");
  assert.equal(suggestTeamName(["FXG", "FXG", "FXG", "HAR", "HAR"], []), "FXG / HAR");
});

check("the bigger club is named first in a merge", () => {
  assert.equal(suggestTeamName(["MPL", "GLK", "GLK", "MPL", "GLK"], []), "GLK / MPL");
});

check("an even merge breaks the tie alphabetically", () => {
  // Otherwise two organizers looking at the same team are offered two names.
  assert.equal(suggestTeamName(["NGT", "ASH", "NGT", "ASH"], []), "ASH / NGT");
});

check("a club with more than half of three or more clubs keeps its name", () => {
  assert.equal(suggestTeamName(["AKC", "AKC", "AKC", "BAY", "CLK"], []), "AKC Mixed");
});

check("nobody with a claim on the name means it is pooled", () => {
  // A Mixed A of CDK 1, CLK 2, MRD 1, IRO 1. Two of five is not a claim.
  assert.equal(suggestTeamName(["CLK", "CLK", "CDK", "MRD", "IRO"], []), "Mixed A");
  assert.equal(suggestTeamName(["CLK", "CLK", "CDK", "MRD", "IRO"], ["Mixed A"]), "Mixed B");
});

check("an empty team is named for the pool", () => {
  assert.equal(suggestTeamName([], []), "Mixed A");
});

check("a suggestion is always free of the names already in use", () => {
  assert.equal(suggestTeamName(["CVW", "CVW", "CVW", "CVW", "FRK"], ["CVW Mixed"]), "CVW Mixed B");
});

check("names are matched loosely enough to be useful", () => {
  // "  akc   a " and "AKC A" are the same team to everyone but a computer.
  assert.equal(suggestTeamName(["AKC", "AKC"], ["  akc   a "]), "AKC B");
});

// ─────────────────────────────────────────────────────────────────────────────
// Topping a short club up — the gesture the whole screen is for
// ─────────────────────────────────────────────────────────────────────────────

check("four from one club plus one spare becomes a full mixed team", () => {
  const { teams, leftover } = proposeTeams(division([...people("CVW", 4), ...asking("FRK", 1)]));
  assert.equal(teams.length, 1);
  assert.equal(teams[0].kind, "topped-up");
  assert.equal(teams[0].name, "CVW Mixed");
  assert.equal(teams[0].memberIds.length, 5);
  assert.equal(leftover.length, 0);
});

check("three plus two is topped up and named as a merge", () => {
  const { teams } = proposeTeams(division([...people("GLK", 3), ...asking("MPL", 2)]));
  assert.equal(teams.length, 1);
  assert.equal(teams[0].name, "GLK / MPL");
});

check("a club's own full teams are drawn before anybody is lent out", () => {
  // Fourteen CLK and one spare: two CLK teams, and the odd four are what gets
  // topped up — not a CLK player pulled out of team B.
  const { teams } = proposeTeams(division([...people("CLK", 14), ...asking("MRD", 1)]));
  assert.deepEqual(teams.map((t) => t.kind), ["dojo", "dojo", "topped-up"]);
  assert.deepEqual(teams.map((t) => t.name), ["CLK A", "CLK B", "CLK Mixed"]);
});

check("two of five is not a core, so nobody's name is on it", () => {
  // Half rounded up is the line: two of a five-person team does not make it
  // that club's team, which is why the equivalent was called Mixed A.
  const { teams } = proposeTeams(
    division([...asking("CLK", 2), ...asking("CDK", 1), ...asking("MRD", 1), ...asking("IRO", 1)])
  );
  assert.equal(teams.length, 1);
  assert.equal(teams[0].kind, "pooled");
  assert.equal(teams[0].name, "Mixed A");
  assert.equal(teams[0].memberIds.length, 5);
});

check("a core that cannot be filled is left alone rather than run short", () => {
  // The one invariant carried over unchanged: an undersized team is a handicap
  // decision somebody makes on purpose, never a leftover.
  const { teams, leftover } = proposeTeams(division(people("OKD", 4)));
  assert.equal(teams.length, 0);
  assert.deepEqual(leftover.map((l) => `${l.dojoAbbrev}:${l.entrants.length}`), ["OKD:4"]);
});

check("the smallest gaps are filled first when the pool cannot cover everybody", () => {
  // Two cores, one spare. Filling the club that needs one makes a team; filling
  // the club that needs two makes none.
  const { teams, leftover } = proposeTeams(
    division([...people("OKD", 4), ...people("GLK", 3), ...asking("WND", 1)])
  );
  assert.equal(teams.length, 1);
  assert.equal(teams[0].name, "OKD Mixed");
  assert.deepEqual(leftover.map((l) => l.dojoAbbrev), ["GLK"]);
});

check("a gap is filled from one club when one club can fill it", () => {
  // Preferring the club whose spares are exactly the size of the gap keeps the
  // team to two clubs and leaves nobody behind — one year did it four times.
  const { teams } = proposeTeams(
    division([...people("ORC", 4), ...asking("LKS", 1), ...asking("FRK", 3)])
  );
  const topped = teams.find((t) => t.kind === "topped-up");
  assert.equal(topped.name, "ORC Mixed");
  assert.equal(topped.memberIds.length, 5);
});

check("a club's own spare joins its own core before anybody visits", () => {
  const { teams } = proposeTeams(division([...people("BAY", 4), ...asking("BAY", 1), ...asking("MRD", 2)]));
  const first = teams[0];
  assert.equal(first.name, "BAY A", "five BAY people are a BAY team, not a mixed one");
  assert.equal(first.kind, "dojo");
});

check("three-person youth divisions top up from two", () => {
  const { teams } = proposeTeams(division([...people("BAY", 2), ...asking("ORC", 1)], [], 3));
  assert.equal(teams.length, 1);
  assert.equal(teams[0].name, "BAY Mixed");
  assert.equal(teams[0].memberIds.length, 3);
});

check("proposing twice adds only what the first pass could not make", () => {
  const roster = [...people("CVW", 4), ...asking("FRK", 1)];
  const first = proposeTeams(division(roster));
  const second = proposeTeams(
    division(roster, first.teams.map((t) => named(t.name, t.memberIds)))
  );
  assert.equal(second.teams.length, 0, "a second pass re-drew teams that already exist");
});

check("the proposal is the same every time", () => {
  const roster = [...people("AKC", 7), ...people("CVW", 4), ...asking("FRK", 3)];
  const once = JSON.stringify(proposeTeams(division(roster)));
  const twice = JSON.stringify(proposeTeams(division(roster)));
  assert.equal(once, twice);
});

check("a full Teams tab, in shape", () => {
  /**
   * An adult team division at full size, rebuilt from its own numbers.
   *
   * Twenty-two clubs that could field whole teams, nine clubs holding three or
   * four, and a looking-for-a-team list. The answer the organizers reached was
   * that **everybody ends up on a full team** — 152 people in short and whole
   * club teams plus the 13 on the list, and not one person left over. That is
   * the assertion; which club tops up which is judgement the board cannot have
   * and the organizer changes by hand.
   */
  const roster = [
    ...people("AKC", 30), // six full teams
    ...people("CDK", 15),
    ...people("LKS", 15),
    ...people("BAY", 10),
    ...people("CLK", 10),
    ...people("DNM", 5),
    ...people("ELM", 5),
    ...people("HGF", 5),
    ...people("QYB", 5),
    ...people("RVS", 5),
    ...people("VLE", 5),
    // Clubs that brought part of a team. Six of them; three more standing in
    // for the two-club merges (ASH / NGT, FXG / HAR, SUM / THB).
    ...people("CVW", 4),
    ...people("OKD", 4),
    ...people("ORC", 4),
    ...people("WLB", 4),
    ...people("GLK", 3),
    ...people("SUM", 3),
    ...people("ASH", 3),
    ...people("FXG", 3),
    ...people("THB", 3),
    // The looking-for-a-team list. CLK's two are on it despite CLK fielding two
    // whole teams, which is exactly how the sheet has it.
    ...asking("CLK", 2),
    ...asking("FRK", 2),
    ...asking("PIN", 2),
    ...asking("MPL", 2),
    ...asking("NGT", 2),
    ...asking("HAR", 2),
    ...asking("KGK", 2),
    ...asking("WND", 1),
    ...asking("MRD", 1),
    ...asking("LKS", 1),
    ...asking("IRO", 1),
    ...asking("CDK", 1),
  ];

  const { teams, leftover } = proposeTeams(division(roster));

  assert.equal(leftover.length, 0, "somebody was left off a team");
  assert.ok(
    teams.every((t) => t.memberIds.length === 5),
    "a proposed team was not a full five"
  );
  assert.equal(
    teams.reduce((n, t) => n + t.memberIds.length, 0),
    roster.length,
    "the teams do not account for everybody"
  );
  assert.equal(new Set(teams.map((t) => t.name)).size, teams.length, "two teams share a name");

  const kinds = teams.reduce((counts, t) => ({ ...counts, [t.kind]: (counts[t.kind] ?? 0) + 1 }), {});
  assert.equal(kinds.dojo, 22, "the clubs that can field whole teams");
  assert.equal(kinds["topped-up"], 9, "the clubs holding three or four");
  assert.equal(kinds.pooled, 1, "what is left of the list is one Mixed team");
  assert.ok(
    teams.some((t) => t.name === "Mixed A"),
    "the pooled team is named the way an organizer named it"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// The spare panel, and who it offers for a particular team
// ─────────────────────────────────────────────────────────────────────────────

check("spare players are grouped by club, biggest group first", () => {
  const groups = spareGroups(
    [...people("AAA", 1), ...people("BBB", 4), ...people("CCC", 2)],
    new Set()
  );
  assert.deepEqual(groups.map((g) => `${g.dojoAbbrev}:${g.entrants.length}`), ["BBB:4", "CCC:2", "AAA:1"]);
});

check("whoever asked to be placed is first in their club's row", () => {
  const settled = person("CLK", "5-dan");
  const [waiting] = asking("CLK", 1);
  const groups = spareGroups([settled, waiting], new Set());
  assert.equal(groups[0].entrants[0].registrationId, waiting.registrationId);
});

check("anybody already placed is not spare", () => {
  const roster = people("AKC", 3);
  const groups = spareGroups(roster, new Set([roster[0].registrationId]));
  assert.equal(groups[0].entrants.length, 2);
});

check("their own club is offered first for a top-up", () => {
  const spare = spareGroups([...people("FRK", 1), ...people("CVW", 1)], new Set());
  const ordered = topUpCandidates(spare, { dojoAbbrevs: ["CVW"], need: 1 });
  assert.equal(ordered[0].dojoAbbrev, "CVW");
});

check("a club whose spares exactly fill the gap is offered before one that does not", () => {
  const spare = spareGroups([...people("AAA", 3), ...people("BBB", 2), ...people("CCC", 1)], new Set());
  const ordered = topUpCandidates(spare, { dojoAbbrevs: ["AKC"], need: 2 });
  assert.deepEqual(ordered.map((g) => g.dojoAbbrev), ["BBB", "AAA", "CCC"]);
});

// ─────────────────────────────────────────────────────────────────────────────
// Two organizers on the board at once
// ─────────────────────────────────────────────────────────────────────────────

const stamp = (id, updatedAt) => ({ id, updatedAt });

check("a board nobody else has touched saves", () => {
  const opened = [stamp("t1", "2026-08-01T00:00:00.000Z"), stamp("t2", "2026-08-01T00:00:00.000Z")];
  assert.equal(hasDrifted(boardDrift(opened, opened)), false);
});

check("a team somebody else changed is drift", () => {
  const drift = boardDrift(
    [stamp("t1", "2026-08-01T00:00:00.000Z")],
    [stamp("t1", "2026-08-02T00:00:00.000Z")]
  );
  assert.deepEqual(drift.changed, ["t1"]);
  assert.ok(hasDrifted(drift));
});

check("a team somebody else added is drift", () => {
  // The half a "newest timestamp" check would get right...
  const drift = boardDrift([], [stamp("t9", "2026-08-02T00:00:00.000Z")]);
  assert.deepEqual(drift.added, ["t9"]);
});

check("a team somebody else deleted is drift", () => {
  // ...and the half it would miss entirely.
  const drift = boardDrift([stamp("t1", "2026-08-01T00:00:00.000Z")], []);
  assert.deepEqual(drift.removed, ["t1"]);
});

check("a team with no stamp on either side is old data, not a change", () => {
  assert.equal(hasDrifted(boardDrift([stamp("t1", "")], [stamp("t1", "")])), false);
});

check("the refusal names the teams and says nothing was written", () => {
  const message = driftMessage(
    { added: ["t9"], changed: ["t1"], removed: [] },
    (id) => ({ t9: "AKC C", t1: "CLK A" })[id] ?? id
  );
  assert.ok(message.includes("AKC C added"), message);
  assert.ok(message.includes("CLK A changed"), message);
  assert.ok(message.includes("Nothing here has been saved"), message);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-team-fill: ${passed} checks passed`);
