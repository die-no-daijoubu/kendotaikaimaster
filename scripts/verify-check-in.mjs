/**
 * Checks the door.
 *
 *   npm run verify:check-in
 *
 * The fixtures are transcribed from two real workbooks, and the interesting
 * ones are transcribed from **both**:
 *
 * - a real registration workbook, sheets `Sat Lunch` and
 *   `Sun Lunch`, give the per-person rows — who ordered what, including the
 *   people who ordered nothing and the two who ordered two.
 * - a real check-in workbook, tabs
 *   `Lunch_Sat`, `Lunch_Sun` and `SUNDAY`, give the totals the door actually
 *   worked from.
 *
 * So the assertions below feed the *rows* from the first into `expectedAt` and
 * `tallyByDojo` and assert the *totals* from the second, which is a real check
 * on the meal model rather than a smoke test: the same
 * `MealSelection.quantity` that `lib/meals.ts` sums for the caterer is what
 * gets handed over a table here, and if the two disagree the food arrives in
 * the wrong numbers.
 *
 * Two of the blocks are load-bearing, and the second of them turned out to say
 * something about the model rather than about the arithmetic.
 *
 * - **Alderbrook Kendo Club, Sunday lunch — `Lunch_Sun` says 5 / 4 / 4 = 13**,
 *   and this reproduces it exactly. The same block `verify:meals` asserts from
 *   the other end, which is what ties the caterer's number and the door's to
 *   one answer.
 * - **Clearwater Kendo Dojo, Sunday lunch — `Lunch_Sun` says 10 / 9 / 11 = 30**, and
 *   the 25 rows underneath it add to 10 / 9 / **12 = 31**. That is not a
 *   transcription error and it is not a bug. `Sun Lunch`'s own subtotal
 *   formula reads **`=sum(F146:F170)-1`** — a hand-typed deduction — and row
 *   149 is *"Casey Halloway (lunch @ sensei tbl)"*, who also appears on the
 *   `sensei_lunches` tab taking a salmon. The dojo block subtracts him so that
 *   the two sheets do not order the same bento twice. Seven of the twenty-four
 *   Sunday blocks carry the same `-1`, always for a name marked
 *   *"@ sensei tbl"*; Alderbrook Kendo Club's does not, which is exactly why it
 *   matches on the nose.
 *
 *   **There is now a second list, and this door deliberately does not use it.**
 *   Until 2026-08-08 a guest sensei was an ordinary registration counted once
 *   inside their dojo, so 31 was simply the right answer for the same data.
 *   The sensei table became a real accounting split, and
 *   `verify:meals` now reproduces the printed 30 *and* this app's 31
 *   from the same twenty-five rows. **The assertions below are unchanged at
 *   31**, and that is the deliberate part: at a door a volunteer finds a person
 *   by their club and the club's rep collects, so splitting the row would make
 *   the screen describe something that does not happen. What the row now
 *   carries is `senseiPortions` — how many of its portions the caterer counted
 *   at the sensei table — so the board and the catering sheet reconcile in the
 * open instead of differing by an unexplained one. That is's
 *   actual cost: not the arithmetic, the silence.
 *
 * **Where the two workbooks disagree, and it is not chased here.** For the
 * *Saturday* lunch, `Lunch_Sat` records Bayside Kenyukai as 6 / 4 = 10 and
 * Cedar Hill Kendo Association as 4 / 4 = 8, while the registration workbook's per-person rows
 * give 6 / 5 = 11 and 4 / 3 = 7 with no deduction formula to explain either.
 * The check-in sheet was typed by hand from an earlier state of the file.
 * Alderbrook Kendo Club's Saturday block (5 / 3 = 8) agrees in both and is the
 * one asserted; see.
 */
import assert from "node:assert/strict";

import {
  CHECK_IN_RECORD_ID,
  checkInRecordProblems,
  checkpointProgress,
  dayCheckpointId,
  deriveCheckpoints,
  dojoSubjectKey,
  expectedAt,
  foldCheckIns,
  handoutTotals,
  matchesQuery,
  mealCheckpointId,
  parseCheckpointId,
  passesFilter,
  registrationSubjectKey,
  subjectState,
  tallyByDojo,
} from "@/lib/check-in";
import {
  createDoorCookie,
  doorTokenMatchesHash,
  issueDoorToken,
  passIdFromToken,
  passIsLive,
  passOpens,
  verifyDoorCookie,
} from "@/lib/door-token";
import { SEED_PRICE_ITEMS, SEED_SETTINGS } from "@/lib/seed/event";

process.env.DOOR_TOKEN_SECRET ??= "verify-check-in-door-secret";
process.env.DOJO_TOKEN_SECRET ??= "verify-check-in-dojo-secret";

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

const DAYS = SEED_SETTINGS.days;
const PRICE_ITEMS = SEED_PRICE_ITEMS;
const DOJO_LABEL = new Map([
  ["lnw", "Clearwater Kendo Dojo"],
  ["clk", "Alderbrook Kendo Club"],
  ["bay", "Bayside Kenyukai"],
]);

const CHECKPOINTS = deriveCheckpoints({ days: DAYS, priceItems: PRICE_ITEMS });
const at = (id) => CHECKPOINTS.find((c) => c.id === id);

let counter = 0;
/**
 * One registration. `meals` is `[priceItemId, optionId | null, quantity]`,
 * matching what the importer actually writes: one `MealSelection` push per
 * option chosen, so somebody taking a beef and a salmon holds two entries.
 */
function reg(dojoId, { name = null, dayIds = ["sun"], meals = [], ...over } = {}) {
  counter += 1;
  const [lastName, firstName] = name ? name : [`Last${counter}`, `First${counter}`];
  return {
    id: `r${counter}`,
    firstName,
    lastName,
    dojoId,
    status: "confirmed",
    dayIds,
    meals: meals.map(([priceItemId, optionId, quantity]) => ({
      priceItemId,
      ...(optionId ? { optionId } : {}),
      quantity,
    })),
    lineItems: [],
    ...over,
  };
}

