/**
 * Checks how a match is scored: the event list, the folds over it, and what
 * each stage is allowed to end in.
 *
 *   npm run verify:scoring
 *
 * Pure — no server, no Firestore. Two things here are worth the file on their
 * own. The first is that **nothing is stored twice**: totals, standing points
 * and the winner are all folded out of one ordered list of events, so the
 * class of bug where a scoreboard disagrees with its own marks cannot be
 * expressed. The second is that the rules a scorekeeper is *offered* and the
 * rules the server *enforces* come from the same function — a hantei button
 * that appears on a round-robin, or a knockout saved as a draw, are both
 * failures of one check rather than two screens drifting apart.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { formatShiai, rulesForStage, shiaiWarnings } from "@/lib/divisions";
import { boutScoreSchema } from "@/lib/schemas";
import { toScoreSheetMatch } from "@/lib/score-sheet";
import {
  allowedDecisions,
  boutKeys,
  normalizeBout,
  needsSuddenDeath,
  suddenDeathRules,
  SUDDEN_DEATH_KEY,
  tiebreakProblems,
  boutComplete,
  boutGrid,
  boutIn,
  boutMarks,
  boutProblems,
  cancelledIppons,
  creditedIppons,
  decisionProblems,
  effectiveWinner,
  emptyBout,
  firstPoint,
  firstPointOfMatch,
  hansokuCount,
  forfeitedBout,
  scoreSaveProblems,
  STAGE_PHRASE,
  resolveBout,
  runOfPlay,
  standingIppons,
  stageOutcomeRules,
  tallyMatch,
} from "@/lib/scoring";
import { bothSidesNamed, courtQueue, nextToScore, queuePosition } from "@/lib/court-queue";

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

const bout = (events = [], overrides = {}) => ({ ...emptyBout(), events, ...overrides });
const ippon = (side, symbol = "M") => ({ kind: "ippon", side, symbol });
const hansoku = (side) => ({ kind: "hansoku", side });
const torikeshi = (side, index) => ({ kind: "torikeshi", side, index });

// Men's Kyu: 3′ with hantei, but encho from the semifinals on.
const mensKyu = {
  minutes: 3,
  encho: false,
  hantei: true,
  semifinal: { encho: {}, hantei: false },
};

const matchFor = (stage, overrides = {}) => ({
  id: "m1",
  year: "2025",
  divisionId: "d",
  bracketId: "d",
  court: "A",
  sequence: 4,
  stage,
  red: { kind: "individual", entrantId: "e1", label: "One" },
  white: { kind: "individual", entrantId: "e2", label: "Two" },
  state: "upcoming",
  createdAt: "",
  updatedAt: "",
  ...overrides,
});

const divisionFor = (overrides = {}) => ({
  id: "d",
  year: "2025",
  name: "Men's Kyu",
  kind: "individual",
  order: 1,
  status: "active",
  eligibility: {},
  specialRules: [],
  shiai: mensKyu,
  createdAt: "",
  updatedAt: "",
  ...overrides,
});

// ── The event list ──────────────────────────────────────────────────────────

check("points are folded out of the events, in the order they were scored", () => {
  const b = bout([ippon("red", "M"), ippon("white", "K"), ippon("red", "D")]);
  assert.deepEqual(standingIppons(b, "red"), ["M", "D"]);
  assert.deepEqual(standingIppons(b, "white"), ["K"]);
  // The whole point of one interleaved list: who scored first is answerable.
  assert.equal(b.events[0].side, "red");
});

check("a torikeshi removes the point from the count but not from the record", () => {
  const b = bout([ippon("red", "M"), torikeshi("red", 0)]);
  assert.deepEqual(standingIppons(b, "red"), [], "a cancelled point does not stand");
  assert.deepEqual(cancelledIppons(b, "red"), ["M"], "but it stays on the sheet");
  assert.equal(b.events.length, 2, "nothing was deleted");
});

check("a side may hold two points, and a torikeshi makes room for another", () => {
  const two = bout([ippon("red", "M"), ippon("red", "K")]);
  assert.deepEqual(boutProblems(two), []);

  const three = bout([ippon("red", "M"), ippon("red", "K"), ippon("red", "D")]);
  assert.equal(boutProblems(three).length, 1, "three standing points wins a bout twice over");

  // The case the old three-slot array existed for, expressed properly: a point
  // awarded, taken back, and a later one scored. Three ippon events, two held.
  const cancelled = bout([ippon("red", "M"), torikeshi("red", 0), ippon("red", "K"), ippon("red", "D")]);
  assert.deepEqual(boutProblems(cancelled), []);
  assert.deepEqual(standingIppons(cancelled, "red"), ["K", "D"]);
});

check("a torikeshi cannot cancel the other side's point, or one not yet scored", () => {
  assert.equal(boutProblems(bout([ippon("red"), torikeshi("white", 0)])).length, 1);
  assert.equal(boutProblems(bout([torikeshi("red", 1), ippon("red")])).length, 1);
  assert.equal(boutProblems(bout([ippon("red"), torikeshi("red", 7)])).length, 1);
  assert.equal(
    boutProblems(bout([ippon("red"), torikeshi("red", 0), torikeshi("red", 0)])).length,
    1,
    "the same point cancelled twice"
  );
});

check("the schema refuses a sheet the folds could not trust", () => {
  const good = boutScoreSchema.safeParse(bout([ippon("red"), ippon("white")]));
  assert.ok(good.success, good.success ? "" : good.error.issues[0]?.message);

  const three = boutScoreSchema.safeParse(
    bout([ippon("red", "M"), ippon("red", "K"), ippon("red", "D")])
  );
  assert.ok(!three.success, "three standing points should be refused at the edge");

  const stray = boutScoreSchema.safeParse(bout([hansoku("red"), torikeshi("red", 0)]));
  assert.ok(!stray.success, "a torikeshi cancelling a penalty is nonsense");
});

// ── Who scored first ────────────────────────────────────────────────────────
//
// The question the interleaved event list exists to answer, and the one that
// two parallel arrays of symbols cannot. It was recorded from the day the list
// landed and displayed nowhere until now.

check("the first point is answerable, and belongs to whoever struck first", () => {
  const b = bout([ippon("white", "K"), ippon("red", "M")]);
  assert.deepEqual(firstPoint(b), { side: "white", from: "K", index: 0 });

  // Same two points, the other way round. A per-competitor column would record
  // both of these identically.
  const other = bout([ippon("red", "M"), ippon("white", "K")]);
  assert.equal(firstPoint(other).side, "red");

  assert.equal(firstPoint(emptyBout()), undefined, "nobody has scored");
});

check("a point that was taken back was never first", () => {
  // The torikeshi stays on the record — the lead moves to whoever was next.
  const b = bout([ippon("red", "M"), ippon("white", "K"), torikeshi("red", 0)]);
  assert.deepEqual(cancelledIppons(b, "red"), ["M"], "it is still on the sheet");
  assert.equal(firstPoint(b).side, "white", "but it did not open the scoring");
});

check("a hansoku-derived point can be the first point", () => {
  // 0-0 on strikes, and white is a point up the moment red's second penalty is
  // called. Reading only `kind: "ippon"` would report nobody had scored.
  const b = bout([hansoku("red"), hansoku("red"), ippon("red", "M")]);
  assert.deepEqual(firstPoint(b), { side: "white", from: "hansoku", index: 1 });

  // One penalty is a warning, so it is not a point and does not open anything.
  assert.equal(firstPoint(bout([hansoku("red"), ippon("red", "M")])).side, "red");
});

check("a team match's first point names the bout it was scored in", () => {
  const bouts = {
    Senpo: bout([], { completed: true }),
    Chuken: bout([ippon("white", "D")], { completed: true }),
    Taisho: bout([ippon("red", "M")], { completed: true }),
  };
  const opened = firstPointOfMatch({ kind: "team", teamSize: 3 }, bouts);
  assert.equal(opened.boutKey, "Chuken");
  assert.equal(opened.side, "white");
  // In bout order, not by timestamp: the sheet reads down the positions.
  assert.equal(
    firstPointOfMatch({ kind: "individual" }, { single: bout([ippon("red", "M")]) }).boutKey,
    "single"
  );
});

// ── Hansoku ─────────────────────────────────────────────────────────────────

check("two hansoku give the opponent an ippon", () => {
  const b = bout([hansoku("red"), hansoku("red")], { completed: true });
  assert.equal(hansokuCount(b, "red"), 2);
  assert.equal(creditedIppons(b, "white"), 1, "white should be credited for red's two penalties");
  assert.equal(creditedIppons(b, "red"), 0);
  assert.equal(resolveBout(b), "white");
});

check("one hansoku is a warning, not a point", () => {
  const b = bout([hansoku("red")], { completed: true });
  assert.equal(creditedIppons(b, "white"), 0);
  assert.equal(resolveBout(b), "draw");
});

check("a hansoku-derived ippon can decide the bout", () => {
  const b = bout([ippon("red", "M"), ippon("white", "K"), hansoku("red"), hansoku("red")], {
    completed: true,
  });
  assert.equal(resolveBout(b), "white", "1-1 on strikes, but red gave away a point");
});

check("a hantei call beats the ippon count", () => {
  const b = bout([ippon("white", "M")], { decision: "hantei", winner: "red", completed: true });
  assert.equal(resolveBout(b), "red");
});

// ── Totalling a match ───────────────────────────────────────────────────────

check("an individual match is decided on ippons", () => {
  const score = tallyMatch({
    division: { kind: "individual", specialRules: [] },
    bouts: { single: bout([ippon("red", "M"), ippon("red", "K")], { completed: true }) },
  });
  assert.equal(score.winner, "red");
  assert.equal(score.redPoints, 2);
});

check("a team match is decided on bouts won, not total ippons", () => {
  // Red wins three bouts 1-0 (3 ippons). White wins two bouts 2-0 (4 ippons).
  // Red wins the match. Reading the totals row first would invert it.
  const won = (side, symbols) =>
    bout(symbols.map((s) => ippon(side, s)), { completed: true });
  const score = tallyMatch({
    division: { kind: "team", teamSize: 5, specialRules: [] },
    bouts: {
      Senpo: won("red", ["M"]),
      Jiho: won("red", ["K"]),
      Chuken: won("red", ["D"]),
      Fukusho: won("white", ["M", "K"]),
      Taisho: won("white", ["M", "D"]),
    },
  });
  assert.equal(score.redPoints, 3);
  assert.equal(score.whitePoints, 2);
  assert.equal(score.redIpponTotal, 3);
  assert.equal(score.whiteIpponTotal, 4);
  assert.equal(score.winner, "red");
});

check("a three-person team fights Senpo, Chuken and Taisho", () => {
  // Not the first three positions — Taisho is the anchor and belongs on the
  // sheet; Jiho does not. Program page 13 prints exactly these three.
  assert.deepEqual(boutKeys({ kind: "team", teamSize: 3 }), ["Senpo", "Chuken", "Taisho"]);
  assert.deepEqual(boutKeys({ kind: "individual" }), ["single"]);
});

check("the short-team handicap is deducted from the result, not the bouts", () => {
  // The rule: an undersized team's spare fights twice and the team is docked
  // two. "if they win 2-0, result is calculated as 0-0".
  const rules = [{ kind: "short-team-handicap", playsTwicePosition: "Chuken", penalty: 2 }];
  const score = tallyMatch({
    division: { kind: "team", teamSize: 3, specialRules: rules },
    bouts: {
      Senpo: bout([ippon("red", "M")], { completed: true }),
      Chuken: bout([ippon("red", "K")], { completed: true }),
      Taisho: bout([], { completed: true, winner: null }),
    },
    shortTeam: { red: true, white: false },
  });
  assert.equal(score.redPoints, 0, "2 bouts won minus a 2-point handicap is 0");
  assert.equal(score.whitePoints, 0);
  assert.equal(score.winner, "red", "level on the handicapped result, but red struck twice");
  assert.deepEqual(score.handicap, { side: "red", penalty: 2 });
});

check("a match with an unfought bout has no winner yet", () => {
  const score = tallyMatch({
    division: { kind: "team", teamSize: 3, specialRules: [] },
    bouts: {
      Senpo: bout([ippon("red", "M")], { completed: true }),
      Chuken: bout([ippon("red", "K")], { completed: true }),
      Taisho: bout(),
    },
  });
  assert.equal(score.winner, null, "advancing red here would put them in the next round mid-match");
});

check("an individual match decided by a call is not read as a draw", () => {
  // The bug this replaced, and it was reachable: `forfeit` is offered by
  // `allowedDecisions` on every stage, and an individual match has no bouts to
  // count, so totalling on ippons alone made a recorded forfeit come back 0–0
  // and therefore "draw" — which `saveMatchScore` then refused in a knockout as
  // a match that cannot end level. A forfeit could be entered and not saved.
  const forfeited = tallyMatch({
    division: { kind: "individual", specialRules: [] },
    bouts: { single: bout([], { decision: "forfeit", winner: "red", completed: true }) },
  });
  assert.equal(forfeited.winner, "red");
  assert.equal(forfeited.redIpponTotal, 2, "a fusensho is 2–0");
  assert.equal(forfeited.whiteIpponTotal, 0);

  // A hantei has the same shape and was broken the same way.
  const hantei = tallyMatch({
    division: { kind: "individual", specialRules: [] },
    bouts: { single: bout([ippon("red", "M")], { decision: "hantei", winner: "white", completed: true }) },
  });
  assert.equal(hantei.winner, "white", "the flags decide it, not the ippon tally");
  assert.equal(hantei.whiteIpponTotal, 1, "the flags are worth a point to the side they went to");
  assert.equal(hantei.redIpponTotal, 1, "and red keeps the point they actually scored");

  // And an honestly level individual match is still a draw.
  const level = tallyMatch({
    division: { kind: "individual", specialRules: [] },
    bouts: { single: bout([ippon("red", "M"), ippon("white", "K")], { completed: true }) },
  });
  assert.equal(level.winner, "draw");
});

// ── The marks, and what they are worth ───────────────────────────────────
//
// The sheet prints what a scorekeeper writes on paper,
// and every one of those marks is folded out of `decision` and `events` rather
// than stored a second time.

// -- Marks are enough for a team bout, and never for an individual ---------

check("a team bout with marks on it has been fought, checkbox or not", () => {
  // The organizer entered all five positions of four Teams matches on the
  // Match Board and nobody advanced, because nothing had ticked "Fought".
  const marked = bout([ippon("red", "M")]);
  assert.equal(boutComplete(marked), false, "one point does not settle a bout by rule");
  assert.equal(boutIn(marked, "team"), true);
});

check("an individual bout is never fought just because a point is on the board", () => {
  // The bout *is* the match, so this would call a match at 1-0 with two
  // minutes left and advance somebody out of it. That is the hazard
  // `tallyMatch` exists to avoid and it is not traded away.
  const marked = bout([ippon("red", "M")]);
  assert.equal(boutIn(marked, "individual"), false);
});

check("an empty bout is not fought in either kind", () => {
  // The clock running out at 0-0 is the case the checkbox still exists for:
  // nothing was recorded, so nothing can see it.
  const empty = bout([]);
  assert.equal(boutIn(empty, "team"), false);
  assert.equal(boutIn(empty, "individual"), false);
  assert.equal(boutIn(bout([], { completed: true }), "team"), true);
});

check("a team match with marks in every position produces a winner", () => {
  // A Teams draw, exactly: marks in all five, none of them ticked.
  const five = { kind: "team", teamSize: 5, specialRules: [] };
  const bouts = {
    Senpo: bout([ippon("red", "M"), ippon("red", "K")]),
    Jiho: bout([ippon("red", "M"), ippon("red", "D")]),
    Chuken: bout([ippon("red", "M"), ippon("red", "M")]),
    Fukusho: bout([ippon("red", "T"), ippon("red", "M")]),
    Taisho: bout([ippon("white", "M")]),
  };
  const tally = tallyMatch({ division: five, bouts });
  assert.equal(tally.redPoints, 4);
  assert.equal(tally.winner, "red", "four positions to nil is a win, not a null");
});

check("a team match still half entered names nobody", () => {
  // Two positions marked and three empty is a match in progress. Advancing
  // out of it would put somebody in the next round mid-match.
  const five = { kind: "team", teamSize: 5, specialRules: [] };
  const tally = tallyMatch({
    division: five,
    bouts: {
      Senpo: bout([ippon("red", "M"), ippon("red", "K")]),
      Jiho: bout([ippon("red", "M"), ippon("red", "D")]),
      Chuken: bout([]),
      Fukusho: bout([]),
      Taisho: bout([]),
    },
  });
  assert.equal(tally.winner, null);
});

// -- The public grid: the same marks, with penalties shown in place ---------

check("the grid keeps a penalty the score sheet does not print", () => {
  // One hansoku scores nothing, so `boutMarks` — which prints points — leaves
  // it out. A paper bracket at a court table writes it down anyway, and the
  // public grid follows the paper.
  const b = bout([ippon("red", "M"), hansoku("red")]);
  assert.deepEqual(
    boutMarks(b, "red").map((m) => m.symbol),
    ["M"]
  );
  assert.deepEqual(
    boutGrid(b, "red").map((m) => m.symbol),
    ["M", "hansoku"]
  );
});

check("the grid reads in the order the shinpan called it", () => {
  const b = bout([hansoku("red"), ippon("red", "K"), hansoku("red")]);
  assert.deepEqual(
    boutGrid(b, "red").map((m) => m.symbol),
    ["hansoku", "K", "hansoku"]
  );
});

check("two penalties put a point on the other side, at the second one", () => {
  // Both grids have to agree about when the point arrived, or the two halves of
  // one row tell different stories about the same moment.
  const b = bout([hansoku("white"), hansoku("white")]);
  assert.deepEqual(
    boutGrid(b, "white").map((m) => m.symbol),
    ["hansoku", "hansoku"]
  );
  const red = boutGrid(b, "red");
  assert.deepEqual(red.map((m) => m.symbol), ["I"]);
  assert.equal(red[0].index, 1, "the point lands at the second penalty, not the first");
});

check("a point taken back stays on the grid, marked", () => {
  const b = bout([ippon("red", "M"), ippon("red", "K"), torikeshi("red", 1)]);
  const grid = boutGrid(b, "red");
  assert.deepEqual(grid.map((m) => m.symbol), ["M", "K"]);
  assert.deepEqual(grid.map((m) => m.cancelled), [false, true]);
});

check("a forfeit is two O on the grid too, and no penalty", () => {
  // Nobody stood up, so nothing can have been called in it.
  const forfeited = bout([], { decision: "forfeit", winner: "red" });
  assert.deepEqual(boutGrid(forfeited, "red").map((m) => m.symbol), ["O", "O"]);
  assert.deepEqual(boutGrid(forfeited, "white").map((m) => m.symbol), []);
});

check("the flags land last on the grid, as they do on the sheet", () => {
  const decided = bout([ippon("red", "M"), hansoku("white")], {
    decision: "hantei",
    winner: "red",
  });
  assert.deepEqual(boutGrid(decided, "red").map((m) => m.symbol), ["M", "H"]);
  assert.deepEqual(boutGrid(decided, "white").map((m) => m.symbol), ["hansoku"]);
});

check("the grid can be pointed at by index, which is what circles the first point", () => {
  // `firstPoint` names an event position; the grid carries the same numbers, so
  // the mark to circle can be found without a second fold.
  const b = bout([ippon("white", "D"), ippon("red", "M")]);
  const first = firstPoint(b);
  assert.equal(first.side, "white");
  assert.equal(first.index, 0);
  assert.ok(boutGrid(b, "white").some((m) => m.index === first.index && m.symbol === "D"));
});

check("a forfeit prints two O and nothing else", () => {
  const forfeited = bout([ippon("white", "M")], { decision: "forfeit", winner: "red" });
  assert.deepEqual(
    boutMarks(forfeited, "red").map((m) => m.symbol),
    ["O", "O"]
  );
  assert.deepEqual(
    boutMarks(forfeited, "white").map((m) => m.symbol),
    [],
    "a forfeit is absolute — the bout was not fought, so there is nothing to add to"
  );
  assert.equal(creditedIppons(forfeited, "red"), 2);
  assert.equal(creditedIppons(forfeited, "white"), 0);
});

check("a hantei adds an H to what was actually scored", () => {
  const decided = bout([ippon("red", "M"), ippon("white", "K")], {
    decision: "hantei",
    winner: "white",
  });
  assert.deepEqual(
    boutMarks(decided, "white").map((m) => m.symbol),
    ["K", "H"],
    "the flags come out at the end of a bout that stayed level"
  );
  assert.deepEqual(
    boutMarks(decided, "red").map((m) => m.symbol),
    ["M"],
    "a hantei is additive — it does not erase the point the other side scored"
  );
});

check("two hansoku print an I on the opponent", () => {
  const penalised = bout([hansoku("white"), hansoku("white")]);
  assert.deepEqual(
    boutMarks(penalised, "red").map((m) => m.symbol),
    ["I"],
    "the point lands on the opponent, and it is an ippon like any other"
  );
  assert.deepEqual(boutMarks(penalised, "white").map((m) => m.symbol), []);
  assert.equal(creditedIppons(penalised, "red"), 1);

  // One is a warning. Listing it as a point would put a mark on the sheet
  // nobody was awarded.
  const single = bout([hansoku("white")]);
  assert.deepEqual(boutMarks(single, "red").map((m) => m.symbol), []);
});

check("a taken-back point stays in the marks, struck through", () => {
  const taken = bout([ippon("red", "M"), torikeshi("red", 0)]);
  const marks = boutMarks(taken, "red");
  assert.deepEqual(marks.map((m) => m.symbol), ["M"], "it was called, so the sheet says so");
  assert.equal(marks[0].cancelled, true);
  assert.equal(creditedIppons(taken, "red"), 0, "and it is worth nothing");
});

// ── When a bout is over without anybody saying so ───────────────────────
//
// The one ending the marks cannot express is the clock
// running out at 0-0 or 1-0, and that is the only case left needing "Fought".

check("two credited points finish a bout on their own", () => {
  assert.equal(boutComplete(bout([ippon("red", "M"), ippon("red", "K")])), true);
  assert.equal(
    boutComplete(bout([ippon("red", "M"), hansoku("white"), hansoku("white")])),
    true,
    "a strike and a hansoku point is still two — credited, not standing"
  );
});

check("a call finishes a bout once the side is named", () => {
  assert.equal(boutComplete(bout([], { decision: "forfeit", winner: "red" })), true);
  assert.equal(boutComplete(bout([], { decision: "hantei", winner: "white" })), true);
  assert.equal(boutComplete(bout([], { decision: "draw", winner: "draw" })), true);
  assert.equal(
    boutComplete(bout([], { decision: "forfeit" })),
    false,
    "a forfeit with nobody named has not decided anything yet"
  );
});

check("a bout that ended on time still has to be stated", () => {
  // And for an *individual* match the score sheet states it by recording the
  // result — there is no checkbox, because requiring one put the commonest
  // outcome of all behind a grey button with nothing to explain it. See the
  // `recorded` fold in `ScoreSheet`.
  assert.equal(boutComplete(bout([ippon("red", "M")])), false, "1-0 mid-bout is not 1-0 final");
  assert.equal(boutComplete(bout([ippon("red", "M")], { completed: true })), true);
  assert.equal(boutComplete(bout()), false);
  assert.equal(boutComplete(bout([], { completed: true })), true, "0-0 at time is a hikiwake");
});

// ── Who may write to a sheet ─────────────────────────────────────────────
//
// Two locks, both reading fields the match already
// carries, and both decided here rather than in the server function so they can
// be checked without one.

check("every stage reads as English inside a sentence", () => {
  // Both boards and the server print "this cannot end level" at a court table,
  // and all three used to interpolate the raw id: "This is a elimination".
  for (const [stage, phrase] of Object.entries(STAGE_PHRASE)) {
    assert.ok(/^(a|an|the) /.test(phrase), `${stage} needs an article: ${phrase}`);
  }
  assert.equal(STAGE_PHRASE.elimination, "an elimination round", "vowel takes 'an'");
  assert.equal(STAGE_PHRASE.final, "the final", "there is only one");
});

check("calling a match on does not move the score sheet's version", () => {
  /**
   * The bug the organizer hit on the deployed build, 2026-08-20, on a real
   * court: every match after the first refused its own first autosave with
   * *"Somebody else scored this match while you had it open"*, naming nobody,
   * and closing and reopening the match was the only way through.
   *
   * `updatedAt` is the score sheet's concurrency token and nothing else reads
   * it. `setMatchState` was bumping it, so *Call on* invalidated the sheet it
   * had just opened — a race until recording a result began calling the next
   * match on, and then every match, all day.
   *
   * Read as source rather than by running the server function, which needs
   * Firestore. What is being asserted is the rule: only a write that changes
   * the score may move the token.
   */
  const NEXT_EXPORT = String.fromCharCode(10) + "export ";

  /**
   * The two modules the six writes live in.
   *
   * One file until `matches-admin.ts` outgrew the ceiling and became a barrel
   * over `matches-board.ts` (state, movement) and `matches-scoring.ts` (results).
   * The rule this checks runs straight down that seam — the board's writes are
   * exactly the ones that must not touch the token — so each name is looked for
   * in both and has to be found in one.
   */
  const sources = ["matches-board", "matches-scoring"].map((name) =>
    readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8")
  );

  /**
   * What a function writes to the **match** document.
   *
   * Narrowed to that one `set`, because `setMatchState` also writes a
   * `courts/{court}` document and that one carries an `updatedAt` of its own —
   * a first version of this check read the whole function body and failed on it.
   */
  const matchWrite = (name) => {
    const source = sources.find((s) => s.includes(`export async function ${name}`));
    assert.ok(source, `${name} should exist`);
    const at = source.indexOf(`export async function ${name}`);
    const fn = source.slice(at).split(NEXT_EXPORT)[0];
    const writes = fn.indexOf('collection("matches")');
    assert.ok(writes > 0, `${name} should write to a match`);
    const ends = fn.indexOf("{ merge: true }", writes);
    return fn.slice(writes, ends > 0 ? ends : writes + 600);
  };

  for (const fn of ["setMatchState", "holdMatch", "releaseMatchToCourt"]) {
    assert.ok(
      !/updatedAt: now/.test(matchWrite(fn)),
      `${fn} must not write updatedAt — it does not change the score, and bumping ` +
        `the token refuses the save of whoever is holding the sheet`
    );
  }

  // And the writes that *do* change a result still move it, or two people could
  // silently overwrite each other.
  for (const fn of ["saveMatchScore", "overrideMatch", "clearMatchOverride"]) {
    assert.ok(/updatedAt: now/.test(matchWrite(fn)), `${fn} changes the result and must move the token`);
  }
});

