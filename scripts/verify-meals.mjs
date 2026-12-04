/**
 * Checks the catering summary.
 *
 *   npm run verify:meals
 *
 * The fixtures below are transcribed from real rows in
 * a real registration workbook, not invented, because the
 * task was "your numbers must match these exactly." Two sheets were used and
 * one deliberately was not:
 *
 * - **`Sat Lunch` and `Sun Lunch`** have a live per-dojo breakdown with a
 *   subtotal row per dojo, and those subtotals are self-consistent (they equal
 *   the hand count of the rows beneath them). The fixtures below are whole dojo
 *   blocks from those sheets, and the assertions are the printed subtotals.
 * - **`Summary`**, which the task named as "the catering summary, and it is
 *   roughly the screen being asked for," turned out on inspection to be
 *   **stale**: its per-dojo rows (4–44) are empty, and its cached grand total
 *   of 193 is a leftover formula result from a workbook state that no longer
 *   exists — recomputing the same formula against the sheet's current (empty)
 *   inputs does not reproduce it. It is not chased here. `Sat Lunch` and
 *   `Sun Lunch` are the ground truth; `aggregateMeals`'s own shape — one bucket
 *   per dojo, item and option totals inside it — is what actually matches what
 *   `Summary` was trying to be.
 *
 * Two dojo blocks each from Saturday and Sunday lunch double as the proof that
 * head count and portion count differ: Jordan Avery (Bayside Kenyukai) ordered
 * both grilled options on Saturday, and Orion Northrop (Alderbrook Kendo Club)
 * ordered both beef and salmon on Sunday. Both are real rows, both total 2 on
 * their sheet, and both are why `MealItemTotal.headCount` cannot be built by
 * summing the option counts beneath it.
 *
 * **2026-08-08 — the `Summary` tab comes back into scope, and it was right.**
 * The organizer's *"most of these numbers are wrong — see the summary tab"*
 * turned out not to be about the stale cached total above. It was about the
 * accounting model: a paper process counted each dojo sheet as club members only, the
 * guest sensei on `sensei_lunches`, and the grand total as both. Their
 * *"28 beef and 23 chicken for Saturday lunch"* is 25 + 3 and 20 + 3. The
 * second half of this file asserts that split — including Clearwater Kendo Dojo's
 * `Sun Lunch` block reproducing the printed 30 *and* this app's 31
 * from the same twenty-five rows, which is settled rather than
 * merely recorded.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  aggregateMeals,
  choiceForItem,
  rowDishWords,
  choicesOnDay,
  hasOrdersOfItem,
  hasOrdersOnDay,
  itemTotal,
  itemsOnDay,
  itemsWithChoices,
  optionIndex,
  orderedSenseiPeople,
  senseiSeat,
  senseiSeatNote,
  sitsAtSenseiTable,
} from "@/lib/meals";
import { SEED_PRICE_ITEMS, SEED_SETTINGS } from "@/lib/seed/event";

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

const MEAL_ITEMS = SEED_PRICE_ITEMS.filter((i) => i.kind === "meal" && i.active);
const DAYS = SEED_SETTINGS.days.map((d) => ({ id: d.id, label: d.label }));
const DOJO_LABEL = new Map([
  ["clk", "Alderbrook Kendo Club"],
  ["bay", "Bayside Kenyukai"],
]);

let counter = 0;
/**
 * One registration. `entries` is `[priceItemId, optionId | null, quantity,
 * amountCents]` — the last two matching what would have ended up on
 * `meals[]` and `lineItems[]` respectively, so a test can set a charged
 * amount that disagrees with quantity × list price on purpose (a waiver, a
 * youth rate) without reimplementing `priceCart`.
 */
function reg(dojoId, entries, over = {}) {
  counter += 1;
  const meals = entries.map(([priceItemId, optionId, quantity]) => ({
    priceItemId,
    ...(optionId ? { optionId } : {}),
    quantity,
  }));
  const lineItems = entries.map(([priceItemId, optionId, quantity, amountCents]) => ({
    priceItemId,
    label: priceItemId,
    ...(optionId ? { optionId, optionLabel: optionId } : {}),
    quantity,
    unitAmountCents: Math.round(amountCents / quantity),
    amountCents,
  }));
  return {
    id: `r${counter}`,
    dojoId,
    status: "confirmed",
    meals,
    lineItems,
    ...over,
  };
}

const item = (summary, priceItemId) => summary.items.find((i) => i.priceItemId === priceItemId);
const option = (itemTotal, optionId) => itemTotal.options.find((o) => o.optionId === optionId);

const aggregate = (registrations) =>
  aggregateMeals({ registrations, mealItems: MEAL_ITEMS, days: DAYS, dojoLabel: DOJO_LABEL });

// ── Sat Lunch, Alderbrook Kendo Club (workbook rows 3–10) ────────────────────
//
// Eight people, one option each: Quimby/Guatieri/Hattori/Konno/Zhang beef,
// Jee/Ouchi/Sakharov chicken. Sheet subtotal: beef 5, chicken 3, total 8.

check("Alderbrook Kendo Club's Saturday lunch matches the sheet exactly", () => {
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
  const registrations = rows.map(([name, optionId]) =>
    reg("clk", [["meal-sat-lunch", optionId, 1, 1_000]], { id: name })
  );

  const satLunch = item(aggregate(registrations), "meal-sat-lunch");
  assert.equal(satLunch.headCount, 8);
  assert.equal(satLunch.portionCount, 8);
  assert.equal(satLunch.revenueCents, 8_000);
  assert.equal(option(satLunch, "grilled-beef").headCount, 5);
  assert.equal(option(satLunch, "grilled-chicken").headCount, 3);
});

// ── Sat Lunch, Bayside Kenyukai (workbook rows 13–23) ────────────────────────
//
// Eleven listed, one (Blake Sterling) ordered nothing and contributes no
// entry — a workbook artefact, not a MealSelection. Jordan Avery ordered both.
// Sheet subtotal: beef 6, chicken 5, total 11 portions across 10 people.

