/**
 * Checks bracket generation against a printed program.
 *
 *   npm run verify:brackets
 *
 * Pure — no server, no Firestore. The valuable assertions here are the ones
 * that compare generated output to numbers transcribed off the printed sheets
 * in the transcribed sample sheets. A draw that is merely self-consistent tells
 * you nothing; a draw that reproduces the order the tournament actually ran in
 * tells you the generator understands the format.
 */
import assert from "node:assert/strict";

import { estimatedMatches } from "@/lib/schedule-plan";
import {
  bracketBlocks,
  bracketDiagram,
  bracketRounds,
  byeEntrantIds,
  drawDivision,
  feederIdOf,
  dojoCollisions,
  dojosOf,
  knockoutMatches,
  nextPowerOfTwo,
  byeLines,
  lineAssignment,
  meetRound,
  roundRobinOrder,
  spreadDojosAcrossSplits,
  poolCollisions,
  poolCountFor,
  qualifierPairings,
  qualifierSlots,
  seedOrder,
  snakeSplit,
  assumedTeamStrengths,
} from "@/lib/brackets";
import { codesFor } from "@/lib/divisions";
import { isKnockoutStage, stageOutcomeRules } from "@/lib/scoring";
// Bout-level scoring — the event list, the folds, and what a stage may end in —
// is checked by `npm run verify:scoring`. What stays here is what the bracket
// reads off a finished match: the standings table and the placings.
import {
  applyStatedOrder,
  derivePlacings,
  groupStandings,
  poolMatchesOf,
  tiebreakConstraints,
  tiebreakMatchesOf,
  tiebreakOrder,
  tiedRuns,
} from "@/lib/standings";
// The two naming rules the sheet applies for itself, on the organizer's screen
// where there is no roster to disambiguate against. The public form is
// `NameIndex.short` and is checked by `verify:publication`; these are checked
// here because they share the sheet's geometry constraints.
import { junctionNames, shortName, surnameOf } from "@/lib/publication";
import { courtCoverage, shinpanConflicts, SHINPAN_PER_COURT } from "@/lib/shinpan";
import { RANK_VALUE } from "@/types";

import { PRINTED_SAMPLE, PRINTED_SAMPLE_SEEDING } from "./data/printed-sample.mjs";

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

const entrant = (label, dojoAbbrev, grade = "1-dan") => ({
  kind: "individual",
  registrationId: `r-${label.toLowerCase().replace(/\W+/g, "-")}`,
  label,
  dojoAbbrev,
  rankValue: RANK_VALUE[grade],
});

const division = (overrides = {}) => ({
  id: "test-division",
  year: "2025",
  name: "Test Division",
  kind: "individual",
  order: 10,
  status: "active",
  eligibility: {},
  specialRules: [],
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
  ...overrides,
});

// ── Seeding ─────────────────────────────────────────────────────────────────

check("seedOrder produces the standard bracket for 8", () => {
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

check("seedOrder keeps the top two seeds apart until the final", () => {
  for (const size of [2, 4, 8, 16, 32]) {
    const order = seedOrder(size);
    assert.equal(order.length, size, `size ${size}`);
    assert.equal(new Set(order).size, size, `size ${size} repeats a seed`);
    // Seed 1 is in the first half, seed 2 in the second — that is what "cannot
    // meet before the final" means structurally.
    const half = size / 2;
    if (size < 2) continue;
    assert.ok(order.indexOf(1) < half, `size ${size}: seed 1 not in the top half`);
    assert.ok(order.indexOf(2) >= half, `size ${size}: seed 2 not in the bottom half`);
  }
});

check("nextPowerOfTwo rounds up, and leaves powers of two alone", () => {
  assert.equal(nextPowerOfTwo(1), 1);
  assert.equal(nextPowerOfTwo(5), 8);
  assert.equal(nextPowerOfTwo(8), 8);
  assert.equal(nextPowerOfTwo(9), 16);
});

check("snakeSplit balances strength across courts", () => {
  const dealt = snakeSplit([1, 2, 3, 4, 5, 6, 7, 8], 4);
  assert.deepEqual(dealt, [[1, 8], [2, 7], [3, 6], [4, 5]]);
  // A straight deal would give court A seeds 1 and 5 and court D seeds 4 and 8,
  // which stacks one court. Snaking pairs the strongest with the weakest.
  for (const bucket of dealt) {
    assert.equal(bucket.reduce((a, b) => a + b, 0), 9, "buckets are not balanced");
  }
});

check("a composite team's dojos are both recognised", () => {
  assert.deepEqual(dojosOf("AKC/BAY"), ["AKC", "BAY"]);
  assert.deepEqual(dojosOf("akc"), ["AKC"]);
  assert.deepEqual(dojosOf(""), []);
});

// ── Round-robin order, against the printed sheets ───────────────────────────

check("the four-player order matches Freshman Youth exactly, red for red", () => {
  // Program page 11: "Match Order: (Red-White) 1: A-B, 2: C-D, 3: C-A, 4: B-D,
  // 5: A-D, 6: B-C". Compared **in order**, which it could not be until sides
  // meant something: red is the earlier seed unless somebody is carrying on
  // from the match before, and 3 and 5 are exactly those two.
  const printed = [
    ["A", "B"],
    ["C", "D"],
    ["C", "A"],
    ["B", "D"],
    ["A", "D"],
    ["B", "C"],
  ];
  const generated = roundRobinOrder(["A", "B", "C", "D"]);
  assert.deepEqual(generated, printed);
});

check("the three-player order matches Junior Youth group A 2025", () => {
  // Program page 11: "1: a-b, 2: a-c, 3: b-c". Sides included: `c` is white in
  // 2 and stays white in 3, which is the carry-over rule on a three-player
  // group, where every match is back to back with the one before it.
  assert.deepEqual(roundRobinOrder(["a", "b", "c"]), [
    ["a", "b"],
    ["a", "c"],
    ["b", "c"],
  ]);
});

check("the four-player order matches Junior Youth group B, red for red", () => {
  // Program page 11: "4: d-e, 5: f-g, 6: f-d, 7: e-g, 8: d-g, 9: e-f". `f`
  // carries its red into 6 and `g` its white into 8 — the same rule, a second
  // group, a different pair of matches.
  assert.deepEqual(roundRobinOrder(["d", "e", "f", "g"]), [
    ["d", "e"],
    ["f", "g"],
    ["f", "d"],
    ["e", "g"],
    ["d", "g"],
    ["e", "f"],
  ]);
});

check("nobody fighting back to back changes colour", () => {
  // The rule the printed sheets only demonstrate twice, asserted as a property
  // at every size: a player in consecutive matches stays on the side they are
  // already standing on rather than crossing the court between them.
  for (let n = 3; n <= 12; n += 1) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const pairs = roundRobinOrder(ids);
    for (let i = 1; i < pairs.length; i += 1) {
      const [red, white] = pairs[i];
      const [wasRed, wasWhite] = pairs[i - 1];
      assert.ok(
        !pairs[i].includes(wasRed) || red === wasRed,
        `n=${n}, match ${i + 1}: ${wasRed} was red and is now white`
      );
      assert.ok(
        !pairs[i].includes(wasWhite) || white === wasWhite,
        `n=${n}, match ${i + 1}: ${wasWhite} was white and is now red`
      );
    }
  }
});

check("with nobody carrying on, red is the earlier seed", () => {
  // The default the carry-over rule overrides. Stated on its own so a change
  // to either rule cannot quietly become a change to both.
  for (let n = 3; n <= 12; n += 1) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const pairs = roundRobinOrder(ids);
    pairs.forEach(([red, white], i) => {
      const previous = pairs[i - 1] ?? [];
      if (previous.includes(red) || previous.includes(white)) return;
      assert.ok(
        ids.indexOf(red) < ids.indexOf(white),
        `n=${n}, match ${i + 1}: ${red} is red but seeded below ${white}`
      );
    });
  }
});

check("every pair meets exactly once, at every size", () => {
  // The property the printed sheets cannot prove on their own. An
  // adjacent-pairing scheme passes the four-player check above and fails here
  // at six, which is exactly why this assertion exists.
  for (let n = 2; n <= 12; n += 1) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const pairs = roundRobinOrder(ids);
    const keys = pairs.map((p) => [...p].sort().join("|"));
    assert.equal(new Set(keys).size, keys.length, `n=${n}: a pairing is repeated`);
    assert.equal(keys.length, (n * (n - 1)) / 2, `n=${n}: wrong number of matches`);
  }
});

check("nobody fights twice within a round", () => {
  // What the rotation is actually for: a full round of rest between matches.
  for (let n = 4; n <= 10; n += 2) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const pairs = roundRobinOrder(ids);
    const perRound = n / 2;
    for (let start = 0; start < pairs.length; start += perRound) {
      const round = pairs.slice(start, start + perRound).flat();
      assert.equal(new Set(round).size, round.length, `n=${n}: somebody fights twice in one round`);
    }
  }
});

// ── Single elimination ──────────────────────────────────────────────────────

const singleElim = (splits, extra = {}) =>
  division({
    format: { type: "single-elim", splits, finalStage: "inline", thirdPlace: false, ...extra },
  });

check("a bracket of eight produces seven matches", () => {
  const entrants = Array.from({ length: 8 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { matches } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants,
  });
  assert.equal(matches.length, 7);
  assert.equal(matches.filter((m) => m.stage === "final").length, 1);
  assert.equal(matches.filter((m) => m.stage === "semifinal").length, 2);
  assert.equal(matches.filter((m) => m.stage === "quarterfinal").length, 4);
});

check("byes are not printed as matches", () => {
  // Five entrants in a bracket of eight is three byes. A sheet with
  // "K. Oda vs Bye" on it wastes a line and a slot in the running order.
  const entrants = Array.from({ length: 5 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { matches } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants,
  });
  assert.equal(matches.length, 4, "five entrants need four matches");
  for (const match of matches) {
    assert.notEqual(match.red.kind, "bye", `${match.id} has a bye on the sheet`);
    assert.notEqual(match.white.kind, "bye", `${match.id} has a bye on the sheet`);
  }
});

check("a single entrant produces no matches and says so", () => {
  const { matches, problems } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants: [entrant("Solo", "AKC")],
  });
  assert.equal(matches.length, 0);
  assert.equal(problems.length, 0, "one entrant is odd but not a problem with the draw");
});

check("four splits feed two semifinals and a final", () => {
  const entrants = Array.from({ length: 16 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { matches } = drawDivision({
    year: "2025",
    division: singleElim([
      { label: "A", court: "A" },
      { label: "B", court: "B" },
      { label: "C", court: "C" },
      { label: "D", court: "D" },
    ]),
    entrants,
  });
  assert.equal(matches.filter((m) => m.stage === "semifinal").length, 2);
  assert.equal(matches.filter((m) => m.stage === "final").length, 1);
  // Each split of four is one quarterfinal round plus the split's own final,
  // which is a quarterfinal of the division.
  assert.equal(matches.filter((m) => m.splitLabel === "A").length, 3);
});

check("sequence numbers restart on each court", () => {
  const entrants = Array.from({ length: 8 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { matches } = drawDivision({
    year: "2025",
    division: singleElim([
      { label: "A", court: "A" },
      { label: "B", court: "B" },
    ]),
    entrants,
  });
  const courtB = matches.filter((m) => m.court === "B").map((m) => m.sequence);
  assert.deepEqual(courtB, [1, 2, 3], "court B should start at 1");
  const courtA = matches.filter((m) => m.court === "A").map((m) => m.sequence);
  assert.deepEqual(courtA, [1, 2, 3, 4], "court A carries the final after its own three");
});

check("finals held at the end of the tournament move to court A", () => {
  const entrants = Array.from({ length: 8 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { matches } = drawDivision({
    year: "2025",
    division: singleElim(
      [
        { label: "A", court: "C" },
        { label: "B", court: "D" },
      ],
      { finalStage: "end-of-tournament" }
    ),
    entrants,
  });
  // A printed program: "5:30 PM Final matches (Court A, all 4 min)".
  const final = matches.find((m) => m.stage === "final");
  assert.equal(final.court, "A");
});

check("the draw is deterministic", () => {
  // An organizer who regenerates after fixing a typo must not get a different
  // tournament, or the review they did of the first draw was worthless.
  const entrants = Array.from({ length: 11 }, (_, i) => entrant(`P${i + 1}`, `D${i % 4}`));
  const once = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants,
  });
  const twice = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants: [...entrants],
  });
  assert.deepEqual(once.matches, twice.matches);
  assert.deepEqual(once.bracket.entrants, twice.bracket.entrants);
});

check("same-dojo entrants are pushed apart where there is room", () => {
  // Four AKC and four others, all the same grade: every first-round pairing
  // should be avoidable.
  const entrants = [
    ...Array.from({ length: 4 }, (_, i) => entrant(`AKC ${i + 1}`, "AKC")),
    ...Array.from({ length: 4 }, (_, i) => entrant(`BAY ${i + 1}`, "BAY")),
  ];
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants,
  });
  const clashes = dojoCollisions(bracket.entrants, matches);
  assert.equal(clashes.length, 0, `expected no clashes, got ${clashes.map((c) => c.dojo).join(", ")}`);
});

check("an unavoidable clash is reported rather than hidden", () => {
  // Three from one dojo in a field of four: somebody has to meet a clubmate.
  const entrants = [
    entrant("AKC 1", "AKC"),
    entrant("AKC 2", "AKC"),
    entrant("AKC 3", "AKC"),
    entrant("BAY 1", "BAY"),
  ];
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants,
  });
  const clashes = dojoCollisions(bracket.entrants, matches);
  assert.ok(clashes.length >= 1, "the clash should be surfaced");
  assert.equal(clashes[0].dojo, "AKC");
});

check("clubmates are pushed to the deepest round the bracket allows", () => {
  // From the sample program: BRC's two entrants on one Men's Kyu
  // court sit in opposite halves and can only meet in that court's final. Not
  // merely "not round one", which is all this did before.
  const entrants = [
    entrant("A1", "AKC"),
    entrant("A2", "CLK"),
    entrant("A3", "LKS"),
    entrant("A4", "AKC"),
    entrant("A5", "CDK"),
    entrant("A6", "BAY"),
    entrant("A7", "HGF"),
    entrant("A8", "BRC"),
  ];
  const { bracket } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants,
  });
  const slots = seedOrder(8);
  const slotOf = (label) => {
    const index = bracket.entrants.findIndex((e) => e.label === label);
    return slots.indexOf(index + 1);
  };
  assert.equal(
    meetRound(slotOf("A1"), slotOf("A4")),
    3,
    "the two AKC entrants can only meet in the final of an eight-line bracket"
  );
});

