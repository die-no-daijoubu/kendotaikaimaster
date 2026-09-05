/**
 * Checks how a placeholder slot is filled — "winner of sf1", "A1", "seed 3".
 *
 *   npm run verify:placeholders
 *
 * Pure — no server, no Firestore. `lib/placeholders-resolve.ts` decides;
 * `lib/placeholders.ts` writes what it decides.
 *
 * **The failure this guards against is silent and it spreads.** A later round's
 * names are *derived* from earlier results, so a slot filled from the wrong
 * match does not look wrong — it looks like the tournament. The demo seed hit
 * exactly that: an individual competitor appeared in the Junior Youth Teams
 * final, because a slot name that repeats between brackets was matched without
 * checking the division.
 *
 * The rules being held:
 *
 * - A slot is filled only from a match that is genuinely decided, and only from
 *   this division's bracket.
 * - A group placing waits for the whole group. A table read at 60% played would
 *   promote whoever had drawn the weakest opponents so far.
 * - A dead heat leaves the slot blank, which is what makes an organizer settle
 *   it. It is never broken by a sort order.
 * - A side with no `sourceRef` is a stated fact and is never overwritten.
 */
import assert from "node:assert/strict";

import { placeholderPatches } from "@/lib/placeholders-resolve";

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

// ── Fixtures ────────────────────────────────────────────────────────────────

const DIVISION_ID = "mens-kyu";

const entrant = (id, label) => ({
  id,
  kind: "individual",
  registrationId: `reg-${id}`,
  label,
  dojoAbbrev: "TST",
  rankValue: 5,
});

const ENTRANTS = [
  entrant("e1", "A. One"),
  entrant("e2", "B. Two"),
  entrant("e3", "C. Three"),
  entrant("e4", "D. Four"),
];

const bracket = (over = {}) => ({
  id: DIVISION_ID,
  year: "2027",
  divisionId: DIVISION_ID,
  format: { type: "single-elim", splits: [{ label: "A", court: "A" }], finalStage: "inline", thirdPlace: false },
  status: "published",
  entrants: ENTRANTS,
  manualEdits: 0,
  ...over,
});

const division = (over = {}) => ({
  id: DIVISION_ID,
  year: "2027",
  name: "Men's Kyu",
  kind: "individual",
  order: 10,
  status: "active",
  eligibility: {},
  specialRules: [],
  format: bracket().format,
  ...over,
});

const side = (entrantId, label, sourceRef) =>
  entrantId
    ? { kind: "individual", entrantId, registrationId: `reg-${entrantId}`, label, ...(sourceRef ? { sourceRef } : {}) }
    : { kind: "tbd", label: "—", sourceRef };

/** A completed match with a real winner, which is what `isDecided` wants. */
const played = (slot, redId, whiteId, winner, over = {}) => ({
  id: `${DIVISION_ID}__${slot}`,
  year: "2027",
  divisionId: DIVISION_ID,
  bracketId: DIVISION_ID,
  court: "A",
  sequence: 1,
  stage: "bracket",
  red: side(redId, `red-${redId}`),
  white: side(whiteId, `white-${whiteId}`),
  state: "completed",
  score: {
    bouts: {},
    redPoints: winner === "red" ? 2 : 0,
    whitePoints: winner === "white" ? 2 : 0,
    redIpponTotal: winner === "red" ? 2 : 0,
    whiteIpponTotal: winner === "white" ? 2 : 0,
    winner,
  },
  ...over,
});

/** A match still waiting on somebody. */
const waiting = (slot, redRef, whiteRef, over = {}) => ({
  id: `${DIVISION_ID}__${slot}`,
  year: "2027",
  divisionId: DIVISION_ID,
  bracketId: DIVISION_ID,
  court: "A",
  sequence: 2,
  stage: "bracket",
  red: side(null, "—", redRef),
  white: side(null, "—", whiteRef),
  state: "upcoming",
  ...over,
});

const patchFor = (matches, over = {}) => {
  const b = bracket(over.bracket ?? {});
  return placeholderPatches(division(over.division ?? {}), b, matches);
};

// ── winner of / loser of ────────────────────────────────────────────────────

check("A decided match fills the slot that names it", () => {
  const matches = [played("sf1", "e1", "e2", "red"), waiting("final", "winner of sf1", "winner of sf2")];
  const [patch] = patchFor(matches);
  assert.equal(patch.matchId, `${DIVISION_ID}__final`);
  assert.equal(patch.red.entrantId, "e1");
  assert.equal(patch.red.label, "A. One");
});