check("Bayside Kenyukai's Saturday lunch: head count is not the sum of the options", () => {
  const single = [
    ["Berg", "grilled-beef"],
    ["Fuksenko", "grilled-chicken"],
    ["Galaznik", "grilled-beef"],
    ["Hosono", "grilled-chicken"],
    ["Liu", "grilled-beef"],
    ["Thorne", "grilled-beef"],
    ["Takayama", "grilled-beef"],
    ["Ye", "grilled-chicken"],
    ["Underhill", "grilled-chicken"],
  ];
  const registrations = [
    ...single.map(([name, optionId]) => reg("bay", [["meal-sat-lunch", optionId, 1, 1_000]], { id: name })),
    // Jordan Avery: both options, two separate MealSelection entries — the real
    // shape the importer's `meal()` helper produces, one push per option.
    reg(
      "bay",
      [
        ["meal-sat-lunch", "grilled-beef", 1, 1_000],
        ["meal-sat-lunch", "grilled-chicken", 1, 1_000],
      ],
      { id: "Zhang" }
    ),
  ];

  const satLunch = item(aggregate(registrations), "meal-sat-lunch");
  assert.equal(satLunch.portionCount, 11, "the sheet's own subtotal");
  assert.equal(option(satLunch, "grilled-beef").headCount, 6);
  assert.equal(option(satLunch, "grilled-chicken").headCount, 5);
  // The number the sheet does not print, and the reason this function exists:
  // 6 + 5 = 11 people by the naive sum, but Jordan Avery is one of them twice.
  assert.equal(satLunch.headCount, 10, "ten people ate lunch, not eleven");
  assert.notEqual(
    satLunch.headCount,
    option(satLunch, "grilled-beef").headCount + option(satLunch, "grilled-chicken").headCount
  );
});

// ── Sun Lunch, Alderbrook Kendo Club (workbook rows 3–16) ─────────────────────
//
// Fourteen listed, two (Harper Kim, Emery Cromwell) ordered nothing. Orion
// Northrop ordered beef and salmon — the "quantity 2" row named in the brief.
// Sheet subtotal: beef 5, chicken 4, salmon 4, total 13 portions.

check("Alderbrook Kendo Club's Sunday lunch matches the sheet, including Northrop's double order", () => {
  const single = [
    ["Asami", "chicken"],
    ["Quimby", "salmon"],
    ["Guatieri", "chicken"],
    ["Hattori", "beef"],
    ["Ishikawa", "beef"],
    ["Konno", "chicken"],
    ["Linfoot", "salmon"],
    ["Motorin", "beef"],
    ["RodriguezDeLaRosa", "chicken"],
    ["Sakharov", "beef"],
    ["Zhang", "salmon"],
  ];
  const registrations = [
    ...single.map(([name, optionId]) => reg("clk", [["meal-sun-lunch", optionId, 1, 1_800]], { id: name })),
    reg(
      "clk",
      [
        ["meal-sun-lunch", "beef", 1, 1_800],
        ["meal-sun-lunch", "salmon", 1, 1_800],
      ],
      { id: "Northrop" }
    ),
  ];

  const sunLunch = item(aggregate(registrations), "meal-sun-lunch");
  assert.equal(sunLunch.headCount, 12, "twelve people, not the sheet's raw attendee count of 14");
  assert.equal(sunLunch.portionCount, 13, "the sheet's own subtotal");
  assert.equal(sunLunch.revenueCents, 13 * 1_800);
  assert.equal(option(sunLunch, "beef").headCount, 5);
  assert.equal(option(sunLunch, "chicken").headCount, 4);
  assert.equal(option(sunLunch, "salmon").headCount, 4);
  // Northrop counted once in the item, once in beef, once in salmon.
  assert.equal(option(sunLunch, "beef").portionCount, 5);
  assert.equal(option(sunLunch, "salmon").portionCount, 4);
});

// ── Head count vs portion count, beyond the two-option case ────────────────

check("one MealSelection with quantity > 1 is portions, not extra heads", () => {
  // Somebody ordering three Friday dinners on one registration — covering
  // family who are not themselves registered — is one person, three portions.
  const registrations = [reg("clk", [["meal-fri-dinner", null, 3, 12_000]])];
  const friDinner = item(aggregate(registrations), "meal-fri-dinner");
  assert.equal(friDinner.headCount, 1);
  assert.equal(friDinner.portionCount, 3);
  assert.equal(friDinner.revenueCents, 12_000);
});

// ── Money: youth pricing and the fee waiver ─────────────────────────────────

check("head count and money total are different numbers under age pricing", () => {
  // A Saturday dinner at $40 adult, $25 for children 12 and under — the
  // exact case named in the brief. Both registrations order one dinner each;
  // the charged amounts differ because `lineItems` already applied the rate.
  const registrations = [
    reg("clk", [["meal-sat-dinner", null, 1, 4_000]], { id: "adult" }),
    reg("clk", [["meal-sat-dinner", null, 1, 2_500]], { id: "child" }),
  ];
  const satDinner = item(aggregate(registrations), "meal-sat-dinner");
  assert.equal(satDinner.headCount, 2);
  assert.equal(satDinner.portionCount, 2);
  assert.equal(satDinner.revenueCents, 6_500, "neither 2×$40 nor 2×$25");
});

check("a waived sensei counts for catering and not for revenue", () => {
  // The distinction the brief says was wrong once. A waived registration still
  // carries a real `lineItems` entry — it reads `amountCents: 0` because
  // `priceCart` already applied the waiver — so nothing here has to know a
  // waiver happened at all; it only has to read the field.
  const registrations = [
    reg("clk", [["meal-sat-dinner", null, 1, 0]], { id: "waived-sensei" }),
    reg("clk", [["meal-sat-dinner", null, 1, 4_000]], { id: "paying-guest" }),
  ];
  const satDinner = item(aggregate(registrations), "meal-sat-dinner");
  assert.equal(satDinner.headCount, 2, "both are eating");
  assert.equal(satDinner.revenueCents, 4_000, "only one of them paid for it");
});

check("the four Master Sheet guest sensei need no special case", () => {
  // In this app a guest sensei is an ordinary registration with a waiver.
  // Nishikawa-ss ordered beef and salmon on Sunday, all three days, fully
  // waived — exactly like any other multi-day, multi-meal, waived entry.
  const registrations = [
    reg(
      "clk",
      [
        ["meal-fri-dinner", null, 1, 0],
        ["meal-sat-dinner", null, 1, 0],
        ["meal-sun-lunch", "beef", 1, 0],
        ["meal-sun-lunch", "salmon", 1, 0],
      ],
      { id: "nishikawa-ss" }
    ),
  ];
  const summary = aggregate(registrations);
  assert.equal(item(summary, "meal-sun-lunch").headCount, 1);
  assert.equal(item(summary, "meal-sun-lunch").portionCount, 2);
  assert.equal(summary.revenueCents, 0);
});

// ── Broken down by day ──────────────────────────────────────────────────────