/** `[surname, forename, beef, chicken, salmon]` → a Sunday-lunch registration. */
function sunLunch(dojoId, [lastName, firstName, beef, chicken, salmon], over = {}) {
  const meals = [];
  if (beef) meals.push(["meal-sun-lunch", "beef", beef]);
  if (chicken) meals.push(["meal-sun-lunch", "chicken", chicken]);
  if (salmon) meals.push(["meal-sun-lunch", "salmon", salmon]);
  return reg(dojoId, { name: [lastName, firstName], dayIds: ["sun"], meals, ...over });
}

const tally = (checkpoint, registrations, records = []) =>
  tallyByDojo(
    checkpoint,
    expectedAt(checkpoint, registrations, PRICE_ITEMS),
    foldCheckIns(records),
    DOJO_LABEL
  );

const rowFor = (rows, dojoId) => rows.find((r) => r.dojoId === dojoId);

// ── Checkpoints are derived, and the modes come out right ───────────────────

check("every day and every active meal is a checkpoint, in the order the weekend runs", () => {
  assert.deepEqual(
    CHECKPOINTS.map((c) => c.id),
    [
      "day:fri",
      "meal:meal-fri-dinner",
      "day:sat",
      "meal:meal-sat-lunch",
      "meal:meal-sat-dinner",
      "day:sun",
      "meal:meal-sun-lunch",
    ]
  );
});

check("an inactive meal item is not a door", () => {
  // Nobody is standing at a table for something nobody can buy. Built here
  // rather than borrowed from the seed: this used to point at a seeded-inactive
  // Sunday dinner, which came out once an organizer confirmed
  // it is the organizers' RSVP and not a product — and a check that depends on
  // the seed happening to carry a switched-off item is a check that passes for
  // the wrong reason the day it does not.
  const items = [...PRICE_ITEMS, { ...PRICE_ITEMS.find((i) => i.id === "meal-sat-dinner"), id: "meal-off", active: false }];
  const ids = deriveCheckpoints({ days: DAYS, priceItems: items }).map((c) => c.id);
  assert.ok(!ids.includes(mealCheckpointId("meal-off")));
  assert.ok(ids.includes(mealCheckpointId("meal-sat-dinner")), "and the active one still is");
});

check("the default modes reproduce a printed check-in sheet exactly", () => {
  // FRIDAY, SATURDAY and the dinners were individual tabs; SUNDAY, Lunch_Sat
  // and Lunch_Sun were by dojo. Nothing here names a stored id to get that.
  const mode = (id) => at(id).mode;
  assert.equal(mode("day:fri"), "individual");
  assert.equal(mode("day:sat"), "individual");
  assert.equal(mode("day:sun"), "dojo", "the tournament day is by dojo");
  assert.equal(mode("meal:meal-fri-dinner"), "individual");
  assert.equal(mode("meal:meal-sat-dinner"), "individual");
  assert.equal(mode("meal:meal-sat-lunch"), "dojo");
  assert.equal(mode("meal:meal-sun-lunch"), "dojo");
});

check("three dinners is a configuration question, not a code one", () => {
  // a year that sells a Sunday dinner gets a Sunday dinner door,
  // with no code change. Adding the item is the whole change — it is no longer
  // seeded, because the *organizers' * Sunday dinner is an RSVP rather than a
  // product (2026-08-09), but a year that genuinely sells one only has to put
  // it on the price list.
  const items = [
    ...PRICE_ITEMS,
    { ...PRICE_ITEMS.find((i) => i.id === "meal-sat-dinner"), id: "meal-sun-dinner", label: "Sunday dinner", dayIds: ["sun"], order: 90, active: true },
  ];
  const ids = deriveCheckpoints({ days: DAYS, priceItems: items }).map((c) => c.id);
  assert.ok(ids.includes("meal:meal-sun-dinner"));
  assert.equal(
    deriveCheckpoints({ days: DAYS, priceItems: items }).find(
      (c) => c.id === "meal:meal-sun-dinner"
    ).mode,
    "individual",
    "a dinner with one menu is handed to a person"
  );
});

check("a fourth day needs no code", () => {
  const days = [
    ...DAYS,
    { id: "mon", label: "Monday — Keiko", date: "2026-11-16", kind: "seminar", venueId: "hall-b" },
  ];
  const ids = deriveCheckpoints({ days, priceItems: PRICE_ITEMS }).map((c) => c.id);
  assert.ok(ids.includes("day:mon"));
});

check("an organizer's override beats the default, and off means off", () => {
  const config = {
    checkpoints: [
      { id: "day:sun", mode: "individual", enabled: true, handoutIds: ["tenugui"] },
      { id: "meal:meal-fri-dinner", mode: "individual", enabled: false, handoutIds: [] },
    ],
  };
  const derived = deriveCheckpoints({ days: DAYS, priceItems: PRICE_ITEMS, config });
  const sunday = derived.find((c) => c.id === "day:sun");
  assert.equal(sunday.mode, "individual");
  assert.deepEqual(sunday.handoutIds, ["tenugui"]);
  const friDinner = derived.find((c) => c.id === "meal:meal-fri-dinner");
  assert.equal(friDinner.enabled, false);
  assert.ok(derived.some((c) => c.id === "meal:meal-fri-dinner"), "still listed, so it can be turned back on");
});