check("encho can be recorded at a stage whose rules do not allow one", () => {
  // The organizer, looking for the button on a Men's Kyu elimination bout:
  // *"where do I mark encho?"* — the rules give that division encho only from the
  // semifinals, so it was gated away. Encho decides nothing; the rules gate what
  // may be *called*, not what may be written down about what happened.
  const noEncho = { minutes: 3, encho: false, hantei: true, mustDecide: true, allowDraw: false, unresolvable: false };
  assert.deepEqual(
    decisionProblems({ single: bout([], { encho: true }) }, noEncho),
    [],
    "a bout that went to overtime must be recordable whatever the stage says"
  );

  // The endings are still gated, because those are results somebody may not call.
  assert.equal(
    decisionProblems({ single: bout([], { decision: "hantei", winner: "red" }) }, { ...noEncho, hantei: false }).length,
    1
  );
});

check("a live match may only be saved from its own court", () => {
  const live = { court: "A", state: "active" };
  assert.deepEqual(
    scoreSaveProblems({ match: live, actorRole: "staff", fromCourt: "A" }),
    [],
    "the court fighting it is exactly who should be entering it"
  );
  assert.equal(
    scoreSaveProblems({ match: live, actorRole: "staff", fromCourt: "B" }).length,
    1,
    "another court table is not this one"
  );
  assert.equal(
    scoreSaveProblems({ match: live, actorRole: "admin" }).length,
    1,
    "and the desk waits too — Stand down is the way in, not rank"
  );

  // Standing it down, or recording it, releases the match to everyone.
  for (const state of ["upcoming", "completed"]) {
    assert.deepEqual(scoreSaveProblems({ match: { court: "A", state }, actorRole: "admin" }), []);
  }
});