check("a Friday order does not appear in Saturday's numbers", () => {
  const registrations = [
    reg("clk", [
      ["meal-fri-dinner", null, 1, 4_000],
      ["meal-sat-lunch", "grilled-beef", 1, 1_000],
    ]),
  ];
  const summary = aggregate(registrations);
  const fri = summary.byDay.find((d) => d.dayId === "fri");
  const sat = summary.byDay.find((d) => d.dayId === "sat");
  const sun = summary.byDay.find((d) => d.dayId === "sun");

  assert.equal(item(fri, "meal-fri-dinner").headCount, 1);
  assert.equal(item(fri, "meal-sat-lunch").headCount, 0, "Saturday's item stays at zero on Friday");
  assert.equal(fri.headCount, 1);

  assert.equal(item(sat, "meal-sat-lunch").headCount, 1);
  assert.equal(item(sat, "meal-fri-dinner").headCount, 0);
  assert.equal(sat.headCount, 1);

  assert.equal(sun.headCount, 0, "nothing was ordered for Sunday");
});

check("every configured day is present even with nothing ordered for it", () => {
  const summary = aggregate([]);
  assert.deepEqual(summary.byDay.map((d) => d.dayId), DAYS.map((d) => d.id));
});

// ── Broken down by dojo ──────────────────────────────────────────────────────

check("a dojo's totals cover everything it ordered, across every day", () => {
  const registrations = [
    reg("clk", [
      ["meal-fri-dinner", null, 1, 4_000],
      ["meal-sun-lunch", "beef", 1, 1_800],
    ]),
  ];
  const dojo = aggregate(registrations).byDojo.find((d) => d.dojoId === "clk");
  assert.equal(item(dojo, "meal-fri-dinner").headCount, 1);
  assert.equal(item(dojo, "meal-sun-lunch").headCount, 1);
  assert.equal(dojo.headCount, 1);
});

check("dojos are sorted by label, not by id or registration order", () => {
  const registrations = [
    reg("bay", [["meal-fri-dinner", null, 1, 4_000]]), // "Bayside Kenyukai"
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]]), // "Alderbrook Kendo Club" — registered second
  ];
  const labels = aggregate(registrations).byDojo.map((d) => d.dojoLabel);
  assert.deepEqual(labels, ["Alderbrook Kendo Club", "Bayside Kenyukai"]);
});

check("a dojo with no meal orders does not appear at all", () => {
  const summary = aggregateMeals({
    registrations: [reg("clk", [["meal-fri-dinner", null, 1, 4_000]])],
    mealItems: MEAL_ITEMS,
    days: DAYS,
    dojoLabel: new Map([
      ["clk", "Alderbrook Kendo Club"],
      ["empty-dojo", "Nobody Ordered Kyokai"],
    ]),
  });
  assert.equal(summary.byDojo.length, 1);
});

check("an unknown dojo id falls back to the id itself, never to a blank label", () => {
  const summary = aggregate([reg("mystery-dojo", [["meal-fri-dinner", null, 1, 4_000]])]);
  assert.equal(summary.byDojo[0].dojoLabel, "mystery-dojo");
});

// ── Predictability: every configured item and option is always present ─────

check("an item nobody ordered still appears, at zero, not omitted", () => {
  const summary = aggregate([]);
  const satDinner = item(summary, "meal-sat-dinner");
  assert.ok(satDinner, "the item is present even with no orders");
  assert.equal(satDinner.headCount, 0);
  assert.equal(satDinner.portionCount, 0);
  assert.equal(satDinner.revenueCents, 0);
});

check("an option nobody chose still appears, at zero", () => {
  const registrations = [reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]])];
  const sunLunch = item(aggregate(registrations), "meal-sun-lunch");
  assert.equal(option(sunLunch, "chicken").headCount, 0);
  assert.equal(option(sunLunch, "salmon").headCount, 0);
});

check("items are reported in price-list order, not registration order", () => {
  const registrations = [
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]]),
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]]),
  ];
  const ids = aggregate(registrations).items.map((i) => i.priceItemId);
  assert.deepEqual(
    ids,
    MEAL_ITEMS.slice().sort((a, b) => a.order - b.order).map((i) => i.id)
  );
});

check("an item with no options carries no options array entries", () => {
  // The item-level totals are the whole answer for Friday and Saturday dinner
  // — there is nothing to break out beneath them.
  const summary = aggregate([reg("clk", [["meal-fri-dinner", null, 1, 4_000]])]);
  assert.deepEqual(item(summary, "meal-fri-dinner").options, []);
});

// ── Robustness ───────────────────────────────────────────────────────────────

check("cancelled and withdrawn registrations are not fed", () => {
  const registrations = [
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]], { status: "confirmed" }),
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]], { status: "cancelled" }),
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]], { status: "withdrawn" }),
  ];
  assert.equal(item(aggregate(registrations), "meal-fri-dinner").headCount, 1);
});

check("a meal item no longer on the price list is skipped, not a crash", () => {
  const registrations = [
    reg("clk", [
      ["meal-discontinued", null, 1, 500],
      ["meal-fri-dinner", null, 1, 4_000],
    ]),
  ];
  const summary = aggregate(registrations);
  assert.equal(item(summary, "meal-fri-dinner").headCount, 1);
  assert.equal(summary.headCount, 1, "the unknown item does not inflate the total either");
});

check("a meal answer with no matching line item costs zero rather than throwing", () => {
  const registrations = [{ id: "r-broken", dojoId: "clk", status: "confirmed", meals: [{ priceItemId: "meal-fri-dinner", quantity: 1 }], lineItems: [] }];
  const summary = aggregate(registrations);
  assert.equal(item(summary, "meal-fri-dinner").headCount, 1);
  assert.equal(summary.revenueCents, 0);
});

check("draft and awaiting-payment registrations still count — only cancelled/withdrawn do not", () => {
  const registrations = [
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]], { status: "draft" }),
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]], { status: "awaiting-payment" }),
  ];
  assert.equal(item(aggregate(registrations), "meal-fri-dinner").headCount, 2);
});

// ─────────────────────────────────────────────────────────────────────────────
// The sensei table
//
// The accounting model, not a display choice. A paper process kept each dojo's sheet as
// club members only, the guest sensei on `sensei_lunches`, and the grand total
// as both; this app kept one book, which is why its per-dojo figures ran high
// and the organizer's did not match. The assertions below are the two halves
// adding up, and the fixture is real: Clearwater Kendo Dojo's twenty-five `Sun Lunch`
// rows, already transcribed in `verify-check-in.mjs`.
// ─────────────────────────────────────────────────────────────────────────────

const rank = (grade) => ({ grade });
const YOUTH_AGE = { optionId: "12", label: "12", minYears: 12, maxYears: 12 };
const ADULT_AGE = { optionId: "18-45", label: "18–45 years old", minYears: 18, maxYears: 45 };
const OPEN_AGE = { optionId: "45plus", label: "45+ years old", minYears: 45 };

