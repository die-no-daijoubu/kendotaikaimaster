/**
 * Checks the schedule projection.
 *
 *   npm run verify:schedule
 *
 * Pure — no server, no Firestore. The assertions worth having here are the ones
 * about *precedence*: a recorded fact must never be projected over, a live match
 * that has overrun must push the rest of the court out rather than be wished
 * forward, and a court that is running fast must pull its own estimate down
 * without anybody touching a setting. Those are the three things that decide
 * whether the screen is still worth looking at at 2pm.
 *
 * The timezone check is not decoration either. The server runs in UTC; a match
 * called at 9am Eastern would otherwise project at 13:00 and take every time
 * after it along.
 */
import assert from "node:assert/strict";

import { boardClock } from "@/lib/board-clock";
import { scheduleSchema } from "@/lib/schemas";

import { expectedMatchMinutes } from "@/lib/match-time";
import {
  CELL_MINUTES,
  breakPositionFor,
  cellSpan,
  layOutGrid,
  occupantsOfRow,
  rowTime,
} from "@/lib/schedule-grid";
import {
  hallProblems,
  shinpanRowProblems,
  teamOverlapProblems,
  troubledRows,
} from "@/lib/schedule-rules";
import {
  FINALS_MINUTES_EACH,
  LUNCH_LABEL,
  LUNCH_MINUTES,
  LUNCH_TARGET,
  insertBlock,
  layOutDay,
  nextBlockId,
  onCourt,
  renumberCourt,
} from "@/lib/schedule-day";
import {
  alternativeFormat,
  cleanSplits,
  assignmentProblems,
  fillEmptyCourts,
  finalsHeldToEnd,
  planTheDay,
  suggestedCourts,
  FORMAT_THRESHOLDS_LONG,
  FORMAT_THRESHOLDS_SHORT,
  proposeFormat,
  sortForRunning,
  youthDivisions,
  youthCourtFor,
  WOMENS_COURT,
  courtsByDivision,
  estimatedBlockMinutes,
  estimatedMatches,
  formatForCourts,
  labelBlocks,
  matchesPerCourt,
  unplacedDivisions,
} from "@/lib/schedule-plan";
import {
  byCourtOrder,
  clockTime,
  courtOrder,
  formatDuration,
  matchMoveProblems,
  minutesOfDay,
  nominalMinutes,
  partsOf,
  observedMinutes,
  parseClock,
  projectSchedule,
  scheduleProblems,
} from "@/lib/schedule";
import { codesFor } from "@/lib/divisions";
import { whereToStand } from "@/lib/publication";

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

/**
 * Two minutes on top of the bout, so a 3′ match is five and the arithmetic
 * below stays readable.
 *
 * This used to carry three percentages and an encho allowance as well. They are
 * gone: a match is its bout plus one number, and the checks that exercised the
 * weighted average went with the model. See `lib/match-time.ts`.
 */
const SETTINGS = {
  startsAt: "09:00",
  turnaroundMinutes: 2,
};

/** 2026-04-19 is a Sunday in Eastern Standard Time (UTC-5). */
const at = (clock) => {
  const [h, m] = clock.split(":").map(Number);
  return new Date(Date.UTC(2026, 10, 15, h + 5, m)).toISOString();
};

let seq = 0;
const match = (overrides = {}) => ({
  id: `m${(seq += 1)}`,
  court: "A",
  divisionId: "kyu",
  sequence: seq,
  stage: "pool",
  state: "upcoming",
  ...overrides,
});

const division = (overrides = {}) => ({
  id: "kyu",
  name: "Men's Kyu",
  status: "active",
  shiai: { minutes: 3, encho: false, hantei: true },
  ...overrides,
});

const block = (overrides = {}) => ({
  id: "b1",
  court: "A",
  order: 10,
  kind: "division",
  divisionId: "kyu",
  ...overrides,
});

/** A knockout format on its own. `elim()` below wraps one in a division. */
const elimFormat = (overrides = {}) => ({
  type: "single-elim",
  splits: [],
  finalStage: "inline",
  thirdPlace: false,
  ...overrides,
});

// ── Clock arithmetic ────────────────────────────────────────────────────────

check("clock times round-trip", () => {
  assert.equal(clockTime(9 * 60), "09:00");
  assert.equal(clockTime(13 * 60 + 5), "13:05");
  assert.equal(parseClock("09:00"), 540);
  assert.equal(parseClock("17:30"), 1050);
  assert.equal(parseClock("nonsense"), null);
  assert.equal(parseClock("25:00"), null);
  assert.equal(parseClock(undefined), null);
});

check("a timestamp is read in the hall's timezone, not the server's", () => {
  // 13:00 UTC is 9am in the hall in April — daylight time, so an hour off
  // what the same clock reading means in winter, which is exactly why this
  // converts rather than assuming an offset. Reading it as UTC would project
  // the first match of the day at 1pm and everything after it with it.
  assert.equal(minutesOfDay("2026-04-19T13:00:00.000Z"), 9 * 60);
  assert.equal(minutesOfDay(undefined), null);
  assert.equal(minutesOfDay("not a timestamp"), null);
});

check("durations read as words", () => {
  assert.equal(formatDuration(45), "45m");
  assert.equal(formatDuration(60), "1h");
  assert.equal(formatDuration(80), "1h 20m");
});

// ── Estimating ──────────────────────────────────────────────────────────────

check("a nominal match is the bout plus one number, and nothing else", () => {
  assert.equal(nominalMinutes(division(), "pool", SETTINGS), 5, "3′ bout + 2′");

  // The per-stage bout length is what actually varies and what the printed
  // program's shiai-time table sets: 2′ for the children, 4′ for a final.
  const longFinal = division({
    shiai: { minutes: 3, encho: false, hantei: true, final: { minutes: 4 } },
  });
  assert.equal(nominalMinutes(longFinal, "pool", SETTINGS), 5);
  assert.equal(nominalMinutes(longFinal, "final", SETTINGS), 6, "a 4′ final costs a minute more");

  // Permitting encho no longer buys a second knob. Under the model this
  // replaced it moved the average by 0.45 minutes — sixty-six matches to shift
  // a block by one half-hour cell.
  const withEncho = division({
    shiai: { minutes: 3, encho: {}, hantei: true },
  });
  assert.equal(nominalMinutes(withEncho, "pool", SETTINGS), 5);

  // A division nobody has set times for still occupies real time.
  assert.equal(nominalMinutes(undefined, "pool", SETTINGS), 5);
});

check("one knob: a match is its bout plus one number", () => {
  // The model this replaced was a weighted average over three percentages plus
  // a constant for how long a decisive bout runs. It agreed with this to within
  // six tenths of a minute at every bout length the tournament runs, and it
  // asked for real knowledge in a form nobody has it in.
  const schedule = { turnaroundMinutes: 1.5 };
  assert.equal(expectedMatchMinutes({ minutes: 3, encho: false, hantei: false }, schedule), 4.5);
  assert.equal(expectedMatchMinutes({ minutes: 2, encho: false, hantei: false }, schedule), 3.5);
  assert.equal(expectedMatchMinutes({ minutes: 4, encho: false, hantei: false }, schedule), 5.5);
  assert.equal(
    expectedMatchMinutes({ minutes: 3, encho: {}, hantei: false }, schedule),
    4.5,
    "permitting encho no longer buys a second knob"
  );
  assert.equal(expectedMatchMinutes(undefined, schedule), 4.5, "and no rule is still a 3′ bout");
});

check("a division takes the courts it can actually meet on", () => {
  // The program's own answer: 16 on one court, 21 and 22 and 27
  // on two, 41 on four. Powers of two, because the halves have to meet — three
  // courts leaves one piece waiting while the other two fight.
  assert.equal(suggestedCourts(16, 4), 1);
  assert.equal(suggestedCourts(22, 4), 2);
  assert.equal(suggestedCourts(41, 4), 4);
  assert.equal(suggestedCourts(41, 3), 2, "with three free it takes two, not three");
  assert.equal(suggestedCourts(2, 4), 1);
});

check("the observed rate needs enough matches before it is believed", () => {
  const four = Array.from({ length: 4 }, (_, i) =>
    match({ state: "completed", startedAt: at(`10:0${i}`), completedAt: at(`10:0${i + 4}`) })
  );
  assert.equal(observedMinutes(four, SETTINGS), null, "one slow morning must not set the day");

  const six = Array.from({ length: 6 }, () =>
    match({ state: "completed", startedAt: at("10:00"), completedAt: at("10:06") })
  );
  assert.equal(observedMinutes(six, SETTINGS), 8, "6 minutes fighting plus the turnaround");
});

check("the median ignores one twenty-minute stoppage", () => {
  const matches = [
    ...Array.from({ length: 5 }, () =>
      match({ state: "completed", startedAt: at("10:00"), completedAt: at("10:04") })
    ),
    match({ state: "completed", startedAt: at("11:00"), completedAt: at("11:30") }),
  ];
  assert.equal(observedMinutes(matches, SETTINGS), 6, "a mean would say 10");
});

// ── The projection ──────────────────────────────────────────────────────────

check("an empty grid projects nothing and does not throw", () => {
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [] },
    matches: [],
    divisions: [division()],
  });
  assert.deepEqual(projection.courts, []);
  assert.equal(projection.end, 540);
});

check("matches run from the start of the day, in sequence", () => {
  const matches = [match(), match(), match()];
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    matches,
    divisions: [division()],
  });
  const [court] = projection.courts;
  assert.deepEqual(court.matches.map((m) => clockTime(m.start)), ["09:00", "09:05", "09:10"]);
  assert.equal(clockTime(court.blocks[0].end), "09:15");
  assert.equal(court.basis, "nominal");
});

check("what has happened is never projected over", () => {
  // The first match started late and took twelve minutes. The projection has to
  // report that, not the five minutes it expected.
  const matches = [
    match({ state: "completed", startedAt: at("09:10"), completedAt: at("09:22") }),
    match(),
  ];
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    matches,
    divisions: [division()],
  });
  const [first, second] = projection.courts[0].matches;
  assert.equal(clockTime(first.start), "09:10");
  assert.equal(first.actual, true);
  assert.equal(first.minutes, 12);
  assert.equal(clockTime(second.start), "09:24", "the next match follows the real finish");
});

check("a live match that has overrun pushes the court out", () => {
  const matches = [match({ state: "active", startedAt: at("09:00") }), match()];
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    matches,
    divisions: [division()],
    now: at("09:20"),
  });
  const [live, next] = projection.courts[0].matches;
  assert.equal(live.minutes, 20, "it has been on for twenty minutes, whatever was expected");
  assert.equal(clockTime(next.start), "09:20", "wishing it forward would say 09:05");
  assert.equal(projection.courts[0].blocks[0].live, true);
});

check("a court learns its own pace", () => {
  // Six two-minute matches: this court is running at 4 minutes a match, not the
  // nominal 5. The seventh should be projected on what the court is doing.
  const done = Array.from({ length: 6 }, (_, i) =>
    match({
      state: "completed",
      startedAt: at(`09:${String(i * 4).padStart(2, "0")}`),
      completedAt: at(`09:${String(i * 4 + 2).padStart(2, "0")}`),
    })
  );
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    matches: [...done, match()],
    divisions: [division()],
  });
  const court = projection.courts[0];
  assert.equal(court.basis, "observed");
  assert.equal(court.perMatchMinutes, 4);
  assert.equal(court.matches.at(-1).minutes, 4, "the nominal 5 should have been dropped");
});

check("a break takes the time it is given", () => {
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [
        block(),
        block({ id: "b2", order: 20, kind: "break", label: "Lunch", minutes: 45, divisionId: undefined }),
        block({ id: "b3", order: 30, divisionId: "senior" }),
      ],
    },
    matches: [match(), match({ divisionId: "senior" })],
    divisions: [division(), division({ id: "senior", name: "Women's Senior" })],
  });
  const [first, lunch, after] = projection.courts[0].blocks;
  assert.equal(clockTime(first.end), "09:05");
  assert.equal(clockTime(lunch.start), "09:05");
  assert.equal(clockTime(lunch.end), "09:50");
  assert.equal(clockTime(after.start), "09:50", "the afternoon starts when lunch ends");
});

check("a pinned block holds its time when the court is early", () => {
  // Finals are called at 5:30 whether or not the court finished at 4:40.
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [block(), block({ id: "b2", order: 20, divisionId: "final", pinnedStart: "17:30" })],
    },
    matches: [match(), match({ divisionId: "final", stage: "final" })],
    divisions: [division(), division({ id: "final", name: "Finals" })],
  });
  const finals = projection.courts[0].blocks[1];
  assert.equal(clockTime(finals.start), "17:30");
  assert.equal(finals.lateBy, undefined);
});