check("the top two seeds are never moved to separate clubmates", () => {
  // The one thing the standard slot order exists to guarantee. A repair that
  // relocates the top seed has fixed the smaller problem by causing the larger.
  const entrants = [
    entrant("Top", "AKC", "7-dan"),
    entrant("Second", "AKC", "6-dan"),
    entrant("Third", "CLK", "5-dan"),
    entrant("Fourth", "CDK", "4-dan"),
  ];
  const { bracket } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }]),
    entrants,
  });
  assert.equal(bracket.entrants[0].label, "Top", "seed 1 stays seed 1");
  assert.equal(bracket.entrants[1].label, "Second", "seed 2 stays seed 2");
  // Which is fine: opposite halves is already as far apart as a bracket goes.
  const slots = seedOrder(4);
  assert.equal(meetRound(slots.indexOf(1), slots.indexOf(2)), 2);
});

check("a club is spread across the split brackets, and the snake survives it", () => {
  // Men's Kyu: seven clubs with more than one entrant, seven of them split
  // across the two courts. The swap is between the same index in two buckets,
  // so each court keeps exactly the strength it was dealt.
  const person = (label, dojoAbbrev) => ({ label, dojoAbbrev });
  const buckets = [
    [person("a1", "AKC"), person("a2", "AKC")],
    [person("b1", "CDK"), person("b2", "CLK")],
  ];
  const out = spreadDojosAcrossSplits(buckets);
  const dojosIn = (bucket) => bucket.map((p) => p.dojoAbbrev).sort().join("/");
  assert.notEqual(dojosIn(out[0]), "AKC/AKC", "the two AKC entrants no longer share a court");
  assert.equal(out[0].length, 2, "and each court still has the same number of people");
  assert.equal(out[1].length, 2);
  const rowOne = [out[0][0].label, out[1][0].label].sort().join(",");
  assert.equal(rowOne, "a1,b1", "row one still holds row one's two entrants");
});

check("the short quarter is the top seed's, and only when there is exactly one", () => {
  // From the sample program: all three eleven-person brackets — Men's Kyu on
  // both courts and Men's Senior court A — put the two-person quarter at the
  // top, so the strongest has the lightest path. Ten people is the case that
  // stops it generalising: that is two short quarters and the sheet leaves them
  // where the standard reflection puts them.
  const quarters = (size, entrants) => {
    const byes = byeLines(size, entrants);
    const per = size / 4;
    return [0, 1, 2, 3].map((q) => {
      let filled = 0;
      for (let line = q * per; line < (q + 1) * per; line += 1) if (!byes.has(line)) filled += 1;
      return filled;
    });
  };
  assert.deepEqual(quarters(16, 11), [2, 3, 3, 3], "eleven: the short quarter moves to the top");
  assert.deepEqual(quarters(16, 10), [3, 2, 3, 2], "ten: two short quarters, left where they fall");
  assert.deepEqual(quarters(16, 13), [3, 4, 3, 3], "thirteen: one bye per quarter, nothing to move");
  assert.deepEqual(quarters(16, 14), [3, 4, 3, 4], "fourteen: the same");
  assert.deepEqual(quarters(16, 16), [4, 4, 4, 4], "a full bracket has no byes at all");
});

check("moving a bye never disturbs the seeding of the lines that remain", () => {
  // The property that makes the swap safe: entrants fill the lines that are not
  // byes in seed order, so seeds 1 and 2 stay in opposite halves at every size.
  for (let n = 2; n <= 32; n += 1) {
    const size = nextPowerOfTwo(n);
    const lines = lineAssignment(size, n);
    assert.equal(lines.length, n, `n=${n}: every entrant has a line`);
    assert.equal(new Set(lines).size, n, `n=${n}: no two entrants share one`);
    if (n < 2 || size < 2) continue;
    assert.ok(
      meetRound(lines[0], lines[1]) === Math.log2(size),
      `n=${n}: the top two seeds must not meet before the final`
    );
  }
});

check("red is the line above, at every size", () => {
  // The organizer's rule, and the one the printed sheet is read by: the person
  // on top is red, the person below is white. It held in the generator and not
  // in the stored sample, because those brackets were drawn before the bye
  // rule moved the lines under them — so this asserts the property rather than
  // the day it was last true.
  for (let n = 2; n <= 24; n += 1) {
    const entrants = Array.from({ length: n }, (_, i) =>
      entrant(`P${String(i + 1).padStart(2, "0")}`, `D${i}`)
    );
    const { bracket, matches } = drawDivision({
      year: "2025",
      division: singleElim([{ label: "A", court: "A" }]),
      entrants,
    });
    const lines = lineAssignment(nextPowerOfTwo(n), n);
    const lineOf = new Map(bracket.entrants.map((e, i) => [e.id, lines[i]]));
    for (const match of matches) {
      const red = match.red.entrantId ? lineOf.get(match.red.entrantId) : undefined;
      const white = match.white.entrantId ? lineOf.get(match.white.entrantId) : undefined;
      if (red == null || white == null) continue;
      assert.ok(red < white, `n=${n}: ${match.red.label} is red but sits below ${match.white.label}`);
    }
  }
});

check("meetRound counts the rounds between two lines of a bracket", () => {
  assert.equal(meetRound(0, 1), 1, "neighbours meet immediately");
  assert.equal(meetRound(0, 2), 2, "the same quarter, one round later");
  assert.equal(meetRound(0, 7), 3, "opposite ends of an eight-line bracket");
  assert.equal(meetRound(3, 3), 0, "a slot does not meet itself");
});

check("a composite team clashes with either of its dojos", () => {
  const entrants = [
    { kind: "team", teamId: "t1", label: "AKC/BAY", dojoAbbrev: "AKC/BAY", rankValue: 1 },
    { kind: "team", teamId: "t2", label: "BAY A", dojoAbbrev: "BAY", rankValue: 1 },
  ];
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: singleElim([{ label: "A", court: "A" }], { thirdPlace: false }),
    entrants,
  });
  const clashes = dojoCollisions(bracket.entrants, matches);
  assert.equal(clashes.length, 1);
  assert.equal(clashes[0].dojo, "BAY");
});

// ── Round robin ─────────────────────────────────────────────────────────────

check("group match numbers run continuously across groups on one court", () => {
  // Junior Youth: group A took 1-3 and group B carried on from 4.
  const entrants = Array.from({ length: 7 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { bracket } = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "round-robin",
        court: "D",
        groups: 2,
        advancePerGroup: 2,
        knockout: "semis-and-final",
        finalStage: "inline",
      },
    }),
    entrants,
  });
  const numbers = bracket.groups.flatMap((g) => g.matchOrder.map((m) => m.matchNumber));
  assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // Seven snaked into two groups is three and four — three matches then six.
  assert.deepEqual(bracket.groups.map((g) => g.entrantIds.length), [3, 4]);
  assert.deepEqual(bracket.groups.map((g) => g.matchOrder.length), [3, 6]);
});

check("two groups feed A1-B2 and B1-A2, not A1-A2", () => {
  const entrants = Array.from({ length: 6 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { matches } = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "round-robin",
        court: "D",
        groups: 2,
        advancePerGroup: 2,
        knockout: "semis-and-final",
        finalStage: "inline",
      },
    }),
    entrants,
  });
  const semis = matches.filter((m) => m.stage === "semifinal");
  assert.equal(semis.length, 2);
  assert.deepEqual(
    semis.map((m) => `${m.red.sourceRef}/${m.white.sourceRef}`),
    ["A1/B2", "B1/A2"]
  );
});

check("a group with one entrant is called out rather than drawn silently", () => {
  // Three into two groups leaves somebody with nobody to fight. The draw still
  // produces — an organizer merging the groups is a click — but it says so.
  const { problems, matches } = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "round-robin",
        court: "A",
        groups: 2,
        advancePerGroup: 1,
        knockout: "final",
        finalStage: "inline",
      },
    }),
    entrants: [entrant("A", "X"), entrant("B", "Y"), entrant("C", "Z")],
  });
  assert.ok(
    problems.some((p) => /nobody to fight/.test(p)),
    `expected a lone-entrant warning, got: ${problems.join(" | ")}`
  );
  assert.ok(matches.length > 0, "the draw should still produce something reviewable");
});

// ── Seeded format ───────────────────────────────────────────────────────────