check("7 Dan and above sit at the sensei table; 6 Dan does not", () => {
  assert.equal(sitsAtSenseiTable({ rank: rank("8-dan") }), true);
  assert.equal(sitsAtSenseiTable({ rank: rank("7-dan") }), true);
  assert.equal(sitsAtSenseiTable({ rank: rank("6-dan") }), false);
  assert.equal(sitsAtSenseiTable({ rank: rank("1-kyu") }), false);
  assert.equal(sitsAtSenseiTable({}), false, "no grade is not a seat at the top table");
});

check("the override works in both directions and says which it is", () => {
  // The special guest the organizer asked for: 5 Dan, invited to teach.
  assert.deepEqual(senseiSeat({ rank: rank("5-dan"), atSenseiTable: true }), {
    at: true,
    because: "moved-in",
  });
  // A club bringing its own head sensei and sitting together.
  assert.deepEqual(senseiSeat({ rank: rank("8-dan"), atSenseiTable: false }), {
    at: false,
    because: "moved-out",
  });
  // An override that agrees with the grade reports the grade, so undoing it
  // is never described as a change of seating.
  assert.deepEqual(senseiSeat({ rank: rank("8-dan"), atSenseiTable: true }), {
    at: true,
    because: "rank",
  });
  assert.deepEqual(senseiSeat({ rank: rank("2-dan"), atSenseiTable: false }), {
    at: false,
    because: "rank",
  });
});

check("senseiSeatNote speaks only where an organizer decided something", () => {
  assert.equal(senseiSeatNote(senseiSeat({ rank: rank("8-dan") })), null);
  assert.match(
    senseiSeatNote(senseiSeat({ rank: rank("5-dan"), atSenseiTable: true })) ?? "",
    /Moved to the sensei table/
  );
  assert.match(
    senseiSeatNote(senseiSeat({ rank: rank("8-dan"), atSenseiTable: false })) ?? "",
    /Kept with their dojo/
  );
});

// ── The figure an organizer counted: 28 beef and 23 chicken ────────────────
//
// *"we had 28 beef and 23 chicken for Sat lunch"*. Both lunch sheets say
// 25 and 20, and `sensei_lunches` records Saturday as "3 Beef, 3 Chicken". The
// difference is exactly the sensei tab, which is the whole finding.

check("Saturday lunch is 25 + 3 beef and 20 + 3 chicken — the organizer's 28 and 23", () => {
  const club = [
    ...Array.from({ length: 25 }, (_, i) =>
      reg("clk", [["meal-sat-lunch", "grilled-beef", 1, 1_000]], { id: `beef${i}` })
    ),
    ...Array.from({ length: 20 }, (_, i) =>
      reg("clk", [["meal-sat-lunch", "grilled-chicken", 1, 1_000]], { id: `chicken${i}` })
    ),
  ];
  const sensei = [
    ...Array.from({ length: 3 }, (_, i) =>
      reg("clk", [["meal-sat-lunch", "grilled-beef", 1, 0]], {
        id: `sensei-beef${i}`,
        atSenseiTable: true,
      })
    ),
    ...Array.from({ length: 3 }, (_, i) =>
      reg("clk", [["meal-sat-lunch", "grilled-chicken", 1, 0]], {
        id: `sensei-chicken${i}`,
        atSenseiTable: true,
      })
    ),
  ];

  const summary = aggregate([...club, ...sensei]);
  const overall = item(summary, "meal-sat-lunch");
  const dojo = item(summary.byDojo.find((d) => d.dojoId === "clk"), "meal-sat-lunch");
  const top = item(summary.senseiTable, "meal-sat-lunch");

  assert.equal(option(dojo, "grilled-beef").portionCount, 25, "the dojo sheets' figure");
  assert.equal(option(dojo, "grilled-chicken").portionCount, 20);
  assert.equal(option(top, "grilled-beef").portionCount, 3, "sensei_lunches' figure");
  assert.equal(option(top, "grilled-chicken").portionCount, 3);
  assert.equal(option(overall, "grilled-beef").portionCount, 28, "the organizer's figure");
  assert.equal(option(overall, "grilled-chicken").portionCount, 23);
});

// ── Clearwater Kendo Dojo's Sunday block, and settled ────────────────────
//
// `Sun Lunch` rows 146–170 verbatim — the same twenty-five rows
// `verify-check-in.mjs` asserts from the door's end. Row 149 is
// "Casey Halloway (lunch @ sensei tbl)", and the block's subtotal formula reads
// `=sum(F146:F170)-1` because his salmon is counted on `sensei_lunches`.
//
// Until 2026-08-08 this app had no second list to deduct for and 31 was simply
// the right answer for the same data. It now has one, so the printed
// printed 30 is *reproduced by the model* rather than by deleting a row — and
// 30 + 1 is still 31, which is the point of the whole split.

const LNW_SUN_LUNCH = [
  ["Alcorn", 0, 0, 1],
  ["Byun", 0, 1, 0],
  ["Carman", 1, 0, 0],
  ["Halloway", 0, 0, 1],
  ["Lockhart-Ashford-Milo", 0, 0, 1],
  ["Lockhart-Ashford-Rowan", 0, 0, 2],
  ["Fukui", 1, 0, 0],
  ["Hotei", 0, 0, 0],
  ["Whitlock", 0, 1, 1],
  ["Yates", 0, 0, 1],
  ["Lontoc", 1, 0, 0],
  ["Vandermeer-Emily", 0, 0, 0],
  ["Vandermeer-Lennox", 2, 1, 1],
  ["Mori-Alissa", 1, 0, 0],
  ["Mori-Daniel", 0, 1, 0],
  ["Ochiai", 1, 1, 0],
  ["Oda", 1, 1, 1],
  ["Uemoto-Ken", 1, 1, 1],
  ["Uemoto-Lynn", 0, 0, 0],
  ["Uemoto-Takeko", 0, 0, 0],
  ["Winters-Mitsuki", 0, 1, 0],
  ["Winters-Suzuha", 0, 0, 1],
  ["Yoon", 0, 1, 0],
  ["Yozai-Mayumi", 1, 0, 0],
  ["Yozai-Miyabi", 0, 0, 1],
];

function nykRegistration([id, beef, chicken, salmon], over = {}) {
  const entries = [];
  if (beef) entries.push(["meal-sun-lunch", "beef", beef, 1_800 * beef]);
  if (chicken) entries.push(["meal-sun-lunch", "chicken", chicken, 1_800 * chicken]);
  if (salmon) entries.push(["meal-sun-lunch", "salmon", salmon, 1_800 * salmon]);
  return reg("lnw", entries, { id, name: id, ...over });
}

const LNW_LABEL = new Map([["lnw", "Clearwater Kendo Dojo"]]);
const aggregateNyk = (registrations) =>
  aggregateMeals({ registrations, mealItems: MEAL_ITEMS, days: DAYS, dojoLabel: LNW_LABEL });

