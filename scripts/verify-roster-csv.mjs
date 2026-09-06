/**
 * Checks reading a club's spreadsheet into the roster portal.
 *
 *   npm run verify:roster-csv
 *
 * The dangerous direction here is **quietly getting something almost right**. A
 * file that fails to parse is obvious within a second; a file that parses with
 * every 5 Dan silently recorded as ungraded is discovered at the draw, when the
 * brackets are wrong and nobody knows why. So the bulk of what follows asserts
 * that unreadable things stay unread and say so, rather than becoming a default
 * that happens to be a valid value.
 */
import assert from "node:assert/strict";

import {
  COMMENT_PREFIX,
  guessMapping,
  parseCsv,
  parseRank,
  readRoster,
  rosterTemplate,
  rowsNeedingAttention,
  splitName,
  unreadableGrades,
} from "@/lib/roster-csv";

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

const VOCAB = {
  ageOptions: [
    { id: "adult", label: "18 and over" },
    { id: "youth", label: "17 and under" },
  ],
  days: [
    { id: "sat", label: "Saturday — Seminar" },
    { id: "sun", label: "Sunday — Tournament" },
  ],
  meals: [
    {
      priceItemId: "sat-lunch",
      label: "Saturday lunch",
      options: [
        { id: "bento", label: "Bento" },
        { id: "veg", label: "Vegetarian" },
      ],
    },
    { priceItemId: "sun-dinner", label: "Sunday dinner", options: [] },
  ],
  divisions: [
    { id: "div-mens", name: "Men's 3 Dan+" },
    { id: "div-teams", name: "Men's Teams" },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// The file
// ─────────────────────────────────────────────────────────────────────────────

check("quoted fields may hold commas, quotes and newlines", () => {
  const rows = parseCsv('a,"b,c","d""e","f\ng"\n');
  assert.deepEqual(rows, [["a", "b,c", 'd"e', "f\ng"]]);
});

check("both line endings are one break", () => {
  assert.deepEqual(parseCsv("a,b\r\nc,d\r\n"), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseCsv("a,b\nc,d\n"), [["a", "b"], ["c", "d"]]);
});

check("a trailing newline is not an extra person", () => {
  assert.equal(parseCsv("Name\nKenji Oda\n").length, 2);
});

check("a row of empty cells is dropped", () => {
  // Spreadsheets export these constantly and none of them is a person.
  assert.equal(parseCsv("Name\nKenji Oda\n,,,\n\n").length, 2);
});

check("Excel's byte-order mark does not become part of the first header", () => {
  // Otherwise the mapper cannot match a column the rep can plainly see.
  const rows = parseCsv("﻿Name,Rank\nKenji Oda,3 dan\n");
  assert.equal(rows[0][0], "Name");
});

// ─────────────────────────────────────────────────────────────────────────────
// Ranks — where refusing to guess matters most
// ─────────────────────────────────────────────────────────────────────────────

check("the ordinary spellings all read", () => {
  for (const text of ["3 dan", "3dan", "3-dan", "3 Dan", "sandan", "san dan", "3D", "3 d"]) {
    assert.deepEqual(parseRank(text), { grade: "3-dan" }, `failed on "${text}"`);
  }
});

check("kyu grades read, including the joined Japanese forms", () => {
  assert.deepEqual(parseRank("1 kyu"), { grade: "1-kyu" });
  assert.deepEqual(parseRank("ikkyu"), { grade: "1-kyu" });
  assert.deepEqual(parseRank("sankyu"), { grade: "3-kyu" });
});

check("a shogo title is kept and does not stop the grade reading", () => {
  assert.deepEqual(parseRank("Kyoshi 7 Dan"), { grade: "7-dan", title: "Kyoshi" });
  assert.deepEqual(parseRank("renshi 6-dan"), { grade: "6-dan", title: "Renshi" });
});

check("mudansha is read as mudansha", () => {
  for (const text of ["mudansha", "none", "no rank", "ungraded"]) {
    assert.deepEqual(parseRank(text), { grade: "none" }, `failed on "${text}"`);
  }
});

check("an unreadable grade is null, never a default", () => {
  // The whole point. A 5 Dan silently recorded as mudansha seeds last and is
  // discovered at the draw, when the bracket is wrong and nobody knows why.
  for (const text of ["black belt", "senior", "advanced", "??", "9 dan", "7 kyu"]) {
    assert.equal(parseRank(text), null, `"${text}" was given a grade`);
  }
});

check("a blank cell is null rather than mudansha", () => {
  // "They left it blank" and "they are ungraded" are different facts, and the
  // file cannot tell them apart.
  assert.equal(parseRank(""), null);
  assert.equal(parseRank("   "), null);
  assert.equal(parseRank(undefined), null);
});

check("a title on its own is not a grade", () => {
  assert.equal(parseRank("Kyoshi"), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// Names
// ─────────────────────────────────────────────────────────────────────────────

check("a surname may be more than one word, and is never cut down", () => {
  // Everything after the first token is the surname. A hyphenated name is one
  // token and so is safe by construction; a particled one is several, and the
  // naive split would take only the last of them.
  assert.deepEqual(splitName("Kenji Oda"), { firstName: "Kenji", lastName: "Oda" });
  assert.deepEqual(splitName("Kenji van der Oda"), {
    firstName: "Kenji",
    lastName: "van der Oda",
  });
});

check("the cost of that rule is a two-word given name, and the comma is its escape", () => {
  // "Aya Yuki Oda" reads as Aya / Yuki Oda. That is the deliberate trade: a
  // surname wrongly cut in half is a wrong name on a bracket sheet, whereas
  // this is a given name a rep can see and fix on the card in front of them.
  // "Oda, Aya Yuki" is exact and always available.
  assert.deepEqual(splitName("Aya Yuki Oda"), { firstName: "Aya", lastName: "Yuki Oda" });
  assert.deepEqual(splitName("Oda, Aya Yuki"), { firstName: "Aya Yuki", lastName: "Oda" });
});

check('"Surname, Given" is read the other way round', () => {
  assert.deepEqual(splitName("Oda, Kenji"), { firstName: "Kenji", lastName: "Oda" });
});

check("one word is a given name, not a surname", () => {
  assert.deepEqual(splitName("Kenji"), { firstName: "Kenji", lastName: "" });
});

// ─────────────────────────────────────────────────────────────────────────────
// Guessing the columns
// ─────────────────────────────────────────────────────────────────────────────

check("the ordinary headers are recognised", () => {
  const header = ["First name", "Last Name", "Grade", "Age group", "Days"];
  assert.deepEqual(guessMapping(header, VOCAB), {
    0: "firstName",
    1: "lastName",
    2: "rank",
    3: "age",
    4: "days",
  });
});

check("a meal column matches on the item's own label", () => {
  // So a file exported from last year's roster lines up without being told to.
  const mapping = guessMapping(["Name", "Saturday lunch"], VOCAB);
  assert.equal(mapping[1], "meal:sat-lunch");
});

check("an unrecognised column is ignored rather than refused", () => {
  const mapping = guessMapping(["Name", "Membership number"], VOCAB);
  assert.equal(mapping[0], "fullName");
  assert.equal(mapping[1], undefined);
});

check("there is no dojo column to map, ever", () => {
  // `createDojoEntry` stamps the dojo from the session. A column here would be
  // an invitation to enter another club's people by editing a spreadsheet.
  const mapping = guessMapping(["Name", "Dojo", "Club"], VOCAB);
  assert.deepEqual(Object.values(mapping), ["fullName"]);
});

// ─────────────────────────────────────────────────────────────────────────────
// Reading the rows
// ─────────────────────────────────────────────────────────────────────────────

const read = (text, header) => {
  const rows = parseCsv(text);
  return readRoster(rows, guessMapping(header ?? rows[0], VOCAB), VOCAB);
};

check("an ordinary file reads cleanly", () => {
  const result = read(
    "Name,Grade,Age group,Days,Saturday lunch\n" +
      'Kenji Oda,3 dan,18 and over,"sat,sun",Bento\n'
  );
  assert.deepEqual(result.problems, []);
  assert.equal(result.people.length, 1);
  const p = result.people[0];
  assert.equal(p.firstName, "Kenji");
  assert.equal(p.lastName, "Oda");
  assert.equal(p.rankGrade, "3-dan");
  assert.equal(p.ageOptionId, "adult");
  assert.deepEqual(p.dayIds, ["sat", "sun"]);
  assert.deepEqual(p.meals, [{ priceItemId: "sat-lunch", optionId: "bento", quantity: 1 }]);
  assert.deepEqual(p.problems, []);
});

check("a row with an unreadable grade still arrives, carrying the reason", () => {
  // A file refused at the door tells the rep nothing about which of their
  // thirty rows was wrong.
  const result = read("Name,Grade\nKenji Oda,black belt\n");
  assert.equal(result.people.length, 1);
  assert.equal(result.people[0].rankGrade, undefined);
  assert.match(result.people[0].problems[0], /not a grade/);
  assert.deepEqual(unreadableGrades(result.people), ["black belt"]);
});

check("days, ages and divisions that do not exist are named", () => {
  const result = read(
    "Name,Age group,Days,Division\nKenji Oda,Grown up,Monday,purple belt\n"
  );
  const problems = result.people[0].problems.join(" ");
  assert.match(problems, /Grown up/);
  assert.match(problems, /Monday/);
  assert.match(problems, /purple belt/);
});

check("a tick orders an item that has no choices", () => {
  const result = read("Name,Sunday dinner\nKenji Oda,yes\n");
  assert.deepEqual(result.people[0].meals, [{ priceItemId: "sun-dinner", quantity: 1 }]);
});

check("a tick against an item that needs a choice is a problem, not a guess", () => {
  const result = read("Name,Saturday lunch\nKenji Oda,yes\n");
  assert.deepEqual(result.people[0].meals, []);
  assert.match(result.people[0].problems[0], /needs a choice/);
});

check("an empty meal cell orders nothing and complains about nothing", () => {
  const result = read("Name,Saturday lunch\nKenji Oda,\n");
  assert.deepEqual(result.people[0].meals, []);
  assert.deepEqual(result.people[0].problems, []);
});

check("a file with no name column is refused as a file", () => {
  const result = read("Grade,Days\n3 dan,sat\n");
  assert.match(result.problems.join(" "), /no name column/i);
});

check("a row with no name in it says so", () => {
  const result = read("Name,Grade\n,3 dan\n");
  assert.match(result.people[0].problems.join(" "), /no name/i);
});

check("rows needing attention are countable for the screen", () => {
  const result = read("Name,Grade\nKenji Oda,3 dan\nAya Oda,black belt\nYuki Oda,2 kyu\n");
  assert.equal(result.people.length, 3);
  assert.equal(rowsNeedingAttention(result.people), 1);
});

check("nothing it returns carries a dojo or a waiver", () => {
  // The two absences that keep this a typing-saver rather than a second entry
  // path. If either ever appears here, that has stopped being true.
  const result = read("Name,Grade\nKenji Oda,3 dan\n");
  const keys = Object.keys(result.people[0]);
  assert.ok(!keys.some((k) => /dojo/i.test(k)), `dojo leaked in: ${keys.join(", ")}`);
  assert.ok(!keys.some((k) => /waiver|signature|signed/i.test(k)));
});

// ─────────────────────────────────────────────────────────────────────────────
// Comment rows, and the template that needs them
// ─────────────────────────────────────────────────────────────────────────────

check("a commented row is not a person", () => {
  const rows = parseCsv(
    ["Name,Grade", "# Example — delete me,3 dan", "Kenji Oda,3 dan", ""].join("\n")
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], "Kenji Oda");
});

check("a template left uncleaned enters nobody", () => {
  // The hazard the comment prefix exists for. A template carrying worked
  // examples is worth far more than a bare header row, but only if forgetting
  // to delete them cannot enter a competitor called "Example".
  const template = rosterTemplate(VOCAB, "Springfield Taikai");
  const result = readRoster(parseCsv(template), guessMapping(parseCsv(template)[0], VOCAB), VOCAB);
  assert.deepEqual(result.people, [], "the template's own rows arrived as people");
});

check("the template's header is one the guesser recognises", () => {
  // A template whose columns the importer then fails to map would be worse
  // than none: it would look official and produce nothing.
  const rows = parseCsv(rosterTemplate(VOCAB, "Springfield Taikai"));
  const mapping = guessMapping(rows[0], VOCAB);
  const mapped = Object.values(mapping);
  for (const field of ["firstName", "lastName", "rank", "age", "days"]) {
    assert.ok(mapped.includes(field), `the template's ${field} column is not recognised`);
  }
  for (const meal of VOCAB.meals) {
    assert.ok(mapped.includes(`meal:${meal.priceItemId}`), `${meal.label} is not recognised`);
  }
});

check("the template is written from the event's own vocabulary", () => {
  // The failure this exists for: a file saying "18 and over" against an event
  // whose ages are individual years flags every single row, and no amount of
  // forgiving matching can fix it.
  const template = rosterTemplate(VOCAB, "Springfield Taikai");
  assert.ok(template.includes("Saturday lunch"), "the event's own meal is not named");
  assert.ok(template.includes("Bento"), "the meal's own options are not named");
  assert.ok(template.includes("Men's 3 Dan+"), "the event's own divisions are not named");
  assert.ok(template.includes("sat"), "the event's own day ids are not named");
  assert.ok(template.includes("Springfield Taikai"), "the event is not named");
});

check("the template says how a grade should be written", () => {
  const template = rosterTemplate(VOCAB, "Springfield Taikai");
  assert.ok(/3 dan/.test(template));
  assert.ok(/ikkyu/.test(template));
  assert.ok(/mudansha/.test(template));
});

check("every guidance line is a comment, so none of it can become a person", () => {
  const lines = rosterTemplate(VOCAB, "Springfield Taikai").trim().split(/\r?\n/);
  for (const line of lines.slice(1)) {
    assert.ok(line.startsWith(COMMENT_PREFIX), `template line is not a comment: ${line}`);
  }
});

check("the template carries the columns the event actually requires", () => {
  // The gap this closes: a template without an email or address column produced
  // a file that could never make a complete entry, so every imported card
  // arrived needing fields the file had nowhere to put. A template that cannot
  // be filled in correctly is worse than none, because it looks official.
  const header = parseCsv(rosterTemplate(VOCAB, "Springfield Taikai", { address: true, phone: true }))[0];
  for (const column of ["Email", "Phone", "Street", "City", "State", "Postal code"]) {
    assert.ok(header.includes(column), `the template has no ${column} column`);
  }
});

check("and drops the ones it does not, so nobody fills in what is not wanted", () => {
  const header = parseCsv(
    rosterTemplate(VOCAB, "Springfield Taikai", { address: false, phone: false })
  )[0];
  assert.ok(header.includes("Email"), "email is never optional — an entry cannot exist without one");
  for (const column of ["Phone", "Street", "City", "State", "Postal code"]) {
    assert.ok(!header.includes(column), `${column} is offered on an event that does not collect it`);
  }
});

check("every column the template offers is one the guesser maps", () => {
  // Otherwise the template teaches a spelling the importer then ignores.
  const rows = parseCsv(rosterTemplate(VOCAB, "Springfield Taikai", { address: true, phone: true }));
  const mapping = guessMapping(rows[0], VOCAB);
  const unmapped = rows[0].filter((_, i) => mapping[i] === undefined);
  assert.deepEqual(unmapped, [], `template columns the importer ignores: ${unmapped.join(", ")}`);
});

check("the example row invents nothing it cannot be sure of", () => {
  /*
   * The example teaches the *format*. Filling every column produced rows that
   * were internally incoherent — a meal on a day the row does not attend, which
   * the server refuses, and a division unrelated to the age beside it. An
   * example that cannot be submitted teaches the shape and then fails, and the
   * reader cannot tell which half was wrong.
   */
  const rows = parseCsv(
    rosterTemplate(VOCAB, "Springfield Taikai", { address: true, phone: true }).replace(
      /^# (Kenji)/m,
      "$1"
    )
  );
  const header = rows[0];
  const example = rows.find((r) => r[0] === "Kenji");
  assert.ok(example, "the example row could not be uncommented");

  const valueFor = (name) => example[header.indexOf(name)];
  for (const meal of VOCAB.meals) {
    assert.equal(valueFor(meal.label), "", `the example orders ${meal.label}`);
  }
  assert.equal(valueFor("Individual division"), "", "the example picks a division");
  // But it does fill in what is unambiguous, or it teaches nothing at all.
  assert.ok(valueFor("Grade"), "the example has no grade");
  assert.ok(valueFor("Email"), "the example has no email");
  assert.ok(valueFor("Days"), "the example has no days");
});

check("the template still has no dojo column", () => {
  const header = parseCsv(rosterTemplate(VOCAB, "Springfield Taikai"))[0];
  assert.ok(!header.some((h) => /dojo|club/i.test(h)));
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-roster-csv: ${passed} checks passed`);