check("a pinned block that cannot hold its time says so", () => {
  // Forty matches at five minutes each runs past a 10:00 pin by an hour.
  const matches = Array.from({ length: 40 }, () => match());
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [
        block(),
        // "fixed", because being pushed past a *called* time is the case worth
        // shouting about. Lunch is "around 12:00" and gets no red at all.
        block({ id: "b2", order: 20, divisionId: "final", pinnedStart: "10:00", pinnedRule: "fixed" }),
      ],
    },
    matches: [...matches, match({ divisionId: "final", stage: "final" })],
    divisions: [division(), division({ id: "final", name: "Finals" })],
  });
  const finals = projection.courts[0].blocks[1];
  assert.equal(clockTime(finals.start), "12:20", "it cannot start before the court is free");
  assert.equal(finals.lateBy, 140, "and the screen has to say how far past its call it is");
});

check("a split block only takes its own half of the division", () => {
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [
        block({ splitLabel: "A" }),
        block({ id: "b2", court: "B", splitLabel: "B" }),
      ],
    },
    matches: [
      match({ splitLabel: "A" }),
      match({ splitLabel: "A" }),
      match({ court: "B", splitLabel: "B" }),
    ],
    divisions: [division()],
  });
  assert.equal(projection.courts.find((c) => c.court === "A").blocks[0].matchCount, 2);
  assert.equal(projection.courts.find((c) => c.court === "B").blocks[0].matchCount, 1);
});

check("matches with no block are reported rather than dropped", () => {
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    matches: [match(), match({ divisionId: "orphan" })],
    divisions: [division()],
  });
  assert.equal(projection.unscheduled.length, 1);
  assert.equal(projection.unscheduled[0].divisionId, "orphan");
});

// ── Moving a match to another court ─────────────────────────────────────────
//
// The first thing in the app that disagrees with its own division on purpose.
// `Match.court` is overwritten and the drawn court recorded, so every reader
// that already meant "where is this being fought" stays right — these check the
// three that have to do something else.

/** Drawn on A, being fought on B. */
const moved = (overrides = {}) =>
  match({
    court: "B",
    movedFrom: { court: "A", reason: "court A running long", byEmail: "a@b.c", at: at("14:00") },
    ...overrides,
  });

check("a moved match is projected on the court running it, not called a mistake", () => {
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", court: "B", divisionId: "other" })] },
    matches: [match(), moved()],
    divisions: [division(), division({ id: "other", name: "Other" })],
  });

  assert.deepEqual(projection.unscheduled, [], "an organizer's move is not a mis-drawn division");
  assert.equal(projection.moved.length, 1);
  assert.equal(projection.moved[0].from, "A");
  assert.equal(projection.moved[0].court, "B");

  // On B's clock, and belonging to no block there — which is what the move is.
  const b = projection.courts.find((c) => c.court === "B");
  const guest = b.matches.find((m) => m.movedFrom === "A");
  assert.ok(guest, "B is running it");
  assert.equal(guest.blockId, undefined, "it belongs to no block on B");
  assert.ok(
    !projection.courts.find((c) => c.court === "A").matches.some((m) => m.matchId === guest.matchId),
    "and A has stopped running it"
  );
});

check("a guest queues behind everything the grid gave the court", () => {
  // B has two of its own and takes one from A. Sequence restarts per court, so
  // interleaving by it would put the guest in front of work B has been calling.
  const own = [match({ court: "B", divisionId: "other" }), match({ court: "B", divisionId: "other" })];
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", court: "B", divisionId: "other" })] },
    matches: [...own, moved({ sequence: 1 })],
    divisions: [division(), division({ id: "other", name: "Other" })],
  });
  const b = projection.courts.find((c) => c.court === "B");
  assert.deepEqual(b.matches.map((m) => clockTime(m.start)), ["09:00", "09:05", "09:10"]);
  assert.equal(b.matches.at(-1).movedFrom, "A", "the guest goes last despite being sequence 1");
});

check("the order rule is guests last, then by the number on the sheet", () => {
  const rows = [
    { sequence: 2, movedFrom: { court: "A" } },
    { sequence: 5 },
    { sequence: 1, movedFrom: { court: "C" } },
    { sequence: 3 },
  ];
  assert.deepEqual(
    [...rows].sort(byCourtOrder).map((r) => `${r.movedFrom ? "guest" : "own"}${r.sequence}`),
    ["own3", "own5", "guest1", "guest2"]
  );
});

check("a court runs its divisions one at a time, in the grid's order", () => {
  /**
   * The number on the sheet restarts per division on a court, so five divisions
   * on court A hold five matches numbered 1. Sorting on the number alone deals
   * them out round by round — every division's first match, then every
   * division's second — which is not what the hall does and not what the court
   * table's on-deck should say. A busy court A is the case: Men's Kyu A,
   * then Men's 1-2 Dan A, then Men's 3 Dan.
   */
  const schedule = {
    blocks: [
      { id: "b1", court: "A", order: 1, kind: "division", divisionId: "mens-kyu", splitLabel: "A" },
      { id: "b2", court: "A", order: 2, kind: "division", divisionId: "mens-3-dan" },
      { id: "b3", court: "B", order: 1, kind: "division", divisionId: "mens-kyu", splitLabel: "B" },
    ],
  };
  const rows = [
    { divisionId: "mens-3-dan", sequence: 1 },
    { divisionId: "mens-kyu", splitLabel: "A", sequence: 1 },
    { divisionId: "mens-3-dan", sequence: 2 },
    { divisionId: "mens-kyu", splitLabel: "A", sequence: 2 },
    { divisionId: "teams", sequence: 1, stage: "final" },
    { divisionId: "mens-kyu", splitLabel: "A", sequence: 3, movedFrom: { court: "B" } },
  ];
  assert.deepEqual(
    [...rows].sort(courtOrder(schedule, "A")).map((r) => `${r.divisionId}${r.sequence}`),
    ["mens-kyu1", "mens-kyu2", "mens-3-dan1", "mens-3-dan2", "teams1", "mens-kyu3"],
    "each division finishes before the next starts; what has no block goes last, then guests"
  );

  // Court B runs the other half of Men's Kyu, and nothing of Men's 3 Dan — a
  // block's split label is part of what it claims.
  assert.deepEqual(
    [{ divisionId: "mens-kyu", splitLabel: "B", sequence: 2 }, { divisionId: "mens-kyu", splitLabel: "B", sequence: 1 }]
      .sort(courtOrder(schedule, "B"))
      .map((r) => r.sequence),
    [1, 2]
  );
});

check("without a grid, the number on the sheet is the whole order", () => {
  // Nothing is scheduled in February and the board still has to list a draw.
  const rows = [{ sequence: 3 }, { sequence: 1 }, { sequence: 2 }];
  assert.deepEqual([...rows].sort(courtOrder(null, "A")).map((r) => r.sequence), [1, 2, 3]);
});

check("a guest is never projected before now", () => {
  // Moved across the hall at two in the afternoon. B's own column may well be
  // empty at 09:05, and projecting it there would send everybody to the wrong
  // end of a four-hour window.
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", court: "B", divisionId: "other" })] },
    matches: [match(), moved()],
    divisions: [division(), division({ id: "other", name: "Other" })],
    now: at("14:00"),
  });
  assert.equal(clockTime(projection.moved[0].start), "14:00");

  // With no clock at all — the printed sheet passes none — the court's own
  // cursor is the only honest answer, so it falls back rather than inventing.
  const printed = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", court: "B", divisionId: "other" })] },
    matches: [match(), moved()],
    divisions: [division(), division({ id: "other", name: "Other" })],
  });
  assert.equal(clockTime(printed.moved[0].start), "09:00");
});

check("the court a match left stops being allowed time for it", () => {
  // Six entered, nothing drawn: A is sized for five matches. Move one away and
  // it should be sized for four, not five — the share is what the *grid* puts
  // there, and a move is exactly where the grid stops being the whole story.
  const sized = division({ format: elimFormat({ splits: [{ label: "A", court: "A" }] }), entrants: 6 });
  const before = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    matches: [],
    divisions: [sized],
  });
  assert.equal(before.courts[0].blocks[0].expectedMatches, 5);

  const after = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", court: "B", divisionId: "other" })] },
    matches: [moved()],
    divisions: [sized, division({ id: "other", name: "Other" })],
  });
  assert.equal(
    after.courts.find((c) => c.court === "A").blocks[0].expectedMatches,
    4,
    "A is not still being allowed time for a match it gave away"
  );
});

check("a moved match counts towards the pace of the court that fought it", () => {
  // Deliberately checked rather than assumed. It is B's table producing the
  // result, so it is B's data — and A's median must not be built from a match
  // A never ran.
  const done = (court, extra = {}) =>
    match({ court, state: "completed", startedAt: at("10:00"), completedAt: at("10:08"), ...extra });
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", court: "B", divisionId: "other" })] },
    matches: [
      ...Array.from({ length: 5 }, () => done("B", { divisionId: "other" })),
      done("B", { movedFrom: { court: "A", reason: "r", byEmail: "e", at: at("09:00") } }),
    ],
    divisions: [division(), division({ id: "other", name: "Other" })],
    observedAfter: 6,
  });
  const b = projection.courts.find((c) => c.court === "B");
  assert.equal(b.basis, "observed", "six completed on B, including the one it took on");
  assert.equal(b.perMatchMinutes, 10, "8 minutes fought plus the 2-minute turnaround");
});

check("a court with no blocks still projects the matches it was handed", () => {
  // Moving onto a court the grid never uses is legal and rare. Skipping the
  // column would report those matches as mis-drawn, which is the opposite of
  // what happened.
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    matches: [match(), moved()],
    divisions: [division()],
  });
  assert.deepEqual(projection.unscheduled, []);
  assert.equal(projection.moved.length, 1);
  assert.ok(projection.courts.some((c) => c.court === "B"));
});

check("a grid block never quietly reabsorbs a moved match", () => {
  // A division on one court, and a match of it moved to a court that also runs
  // it. The block would claim it on court+division alone; it must not, or the
  // exception stops being reported the moment the arithmetic lines up.
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", court: "B" })] },
    matches: [match({ court: "B" }), moved()],
    divisions: [division()],
  });
  assert.equal(projection.courts.find((c) => c.court === "B").blocks[0].matchCount, 1);
  assert.equal(projection.moved.length, 1, "still reported as an exception");
});

check("a fought match cannot be moved, and neither can a live one", () => {
  const courts = ["A", "B", "C", "D"];
  const ok = { match: { court: "A", state: "upcoming" }, to: "B", courts };
  assert.deepEqual(matchMoveProblems(ok), []);

  assert.equal(
    matchMoveProblems({ ...ok, match: { court: "A", state: "completed" } }).length,
    1,
    "moving it would rewrite how fast two courts were running"
  );
  assert.equal(matchMoveProblems({ ...ok, match: { court: "A", state: "active" } }).length, 1);
  assert.equal(
    matchMoveProblems({ ...ok, match: { court: "A", state: "upcoming", forfeit: { side: "red" } } }).length,
    1
  );
  assert.equal(matchMoveProblems({ ...ok, to: "A" }).length, 1, "already there");
  assert.equal(matchMoveProblems({ ...ok, to: "F" }).length, 1, "court F is not in use");
});

check("a moved match keeps the number printed on its bracket sheet", () => {
  // The code is called over a radio and written on paper all day. Renumbering
  // it into the destination court's sequence would rename a match under the
  // people looking for it — and renumber that court's own matches around it.
  const div = { name: "Men's Kyu" };
  const drawn = [
    { id: "m1", court: "A", sequence: 1, stage: "elimination" },
    { id: "m2", court: "A", sequence: 2, stage: "elimination" },
    { id: "m3", court: "B", sequence: 1, stage: "elimination" },
  ];
  const before = codesFor(div, drawn);
  assert.deepEqual(
    ["m1", "m2", "m3"].map((id) => before.get(id)),
    ["MKA1", "MKA2", "MKB1"]
  );

  const afterMove = codesFor(div, [
    drawn[0],
    { ...drawn[1], court: "B", movedFrom: { court: "A" } },
    drawn[2],
  ]);
  assert.equal(afterMove.get("m2"), "MKA2", "still A's second match");
  assert.equal(afterMove.get("m3"), "MKB1", "and B's own numbering is untouched");
});