check("the seeded knockout crosses 1v4 and 3v2", () => {
  const entrants = Array.from({ length: 6 }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`));
  const { matches } = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "seeded",
        court: "C",
        seedingMatches: "round-robin",
        seedCount: 4,
        finalStage: "inline",
      },
    }),
    entrants,
  });
  const semis = matches.filter((m) => m.stage === "semifinal");
  assert.deepEqual(
    semis.map((m) => `${m.red.sourceRef}/${m.white.sourceRef}`),
    ["seed 1/seed 4", "seed 3/seed 2"],
    "a straight 1v2 3v4 would put the top two seeds in a semifinal"
  );
  assert.equal(matches.filter((m) => m.stage === "seeding").length, 15);
});

// ── Byes ────────────────────────────────────────────────────────────────────

check("a bye is derived from the draw, not stored on the entrant", () => {
  // Five in a knockout: the draw is eight wide, so three seats face nobody and
  // start in round two. No match is printed for those — that is what a bye is.
  const entrants = ["One", "Two", "Three", "Four", "Five"].map((n) => entrant(n, "AKC"));
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "single-elim",
        splits: [{ label: "A", court: "A" }],
        finalStage: "inline",
        thirdPlace: false,
      },
    }),
    entrants,
  });

  const byes = byeEntrantIds(bracket.entrants, matches);
  assert.equal(byes.length, 3, "eight-wide draw, five entrants");

  // The case that makes "both sides known" the wrong test: only one of the
  // three byes waits on a result, because the other two are drawn against each
  // other in round two — a match with two real names and no sourceRef on it.
  const roundTwoPairing = matches.find(
    (m) => !m.red.sourceRef && !m.white.sourceRef && byes.includes(m.red.entrantId)
  );
  assert.ok(roundTwoPairing, "two bye'd entrants meet in round two");
  assert.ok(byes.includes(roundTwoPairing.white.entrantId), "and both of them had byes");

  // A full draw gives nobody a bye.
  const four = ["One", "Two", "Three", "Four"].map((n) => entrant(n, "AKC"));
  const full = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "single-elim",
        splits: [{ label: "A", court: "A" }],
        finalStage: "inline",
        thirdPlace: false,
      },
    }),
    entrants: four,
  });
  assert.deepEqual(byeEntrantIds(full.bracket.entrants, full.matches), []);
});

check("byes are counted per split, not across the whole division", () => {
  // Eleven across two splits: each split is drawn eight wide off its own round
  // numbering, so a split-B entrant in `b-r2m1` had a bye even though split A
  // is still fighting its first round on another court.
  const entrants = Array.from({ length: 11 }, (_, i) => entrant(`P${i + 1}`, "AKC"));
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "single-elim",
        splits: [
          { label: "A", court: "A" },
          { label: "B", court: "B" },
        ],
        finalStage: "inline",
        thirdPlace: false,
      },
    }),
    entrants,
  });

  const byes = new Set(byeEntrantIds(bracket.entrants, matches));
  assert.ok(byes.size > 0, "eleven does not divide into two full draws");
  for (const id of byes) {
    const first = matches
      .filter((m) => m.red.entrantId === id || m.white.entrantId === id)
      .sort((a, b) => a.sequence - b.sequence)[0];
    assert.ok(/r[2-9]m/.test(first.id), `${id} should start in a later round, not ${first.id}`);
  }
});

check("nobody has a bye in a round-robin — everybody's first match is a real one", () => {
  const entrants = ["One", "Two", "Three"].map((n) => entrant(n, "AKC"));
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: division({
      format: {
        type: "round-robin",
        court: "A",
        groups: 1,
        advancePerGroup: 2,
        knockout: "none",
        finalStage: "inline",
      },
    }),
    entrants,
  });
  // The ghost that rotates through an odd group is a *rest*, not a bye: every
  // entrant still has matches on the sheet.
  assert.deepEqual(byeEntrantIds(bracket.entrants, matches), []);
});

// ── Standings ───────────────────────────────────────────────────────────────

const entrantsFor = (labels) =>
  labels.map((label, i) => ({
    id: `e${i + 1}`,
    kind: "individual",
    label,
    dojoAbbrev: "AKC",
    rankValue: 1,
  }));

const completed = (red, white, redIppons, whiteIppons) => ({
  id: `${red}-${white}`,
  year: "2025",
  divisionId: "d",
  bracketId: "d",
  court: "A",
  sequence: 1,
  stage: "pool",
  red: { kind: "individual", entrantId: red, label: red },
  white: { kind: "individual", entrantId: white, label: white },
  state: "completed",
  score: {
    bouts: {},
    redPoints: redIppons,
    whitePoints: whiteIppons,
    redIpponTotal: redIppons,
    whiteIpponTotal: whiteIppons,
    winner: redIppons === whiteIppons ? "draw" : redIppons > whiteIppons ? "red" : "white",
  },
  createdAt: "",
  updatedAt: "",
});

check("standings rank on wins first, then on ippons", () => {
  // The order a printed program states: "1) # of match wins, 2) # of total
  // points". e2 scores more ippons overall but wins fewer matches.
  const entrants = entrantsFor(["One", "Two", "Three"]);
  const matches = [
    completed("e1", "e2", 1, 0),
    completed("e1", "e3", 1, 0),
    completed("e2", "e3", 2, 0),
  ];
  const table = groupStandings(entrants, ["e1", "e2", "e3"], matches);
  assert.deepEqual(table.map((r) => r.entrantId), ["e1", "e2", "e3"]);
  assert.equal(table[0].wins, 2);
  assert.equal(table[1].wins, 1);
  assert.equal(table[1].points, 2);
});

check("fewer losses separates two rows level on wins and ippons", () => {
  /**
   * The organizer's third criterion, 2026-08-25: *"number of match wins, number
   * of points, number of losses."* It is not redundant with the first two,
   * because a draw is neutral — two people can hold the same wins and the same
   * ippons and still have split the rest differently.
   *
   * Four entrants. e1 and e2 each beat e3 by an ippon and score nothing else;
   * e1 then draws with e4 while e2 loses to it without scoring. Level on wins
   * and on ippons, and e1 has the better record.
   */
  const entrants = entrantsFor(["One", "Two", "Three", "Four"]);
  const table = groupStandings(
    entrants,
    ["e1", "e2", "e3", "e4"],
    [
      completed("e1", "e3", 1, 0),
      completed("e2", "e3", 1, 0),
      completed("e1", "e4", 0, 0),
      completed("e4", "e2", 1, 0),
    ]
  );

  const one = table.find((r) => r.entrantId === "e1");
  const two = table.find((r) => r.entrantId === "e2");
  assert.equal(one.wins, two.wins, "level on wins");
  assert.equal(one.points, two.points, "and on ippons");
  assert.equal(one.losses, 0);
  assert.equal(two.losses, 1);
  assert.ok(
    table.findIndex((r) => r.entrantId === "e1") < table.findIndex((r) => r.entrantId === "e2"),
    "so the one with fewer losses places higher"
  );
  // `tied` marks a row it cannot be separated from the one *above* it. e1 sits
  // above e2 on losses, so e2 is not tied to it — but e1 may still be flagged
  // against whoever precedes e1, which is a different question and not this
  // check's business.
  assert.equal(two.tied, false, "e2 is separated from the row above it, on losses");
});

check("a genuine tie is marked rather than broken by name", () => {
  const entrants = entrantsFor(["Alpha", "Beta"]);
  const table = groupStandings(entrants, ["e1", "e2"], [completed("e1", "e2", 1, 1)]);
  assert.ok(table.every((r) => r.tied), "both rows should be flagged as level");
});

check("first point does not break a tie — the rules state two criteria", () => {
  // Checked against the source rather than assumed. Every round-robin page of
  // the 23rd program carries the same header — "Round Robin Ranking: 1) # of
  // match wins, 2) # of total points" — and the 22nd program's shiai-time page
  // adds nothing. `firstPoint` can answer this and deliberately is not asked:
  // separating two people on a rule the printed sheet does not state would do
  // it invisibly, and a level table is a question for the shunin.
  const entrants = entrantsFor(["Alpha", "Beta"]);
  const match = completed("e1", "e2", 1, 1);
  match.score.bouts = {
    single: {
      // White struck first and the table must not notice.
      events: [
        { kind: "ippon", side: "white", symbol: "M" },
        { kind: "ippon", side: "red", symbol: "K" },
      ],
      winner: "draw",
      completed: true,
    },
  };
  const table = groupStandings(entrants, ["e1", "e2"], [match]);
  assert.ok(table.every((r) => r.tied), "still level");
  assert.deepEqual(table.map((r) => r.entrantId), ["e1", "e2"], "and still in label order");
});

check("a walkover counts as a win with no points", () => {
  // A whole-match forfeit has no score under it, so the opponent takes the win
  // and nobody's Total Points moves. `effectiveWinner` is what the table reads.
  const walkover = {
    ...completed("e1", "e2", 0, 0),
    score: undefined,
    forfeit: { side: "white", reason: "did not appear", byEmail: "a@b.c", at: "" },
  };
  const table = groupStandings(entrantsFor(["Alpha", "Beta"]), ["e1", "e2"], [walkover]);
  const alpha = table.find((r) => r.entrantId === "e1");
  const beta = table.find((r) => r.entrantId === "e2");
  assert.equal(alpha.wins, 1);
  assert.equal(alpha.points, 0, "a walkover is not a 2-0");
  assert.equal(beta.losses, 1);
});

check("the pool table counts the pool, and not the final the pool fed", () => {
  // Found live, on Freshman Youth. One group of four with a final
  // between two of them: `program-day.ts` handed `groupStandings` every match
  // in the division, so R. Kim's Total Wins read 2 for a pool he won once.
  //
  // It is the same fault refused for tiebreaker matches —
  // a Total Wins column a reader cannot account for from the cells beside it.
  const entrants = entrantsFor(["Hotei", "Oda", "Kim", "Vandermeer"]);
  const pool = [
    completed("e1", "e2", 0, 0),
    completed("e3", "e4", 1, 0),
    completed("e3", "e1", 1, 1),
    completed("e2", "e4", 0, 0),
    completed("e1", "e4", 0, 0),
    completed("e2", "e3", 0, 0),
  ];
  const final = { ...completed("e3", "e1", 1, 0), id: "final", stage: "final" };
  const ids = ["e1", "e2", "e3", "e4"];

  assert.equal(poolMatchesOf(ids, [...pool, final]).length, 6, "the final is not a pool match");

  const right = groupStandings(entrants, ids, poolMatchesOf(ids, [...pool, final]));
  const kim = right.find((r) => r.entrantId === "e3");
  assert.equal(kim.wins, 1, "one pool win, from three pool matches");
  assert.equal(kim.points, 2);

  // And the shape of the bug, so this check fails loudly if the filter is lost.
  const wrong = groupStandings(entrants, ids, [...pool, final]);
  assert.equal(wrong.find((r) => r.entrantId === "e3").wins, 2, "which is what it used to say");
});

check("a pool match and the final between the same two are different results", () => {
  // The matrix keys a cell by the pair of labels, so a group's final carries the
  // *same key* as their pool meeting and used to overwrite it: Freshman Youth's
  // sheet showed Kim beating Hotei in the cell where they drew 1–1. The filter
  // lives in `bracket-sheet.tsx`; what is checkable here is that the two matches
  // are genuinely distinct records of the same pairing.
  const pool = completed("e3", "e1", 1, 1);
  const final = { ...completed("e3", "e1", 1, 0), id: "final", stage: "final" };
  assert.equal(pool.score.winner, "draw");
  assert.equal(final.score.winner, "red");
  assert.deepEqual(poolMatchesOf(["e1", "e3"], [pool, final]), [pool], "only the pool one");
});

// ── A stated order ─────────────────────────────────────────────

/**
 * Step 3 — the third layer of the ladder.
 *
 * `applyStatedOrder` is the whole of the decision and is pure, so everything
 * about who advances is checkable here. The write path (`lib/group-order.ts`)
 * is the guards and the log around it, and needs a server.
 */

/** One stated order, fingerprinted against the run it settles. */
const stated = (table, entrantIds) => ({
  entrantIds,
  against: table
    .filter((row) => entrantIds.includes(row.entrantId))
    .map((row) => ({
      entrantId: row.entrantId,
      wins: row.wins,
      points: row.points,
      losses: row.losses,
    })),
  byEmail: "a@b.c",
  at: "2026-08-25T00:00:00.000Z",
});

/**
 * Junior Youth Group A, as a real event actually holds it.
 *
 * Ingram beat Whitlock, Larkspur beat Whitlock, Ingram drew Larkspur — so the
 * two of them are level on wins, ippons *and* losses, and Whitlock is separated.
 * The live case for the whole request, kept as a fixture rather than described
 * in a comment.
 */
const groupAOfSample = () => {
  const entrants = entrantsFor(["Payton Ingram", "Nova Whitlock", "Kai Larkspur"]);
  const matches = [
    completed("e1", "e2", 1, 0),
    completed("e1", "e3", 0, 0),
    completed("e2", "e3", 0, 1),
  ];
  return { entrants, matches, table: groupStandings(entrants, ["e1", "e2", "e3"], matches) };
};

/** The ordinary cycle: each beats the next 1–0, so all three are level. */
const cycleOfThree = () => {
  const entrants = entrantsFor(["Ayako", "Ben", "Chie"]);
  const matches = [
    completed("e1", "e2", 1, 0),
    completed("e2", "e3", 1, 0),
    completed("e3", "e1", 1, 0),
  ];
  return groupStandings(entrants, ["e1", "e2", "e3"], matches);
};

check("the live Junior Youth Group A tie is two-way, above the qualifying line", () => {
  const { table } = groupAOfSample();
  const tied = table
    .filter((r) => r.tied)
    .map((r) => r.entrantId)
    .sort();
  assert.deepEqual(tied, ["e1", "e3"], "Ingram and Larkspur, not Whitlock");
  assert.equal(table.find((r) => r.entrantId === "e2").tied, false);
  // Both tied entrants advance either way — two of three qualify. What the tie
  // decides is which of them is A1, and therefore which semifinal they meet.
  assert.equal(
    table.findIndex((r) => r.entrantId === "e2"),
    2,
    "and the table places Whitlock third on its own"
  );
});

check("a stated order fills the slots a tie left blank", () => {
  const { table } = groupAOfSample();
  const out = applyStatedOrder(table, [stated(table, ["e1", "e3"])]);
  assert.deepEqual(out.settled, [{ entrantIds: ["e1", "e3"] }]);
  assert.deepEqual(out.unsettled, [], "nothing is left level");
  assert.deepEqual(out.stale, []);
  assert.deepEqual(
    out.rows.map((r) => r.entrantId),
    ["e1", "e3", "e2"],
    "the shunin's order, then the row the record placed"
  );
  assert.deepEqual(
    out.rows.map((r) => r.place),
    [1, 2, 3],
    "places renumbered in order"
  );
});

check("a stated order the other way round is honoured, not second-guessed", () => {
  const { table } = groupAOfSample();
  const out = applyStatedOrder(table, [stated(table, ["e3", "e1"])]);
  assert.deepEqual(
    out.rows.map((r) => r.entrantId),
    ["e3", "e1", "e2"]
  );
});

check("a stated order never moves a row the record separated", () => {
  // The whole safety property: an order can only reorder one dead heat, so it
  // cannot advance somebody the results contradict. Whitlock lost twice and
  // stays third however an order names him.
  const { table } = groupAOfSample();
  const out = applyStatedOrder(table, [stated(table, ["e2", "e1", "e3"])]);
  assert.deepEqual(out.settled, [], "naming an untied entrant is refused whole");
  assert.deepEqual(out.stale, [{ entrantIds: ["e2", "e1", "e3"] }]);
  assert.deepEqual(out.rows.map((r) => r.entrantId), table.map((r) => r.entrantId));
});

check("two dead heats in one group are two decisions, never one", () => {
  // **The bug this check exists for.** `groupStandings` flags a row `tied` when
  // it cannot be separated from the one *above* it, so a group where the top
  // two are level and the bottom two are level as well comes back with every
  // row flagged. Reading that as one tied set would let an order place somebody
  // who lost every match above somebody who won them.
  const entrants = entrantsFor(["Alpha", "Beta", "Gamma", "Delta"]);
  const table = groupStandings(
    entrants,
    ["e1", "e2", "e3", "e4"],
    [
      completed("e1", "e3", 1, 0),
      completed("e1", "e4", 1, 0),
      completed("e2", "e3", 1, 0),
      completed("e2", "e4", 1, 0),
      completed("e1", "e2", 0, 0),
      completed("e3", "e4", 0, 0),
    ]
  );
  assert.ok(table.every((r) => r.tied), "all four rows are flagged");

  const runs = tiedRuns(table);
  assert.equal(runs.length, 2, "but they are two runs");
  assert.deepEqual(runs[0].map((r) => r.entrantId).sort(), ["e1", "e2"]);
  assert.deepEqual(runs[1].map((r) => r.entrantId).sort(), ["e3", "e4"]);

  // An order spanning both is refused outright.
  const across = applyStatedOrder(table, [stated(table, ["e3", "e4", "e1", "e2"])]);
  assert.deepEqual(across.settled, [], "an order across two dead heats settles nothing");
  assert.deepEqual(
    across.rows.map((r) => r.entrantId),
    table.map((r) => r.entrantId),
    "and moves nobody"
  );

  // Settling the lower one leaves the upper one alone, and vice versa.
  const lower = applyStatedOrder(table, [stated(table, ["e4", "e3"])]);
  assert.deepEqual(lower.settled, [{ entrantIds: ["e4", "e3"] }]);
  assert.deepEqual(lower.unsettled, [{ entrantIds: ["e1", "e2"] }], "the top two are still level");
  assert.deepEqual(
    lower.rows.map((r) => r.entrantId),
    ["e1", "e2", "e4", "e3"],
    "only the lower run moved"
  );

  // Both settled at once, each to its own run.
  const both = applyStatedOrder(table, [stated(table, ["e2", "e1"]), stated(table, ["e4", "e3"])]);
  assert.deepEqual(both.unsettled, []);
  assert.deepEqual(
    both.rows.map((r) => r.entrantId),
    ["e2", "e1", "e4", "e3"]
  );
});

check("a half-stated order is refused rather than half-applied", () => {
  const table = cycleOfThree();
  assert.ok(table.every((r) => r.tied), "a three-way tie");
  const out = applyStatedOrder(table, [stated(table, ["e1", "e2"])]);
  assert.deepEqual(out.settled, [], "two of three named is not an order");
  assert.deepEqual(out.unsettled, [{ entrantIds: ["e1", "e2", "e3"] }]);
});

check("a stated order resolves a cycle no number of matches would break", () => {
  const table = cycleOfThree();
  const out = applyStatedOrder(table, [stated(table, ["e2", "e3", "e1"])]);
  assert.deepEqual(out.settled, [{ entrantIds: ["e2", "e3", "e1"] }]);
  assert.deepEqual(
    out.rows.map((r) => r.entrantId),
    ["e2", "e3", "e1"]
  );
});

check("naming the same entrant twice is refused", () => {
  const { table } = groupAOfSample();
  const out = applyStatedOrder(table, [stated(table, ["e1", "e1"])]);
  assert.deepEqual(out.settled, []);
});

check("a corrected pool result takes the stated order with it", () => {
  // The organizer's rule: if the pool result is updated, that is the source of
  // truth — use the pool result and discard the stated order.
  const { table } = groupAOfSample();
  const order = stated(table, ["e1", "e3"]);

  // The Ingram–Larkspur draw is re-scored as an Ingram win. The tie is gone.
  const entrants = entrantsFor(["Payton Ingram", "Nova Whitlock", "Kai Larkspur"]);
  const corrected = groupStandings(
    entrants,
    ["e1", "e2", "e3"],
    [completed("e1", "e2", 1, 0), completed("e1", "e3", 1, 0), completed("e2", "e3", 0, 1)]
  );
  assert.ok(corrected.every((r) => !r.tied), "nothing is level any more");

  const out = applyStatedOrder(corrected, [order]);
  assert.deepEqual(out.settled, []);
  assert.deepEqual(out.stale, [{ entrantIds: ["e1", "e3"] }], "and the screen is told to say so");
  assert.deepEqual(out.rows, corrected, "the record decides");
});

check("a correction that leaves the same tie leaves the stated order standing", () => {
  // The other half of the same rule, and why the fingerprint stores the numbers
  // rather than a timestamp: fixing a torikeshi on a match between two people
  // *outside* the tie must not throw away a decision that is still valid.
  const entrants = entrantsFor(["Alpha", "Beta", "Gamma", "Delta"]);
  const before = groupStandings(
    entrants,
    ["e1", "e2", "e3", "e4"],
    [
      completed("e1", "e3", 1, 0),
      completed("e2", "e4", 1, 0),
      completed("e1", "e2", 0, 0),
      completed("e3", "e4", 2, 0),
    ]
  );
  assert.deepEqual(
    before.filter((r) => r.tied).map((r) => r.entrantId).sort(),
    ["e1", "e2"],
    "Alpha and Beta are level at the top"
  );
  const order = stated(before, ["e2", "e1"]);

  // Gamma beat Delta 1–0 rather than 2–0. Neither of the tied pair is touched.
  const after = groupStandings(
    entrants,
    ["e1", "e2", "e3", "e4"],
    [
      completed("e1", "e3", 1, 0),
      completed("e2", "e4", 1, 0),
      completed("e1", "e2", 0, 0),
      completed("e3", "e4", 1, 0),
    ]
  );
  const out = applyStatedOrder(after, [order]);
  assert.deepEqual(out.settled, [{ entrantIds: ["e2", "e1"] }], "the tie it was stated against has not moved");
  assert.deepEqual(
    out.rows.slice(0, 2).map((r) => r.entrantId),
    ["e2", "e1"]
  );
});

check("a stated order does not touch the pool table itself", () => {
  // Leave the pool results as is, and add a line instead. `groupStandings` is
  // the record of the pool and stays one — the wins and ippons a reader adds up
  // are unchanged, and `tied` still says the pool could not separate them.
  const { table } = groupAOfSample();
  const before = JSON.parse(JSON.stringify(table));
  const out = applyStatedOrder(table, [stated(table, ["e3", "e1"])]);
  assert.deepEqual(table, before, "the table passed in is not mutated");
  for (const row of out.rows) {
    const original = before.find((r) => r.entrantId === row.entrantId);
    assert.equal(row.wins, original.wins);
    assert.equal(row.points, original.points);
    assert.equal(row.tied, original.tied, "still flagged as a tie the pool could not settle");
  }
});

check("no stated order is not a stale one", () => {
  const { table } = groupAOfSample();
  const out = applyStatedOrder(table, undefined);
  assert.deepEqual(out.settled, []);
  assert.deepEqual(out.stale, [], "nothing was stated, so nothing has gone stale");
  assert.deepEqual(out.unsettled, [{ entrantIds: ["e3", "e1"] }], "sorted by name, still level");
  assert.deepEqual(out.rows.map((r) => r.entrantId), table.map((r) => r.entrantId));
});

// ── Tiebreaker matches, layer two ──────────────────────────────

/** A completed tiebreaker between two of a run's entrants. */
const tiebreak = (red, white, redIppons, whiteIppons) => ({
  ...completed(red, white, redIppons, whiteIppons),
  id: `tb-${red}-${white}`,
  stage: "tiebreak",
  groupLabel: "A",
});

check("a tiebreaker is a match that must decide, and is not drawn on the tree", () => {
  // The two questions that were the same test until Deciding is
  // the whole purpose of a tiebreaker, and it has no line into the finals
  // block, so the answers differ for the first time.
  assert.equal(isKnockoutStage("tiebreak"), true, "it must produce a winner");
  assert.deepEqual(
    knockoutMatches([{ stage: "tiebreak" }, { stage: "semifinal" }, { stage: "pool" }]),
    [{ stage: "semifinal" }],
    "and it is neither the matrix nor the bracket"
  );
});

check("a tiebreaker always has encho and hantei, whatever the division says", () => {
  // Junior Youth's own rules, read out of its division document: two minutes with
  // neither, and encho added only for the semifinal and the final. Inheriting
  // that would make every tiebreaker `unresolvable` — a match that must be
  // decided with no rule to decide it.
  const division = {
    kind: "individual",
    shiai: { minutes: 2, encho: false, hantei: false, semifinal: { minutes: 3, encho: {} } },
  };
  const pool = stageOutcomeRules(division, "pool");
  assert.equal(pool.mustDecide, false, "a pool match may stand level");
  assert.equal(pool.encho, false);

  const tb = stageOutcomeRules(division, "tiebreak");
  assert.equal(tb.mustDecide, true);
  assert.equal(tb.encho, true, "encho is forced on");
  assert.equal(tb.hantei, true, "and so is hantei — the answer when time is short");
  assert.equal(tb.unresolvable, false, "so it can always be settled on the floor");
  assert.equal(tb.minutes, 2, "length is still the division's own");
});

check("a tiebreaker is coded after its group, not its court", () => {
  const division = { name: "Junior Youth" };
  const one = codesFor(division, [
    { id: "p1", court: "D", sequence: 1, stage: "pool" },
    { id: "t1", court: "D", sequence: 2, stage: "tiebreak", groupLabel: "A" },
    { id: "sf", court: "D", sequence: 3, stage: "semifinal" },
  ]);
  assert.equal(one.get("t1"), "JYA-D", "one daihyosen in the group is unnumbered");
  assert.equal(one.get("p1"), "JYD1", "and the pool is untouched");
  assert.equal(one.get("sf"), "JYSF1");

  const three = codesFor(division, [
    { id: "t1", court: "D", sequence: 2, stage: "tiebreak", groupLabel: "A" },
    { id: "t2", court: "D", sequence: 3, stage: "tiebreak", groupLabel: "A" },
    { id: "t3", court: "D", sequence: 4, stage: "tiebreak", groupLabel: "A" },
  ]);
  assert.deepEqual(
    [three.get("t1"), three.get("t2"), three.get("t3")],
    ["JYA-D1", "JYA-D2", "JYA-D3"],
    "a three-way that got three matches numbers them"
  );

  const twoGroups = codesFor(division, [
    { id: "a1", court: "D", sequence: 1, stage: "tiebreak", groupLabel: "A" },
    { id: "b1", court: "D", sequence: 2, stage: "tiebreak", groupLabel: "B" },
  ]);
  assert.equal(twoGroups.get("a1"), "JYA-D", "each group counts its own");
  assert.equal(twoGroups.get("b1"), "JYB-D");
});

check("a fought tiebreaker decides the run, and beats a stated order", () => {
  // *"The tiebreaker match wins — the stated order is always worse than actual
  // match results."*
  const { table, entrants } = groupAOfSample();
  const order = stated(table, ["e1", "e3"]);
  // Larkspur beats Ingram in the daihyosen, the opposite of the stated order.
  const matches = [tiebreak("e3", "e1", 1, 0)];

  const out = applyStatedOrder(table, [order], { entrants, matches });
  assert.deepEqual(
    out.rows.map((r) => r.entrantId),
    ["e3", "e1", "e2"],
    "the match decided it"
  );
  assert.deepEqual(out.settled, [], "and the shunin line vanishes");
  assert.deepEqual(out.stale, [], "not stale — nothing was invalidated, a result simply won");
});

check("an unfought tiebreaker decides nothing and leaves the slot blank", () => {
  const { table, entrants } = groupAOfSample();
  const pending = { ...tiebreak("e3", "e1", 0, 0), state: "upcoming", score: undefined };
  const out = applyStatedOrder(table, undefined, { entrants, matches: [pending] });
  assert.deepEqual(out.settled, []);
  assert.deepEqual(out.unsettled, [{ entrantIds: ["e3", "e1"] }], "still a dead heat");
});

check("a drawn tiebreaker settles nothing, so layer three answers", () => {
  // A tiebreaker cannot honestly end level — `mustDecide` is true and both
  // encho and hantei are available — but if one is recorded level anyway, the
  // ladder must not invent an order from it.
  const { table, entrants } = groupAOfSample();
  const drawn = [tiebreak("e3", "e1", 0, 0)];
  const out = applyStatedOrder(table, [stated(table, ["e1", "e3"])], {
    entrants,
    matches: drawn,
  });
  assert.deepEqual(out.settled, [{ entrantIds: ["e1", "e3"] }], "the shunin's order stands");
  assert.deepEqual(
    out.rows.map((r) => r.entrantId),
    ["e1", "e3", "e2"]
  );
});

check("somebody who fought no tiebreaker is placed last, not ranked by one", () => {
  // **The rule that has to be stated, because the arithmetic gets it
  // backwards.** A three-way given one match: run `groupStandings` over the
  // tiebreak matches alone and the person who never fought has zero losses
  // against the one who fought and lost, so the absentee would outrank them.
  //
  // The organizer's rule: *"if you don't play in a 3 way tie, you are
  // automatically lowest position unless organizer changes it."*
  const entrants = entrantsFor(["Ayako", "Ben", "Chie"]);
  // Ayako beats Ben. Chie is not in it at all.
  const matches = [tiebreak("e1", "e2", 1, 0)];

  const decided = tiebreakOrder(entrants, ["e1", "e2", "e3"], matches);
  assert.equal(decided.decided, true);
  assert.deepEqual(decided.order, ["e1", "e2", "e3"], "the two who fought, then the one who did not");

  // And the naive reading, so the check fails loudly if the guard is lost.
  const naive = groupStandings(entrants, ["e1", "e2", "e3"], matches);
  assert.equal(naive[0].entrantId, "e1");
  assert.equal(naive[1].entrantId, "e3", "which is Chie, who never fought, ahead of Ben");
});

check("a last place nobody fought for is a default a stated order may move", () => {
  // The other half of the same rule. Being placed last for not playing is a
  // **default, not a result**, so *"unless organizer changes it"* has somewhere
  // to live — while a pairing that was actually fought still cannot be
  // contradicted.
  const entrants = entrantsFor(["Ayako", "Ben", "Chie"]);
  const table = cycleOfThree();
  // Ayako beat Ben. Chie fought nobody, so layer two puts her last.
  const matches = [tiebreak("e1", "e2", 1, 0)];

  const alone = applyStatedOrder(table, undefined, { entrants, matches });
  assert.deepEqual(
    alone.rows.map((r) => r.entrantId),
    ["e1", "e2", "e3"],
    "left to itself, the absentee is last"
  );

  // The shunin puts Chie first. That agrees with the one fought pairing —
  // Ayako is still above Ben — so it applies.
  const moved = applyStatedOrder(table, [stated(table, ["e3", "e1", "e2"])], {
    entrants,
    matches,
  });
  assert.deepEqual(
    moved.rows.map((r) => r.entrantId),
    ["e3", "e1", "e2"],
    "the organizer moved the default"
  );
  assert.deepEqual(moved.settled, [{ entrantIds: ["e3", "e1", "e2"] }], "and it is said out loud");

  // But an order putting Ben above Ayako contradicts a fought result, so it
  // vanishes and the matches decide.
  const contradicts = applyStatedOrder(table, [stated(table, ["e2", "e1", "e3"])], {
    entrants,
    matches,
  });
  assert.deepEqual(
    contradicts.rows.map((r) => r.entrantId),
    ["e1", "e2", "e3"],
    "a fought pairing cannot be overruled"
  );
  assert.deepEqual(contradicts.settled, [], "and the shunin line does not appear");
  assert.deepEqual(contradicts.stale, [], "nothing went stale — a result simply won");
});

check("only a direct head-to-head constrains a stated order", () => {
  // A cycle among three fought tiebreakers forbids nothing transitive: each
  // pairing is a result, and "A therefore beats C" is a deduction. Deducing it
  // would forbid the shunin from placing a cycle at all, which is the one case
  // layer three exists for.
  const run = ["e1", "e2", "e3"];
  const cycle = [tiebreak("e1", "e2", 1, 0), tiebreak("e2", "e3", 1, 0), tiebreak("e3", "e1", 1, 0)];
  const constraints = tiebreakConstraints(run, cycle);
  assert.equal(constraints.length, 3, "three results, three constraints");
  assert.deepEqual(constraints[0], ["e1", "e2"]);

  // And the cycle settles nothing, so the shunin still decides.
  const entrants = entrantsFor(["Ayako", "Ben", "Chie"]);
  const table = cycleOfThree();
  const out = applyStatedOrder(table, undefined, { entrants, matches: cycle });
  assert.deepEqual(
    out.unsettled,
    [{ entrantIds: ["e1", "e2", "e3"] }],
    "three more matches came back A-B-C-A, and nobody is separated"
  );
});

check("a tiebreaker in another group never speaks about this one", () => {
  const entrants = entrantsFor(["Ayako", "Ben", "Chie"]);
  const table = cycleOfThree();
  // A daihyosen between two people who are not in this run at all.
  const foreign = [{ ...tiebreak("e9", "e8", 1, 0), groupLabel: "B" }];
  assert.deepEqual(tiebreakMatchesOf(["e1", "e2", "e3"], foreign), []);
  const out = applyStatedOrder(table, undefined, { entrants, matches: foreign });
  assert.deepEqual(out.unsettled, [{ entrantIds: ["e1", "e2", "e3"] }], "still level");
});

check("a pool table never counts a tiebreaker", () => {
  // The rule: the matrix is the record of the
  // pool, and a daihyosen is a separate layer over it. Printing "Total Wins 2"
  // against somebody who won one pool match is the thing it refuses.
  const { entrants, matches } = groupAOfSample();
  const all = [...matches, tiebreak("e3", "e1", 1, 0)];
  assert.equal(poolMatchesOf(["e1", "e2", "e3"], all).length, 3, "three pool matches, not four");
  const table = groupStandings(entrants, ["e1", "e2", "e3"], poolMatchesOf(["e1", "e2", "e3"], all));
  const rrustemi = table.find((r) => r.entrantId === "e3");
  assert.equal(rrustemi.wins, 1, "the daihyosen win is not a pool win");
});

check("a run the daihyosen settled is reported as decided, not as stale", () => {
  // The organizer's ask, 2026-08-26: *"after the match or order is determined,
  // the text here on brackets should be updated to either show the match
  // results or the shunin-determined order."*
  //
  // And the bug behind it: `decided` is a third answer, and a screen that knows
  // only "settled or stale" filed a group that had just been settled on the
  // floor under **stale** — printing "a stated order no longer matches the pool
  // result" over the opposite of what happened.
  const { table, entrants } = groupAOfSample();
  const out = applyStatedOrder(table, undefined, {
    entrants,
    matches: [tiebreak("e3", "e1", 1, 0)],
  });
  assert.deepEqual(out.decided, [{ entrantIds: ["e3", "e1"] }], "the daihyosen decided it");
  assert.deepEqual(out.settled, [], "no shunin order was given");
  assert.deepEqual(out.stale, [], "and nothing went stale");
  assert.deepEqual(out.unsettled, [], "it is not still open either");
});

check("a shunin order and a daihyosen are never both reported for one run", () => {
  // Whichever decided it is the only thing said about it, so a matrix cannot
  // print two different orders for the same three people.
  const { table, entrants } = groupAOfSample();
  const agreeing = applyStatedOrder(table, [stated(table, ["e3", "e1"])], {
    entrants,
    matches: [tiebreak("e3", "e1", 1, 0)],
  });
  assert.equal(agreeing.settled.length + agreeing.decided.length, 1, "exactly one line");
  assert.deepEqual(agreeing.settled, [{ entrantIds: ["e3", "e1"] }], "the shunin's, where it agrees");

  const contradicting = applyStatedOrder(table, [stated(table, ["e1", "e3"])], {
    entrants,
    matches: [tiebreak("e3", "e1", 1, 0)],
  });
  assert.equal(contradicting.settled.length + contradicting.decided.length, 1);
  assert.deepEqual(contradicting.decided, [{ entrantIds: ["e3", "e1"] }], "the match, where it does not");
});

// ── Placings ────────────────────────────────────────────────────────────────

check("kendo awards two thirds, from the losing semifinalists", () => {
  const bracket = {
    id: "d",
    year: "2025",
    divisionId: "d",
    format: { type: "single-elim", splits: [{ label: "A", court: "A" }], finalStage: "inline", thirdPlace: false },
    status: "draft",
    entrants: entrantsFor(["One", "Two", "Three", "Four"]),
    manualEdits: 0,
  };
  const matches = [
    { ...completed("e1", "e3", 2, 0), stage: "semifinal" },
    { ...completed("e2", "e4", 2, 1), stage: "semifinal" },
    { ...completed("e1", "e2", 2, 1), stage: "final" },
  ];
  const placings = derivePlacings(division(), bracket, matches);
  assert.equal(placings.filter((p) => p.place === "first").length, 1);
  assert.equal(placings.filter((p) => p.place === "second").length, 1);
  assert.equal(placings.filter((p) => p.place === "third").length, 2, "kendo awards two thirds");
  assert.equal(placings.find((p) => p.place === "first").label, "One");
});

check("an undecided final proposes nothing rather than guessing", () => {
  const bracket = {
    id: "d",
    year: "2025",
    divisionId: "d",
    format: { type: "single-elim", splits: [{ label: "A", court: "A" }], finalStage: "inline", thirdPlace: false },
    status: "draft",
    entrants: entrantsFor(["One", "Two"]),
    manualEdits: 0,
  };
  const final = { ...completed("e1", "e2", 0, 0), stage: "final", state: "active", score: undefined };
  assert.deepEqual(derivePlacings(division(), bracket, [final]), []);
});

// ── Shinpan ─────────────────────────────────────────────────────────────────

const referee = (id, court, dojoAffiliation, role = "shinpan") => ({
  id,
  year: "2025",
  firstName: id,
  lastName: "Sensei",
  rank: { grade: "6-dan" },
  ...(dojoAffiliation ? { dojoAffiliation } : {}),
  ...(court ? { court } : {}),
  role,
  availableDayIds: ["sun"],
  order: 10,
});

check("a shinpan judging their own dojo's court is flagged", () => {
  const conflicts = shinpanConflicts(
    [referee("a", "A", "AKC"), referee("b", "B", "BAY")],
    { A: [{ dojoAbbrev: "AKC", divisions: ["Men's 3 Dan"] }], B: [{ dojoAbbrev: "AKC", divisions: [] }] }
  );
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].shinpanId, "a");
  assert.deepEqual(conflicts[0].divisions, ["Men's 3 Dan"]);
});

check("affiliation matching ignores case and covers both halves of a joint club", () => {
  const conflicts = shinpanConflicts([referee("a", "A", "akc/bay")], {
    A: [{ dojoAbbrev: "BAY", divisions: [] }],
  });
  assert.equal(conflicts.length, 1);
});

check("an unassigned shinpan cannot conflict with anything", () => {
  assert.deepEqual(shinpanConflicts([referee("a", null, "AKC")], { A: [{ dojoAbbrev: "AKC", divisions: [] }] }), []);
});

check("a court short of referees is reported", () => {
  const coverage = courtCoverage([referee("a", "A", null), referee("b", "A", null)], ["A", "B"]);
  assert.equal(coverage[0].short, SHINPAN_PER_COURT - 2);
  assert.equal(coverage[0].hasShunin, false, "nobody is in charge of court A");
  assert.equal(coverage[1].assigned, 0);
});

// ── Double elimination ───────────────────────────────────────────
//
// Everybody fights once, then winners are crossed against losers, then a
// knockout. **Not a losers' bracket** — `DoubleElimFormat` says why the name is
// kept anyway.
//
// The cross is the whole point and the thing worth pinning: pairing each winner
// against the loser of the *same* match is a rematch, and winners against
// winners puts the two strongest out of four into round two together while both
// losers go home.

const doubleElim = (extra = {}) =>
  division({
    format: { type: "double-elim", court: "A", finalStage: "inline", thirdPlace: false, ...extra },
  });

const drawDouble = (n) =>
  drawDivision({
    year: "2025",
    division: doubleElim(),
    entrants: Array.from({ length: n }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`)),
  });