check("staff cannot overwrite what an organizer entered", () => {
  const locked = {
    court: "A",
    state: "completed",
    organizerScored: { byEmail: "robin@example.com", at: "2026-08-15T00:00:00.000Z" },
  };

  for (const role of ["viewer", "staff"]) {
    const problems = scoreSaveProblems({ match: locked, actorRole: role, fromCourt: "A" });
    assert.equal(problems.length, 1, `${role} should be refused`);
    assert.ok(
      problems[0].includes("robin@example.com"),
      "a refusal has to say who to go and find"
    );
  }

  for (const role of ["admin"]) {
    assert.deepEqual(
      scoreSaveProblems({ match: locked, actorRole: role, fromCourt: "A" }),
      [],
      `${role} outranks the lock`
    );
  }

  assert.equal(
    scoreSaveProblems({ match: locked, actorRole: undefined }).length,
    1,
    "and an unrecognized role grants nothing"
  );
});

check("calling a locked match back on does not unlock it", () => {
  // The obvious way round it: a court table presses Call on, which is theirs to
  // press, and expects the match to become theirs again.
  const problems = scoreSaveProblems({
    match: {
      court: "A",
      state: "active",
      organizerScored: { byEmail: "robin@example.com", at: "" },
    },
    actorRole: "staff",
    fromCourt: "A",
  });
  assert.equal(problems.length, 1, "the live lock passes, the organizer lock does not");
});