check("where to stand is the destination, and says where it came from", () => {
  // The competitor-facing half, and the reason `court` is overwritten: it is
  // the answer on every surface without anybody knowing a move happened.
  assert.deepEqual(whereToStand({ court: "A" }), { court: "A" });

  const there = whereToStand({
    court: "B",
    movedFrom: { court: "A", reason: "r", byEmail: "e", at: "" },
  });
  assert.equal(there.court, "B");
  assert.equal(there.movedFrom, "A");
  // Both courts named. Showing a different letter with no explanation, to
  // somebody standing at the court their program says, reads as a broken app.
  assert.ok(there.notice.includes("court A") && there.notice.includes("court B"));
});

check("the day ends when the slowest court does", () => {
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [block(), block({ id: "b2", court: "B" })],
    },
    matches: [match(), match({ court: "B" }), match({ court: "B" }), match({ court: "B" })],
    divisions: [division()],
  });
  assert.equal(clockTime(projection.end), "09:15", "court B has three matches to court A's one");
});


// ── Sizing a division nobody has drawn ──────────────────────────────────────

const elim = (overrides = {}) => ({
  format: { type: "single-elim", splits: [], finalStage: "inline", thirdPlace: false, ...overrides },
});

check("a knockout of n is n-1 matches, however it is split", () => {
  // Every match eliminates exactly one person, and all but one are eliminated.
  assert.equal(estimatedMatches(elim(), 16), 15);
  assert.equal(estimatedMatches(elim(), 13), 12);
  assert.equal(estimatedMatches(elim({ thirdPlace: true }), 16), 16);
  assert.equal(estimatedMatches(elim(), 1), 0, "one entrant fights nobody");
});

check("a matrix is every pair, plus whatever knockout follows", () => {
  const rr = (groups, knockout) => ({
    format: { type: "round-robin", court: "A", groups, advancePerGroup: 2, knockout, finalStage: "inline" },
  });
  assert.equal(estimatedMatches(rr(1, "none"), 4), 6, "4 people is 6 pairs");
  assert.equal(estimatedMatches(rr(1, "final"), 4), 7);
  // Two groups of 3 is 3 + 3, not the 15 a single group of 6 would be. This is
  // the number that decides whether a division needs one court or two.
  assert.equal(estimatedMatches(rr(2, "none"), 6), 6);
  assert.equal(estimatedMatches(rr(2, "semis-and-final"), 6), 9);
});

check("splitting a knockout across courts shares the matches out", () => {
  // 16 on one court is 15 matches; on two it is two halves of 7 plus the final
  // somewhere. What each court runs is the number the grid needs.
  assert.equal(matchesPerCourt(elim(), 16, 1), 15);
  assert.equal(matchesPerCourt(elim(), 16, 2), 7);
  assert.equal(matchesPerCourt(elim(), 16, 4), 3);
});

check("a block costs what its matches cost, and splitting shares them out", () => {
  const division = {
    ...elim(),
    shiai: { minutes: 3, encho: false, hantei: true },
  };
  // 16 entered, one court: 15 matches at 3' + 2' turnaround.
  assert.equal(estimatedBlockMinutes(division, 16, 1, SETTINGS), 75);
  // Split across two, each court runs 7 of them.
  assert.equal(estimatedBlockMinutes(division, 16, 2, SETTINGS), 35);
  // A 2′ youth division is genuinely shorter, which is the variation that
  // survived when the pace percentages went.
  const youth = { ...division, shiai: { minutes: 2, encho: false, hantei: false } };
  assert.equal(estimatedBlockMinutes(youth, 16, 1, SETTINGS), 60);
});

// ── Which courts a division runs on ─────────────────────────────────────────

check("split labels follow the grid left to right", () => {
  const blocks = [
    block({ id: "b1", court: "C" }),
    block({ id: "b2", court: "A" }),
    block({ id: "b3", court: "B", divisionId: "senior" }),
  ];
  assert.deepEqual(courtsByDivision(blocks).get("kyu"), ["A", "C"]);

  const labelled = labelBlocks(blocks);
  assert.equal(labelled.find((b) => b.id === "b2").splitLabel, "A", "leftmost court is the A half");
  assert.equal(labelled.find((b) => b.id === "b1").splitLabel, "B");
  assert.equal(
    labelled.find((b) => b.id === "b3").splitLabel,
    undefined,
    "a division on one court has no label at all"
  );
});

check("pulling a division back onto one court drops its label", () => {
  const split = labelBlocks([block({ id: "b1" }), block({ id: "b2", court: "B" })]);
  assert.equal(split[0].splitLabel, "A");
  const merged = labelBlocks([split[0]]);
  assert.ok(!("splitLabel" in merged[0]), "a stale label would mislabel the whole bracket");
});

check("the grid writes the courts into the division's format", () => {
  const format = { type: "single-elim", splits: [{ label: "A", court: "A" }], finalStage: "inline", thirdPlace: false };
  assert.deepEqual(formatForCourts(format, ["A", "B"]).splits, [
    { label: "A", court: "A" },
    { label: "B", court: "B" },
  ]);
  // Nothing to do is reported as nothing to do, so a save that moved no
  // division does not rewrite sixteen documents.
  assert.equal(formatForCourts(format, ["A"]), undefined);

  const rr = { type: "round-robin", court: "A", groups: 1, advancePerGroup: 2, knockout: "none", finalStage: "inline" };
  assert.equal(formatForCourts(rr, ["C"]).court, "C");
  assert.equal(formatForCourts(rr, ["A"]), undefined);
  assert.equal(formatForCourts(undefined, ["A"]), undefined);
});

check("a moved match cannot become a permanent court assignment", () => {
  // The rule the whole move rests on: court assignment is the grid's, and a
  // day-of exception must not creep into it. `courtsByDivision` reads *blocks*,
  // so a match sitting on court B contributes nothing to what the division's
  // format is rewritten to — asserted rather than left as an observation,
  // because the tempting "fix" for an unscheduled match is to feed matches in.
  const blocks = [block({ id: "b1", court: "A" })];
  const courts = courtsByDivision(blocks);
  assert.deepEqual(courts.get("kyu"), ["A"], "the grid still says A, whatever the matches say");

  const format = { type: "single-elim", splits: [{ label: "A", court: "A" }], finalStage: "inline", thirdPlace: false };
  assert.equal(
    formatForCourts(format, courts.get("kyu")),
    undefined,
    "so saving the grid after a move rewrites nothing"
  );
});

check("an assignment that cannot be fought is reported", () => {
  const divisions = [
    { id: "kyu", name: "Men's Kyu", status: "active", entrants: 16, ...elim() },
    {
      id: "youth",
      name: "Junior Youth",
      status: "active",
      entrants: 6,
      format: { type: "round-robin", court: "A", groups: 2, advancePerGroup: 2, knockout: "none", finalStage: "inline" },
    },
  ];

  // A matrix cannot be split: everybody has to meet everybody.
  const split = [block({ id: "b1", divisionId: "youth" }), block({ id: "b2", court: "B", divisionId: "youth" })];
  assert.ok(assignmentProblems(split, divisions).some((p) => p.includes("cannot be split")));

  // Three courts cannot meet evenly.
  const three = ["A", "B", "C"].map((court, i) => block({ id: `t${i}`, court }));
  assert.ok(assignmentProblems(three, divisions).some((p) => p.includes("cannot meet evenly")));

  // Two courts for four people leaves somebody alone.
  const thin = [{ ...divisions[0], entrants: 3 }];
  const two = [block({ id: "x1" }), block({ id: "x2", court: "B" })];
  assert.ok(assignmentProblems(two, thin).some((p) => p.includes("nobody to fight")));

  // And a sane one says nothing.
  assert.deepEqual(assignmentProblems([block()], divisions.slice(0, 1)), []);
});

check("the youth divisions are the ones with an upper age limit, in running order", () => {
  // Not by name: renaming "Senior Youth, Girls" would silently drop it, and the
  // age rule is already what registration enforces.
  const divisions = [
    { id: "mens-kyu", name: "Men's Kyu", status: "active", order: 90, eligibility: { ageMin: 16 } },
    { id: "junior", name: "Junior Youth", status: "active", order: 20, eligibility: { ageMin: 10, ageMax: 12 } },
    { id: "freshman", name: "Freshman Youth", status: "active", order: 10, eligibility: { ageMax: 9 } },
    { id: "jr-teams", name: "Junior Youth Teams", status: "active", order: 140, eligibility: { ageMax: 12 } },
    { id: "womens-senior", name: "Women's Senior", status: "active", order: 80, eligibility: { ageMin: 45 } },
    { id: "gone", name: "Cancelled Youth", status: "cancelled", order: 15, eligibility: { ageMax: 9 } },
  ];
  assert.deepEqual(
    youthDivisions(divisions).map((d) => d.id),
    ["freshman", "junior", "jr-teams"],
    "the program's order: individuals by age, then the youth teams"
  );
});

check("divisions with no block are the tray, and only the active ones", () => {
  const divisions = [
    { id: "kyu", name: "Men's Kyu", status: "active", entrants: 8, ...elim() },
    { id: "senior", name: "Women's Senior", status: "active", entrants: 4, ...elim() },
    { id: "gone", name: "Cancelled", status: "cancelled", entrants: 0, ...elim() },
  ];
  const tray = unplacedDivisions([block()], divisions);
  assert.deepEqual(tray.map((d) => d.id), ["senior"]);
});

check("a half-drawn division is sized by what it still has to fight", () => {
  // The state most of setup is spent in: some of the draw exists, and the grid
  // has just been changed. Sizing the block by the drawn matches alone would
  // show a 41-person division as twenty minutes of court time.
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block()] },
    // Two of the sixteen matches this division will produce.
    matches: [
      match({ state: "completed", startedAt: at("09:00"), completedAt: at("09:03") }),
      match(),
    ],
    divisions: [{ ...division(), ...elim(), entrants: 17 }],
  });
  const [only] = projection.courts[0].blocks;
  assert.equal(only.matchCount, 2);
  // 16 expected, 2 drawn, so 14 still to allow for at 5 minutes each.
  assert.equal(only.estimatedMinutes, 70);
  // 09:10 once the two drawn matches are through, then 70 minutes of draw
  // that does not exist yet.
  assert.equal(clockTime(only.end), "10:20");
});

check("splitting a division across courts actually halves its blocks", () => {
  // The bug this replaces: the per-court block list shadowed the whole grid, so
  // "how many courts is this division on?" always answered one. A division
  // split in two showed both halves running the entire division's matches, and
  // the grid said splitting it saved three minutes.
  const divisions = [{ ...division(), ...elim(), entrants: 22 }];
  const on = (courts) =>
    projectSchedule({
      schedule: {
        ...SETTINGS,
        blocks: courts.map((court, i) => ({ ...block({ id: `b${i}` }), court })),
      },
      matches: [],
      divisions,
    });

  const [whole] = on(["A"]).courts;
  assert.equal(whole.blocks[0].estimatedMinutes, 105, "21 matches at 3' + 2'");

  const halves = on(["A", "B"]).courts;
  assert.equal(halves.length, 2);
  for (const court of halves) {
    assert.equal(court.blocks[0].estimatedMinutes, 50, "11 in each half is 10 matches");
  }

  const quarters = on(["A", "B", "C", "D"]).courts;
  for (const court of quarters) {
    assert.equal(court.blocks[0].estimatedMinutes, 25);
  }
});

check("an undrawn division still takes up its estimated time on the grid", () => {
  // The setup case: no matches exist at all, and the grid still has to say
  // something about the shape of the day.
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks: [block(), block({ id: "b2", order: 20, divisionId: "senior" })] },
    matches: [],
    divisions: [
      { ...division(), ...elim(), entrants: 16 },
      { ...division({ id: "senior", name: "Women's Senior" }), ...elim(), entrants: 8 },
    ],
  });
  const [first, second] = projection.courts[0].blocks;
  assert.equal(first.estimatedMinutes, 75, "15 matches at 3' + 2'");
  assert.equal(clockTime(first.end), "10:15");
  assert.equal(clockTime(second.start), "10:15", "the next division starts when this one ends");
  assert.equal(second.estimatedMinutes, 35);
});


// ── Proposing a shape ───────────────────────────────────────────────────────

check("a small division is proposed as a matrix, not a knockout", () => {
  // The reason is the whole point: a knockout of four gives half the field one
  // match, and a child who travelled two hours to fight once does not come back.
  const proposal = proposeFormat({ kind: "individual" }, 4);
  assert.equal(proposal.format.type, "round-robin");
  assert.equal(proposal.format.groups, 1);
  assert.match(proposal.because, /one match/);
});