check("checkpoint ids round-trip and nothing else parses", () => {
  assert.deepEqual(parseCheckpointId("day:sun"), { kind: "day", ref: "sun" });
  assert.deepEqual(parseCheckpointId(mealCheckpointId("meal-sun-lunch")), {
    kind: "meal",
    ref: "meal-sun-lunch",
  });
  assert.equal(parseCheckpointId("sun"), null);
  assert.equal(parseCheckpointId("day:"), null);
  assert.equal(dayCheckpointId("sun"), "day:sun");
});

check("a day carries no options and a lunch carries the price list's", () => {
  assert.deepEqual(at("day:sun").options, []);
  assert.deepEqual(
    at("meal:meal-sun-lunch").options.map((o) => o.id),
    ["chicken", "beef", "salmon"]
  );
});

// ── Clearwater Kendo Dojo, Sunday lunch: Lunch_Sun says 10 / 9 / 11 = 30 ────────────
//
// `Sun Lunch` rows 146–170 of the registration workbook, transcribed verbatim.

const LNW_SUN_LUNCH = [
  ["Alcorn", "Nigel", 0, 0, 1],
  ["Byun", "Eric", 0, 1, 0],
  ["Carman", "Sophie", 1, 0, 0],
  ["Halloway", "Casey", 0, 0, 1],
  ["Lockhart-Ashford", "Milo", 0, 0, 1],
  ["Lockhart-Ashford", "Rowan", 0, 0, 2],
  ["Fukui", "Shinichiro", 1, 0, 0],
  ["Hotei", "Arata", 0, 0, 0],
  ["Whitlock", "Nova", 0, 1, 1],
  ["Yates", "Billy", 0, 0, 1],
  ["Lontoc", "Vanessa", 1, 0, 0],
  ["Vandermeer", "Emily", 0, 0, 0],
  ["Vandermeer", "Lennox", 2, 1, 1],
  ["Mori", "Alissa", 1, 0, 0],
  ["Mori", "Daniel", 0, 1, 0],
  ["Ochiai", "Sumire", 1, 1, 0],
  ["Oda", "Keizo", 1, 1, 1],
  ["Uemoto", "Ken", 1, 1, 1],
  ["Uemoto", "Lynn", 0, 0, 0],
  ["Uemoto", "Takeko", 0, 0, 0],
  ["Winters", "Mitsuki", 0, 1, 0],
  ["Winters", "Suzuha", 0, 0, 1],
  ["Yoon", "Alex", 0, 1, 0],
  ["Yozai", "Mayumi", 1, 0, 0],
  ["Yozai", "Miyabi", 0, 0, 1],
];

check("Clearwater Kendo Dojo's Sunday lunch is the 25 rows, in full: 10 / 9 / 12 = 31", () => {
  const registrations = LNW_SUN_LUNCH.map((row) => sunLunch("lnw", row));
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "lnw");

  assert.deepEqual(row.expectedByOption, { beef: 10, chicken: 9, salmon: 12 });
  assert.equal(row.expectedPortions, 31);
  assert.equal(row.dojoLabel, "Clearwater Kendo Dojo");
});

check("and it is Lunch_Sun's 10 / 9 / 11 = 30 once the sensei table takes its own", () => {
  // The printed subtotal deducts one from the block. The one deducted is
  // row 149, "Casey Halloway (lunch @ sensei tbl)", who is also on
  // `sensei_lunches` taking a salmon. Reproducing 30 means doing what the
  // sheet did — counting him somewhere else — which is precisely the second
  // list this app does not have.
  const registrations = LNW_SUN_LUNCH.filter(([last]) => last !== "Halloway").map((row) =>
    sunLunch("lnw", row)
  );
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "lnw");
  assert.deepEqual(row.expectedByOption, { beef: 10, chicken: 9, salmon: 11 });
  assert.equal(row.expectedPortions, 30, "the sheet's printed TOTAL");
});

check("the row states how many of its bentos the caterer counted at the sensei table", () => {
  // The same twenty-five rows, with Halloway marked — which is what the
  // workbook's `-1` means and what `/admin/meals` now stores. The door row
  // does not move: it still expects 31 for Clearwater Kendo Dojo, and it says that one
  // of them is on the other sheet.
  const registrations = LNW_SUN_LUNCH.map((row) =>
    sunLunch("lnw", row, row[0] === "Halloway" ? { atSenseiTable: true } : {})
  );
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "lnw");
  assert.equal(row.expectedPortions, 31, "the club still collects all of them");
  assert.equal(row.senseiPortions, 1, "and one of them is `Lunch_Sun`'s deduction");
  assert.equal(row.senseiHeads, 1);
  assert.equal(row.expectedPortions - row.senseiPortions, 30, "the sheet's printed TOTAL");
});

check("nobody is at the sensei table until a grade or an organizer says so", () => {
  const registrations = LNW_SUN_LUNCH.map((row) => sunLunch("lnw", row));
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "lnw");
  assert.equal(row.senseiPortions, 0);
  assert.equal(row.senseiHeads, 0);
});

check("a 7 Dan is at the sensei table without anybody marking them", () => {
  const registrations = [
    reg("clk", { name: ["Ōta", "Ken"], rank: { grade: "7-dan" }, meals: [["meal-sun-lunch", "beef", 1]] }),
    reg("clk", { name: ["Quimby", "Dakota"], rank: { grade: "4-dan" }, meals: [["meal-sun-lunch", "beef", 1]] }),
  ];
  const rows = expectedAt(at("meal:meal-sun-lunch"), registrations, PRICE_ITEMS);
  assert.equal(rows.find((r) => r.lastName === "Ōta").atSenseiTable, true);
  assert.equal(rows.find((r) => r.lastName === "Quimby").atSenseiTable, false);
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "clk");
  assert.equal(row.expectedPortions, 2);
  assert.equal(row.senseiPortions, 1);
});