check("a settled bout needs no tick to be counted in a match", () => {
  // The screenshot that started the score-sheet rebuild: 2-0 on the sheet, Record
  // result greyed out, and nobody able to work out why.
  const score = tallyMatch({
    division: { kind: "individual", specialRules: [] },
    bouts: { single: bout([ippon("red", "M"), ippon("red", "K")]) },
  });
  assert.equal(score.winner, "red", "two points wins a bout, ticked or not");
});

// ── A no-show for the whole match ───────────────────────────────────────────
//
// Distinct from a forfeited bout, which is a `BoutScore.decision` and stays
// one: a team can forfeit Chuken and still win 3-1. This is nobody appearing.

check("a whole-match forfeit decides it without inventing a score", () => {
  const walkover = matchFor("elimination", {
    forfeit: { side: "white", reason: "did not appear", byEmail: "a@b.c", at: "" },
    state: "completed",
  });
  assert.equal(effectiveWinner(walkover), "red");
  assert.equal(walkover.score, undefined, "there are no marks behind a walkover");

  // An override still wins, so a no-show entered against the wrong match can be
  // corrected without unpicking anything else.
  assert.equal(
    effectiveWinner({ ...walkover, override: { winner: "white", reason: "wrong match", byEmail: "", at: "" } }),
    "white"
  );
});