check("seven or eight are proposed as two groups feeding a cross-over", () => {
  // What Junior Youth actually ran.
  const proposal = proposeFormat({ kind: "individual" }, 7);
  assert.equal(proposal.format.type, "round-robin");
  assert.equal(proposal.format.groups, 2);
  assert.equal(proposal.format.knockout, "semis-and-final");
});

check("bigger fields are knockouts, split the way a program splits them", () => {
  // Read off the program: 16 on one court, 21/22/27 on two, 41 on four.
  const courtsFor = (n) => proposeFormat({ kind: "individual" }, n, 4).format.splits.length;
  assert.equal(courtsFor(13), 1);
  assert.equal(courtsFor(16), 1);
  assert.equal(courtsFor(21), 2);
  assert.equal(courtsFor(22), 2);
  assert.equal(courtsFor(27), 2);
  assert.equal(courtsFor(41), 4);
  assert.equal(
    proposeFormat({ kind: "individual" }, 41, 2).format.splits.length,
    2,
    "never more courts than the hall has"
  );
});

check("the seeded alternative is offered where it was used, and not elsewhere", () => {
  // Women's Kyu: five entered, seeding matches into a four-person knockout.
  assert.equal(alternativeFormat({ kind: "individual" }, 5).format.type, "seeded");
  assert.equal(alternativeFormat({ kind: "individual" }, 20), null, "not for a field that size");
  assert.equal(alternativeFormat({ kind: "individual" }, 2), null);
});

check("nothing is proposed for a division nobody entered", () => {
  assert.equal(proposeFormat({ kind: "individual" }, 0), null);
  assert.equal(proposeFormat({ kind: "individual" }, 1), null);
});



// ── Which finals are held to the end ────────────────────────────────────────

check("the five finals held to the end are the right five", () => {
  // The program: "5:30 PM Final matches (Court A): Women's 3 Dan+, Women's
  // Senior, Men's 4 Dan+, Men's Senior, Team". Worked out from eligibility, so
  // it survives a rename and a year where the grade bands move.
  const field = [
    { id: "freshman", status: "active", kind: "individual", order: 10, eligibility: { ageMax: 9 } },
    { id: "womens-kyu", status: "active", kind: "individual", order: 50, eligibility: { gender: ["W"], ageMin: 16, rankMax: -1 } },
    { id: "womens-1-2", status: "active", kind: "individual", order: 60, eligibility: { gender: ["W"], rankMin: 1, rankMax: 2 } },
    { id: "womens-3", status: "active", kind: "individual", order: 70, eligibility: { gender: ["W"], rankMin: 3 } },
    { id: "womens-senior", status: "active", kind: "individual", order: 80, eligibility: { gender: ["W"], ageMin: 45 } },
    { id: "mens-kyu", status: "active", kind: "individual", order: 90, eligibility: { gender: ["M"], ageMin: 16, rankMax: -1 } },
    { id: "mens-3", status: "active", kind: "individual", order: 110, eligibility: { gender: ["M"], rankMin: 3, rankMax: 3 } },
    { id: "mens-4", status: "active", kind: "individual", order: 120, eligibility: { gender: ["M"], rankMin: 4 } },
    { id: "mens-senior", status: "active", kind: "individual", order: 130, eligibility: { gender: ["M"], ageMin: 50 } },
    { id: "youth-teams", status: "active", kind: "team", order: 140, eligibility: { ageMax: 12 } },
    { id: "teams", status: "active", kind: "team", order: 160, eligibility: {} },
  ];

  assert.deepEqual(finalsHeldToEnd(field).map((d) => d.id), [
    "womens-3",
    "womens-senior",
    "mens-4",
    "mens-senior",
    "teams",
  ]);
});

check("a cancelled division holds nothing back, and youth teams are not the team final", () => {
  const field = [
    { id: "teams", status: "cancelled", kind: "team", order: 160, eligibility: {} },
    { id: "youth-teams", status: "active", kind: "team", order: 140, eligibility: { ageMax: 15 } },
  ];
  assert.deepEqual(finalsHeldToEnd(field), []);
});

// ── Two threshold sets ──────────────────────────────────────────────────────

check("the shorter thresholds reach a knockout sooner", () => {
  const shape = (n, thresholds) =>
    proposeFormat({ kind: "individual" }, n, 4, thresholds).format.type;

  // Five: a matrix on a full day, two groups if the day has to end sooner.
  assert.equal(shape(5, FORMAT_THRESHOLDS_LONG), "round-robin");
  assert.equal(shape(5, FORMAT_THRESHOLDS_SHORT), "round-robin");
  assert.equal(
    proposeFormat({ kind: "individual" }, 5, 4, FORMAT_THRESHOLDS_SHORT).format.groups,
    2
  );

  // Seven: still groups on a full day, already a knockout on the short thresholds.
  assert.equal(shape(7, FORMAT_THRESHOLDS_LONG), "round-robin");
  assert.equal(shape(7, FORMAT_THRESHOLDS_SHORT), "single-elim");

  // And above both, they agree.
  assert.equal(shape(20, FORMAT_THRESHOLDS_LONG), shape(20, FORMAT_THRESHOLDS_SHORT));
});


// ── The shape the screen actually passes in ─────────────────────────────────

/**
 * Built exactly the way `/admin/schedule` builds it, from a division document.
 *
 * Every rule in the proposer reads one of these fields, and the screen was
 * dropping two of them: `kind`, so the team divisions looked like ordinary ones
 * and were scheduled in the middle of the day, and `eligibility.gender`, so
 * there was no way to find the women's divisions and the women's court did
 * nothing. Both rules were right; the data never reached them.
 *
 * So this fixture is deliberately built the long way — from a Division as it is
 * stored — rather than from a hand-written ProposalDivision. A test that starts
 * from the proposer's own type cannot catch a screen that fills it in wrong.
 */
const fromDivisionDoc = (doc, entrants) => ({
  id: doc.id,
  name: doc.name,
  status: doc.status,
  kind: doc.kind,
  order: doc.order,
  eligibility: {
    ...(doc.eligibility?.ageMin != null ? { ageMin: doc.eligibility.ageMin } : {}),
    ...(doc.eligibility?.ageMax != null ? { ageMax: doc.eligibility.ageMax } : {}),
    ...(doc.eligibility?.rankMin != null ? { rankMin: doc.eligibility.rankMin } : {}),
    ...(doc.eligibility?.rankMax != null ? { rankMax: doc.eligibility.rankMax } : {}),
    ...(doc.eligibility?.gender?.length ? { gender: doc.eligibility.gender } : {}),
  },
  shiai: doc.shiai,
  format: doc.format,
  entrants,
});

const DOCS = [
  { id: "freshman", name: "Freshman Youth", status: "active", kind: "individual", order: 10, eligibility: { ageMax: 9 } },
  { id: "womens-kyu", name: "Women's Kyu", status: "active", kind: "individual", order: 50, eligibility: { gender: ["W"], ageMin: 16, rankMax: -1 } },
  { id: "womens-senior", name: "Women's Senior", status: "active", kind: "individual", order: 80, eligibility: { gender: ["W"], ageMin: 45 } },
  { id: "mens-kyu", name: "Men's Kyu", status: "active", kind: "individual", order: 90, eligibility: { gender: ["M"], ageMin: 16, rankMax: -1 } },
  { id: "mens-4-dan", name: "Men's 4 Dan and above", status: "active", kind: "individual", order: 120, eligibility: { gender: ["M"], rankMin: 4 } },
  { id: "teams", name: "Teams", status: "active", kind: "team", order: 160, eligibility: {} },
].map((doc) => ({
  ...doc,
  shiai: { minutes: 3, encho: false, hantei: false },
  format: { type: "single-elim", splits: [], finalStage: "inline", thirdPlace: false },
}));

const REAL = [
  fromDivisionDoc(DOCS[0], 8),
  fromDivisionDoc(DOCS[1], 5),
  fromDivisionDoc(DOCS[2], 6),
  fromDivisionDoc(DOCS[3], 22),
  fromDivisionDoc(DOCS[4], 41),
  fromDivisionDoc(DOCS[5], 24),
];

// ── Warnings ────────────────────────────────────────────────────────────────

check("a division missing from the grid is named", () => {
  const problems = scheduleProblems({ blocks: [block()] }, [
    division(),
    division({ id: "senior", name: "Women's Senior" }),
    // A cancelled division is not missing from the grid; it is not running.
    division({ id: "gone", name: "Cancelled", status: "cancelled" }),
  ]);
  assert.deepEqual(problems, ["Women's Senior is not on the grid."]);
});

check("a half-filled block is reported, not refused", () => {
  const problems = scheduleProblems(
    {
      blocks: [
        block({ divisionId: undefined }),
        block({ id: "b2", order: 20, kind: "break", divisionId: undefined }),
        block({ id: "b3", order: 30, pinnedStart: "half five" }),
      ],
    },
    [division()]
  );
  assert.equal(problems.length, 3);
  assert.ok(problems.some((p) => p.includes("no division")));
  assert.ok(problems.some((p) => p.includes("label")));
  assert.ok(problems.some((p) => p.includes("not a time")));
});


// ── The half-hour grid ──────────────────────────────────────────────────────

/** A projection for `divisions` laid out on `courts`, with nothing drawn yet. */
const gridFor = (blocks, divisions, courts = ["A", "B", "C", "D"], startsAt = "09:00") => {
  const projection = projectSchedule({
    schedule: { ...SETTINGS, startsAt, blocks },
    matches: [],
    divisions,
  });
  return layOutGrid(projection, parseClock(startsAt), courts);
};

check("a block is as many cells as it needs, rounded up, never fewer than one", () => {
  assert.equal(cellSpan(0), 1, "a division short enough to round to nothing still has to be drawn");
  assert.equal(cellSpan(1), 1);
  assert.equal(cellSpan(CELL_MINUTES), 1, "exactly a cell is one cell");
  assert.equal(cellSpan(CELL_MINUTES + 1), 2, "a minute over takes the next one");
  assert.equal(cellSpan(107), 4, "1h 47m is four half-hours");
});

check("two blocks on one court never share a cell", () => {
  // Both of these are short enough to round into the same row. Drawing them on
  // top of each other would be a picture of a day that cannot happen.
  const divisions = [
    division({ id: "a", name: "A", entrants: 3, format: { type: "single-elim", splits: [], finalStage: "inline", thirdPlace: false } }),
    division({ id: "b", name: "B", entrants: 3, format: { type: "single-elim", splits: [], finalStage: "inline", thirdPlace: false } }),
  ];
  const grid = gridFor(
    [block({ id: "b1", divisionId: "a", order: 10 }), block({ id: "b2", divisionId: "b", order: 20 })],
    divisions
  );
  const [first, second] = grid.cells.sort((x, y) => x.row - y.row);
  assert.ok(
    second.row >= first.row + first.span,
    `two blocks overlap: ${first.row}+${first.span} then ${second.row}`
  );
});

check("the row label is the clock, counting from the first match", () => {
  assert.equal(rowTime(0, 540), "09:00");
  assert.equal(rowTime(1, 540), "09:30");
  assert.equal(rowTime(6, 540), "12:00");
  assert.equal(rowTime(2, 510), "09:30", "a day starting at 08:30 still lands on the half hours");
});

check("a row says what is running on every court at once", () => {
  // Job 5 reads this. It is the whole reason the grid is one component and not
  // four independent columns.
  const divisions = [
    division({ id: "a", name: "A", entrants: 20, format: elimFormat() }),
    division({ id: "b", name: "B", entrants: 20, format: elimFormat() }),
  ];
  const grid = gridFor(
    [
      block({ id: "b1", court: "A", divisionId: "a" }),
      block({ id: "b2", court: "B", divisionId: "b" }),
    ],
    divisions,
    ["A", "B"]
  );
  const on = occupantsOfRow(grid, 0);
  assert.deepEqual(on.map((o) => o.court).sort(), ["A", "B"]);
});

check("an empty grid still draws floor to drop onto", () => {
  const grid = gridFor([], []);
  assert.equal(grid.cells.length, 0);
  assert.ok(grid.rows >= 12, "a blank day is something to drag onto, not one empty row");
});

// ── Filling the empty courts ────────────────────────────────────────────────