check("31 bentos is 21 people, and neither number can stand in for the other", () => {
  const registrations = LNW_SUN_LUNCH.map((row) => sunLunch("lnw", row));
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "lnw");
  // Four of the 25 rows total zero and are not on the bento table at all;
  // Rowan Lockhart-Ashford takes two salmon and Lennox Vandermeer takes four
  // bentos across all three options.
  assert.equal(row.expectedHeads, 21);
  assert.notEqual(row.expectedHeads, row.expectedPortions);
  // 10 + 9 + 12 counts Vandermeer three times and Oda three times.
  const naive = Object.values(row.expectedByOption).reduce((a, b) => a + b, 0);
  assert.equal(naive, 31);
  assert.notEqual(naive, row.expectedHeads);
});

check("the SUNDAY tab's own count for Clearwater Kendo Dojo is 25, and it is a different door", () => {
  // `SUNDAY` counts who registered for the tournament; `Lunch_Sun` counts who
  // ordered a bento. Somebody registered for the day who ordered no lunch still
  // checks in for the day, which is the whole reason these are two checkpoints.
  const registrations = LNW_SUN_LUNCH.map((row) => sunLunch("lnw", row));
  const row = rowFor(tally(at("day:sun"), registrations), "lnw");
  assert.equal(row.expectedHeads, 25, "the SUNDAY tab's Sunday Count");
  assert.equal(row.expectedPortions, 25, "a day is one per person");
});

// ── Alderbrook Kendo Club: Lunch_Sun 5 / 4 / 4 = 13, Lunch_Sat 5 / 3 = 8 ──────
//
// `Sun Lunch` rows 3–16. The same block `verify:meals` asserts, from the other
// end: fourteen registered for Sunday, twelve eating, thirteen bentos.

const CLK_SUN_LUNCH = [
  ["Asami", "Kaz", 0, 1, 0],
  ["Quimby", "Dakota", 0, 0, 1],
  ["Guatieri", "Luigi", 0, 1, 0],
  ["Hattori", "Kohei", 1, 0, 0],
  ["Ishikawa", "Sho", 1, 0, 0],
  ["Kim", "Harper", 0, 0, 0],
  ["Konno", "Daisei", 0, 1, 0],
  ["Northrop", "Orion", 1, 0, 1],
  ["Linfoot", "Ben", 0, 0, 1],
  ["Cromwell", "Emery", 0, 0, 0],
  ["Motorin", "Ilya", 1, 0, 0],
  ["RodriguezDeLaRosa", "Ana", 0, 1, 0],
  ["Sakharov", "Timothy", 1, 0, 0],
  ["Zhang", "Alfie", 0, 0, 1],
];

check("Alderbrook Kendo Club's Sunday lunch matches Lunch_Sun exactly: 5 / 4 / 4 = 13", () => {
  const registrations = CLK_SUN_LUNCH.map((row) => sunLunch("clk", row));
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "clk");
  assert.deepEqual(row.expectedByOption, { beef: 5, chicken: 4, salmon: 4 });
  assert.equal(row.expectedPortions, 13, "the sheet's own TOTAL");
  assert.equal(row.expectedHeads, 12, "Northrop took a beef and a salmon; two ordered nothing");
});

check("the SUNDAY tab's own count for Alderbrook Kendo Club is 14", () => {
  const registrations = CLK_SUN_LUNCH.map((row) => sunLunch("clk", row));
  assert.equal(rowFor(tally(at("day:sun"), registrations), "clk").expectedHeads, 14);
});

check("Alderbrook Kendo Club's Saturday lunch matches Lunch_Sat: 5 / 3 = 8", () => {
  // `Sat Lunch` rows 3–10, and the one Saturday block the two workbooks agree
  // on — see the note at the top of this file.
  const rows = [
    ["Quimby", "grilled-beef"],
    ["Guatieri", "grilled-beef"],
    ["Hattori", "grilled-beef"],
    ["Jee", "grilled-chicken"],
    ["Konno", "grilled-beef"],
    ["Ouchi", "grilled-chicken"],
    ["Sakharov", "grilled-chicken"],
    ["Zhang", "grilled-beef"],
  ];
  const registrations = rows.map(([last, optionId]) =>
    reg("clk", {
      name: [last, "x"],
      dayIds: ["sat", "sun"],
      meals: [["meal-sat-lunch", optionId, 1]],
    })
  );
  const row = rowFor(tally(at("meal:meal-sat-lunch"), registrations), "clk");
  assert.deepEqual(row.expectedByOption, { "grilled-beef": 5, "grilled-chicken": 3 });
  assert.equal(row.expectedPortions, 8);
  assert.equal(row.expectedHeads, 8);
});

check("both dojos on one door add up, and the rows come out in label order", () => {
  const registrations = [
    ...LNW_SUN_LUNCH.map((row) => sunLunch("lnw", row)),
    ...CLK_SUN_LUNCH.map((row) => sunLunch("clk", row)),
  ];
  const rows = tally(at("meal:meal-sun-lunch"), registrations);
  assert.deepEqual(rows.map((r) => r.dojoLabel), ["Alderbrook Kendo Club", "Clearwater Kendo Dojo"]);
  assert.equal(rows.reduce((sum, r) => sum + r.expectedPortions, 0), 44, "31 + 13");
});

check("every option gets a column even at zero", () => {
  // `Lunch_Sat` prints `Doshikai 0 1 1`. A blank where a nought belongs is how
  // somebody loses their place reading down a phone.
  const registrations = [sunLunch("clk", ["Solo", "One", 0, 1, 0])];
  const row = rowFor(tally(at("meal:meal-sun-lunch"), registrations), "clk");
  assert.deepEqual(row.expectedByOption, { beef: 0, chicken: 1, salmon: 0 });
});

// ── Who is expected, and what the row says about them ────────────────────────