check("everybody fights in the qualifying round", () => {
  const { matches } = drawDouble(8);
  const qualifying = matches.filter((m) => m.stage === "seeding");
  assert.equal(qualifying.length, 4, "four pairs from eight");
  const named = qualifying.flatMap((m) => [m.red.entrantId, m.white.entrantId]);
  assert.equal(new Set(named).size, 8, "everybody appears exactly once");
});

check("the crossing round pairs a winner with a loser of a DIFFERENT pair", () => {
  // The rule the format exists for. A winner meeting the loser of their own
  // match would be a rematch and nothing else.
  const { matches } = drawDouble(8);
  const crossing = matches.filter((m) => /__r\d+$/.test(m.id));
  assert.equal(crossing.length, 4);

  for (const m of crossing) {
    const winner = /^winner of (q\d+)$/.exec(m.red.sourceRef ?? "");
    const loser = /^loser of (q\d+)$/.exec(m.white.sourceRef ?? "");
    assert.ok(winner, `${m.id} red is not a winner reference`);
    assert.ok(loser, `${m.id} white is not a loser reference`);
    assert.notEqual(winner[1], loser[1], `${m.id} is a rematch of ${winner[1]}`);
  }
});

check("every qualifying match feeds exactly one winner slot and one loser slot", () => {
  // Nobody is used twice and nobody is dropped.
  const { matches } = drawDouble(8);
  const refs = matches
    .filter((m) => /__r\d+$/.test(m.id))
    .flatMap((m) => [m.red.sourceRef, m.white.sourceRef]);
  for (const i of [1, 2, 3, 4]) {
    assert.equal(refs.filter((r) => r === `winner of q${i}`).length, 1, `winner of q${i}`);
    assert.equal(refs.filter((r) => r === `loser of q${i}`).length, 1, `loser of q${i}`);
  }
});