check("filling places only what is missing, and moves nothing", () => {
  // The whole difference from the three layout generators this replaces, each
  // of which threw the entire grid away and rebuilt it.
  const divisions = [
    division({ id: "placed", name: "Placed", entrants: 10, format: elimFormat() }),
    division({ id: "missing", name: "Missing", entrants: 10, format: elimFormat() }),
  ];
  const before = [block({ id: "b1", court: "C", divisionId: "placed", order: 10 })];
  const after = fillEmptyCourts(before, divisions, ["A", "B", "C", "D"], SETTINGS);

  const kept = after.find((b) => b.divisionId === "placed");
  assert.equal(kept.court, "C", "an existing block must not move court");
  assert.equal(kept.id, "b1", "nor be replaced by a new one");
  assert.ok(after.some((b) => b.divisionId === "missing"), "and the missing one lands");
  assert.equal(after.filter((b) => b.divisionId === "placed").length, 1, "no duplicates");
});

check("filling never changes a division's shape or how many courts it asks for", () => {
  // Jobs 1 and 2 are decisions with reasons attached. A layout button that
  // re-decides them for sixteen divisions produces a grid nobody can argue with.
  const split = {
    type: "single-elim",
    splits: [{ label: "A", court: "A" }, { label: "B", court: "B" }],
    finalStage: "inline",
    thirdPlace: false,
  };
  const divisions = [division({ id: "big", name: "Big", entrants: 41, format: split })];
  const after = fillEmptyCourts([], divisions, ["A", "B", "C", "D"], SETTINGS);

  assert.equal(after.filter((b) => b.divisionId === "big").length, 2, "two courts, as its format says");
  assert.deepEqual(divisions[0].format, split, "and the format itself is untouched");
});

check("filling deals onto the emptiest courts and labels the halves", () => {
  const divisions = [
    division({ id: "loaded", name: "Loaded", entrants: 40, format: elimFormat() }),
    division({ id: "new", name: "New", entrants: 10, format: elimFormat() }),
  ];
  const after = fillEmptyCourts(
    [block({ id: "b1", court: "A", divisionId: "loaded", order: 10 })],
    divisions,
    ["A", "B"],
    SETTINGS
  );
  assert.equal(after.find((b) => b.divisionId === "new").court, "B", "A is already busy");
  assert.ok(after.every((b) => !("splitLabel" in b) || b.splitLabel), "labels are stamped, not stale");
});

check("filling gives the children a court of their own", () => {
  // this existed in the old whole-day proposer and was dropped
  // with it. The children still run first (sortForRunning, unchanged) but
  // used to be spread across whichever court was emptiest at the moment —
  // fine for one division, wrong for the group.
  const divisions = [
    division({ id: "freshman", name: "Freshman", entrants: 8, format: elimFormat(), eligibility: { ageMax: 9 }, order: 10 }),
    division({ id: "junior", name: "Junior", entrants: 8, format: elimFormat(), eligibility: { ageMin: 10, ageMax: 12 }, order: 20 }),
    division({ id: "mens-kyu", name: "Men's Kyu", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMax: -1 }, order: 90 }),
  ];
  const after = fillEmptyCourts([], divisions, ["A", "B", "C", "D"], SETTINGS);
  const courtOf = (id) => after.find((b) => b.divisionId === id).court;
  assert.equal(courtOf("freshman"), courtOf("junior"), "both children's divisions share one court");
  assert.notEqual(courtOf("freshman"), courtOf("mens-kyu"), "and it is not an adult division's court");
  assert.equal(courtOf("freshman"), "D", "the last court in use, D in a four-court hall");
});

check("the children's court is the last one in use, whichever that is", () => {
  // A position, not a letter — the far end of the row, so a hall
  // with a fifth court moves the children to E without anybody editing this.
  const divisions = [
    division({ id: "freshman", name: "Freshman", entrants: 8, format: elimFormat(), eligibility: { ageMax: 9 }, order: 10 }),
    division({ id: "mens-kyu", name: "Men's Kyu", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMax: -1 }, order: 90 }),
  ];
  const courtOf = (courts) =>
    fillEmptyCourts([], divisions, courts, SETTINGS).find((b) => b.divisionId === "freshman").court;
  assert.equal(courtOf(["A", "B", "C", "D"]), "D");
  assert.equal(courtOf(["A", "B", "C", "D", "E"]), "E");
  assert.equal(youthCourtFor(["A", "B", "C", "D", "E"]), "E", "and the helper says the same");
});

check("the children's court is theirs even when it is the busiest", () => {
  // The consequence of naming it rather than picking the emptiest: a division
  // already dragged onto the last court does not push the children elsewhere.
  // The fill still only ever adds, so they queue behind it.
  const divisions = [
    division({ id: "placed", name: "Placed", entrants: 40, format: elimFormat(), order: 95 }),
    division({ id: "freshman", name: "Freshman", entrants: 8, format: elimFormat(), eligibility: { ageMax: 9 }, order: 10 }),
  ];
  const after = fillEmptyCourts(
    [block({ id: "b1", court: "D", divisionId: "placed", order: 10 })],
    divisions,
    ["A", "B", "C", "D"],
    SETTINGS
  );
  assert.equal(after.find((b) => b.divisionId === "freshman").court, "D");
});

check("filling gives the women's divisions a court of their own, in the hall's order", () => {
  const divisions = [
    division({ id: "womens-3", name: "Women's 3 Dan+", entrants: 6, format: elimFormat(), eligibility: { gender: ["W"], rankMin: 3 }, order: 70 }),
    division({ id: "womens-kyu", name: "Women's Kyu", entrants: 6, format: elimFormat(), eligibility: { gender: ["W"], rankMax: -1 }, order: 50 }),
    division({ id: "mens-kyu", name: "Men's Kyu", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMax: -1 }, order: 90 }),
  ];
  const after = fillEmptyCourts([], divisions, ["A", "B", "C", "D"], SETTINGS);
  const courtOf = (id) => after.find((b) => b.divisionId === id).court;
  assert.equal(courtOf("womens-kyu"), courtOf("womens-3"), "both women's divisions share one court");
  assert.notEqual(courtOf("womens-kyu"), courtOf("mens-kyu"), "not shared with a men's division");

  const shared = courtOf("womens-kyu");
  assert.equal(shared, "B", "court B, which is where the organizers put them");
  assert.equal(WOMENS_COURT, "B", "and the constant the screen names says the same");
  const onCourt = after.filter((b) => b.court === shared).sort((a, b) => a.order - b.order);
  // The same order as everywhere else in the hall: the top grade for the gender
  // opens — its entrants are the panel every other court draws from — and the
  // rest run up from kyu behind it. Read off `sortForRunning`, never re-sorted.
  assert.deepEqual(onCourt.map((b) => b.divisionId), ["womens-3", "womens-kyu"], "the top grade opens, then up from kyu");
});

check("a hall with no court B still gives the women's divisions one of their own", () => {
  // The children's court is a position and survives any hall; the women's is a
  // letter, so a year that does not use B falls back to the emptiest court
  // rather than losing the reservation.
  const divisions = [
    division({ id: "womens-3", name: "Women's 3 Dan+", entrants: 6, format: elimFormat(), eligibility: { gender: ["W"], rankMin: 3 }, order: 70 }),
    division({ id: "womens-kyu", name: "Women's Kyu", entrants: 6, format: elimFormat(), eligibility: { gender: ["W"], rankMax: -1 }, order: 50 }),
    division({ id: "freshman", name: "Freshman", entrants: 8, format: elimFormat(), eligibility: { ageMax: 9 }, order: 10 }),
    division({ id: "mens-kyu", name: "Men's Kyu", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMax: -1 }, order: 90 }),
  ];
  const after = fillEmptyCourts([], divisions, ["A", "C", "D", "E"], SETTINGS);
  const courtOf = (id) => after.find((b) => b.divisionId === id).court;
  assert.equal(courtOf("freshman"), "E", "the children keep the last court");
  assert.equal(courtOf("womens-kyu"), courtOf("womens-3"), "the women's divisions still share one");
  assert.notEqual(courtOf("womens-kyu"), "E", "not the children's");
  assert.notEqual(courtOf("womens-kyu"), courtOf("mens-kyu"), "and not an adult men's court");
});

check("the women's court is a preference, not a rule", () => {
  // One year ran every women's division on one court; another spread them across two.
  // Both are legal, so it is a switch — on by default, off scatters them like
  // anything else.
  const divisions = [
    division({ id: "womens-3", name: "Women's 3 Dan+", entrants: 40, format: elimFormat(), eligibility: { gender: ["W"], rankMin: 3 }, order: 70 }),
    division({ id: "womens-kyu", name: "Women's Kyu", entrants: 6, format: elimFormat(), eligibility: { gender: ["W"], rankMax: -1 }, order: 50 }),
  ];
  const courtOf = (blocks, id) => blocks.find((b) => b.divisionId === id).court;

  const on = fillEmptyCourts([], divisions, ["A", "B"], SETTINGS);
  assert.equal(courtOf(on, "womens-kyu"), courtOf(on, "womens-3"), "on by default, they share");

  const off = fillEmptyCourts([], divisions, ["A", "B"], SETTINGS, { womensCourt: false });
  assert.notEqual(courtOf(off, "womens-kyu"), courtOf(off, "womens-3"), "switched off, the big one takes the emptier court instead");
});

check("a two-court hall spares the children only — there is no room for a second reservation", () => {
  const divisions = [
    division({ id: "freshman", name: "Freshman", entrants: 8, format: elimFormat(), eligibility: { ageMax: 9 }, order: 10 }),
    division({ id: "womens-kyu", name: "Women's Kyu", entrants: 6, format: elimFormat(), eligibility: { gender: ["W"], rankMax: -1 }, order: 50 }),
    division({ id: "mens-kyu", name: "Men's Kyu", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMax: -1 }, order: 90 }),
  ];
  const after = fillEmptyCourts([], divisions, ["A", "B"], SETTINGS);
  const courtOf = (id) => after.find((b) => b.divisionId === id).court;
  assert.equal(courtOf("freshman"), "B", "the children claim the one reservable court first, and it is the last one");
  assert.equal(courtOf("womens-kyu"), courtOf("mens-kyu"), "and the women's division shares what is left, like anything else");
  assert.equal(courtOf("womens-kyu"), "A", "court B being the women's court loses to the children having any court at all");
});

check("a reserved group's division that needs more than one court is not squeezed onto one", () => {
  // Jobs 1 and 2 are decisions with reasons attached; a fill that forces a
  // split bracket onto a single court overrules them silently.
  const split = {
    type: "single-elim",
    splits: [{ label: "A", court: "A" }, { label: "B", court: "B" }],
    finalStage: "inline",
    thirdPlace: false,
  };
  const divisions = [
    division({ id: "freshman-big", name: "Freshman", entrants: 40, format: split, eligibility: { ageMax: 9 }, order: 10 }),
  ];
  const after = fillEmptyCourts([], divisions, ["A", "B", "C", "D"], SETTINGS);
  const courts = new Set(after.filter((b) => b.divisionId === "freshman-big").map((b) => b.court));
  assert.equal(courts.size, 2, "the format's own two courts, not squeezed onto one reserved court");
});

check("filling puts the children first and the adult teams last", () => {
  // Both printed programs, both years, without exception — and one order rather
  // than three the organizer had to choose between. Nothing here names a
  // gender, so no division is anybody's top grade and the middle is plain
  // lowest-to-highest.
  const order = sortForRunning([
    { id: "teams", kind: "team", order: 160, eligibility: {} },
    { id: "mens-kyu", kind: "individual", order: 90, eligibility: { rankMax: -1 } },
    { id: "freshman", kind: "individual", order: 10, eligibility: { ageMax: 9 } },
    { id: "mens-4", kind: "individual", order: 120, eligibility: { rankMin: 4 } },
  ]).map((d) => d.id);
  assert.deepEqual(order, ["freshman", "mens-kyu", "mens-4", "teams"]);
});

/**
 * The organizers' own card, and the one this would have got wrong.
 *
 * The order used to be read off the printed grid — children, then up the
 * grades, teams last — which put the seniors and the top grades at the *end* of
 * the day. They finish there; they do not start there. Asked directly, the
 * organizers gave: seniors, then the top grade for each gender, then up from
 * kyu, then the adult teams. Their finals are still held to the end, which is
 * how the printed grid came to read as though they ran last.
 */