check("a cancelled or withdrawn entry is not expected at any door", () => {
  const registrations = [
    reg("clk", { dayIds: ["sun"] }),
    reg("clk", { dayIds: ["sun"], status: "cancelled" }),
    reg("clk", { dayIds: ["sun"], status: "withdrawn" }),
  ];
  assert.equal(expectedAt(at("day:sun"), registrations, PRICE_ITEMS).length, 1);
});

check("draft and awaiting-payment are still expected — somebody unpaid still turns up", () => {
  const registrations = [
    reg("clk", { dayIds: ["sun"], status: "draft" }),
    reg("clk", { dayIds: ["sun"], status: "awaiting-payment" }),
  ];
  assert.equal(expectedAt(at("day:sun"), registrations, PRICE_ITEMS).length, 2);
});

check("somebody registered for a day who ordered no meal still checks in for the day", () => {
  const registrations = [reg("clk", { dayIds: ["sat", "sun"], meals: [] })];
  assert.equal(expectedAt(at("day:sun"), registrations, PRICE_ITEMS).length, 1);
  assert.equal(expectedAt(at("meal:meal-sun-lunch"), registrations, PRICE_ITEMS).length, 0);
});

check("a zero-quantity meal selection is nobody to feed", () => {
  const registrations = [reg("clk", { meals: [["meal-sun-lunch", "beef", 0]] })];
  assert.equal(expectedAt(at("meal:meal-sun-lunch"), registrations, PRICE_ITEMS).length, 0);
});

check("the list is sorted by dojo then surname, as every printed tab is", () => {
  const registrations = [
    reg("lnw", { name: ["Uemoto", "Ken"] }),
    reg("clk", { name: ["Zhang", "Alfie"] }),
    reg("lnw", { name: ["Alcorn", "Nigel"] }),
    reg("clk", { name: ["Quimby", "Dakota"] }),
  ];
  assert.deepEqual(
    expectedAt(at("day:sun"), registrations, PRICE_ITEMS).map((e) => `${e.dojoId}/${e.lastName}`),
    ["clk/Quimby", "clk/Zhang", "lnw/Alcorn", "lnw/Uemoto"]
  );
});

check("a rank is shown the way the program prints it, and no rank shows nothing", () => {
  const registrations = [
    reg("clk", { name: ["Ōta", "Kenzo"], rank: { grade: "8-dan", title: "Kyoshi" } }),
    reg("clk", { name: ["Beginner", "A"], rank: { grade: "none" } }),
    reg("clk", { name: ["Quimby", "Dakota"], rank: { grade: "4-dan" } }),
  ];
  const rows = expectedAt(at("day:sun"), registrations, PRICE_ITEMS);
  const label = (last) => rows.find((r) => r.lastName === last).rankLabel;
  assert.equal(label("Ōta"), "Kyoshi 8 Dan");
  assert.equal(label("Quimby"), "4 Dan", "not the stored id, `4-dan`");
  // Twenty-five of the sample registrations hold no grade. A line reading "No rank"
  // against each of them is a line nobody scanning a queue wants.
  assert.equal(label("Beginner"), undefined);
});

check("a guest sensei with no dojo is still on the list", () => {
  // Two of the visiting 8 Dan have a blank dojo on `sensei Sat`. They are
  // ordinary registrations here and must not fall off the end of a sort.
  const registrations = [reg("", { name: ["Nishikawa", "Kiyonori"], feeWaived: true })];
  const rows = expectedAt(at("day:sun"), registrations, PRICE_ITEMS);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dojoId, "");
  assert.equal(rows[0].feeWaived, true);
});

check("a day row says which of today's things this person bought", () => {
  // The generalisation of `SATURDAY`'s `Saturday Seminar` column: read off the
  // line items rather than a named field, so a half-day seminar added to the
  // price list would appear here without a code change.
  const registrations = [
    reg("clk", {
      dayIds: ["sat"],
      meals: [["meal-sat-lunch", "grilled-beef", 1]],
      lineItems: [
        { priceItemId: "day-sat", label: "Saturday seminar and joint practice", quantity: 1, unitAmountCents: 5000, amountCents: 5000 },
        { priceItemId: "meal-sat-lunch", label: "Saturday lunch", optionId: "grilled-beef", optionLabel: "Grilled beef", quantity: 1, unitAmountCents: 1000, amountCents: 1000 },
        { priceItemId: "day-sun", label: "Sunday tournament", quantity: 1, unitAmountCents: 5000, amountCents: 5000 },
      ],
    }),
  ];
  const row = expectedAt(at("day:sat"), registrations, PRICE_ITEMS)[0];
  assert.deepEqual(row.alsoHere, [
    "Saturday seminar and joint practice",
    "Saturday lunch — Grilled beef",
  ]);
  assert.ok(!row.alsoHere.includes("Sunday tournament"), "another day's purchase is not today's door");
});

check("at a meal door the meal itself is the row, not a footnote to it", () => {
  const registrations = [
    reg("clk", {
      dayIds: ["sat"],
      meals: [["meal-sat-lunch", "grilled-beef", 1]],
      lineItems: [
        { priceItemId: "day-sat", label: "Saturday seminar and joint practice", quantity: 1, unitAmountCents: 5000, amountCents: 5000 },
        { priceItemId: "meal-sat-lunch", label: "Saturday lunch", optionId: "grilled-beef", optionLabel: "Grilled beef", quantity: 1, unitAmountCents: 1000, amountCents: 1000 },
      ],
    }),
  ];
  const row = expectedAt(at("meal:meal-sat-lunch"), registrations, PRICE_ITEMS)[0];
  assert.deepEqual(row.alsoHere, ["Saturday seminar and joint practice"]);
  assert.deepEqual(row.choices, [{ optionId: "grilled-beef", optionLabel: "Grilled beef", quantity: 1 }]);
});

// ── Folding the log ──────────────────────────────────────────────────────────