check("a walkover is reported as a walkover, never as a scoreline", () => {
  const row = toScoreSheetMatch(
    matchFor("elimination", {
      forfeit: { side: "red", reason: "did not appear", byEmail: "a@b.c", at: "" },
      state: "completed",
    }),
    divisionFor()
  );
  assert.equal(row.resultLabel, "walkover to Two");
  assert.equal(row.winnerLabel, "Two");
});

check("a whole team not appearing is five forfeited bouts", () => {
  // One tap instead of five, writing exactly the marks a
  // scorekeeper would enter one position at a time — no second concept, no
  // second answer to what a forfeit is worth.
  const absent = "white";
  const bouts = Object.fromEntries(
    boutKeys({ kind: "team", teamSize: 5 }).map((key) => [key, { ...bout(), ...forfeitedBout(absent) }])
  );
  const score = tallyMatch({ division: { kind: "team", teamSize: 5, specialRules: [] }, bouts });

  assert.equal(score.winner, "red");
  assert.equal(score.redPoints, 5, "every position is won");
  assert.equal(score.whitePoints, 0);
  assert.equal(score.redIpponTotal, 10, "and each of them is a fusensho, at 2-0");
  assert.equal(score.whiteIpponTotal, 0);
});

check("a forfeited position does not decide the rest of a team match", () => {
  // The case the whole-match walkover could never express: a team forfeits one
  // position and still loses the match on the other four.
  const score = tallyMatch({
    division: { kind: "team", teamSize: 3, specialRules: [] },
    bouts: {
      Senpo: bout([ippon("white", "M"), ippon("white", "K")]),
      Chuken: { ...bout(), ...forfeitedBout("red") },
      Taisho: bout([ippon("white", "D"), ippon("white", "M")]),
    },
  });
  assert.equal(score.winner, "white", "3-0 on bouts, one of them handed over");
  assert.equal(score.whiteIpponTotal, 6, "two fought bouts at 2, and the forfeit at 2");
});

check("a bout stored before the event list existed still reads", () => {
  // A handful of these were written while the app was being tested, and they
  // are in the live database now. A fold that throws on one takes down the
  // score sheet for a court table that has done nothing wrong.
  const legacy = {
    redIppons: ["M", "K"],
    whiteIppons: ["D"],
    redHansoku: 0,
    whiteHansoku: 2,
    winner: null,
    completed: true,
  };
  const folded = normalizeBout(legacy);
  assert.deepEqual(standingIppons(folded, "red"), ["M", "K"]);
  assert.deepEqual(standingIppons(folded, "white"), ["D"]);
  assert.equal(hansokuCount(folded, "white"), 2);
  assert.equal(creditedIppons(folded, "red"), 3, "two points, plus white's two penalties");
  assert.equal(folded.completed, true);
  assert.deepEqual(boutProblems(folded), []);

  // An empty one — which is what the two real ones are — folds to an empty bout.
  assert.deepEqual(
    normalizeBout({ redIppons: [], whiteIppons: [], redHansoku: 0, whiteHansoku: 0 }),
    emptyBout()
  );
  assert.deepEqual(normalizeBout(undefined), emptyBout());

  // And a match holding one still totals rather than throwing.
  const score = tallyMatch({
    division: { kind: "individual", specialRules: [] },
    bouts: { single: legacy },
  });
  assert.equal(score.winner, "red");
  assert.equal(score.redIpponTotal, 3);
});

check("no total is stored on a bout — every number comes from the events", () => {
  assert.deepEqual(Object.keys(emptyBout()).sort(), ["completed", "events", "winner"]);
});

// ── What a stage may end in ─────────────────────────────────────────────────

check("a later stage inherits the base rule and overrides part of it", () => {
  assert.deepEqual(rulesForStage(mensKyu, "pool"), { minutes: 3, encho: false, hantei: true });
  assert.deepEqual(rulesForStage(mensKyu, "semifinal"), { minutes: 3, encho: {}, hantei: false });
  // No `final` override, so the final falls back to the base rule rather than
  // inheriting the semifinal's.
  assert.deepEqual(rulesForStage(mensKyu, "final"), { minutes: 3, encho: false, hantei: true });
  // The third-place match is fought by the semifinal losers, under their rule.
  assert.deepEqual(rulesForStage(mensKyu, "third-place"), rulesForStage(mensKyu, "semifinal"));
});

check("the ending is stage-dependent, not division-dependent", () => {
  // The youth rule: "2′, no encho or hantei in round robin". A drawn pool
  // match is a legal result; the same division's final is not.
  const youth = { minutes: 2, encho: false, hantei: false, final: { minutes: 3, encho: {} } };
  const division = { kind: "individual", shiai: youth };

  const pool = stageOutcomeRules(division, "pool");
  assert.equal(pool.mustDecide, false);
  assert.equal(pool.allowDraw, true, "a drawn pool match stands and the standings handle it");

  const final = stageOutcomeRules(division, "final");
  assert.equal(final.mustDecide, true);
  assert.equal(final.allowDraw, false);
  assert.equal(final.encho, true);
});

check("a time-bound encho in the early rounds, unlimited from the semis", () => {
  /**
   * Men's Kyu as the organizer describes it, 2026-08-25: *"mens kyu has encho
   * for earlier rounds too - they have a time-bound encho after which it is
   * hantei. semifinals and onwards, encho is not time-bound."*
   *
   * The model already carries the difference — `encho: false | { minutes? }`,
   * where `{}` is "no limit" — so this pins the three things that have to
   * follow from it. **A rules document may not say this**: its base rule
   * is `encho: false`, so the early rounds currently offer hantei alone.
   */
  const mensKyu = {
    minutes: 3,
    encho: { minutes: 2 },
    hantei: true,
    semifinal: { encho: {} },
    final: { encho: {} },
  };
  const division = { kind: "individual", shiai: mensKyu };

  // An early knockout round: encho first, and hantei behind it.
  const early = stageOutcomeRules(division, "elimination");
  assert.equal(early.encho, true);
  assert.equal(early.hantei, true);
  assert.equal(early.unresolvable, false);

  // The semifinal overrides only the encho, and keeps the minutes it inherits.
  const semi = rulesForStage(mensKyu, "semifinal");
  assert.deepEqual(semi.encho, {}, "no limit from the semis on");
  assert.equal(semi.minutes, 3, "the match length is inherited, not lost");
  assert.equal(semi.hantei, true, "and so is hantei, unless a stage says otherwise");

  // And the heading a competitor reads says which is which.
  assert.match(formatShiai(mensKyu), /2′ encho/, "the early rounds are time-bound");
  assert.match(formatShiai(mensKyu), /SF 3′, encho/, "and the semis are not");
});