const CARD = [
  { id: "freshman", kind: "individual", order: 10, eligibility: { ageMax: 9 } },
  { id: "junior", kind: "individual", order: 20, eligibility: { ageMin: 10, ageMax: 12 } },
  { id: "youth-teams", kind: "team", order: 140, eligibility: { ageMax: 12 } },
  { id: "womens-kyu", kind: "individual", order: 50, eligibility: { gender: ["W"], rankMax: -1 } },
  { id: "womens-1-2", kind: "individual", order: 60, eligibility: { gender: ["W"], rankMin: 1, rankMax: 2 } },
  { id: "womens-3", kind: "individual", order: 70, eligibility: { gender: ["W"], rankMin: 3 } },
  { id: "womens-senior", kind: "individual", order: 80, eligibility: { gender: ["W"], ageMin: 45 } },
  { id: "mens-kyu", kind: "individual", order: 90, eligibility: { gender: ["M"], rankMax: -1 } },
  { id: "mens-1-2", kind: "individual", order: 100, eligibility: { gender: ["M"], rankMin: 1, rankMax: 2 } },
  { id: "mens-3-4", kind: "individual", order: 110, eligibility: { gender: ["M"], rankMin: 3, rankMax: 4 } },
  { id: "mens-5", kind: "individual", order: 120, eligibility: { gender: ["M"], rankMin: 5 } },
  { id: "mens-senior", kind: "individual", order: 130, eligibility: { gender: ["M"], ageMin: 50 } },
  { id: "teams", kind: "team", order: 160, eligibility: {} },
].map((d) => ({ ...d, name: d.id, status: "active" }));

check("the seniors and the top grades open the day, not close it", () => {
  assert.deepEqual(sortForRunning(CARD).map((d) => d.id), [
    // The children, together, youngest to oldest, their teams behind them.
    "freshman",
    "junior",
    "youth-teams",
    // Then the seniors — an age band, not a grade band.
    "womens-senior",
    "mens-senior",
    // Then the top grade for each gender, which is not named anywhere.
    "womens-3",
    "mens-5",
    // Then up from kyu.
    "womens-kyu",
    "mens-kyu",
    "womens-1-2",
    "mens-1-2",
    "mens-3-4",
    // The adult teams last: five people who each have their own division first.
    "teams",
  ]);
});

check("the divisions that open the day are the ones whose finals are held to the end", () => {
  // Not a coincidence and not two lists: one set, asked from both ends. They
  // open the day and their finals close it.
  const opening = sortForRunning(CARD)
    .filter((d) => d.kind !== "team" && (d.eligibility.ageMax ?? 99) > 17)
    .slice(0, 4)
    .map((d) => d.id)
    .sort();
  const held = finalsHeldToEnd(CARD)
    .filter((d) => d.kind !== "team")
    .map((d) => d.id)
    .sort();
  assert.deepEqual(opening, held);
  assert.ok(
    finalsHeldToEnd(CARD).some((d) => d.id === "teams"),
    "plus the adult team final, which nothing opens the day with"
  );
});

// ── A whole day, laid out from nothing ──────────────────────────────
//
// The three buttons on the schedule screen — fill, lunch, finals — pressed in
// order against an empty grid. The demo seed presses them through `layOutDay`
// rather than inventing a running order of its own, so what a visitor sees is
// what an organizer would have got.

/** The card above, sized and shaped, so a day can actually be laid out from it. */
const DAY = CARD.map((d) => ({
  ...d,
  entrants: d.kind === "team" ? 8 : 12,
  format: elimFormat({ splits: [{ label: "A", court: "A" }] }),
  shiai: { minutes: 3, encho: false, hantei: true },
}));

const DAY_SCHEDULE = { startsAt: "09:30", turnaroundMinutes: 2, endsBy: "17:30" };

check("a day laid out from nothing puts every division somewhere", () => {
  const blocks = layOutDay({ divisions: DAY, courts: ["A", "B", "C", "D"], schedule: DAY_SCHEDULE });
  assert.deepEqual(
    scheduleProblems({ blocks }, DAY),
    [],
    "nothing is left off the grid, which is what `scheduleProblems` exists to say"
  );
  assert.deepEqual(unplacedDivisions(blocks, DAY), [], "and the tray is empty");
});

check("the day it lays out is one the schema will actually save", () => {
  // The same assertion the fill gets. A grid the app can build and cannot store
  // is worse than one it refuses to build.
  const blocks = layOutDay({ divisions: DAY, courts: ["A", "B", "C", "D"], schedule: DAY_SCHEDULE });
  const parsed = scheduleSchema.safeParse({ ...DAY_SCHEDULE, blocks });
  assert.ok(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues[0]));
});

check("lunch is one row across every court, and not at the bottom of any of them", () => {
  const courts = ["A", "B", "C", "D"];
  const blocks = layOutDay({ divisions: DAY, courts, schedule: DAY_SCHEDULE });
  const lunches = blocks.filter((b) => b.kind === "break");

  assert.equal(lunches.length, courts.length, "one copy per court — each court's clock has to stop");
  assert.equal(new Set(lunches.map((b) => b.groupId)).size, 1, "tied by one group id, because it is one announcement");
  assert.ok(lunches.every((b) => b.label === LUNCH_LABEL && b.minutes === LUNCH_MINUTES));
  assert.ok(lunches.every((b) => !b.pinnedStart), "placed, not pinned: where it lands is the answer");

  for (const court of courts) {
    const column = onCourt(blocks, court);
    assert.notEqual(column[0].kind, "break", "a court that breaks before it has fought anything has not started");
  }
  // Somewhere in the hall there is an afternoon. Appending the row to the
  // bottom of every column, which is what this did first, put lunch at half
  // past one and left nothing after it anywhere. A court that genuinely
  // finishes before noon still eats at the end, and that is not this.
  assert.ok(
    courts.some((court) => {
      const column = onCourt(blocks, court);
      const lunch = column.findIndex((b) => b.kind === "break");
      return column.slice(lunch + 1).some((b) => b.kind === "division");
    }),
    "no court runs anything after lunch"
  );

  // Where it actually lands, which is the sentence the program prints.
  const projection = projectSchedule({ schedule: { ...DAY_SCHEDULE, blocks }, matches: [], divisions: DAY });
  for (const court of projection.courts) {
    const lunch = court.blocks.find((b) => b.kind === "break");
    assert.ok(
      Math.abs(lunch.start - LUNCH_TARGET) <= 60,
      `court ${court.court} eats at ${clockTime(lunch.start)}, which is not "around 12:00pm"`
    );
  }
});

check("the finals are one called row on the first court, and claim no matches", () => {
  const blocks = layOutDay({ divisions: DAY, courts: ["A", "B", "C", "D"], schedule: DAY_SCHEDULE });
  const finals = blocks.filter((b) => b.kind === "ceremony");
  assert.equal(finals.length, 1, "one row, not one per court");
  assert.equal(finals[0].court, "A", "in front of the whole hall");
  assert.equal(finals[0].pinnedStart, "17:30", "at the time the day is called for");
  assert.equal(finals[0].pinnedRule, "fixed", "a called time: a court that cannot reach it is a 3pm problem");
  assert.equal(finals[0].order, onCourt(blocks, "A").at(-1).order, "and it is the last thing on that court");

  const held = finalsHeldToEnd(DAY);
  assert.equal(finals[0].minutes, held.length * FINALS_MINUTES_EACH);
  for (const division of held) {
    assert.ok(finals[0].label.includes(division.name), `${division.name} is named on the row`);
  }
  assert.ok(!("divisionId" in finals[0]), "a ceremony runs nobody's matches — see docs/TRAPS.md");
});

check("the day it lays out is the day the three buttons make", () => {
  // The whole reason this function exists: a demo laid out by a rule the app
  // does not have is a shop window showing something the app would never
  // produce. So the fill it starts from is the fill, unchanged.
  const courts = ["A", "B", "C", "D"];
  const blocks = layOutDay({ divisions: DAY, courts, schedule: DAY_SCHEDULE });
  const byFill = fillEmptyCourts([], DAY, courts, DAY_SCHEDULE);

  for (const court of courts) {
    const laid = onCourt(blocks, court)
      .filter((b) => b.kind === "division")
      .map((b) => b.divisionId);
    const filled = onCourt(byFill, court)
      .filter((b) => b.kind === "division")
      .map((b) => b.divisionId);
    assert.deepEqual(laid, filled, `court ${court} runs what the fill put on it, in that order`);
  }
});

check("the children keep their own court, and the adults open with the seniors", () => {
  const blocks = layOutDay({ divisions: DAY, courts: ["A", "B", "C", "D"], schedule: DAY_SCHEDULE });
  const courtOf = (id) => blocks.find((b) => b.divisionId === id).court;

  assert.equal(courtOf("freshman"), "D", "the last court in use");
  assert.equal(courtOf("junior"), "D");
  assert.equal(courtOf("youth-teams"), "D", "their teams behind them, on the same court");
  assert.deepEqual(
    onCourt(blocks, "D").filter((b) => b.kind === "division").map((b) => b.divisionId),
    ["freshman", "junior", "youth-teams"],
    "youngest to oldest, then the youth teams"
  );

  // Every adult court starts with something the hall referees itself out of.
  const opensWith = ["A", "B", "C"].map(
    (court) => onCourt(blocks, court).filter((b) => b.kind === "division")[0].divisionId
  );
  assert.ok(
    opensWith.every((id) => ["womens-senior", "mens-senior", "womens-3", "mens-5"].includes(id)),
    `the adult courts open with ${opensWith.join(", ")}`
  );
});

check("a hall with no courts lays out nothing rather than throwing", () => {
  assert.deepEqual(layOutDay({ divisions: DAY, courts: [], schedule: DAY_SCHEDULE }), []);
});

check("inserting a block leaves the court reading 10, 20, 30", () => {
  // Shared with the editor's hook, which is the point: two implementations of
  // "insert between 10 and 20" would eventually disagree about where it went.
  const start = [
    block({ id: "b1", court: "A", order: 10, divisionId: "one" }),
    block({ id: "b2", court: "A", order: 20, divisionId: "two" }),
  ];
  const after = insertBlock(start, { id: "b3", court: "A", order: 0, kind: "break", label: "Lunch" }, "A", 1);
  assert.deepEqual(onCourt(after, "A").map((b) => [b.id, b.order]), [["b1", 10], ["b3", 20], ["b2", 30]]);
  assert.equal(nextBlockId(after), "blk-1", "and the next free id ignores ids nobody numbered");
  assert.deepEqual(
    renumberCourt([block({ id: "b9", court: "B", order: 70 })], "B").map((b) => b.order),
    [10],
    "renumbering a court closes whatever gaps it had"
  );
});

// ── Jobs 1 and 2, against the day's length ──────────────────────────────────

check("the day's target length is what chooses the thresholds", () => {
  // "Determine format of division depending on how many ppl registered and time
  // constraints." The two threshold sets were always for this and neither of
  // them said so.
  const divisions = Array.from({ length: 8 }, (_, i) => ({
    id: `d${i}`,
    name: `D${i}`,
    status: "active",
    kind: "individual",
    entrants: 7,
    shiai: { minutes: 3, encho: false, hantei: false },
  }));

  const roomy = planTheDay(divisions, 4, SETTINGS, 10 * 60);
  assert.equal(roomy.thresholds, FORMAT_THRESHOLDS_LONG, "with a long day, seven is two groups");
  assert.equal(roomy.divisions[0].proposal.format.type, "round-robin");

  const tight = planTheDay(divisions, 4, SETTINGS, 30);
  assert.equal(tight.thresholds, FORMAT_THRESHOLDS_SHORT, "with no day at all, seven is a knockout");
  assert.equal(tight.divisions[0].proposal.format.type, "single-elim");
});

check("the day plan shows what it costs, per court", () => {
  const divisions = [
    { id: "a", name: "A", status: "active", kind: "individual", entrants: 16, shiai: { minutes: 3, encho: false, hantei: false }, format: elimFormat() },
  ];
  // 16 entered, knockout, 15 matches at 3′ + 2′ = 75 minutes of court time.
  const plan = planTheDay(divisions, 4, SETTINGS);
  assert.equal(plan.divisions[0].currentMinutes, 75);
  assert.equal(plan.courtMinutes, 75);
  assert.equal(plan.perCourtMinutes, 75 / 4, "spread over the courts there are");
});

check("a division already in its suggested shape is settled, not nagged about", () => {
  const divisions = [
    { id: "small", name: "Small", status: "active", kind: "individual", entrants: 4,
      shiai: { minutes: 3, encho: false, hantei: false },
      format: { type: "round-robin", court: "A", groups: 1, advancePerGroup: 2, knockout: "final", finalStage: "inline" } },
  ];
  assert.equal(planTheDay(divisions, 4, SETTINGS).divisions[0].settled, true);
});