check("The slot keeps its sourceRef, so it can be re-derived later", () => {
  // A corrected result has to be able to move this person out again.
  const matches = [played("sf1", "e1", "e2", "red"), waiting("final", "winner of sf1", "winner of sf2")];
  const [patch] = patchFor(matches);
  assert.equal(patch.red.sourceRef, "winner of sf1");
});

check("An undecided match fills nothing", () => {
  const matches = [
    { ...played("sf1", "e1", "e2", "red"), state: "upcoming", score: undefined },
    waiting("final", "winner of sf1", "winner of sf2"),
  ];
  assert.deepEqual(patchFor(matches), []);
});

check("A drawn match decides nobody", () => {
  const drawn = played("sf1", "e1", "e2", "draw");
  const matches = [drawn, waiting("final", "winner of sf1", "winner of sf2")];
  assert.deepEqual(patchFor(matches), []);
});

check("loser of names the other one", () => {
  const matches = [played("sf1", "e1", "e2", "red"), waiting("third", "loser of sf1", "loser of sf2")];
  const [patch] = patchFor(matches);
  assert.equal(patch.red.entrantId, "e2");
});

check("A source match that does not exist fills nothing", () => {
  assert.deepEqual(patchFor([waiting("final", "winner of nowhere", "winner of sf2")]), []);
});

// ── The division boundary ───────────────────────────────────────────────────

check("A slot is filled only from this division's bracket", () => {
  /*
   * The bug this exists for. Slot names repeat between brackets — plenty of
   * divisions have an `sf1` — and matching on the name alone put an individual
   * competitor into a team division's final.
   */
  const foreign = { ...played("sf1", "e1", "e2", "red"), id: "womens-kyu__sf1", divisionId: "womens-kyu" };
  const matches = [foreign, waiting("final", "winner of sf1", "winner of sf2")];
  assert.deepEqual(patchFor(matches), []);
});

check("Matching is on the full id, not a suffix", () => {
  const nearly = { ...played("sf1", "e1", "e2", "red"), id: `${DIVISION_ID}__xsf1` };
  assert.deepEqual(patchFor([nearly, waiting("final", "winner of sf1", "winner of sf2")]), []);
});

// ── Group placings ──────────────────────────────────────────────────────────

const pool = (slot, redId, whiteId, winner, over = {}) =>
  played(slot, redId, whiteId, winner, { stage: "pool", ...over });

const groupBracket = (over = {}) => ({
  bracket: {
    groups: [{ label: "A", entrantIds: ["e1", "e2", "e3"], matchOrder: [], ...over }],
  },
});

check("A group placing waits until every group match is in", () => {
  // Read early, the table promotes whoever drew the weakest opponents so far.
  const matches = [
    pool("p1", "e1", "e2", "red"),
    { ...pool("p2", "e1", "e3", "red"), state: "upcoming", score: undefined },
    waiting("final", "A1", "A2"),
  ];
  assert.deepEqual(patchFor(matches, groupBracket()), []);
});

check("A finished group fills its placings", () => {
  const matches = [
    pool("p1", "e1", "e2", "red"),
    pool("p2", "e1", "e3", "red"),
    pool("p3", "e2", "e3", "red"),
    waiting("final", "A1", "A2"),
  ];
  const [patch] = patchFor(matches, groupBracket());
  // e1 won both, so first in the table.
  assert.equal(patch.red.entrantId, "e1");
  assert.equal(patch.red.label, "A. One");
});

check("A group with no matches at all fills nothing", () => {
  assert.deepEqual(patchFor([waiting("final", "A1", "A2")], groupBracket()), []);
});

check("A pool past the fourth fills its placings", () => {
  /*
   * The bug this holds shut: the pattern that recognises "A1" used to stop at
   * D, because a round-robin runs at most four groups. Pools of three run up to
   * sixteen, so "E1" matched nothing and resolved to no name — the slot stayed
   * blank on the sheet with nothing anywhere saying why.
   */
  const matches = [
    pool("p1", "e1", "e2", "red"),
    pool("p2", "e1", "e3", "red"),
    pool("p3", "e2", "e3", "red"),
    waiting("final", "E1", "E2"),
  ];
  const [patch] = patchFor(matches, groupBracket({ label: "E" }));
  assert.equal(patch.red.entrantId, "e1");
  assert.equal(patch.white.entrantId, "e2");
});

check("A pool letter nobody drew still fills nothing", () => {
  // Widening the pattern must not turn an unknown reference into a wrong name.
  assert.deepEqual(patchFor([waiting("final", "P1", "P2")], groupBracket()), []);
});

check("A group letter nobody drew fills nothing", () => {
  const matches = [
    pool("p1", "e1", "e2", "red"),
    pool("p2", "e1", "e3", "red"),
    pool("p3", "e2", "e3", "red"),
    waiting("final", "D1", "D2"),
  ];
  assert.deepEqual(patchFor(matches, groupBracket()), []);
});