check("the encho button follows the division's own rule for that stage", () => {
  /**
   * `BoutRow` draws Encho when `rules.encho`, and not otherwise — the
   * organizer's setting, 2026-08-25: *"if there's an encho, I have the ability
   * to mark encho, and if there's no encho for that match, it doesn't appear."*
   *
   * The encho *length* is division setup and varies year to year, so the button
   * asks the document rather than the shape of the bracket. That is also why
   * the 2026-08-20 complaint — the button missing from a Men's Kyu elimination
   * bout — is a data fix and not a gating one.
   */
  const timed = {
    kind: "individual",
    shiai: { minutes: 3, encho: { minutes: 2 }, hantei: true, semifinal: { encho: {} } },
  };
  assert.equal(stageOutcomeRules(timed, "elimination").encho, true, "configured, so offered");
  assert.equal(stageOutcomeRules(timed, "semifinal").encho, true);

  const none = { kind: "individual", shiai: { minutes: 2, encho: false, hantei: false } };
  assert.equal(stageOutcomeRules(none, "pool").encho, false, "not configured, so not offered");
  assert.equal(stageOutcomeRules(none, "elimination").encho, false);
});

check("hantei is only offerable where the rules allow it", () => {
  const withHantei = stageOutcomeRules({ kind: "individual", shiai: mensKyu }, "pool");
  assert.deepEqual(allowedDecisions(withHantei), ["ippon", "hantei", "forfeit", "draw"]);

  const semi = stageOutcomeRules({ kind: "individual", shiai: mensKyu }, "semifinal");
  assert.deepEqual(allowedDecisions(semi), ["ippon", "encho", "forfeit"]);
  assert.ok(!allowedDecisions(semi).includes("hantei"), "the semifinal rule turns hantei off");
});

check("a team bout may be drawn even in a final — the match may not", () => {
  const rules = stageOutcomeRules({ kind: "team", shiai: { minutes: 3, encho: false, hantei: false } }, "final");
  assert.equal(rules.allowDraw, true, "a team match is decided on bouts won; a level bout is ordinary");
  assert.equal(rules.mustDecide, true);
});

check("an ending the stage forbids is refused, wherever it was entered", () => {
  const pool = stageOutcomeRules({ kind: "individual", shiai: { minutes: 2, encho: false, hantei: false } }, "pool");
  assert.deepEqual(
    decisionProblems({ single: bout([], { decision: "hantei", winner: "red" }) }, pool),
    ["This match: these rules do not allow hantei at this stage."]
  );
  assert.deepEqual(decisionProblems({ single: bout([], { decision: "draw" }) }, pool), []);

  const final = stageOutcomeRules({ kind: "individual", shiai: { minutes: 3, encho: {}, hantei: true } }, "final");
  assert.deepEqual(decisionProblems({ single: bout([], { decision: "hantei" }) }, final), []);
  assert.equal(decisionProblems({ single: bout([], { decision: "draw" }) }, final).length, 1);
});

check("a knockout with neither encho nor hantei is flagged as unresolvable", () => {
  const stuck = stageOutcomeRules({ kind: "individual", shiai: { minutes: 3, encho: false, hantei: false } }, "final");
  assert.equal(stuck.unresolvable, true, "nothing in these rules can break a tie");

  const division = {
    id: "d",
    kind: "individual",
    shiai: { minutes: 2, encho: false, hantei: false },
    format: { type: "round-robin", court: "A", groups: 1, advancePerGroup: 2, knockout: "final", finalStage: "inline" },
  };
  assert.equal(shiaiWarnings(division).length, 1, "the final has no way to end");
  // The pool rounds of that same division are fine, so the warning must not
  // fire for a round-robin that ends in the table.
  assert.deepEqual(shiaiWarnings({ ...division, format: { ...division.format, knockout: "none" } }), []);
});


// ── Sudden death ────────────────────────────────────────────────────────────

const team = { kind: "team", teamSize: 3 };
const knockout = { mustDecide: true };
const pool = { mustDecide: false };

/** A 3-person team match, level at 1–1 with the middle bout drawn. */
const drawnTeamBouts = () => ({
  Senpo: bout([ippon("red", "M")], { completed: true }),
  Chuken: bout([], { completed: true }),
  Taisho: bout([ippon("white", "K")], { completed: true }),
});

check("a drawn knockout team match goes to sudden death; a pool one does not", () => {
  const score = tallyMatch({
    division: { ...team, specialRules: [] },
    bouts: drawnTeamBouts(),
  });
  assert.equal(score.winner, "draw");
  assert.equal(needsSuddenDeath(team, knockout, score), true);
  // Adult team rules of "3′, no encho" — a drawn pool match stands.
  assert.equal(needsSuddenDeath(team, pool, score), false);
  // An individual match is resolved by encho or hantei, never by a tiebreak.
  assert.equal(
    needsSuddenDeath({ kind: "individual" }, knockout, score),
    false
  );
});

check("a team match still being fought is not drawn, it is unfinished", () => {
  const bouts = drawnTeamBouts();
  bouts.Taisho = bout();
  const score = tallyMatch({ division: { ...team, specialRules: [] }, bouts });
  assert.equal(score.winner, null);
  assert.equal(needsSuddenDeath(team, knockout, score), false, "1-0 with a bout to run is not a tie");
});

check("a won daihyosen counts as a match won", () => {
  /**
   * This assertion used to read "the tiebreak decides the match **without
   * touching the score**", on the grounds that a team match that finished 1–1
   * finished 1–1. An organizer overturned that, looking at a 2–2
   * settled on the extra bout: *"organizer screen should say 2–3 as well, since
   * that is what the end result was of how many matches won."*
   *
   * Only the bout count moves. The ippon totals are still the five positions',
   * because those are what a pool table sums and a daihyosen is in nobody's
   * pool.
   */
  const score = tallyMatch({
    division: { ...team, specialRules: [] },
    bouts: {
      ...drawnTeamBouts(),
      [SUDDEN_DEATH_KEY]: bout([ippon("white", "M")], { completed: true }),
    },
    tiebreak: { red: "r1", white: "r2" },
  });
  assert.equal(score.winner, "white", "first point in sudden death wins the match");
  assert.equal(score.redPoints, 1, "the five positions went 1-1");
  assert.equal(score.whitePoints, 2, "and the extra bout is white's second");
  assert.equal(score.whiteIpponTotal, 1, "ippon totals stay the positions' own");
  assert.deepEqual(score.tiebreak, { red: "r1", white: "r2" });
  assert.ok(score.bouts[SUDDEN_DEATH_KEY], "the extra bout is kept on the score");
});

check("one point wins a daihyosen — it does not wait for a second", () => {
  /**
   * Sudden death is first point wins, no time limit, which is what the panel
   * says on screen. This used to ask `boutComplete` for two ippons, so the
   * organizer scored the winning kote, named both representatives, and found
   * *Record result* greyed out over a tiebreak that was already won.
   */
  const score = tallyMatch({
    division: { ...team, specialRules: [] },
    bouts: { ...drawnTeamBouts(), [SUDDEN_DEATH_KEY]: bout([ippon("white", "M")]) },
  });
  assert.equal(score.winner, "white");
});

check("an untouched tiebreak leaves the match drawn", () => {
  // The case the old assertion was reaching for: nothing recorded at all.
  const score = tallyMatch({
    division: { ...team, specialRules: [] },
    bouts: { ...drawnTeamBouts(), [SUDDEN_DEATH_KEY]: bout([]) },
  });
  assert.equal(score.winner, "draw", "nobody advances on a bout nobody has fought");
});

check("a daihyosen cannot be recorded level", () => {
  const level = { ...drawnTeamBouts(), [SUDDEN_DEATH_KEY]: bout([], { completed: true }) };
  const problems = tiebreakProblems({
    division: team,
    rules: knockout,
    bouts: level,
    tiebreak: { red: "r1", white: "w1" },
  });
  assert.ok(problems.some((p) => /first point wins/.test(p)));
});