// ── The two rules the grid is checked against ───────────────────────────────

/** The rule input the screen builds, from a grid. */
const rules = (blocks, divisions, courts = ["A", "B"]) => ({
  grid: gridFor(blocks, divisions, courts),
  divisions,
  courts,
  shinpanPerCourt: 3,
});

check("a grid that runs a division after the teams is caught, on the court it happens", () => {
  // Checked from *position*, not from projected minutes, so it is true in
  // February when no minute of the day is known yet.
  const divisions = [
    division({ id: "teams", name: "Teams", kind: "team", entrants: 8, format: elimFormat(), eligibility: {} }),
    division({ id: "mens-4", name: "Men's 4 Dan+", entrants: 20, format: elimFormat(), eligibility: { rankMin: 4 } }),
  ];
  const bad = [
    block({ id: "b1", court: "A", divisionId: "teams", order: 10 }),
    block({ id: "b2", court: "A", divisionId: "mens-4", order: 20 }),
  ];
  const problems = teamOverlapProblems(rules(bad, divisions, ["A"]));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Court A/);
  assert.match(problems[0], /Men's 4 Dan\+/);

  const good = [
    block({ id: "b1", court: "A", divisionId: "mens-4", order: 10 }),
    block({ id: "b2", court: "A", divisionId: "teams", order: 20 }),
  ];
  assert.deepEqual(teamOverlapProblems(rules(good, divisions, ["A"])), []);
});

check("a break after the teams is allowed; a division is not", () => {
  const divisions = [
    division({ id: "teams", name: "Teams", kind: "team", entrants: 8, format: elimFormat(), eligibility: {} }),
  ];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "teams", order: 10 }),
    { id: "b2", court: "A", order: 20, kind: "break", label: "Closing", minutes: 15 },
  ];
  assert.deepEqual(teamOverlapProblems(rules(blocks, divisions, ["A"])), []);
});

check("two high-grade divisions in one half hour are caught, and the row is named", () => {
  // The organizer's job 5, in their words: "confirm we aren't playing all high
  // level indivs at the same time." A program printed five panels of 4 Dan and above,
  // one per court — so each of these divisions is the other's shinpan.
  // The top grade for each gender, which is how the set is derived rather than
  // by a magic rank threshold — a 4 would get Women's 3 Dan and above wrong.
  const divisions = [
    division({ id: "mens-4", name: "Men's 4 Dan+", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMin: 4 } }),
    division({ id: "mens-kyu", name: "Men's Kyu", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMax: -1 } }),
    division({ id: "womens-3", name: "Women's 3 Dan+", entrants: 20, format: elimFormat(), eligibility: { gender: ["W"], rankMin: 3 } }),
  ];
  const clash = [
    block({ id: "b1", court: "A", divisionId: "mens-4" }),
    block({ id: "b2", court: "B", divisionId: "womens-3" }),
  ];
  const problems = shinpanRowProblems(rules(clash, divisions));
  assert.equal(problems.length, 1, "one sentence for one overlap, however many rows it covers");
  assert.match(problems[0], /09:00/);
  assert.match(problems[0], /each other's shinpan/);
  assert.ok(troubledRows(rules(clash, divisions)).has(0), "and the band is marked, not just described");
});

check("a high grade beside a kyu division is fine", () => {
  const divisions = [
    division({ id: "mens-4", name: "Men's 4 Dan+", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMin: 4 } }),
    division({ id: "kyu", name: "Men's Kyu", entrants: 20, format: elimFormat(), eligibility: { gender: ["M"], rankMax: -1 } }),
  ];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "mens-4" }),
    block({ id: "b2", court: "B", divisionId: "kyu" }),
  ];
  assert.deepEqual(shinpanRowProblems(rules(blocks, divisions)), []);
  assert.equal(troubledRows(rules(blocks, divisions)).size, 0);
});

check("the rules fire on divisions built the way the screen builds them", () => {
  // The bug this exists for: the screen passed `kind: "individual"` for every
  // division, so no division was ever a team and the teams rule could not fire.
  // A fixture written as the rules' own input type is the one shape that cannot
  // catch that, so this one is built the long way, from a Division document.
  const teams = REAL.find((d) => d.id === "teams");
  assert.equal(teams.kind, "team", "the fixture must carry what the screen carries");

  const blocks = [
    block({ id: "b1", court: "A", divisionId: "teams", order: 10 }),
    block({ id: "b2", court: "A", divisionId: "mens-4-dan", order: 20 }),
  ];
  const problems = teamOverlapProblems({
    grid: gridFor(blocks, REAL, ["A"]),
    divisions: REAL,
    courts: ["A"],
    shinpanPerCourt: 3,
  });
  assert.equal(problems.length, 1, "the teams rule has to fire on the screen's own shape");
});

// ── Jobs 6 and 7: when is lunch, and when does the day end ──────────────────

check("where lunch lands is the answer, not something typed", () => {
  // "LUNCH will be around 12:00pm" is what the printed program says, and it is
  // written *after* the grid is laid out, not before.
  const divisions = [division({ id: "a", name: "A", entrants: 37, format: elimFormat() })];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "a", order: 10 }),
    { id: "lunch-a", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45 },
  ];
  const grid = gridFor(blocks, divisions, ["A"]);
  const lunch = grid.cells.find((c) => c.block.kind === "break");
  // 37 entered is 36 matches at 5′ = 180 minutes from 09:00.
  assert.equal(clockTime(lunch.block.start), "12:00", "no time was typed anywhere");
});

check("a lunch that is held holds, and the floor above it is drawn empty", () => {
  const divisions = [division({ id: "a", name: "A", entrants: 13, format: elimFormat() })];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "a", order: 10 }),
    { id: "lunch-a", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45, pinnedStart: "12:00", pinnedRule: "not-before" },
  ];
  const grid = gridFor(blocks, divisions, ["A"]);
  const [first, lunch] = grid.cells.sort((x, y) => x.row - y.row);
  // 12 matches at 5′ is an hour, so the court is free at 10:00 and waits.
  assert.equal(clockTime(first.block.end), "10:00");
  assert.equal(clockTime(lunch.block.start), "12:00");
  assert.equal(lunch.row, 6, "and it sits in the 12:00 row, four rows of spare floor below A");
});

check("a lunch row goes where the court crosses noon, not at the bottom", () => {
  // Appending it to the end of every column is what the Add button did first,
  // and it put lunch at 13:32 on a real grid — which then pushed every
  // court's finish out with it.
  const divisions = [
    division({ id: "a", name: "A", entrants: 25, format: elimFormat() }),
    division({ id: "b", name: "B", entrants: 25, format: elimFormat() }),
  ];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "a", order: 10 }),
    block({ id: "b2", court: "A", divisionId: "b", order: 20 }),
  ];
  const grid = gridFor(blocks, divisions, ["A"]);
  // 24 matches at 5′ each is two hours, so A runs 09:00–11:00 then 11:00–13:00.
  assert.equal(breakPositionFor(grid, "A", 12 * 60), 1, "between them, not after both");
});

check("a court finished before noon eats at the end, and one long division eats after it", () => {
  const short = [division({ id: "a", name: "A", entrants: 7, format: elimFormat() })];
  const early = gridFor([block({ id: "b1", divisionId: "a" })], short, ["A"]);
  assert.equal(breakPositionFor(early, "A", 12 * 60), 1, "nothing runs past noon");

  const long = [division({ id: "a", name: "A", entrants: 60, format: elimFormat() })];
  const marathon = gridFor([block({ id: "b1", divisionId: "a" })], long, ["A"]);
  assert.equal(
    breakPositionFor(marathon, "A", 12 * 60),
    1,
    "run it and break late rather than leaving the court empty until 12:45"
  );
});

check("a block that finishes early leaves the floor above the break empty", () => {
  // Its own length, not the distance to whatever is below it. A twenty-five
  // minute division above a lunch held at noon drew two cells tall, as though
  // the idle half hour were work — and the floor being visibly empty is how
  // somebody notices the court could have taken more.
  const divisions = [division({ id: "a", name: "A", entrants: 7, format: elimFormat() })];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "a", order: 10 }),
    { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45, pinnedStart: "12:00" },
  ];
  const grid = gridFor(blocks, divisions, ["A"]);
  const [first, lunch] = grid.cells.sort((x, y) => x.row - y.row);
  assert.equal(first.minutes, 30, "6 matches at 5′");
  assert.equal(first.span, 1, "one cell of work, not six of stretched card");
  assert.equal(lunch.row, 6, "and lunch is still where its time says");
});

check("a hall-wide break lands on the same row on every court", () => {
  // The projection agreeing is not enough: the *layout* has to agree too. A
  // first version had each block reserve its whole rounded-up duration, so the
  // block after it was pushed below that reservation rather than sitting where
  // its own time said — and on a real grid that drew lunch on four
  // different rows on four courts, all projected to the same minute.
  const divisions = [
    division({ id: "long", name: "Long", entrants: 25, format: elimFormat() }),
    division({ id: "short", name: "Short", entrants: 7, format: elimFormat() }),
  ];
  const blocks = [
    block({ id: "a1", court: "A", divisionId: "long", order: 10 }),
    { id: "lunch-a", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45, groupId: "lunch" },
    block({ id: "b1", court: "B", divisionId: "short", order: 10 }),
    { id: "lunch-b", court: "B", order: 20, kind: "break", label: "Lunch", minutes: 45, groupId: "lunch" },
  ];
  const grid = gridFor(blocks, divisions);
  const rows = grid.cells.filter((c) => c.block.kind === "break").map((c) => c.row);
  assert.equal(new Set(rows).size, 1, `lunch drew on rows ${rows.join(", ")}`);
});

check("a break on every court starts on every court at once", () => {
  // Lunch is one announcement to the whole room. Left to themselves the courts
  // reach it at four different times, and the grid then draws four lunches on
  // four different rows — which is not what the hall does and not what either
  // printed program shows.
  const divisions = [
    division({ id: "long", name: "Long", entrants: 25, format: elimFormat() }),
    division({ id: "short", name: "Short", entrants: 7, format: elimFormat() }),
  ];
  const blocks = [
    block({ id: "a1", court: "A", divisionId: "long", order: 10 }),
    { id: "lunch-a", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45, groupId: "lunch" },
    block({ id: "b1", court: "B", divisionId: "short", order: 10 }),
    { id: "lunch-b", court: "B", order: 20, kind: "break", label: "Lunch", minutes: 45, groupId: "lunch" },
  ];
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks },
    matches: [],
    divisions,
  });
  const lunches = projection.courts.flatMap((c) =>
    c.blocks.filter((b) => b.kind === "break").map((b) => clockTime(b.start))
  );
  // A runs 24 matches at 5′ to 11:00; B is done at 09:30 and waits.
  assert.deepEqual(lunches, ["11:00", "11:00"], "the early court waits rather than eating alone");
});

check("lunch aims for noon and takes the nearer side of it", () => {
  // "Aim for noon but it can be earlier or later depending on that year's
  // numbers." Always breaking *before* the block that straddles noon means a
  // court whose morning ends at 11:20 eats forty minutes early when finishing
  // that block would have put lunch five minutes late.
  const divisions = [
    division({ id: "a", name: "A", entrants: 29, format: elimFormat() }),
    division({ id: "b", name: "B", entrants: 13, format: elimFormat() }),
  ];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "a", order: 10 }),
    block({ id: "b2", court: "A", divisionId: "b", order: 20 }),
  ];
  const grid = gridFor(blocks, divisions, ["A"]);
  // A runs 28 matches at 5′ to 11:20; adding B takes it to 12:20. 11:20 is
  // forty minutes early, 12:20 is twenty late — so it eats after B.
  assert.equal(breakPositionFor(grid, "A", 12 * 60), 2);
});

// ── Pausing a division for lunch ────────────────────────────────────────────