check("A dead heat leaves the slot blank rather than sorting it", () => {
  /*
   * e1 and e2 each win one and lose one, on equal points. That is a decision
   * for the shunin, and a sort order quietly making it is the outcome this
   * whole design refuses.
   */
  const matches = [
    pool("p1", "e1", "e2", "red"),
    pool("p2", "e2", "e1", "red"),
    waiting("final", "A1", "A2"),
  ];
  const patches = patchFor(matches, {
    bracket: { groups: [{ label: "A", entrantIds: ["e1", "e2"], matchOrder: [] }] },
  });
  assert.deepEqual(patches, []);
});

// ── Seeded and single-table refs ────────────────────────────────────────────

const seedingBracket = {
  bracket: {
    format: { type: "seeded", court: "A", seedingMatches: "round-robin", seedCount: 4, finalStage: "inline" },
    groups: [{ label: "A", entrantIds: ["e1", "e2", "e3"], matchOrder: [] }],
  },
};

check("seed N reads the seeding table", () => {
  const matches = [
    played("s1", "e1", "e2", "red", { stage: "seeding" }),
    played("s2", "e1", "e3", "red", { stage: "seeding" }),
    played("s3", "e2", "e3", "red", { stage: "seeding" }),
    waiting("sf1", "seed 1", "seed 3"),
  ];
  const [patch] = patchFor(matches, seedingBracket);
  assert.equal(patch.red.entrantId, "e1");
});

check("Nth in the table reads a single-group round-robin", () => {
  const matches = [
    pool("p1", "e1", "e2", "red"),
    pool("p2", "e1", "e3", "red"),
    pool("p3", "e2", "e3", "red"),
    waiting("final", "1st in the table", "2nd in the table"),
  ];
  const [patch] = patchFor(matches, groupBracket());
  assert.equal(patch.red.entrantId, "e1");
  assert.equal(patch.white.entrantId, "e2");
});

check("A place beyond the table fills nothing", () => {
  const matches = [
    pool("p1", "e1", "e2", "red"),
    pool("p2", "e1", "e3", "red"),
    pool("p3", "e2", "e3", "red"),
    waiting("final", "9th in the table", "1st in the table"),
  ];
  const [patch] = patchFor(matches, groupBracket());
  assert.equal(patch.red, undefined, "9th should not be filled");
  assert.equal(patch.white.entrantId, "e1");
});

check("An unrecognised reference fills nothing", () => {
  assert.deepEqual(patchFor([waiting("final", "the best one", "A1")], groupBracket()), []);
});

// ── What is never touched ───────────────────────────────────────────────────

check("A completed match is left alone", () => {
  // Whoever is standing on the floor stays there.
  const done = { ...played("final", "e3", "e4", "red"), red: side(null, "—", "winner of sf1") };
  assert.deepEqual(patchFor([played("sf1", "e1", "e2", "red"), done]), []);
});

check("An overridden match is left alone", () => {
  const overridden = {
    ...waiting("final", "winner of sf1", "winner of sf2"),
    override: { winner: "red", byEmail: "a@b.c", at: "2027-01-01T00:00:00.000Z", reason: "paper" },
  };
  assert.deepEqual(patchFor([played("sf1", "e1", "e2", "red"), overridden]), []);
});

check("A side with no sourceRef is a stated fact and is never overwritten", () => {
  const stated = {
    ...waiting("final", "winner of sf1", "winner of sf2"),
    white: side("e4", "D. Four"),
  };
  const [patch] = patchFor([played("sf1", "e1", "e2", "red"), stated]);
  assert.equal(patch.white, undefined, "white was stated and must not move");
  assert.equal(patch.red.entrantId, "e1");
});

check("A slot already holding the right person produces no patch", () => {
  // Otherwise every refresh writes every match and the audit fills with noise.
  const already = {
    ...waiting("final", "winner of sf1", "winner of sf2"),
    red: { ...side("e1", "A. One", "winner of sf1") },
  };
  const patches = patchFor([played("sf1", "e1", "e2", "red"), already]);
  assert.equal(patches.length, 0);
});

check("A patch names only the sides that changed", () => {
  const matches = [played("sf1", "e1", "e2", "red"), waiting("final", "winner of sf1", "winner of sf2")];
  const [patch] = patchFor(matches);
  assert.ok(patch.red, "red resolved");
  assert.equal(patch.white, undefined, "sf2 has not been fought, so white stays put");
});

check("Nothing to do returns an empty list, not a list of empties", () => {
  assert.deepEqual(patchFor([played("sf1", "e1", "e2", "red")]), []);
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:placeholders — ${passed} checks passed`);