check("the strongest are paired against the weakest, as in any seeded round", () => {
  const entrants = [
    entrant("Top", "D1", "7-dan"),
    entrant("Second", "D2", "5-dan"),
    entrant("Third", "D3", "3-dan"),
    entrant("Bottom", "D4", "1-kyu"),
  ];
  const { matches, bracket } = drawDivision({ year: "2025", division: doubleElim(), entrants });
  const q1 = matches.find((m) => m.id.endsWith("__q1"));
  const strongest = bracket.entrants.find((e) => e.seed === 1);
  const weakest = bracket.entrants.find((e) => e.seed === 4);
  assert.equal(q1.red.entrantId, strongest.id);
  assert.equal(q1.white.entrantId, weakest.id);
});

check("the match count matches the arithmetic the screens quote", () => {
  // Four pairs, four crossings, then a knockout of four.
  const { matches } = drawDouble(8);
  assert.equal(matches.length, 4 + 4 + 3);
  assert.equal(estimatedMatches({ format: doubleElim().format }, 8), matches.length);
});

check("the estimate agrees with the draw at every size", () => {
  for (const n of [4, 5, 6, 7, 8, 9, 12, 16]) {
    const { matches } = drawDouble(n);
    assert.equal(
      estimatedMatches({ format: doubleElim().format }, n),
      matches.length,
      `${n} entrants`
    );
  }
});

check("an odd entrant byes into the knockout, and it is reported", () => {
  // A bye past two matches is a real advantage; hiding it would be the problem.
  const { matches, problems } = drawDouble(5);
  assert.equal(matches.filter((m) => m.stage === "seeding").length, 2, "two pairs from five");
  assert.ok(problems.some((p) => /bye/i.test(p)), "the bye is not reported");
});

check("the bye is the top seed and stands in the knockout by name", () => {
  const { matches, bracket } = drawDouble(5);
  const top = bracket.entrants.find((e) => e.seed === 1);
  const standing = matches.filter((m) => m.red.entrantId === top.id || m.white.entrantId === top.id);
  assert.ok(standing.length > 0, "the bye never appears");
  assert.ok(
    !matches.some((m) => m.stage === "seeding" && (m.red.entrantId === top.id || m.white.entrantId === top.id)),
    "the bye is still fighting a qualifying match"
  );
});

check("it ends in exactly one final", () => {
  for (const n of [4, 6, 8, 12, 16]) {
    const { matches } = drawDouble(n);
    assert.equal(matches.filter((m) => m.stage === "final").length, 1, `${n} entrants`);
  }
});

check("too few entrants is refused with the format that would work", () => {
  // Three cannot be crossed, and saying so is more use than an empty bracket.
  for (const n of [2, 3]) {
    const { matches, problems } = drawDouble(n);
    assert.equal(matches.length, 0, `${n} should draw nothing`);
    assert.ok(problems.some((p) => /single-elimination/i.test(p)), `${n} suggests no alternative`);
  }
});

check("every generated match id is unique", () => {
  // Two matches sharing an id silently overwrite each other on write.
  for (const n of [4, 5, 8, 9, 16]) {
    const { matches } = drawDouble(n);
    const ids = matches.map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length, `${n} entrants`);
  }
});

// ── Report ──────────────────────────────────────────────────────────────────

check("a round-robin's clubmate pairings are not reported as collisions", () => {
  /**
   * In a group everybody meets everybody, so two clubmates *will* be drawn
   * against each other and no arrangement avoids it. Reporting those buried
   * the avoidable ones — across the sample card they were eleven of the
   * twelve, and a warning that is mostly noise is one nobody reads.
   */
  const div = division({
    format: { type: "round-robin", court: "A", groups: 1, advancePerGroup: 2, knockout: "none", finalStage: "inline" },
    shiai: { minutes: 2, encho: false, hantei: false },
  });
  const entrants = ["a", "b", "c", "d"].map((id) => ({
    kind: "individual",
    registrationId: id,
    label: `Person ${id}`,
    dojoAbbrev: "CDK",
    rankValue: 1,
  }));
  const { bracket, matches } = drawDivision({ year: "2025", division: div, entrants });
  assert.ok(matches.length > 0, "the group produced matches");
  assert.deepEqual(dojoCollisions(bracket.entrants, matches), [], "a group is not a collision");
});

check("a knockout separates clubmates in the first round", () => {
  // Two dojos, four each, in an eight-draw: every first-round pairing should
  // cross clubs.
  const div = division({
    format: { type: "single-elim", splits: [{ label: "A", court: "A" }], finalStage: "inline", thirdPlace: false },
    shiai: { minutes: 3, encho: false, hantei: true },
  });
  const entrants = [
    ...Array.from({ length: 4 }, (_, i) => ({ kind: "individual", registrationId: `s${i}`, label: `AKC ${i}`, dojoAbbrev: "AKC", rankValue: 4 })),
    ...Array.from({ length: 4 }, (_, i) => ({ kind: "individual", registrationId: `g${i}`, label: `BAY ${i}`, dojoAbbrev: "BAY", rankValue: 4 })),
  ];
  const { bracket, matches } = drawDivision({ year: "2025", division: div, entrants });
  const firstRound = matches.filter((m) => !m.red.sourceRef && !m.white.sourceRef);
  const clashes = dojoCollisions(bracket.entrants, matches).filter((c) =>
    firstRound.some((m) => m.id === c.matchId)
  );
  assert.equal(clashes.length, 0, clashes.map((c) => `${c.redLabel} v ${c.whiteLabel}`).join(", "));
});

// ── Laying a draw out as a tree ─────────────────────────────────────────────

check("matches are grouped into the columns a sheet is drawn in", () => {
  /**
   * Columns come from `sourceRef`, not from `stage`. Stage names how important
   * a match is; a two-split division has semifinals sitting in different
   * columns of their own sub-brackets, and grouping by stage would file a
   * four-entry split's first round beside a sixteen-entry one's.
   */
  const m = (slot, seq, red, white, redRef, whiteRef) => ({
    id: `d__${slot}`,
    sequence: seq,
    redLabel: red,
    whiteLabel: white,
    ...(redRef ? { redSourceRef: redRef } : {}),
    ...(whiteRef ? { whiteSourceRef: whiteRef } : {}),
  });

  const columns = bracketRounds("d", [
    m("r1m1", 1, "A", "B"),
    m("r1m2", 2, "C", "D"),
    m("r2m1", 3, "—", "—", "winner of r1m1", "winner of r1m2"),
  ]);

  assert.equal(columns.length, 2);
  assert.deepEqual(columns[0].matches.map((x) => x.sequence), [1, 2]);
  assert.deepEqual(columns[1].matches.map((x) => x.sequence), [3]);
});