check("a tiebreak has to name two people, and they have to be on the teams", () => {
  const bouts = { ...drawnTeamBouts(), [SUDDEN_DEATH_KEY]: bout([ippon("red", "M")], { completed: true }) };
  const rosters = { red: ["r1", "r2", "r3"], white: ["w1", "w2", "w3"] };

  assert.deepEqual(
    tiebreakProblems({ division: team, rules: knockout, bouts, tiebreak: { red: "r1", white: "w2" }, rosters }),
    []
  );
  assert.equal(
    tiebreakProblems({ division: team, rules: knockout, bouts, rosters }).length,
    1,
    "nobody named"
  );
  assert.equal(
    tiebreakProblems({
      division: team,
      rules: knockout,
      bouts,
      tiebreak: { red: "r1", white: "r2" },
      rosters,
    }).length,
    1,
    "white fielded somebody off red's team"
  );
  // Nothing to check against is different from an empty team: a roster that
  // could not be read must not reject everybody.
  assert.deepEqual(
    tiebreakProblems({ division: team, rules: knockout, bouts, tiebreak: { red: "x", white: "y" } }),
    []
  );
});

check("sudden death is first point wins — it cannot be drawn or belong to a pool match", () => {
  const level = { ...drawnTeamBouts(), [SUDDEN_DEATH_KEY]: bout([], { completed: true }) };
  assert.equal(
    tiebreakProblems({ division: team, rules: knockout, bouts: level, tiebreak: { red: "r", white: "w" } }).length,
    1,
    "a drawn tiebreak decides nothing"
  );

  const bouts = { ...drawnTeamBouts(), [SUDDEN_DEATH_KEY]: bout([ippon("red", "M")], { completed: true }) };
  assert.equal(
    tiebreakProblems({ division: team, rules: pool, bouts, tiebreak: { red: "r", white: "w" } }).length,
    1,
    "a pool match stands as a draw"
  );
  assert.equal(
    tiebreakProblems({ division: { kind: "individual" }, rules: knockout, bouts, tiebreak: { red: "r", white: "w" } }).length,
    1,
    "only a team match goes to sudden death"
  );
});

check("the tiebreak's rule is its own, not the division's", () => {
  // A division running 3′ with no encho still resolves its knockout ties this
  // way — that is what makes it a tiebreak rather than another bout.
  const rules = suddenDeathRules();
  assert.equal(rules.encho, true);
  assert.equal(rules.hantei, false);
  assert.equal(rules.allowDraw, false);
  assert.equal(rules.unresolvable, false);
  assert.deepEqual(allowedDecisions(rules), ["ippon", "encho", "forfeit"]);
});

// ── One shape for both screens ──────────────────────────────────────────────

check("the organizer's board and the court table build the same row", () => {
  // Not a tautology: the two screens each derived this by hand before, and the
  // rules half is exactly what one of them was missing.
  const row = toScoreSheetMatch(matchFor("semifinal"), divisionFor());
  assert.equal(row.rules.hantei, false, "the semifinal rule turns hantei off");
  assert.equal(row.rules.encho, true);
  assert.equal(row.rules.mustDecide, true);
  assert.equal(row.divisionName, "Men's Kyu");
  assert.equal(row.ready, true);
});

check("a slot still waiting on an earlier result is not scoreable", () => {
  const row = toScoreSheetMatch(
    matchFor("final", { white: { kind: "tbd", label: "—", sourceRef: "winner of 3" } }),
    divisionFor()
  );
  assert.equal(row.ready, false, "a bout between two dashes is not a bout");
});

check("the handicap comes off the division, not off the screen", () => {
  const row = toScoreSheetMatch(
    matchFor("pool"),
    divisionFor({
      kind: "team",
      teamSize: 3,
      specialRules: [{ kind: "short-team-handicap", playsTwicePosition: "Chuken", penalty: 2 }],
    })
  );
  assert.equal(row.handicapEnabled, true);
  assert.equal(row.handicapPenalty, 2);
  assert.equal(row.teamSize, 3);
});

check("the sheet carries the version it was opened at", () => {
  // Phase 5's correctness mechanism: the save sends this back and the server
  // refuses it if somebody else has written since.
  const row = toScoreSheetMatch(matchFor("pool", { updatedAt: "2026-07-30T12:00:00.000Z" }), divisionFor());
  assert.equal(row.updatedAt, "2026-07-30T12:00:00.000Z");
  assert.equal(row.editing, undefined);

  const held = toScoreSheetMatch(
    matchFor("pool", { editing: { byEmail: "robin@example.com", at: "2026-07-30T12:00:00.000Z" } }),
    divisionFor()
  );
  assert.equal(held.editing.byEmail, "robin@example.com");
});

check("the first point reaches both boards through the shared row", () => {
  const row = toScoreSheetMatch(
    matchFor("pool", {
      state: "completed",
      score: {
        bouts: { single: bout([ippon("white", "K"), ippon("white", "M")], { completed: true }) },
        redPoints: 0,
        whitePoints: 2,
        redIpponTotal: 0,
        whiteIpponTotal: 2,
        winner: "white",
      },
    }),
    divisionFor()
  );
  assert.equal(row.firstPointLabel, "First point: Kote to Two");
  assert.equal(
    toScoreSheetMatch(matchFor("pool"), divisionFor()).firstPointLabel,
    undefined,
    "an unscored match has no first point"
  );
});

check("an override is what the result line reports, not the ippons", () => {
  const row = toScoreSheetMatch(
    matchFor("final", {
      state: "completed",
      score: { bouts: {}, redPoints: 0, whitePoints: 2, redIpponTotal: 0, whiteIpponTotal: 2, winner: "white" },
      override: { winner: "red", reason: "paper sheet", byEmail: "a@b.c", at: "" },
    }),
    divisionFor()
  );
  assert.equal(row.winnerLabel, "One", "the override decides who won");
  assert.equal(row.resultLabel, "0–2 to One");
});

// ─────────────────────────────────────────────────────────────────────────────
// The run of play, change 5
// ─────────────────────────────────────────────────────────────────────────────

check("the run of play is interleaved, in the order the points were called", () => {
  const b = bout([ippon("red", "M"), ippon("white", "D"), ippon("red", "K")]);
  assert.deepEqual(
    runOfPlay(b).map((p) => `${p.side}:${p.from}`),
    ["red:M", "white:D", "red:K"],
    "this is the sequence two parallel arrays could not have recorded"
  );
  // The thing the sheet used to show instead, and why it was not enough.
  assert.deepEqual(standingIppons(b, "red"), ["M", "K"]);
  assert.deepEqual(standingIppons(b, "white"), ["D"]);
});

check("a cancelled point stays in the run, marked", () => {
  const run = runOfPlay(bout([ippon("red", "M"), ippon("white", "D"), torikeshi("red", 0)]));
  assert.equal(run.length, 2, "the torikeshi does not remove the point from the record");
  assert.equal(run[0].cancelled, true, "it marks it");
  assert.equal(run[1].cancelled, false);
});

check("a hansoku point lands on the opponent, and only on the even one", () => {
  assert.deepEqual(runOfPlay(bout([hansoku("red")])), [], "one hansoku is a warning");
  const run = runOfPlay(bout([hansoku("red"), hansoku("red")]));
  assert.equal(run.length, 1);
  assert.equal(run[0].side, "white", "the point is the opponent's");
  assert.equal(run[0].from, "hansoku");
});