let recordSeq = 0;
function record(over = {}) {
  recordSeq += 1;
  return {
    id: `rec${String(recordSeq).padStart(3, "0")}`,
    year: "2025",
    checkpointId: "day:sun",
    action: "in",
    dojoId: "clk",
    by: "desk@taikai.invalid",
    byKind: "staff",
    at: `2025-10-12T08:0${recordSeq}:00.000Z`,
    ...over,
  };
}

check("a tick is folded out of the log, not stored", () => {
  const states = foldCheckIns([record({ registrationId: "r1" })]);
  assert.equal(subjectState(states, registrationSubjectKey("r1")).checkedIn, true);
  assert.equal(subjectState(states, registrationSubjectKey("r2")).checkedIn, false);
});

check("an undo is a new record, and the log keeps both", () => {
  const states = foldCheckIns([
    record({ registrationId: "r1" }),
    record({ registrationId: "r1", action: "undo" }),
  ]);
  const state = subjectState(states, registrationSubjectKey("r1"));
  assert.equal(state.checkedIn, false);
  assert.equal(state.recordCount, 2, "nothing was deleted");
});

check("two volunteers ticking the same name is a duplicate, not a conflict", () => {
  const states = foldCheckIns([
    record({ registrationId: "r1", by: "phone-a" }),
    record({ registrationId: "r1", by: "phone-b" }),
  ]);
  assert.equal(subjectState(states, registrationSubjectKey("r1")).checkedIn, true);
});

check("an undo does not blank the note somebody typed an hour earlier", () => {
  // The `Fixes Needed` column is the most-used one on the sheet. A record
  // that says nothing about a field says nothing about it.
  const states = foldCheckIns([
    record({ fixesNeeded: "add 1 tenugui, remove 1 program", pointPerson: "Casey Braddock" }),
    record({ action: "undo" }),
  ]);
  const state = subjectState(states, dojoSubjectKey("clk"));
  assert.equal(state.checkedIn, false);
  assert.equal(state.fixesNeeded, "add 1 tenugui, remove 1 program");
  assert.equal(state.pointPerson, "Casey Braddock");
});

check("an empty string clears a note; omitting it does not", () => {
  const states = foldCheckIns([
    record({ fixesNeeded: "remove 2" }),
    record({ fixesNeeded: "" }),
  ]);
  assert.equal(subjectState(states, dojoSubjectKey("clk")).fixesNeeded, "");
});

check("a repeated handout is a correction, not a running total", () => {
  const states = foldCheckIns([
    record({ registrationId: "r1", handouts: [{ id: "tenugui", quantity: 1 }] }),
    record({ registrationId: "r1", handouts: [{ id: "tenugui", quantity: 2 }] }),
  ]);
  assert.equal(subjectState(states, registrationSubjectKey("r1")).handouts.tenugui, 2);
});

check("records out of order fold to the same answer", () => {
  const first = record({ registrationId: "r1", at: "2025-10-12T08:00:00.000Z" });
  const second = record({ registrationId: "r1", action: "undo", at: "2025-10-12T09:00:00.000Z" });
  assert.equal(subjectState(foldCheckIns([first, second]), registrationSubjectKey("r1")).checkedIn, false);
  assert.equal(subjectState(foldCheckIns([second, first]), registrationSubjectKey("r1")).checkedIn, false);
});

check("a tie on the timestamp is broken by id, so two readers agree", () => {
  const a = { ...record({ registrationId: "r1" }), id: "aaa", at: "2025-10-12T08:00:00.000Z" };
  const b = { ...record({ registrationId: "r1", action: "undo" }), id: "bbb", at: "2025-10-12T08:00:00.000Z" };
  assert.equal(subjectState(foldCheckIns([a, b]), registrationSubjectKey("r1")).checkedIn, false);
  assert.equal(subjectState(foldCheckIns([b, a]), registrationSubjectKey("r1")).checkedIn, false);
});

// ── The by-dojo door: the three columns SUNDAY actually had ──────────────────

check("SUNDAY's own row is reproduced: count, fixes, point person", () => {
  const registrations = Array.from({ length: 3 }, () => reg("clk", { dayIds: ["sun"] }));
  const rows = tally(at("day:sun"), registrations, [
    record({
      checkpointId: "day:sun",
      arrivedCount: 1,
      fixesNeeded: "remove 2",
      pointPerson: "Marlow Pemberton",
    }),
  ]);
  const row = rowFor(rows, "clk");
  assert.equal(row.expectedHeads, 3, "what registered");
  assert.equal(row.arrivedCount, 1, "what turned up");
  assert.equal(row.fixesNeeded, "remove 2");
  assert.equal(row.pointPerson, "Marlow Pemberton");
  assert.equal(row.checkedIn, true);
});