check("a bye does not create a column of its own", () => {
  // "K. Oda vs Bye" is never generated, so a round can be shorter than the one
  // after it doubled. The layout must not invent a placeholder for it.
  const columns = bracketRounds("d", [
    { id: "d__r1m1", sequence: 1, redLabel: "A", whiteLabel: "B" },
    {
      id: "d__r2m1",
      sequence: 2,
      redLabel: "—",
      whiteLabel: "Seeded through",
      redSourceRef: "winner of r1m1",
    },
  ]);
  assert.equal(columns.length, 2);
  assert.equal(columns[1].matches.length, 1);
});

check("a dangling reference does not lose the match", () => {
  // A hand-edited document should render, not vanish.
  const columns = bracketRounds("d", [
    { id: "d__r2m1", sequence: 1, redLabel: "—", whiteLabel: "—", redSourceRef: "winner of gone" },
  ]);
  assert.equal(columns.length, 1);
  assert.equal(columns[0].matches.length, 1);
});

check("a real drawn division lays out with the final last", () => {
  const div = division({
    format: {
      type: "single-elim",
      splits: [{ label: "A", court: "A" }],
      finalStage: "inline",
      thirdPlace: false,
    },
    shiai: { minutes: 3, encho: false, hantei: true },
  });
  const entrants = Array.from({ length: 8 }, (_, i) => ({
    kind: "individual",
    registrationId: `r${i}`,
    label: `Person ${i}`,
    dojoAbbrev: "AAA",
    rankValue: 4,
  }));
  const { matches } = drawDivision({ year: "2025", division: div, entrants });

  const columns = bracketRounds(div.id, matches.map((x) => ({
    id: x.id,
    sequence: x.sequence,
    redLabel: x.red.label,
    whiteLabel: x.white.label,
    ...(x.red.sourceRef ? { redSourceRef: x.red.sourceRef } : {}),
    ...(x.white.sourceRef ? { whiteSourceRef: x.white.sourceRef } : {}),
  })));

  assert.deepEqual(columns.map((c) => c.matches.length), [4, 2, 1], "8 entrants is 4-2-1");
});

// ── Drawing a draw as a tree ────────────────────────────────────────────────

/** `TreeMatch`es for a drawn division, which is what both sheets lay out. */
const treeOf = (matches) =>
  matches.map((m) => ({
    id: m.id,
    sequence: m.sequence,
    redLabel: m.red.label,
    whiteLabel: m.white.label,
    ...(m.red.sourceRef ? { redSourceRef: m.red.sourceRef } : {}),
    ...(m.white.sourceRef ? { whiteSourceRef: m.white.sourceRef } : {}),
    ...(m.splitLabel ? { splitLabel: m.splitLabel } : {}),
  }));