check("firstPoint is the first of the run that still stands", () => {
  // Expressed over runOfPlay, so the sheet's sequence and its "first point"
  // line cannot disagree about which mark came first.
  const b = bout([ippon("red", "M"), ippon("white", "D"), torikeshi("red", 0)]);
  assert.equal(firstPoint(b)?.side, "white", "a point taken back was never first");
  assert.equal(firstPoint(b)?.from, "D");
  assert.deepEqual(
    firstPoint(b),
    (() => {
      const found = runOfPlay(b).find((p) => !p.cancelled);
      const rest = { side: found.side, from: found.from, index: found.index };
      return rest;
    })(),
    "one fold, two readers"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// A court table's queue, changes 9, 10 and 11
// ─────────────────────────────────────────────────────────────────────────────

const queued = (id, divisionId, state = "upcoming") => ({ id, divisionId, state });

check("a court table is shown three matches and told how many are left", () => {
  const q = courtQueue([
    queued("a", "mk", "completed"),
    queued("b", "mk", "active"),
    queued("c", "mk"),
    queued("d", "mk"),
    queued("e", "mk"),
  ]);
  assert.equal(q.onNow?.match.id, "b");
  assert.equal(q.onDeck?.match.id, "c");
  assert.equal(q.after?.match.id, "d");
  assert.equal(q.remaining, 1, "and 1 more today");
  assert.deepEqual(q.fought.map((m) => m.id), ["a"], "fought is collapsed, never dropped");
});

check("the active match leads even when something earlier is unfought", () => {
  const q = courtQueue([queued("a", "mk"), queued("b", "mk", "active")]);
  assert.equal(q.onNow?.match.id, "b", "it is the match being watched");
  assert.equal(q.onDeck?.match.id, "a", "the skipped one is still next");
});

check("an active match that nobody can fight does not lead the queue", () => {
  // Found on the live card 2026-08-26. Junior Youth's Group A finished level, so
  // the semifinal it feeds was auto-called-on with a blank red side the instant
  // the last pool match was recorded — and it then sat above the tiebreaker that
  // had been inserted at the right position to settle it.
  //
  // The "active leads" rule is for a court standing in front of a match it
  // called out of order. A match with a dash on one side is being fought by
  // nobody, and holding the top slot only hides what the court should do next.
  const q = courtQueue([
    { ...queued("tiebreak", "jy"), ready: true },
    { ...queued("sf1", "jy", "active"), ready: false },
  ]);
  assert.equal(q.onNow?.match.id, "tiebreak", "the match that can be fought");
  assert.equal(q.onDeck?.match.id, "sf1", "and the blocked one is still next in order");
});

check("an active match that can be fought still leads", () => {
  // The original rule, unchanged where it applies.
  const q = courtQueue([
    { ...queued("a", "mk"), ready: true },
    { ...queued("b", "mk", "active"), ready: true },
  ]);
  assert.equal(q.onNow?.match.id, "b");
});

check("a queue that says nothing about readiness behaves as it always did", () => {
  // `ready` is optional, so every caller that has not worked it out keeps the
  // behaviour it had rather than silently losing the active-leads rule.
  const q = courtQueue([queued("a", "mk"), queued("b", "mk", "active")]);
  assert.equal(q.onNow?.match.id, "b");
});

check("both sides named is a fact about kind, not about the em dash", () => {
  const tbd = { kind: "tbd", label: "—" };
  const person = { kind: "individual", label: "K. Oda" };
  assert.equal(bothSidesNamed({ red: person, white: person }), true);
  assert.equal(bothSidesNamed({ red: tbd, white: person }), false);
  assert.equal(bothSidesNamed({ red: person, white: tbd }), false);
  // A bye is somebody's *absence*, which is a known fact, not a pending one.
  assert.equal(bothSidesNamed({ red: person, white: { kind: "bye", label: "Bye" } }), true);
});

check("a change of division is announced, because the rules change with it", () => {
  const q = courtQueue([
    queued("a", "mk", "completed"),
    queued("b", "mk"),
    queued("c", "womens"),
  ]);
  assert.equal(q.onNow?.startsDivision, false, "still the division just fought");
  assert.equal(q.onDeck?.startsDivision, true, "this one crosses");
});

check("the first match of the day announces nothing", () => {
  const q = courtQueue([queued("a", "mk"), queued("b", "mk")]);
  assert.equal(q.onNow?.startsDivision, false, "there is nothing to have changed from");
});

check("an empty court has a queue and no matches in it", () => {
  const q = courtQueue([]);
  assert.equal(q.onNow, undefined);
  assert.equal(q.remaining, 0);
  assert.deepEqual(q.fought, []);
});

check("recording a result tees up the next unfought match", () => {
  const court = [queued("a", "mk", "completed"), queued("b", "mk"), queued("c", "mk")];
  assert.equal(nextToScore(court, "a")?.id, "b");
  assert.equal(nextToScore(court, "b")?.id, "c");
});

check("it wraps back to a match the court scored past", () => {
  const court = [queued("a", "mk"), queued("b", "mk", "completed")];
  assert.equal(nextToScore(court, "b")?.id, "a", "unfought work behind is not 'nothing left'");
});

check("a finished court tees up nothing", () => {
  const court = [queued("a", "mk", "completed"), queued("b", "mk", "completed")];
  assert.equal(nextToScore(court, "b"), undefined, "the screen says so rather than opening one");
  assert.equal(nextToScore(court, "nope"), undefined, "and an unknown id is not a wrap");
});

// ── How far off a competitor is ───────────────────────────────

check("a waiting competitor is told the divisions before theirs, not only the matches", () => {
  // A court running three divisions in order. Nothing has been fought, and the
  // reader is in the third — thirty-odd matches is a number nobody can picture,
  // "two divisions before yours" is the same wait in the unit the hall
  // announces in.
  const order = [
    queued("a1", "mens-kyu"),
    queued("a2", "mens-kyu"),
    queued("b1", "mens-3-dan"),
    queued("c1", "mens-senior"),
    queued("c2", "mens-senior"),
  ];

  assert.deepEqual(queuePosition(order, "c1", "mens-senior"), { ahead: 3, divisionsAhead: 2 });

  // The first division on the court has nobody in front of it, so the count is
  // omitted rather than printed as zero.
  assert.deepEqual(queuePosition(order, "a2", "mens-kyu"), { ahead: 1 });
});

check("the division count stops once their own division has begun", () => {
  // Their division is under way on this court, so what is in front of them is
  // their own division's matches and the divisions before it are finished or
  // finishing. Counting them then says nothing, and the match number is the
  // live answer from that point.
  const running = [
    queued("a1", "mens-kyu", "completed"),
    queued("b1", "mens-3-dan", "active"),
    queued("b2", "mens-3-dan"),
    queued("b3", "mens-3-dan"),
  ];
  assert.deepEqual(queuePosition(running, "b3", "mens-3-dan"), { ahead: 2 });

  // Completed counts as begun too, not just active.
  const done = [queued("b1", "mens-3-dan", "completed"), queued("b2", "mens-3-dan")];
  assert.deepEqual(queuePosition(done, "b2", "mens-3-dan"), { ahead: 0 });
});

check("a fought division ahead is not counted, and an unknown match is not guessed at", () => {
  const order = [
    queued("a1", "mens-kyu", "completed"),
    queued("a2", "mens-kyu", "completed"),
    queued("b1", "mens-3-dan"),
    queued("c1", "mens-senior"),
  ];
  // Men's Kyu is done, so one division is genuinely still in the way.
  assert.deepEqual(queuePosition(order, "c1", "mens-senior"), { ahead: 1, divisionsAhead: 1 });

  // A match this court is not running: nothing in front of it here, and no
  // invented division count.
  assert.deepEqual(queuePosition(order, "nowhere", "mens-senior"), { ahead: 0 });
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-scoring: ${passed} checks passed`);