check("a dojo the door has a record for appears even with nobody expected", () => {
  // An at-the-door registration whose club was not on the sheet when it was
  // drawn. Dropping the row would lose the tick that was actually made.
  const rows = tally(at("day:sun"), [], [record({ dojoId: "walkup" })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dojoId, "walkup");
  assert.equal(rows[0].expectedHeads, 0);
  assert.equal(rows[0].checkedIn, true);
});

check("an individual door still counts arrivals per dojo", () => {
  const registrations = [
    reg("clk", { dayIds: ["fri"] }),
    reg("clk", { dayIds: ["fri"] }),
    reg("lnw", { dayIds: ["fri"] }),
  ];
  const expected = expectedAt(at("day:fri"), registrations, PRICE_ITEMS);
  const rows = tallyByDojo(
    at("day:fri"),
    expected,
    foldCheckIns([record({ checkpointId: "day:fri", registrationId: expected[0].registrationId })]),
    DOJO_LABEL
  );
  assert.equal(rowFor(rows, "clk").arrivedHeads, 1);
  assert.equal(rowFor(rows, "lnw").arrivedHeads, 0);
});

// ── Progress ─────────────────────────────────────────────────────────────────

check("FRIDAY's real ending is what progress reports: 30 in, 22 not", () => {
  // The `FRIDAY` tab closes with 52 rows, 30 true and 22 false. The sheet
  // records who did *not* come as much as who did, and so does this.
  const registrations = Array.from({ length: 52 }, () => reg("clk", { dayIds: ["fri"] }));
  const expected = expectedAt(at("day:fri"), registrations, PRICE_ITEMS);
  const records = expected
    .slice(0, 30)
    .map((e) => record({ checkpointId: "day:fri", registrationId: e.registrationId }));
  const states = foldCheckIns(records);
  const progress = checkpointProgress(
    at("day:fri"),
    expected,
    tallyByDojo(at("day:fri"), expected, states, DOJO_LABEL),
    states
  );
  assert.equal(progress.expected, 52);
  assert.equal(progress.arrived, 30);
  assert.equal(progress.expected - progress.arrived, 22);
});

check("a by-dojo door counts clubs, and still knows the portions", () => {
  const registrations = [
    ...LNW_SUN_LUNCH.map((row) => sunLunch("lnw", row)),
    ...CLK_SUN_LUNCH.map((row) => sunLunch("clk", row)),
  ];
  const checkpoint = at("meal:meal-sun-lunch");
  const expected = expectedAt(checkpoint, registrations, PRICE_ITEMS);
  const states = foldCheckIns([record({ checkpointId: checkpoint.id, dojoId: "lnw" })]);
  const progress = checkpointProgress(
    checkpoint,
    expected,
    tallyByDojo(checkpoint, expected, states, DOJO_LABEL),
    states
  );
  assert.equal(progress.expected, 2, "two clubs, not thirty-three people");
  assert.equal(progress.arrived, 1);
  assert.equal(progress.expectedPortions, 44);
});

// ── Handouts ─────────────────────────────────────────────────────────────────

const HANDOUTS = [
  { id: "tenugui", label: "Tenugui", order: 10 },
  { id: "program", label: "Program", order: 20 },
];

check("handouts are counted per checkpoint, configured ones always present", () => {
  const checkpoint = { ...at("day:fri"), handoutIds: ["tenugui", "program"] };
  const totals = handoutTotals(
    checkpoint,
    HANDOUTS,
    foldCheckIns([
      record({ registrationId: "r1", handouts: [{ id: "tenugui", quantity: 1 }] }),
      record({ registrationId: "r2", handouts: [{ id: "tenugui", quantity: 2 }] }),
    ])
  );
  assert.deepEqual(totals, [
    { id: "tenugui", label: "Tenugui", issued: 3 },
    { id: "program", label: "Program", issued: 0 },
  ]);
});

check("a handout not configured for this door is not counted at it", () => {
  const checkpoint = { ...at("day:fri"), handoutIds: ["program"] };
  const totals = handoutTotals(
    checkpoint,
    HANDOUTS,
    foldCheckIns([record({ registrationId: "r1", handouts: [{ id: "tenugui", quantity: 1 }] })])
  );
  assert.deepEqual(totals, [{ id: "program", label: "Program", issued: 0 }]);
});

check("FRIDAY's one tenugui and SATURDAY's thirteen are ordinary counts", () => {
  const checkpoint = { ...at("day:sat"), handoutIds: ["tenugui"] };
  const records = Array.from({ length: 13 }, (_, i) =>
    record({
      checkpointId: "day:sat",
      registrationId: `s${i}`,
      handouts: [{ id: "tenugui", quantity: 1 }],
    })
  );
  assert.deepEqual(handoutTotals(checkpoint, HANDOUTS, foldCheckIns(records)), [
    { id: "tenugui", label: "Tenugui", issued: 13 },
  ]);
});

// ── Search ───────────────────────────────────────────────────────────────────

const CHIN = { searchKey: "chin brandon clk" };

check("search matches a prefix of any word, in either name order", () => {
  assert.ok(matchesQuery(CHIN, "chin"));
  assert.ok(matchesQuery(CHIN, "bra"));
  assert.ok(matchesQuery(CHIN, "bra chi"), "forename then surname");
  assert.ok(matchesQuery(CHIN, "chi bra"), "surname then forename");
  assert.ok(matchesQuery(CHIN, "clk"), "the club is a way in too");
  assert.ok(matchesQuery(CHIN, ""), "an empty box hides nobody");
});

check("search normalises case, accents and punctuation and nothing else", () => {
  // `searchKey` is itself built by `nameKey`, so both sides are normalised the
  // same way: an accent typed or not typed finds the same person, and an
  // apostrophe is punctuation on both sides rather than a word boundary.
  assert.ok(matchesQuery({ searchKey: "ota kenji clk" }, "Ōta"));
  assert.ok(matchesQuery({ searchKey: "obrien sean clk" }, "o'brien"));
  assert.ok(matchesQuery({ searchKey: "consolla kutsuna teo lnw" }, "kutsuna"));
});

check("the dojo's name is searchable, not only its three-letter id", () => {
  // Clearwater Kendo Dojo's id is `CDK`. Nobody at a door types CDK; they hear
  // "Clearwater Kendo Dojo" and type that.
  const rows = expectedAt(
    at("day:sun"),
    [reg("CDK", { name: ["Uemoto", "Ken"] })],
    PRICE_ITEMS,
    new Map([["CDK", "Clearwater Kendo Dojo"]])
  );
  assert.ok(matchesQuery(rows[0], "clearwater"));
  assert.ok(matchesQuery(rows[0], "cdk"), "the code still works for whoever knows it");
  assert.ok(matchesQuery(rows[0], "uemoto ken"));
});

check("search does not guess: a wrong letter finds nobody", () => {
  // No edit distance, for the reason `lib/names.ts` gives. There is a real
  // person at the door who can spell their own name if the first try misses.
  assert.ok(!matchesQuery(CHIN, "shin"));
  assert.ok(!matchesQuery(CHIN, "randon"), "prefixes, not substrings");
});

// ── Filters ──────────────────────────────────────────────────────────────────

check("the guest filter meets the sensei tabs without a second list", () => {
  const sensei = { feeWaived: true };
  const ordinary = { feeWaived: false };
  assert.ok(passesFilter(sensei, "waived", false));
  assert.ok(!passesFilter(ordinary, "waived", false));
  assert.ok(passesFilter(ordinary, "all", false));
  assert.ok(passesFilter(ordinary, "waiting", false));
  assert.ok(!passesFilter(ordinary, "waiting", true));
  assert.ok(passesFilter(ordinary, "in", true));
});

// ── What a record is allowed to be ───────────────────────────────────────────

check("a record from the wrong mode is refused", () => {
  const dojoDoor = at("day:sun");
  const individualDoor = at("day:fri");
  const id = "abcdefgh";

  assert.deepEqual(
    checkInRecordProblems({ recordId: id, checkpoint: dojoDoor, mode: "dojo", dojoId: "clk" }),
    []
  );
  assert.ok(
    checkInRecordProblems({
      recordId: id,
      checkpoint: dojoDoor,
      mode: "dojo",
      dojoId: "clk",
      registrationId: "r1",
    }).length,
    "a by-dojo door must not name one person"
  );
  assert.ok(
    checkInRecordProblems({ recordId: id, checkpoint: individualDoor, mode: "individual", dojoId: "clk" })
      .length,
    "an individual door needs a person"
  );
});

check("a record id has to be usable as a document path", () => {
  assert.ok(CHECK_IN_RECORD_ID.test("abcd1234"));
  assert.ok(!CHECK_IN_RECORD_ID.test("short"));
  assert.ok(!CHECK_IN_RECORD_ID.test("../../etc/passwd"));
  assert.ok(!CHECK_IN_RECORD_ID.test("has spaces here"));
  assert.ok(
    checkInRecordProblems({ recordId: "a/b", checkpoint: at("day:sun"), mode: "dojo", dojoId: "clk" })
      .length
  );
});

check("a disabled door refuses a record", () => {
  const off = { ...at("day:sun"), enabled: false };
  assert.ok(
    checkInRecordProblems({ recordId: "abcdefgh", checkpoint: off, mode: "dojo", dojoId: "clk" }).length
  );
});

// ── The door pass ────────────────────────────────────────────────────────────

check("a pass token verifies against its hash and names its pass", () => {
  const { token, hash } = issueDoorToken("sat-desk");
  assert.equal(passIdFromToken(token), "sat-desk");
  assert.ok(doorTokenMatchesHash(token, hash));
  assert.ok(!doorTokenMatchesHash(`${token}x`, hash));
});

check("two passes never share a token", () => {
  const a = issueDoorToken("p1");
  const b = issueDoorToken("p1");
  assert.notEqual(a.token, b.token);
  assert.ok(!doorTokenMatchesHash(a.token, b.hash));
});

check("a door cookie round-trips and expires", () => {
  const cookie = createDoorCookie("sat-desk", "2026", Date.now() + 60_000);
  assert.deepEqual(verifyDoorCookie(cookie), { passId: "sat-desk", year: "2026" });
  assert.equal(verifyDoorCookie(createDoorCookie("sat-desk", "2026", Date.now() - 1)), null);
});

check("a cookie never outlives the pass that minted it", () => {
  const passExpiry = Date.now() + 60_000;
  const cookie = createDoorCookie("sat-desk", "2026", passExpiry);
  const stamped = Number(cookie.split(".")[3]);
  assert.ok(stamped <= passExpiry);
});

check("a tampered door cookie is refused", () => {
  const cookie = createDoorCookie("sat-desk", "2026", Date.now() + 60_000);
  const parts = cookie.split(".");
  assert.equal(verifyDoorCookie(["door", "other-pass", parts[2], parts[3], parts[4]].join(".")), null);
});

check("only something minted as a door session is one", () => {
  /**
   * Domain separation. `DOJO_TOKEN_SECRET` is still the door's fallback signing
   * key, so anything else ever signed with it must not be replayable here — the
   * `door.` prefix and the five-part shape are what enforce that.
   *
   * This used to assert it against a real dojo session cookie. There is no
   * such thing: a dojo rep signs in as a person and the portal has
   * no cookie of its own to forge. The property is the door's own
   * either way, which is why it is still checked here.
   */
  const door = createDoorCookie("sat-desk", "2026", Date.now() + 60_000);
  assert.equal(door.split(".").length, 5);
  assert.equal(door.split(".")[0], "door");
  // The same payload without the prefix — four parts, as the old dojo cookie
  // had — is not a door session.
  assert.equal(verifyDoorCookie(door.split(".").slice(1).join(".")), null);
});

check("an empty checkpoint list opens every door; a named one opens only those", () => {
  assert.ok(passOpens({ checkpointIds: [] }, "day:sun"));
  assert.ok(passOpens({ checkpointIds: ["day:sat", "meal:meal-sat-lunch"] }, "day:sat"));
  assert.ok(!passOpens({ checkpointIds: ["day:sat"] }, "day:sun"));
});

check("a revoked or expired pass is not live", () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const past = new Date(Date.now() - 60_000).toISOString();
  assert.ok(passIsLive({ expiresAt: future }));
  assert.ok(!passIsLive({ expiresAt: past }));
  assert.ok(!passIsLive({ expiresAt: future, revokedAt: past }));
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-check-in: ${passed} checks passed`);