const drawnElim = (count, splits = [{ label: "A", court: "A" }], extra = {}) =>
  drawDivision({
    year: "2025",
    division: singleElim(splits, extra),
    entrants: Array.from({ length: count }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`)),
  });

check("every entrant gets exactly one line, byes or no byes", () => {
  /**
   * The property the whole drawing rests on, and the one an even-spacing layout
   * could not hold. Eleven entrants in a draw of sixteen is five byes; nobody
   * fights one, so the rounds come out 3-4-2-1 rather than 8-4-2-1. Laying out
   * by *leaves* rather than by round makes that a non-event: each competitor
   * takes one row, whichever round they enter at.
   */
  for (const count of [2, 3, 5, 8, 11, 17, 32]) {
    const { matches } = drawnElim(count);
    const diagram = bracketDiagram("test-division", treeOf(matches));
    assert.equal(diagram.rows, count, `${count} entrants should be ${count} rows`);
    assert.equal(diagram.slots.length, count, `${count}: a slot per row`);
    assert.deepEqual(
      diagram.slots.map((s) => s.row),
      Array.from({ length: count }, (_, i) => i),
      `${count}: rows should be consecutive from 0`
    );
  }
});

check("nobody is drawn twice, and nobody is left off", () => {
  const { bracket, matches } = drawnElim(11);
  const diagram = bracketDiagram("test-division", treeOf(matches));
  assert.deepEqual(
    diagram.slots.map((s) => s.label).sort(),
    bracket.entrants.map((e) => e.label).sort()
  );
});

check("a competitor who drew a bye is a line that starts further in", () => {
  // Five in a draw of eight: three byes. The seeds that carried get their own
  // row like everybody else, and their line runs across to a later column —
  // which is exactly how the Men's Kyu sheet draws Emery Cromwell.
  const { matches } = drawnElim(5);
  const tree = treeOf(matches);
  const diagram = bracketDiagram("test-division", tree);

  const firstRound = tree.filter((m) => !m.redSourceRef && !m.whiteSourceRef);
  assert.ok(firstRound.length < 4, "five entrants cannot fill a first round of four");
  assert.equal(diagram.rows, 5);

  // At least one line has to reach past the first column of junctions, or
  // somebody's bye went missing.
  const carried = diagram.joins.filter((j) => j.column > 1 && (j.redFrom === 0 || j.whiteFrom === 0));
  assert.ok(carried.length >= 1, "a bye should leave a name feeding a later column");
});

check("a junction sits halfway between the two things it joins", () => {
  // What makes the drawing read as a tree rather than as two lists. Checked at
  // sizes that are not powers of two, because those are the ones with byes.
  for (const count of [5, 11, 13]) {
    const { matches } = drawnElim(count);
    const { joins } = bracketDiagram("test-division", treeOf(matches));
    for (const join of joins) {
      assert.equal(join.y, (join.redY + join.whiteY) / 2, `${count}: ${join.id} is off centre`);
    }
  }
});

check("every line runs left to right", () => {
  // A line that came from a column at or right of its own junction would double
  // back on itself, which is unreadable and means the depths are wrong.
  for (const count of [5, 11, 17]) {
    const { matches } = drawnElim(count);
    const { joins, columns } = bracketDiagram("test-division", treeOf(matches));
    for (const join of joins) {
      assert.ok(join.redFrom < join.column, `${count}: ${join.id} red line runs backwards`);
      assert.ok(join.whiteFrom < join.column, `${count}: ${join.id} white line runs backwards`);
      assert.ok(join.column <= columns, `${count}: ${join.id} is past the last column`);
    }
  }
});

check("exactly one junction ends the tree, and it draws the winner's line", () => {
  const { matches } = drawnElim(11);
  const { joins } = bracketDiagram("test-division", treeOf(matches));
  const roots = joins.filter((j) => j.root);
  assert.equal(roots.length, 1, "one split has one last match");
  assert.equal(
    roots[0].column,
    Math.max(...joins.map((j) => j.column)),
    "the last match should be the rightmost"
  );
});

// -- Who advanced, written on the line ---------------------------------------

/** `treeOf`, plus a result on the matches named. `won` is `{ id: "red" | "white" }`. */
const treeWon = (matches, won) =>
  treeOf(matches).map((m) => (won[m.id] ? { ...m, winner: won[m.id] } : m));

check("an unfought draw writes nobody on any line", () => {
  const { matches } = drawnElim(8);
  for (const join of bracketDiagram("test-division", treeOf(matches)).joins) {
    assert.equal(join.advance, undefined, join.id);
  }
});

check("a decided junction carries the winner's own label", () => {
  const { matches } = drawnElim(8);
  const first = treeOf(matches).find((m) => !m.redSourceRef && !m.whiteSourceRef);
  const drawn = bracketDiagram("test-division", treeWon(matches, { [first.id]: "red" }));
  const join = drawn.joins.find((j) => j.id === first.id);
  assert.equal(join.advance.label, first.redLabel);

  // The other way round, from the same tree, so this cannot pass by picking a
  // side and being lucky about which name sits there.
  const other = bracketDiagram("test-division", treeWon(matches, { [first.id]: "white" }));
  assert.equal(other.joins.find((j) => j.id === first.id).advance.label, first.whiteLabel);
});

check("a draw advances nobody, because nobody advanced", () => {
  // Real in pool play, never in a knockout — and the slot it feeds has to stay
  // waiting, which is what makes an organizer settle it rather than the sheet
  // quietly picking somebody.
  const { matches } = drawnElim(8);
  const first = treeOf(matches).find((m) => !m.redSourceRef && !m.whiteSourceRef);
  const drawn = bracketDiagram("test-division", treeWon(matches, { [first.id]: "draw" }));
  assert.equal(drawn.joins.find((j) => j.id === first.id).advance, undefined);
});

check("the line says which corner of the next match the winner takes", () => {
  /**
   * The point of carrying `side` at all: a competitor is red in one round and
   * white in the next, and which tasuki to wear is a question nothing else on
   * the public site answers. Red is the upper of a pair, so the two feeders of
   * any junction must take different sides.
   */
  const { matches } = drawnElim(8);
  const tree = treeOf(matches);
  const won = Object.fromEntries(tree.map((m) => [m.id, "red"]));
  const { joins } = bracketDiagram("test-division", treeWon(matches, won));

  for (const parent of tree) {
    const feeders = ["redSourceRef", "whiteSourceRef"]
      .map((key) => feederIdOf("test-division", parent[key]))
      .filter(Boolean);
    if (feeders.length !== 2) continue;
    const sides = feeders.map((id) => joins.find((j) => j.id === id).advance.side);
    assert.deepEqual(sides, ["red", "white"], `${parent.id} feeds two of the same colour`);
  }
});

check("the last match names a winner and no next side", () => {
  const { matches } = drawnElim(8);
  const tree = treeOf(matches);
  const won = Object.fromEntries(tree.map((m) => [m.id, "white"]));
  const { joins } = bracketDiagram("test-division", treeWon(matches, won));

  const root = joins.find((j) => j.root);
  assert.ok(root.advance.label, "somebody won the division");
  assert.equal(root.advance.side, undefined, "there is no round after the last one");
});

check("a bye is not a junction, so it advances nobody by itself", () => {
  /**
   * Eleven entrants: whoever drew a bye reaches their first *fought* match
   * without a junction behind them. Their name is an entry slot, and the sheet
   * must not invent a result for a match nobody had.
   */
  const { matches } = drawnElim(11);
  const { joins, slots } = bracketDiagram("test-division", treeOf(matches));
  assert.equal(joins.length, 10, "eleven entrants need ten matches");
  assert.equal(slots.length, 11, "and every one of them is a line");
  assert.ok(slots.some((slot) => slot.sourceRef == null && slot.row > 1));
});

check("a result that changes rewrites the line rather than adding one", () => {
  // The whole reason the winner is a field on the match and the label is not:
  // correcting a result must not be able to leave two names on one line.
  const { matches } = drawnElim(8);
  const first = treeOf(matches).find((m) => !m.redSourceRef && !m.whiteSourceRef);
  const red = bracketDiagram("test-division", treeWon(matches, { [first.id]: "red" }));
  const white = bracketDiagram("test-division", treeWon(matches, { [first.id]: "white" }));
  assert.equal(red.joins.length, white.joins.length);
  assert.notEqual(
    red.joins.find((j) => j.id === first.id).advance.label,
    white.joins.find((j) => j.id === first.id).advance.label
  );
});

check("a result changes nothing about where anything is drawn", () => {
  /**
   * Geometry and outcome are independent, and this is the assertion that keeps
   * them so. A sheet that reflowed when a court entered a score would move a
   * competitor's own line under them while they were looking at it.
   */
  const { matches } = drawnElim(11);
  const tree = treeOf(matches);
  const won = Object.fromEntries(tree.map((m, i) => [m.id, i % 2 ? "white" : "red"]));
  const blank = bracketDiagram("test-division", tree);
  const scored = bracketDiagram("test-division", treeWon(matches, won));

  assert.deepEqual(scored.slots, blank.slots);
  assert.equal(scored.rows, blank.rows);
  assert.equal(scored.columns, blank.columns);
  // Compared field by field rather than by omitting `advance`, so a new key on
  // `DiagramJoin` has to be added here deliberately instead of slipping through.
  const geometry = (join) => [
    join.id,
    join.column,
    join.y,
    join.redY,
    join.redFrom,
    join.whiteY,
    join.whiteFrom,
    join.root,
  ];
  assert.deepEqual(scored.joins.map(geometry), blank.joins.map(geometry));
});

check("the sheet's short name initials the given name, for everybody", () => {
  // Not a privacy rule — that is `mayMatchFullName` and it decides what a
  // search may reach. This is room: the organizer asked for the short form
  // across the sheet so a phone has space for the rounds.
  assert.equal(shortName("Reese Fairbanks-Zabriskie"), "R. Fairbanks-Zabriskie");
  assert.equal(shortName("Georgie Delacroix de la Rosa"), "G. Delacroix de la Rosa");
  assert.equal(shortName("Madonna"), "Madonna");
});

check("shortening an already-abbreviated name changes nothing", () => {
  // The "K. Oda" -> "K. O." hazard documented, and the "Tat. Kasai"
  // -> "T. Kasai" one added. `initialOf` returns an
  // already-abbreviated token unchanged whether it is one letter or four, which
  // is what lets the public pages hand this component a settled name.
  assert.equal(shortName("K. Oda"), "K. Oda");
  assert.equal(shortName(shortName("Kenji Oda")), "K. Oda");
  assert.equal(shortName("Tat. Kasai"), "Tat. Kasai");
  assert.equal(shortName(shortName("Tat. Kasai")), "Tat. Kasai");
});

check("the surname is the same split every other rule here uses", () => {
  assert.equal(surnameOf("Reese Fairbanks-Zabriskie"), "Fairbanks-Zabriskie");
  assert.equal(surnameOf("K. Oda"), "Oda");
  assert.equal(surnameOf("Tat. Kasai"), "Kasai");
  // A surname of several words survives whole — the case a "last token" rule
  // would get wrong while agreeing on every ordinary name.
  assert.equal(surnameOf("Georgie Delacroix de la Rosa"), "Delacroix de la Rosa");
  // Nothing to drop is better than nothing at all.
  assert.equal(surnameOf("Madonna"), "Madonna");
  assert.equal(surnameOf("  Kenji   Oda  "), "Oda");
});

check("an advancing line keeps the surname until two in the draw share one", () => {
  // The junction column is 6rem and the surname is what fits; the
  // published short form is the fallback, and only for the names that collide,
  // so one crowded division does not widen every other one.
  const forms = junctionNames([
    "Tat. Kasai",
    "Tak. Kasai",
    "R. Fairbanks-Zabriskie",
    "K. Oda",
  ]);

  assert.equal(forms.get("Tat. Kasai"), "Tat. Kasai");
  assert.equal(forms.get("Tak. Kasai"), "Tak. Kasai");
  assert.equal(forms.get("R. Fairbanks-Zabriskie"), "Fairbanks-Zabriskie");
  assert.equal(forms.get("K. Oda"), "Oda");

  // A draw with no collision in it is the surname throughout — the whole point
  // of judging this inside the one bracket.
  const quiet = junctionNames(["K. Oda", "R. Fairbanks-Zabriskie"]);
  assert.equal(quiet.get("K. Oda"), "Oda");

  // Folded, so "Ōta" and "Ota" collide rather than sitting side by side looking
  // identical on the line.
  const folded = junctionNames(["K. Ōta", "M. Ota"]);
  assert.equal(folded.get("K. Ōta"), "K. Ōta");
  assert.equal(folded.get("M. Ota"), "M. Ota");
});

check("a column is where a match sits, not when it is fought", () => {
  /**
   * Eleven entrants: two seeds who both drew byes meet each other, and that
   * match is nobody's *second* round even though it is fought in one — neither
   * side waits on a result, so it belongs in the first column of junctions.
   * Columns come from `sourceRef`; a match with no feeders is column 1 whatever
   * round the generator produced it in.
   */
  const { matches } = drawnElim(11);
  const tree = treeOf(matches);
  assert.equal(tree.length, 10, "eleven entrants need ten matches");
  assert.deepEqual(
    bracketRounds("test-division", tree).map((c) => c.matches.length),
    [4, 3, 2, 1]
  );
  assert.equal(bracketDiagram("test-division", tree).columns, 4);
});

check("four splits are four blocks, and the finals come last", () => {
  const { matches } = drawnElim(16, [
    { label: "A", court: "A" },
    { label: "B", court: "B" },
    { label: "C", court: "C" },
    { label: "D", court: "D" },
  ]);
  const blocks = bracketBlocks(treeOf(matches));
  assert.deepEqual(
    blocks.map((b) => b.splitLabel),
    ["A", "B", "C", "D", null],
    "one block per split, and the converging matches after them"
  );
  // Each split is its own little bracket and is laid out on its own.
  for (const block of blocks.slice(0, 4)) {
    const diagram = bracketDiagram("test-division", block.matches);
    assert.equal(diagram.rows, 4, `split ${block.splitLabel} holds four of the sixteen`);
  }
});

check("the finals block draws the semifinals feeding the final", () => {
  const { matches } = drawnElim(
    16,
    [
      { label: "A", court: "A" },
      { label: "B", court: "B" },
      { label: "C", court: "C" },
      { label: "D", court: "D" },
    ],
    { thirdPlace: true }
  );
  const finals = bracketBlocks(treeOf(matches)).find((b) => b.splitLabel === null);
  const diagram = bracketDiagram("test-division", finals.matches);

  // Two semifinals in column 1, the final in column 2 fed by both of them.
  const final = diagram.joins.find((j) => j.column === 2);
  assert.ok(final, "the final should sit a column right of the semifinals");
  assert.equal(final.redFrom, 1, "the final is fed by a semifinal, not by a name");
  assert.equal(final.whiteFrom, 1);

  // The third-place match feeds nothing and waits on two losers, so it is a
  // root of its own with both lines starting at the names.
  const third = diagram.joins.find((j) => j.root && j.id !== final.id);
  assert.ok(third, "third place should be drawn, not dropped");
  assert.equal(third.redFrom, 0);
});

check("a slot nobody has qualified for yet says how it gets filled", () => {
  // "Winner of A" and "A1" name a position, not a match, so they are lines of
  // their own with the ref carried through for the sheet to print.
  const { matches } = drawnElim(8, [
    { label: "A", court: "A" },
    { label: "B", court: "B" },
  ]);
  const finals = bracketBlocks(treeOf(matches)).find((b) => b.splitLabel === null);
  const { slots } = bracketDiagram("test-division", finals.matches);
  assert.deepEqual(
    slots.map((s) => s.sourceRef),
    ["winner of A", "winner of B"]
  );
});

check("a dangling reference is drawn rather than dropped", () => {
  // A hand-edited document should render. The ref cannot be resolved, so the
  // slot falls back to being a name on the left.
  const { slots, joins, rows } = bracketDiagram("d", [
    { id: "d__r2m1", sequence: 1, redLabel: "—", whiteLabel: "Someone", redSourceRef: "winner of gone" },
  ]);
  assert.equal(rows, 2);
  assert.equal(joins.length, 1);
  assert.equal(slots[0].sourceRef, "winner of gone");
});

check("a draw that feeds itself is drawn rather than hung", () => {
  // Cannot be generated; a hand-edited document can hold it, and a page that
  // spins is worse than one that draws something slightly odd.
  const { joins, rows } = bracketDiagram("d", [
    { id: "d__a", sequence: 1, redLabel: "—", whiteLabel: "—", redSourceRef: "winner of b" },
    { id: "d__b", sequence: 2, redLabel: "—", whiteLabel: "—", redSourceRef: "winner of a" },
  ]);
  assert.equal(joins.length, 2, "both matches should still be drawn");
  assert.ok(rows > 0);
});

// ── The knockout that hangs off a group table ───────────────────────────────

const drawnGroups = (count, format) =>
  drawDivision({
    year: "2025",
    division: division({ format }),
    entrants: Array.from({ length: count }, (_, i) => entrant(`P${i + 1}`, `D${i + 1}`)),
  });

const ROUND_ROBIN = {
  type: "round-robin",
  court: "D",
  groups: 2,
  advancePerGroup: 2,
  knockout: "semis-and-final",
  finalStage: "inline",
};

check("the table and the bracket are separated by stage", () => {
  const { matches } = drawnGroups(7, ROUND_ROBIN);
  const knockout = knockoutMatches(matches);
  assert.equal(matches.length - knockout.length, 9, "nine pool matches across the two groups");
  assert.deepEqual(
    knockout.map((m) => m.stage),
    ["semifinal", "semifinal", "final"]
  );
});

check("a two-group knockout draws A1-B2 and B1-A2 into the final", () => {
  /**
   * The other half of the sheet. The matrix decides who is 1st and 2nd and the
   * bracket under it is where the division is decided — the Girls Senior
   * Youth sheet prints the matrix with `1 — Final* — 2` beneath it.
   */
  const { matches } = drawnGroups(7, ROUND_ROBIN);
  const diagram = bracketDiagram("test-division", treeOf(knockoutMatches(matches)));

  // Four positions waiting on the table, in the order they are drawn.
  assert.deepEqual(
    diagram.slots.map((s) => s.sourceRef),
    ["A1", "B2", "B1", "A2"]
  );
  assert.equal(diagram.rows, 4);
  // Two semifinals in column 1, the final in column 2 fed by both.
  const final = diagram.joins.find((j) => j.column === 2);
  assert.ok(final, "the final should sit a column right of the semifinals");
  assert.equal(final.redFrom, 1);
  assert.equal(final.whiteFrom, 1);
  assert.equal(diagram.joins.filter((j) => j.column === 1).length, 2);
});

check("one group with a final draws the two who come out of the table", () => {
  const { matches } = drawnGroups(4, { ...ROUND_ROBIN, groups: 1, knockout: "final" });
  const diagram = bracketDiagram("test-division", treeOf(knockoutMatches(matches)));
  assert.deepEqual(
    diagram.slots.map((s) => s.sourceRef),
    ["1st in the table", "2nd in the table"]
  );
  assert.equal(diagram.joins.length, 1, "a single final is one junction");
  assert.equal(diagram.columns, 1);
});

check("a seeded knockout draws the seeds crossed, 1v4 and 3v2", () => {
  // The Women's Senior sheet: a `Seed #` column of 1, 4, 3, 2 meeting at
  // SF1 and SF2, then the final. The crossing is what keeps the top two apart.
  const { matches } = drawnGroups(6, {
    type: "seeded",
    court: "C",
    seedingMatches: "round-robin",
    seedCount: 4,
    finalStage: "inline",
  });
  const diagram = bracketDiagram("test-division", treeOf(knockoutMatches(matches)));
  assert.deepEqual(
    diagram.slots.map((s) => s.sourceRef),
    ["seed 1", "seed 4", "seed 3", "seed 2"]
  );
  assert.equal(diagram.joins.length, 3, "two semifinals and a final");
});

check("a group with no knockout draws no bracket at all", () => {
  // The table *is* the result. There is nothing to draw and the sheet should
  // not invent an empty junction.
  const { matches } = drawnGroups(4, { ...ROUND_ROBIN, groups: 1, knockout: "none" });
  assert.deepEqual(knockoutMatches(matches), []);
});

check("the drawing is deterministic", () => {
  // Same reason the draw is: an organizer who reloads the bracket screen must
  // not get a sheet with the names in a different order.
  const { matches } = drawnElim(11);
  assert.deepEqual(
    bracketDiagram("test-division", treeOf(matches)),
    bracketDiagram("test-division", treeOf(matches))
  );
});

// ── The transcription, against the pages it was read from ──────────────────
//
// `scripts/data/printed-sample.mjs` holds two readings of the same sheet: the
// lines, and the numbered matches printed at the junctions. Only the first is
// used to draw. This asserts the first produces the second — which is what
// catches a mis-read bye, the error that silently changes who fights whom.

check("every transcribed sheet is a whole bracket", () => {
  for (const [divisionId, printed] of Object.entries(PRINTED_SAMPLE)) {
    for (const [label, split] of Object.entries(printed.splits)) {
      const people = split.lines.filter(Boolean).length;
      assert.ok(
        Number.isInteger(Math.log2(split.lines.length)),
        `${divisionId} ${label}: ${split.lines.length} lines is not a power of two`
      );
      assert.equal(
        split.matches.length,
        people - 1,
        `${divisionId} ${label}: ${people} entrants need ${people - 1} matches`
      );
      assert.equal(
        new Set(split.lines.filter(Boolean)).size,
        people,
        `${divisionId} ${label}: a name is on two lines`
      );
    }
  }
});

check("the transcribed lines produce the matches the program printed", () => {
  for (const [divisionId, printed] of Object.entries(PRINTED_SAMPLE)) {
    const splits = Object.keys(printed.splits);
    const names = splits.flatMap((label) => printed.splits[label].lines.filter(Boolean));
    const { matches, problems } = drawDivision({
      year: "2025",
      division: division({
        id: divisionId,
        format: {
          type: "single-elim",
          thirdPlace: false,
          finalStage: "inline",
          splits: splits.map((label, i) => ({ label, court: "ABCD"[i] })),
        },
      }),
      // Every dojo distinct: the placement replaces `separateDojos`, and this
      // asserts it is the transcription being drawn and nothing else.
      entrants: names.map((name, i) => entrant(name, `D${i}`)),
      placement: Object.fromEntries(splits.map((l) => [l, printed.splits[l].lines])),
    });
    assert.deepEqual(problems, [], `${divisionId}: ${problems.join("; ")}`);

    /** Everybody underneath a side of a match, as one sorted string. */
    const bySlot = new Map(matches.map((m) => [m.id.split("__")[1], m]));
    const feeding = (side) => {
      if (side.label && side.kind !== "tbd") return [side.label];
      const slot = (side.sourceRef ?? "").replace(/^winner of /, "");
      const match = bySlot.get(slot);
      // "winner of A" — a whole court, feeding the cross-court semifinal the
      // page draws in the middle and gives no number to. Opaque on purpose.
      if (!match) return [side.sourceRef ?? "?"];
      return [...feeding(match.red), ...feeding(match.white)];
    };
    const drawn = matches.map((m) =>
      [feeding(m.red).sort().join("+"), feeding(m.white).sort().join("+")].join(" v ")
    );

    for (const [label, split] of Object.entries(printed.splits)) {
      const byNumber = new Map(split.matches.map(([n, red, white]) => [n, [red, white]]));
      const resolve = (entry) => {
        if (!/^w\d+$/.test(entry)) return [entry];
        const pair = byNumber.get(Number(entry.slice(1)));
        assert.ok(pair, `${divisionId} ${label}: match ${entry} is not on the sheet`);
        return [...resolve(pair[0]), ...resolve(pair[1])];
      };
      for (const [n, red, white] of split.matches) {
        const printedPair = [resolve(red).sort().join("+"), resolve(white).sort().join("+")].join(" v ");
        assert.ok(
          drawn.includes(printedPair),
          `${divisionId} ${label}: printed match ${n} (${red} v ${white}) is not in the draw`
        );
      }
    }

    // And nothing extra: a split bracket adds the semifinals and final the
    // page draws in the middle, which are the only matches without a number.
    const crossCourt = splits.length > 1 ? (splits.length >= 4 ? 3 : 1) : 0;
    assert.equal(
      matches.length,
      Object.values(printed.splits).reduce((n, s) => n + s.matches.length, 0) + crossCourt,
      `${divisionId}: the draw has matches the page does not print`
    );
  }
});

check("a transcribed sheet is drawn in the order the page prints it", () => {
  // The pairings can be right while the sheet reads in a different order —
  // `bracketDiagram` lays a block out from the matches, not from the lines. A
  // competitor finds themselves on the paper by reading down it, so this is the
  // half of "matches the program" that the tree alone does not settle.
  for (const [divisionId, printed] of Object.entries(PRINTED_SAMPLE)) {
    const splits = Object.keys(printed.splits);
    const names = splits.flatMap((label) => printed.splits[label].lines.filter(Boolean));
    const { matches } = drawDivision({
      year: "2025",
      division: division({
        id: divisionId,
        format: {
          type: "single-elim",
          thirdPlace: false,
          finalStage: "inline",
          splits: splits.map((label, i) => ({ label, court: "ABCD"[i] })),
        },
      }),
      entrants: names.map((name, i) => entrant(name, `D${i}`)),
      placement: Object.fromEntries(splits.map((l) => [l, printed.splits[l].lines])),
    });

    for (const label of splits) {
      const subset = matches.filter((m) =>
        splits.length > 1 ? m.splitLabel === label : m.splitLabel === undefined
      );
      const drawn = bracketDiagram(divisionId, treeOf(subset))
        .slots.filter((slot) => slot.label && slot.label !== "—")
        .sort((a, b) => a.row - b.row)
        .map((slot) => slot.label);
      assert.deepEqual(
        drawn,
        printed.splits[label].lines.filter(Boolean),
        `${divisionId} ${label} does not read down the page in the printed order`
      );
    }
  }
});

check("the seeding matches fought are a ring, not a round-robin", () => {
  for (const [divisionId, printed] of Object.entries(PRINTED_SAMPLE_SEEDING)) {
    const { matches } = printed;
    const people = new Set(matches.flatMap(([, red, white]) => [red, white]));
    assert.equal(people.size, 5, `${divisionId}: five people`);
    assert.equal(
      matches.length,
      5,
      `${divisionId}: five matches, where everybody-meets-everybody is ten`
    );
    for (const person of people) {
      const fought = matches.filter(([, red, white]) => red === person || white === person);
      assert.equal(fought.length, 2, `${divisionId}: ${person} fights twice`);
    }
    // Nobody meets the same neighbour twice, which is what makes it a ring
    // rather than two people fighting a series.
    const pairs = matches.map(([, red, white]) => [red, white].sort().join(" v "));
    assert.equal(new Set(pairs).size, 5, `${divisionId}: a pairing is repeated`);
    assert.equal(printed.format.seedingMatches, "manual", `${divisionId}: listed by hand`);
  }
});

// ── A club's assumed team strength (2026-08-24) ────────────────────────────
//
// "Seed teams by last years place and then by assumed ranking (based on the
// dojos highest ranked members etc)." The strength comes from the club's
// registered people, not from the team's members — team membership is usually
// empty by the time a bracket is drawn, and that is on purpose.

const RV = { hachidan: 8, rokudan: 6, godan: 5, yondan: 4, nidan: 2, ikkyu: -1 };

check("A takes the club's best grades, B what is left", () => {
  // Ten people, teams of five: A is assumed to be the top five, B the next.
  const grades = [RV.hachidan, RV.rokudan, RV.godan, RV.yondan, RV.nidan, RV.nidan, RV.ikkyu, RV.ikkyu, RV.ikkyu, RV.ikkyu];
  assert.deepEqual(assumedTeamStrengths(grades, 5, 2), [RV.hachidan, RV.nidan]);
});

check("A is never weaker than B", () => {
  // Falls out of the slicing rather than being enforced, which is why the
  // letter never had to be encoded anywhere.
  for (const n of [1, 2, 3, 4]) {
    const grades = [8, 6, 5, 4, 3, 2, 1, -1, -2, -3, -4, -5, -6, -7, -8];
    const out = assumedTeamStrengths(grades, 5, n);
    for (let i = 1; i < out.length; i += 1) assert.ok(out[i - 1] >= out[i]);
  }
});

check("a club with one team is assumed at its best grade", () => {
  assert.deepEqual(assumedTeamStrengths([RV.godan, RV.ikkyu, RV.nidan], 5, 1), [RV.godan]);
});

check("youth slices in threes", () => {
  assert.deepEqual(assumedTeamStrengths([5, 4, 3, 2, 1], 3, 2), [5, 2]);
});

check("a team the club has nobody left for seeds at the bottom", () => {
  // Declaring three teams from six people leaves the third with nothing to
  // assume from. It must not inherit the previous slice's strength, and it must
  // not land above a team of kyu grades either — the floor is `RANK_VALUE.none`.
  assert.deepEqual(assumedTeamStrengths([6, 5, 4, 3, 2, 1], 5, 3), [6, 1, -8]);
  assert.ok(assumedTeamStrengths([], 5, 1)[0] < assumedTeamStrengths([-1], 5, 1)[0]);
});

check("a club with nobody entered assumes nothing", () => {
  assert.deepEqual(assumedTeamStrengths([], 5, 2), [-8, -8]);
});

check("the assumption is comparable across clubs", () => {
  // The point of using real grades rather than the letter: a club with a
  // hachidan outseeds one with only kyu grades, which a letter cannot express.
  const strong = assumedTeamStrengths([RV.hachidan, RV.godan], 5, 1)[0];
  const weak = assumedTeamStrengths([RV.ikkyu, RV.ikkyu], 5, 1)[0];
  assert.ok(strong > weak);
});


// ── Seeded pools ────────────────────────────────────────────────────────────
//
// The format as an organizer who runs it every year described it:
// 24 entrants make 8 pools, seeds snaked across them, top two of each into a
// knockout where the winner of pool 1 meets the runner-up from pool 8.

const poolsFormat = (overrides = {}) => ({
  type: "seeded-pools",
  court: "A",
  poolSize: 3,
  advancePerPool: 2,
  finalStage: "inline",
  thirdPlace: false,
  ...overrides,
});

/** Distinct clubs, so the club-spreading pass has nothing to do. */
const numbered = (n) =>
  Array.from({ length: n }, (_, i) => {
    const tag = String(i + 1).padStart(2, "0");
    return entrant(`P${tag}`, `D${tag}`);
  });

const labelsOfGroup = (bracket, index) => {
  const byId = new Map(bracket.entrants.map((e) => [e.id, e.label]));
  return bracket.groups[index].entrantIds.map((id) => byId.get(id));
};

check("24 entrants at a target of three make 8 pools", () => {
  assert.equal(poolCountFor(24, 3), 8);
});

check("a remainder widens a pool rather than opening one nobody can fight in", () => {
  // 25 is 8 pools — seven of three and one of four — not 9, the last of which
  // would hold one person.
  assert.equal(poolCountFor(25, 3), 8);
  assert.equal(poolCountFor(26, 3), 8);
  assert.equal(poolCountFor(23, 3), 7);
});

check("one pool is never the answer — that is a round-robin", () => {
  assert.equal(poolCountFor(3, 3), 2);
  assert.equal(poolCountFor(1, 3), 2);
});

check("the snake puts one strong, one middling and one weak in each pool", () => {
  const { bracket } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat() }),
    entrants: numbered(24),
  });
  assert.equal(bracket.groups.length, 8);
  // Seeds 1-8 across pools A-H, seeds 9-16 back across H-A, 17-24 across again.
  assert.deepEqual(labelsOfGroup(bracket, 0), ["P01", "P16", "P17"]);
  assert.deepEqual(labelsOfGroup(bracket, 7), ["P08", "P09", "P24"]);
});