check("Clearwater Kendo Dojo's twenty-five rows are 10 / 9 / 12 = 31 in total, as they always were", () => {
  const summary = aggregateNyk(LNW_SUN_LUNCH.map((row) => nykRegistration(row)));
  const sunLunch = item(summary, "meal-sun-lunch");
  assert.equal(option(sunLunch, "beef").portionCount, 10);
  assert.equal(option(sunLunch, "chicken").portionCount, 9);
  assert.equal(option(sunLunch, "salmon").portionCount, 12);
  assert.equal(sunLunch.portionCount, 31);
});

check("moving Halloway to the sensei table reproduces Lunch_Sun's printed 30, and 30 + 1 = 31", () => {
  const summary = aggregateNyk(
    LNW_SUN_LUNCH.map((row) =>
      nykRegistration(row, row[0] === "Halloway" ? { atSenseiTable: true } : {})
    )
  );

  const dojo = item(summary.byDojo.find((d) => d.dojoId === "lnw"), "meal-sun-lunch");
  assert.deepEqual(
    ["beef", "chicken", "salmon"].map((id) => option(dojo, id).portionCount),
    [10, 9, 11],
    "the dojo block, which is what the sheet prints"
  );
  assert.equal(dojo.portionCount, 30, "`=sum(F146:F170)-1`");

  const top = item(summary.senseiTable, "meal-sun-lunch");
  assert.equal(top.portionCount, 1, "the one bento on `sensei_lunches`");
  assert.equal(option(top, "salmon").portionCount, 1);

  assert.equal(item(summary, "meal-sun-lunch").portionCount, 31, "the grand total is unchanged");
});

check("the invariant: byDojo plus the sensei table is the grand total, per option", () => {
  const registrations = [
    ...LNW_SUN_LUNCH.map((row) =>
      nykRegistration(row, ["Halloway", "Oda", "Fukui"].includes(row[0]) ? { atSenseiTable: true } : {})
    ),
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]], { id: "clk-1" }),
    reg("clk", [["meal-fri-dinner", null, 2, 8_000]], { id: "clk-2", atSenseiTable: true }),
  ];
  const summary = aggregateMeals({
    registrations,
    mealItems: MEAL_ITEMS,
    days: DAYS,
    dojoLabel: new Map([...LNW_LABEL, ["clk", "Alderbrook Kendo Club"]]),
  });

  for (const overallItem of summary.items) {
    const fromDojos = summary.byDojo
      .map((d) => item(d, overallItem.priceItemId).portionCount)
      .reduce((a, b) => a + b, 0);
    const fromSensei = item(summary.senseiTable, overallItem.priceItemId).portionCount;
    assert.equal(
      fromDojos + fromSensei,
      overallItem.portionCount,
      `${overallItem.priceItemId} portions`
    );

    for (const opt of overallItem.options) {
      const dojoPortions = summary.byDojo
        .map((d) => option(item(d, overallItem.priceItemId), opt.optionId).portionCount)
        .reduce((a, b) => a + b, 0);
      const senseiPortions = option(
        item(summary.senseiTable, overallItem.priceItemId),
        opt.optionId
      ).portionCount;
      assert.equal(dojoPortions + senseiPortions, opt.portionCount, `${opt.optionId} portions`);
    }
  }

  // Head counts add up too, because nobody is in both halves.
  assert.equal(
    summary.byDojo.reduce((sum, d) => sum + d.headCount, 0) + summary.senseiTable.headCount,
    summary.headCount
  );
});

check("a dojo whose only order is a sensei's disappears from byDojo entirely", () => {
  const summary = aggregate([
    reg("clk", [["meal-fri-dinner", null, 1, 0]], { id: "only-sensei", atSenseiTable: true }),
  ]);
  assert.equal(summary.byDojo.length, 0, "there is no club block left to print");
  assert.equal(summary.senseiTable.headCount, 1);
  assert.equal(summary.headCount, 1, "and the grand total still has them");
});

check("byDay stays whole — the caterer orders for everybody", () => {
  const summary = aggregate([
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]], { id: "club" }),
    reg("clk", [["meal-sun-lunch", "beef", 1, 0]], { id: "sensei", atSenseiTable: true }),
  ]);
  const sun = summary.byDay.find((d) => d.dayId === "sun");
  assert.equal(item(sun, "meal-sun-lunch").portionCount, 2, "both bentos are still ordered");
  assert.equal(item(summary.byDojo[0], "meal-sun-lunch").portionCount, 1);
});

// ── Who ordered what ────────────────────────────────────────────────────────

check("a dojo's people are its own, and never anybody at the sensei table", () => {
  const summary = aggregate([
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]], { id: "a", name: "Zoe Adams" }),
    reg("clk", [["meal-sun-lunch", "salmon", 2, 3_600]], { id: "b", name: "Alan Brook" }),
    reg("clk", [["meal-sun-lunch", "chicken", 1, 0]], {
      id: "c",
      name: "Ōta Sensei",
      atSenseiTable: true,
    }),
  ]);
  const dojo = summary.byDojo[0];
  assert.deepEqual(dojo.people.map((p) => p.name), ["Alan Brook", "Zoe Adams"], "sorted by name");
  assert.deepEqual(summary.senseiTable.people.map((p) => p.name), ["Ōta Sensei"]);
  assert.equal(dojo.people[0].portionCount, 2, "two salmon is one person, two portions");
  assert.deepEqual(dojo.people[0].choices[0].optionLabel, "Salmon", "resolved to the price list");
});

check("the sensei list is seniors first, then by name", () => {
  const summary = aggregate([
    reg("clk", [["meal-fri-dinner", null, 1, 0]], {
      id: "s7",
      name: "Bell",
      rankValue: 7,
      atSenseiTable: true,
    }),
    reg("clk", [["meal-fri-dinner", null, 1, 0]], {
      id: "s8a",
      name: "Young",
      rankValue: 8,
      atSenseiTable: true,
    }),
    reg("clk", [["meal-fri-dinner", null, 1, 0]], {
      id: "s8b",
      name: "Abe",
      rankValue: 8,
      atSenseiTable: true,
    }),
  ]);
  assert.deepEqual(summary.senseiTable.people.map((p) => p.name), ["Abe", "Young", "Bell"]);
});

check("somebody who ordered nothing is not in anybody's list of who ordered what", () => {
  const summary = aggregate([
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]], { id: "eats", name: "Eats" }),
    reg("clk", [], { id: "does-not", name: "Does Not" }),
  ]);
  assert.deepEqual(summary.byDojo[0].people.map((p) => p.name), ["Eats"]);
});