check("a paused division runs as many matches as fit before the break", () => {
  // "Practically, run as much as fits before noon and the rest after." An even
  // split is tidier arithmetic and the wrong answer — it stops a court at 11:40
  // to eat at 12:15.
  const divisions = [division({ id: "big", name: "Big", entrants: 25, format: elimFormat() })];
  const blocks = [
    block({ id: "b1", divisionId: "big", order: 10, part: 1 }),
    { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45, pinnedStart: "12:00" },
    block({ id: "b2", divisionId: "big", order: 30, part: 2 }),
  ];
  const projection = projectSchedule({
    schedule: { ...SETTINGS, blocks },
    matches: [],
    divisions,
  });
  const [first, , second] = projection.courts[0].blocks;
  // Three hours from 09:00 to lunch at 12:00, at 5′ a match, is 36 — more than
  // the 24 this division has, so it all fits and nothing waits.
  assert.equal(first.expectedMatches, 24);
  assert.equal(second.expectedMatches, 0);

  // Now make the morning too short for it: lunch at 10:30 leaves 18 matches.
  const early = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: blocks.map((b) => (b.kind === "break" ? { ...b, pinnedStart: "10:30" } : b)),
    },
    matches: [],
    divisions,
  });
  const [before, , after] = early.courts[0].blocks;
  assert.equal(before.expectedMatches, 18, "as many as fit, not half of 24");
  assert.equal(after.expectedMatches, 6, "and the rest follows lunch");
});

check("a paused division with no time to fill to splits evenly", () => {
  // The only thing left to mean. A break with no called time lands wherever the
  // court gets to, so there is no "before noon" to fit into.
  const divisions = [division({ id: "big", name: "Big", entrants: 25, format: elimFormat() })];
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [
        block({ id: "b1", divisionId: "big", order: 10, part: 1 }),
        { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45 },
        block({ id: "b2", divisionId: "big", order: 30, part: 2 }),
      ],
    },
    matches: [],
    divisions,
  });
  const [first, , second] = projection.courts[0].blocks;
  assert.equal(first.expectedMatches, 12);
  assert.equal(second.expectedMatches, 12);
});

check("a piece always runs something, however little time it has", () => {
  const divisions = [division({ id: "big", name: "Big", entrants: 25, format: elimFormat() })];
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [
        block({ id: "b1", divisionId: "big", order: 10, part: 1 }),
        { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45, pinnedStart: "09:00" },
        block({ id: "b2", divisionId: "big", order: 30, part: 2 }),
      ],
    },
    matches: [],
    divisions,
  });
  const [first, , second] = projection.courts[0].blocks;
  assert.equal(first.expectedMatches, 1, "a piece that runs nothing is not a piece");
  assert.equal(second.expectedMatches, 23);
});

// ── Where a division can be cut without opening a round ─────────────────────

check("the clean cuts in a knockout are its round boundaries", () => {
  // 16 on one court: 8 in the first round, 4 in the quarters, 2 in the semis.
  // Cumulatively 8, 12, 14 — and 15, the whole thing, is not a *split*.
  assert.deepEqual(cleanSplits(elim(), 16, 1), [8, 12, 14]);
  // Split across two courts each draws 8: 4, then 2, then 1.
  assert.deepEqual(cleanSplits(elim(), 16, 2), [4, 6]);
});

check("the clean cuts in a matrix are between its groups", () => {
  const rr = (groups) => ({
    format: { type: "round-robin", court: "A", groups, advancePerGroup: 2, knockout: "final", finalStage: "inline" },
  });
  // Two groups of 4 is 6 pairs each. The only tidy cut is after the first.
  assert.deepEqual(cleanSplits(rr(2), 8, 1), [6]);
  // Everybody in one group has to meet everybody, so there is nowhere to cut.
  assert.deepEqual(cleanSplits(rr(1), 5, 1), []);
});

check("a division with no shape set offers no cuts rather than guessing", () => {
  assert.deepEqual(cleanSplits({}, 16, 1), []);
  assert.deepEqual(cleanSplits(elim(), 1, 1), []);
});

check("a division paused for lunch runs half its share either side", () => {
  // A program, in italics under the lunch row: "Men's 4Dan+ may pause
  // halfway and resume after lunch depending on time."
  const divisions = [division({ id: "big", name: "Big", entrants: 25, format: elimFormat() })];
  const whole = gridFor([block({ id: "b1", divisionId: "big" })], divisions, ["A"]);
  assert.equal(whole.cells[0].minutes, 120, "24 matches at 5′");

  const paused = gridFor(
    [
      block({ id: "b1", divisionId: "big", order: 10, part: 1 }),
      { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45 },
      block({ id: "b2", divisionId: "big", order: 30, part: 2 }),
    ],
    divisions,
    ["A"]
  );
  const halves = paused.cells.filter((c) => c.block.kind === "division");
  assert.equal(halves.length, 2);
  assert.equal(halves[0].minutes, 60, "half the work, not the whole thing twice");
  assert.equal(halves[1].minutes, 60);
  // 09:00 + 60 + 45 for lunch + 60. Pausing costs the break, not the division.
  assert.equal(clockTime(paused.end), "11:45");
});

check("a paused division's drawn matches go to the piece that runs them", () => {
  // In sequence order: the first piece fights the earlier matches and the piece
  // after the break fights the rest. That is what pausing means.
  const divisions = [division({ id: "kyu", name: "Men's Kyu", entrants: 5, format: elimFormat() })];
  const matches = [match(), match(), match(), match()];
  const projection = projectSchedule({
    schedule: {
      ...SETTINGS,
      blocks: [
        block({ id: "b1", divisionId: "kyu", order: 10, part: 1 }),
        { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45 },
        block({ id: "b2", divisionId: "kyu", order: 30, part: 2 }),
      ],
    },
    matches,
    divisions,
  });
  const [first, , second] = projection.courts[0].blocks;
  assert.equal(first.matchCount, 2);
  assert.equal(second.matchCount, 2);
  assert.equal(projection.unscheduled.length, 0, "and none of them is dropped");
});

check("a division on one court twice is refused unless the pieces are numbered", () => {
  const twice = (extra) =>
    scheduleSchema.safeParse({
      blocks: [
        block({ id: "b1", order: 10 }),
        { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45 },
        block({ id: "b2", order: 30, ...extra }),
      ],
      startsAt: "09:00",
      turnaroundMinutes: 1.5,
    });

  assert.equal(twice({}).success, false, "two unnumbered copies is the old duplicate mistake");
  assert.equal(twice({ part: 2 }).success, false, "and a 2 with no 1 leaves matches with nobody");

  const numbered = scheduleSchema.safeParse({
    blocks: [
      block({ id: "b1", order: 10, part: 1 }),
      { id: "lunch", court: "A", order: 20, kind: "break", label: "Lunch", minutes: 45 },
      block({ id: "b2", order: 30, part: 2 }),
    ],
    startsAt: "09:00",
    turnaroundMinutes: 1.5,
  });
  assert.ok(numbered.success, "pausing for lunch is legal and this is what it looks like");
});

check("how many pieces a division is in is counted, never stored", () => {
  const blocks = [
    block({ id: "b1", divisionId: "kyu", order: 10, part: 1 }),
    block({ id: "b2", divisionId: "kyu", order: 30, part: 2 }),
  ];
  assert.deepEqual(partsOf(blocks, blocks[0]), { index: 0, total: 2 });
  assert.deepEqual(partsOf(blocks, blocks[1]), { index: 1, total: 2 });
  // Delete one and the other is whole again, with no stored total to disagree.
  assert.deepEqual(partsOf([blocks[0]], blocks[0]), { index: 0, total: 1 });
});

check("the day ends when the busiest court does", () => {
  const divisions = [
    division({ id: "a", name: "A", entrants: 7, format: elimFormat() }),
    division({ id: "b", name: "B", entrants: 25, format: elimFormat() }),
  ];
  const grid = gridFor(
    [block({ id: "b1", court: "A", divisionId: "a" }), block({ id: "b2", court: "B", divisionId: "b" })],
    divisions
  );
  // 24 matches at 5′ is two hours; six at 5′ is half an hour.
  assert.equal(clockTime(grid.end), "11:00");
});

// ── Anything the screen can build, it can save ──────────────────────────────

check("a grid the fill produces is one the schema will actually save", () => {
  // The whole schedule once refused to save with "blocks.label: expected string
  // to have <=60 characters" — a generated label nobody had typed. Any grid the
  // screen can produce goes through the schema it will be saved with.
  const blocks = fillEmptyCourts([], REAL, ["A", "B", "C", "D"], SETTINGS);
  const result = scheduleSchema.safeParse({
    blocks,
    startsAt: "09:00",
    turnaroundMinutes: 1.5,
    endsBy: "17:30",
  });
  assert.ok(
    result.success,
    result.success ? "" : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ")
  );
});

check("a division block carrying a pinned time is refused", () => {
  // The fault underneath half the complaints: a generator's output stored in
  // the document and read back as though somebody meant it.
  const result = scheduleSchema.safeParse({
    blocks: [block({ pinnedStart: "12:00" })],
    startsAt: "09:00",
    turnaroundMinutes: 1.5,
  });
  assert.equal(result.success, false);
  assert.match(result.error.issues.map((i) => i.message).join(" "), /cannot carry a pinned time/);

  const onABreak = scheduleSchema.safeParse({
    blocks: [{ id: "lunch", court: "A", order: 10, kind: "break", label: "Lunch", minutes: 45, pinnedStart: "12:00" }],
    startsAt: "09:00",
    turnaroundMinutes: 1.5,
  });
  assert.ok(onABreak.success, "lunch may still be held at a time somebody called");
});

check("everything the hall is breaking is reported together, worst first", () => {
  const divisions = [
    division({ id: "teams", name: "Teams", kind: "team", entrants: 8, format: elimFormat(), eligibility: {} }),
    division({ id: "mens-4", name: "Men's 4 Dan+", entrants: 20, format: elimFormat(), eligibility: { rankMin: 4 } }),
  ];
  const blocks = [
    block({ id: "b1", court: "A", divisionId: "teams", order: 10 }),
    block({ id: "b2", court: "A", divisionId: "mens-4", order: 20 }),
  ];
  const problems = hallProblems(rules(blocks, divisions, ["A"]));
  assert.ok(problems.length >= 1);
  assert.match(problems[0], /after the teams/, "the teams rule is the one to act on first");
});

// ─────────────────────────────────────────────────────────────────────────────
// The board's clock, change 3
//
// The Match Board answered "where is court C up to" in matches and never in
// time. `boardClock` reduces the projection that already exists into the few
// numbers a board shows; none of the arithmetic is new, and all of it is
// read-only — court assignment stays on the grid.
// ─────────────────────────────────────────────────────────────────────────────

check("the board is told when each court finishes, and what a match is taking", () => {
  const matches = [match(), match(), match()];
  const clock = boardClock(
    projectSchedule({
      schedule: { ...SETTINGS, blocks: [block()] },
      matches,
      divisions: [division()],
    })
  );
  const [court] = clock.courts;
  assert.equal(court.court, "A");
  assert.equal(clockTime(court.end), "09:15");
  assert.equal(court.basis, "nominal", "nothing has been fought, so it is a guess");
  assert.equal(court.projected, true);
  assert.equal(court.lateBy, undefined, "nothing is pinned");
});

check("every match gets a projected start, and a fought one is a fact", () => {
  const matches = [
    match({ state: "completed", startedAt: at("09:00"), completedAt: at("09:04") }),
    match(),
  ];
  const clock = boardClock(
    projectSchedule({
      schedule: { ...SETTINGS, blocks: [block()] },
      matches,
      divisions: [division()],
      now: at("09:04"),
    })
  );
  assert.equal(Object.keys(clock.startOf).length, 2);
  assert.equal(clock.startOf[matches[0].id].actual, true, "it happened");
  assert.equal(clock.startOf[matches[1].id].actual, false, "this one is projected");
});

check("a court running matches the grid has no block for is not projected", () => {
  // The honest answer, and the reason `formatForCourts` reads blocks and never
  // matches: inventing a time here is how a day-of move becomes a permanent
  // court assignment.
  const clock = boardClock(
    projectSchedule({
      schedule: { ...SETTINGS, blocks: [] },
      matches: [match()],
      divisions: [division()],
    })
  );
  assert.deepEqual(clock.courts, [], "no blocks, no projected courts");
  assert.equal(clock.unscheduled, 1, "and it says so rather than saying nothing");
});

check("a court reports the worst overrun on it, not the first", () => {
  const clock = boardClock({
    courts: [
      {
        court: "A",
        blocks: [
          { blockId: "b1", lateBy: 10 },
          { blockId: "b2", lateBy: 40 },
          { blockId: "b3" },
        ],
        matches: [],
        perMatchMinutes: 5,
        basis: "observed",
        end: 1020,
      },
    ],
    unscheduled: [],
    moved: [],
    end: 1020,
  });
  assert.equal(clock.courts[0].lateBy, 40, "one court late by the worse of the two");
  assert.equal(clock.courts[0].basis, "observed");
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-schedule: ${passed} checks passed`);