check("pool winners take the top seed slots and runners-up the rest", () => {
  const slots = qualifierSlots(8, 2);
  for (let pool = 1; pool <= 8; pool += 1) {
    const winner = slots.find((s) => s.pool === pool && s.place === 1);
    const runner = slots.find((s) => s.pool === pool && s.place === 2);
    assert.equal(winner.seedSlot, pool, `pool ${pool} winner`);
    assert.equal(runner.seedSlot, 8 + pool, `pool ${pool} runner-up`);
  }
});

check("the winner of pool 1 meets the runner-up from pool 8", () => {
  // The rule as it was described, and the reason for the crossing: 1 v 8,
  // 2 v 7, 3 v 6, 4 v 5.
  for (const { red, white } of qualifierPairings(qualifierSlots(8, 2))) {
    const winner = [red, white].find((q) => q.place === 1);
    const runner = [red, white].find((q) => q.place === 2);
    assert.ok(winner && runner, "a first-round match that is not winner v runner-up");
    assert.equal(runner.pool, 9 - winner.pool, `winner of pool ${winner.pool}`);
  }
});

check("no first-round knockout match is a rematch of a pool match", () => {
  /*
   * The property the whole crossing exists for, and the one that breaks
   * quietly. With a power-of-two pool count the reversal is a perfect
   * crossing. With seven pools drawn on a sheet built for sixteen the
   * arithmetic folds back on itself and the winner of pool 5 is paired
   * against the runner-up of pool 5 — a rematch of a match fought that
   * morning, which is the one outcome the crossing exists to prevent.
   */
  for (let pools = 2; pools <= 16; pools += 1) {
    for (const { red, white } of qualifierPairings(qualifierSlots(pools, 2))) {
      if (!red || !white) continue;
      assert.notEqual(red.pool, white.pool, `${pools} pools: pool ${red.pool} meets itself`);
    }
  }
});

check("a pool count that is not a power of two byes the strongest winners", () => {
  const pairs = qualifierPairings(qualifierSlots(7, 2));
  const byes = pairs.filter((p) => !p.red || !p.white);
  assert.equal(byes.length, 2, "14 qualifiers on a sheet of 16");
  const advanced = byes.map((p) => p.red ?? p.white);
  assert.deepEqual(
    advanced.map((q) => `${q.pool}-${q.place}`).sort(),
    ["1-1", "2-1"],
    "the byes should fall to the top two pool winners"
  );
});

check("a pool draw is every pool played out, then a knockout of the qualifiers", () => {
  for (const count of [24, 23, 25, 30, 12]) {
    const div = division({ format: poolsFormat() });
    const { matches } = drawDivision({ year: "2025", division: div, entrants: numbered(count) });
    assert.equal(
      matches.length,
      estimatedMatches(div, count),
      `${count} entrants: the draw and the schedule estimate disagree`
    );
  }
});

check("24 entrants run 24 pool matches and a knockout of 16", () => {
  const { matches } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat() }),
    entrants: numbered(24),
  });
  assert.equal(matches.filter((m) => m.stage === "pool").length, 24);
  assert.equal(matches.filter((m) => m.stage !== "pool").length, 15);
  assert.equal(matches.filter((m) => m.stage === "final").length, 1);
});

check("third in the pool is out", () => {
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat() }),
    entrants: numbered(24),
  });
  assert.equal(bracket.groups.length, 8);
  const firstRound = matches.filter((m) => m.stage !== "pool" && m.red.kind === "tbd");
  const sources = new Set(firstRound.flatMap((m) => [m.red.sourceRef, m.white.sourceRef]));
  for (const label of ["A", "B", "C", "D", "E", "F", "G", "H"]) {
    assert.ok(sources.has(`${label}1`), `${label}1 should be in the knockout`);
    assert.ok(sources.has(`${label}2`), `${label}2 should be in the knockout`);
    assert.ok(!sources.has(`${label}3`), `${label}3 should be out`);
  }
});

check("the draw is the same every time it is generated", () => {
  const div = division({ format: poolsFormat() });
  const once = drawDivision({ year: "2025", division: div, entrants: numbered(25) });
  const twice = drawDivision({ year: "2025", division: div, entrants: numbered(25) });
  assert.deepEqual(once.matches, twice.matches);
});

check("clubmates are pulled into different pools", () => {
  // Four from one club and four from another, in a field of 24. Both clubs
  // have fewer entrants than there are pools, so a clean spread exists.
  const crowd = numbered(24).map((e, i) =>
    i % 6 === 0 ? { ...e, dojoAbbrev: "AKC" } : i % 6 === 1 ? { ...e, dojoAbbrev: "BAY" } : e
  );
  const { bracket } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat() }),
    entrants: crowd,
  });
  assert.deepEqual(poolCollisions(bracket.entrants, bracket.groups), []);
});

check("a club too big to spread is reported rather than hidden", () => {
  // Nine from one club across eight pools: one pool has to hold two of them,
  // and the organizer is the one who decides whether that matters.
  const crowd = numbered(24).map((e, i) => (i < 9 ? { ...e, dojoAbbrev: "AKC" } : e));
  const { bracket } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat() }),
    entrants: crowd,
  });
  const found = poolCollisions(bracket.entrants, bracket.groups);
  assert.equal(found.length, 1);
  assert.equal(found[0].dojo, "AKC");
  assert.equal(found[0].entrantLabels.length, 2);
});

check("a single group has no other pool to have used, so nothing is reported", () => {
  const entrants = [
    { id: "e1", label: "A", dojoAbbrev: "AKC" },
    { id: "e2", label: "B", dojoAbbrev: "AKC" },
  ];
  const groups = [{ label: "A", entrantIds: ["e1", "e2"], matchOrder: [] }];
  assert.deepEqual(poolCollisions(entrants, groups), []);
});

check("a pool match is not reported as an avoidable pairing", () => {
  // `dojoCollisions` answers a different question and must stay quiet here:
  // once two clubmates share a pool they will meet, and saying so twice buries
  // the knockout pairings that could actually have been drawn differently.
  const crowd = numbered(24).map((e, i) => (i < 9 ? { ...e, dojoAbbrev: "AKC" } : e));
  const { bracket, matches } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat() }),
    entrants: crowd,
  });
  assert.deepEqual(dojoCollisions(bracket.entrants, matches), []);
});

check("a field too small for pools says so", () => {
  const { problems } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat() }),
    entrants: numbered(5),
  });
  assert.ok(problems.some((p) => p.includes("round-robin")), problems.join(" | "));
});

check("only pool winners advance when the format says so", () => {
  const div = division({ format: poolsFormat({ advancePerPool: 1 }) });
  const { matches } = drawDivision({ year: "2025", division: div, entrants: numbered(24) });
  const knockout = matches.filter((m) => m.stage !== "pool");
  const sources = new Set(knockout.flatMap((m) => [m.red.sourceRef, m.white.sourceRef]));
  assert.ok(!sources.has("A2"), "runners-up should not be in the knockout");
  assert.equal(matches.length, estimatedMatches(div, 24));
});

check("the final is held back to the end of the day when the format says so", () => {
  const { matches } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat({ court: "C", finalStage: "end-of-tournament" }) }),
    entrants: numbered(24),
  });
  const final = matches.find((m) => m.stage === "final");
  assert.equal(final.court, "A");
  // Only the final moves; the rounds before it stay where the pools were.
  assert.ok(matches.filter((m) => m.stage === "semifinal").every((m) => m.court === "C"));
});

check("a play-off for third hangs off the two semifinals", () => {
  const { matches } = drawDivision({
    year: "2025",
    division: division({ format: poolsFormat({ thirdPlace: true }) }),
    entrants: numbered(24),
  });
  const third = matches.find((m) => m.stage === "third-place");
  const semis = matches.filter((m) => m.stage === "semifinal");
  assert.equal(semis.length, 2);
  // `materialise` folds the slot into the id as `<division>__<slot>`.
  assert.deepEqual(
    [third.red.sourceRef, third.white.sourceRef],
    semis.map((m) => `loser of ${m.id.split("__")[1]}`)
  );
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-brackets: ${passed} checks passed`);