check("the stored override is carried through so an undo can clear it", () => {
  const summary = aggregate([
    reg("clk", [["meal-fri-dinner", null, 1, 0]], {
      id: "guest",
      name: "Guest",
      atSenseiTable: true,
      seatOverride: true,
    }),
    reg("clk", [["meal-fri-dinner", null, 1, 4_000]], { id: "plain", name: "Plain" }),
  ]);
  assert.equal(summary.senseiTable.people[0].seatOverride, true);
  assert.equal("seatOverride" in summary.byDojo[0].people[0], false, "absent, not false");
});

// ── Adult against child ─────────────────────────────────────────────────────
//
// The organizer asked for Saturday dinner split adult and child. `PriceItem`
// already models it and the sample price list does not use it for that item — all
// 34 dinners went at one price — so the split is built against the mechanism
// and shows nothing until a child rate is configured, which `/admin/meals`
// says out loud rather than leaving as a silently missing row.

const YOUTH_PRICED_ITEMS = MEAL_ITEMS.map((i) =>
  i.id === "meal-sat-dinner" ? { ...i, youthAmountCents: 2_500, youthMaxAge: 15 } : i
);
const aggregateYouthPriced = (registrations) =>
  aggregateMeals({ registrations, mealItems: YOUTH_PRICED_ITEMS, days: DAYS, dojoLabel: DOJO_LABEL });

check("byAge is null for an item with no child rate, rather than a column of noughts", () => {
  const summary = aggregate([reg("clk", [["meal-sat-dinner", null, 1, 4_000]])]);
  assert.equal(item(summary, "meal-sat-dinner").byAge, null);
  assert.equal(item(summary, "meal-sun-lunch").byAge, null);
});

check("an item with a child rate splits adult against child by age", () => {
  const summary = aggregateYouthPriced([
    reg("clk", [["meal-sat-dinner", null, 1, 2_500]], { id: "child", age: YOUTH_AGE }),
    reg("clk", [["meal-sat-dinner", null, 1, 4_000]], { id: "adult", age: ADULT_AGE }),
    reg("clk", [["meal-sat-dinner", null, 2, 8_000]], { id: "pair", age: ADULT_AGE }),
  ]);
  const dinner = item(summary, "meal-sat-dinner");
  assert.equal(dinner.byAge.youthMaxAge, 15);
  assert.equal(dinner.byAge.youthHeadCount, 1);
  assert.equal(dinner.byAge.youthPortionCount, 1);
  assert.equal(dinner.byAge.adultHeadCount, 2);
  assert.equal(dinner.byAge.adultPortionCount, 3, "portions, not people");
});

check("an open-ended or missing age counts as an adult, the same line the money draws", () => {
  // `qualifiesForYouthPrice` refuses to assume a straddling band is a child,
  // because quietly undercharging is a reconciliation problem on the day. A
  // catering count that disagreed with that would describe the same person two
  // ways on two screens.
  const summary = aggregateYouthPriced([
    reg("clk", [["meal-sat-dinner", null, 1, 4_000]], { id: "open", age: OPEN_AGE }),
    reg("clk", [["meal-sat-dinner", null, 1, 4_000]], { id: "unknown" }),
  ]);
  const dinner = item(summary, "meal-sat-dinner");
  assert.equal(dinner.byAge.adultHeadCount, 2);
  assert.equal(dinner.byAge.youthHeadCount, 0);
});

check("the age split survives the day breakdown", () => {
  const summary = aggregateYouthPriced([
    reg("clk", [["meal-sat-dinner", null, 1, 2_500]], { id: "child", age: YOUTH_AGE }),
    reg("clk", [["meal-sat-dinner", null, 1, 4_000]], { id: "adult", age: ADULT_AGE }),
  ]);
  const sat = summary.byDay.find((d) => d.dayId === "sat");
  assert.equal(item(sat, "meal-sat-dinner").byAge.youthPortionCount, 1);
  assert.equal(item(sat, "meal-sat-dinner").byAge.adultPortionCount, 1);
});

// ── A choice the price list no longer has ───────────────────────────────────

check("a selection whose option id is not on the price list is reported, not absorbed", () => {
  // Found against stored registrations: every stored Saturday-lunch selection
  // reads `grilled-beef` / `grilled-chicken` while that year's price item was
  // later edited to `beef` / `chicken`. The item total stayed right and every
  // option under it read zero — a screen quietly saying nobody chose anything.
  const registrations = [
    reg("clk", [["meal-sun-lunch", "grilled-beef", 2, 3_600]], { id: "stale" }),
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]], { id: "current" }),
  ];
  const sunLunchItem = item(aggregate(registrations), "meal-sun-lunch");

  assert.equal(sunLunchItem.portionCount, 3, "the item total is still right");
  assert.equal(option(sunLunchItem, "beef").portionCount, 1, "only the matching one is bucketed");
  assert.deepEqual(sunLunchItem.unmatchedOptions, [{ optionId: "grilled-beef", portionCount: 2 }]);
});

check("nothing unmatched is the normal case, and it is an empty array not a null", () => {
  const summary = aggregate([reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]])]);
  assert.deepEqual(item(summary, "meal-sun-lunch").unmatchedOptions, []);
  assert.deepEqual(item(summary, "meal-fri-dinner").unmatchedOptions, []);
});

// ── Reading a summary the way the screens do ────────────────────────────────

check("itemsOnDay, choicesOnDay and hasOrdersOnDay agree with the day buckets", () => {
  const summary = aggregate([
    reg(
      "clk",
      [
        ["meal-fri-dinner", null, 1, 4_000],
        ["meal-sun-lunch", "beef", 1, 1_800],
      ],
      { id: "p", name: "Person" }
    ),
  ]);

  assert.deepEqual(
    itemsOnDay(summary, "fri").map((i) => i.priceItemId),
    ["meal-fri-dinner"]
  );
  assert.equal(hasOrdersOnDay(summary, "fri"), true);
  assert.equal(hasOrdersOnDay(summary, "sat"), false, "Saturday's items exist and are all zero");

  const person = summary.byDojo[0].people[0];
  assert.deepEqual(choicesOnDay(person, "sun").map((c) => c.optionId), ["beef"]);
  assert.equal(choicesOnDay(person, "sat").length, 0);
});

// ── The catering recap and the sensei table, 2026-08-24 ─────────────────────
//
// Three requests, one predicate. The recap prints a choice item as its option
// counts alone and a no-choice item as a head count; the sensei table shows
// only choice items; the printed sheet is one page per item rather than per
// day. All three ask "does anybody have to pick something?" and all three read
// it off the price list, never off the word "lunch".

check("itemsWithChoices is the two lunches, and it is derived not named", () => {
  const summary = aggregate([
    reg("clk", [
      ["meal-fri-dinner", null, 1, 4_000],
      ["meal-sat-lunch", "grilled-beef", 1, 1_000],
      ["meal-sat-dinner", null, 1, 4_000],
      ["meal-sun-lunch", "salmon", 1, 1_800],
    ]),
  ]);

  assert.deepEqual(
    itemsWithChoices(summary).map((i) => i.priceItemId),
    ["meal-sat-lunch", "meal-sun-lunch"],
    "Friday and Saturday dinner have no options, so nothing to plate differently"
  );
  // The dinners are still counted. Dropping them from one screen must not drop
  // them from the totals a caterer orders against.
  assert.equal(itemTotal(summary, "meal-sat-dinner").portionCount, 1);
  assert.equal(itemTotal(summary, "meal-fri-dinner").portionCount, 1);
});

check("itemsWithChoices follows the price list, not the meal's name", () => {
  const withChoosableDinner = MEAL_ITEMS.map((item) =>
    item.id === "meal-sat-dinner"
      ? {
          ...item,
          options: [
            { id: "banquet-beef", label: "Beef", surchargeCents: 0 },
            { id: "banquet-veg", label: "Vegetarian", surchargeCents: 0 },
          ],
        }
      : item
  );
  const summary = aggregateMeals({
    registrations: [reg("clk", [["meal-sat-dinner", "banquet-veg", 1, 4_000]])],
    mealItems: withChoosableDinner,
    days: DAYS,
    dojoLabel: DOJO_LABEL,
  });

  assert.ok(
    itemsWithChoices(summary).some((i) => i.priceItemId === "meal-sat-dinner"),
    "a dinner that gains a choice must appear without an edit to lib/meals.ts"
  );
});

check("itemTotal and hasOrdersOfItem: configured-and-zero is not the same as absent", () => {
  const summary = aggregate([reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]])]);

  assert.equal(hasOrdersOfItem(summary, "meal-sun-lunch"), true);
  assert.equal(hasOrdersOfItem(summary, "meal-fri-dinner"), false);
  assert.equal(itemTotal(summary, "meal-fri-dinner").portionCount, 0, "configured, nobody ordered");
  assert.equal(itemTotal(summary, "meal-nonexistent"), undefined, "not on the price list at all");
});

check("choiceForItem finds a person's dish, and says nothing where they ordered none", () => {
  const summary = aggregate([
    reg("clk", [["meal-sun-lunch", "salmon", 2, 3_600]], { id: "p", name: "Person", rankValue: 7 }),
  ]);
  const person = summary.byDojo[0].people[0];

  assert.equal(choiceForItem(person, "meal-sun-lunch").optionLabel, "Salmon");
  assert.equal(choiceForItem(person, "meal-sun-lunch").quantity, 2);
  assert.equal(choiceForItem(person, "meal-sat-lunch"), undefined);
});

check("a meal the price list offers one choice prints a blank dish column, keeping a count over one", () => {
  const set = { priceItemId: "x", itemLabel: "Lunch", optionId: "set", optionLabel: "Onigiri set", dayIds: [] };
  const item = (options, unmatchedOptions = []) => ({ options, unmatchedOptions });
  const one = item([{ optionId: "set", label: "Onigiri set", portionCount: 3 }]);
  assert.equal(rowDishWords({ ...set, quantity: 1 }, one), "");
  assert.equal(rowDishWords({ ...set, quantity: 2 }, one), "2×");
  // Two choices on the list: the row names its dish, even if everybody took the same.
  const two = item([
    { optionId: "set", label: "Onigiri set", portionCount: 3 },
    { optionId: "veg", label: "Vegetarian", portionCount: 0 },
  ]);
  assert.equal(rowDishWords({ ...set, quantity: 1 }, two), "Onigiri set");
  assert.equal(rowDishWords({ ...set, quantity: 2 }, two), "2× Onigiri set");
  // An order against a choice since taken off the list is not the one choice.
  const stale = item([{ optionId: "set", label: "Onigiri set", portionCount: 3 }], [{ optionId: "old", portionCount: 1 }]);
  assert.equal(rowDishWords({ ...set, quantity: 1 }, stale), "Onigiri set");
  // No choice at all: the count alone, as before.
  assert.equal(rowDishWords({ priceItemId: "x", itemLabel: "Dinner", quantity: 2, dayIds: [] }, item([])), "2×");
  const sheet = readFileSync("src/app/print/meals/page.tsx", "utf8");
  assert.match(sheet, /\{rowDishWords\(choice!, item\)\}/, "the printed sheet's dish cell");
});

check("the printed sheet's blocks share fixed columns, so the dish column lines up down the page", () => {
  const src = readFileSync("src/app/print/meals/page.tsx", "utf8");
  assert.match(src, /<table className="w-full table-fixed /, "a block's table is fixed-layout");
  assert.match(src, /<colgroup>/);
  assert.match(src, /<col style=\{\{ width: `\$\{widths\.dish\}%` \}\} \/>/, "every block has the dish column");
  const m = src.match(/const COLUMN = \{ number: (\d+), box: (\d+), name: (\d+), dojo: (\d+), dish: (\d+) \} as const;/);
  assert.ok(m, "the shared widths");
  const [number, box, name, dojo, dish] = m.slice(1).map(Number);
  // The sensei block has every column; a dojo block gives the number's and the
  // dojo's room to the name. Both fill the width, so the dish starts in one place.
  assert.equal(number + box + name + dojo + dish, 100);
  assert.match(
    src,
    /const name = COLUMN\.name \+ \(numbered \? 0 : COLUMN\.number\) \+ \(showDojo \? 0 : COLUMN\.dojo\);/,
  );
  assert.doesNotMatch(src, /whitespace-nowrap/, "a long name wraps in its column rather than running into the next");
});

// ── The seating order ───────────────────────────────────────────────────────
//
// Seniority is the default and only the default. What is asserted here is the
// half that is easy to get wrong: absent means "not placed", which sorts to the
// bottom, and not "seat zero".

const senseiOf = (registrations) => aggregate(registrations).senseiTable.people.map((p) => p.name);

check("the sensei table is in grade order until somebody arranges it", () => {
  const lunch = [["meal-sun-lunch", "beef", 1, 1_800]];
  assert.deepEqual(
    senseiOf([
      reg("clk", lunch, { id: "a", name: "Seven", rankValue: 7, atSenseiTable: true }),
      reg("clk", lunch, { id: "b", name: "Nine", rankValue: 9, atSenseiTable: true }),
      reg("clk", lunch, { id: "c", name: "Eight", rankValue: 8, atSenseiTable: true }),
    ]),
    ["Nine", "Eight", "Seven"]
  );
});

check("an arrangement overrides the grade, and absent sorts last rather than first", () => {
  const lunch = [["meal-sun-lunch", "beef", 1, 1_800]];
  assert.deepEqual(
    senseiOf([
      // The 8 Dan is placed at the top seat and the 9 Dan below them, which is
      // the whole point of the field — and the unplaced 10 Dan goes to the
      // bottom, waiting to be seated, rather than silently taking seat one.
      reg("clk", lunch, { id: "a", name: "Placed second", rankValue: 9, atSenseiTable: true, senseiOrder: 1 }),
      reg("clk", lunch, { id: "b", name: "Unplaced", rankValue: 10, atSenseiTable: true }),
      reg("clk", lunch, { id: "c", name: "Placed first", rankValue: 8, atSenseiTable: true, senseiOrder: 0 }),
    ]),
    ["Placed first", "Placed second", "Unplaced"]
  );
});

check("seat zero is a seat, not a missing value", () => {
  const people = [
    { registrationId: "a", name: "Late arrival", rankValue: 9 },
    { registrationId: "b", name: "Top seat", rankValue: 5, senseiOrder: 0 },
  ];
  assert.deepEqual(
    orderedSenseiPeople(people).map((p) => p.name),
    ["Top seat", "Late arrival"],
    "0 is falsy, and reading it as unplaced would put a 5 Dan below a 9 Dan"
  );
});

check("two unplaced people of the same grade sort by name, so the list is stable", () => {
  const people = [
    { registrationId: "a", name: "Yamada", rankValue: 7 },
    { registrationId: "b", name: "Abe", rankValue: 7 },
  ];
  assert.deepEqual(orderedSenseiPeople(people).map((p) => p.name), ["Abe", "Yamada"]);
  assert.deepEqual(
    orderedSenseiPeople([...people].reverse()).map((p) => p.name),
    ["Abe", "Yamada"]
  );
});

check("orderedSenseiPeople does not mutate what it is given", () => {
  const people = [
    { registrationId: "a", name: "Second", senseiOrder: 1 },
    { registrationId: "b", name: "First", senseiOrder: 0 },
  ];
  orderedSenseiPeople(people);
  assert.deepEqual(people.map((p) => p.name), ["Second", "First"]);
});

check("a seat number survives being moved to a dojo and back", () => {
  // `setSenseiTable` writes `atSenseiTable` and nothing else, so the seat is
  // still on the record while they are counted with their club — which is why
  // `MealPersonOrder` carries it for everybody and not only for the sensei.
  const summary = aggregate([
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]], {
      id: "a",
      name: "Moved out",
      rankValue: 9,
      senseiOrder: 3,
    }),
  ]);
  assert.equal(summary.senseiTable.people.length, 0);
  assert.equal(summary.byDojo[0].people[0].senseiOrder, 3);
});

// ── Dish colour, and the day filter's effect on seating ─────────────────────
//
// `optionIndex` is the key `dishClass` colours by, and it is asserted here
// rather than only in a component because three screens now share it: the
// caterer's recap, the sensei table and the by-dojo list. The property that
// matters is that the same choice gets the same index everywhere, and that the
// two states which have no colour are both reported as -1 rather than as 0 —
// index 0 is a real dish.

check("optionIndex is the choice's position on the price list, and -1 is not 0", () => {
  const summary = aggregate([
    reg("clk", [
      ["meal-sun-lunch", "salmon", 1, 1_800],
      ["meal-fri-dinner", null, 1, 4_000],
    ]),
  ]);
  const sunLunch = item(summary, "meal-sun-lunch");

  // The seed lists chicken, beef, salmon in that order, and the colour follows
  // the list rather than the word — reordering them in Prices recolours them.
  assert.equal(optionIndex(sunLunch, "chicken"), 0);
  assert.equal(optionIndex(sunLunch, "beef"), 1);
  assert.equal(optionIndex(sunLunch, "salmon"), 2);

  assert.equal(optionIndex(sunLunch, "pork"), -1, "a choice the price list has never had");
  assert.equal(optionIndex(sunLunch, undefined), -1, "a meal ordered with no choice at all");
  assert.equal(
    optionIndex(item(summary, "meal-fri-dinner"), undefined),
    -1,
    "an item with no options has no coloured position"
  );
});

check("the same choice colours the same on every screen, because there is one index", () => {
  const summary = aggregate([
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]], {
      id: "a",
      name: "Sensei",
      rankValue: 9,
      atSenseiTable: true,
    }),
    reg("clk", [["meal-sun-lunch", "beef", 1, 1_800]], { id: "b", name: "Member" }),
  ]);

  // The overall recap, the sensei bucket and the dojo bucket each carry their
  // own copy of the item — every bucket is built from the same price list, so
  // "beef" must sit at the same index in all three or one card colours it
  // differently from the card above it.
  const seen = [
    optionIndex(item(summary, "meal-sun-lunch"), "beef"),
    optionIndex(itemTotal(summary.senseiTable, "meal-sun-lunch"), "beef"),
    optionIndex(itemTotal(summary.byDojo[0], "meal-sun-lunch"), "beef"),
  ];
  assert.deepEqual(seen, [1, 1, 1]);
});

check("filtering the sensei table to one day does not change who is seated where", () => {
  // The screen filters *rows* and reorders against the *whole* list, so an
  // arrangement made while looking at Saturday must not renumber anybody who
  // only eats on Sunday. This asserts the data the screen filters from: the
  // stored order is one order for the weekend, and `choicesOnDay` is what
  // decides who appears under a chip.
  const sat = [["meal-sat-lunch", "grilled-beef", 1, 1_000]];
  const sun = [["meal-sun-lunch", "salmon", 1, 1_800]];
  const both = [...sat, ...sun];
  const summary = aggregate([
    reg("clk", sun, { id: "a", name: "Sunday only", atSenseiTable: true, senseiOrder: 0 }),
    reg("clk", both, { id: "b", name: "Both days", atSenseiTable: true, senseiOrder: 1 }),
    reg("clk", sat, { id: "c", name: "Saturday only", atSenseiTable: true, senseiOrder: 2 }),
  ]);

  const seated = orderedSenseiPeople(summary.senseiTable.people);
  assert.deepEqual(seated.map((p) => p.name), ["Sunday only", "Both days", "Saturday only"]);

  const onSat = seated.filter((p) => choicesOnDay(p, "sat").length > 0).map((p) => p.name);
  const onSun = seated.filter((p) => choicesOnDay(p, "sun").length > 0).map((p) => p.name);
  // Saturday's table is two people and they keep their relative order — the
  // person seated between them is eating elsewhere that day, which is why the
  // filtered view renumbers 1..N rather than showing a gap.
  assert.deepEqual(onSat, ["Both days", "Saturday only"]);
  assert.deepEqual(onSun, ["Sunday only", "Both days"]);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-meals: ${passed} checks passed`);
