/**
 * Checks a tournament read from a workbook, drawn, and written back.
 *
 *   npm run verify:workbook
 *
 * Pure — no file, no server. The reader is held to the same rule as the
 * roster import: an unreadable thing stays unread and says so, and is never
 * quietly replaced by a valid value. The draw is held to the program: a
 * workbook transcribed from the sample program's printed sheets, split letters
 * and line numbers and all, has to reproduce the matches the program printed,
 * through the reader rather than around it.
 */
import assert from "node:assert/strict";

import {
  DIVISION_COLUMNS,
  DIVISION_HEADER,
  ENTRANT_COLUMNS,
  ENTRANT_HEADER,
  MATCHES_HEADER,
  OUTPUT_SHEETS,
  SHEETS,
  TEAM_COLUMNS,
  TEAM_HEADER,
  drawSheets,
  drawWorkbook,
  formatSummary,
  headerKey,
  integer,
  readWorkbook,
  sampleSheets,
  serialToDate,
  templateSheets,
  text,
  yesNo,
} from "@/lib/workbook";
import { RANK_VALUE } from "@/types";

// The transcribed sample program. One import to change on a fork whose sample
// file is named differently.
import { PRINTED_SAMPLE as PRINTED } from "./data/printed-sample.mjs";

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

const NOW = "2026-01-01T00:00:00.000Z";

/** A workbook from sheet rows, the way `templateSheets()` and the file wrapper both hand one over. */
const sheetsOf = (list) => Object.fromEntries(list.map((s) => [s.name, s.rows]));

const event = [
  ["Name", "Test"],
  ["Year", "2026"],
  ["Courts", "A, B, C, D"],
];
const divisionsWith = (...rows) => [DIVISION_HEADER, ...rows];
const singleElim = (name, courts = "A") => [name, "", "individual", "", "single elimination", courts, "", "", "", "", "no", ""];
const entrantsWith = (...rows) => [ENTRANT_HEADER, ...rows];
const person = (first, last, club, grade, division, extra = {}) => [
  first,
  last,
  club,
  grade,
  division,
  extra.prior ?? "",
  extra.paid ?? "yes",
  extra.split ?? "",
  extra.line ?? "",
  extra.notes ?? "",
];

// ── Cells ───────────────────────────────────────────────────────────────────

check("a date serial becomes a calendar date by arithmetic, not a clock", () => {
  assert.equal(serialToDate(25569), "1970-01-01");
  assert.equal(serialToDate(36526), "2000-01-01");
  assert.equal(serialToDate(46327), "2026-11-01");
  assert.equal(serialToDate(45658), "2025-01-01");
  assert.equal(serialToDate(1), "1900-01-01");
  assert.equal(serialToDate(59), "1900-02-28");
  assert.equal(serialToDate(61), "1900-03-01");
});

check("the phantom leap day and non-dates are refused", () => {
  assert.equal(serialToDate(60), null, "1900-02-29 never happened");
  assert.equal(serialToDate(0), null);
  assert.equal(serialToDate(-3), null);
  assert.equal(serialToDate(Number.NaN), null);
});

check("a yes/no cell is yes, no, or a problem — a blank is unpaid", () => {
  for (const yes of ["yes", "Y", "True", "paid", "x", "1", true]) assert.equal(yesNo(yes), true, String(yes));
  for (const no of ["no", "N", "false", "", "0", null, undefined, false]) assert.equal(yesNo(no), false, String(no));
  assert.equal(yesNo("maybe"), null, "not a default");
  assert.equal(yesNo("later"), null);
});

check("a header key ignores case, spaces and punctuation", () => {
  assert.equal(headerKey("First Name"), "firstname");
  assert.equal(headerKey(" first_name "), "firstname");
  assert.equal(headerKey("Prior place (1-3)"), "priorplace13");
  assert.equal(text(12), "12");
  assert.equal(integer("12"), 12);
  assert.equal(integer(12), 12);
  assert.equal(integer("twelve"), null);
  assert.equal(integer(""), null);
});

// ── The template ────────────────────────────────────────────────────────────

check("every column the template writes is one the reader maps", () => {
  const mapped = (header, columns) => {
    for (const title of header) {
      assert.ok(
        columns.some((c) => c.keys.includes(headerKey(title))),
        `"${title}" is offered by the template and read by nobody`
      );
    }
  };
  mapped(ENTRANT_HEADER, ENTRANT_COLUMNS);
  mapped(TEAM_HEADER, TEAM_COLUMNS);
  mapped(DIVISION_HEADER, DIVISION_COLUMNS);
});

check("the template's guidance lines are skipped, and an empty template is empty", () => {
  const sheets = sheetsOf(templateSheets());
  for (const name of Object.values(SHEETS)) assert.ok(sheets[name], `no ${name} sheet`);
  const read = readWorkbook(sheets);
  assert.deepEqual(read.entrants, [], "a guidance line arrived as a competitor");
  assert.deepEqual(read.teams, []);
  assert.deepEqual(read.divisions, []);
  assert.equal(read.problems.length, 1, read.problems.join(" | "));
  assert.match(read.problems[0], /Year/, "the one thing the template cannot fill in for you");
});

check("the sample reads and draws with nothing to report", () => {
  const read = readWorkbook(sheetsOf(sampleSheets()));
  assert.deepEqual(read.problems, []);
  for (const e of read.entrants) assert.deepEqual(e.problems, [], `${e.label}: ${e.problems.join("; ")}`);
  for (const t of read.teams) assert.deepEqual(t.problems, [], `${t.label}: ${t.problems.join("; ")}`);
  for (const d of read.divisions) assert.deepEqual(d.problems, [], `${d.name}: ${d.problems.join("; ")}`);
  assert.equal(read.entrants.length, 38);
  assert.equal(read.teams.length, 6);
  assert.equal(read.divisions.length, 6);
  assert.ok(read.entrants.some((e) => !e.paid), "the sample shows what an unpaid row looks like");

  const draw = drawWorkbook(read, NOW);
  assert.equal(draw.divisions.length, 6);
  for (const d of draw.divisions) {
    assert.ok(d.result, `${d.division.name} was not drawn`);
    assert.deepEqual(d.problems, [], `${d.division.name}: ${d.problems.join("; ")}`);
    assert.ok(d.result.matches.length > 0, `${d.division.name} has no matches`);
  }
  const proposed = draw.divisions.find((d) => d.division.name === "Men's 3 Dan and above");
  assert.ok(proposed.proposal, "a blank format is proposed, and the reason kept");
  assert.equal(proposed.division.format.type, "round-robin", "six entered is two groups");
});

// ── Reading rows ────────────────────────────────────────────────────────────

check("loose spellings find the column: Dojo, Rank, one Name column", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open")),
    Entrants: [
      ["Name", "Dojo", "Rank", "Category"],
      ["Aya van der Oda", "AKC", "3 dan", "Open"],
      ["Kei Watanabe", "BAY", "ikkyu", "open"],
    ],
  });
  assert.deepEqual(read.problems, []);
  assert.equal(read.entrants.length, 2);
  const [aya, kei] = read.entrants;
  assert.equal(aya.firstName, "Aya");
  assert.equal(aya.lastName, "van der Oda", "a surname is never split");
  assert.equal(aya.label, "Aya van der Oda");
  assert.equal(aya.club, "AKC");
  assert.equal(aya.grade, "3-dan");
  assert.equal(aya.rankValue, RANK_VALUE["3-dan"]);
  assert.equal(kei.grade, "1-kyu");
  assert.equal(kei.divisionId, "open", "division matched without case");
});

check("comment lines and blank lines are not competitors", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open")),
    Entrants: entrantsWith(
      ["# Example: Kei, Watanabe, AKC, 1 kyu, Open"],
      [],
      [null, null, null],
      person("Aya", "Oda", "AKC", "1 dan", "Open")
    ),
  });
  assert.equal(read.entrants.length, 1);
  assert.equal(read.entrants[0].row, 5, "row numbers count the way a spreadsheet counts");
});

check("a grade that cannot be read is reported, never guessed", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open")),
    Entrants: entrantsWith(
      person("Aya", "Oda", "AKC", "black belt", "Open"),
      person("Kei", "Watanabe", "BAY", "", "Open"),
      person("Ken", "Sato", "CDK", "mudansha", "Open")
    ),
  });
  const [aya, kei, ren] = read.entrants;
  assert.equal(aya.grade, null);
  assert.match(aya.problems[0], /NOT guessed/);
  assert.equal(kei.grade, null, "a blank is not mudansha");
  assert.match(kei.problems[0], /No grade/);
  assert.equal(ren.grade, "none", "mudansha is a real answer");
  assert.deepEqual(ren.problems, []);
  // Drawn anyway — a sheet missing a person is a worse draft — but loudly.
  const draw = drawWorkbook(read, NOW);
  assert.equal(draw.divisions[0].entrants.length, 3);
});

check("a division the sheet does not know, or of the wrong kind, is a problem on the row", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open"), ["Teams", "", "team", 5, "single elimination", "A", "", "", "", "", "no", ""]),
    Entrants: entrantsWith(
      person("Aya", "Oda", "AKC", "1 dan", "Veterans"),
      person("Kei", "Watanabe", "BAY", "1 dan", "Teams"),
      person("Ken", "Sato", "CDK", "1 dan", "")
    ),
  });
  const [aya, kei, ren] = read.entrants;
  assert.equal(aya.divisionId, undefined);
  assert.match(aya.problems[0], /not on the Divisions sheet/);
  assert.equal(kei.divisionId, undefined);
  assert.match(kei.problems[0], /team division/);
  assert.match(ren.problems[0], /No division/);
  assert.equal(drawWorkbook(read, NOW).divisions[0].entrants.length, 0, "nobody reached the draw");
});

check("paid, prior place, split and line each refuse what they cannot read", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open", "A, B")),
    Entrants: entrantsWith(
      person("Aya", "Oda", "AKC", "1 dan", "Open", { paid: "maybe", prior: "4", split: "Z", line: "top" }),
      person("Kei", "Watanabe", "BAY", "1 dan", "Open", { paid: "", prior: "2", split: "b", line: "3" })
    ),
  });
  const [aya, kei] = read.entrants;
  assert.equal(aya.paid, false);
  assert.equal(aya.priorPlace, undefined);
  assert.equal(aya.split, undefined);
  assert.equal(aya.line, undefined);
  assert.equal(aya.problems.length, 4, aya.problems.join(" | "));
  assert.equal(kei.paid, false, "unmarked is unpaid, and not a problem");
  assert.equal(kei.priorPlace, 2);
  assert.equal(kei.split, "B");
  assert.equal(kei.line, 3);
  assert.deepEqual(kei.problems, []);
});

check("a row with no name is skipped and said so; a missing column is said so", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open")),
    Entrants: [
      ["First name", "Last name", "Division"],
      ["", "", "Open"],
      ["Aya", "Oda", "Open"],
    ],
  });
  assert.equal(read.entrants.length, 1);
  assert.ok(read.problems.some((p) => /row 2 has no name/.test(p)), read.problems.join(" | "));
  assert.ok(read.problems.some((p) => /"Club" column/.test(p)));
  assert.ok(read.problems.some((p) => /"Grade" column/.test(p)));
});

check("a missing sheet is a problem, not a crash", () => {
  const read = readWorkbook({});
  assert.deepEqual(read.divisions, []);
  assert.deepEqual(read.entrants, []);
  assert.deepEqual(read.event.courts, ["A", "B", "C", "D"], "courts assumed, and said so");
  assert.ok(read.problems.some((p) => /Event/.test(p)));
  assert.ok(read.problems.some((p) => /Divisions/.test(p)));
  assert.ok(read.problems.some((p) => /Entrants/.test(p)));
  assert.equal(drawWorkbook(read, NOW).divisions.length, 0);
});

// ── Formats ─────────────────────────────────────────────────────────────────

const formatOf = (row) => readWorkbook({ Event: event, Divisions: divisionsWith(row), Entrants: entrantsWith() }).divisions[0];

check("each format word reaches the right shape, with the sheet's own courts", () => {
  const se = formatOf(["Open", "", "individual", "", "Single elimination", "A, B", "", "", "", "", "yes", "end"]);
  assert.deepEqual(se.format, {
    type: "single-elim",
    splits: [
      { label: "A", court: "A" },
      { label: "B", court: "B" },
    ],
    finalStage: "end-of-tournament",
    thirdPlace: true,
  });
  assert.equal(se.formatGiven, true);

  const rr = formatOf(["Open", "", "individual", "", "round robin", "D", 2, 2, "semis and final", "", "", ""]);
  assert.deepEqual(rr.format, { type: "round-robin", court: "D", groups: 2, advancePerGroup: 2, knockout: "semis-and-final", finalStage: "inline" });

  const one = formatOf(["Open", "", "individual", "", "matrix", "C", "", "", "", "", "", ""]);
  assert.equal(one.format.groups, 1);
  assert.equal(one.format.knockout, "final", "one group ends in a final unless told otherwise");

  const pools = formatOf(["Open", "", "individual", "", "pools", "B", "", 1, "", 3, "yes", ""]);
  assert.deepEqual(pools.format, { type: "seeded-pools", court: "B", poolSize: 3, advancePerPool: 1, finalStage: "inline", thirdPlace: true });

  const seeded = formatOf(["Open", "", "individual", "", "seeded", "A", "", 4, "", "", "", ""]);
  assert.deepEqual(seeded.format, { type: "seeded", court: "A", seedingMatches: "round-robin", seedCount: 4, finalStage: "inline" });
});

check("a blank format is left for the draw to propose; an unknown one is a problem and then proposed", () => {
  const blank = formatOf(["Open", "", "individual", "", "", "A", "", "", "", "", "", ""]);
  assert.equal(blank.format, undefined);
  assert.equal(blank.formatGiven, false);
  assert.deepEqual(blank.problems, []);

  const odd = formatOf(["Open", "", "individual", "", "swiss", "A", "", "", "", "", "", ""]);
  assert.equal(odd.format, undefined);
  assert.match(odd.problems[0], /not one of/);

  const de = formatOf(["Open", "", "individual", "", "double elimination", "A", "", "", "", "", "", ""]);
  assert.equal(de.format, undefined);
  assert.match(de.problems[0], /Double elimination/);
});

check("a court the event does not have, a pool size that is not 3 or 4, a team size that is not 3 or 5", () => {
  const court = formatOf(["Open", "", "individual", "", "single elimination", "E", "", "", "", "", "", ""]);
  assert.match(court.problems[0], /Court E is not on the Event sheet/);
  const pool = formatOf(["Open", "", "individual", "", "pools", "A", "", "", "", 5, "", ""]);
  assert.match(pool.problems[0], /Pool size/);
  assert.equal(pool.format.poolSize, 4);
  const team = formatOf(["Teams", "", "team", 4, "single elimination", "A", "", "", "", "", "", ""]);
  assert.match(team.problems[0], /Team size/);
  assert.equal(team.teamSize, undefined, "left to the division's usual cap");
});

check("two divisions with one name are told apart, and said so", () => {
  const read = readWorkbook({ Event: event, Divisions: divisionsWith(singleElim("Open"), singleElim("Open")), Entrants: entrantsWith() });
  assert.deepEqual(
    read.divisions.map((d) => d.id),
    ["open", "open-2"]
  );
  assert.match(read.divisions[1].problems[0], /also called/);
});

// ── Drawing ─────────────────────────────────────────────────────────────────

check("fewer than two entered is nothing to draw, and the reason is on the division", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(["Open", "", "individual", "", "", "A", "", "", "", "", "", ""]),
    Entrants: entrantsWith(person("Aya", "Oda", "AKC", "1 dan", "Open")),
  });
  const [d] = drawWorkbook(read, NOW).divisions;
  assert.equal(d.result, undefined);
  assert.match(d.problems[0], /1 entered/);
});

check("a proposed format is remapped onto the courts the event actually has", () => {
  const read = readWorkbook({
    Event: [
      ["Name", "Two courts"],
      ["Year", "2026"],
      ["Courts", "C, D"],
    ],
    Divisions: divisionsWith(["Open", "", "individual", "", "", "", "", "", "", "", "", ""]),
    Entrants: entrantsWith(
      ...Array.from({ length: 20 }, (_, i) => person(`P${i}`, `L${i}`, `D${i}`, "1 dan", "Open"))
    ),
  });
  const [d] = drawWorkbook(read, NOW).divisions;
  assert.ok(d.result);
  for (const m of d.result.matches) assert.ok(["C", "D"].includes(m.court), `${m.id} is on court ${m.court}`);
});

check("a club's teams are seeded on the club, A strongest, and a composite at the floor", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(["Open", "", "individual", "", "single elimination", "A", "", "", "", "", "", ""], ["Teams", "", "team", 3, "single elimination", "A", "", "", "", "", "", ""]),
    Entrants: entrantsWith(
      person("A1", "AKC", "AKC", "5 dan", "Open"),
      person("A2", "AKC", "AKC", "4 dan", "Open"),
      person("A3", "AKC", "AKC", "1 kyu", "Open"),
      person("A4", "AKC", "AKC", "2 kyu", "Open"),
      person("B1", "BAY", "BAY", "2 dan", "Open")
    ),
    Teams: [TEAM_HEADER, ["AKC", "B", "Teams", "", "yes", ""], ["AKC", "A", "Teams", "", "yes", ""], ["BAY", "A", "Teams", "", "yes", ""], ["CDK/CLK", "A", "Teams", "", "yes", ""]],
  });
  assert.deepEqual(read.problems, []);
  assert.deepEqual(
    read.teams.map((t) => t.label),
    ["AKC B", "AKC A", "BAY A", "CDK/CLK A"]
  );
  const teams = drawWorkbook(read, NOW).divisions.find((d) => d.division.kind === "team");
  const strength = Object.fromEntries(teams.entrants.map((e) => [e.label, e.rankValue]));
  assert.ok(strength["AKC A"] > strength["AKC B"], "A is assumed strongest, whatever order the rows came in");
  assert.ok(strength["AKC B"] > strength["CDK/CLK A"], "a composite seeds at the floor");
  assert.match(teams.problems[0], /composite/);
});

check("a draw made on paper is honoured line for line", () => {
  const read = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open", "A")),
    Entrants: entrantsWith(
      // An eight-line sheet pairs 1-2, 3-4, 5-6, 7-8. The weakest grade is
      // put on line 1 with an empty line 2, which a seeded draw would never do.
      person("Aya", "Oda", "AKC", "1 kyu", "Open", { line: "1" }),
      person("Kei", "Watanabe", "BAY", "5 dan", "Open", { line: "4" }),
      person("Ken", "Sato", "CDK", "3 dan", "Open", { line: "5" }),
      person("Hana", "Inoue", "CLK", "2 dan", "Open", { line: "6" }),
      person("Sho", "Abe", "EVU", "1 dan", "Open", { line: "8" })
    ),
  });
  const [d] = drawWorkbook(read, NOW).divisions;
  assert.deepEqual(d.problems, [], d.problems.join(" | "));
  const first = d.result.matches.filter((m) => m.stage !== "final" && m.stage !== "semifinal");
  const pairs = first.map((m) => [m.red.label, m.white.label].sort().join(" v "));
  assert.deepEqual(pairs, ["Hana Inoue v Ken Sato"], "lines 5 and 6 are the only first-round pair; 1, 4 and 8 draw byes");
  assert.ok(!pairs.some((p) => p.includes("Aya Oda")), "line 1 draws a bye, whatever the grade says");
});

check("lines on a round robin are ignored and reported; a line with no split on a two-court draw is reported", () => {
  const rr = readWorkbook({
    Event: event,
    Divisions: divisionsWith(["Open", "", "individual", "", "round robin", "A", "", "", "", "", "", ""]),
    Entrants: entrantsWith(person("Aya", "Oda", "AKC", "1 kyu", "Open", { line: "1" }), person("Kei", "Watanabe", "BAY", "5 dan", "Open", { line: "2" }), person("Ken", "Sato", "CDK", "3 dan", "Open", { line: "3" })),
  });
  const [d] = drawWorkbook(rr, NOW).divisions;
  assert.ok(d.result);
  assert.match(d.problems[0], /only used for single elimination/);

  const two = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open", "A, B")),
    Entrants: entrantsWith(
      person("Aya", "Oda", "AKC", "1 kyu", "Open", { line: "1", split: "A" }),
      person("Kei", "Watanabe", "BAY", "5 dan", "Open", { line: "2" }),
      person("Ken", "Sato", "CDK", "3 dan", "Open", { line: "1", split: "B" }),
      person("Hana", "Inoue", "CLK", "2 dan", "Open", { line: "2", split: "B" })
    ),
  });
  const [t] = drawWorkbook(two, NOW).divisions;
  assert.ok(t.problems.some((p) => /Kei Watanabe has a line but no split/.test(p)), t.problems.join(" | "));
});

// ── The printed sample, through the reader ────────────────────────────────────

/** The transcribed sheets as a workbook: one Name column, a split and a line per person. */
function printedWorkbook() {
  const divisions = [DIVISION_HEADER];
  const entrants = [["Name", "Club", "Grade", "Division", "Split", "Line"]];
  let n = 0;
  for (const [divisionId, printed] of Object.entries(PRINTED)) {
    const splits = Object.keys(printed.splits);
    divisions.push([divisionId, "", "individual", "", "single elimination", splits.map((_, i) => "ABCD"[i]).join(", "), "", "", "", "", "no", "inline"]);
    for (const label of splits) {
      printed.splits[label].lines.forEach((name, i) => {
        if (!name) return;
        // Every club distinct, as `verify:brackets` does it: the placement
        // replaces club separation, and this asserts it is the transcription
        // being drawn and nothing else.
        entrants.push([name, `D${n++}`, "1 dan", divisionId, label, i + 1]);
      });
    }
  }
  return {
    Event: [
      ["Name", "Printed 2025"],
      ["Year", "2025"],
      ["Courts", "A, B, C, D"],
    ],
    Divisions: divisions,
    Entrants: entrants,
  };
}

check("a workbook transcribed from the printed sample reads clean", () => {
  const read = readWorkbook(printedWorkbook());
  assert.deepEqual(read.problems, []);
  for (const e of read.entrants) assert.deepEqual(e.problems, [], `${e.label}: ${e.problems.join("; ")}`);
  assert.equal(read.divisions.length, Object.keys(PRINTED).length);
  const people = Object.values(PRINTED).flatMap((p) => Object.values(p.splits).flatMap((s) => s.lines.filter(Boolean)));
  assert.equal(read.entrants.length, people.length);
});

check("a transcribed workbook produces the matches the program printed", () => {
  const draw = drawWorkbook(readWorkbook(printedWorkbook()), NOW);
  for (const [divisionId, printed] of Object.entries(PRINTED)) {
    const d = draw.divisions.find((x) => x.division.id === divisionId);
    assert.ok(d?.result, `${divisionId} was not drawn`);
    assert.deepEqual(d.problems, [], `${divisionId}: ${d.problems.join("; ")}`);
    const { matches } = d.result;

    /** Everybody underneath a side of a match, as one sorted string. */
    const bySlot = new Map(matches.map((m) => [m.id.split("__")[1], m]));
    const feeding = (side) => {
      if (side.label && side.kind !== "tbd") return [side.label];
      const slot = (side.sourceRef ?? "").replace(/^winner of /, "");
      const match = bySlot.get(slot);
      if (!match) return [side.sourceRef ?? "?"];
      return [...feeding(match.red), ...feeding(match.white)];
    };
    const drawn = matches.map((m) => [feeding(m.red).sort().join("+"), feeding(m.white).sort().join("+")].join(" v "));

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
        assert.ok(drawn.includes(printedPair), `${divisionId} ${label} match ${n}: the program printed ${printedPair}`);
      }
    }
  }
});

// ── Writing back ────────────────────────────────────────────────────────────

check("the Matches sheet is every match, by court and in calling order, with a blank Winner", () => {
  const read = readWorkbook(sheetsOf(sampleSheets()));
  const draw = drawWorkbook(read, NOW);
  const sheets = drawSheets(read, draw);
  assert.deepEqual(
    sheets.map((s) => s.name),
    [OUTPUT_SHEETS.draw, OUTPUT_SHEETS.matches, OUTPUT_SHEETS.problems]
  );
  const matches = sheets.find((s) => s.name === OUTPUT_SHEETS.matches).rows;
  assert.deepEqual(matches[0], MATCHES_HEADER);
  const total = draw.divisions.reduce((n, d) => n + (d.result?.matches.length ?? 0), 0);
  assert.equal(matches.length - 1, total);
  const order = new Map(read.divisions.map((d) => [d.name, d.order]));
  const keys = matches.slice(1).map((r) => `${r[0]}${String(order.get(r[3])).padStart(4, "0")}${String(r[1]).padStart(4, "0")}`);
  assert.deepEqual(keys, [...keys].sort(), "court, then the Divisions sheet's order, then sequence");
  for (const row of matches.slice(1)) {
    assert.equal(row[7], "", "the Winner column is the court table's to fill");
    assert.ok(row[2], "every match has a printed code");
    assert.notEqual(row[5], "Bye", "a bye is not a match");
    assert.ok(!/r\dm\d/.test(String(row[5]) + String(row[6])), `a slot is named by its match code, not its id: ${row[5]} / ${row[6]}`);
  }
  assert.ok(matches.some((r) => /^Winner of [A-Z0-9]+$/.test(String(r[5]))), "a later round waits on a printed code");
});

check("the Draw sheet lists every entrant of a split draw on exactly one line", () => {
  const read = readWorkbook(sheetsOf(sampleSheets()));
  const draw = drawWorkbook(read, NOW);
  const rows = drawSheets(read, draw).find((s) => s.name === OUTPUT_SHEETS.draw).rows;
  const kyu = read.entrants.filter((e) => e.divisionId === "mens-kyu");
  assert.ok(kyu.length >= 8);
  for (const e of kyu) {
    const lines = rows.filter((r) => typeof r[0] === "number" && r[1] === e.label);
    assert.equal(lines.length, 1, `${e.label} appears on ${lines.length} lines`);
  }
  assert.ok(rows.some((r) => r[0] === "Split A"), "the split is named");
  assert.ok(rows.some((r) => r[0] === "Split B"));
  assert.ok(
    rows.some((r) => typeof r[1] === "string" && /^winner of/i.test(r[1])),
    "the cross-court final waits on winners"
  );
  assert.ok(rows.some((r) => r[0] === "Group A"), "a round robin lists its group");
  assert.ok(rows.some((r) => typeof r[1] === "string" && r[1].startsWith("Proposed:")), "a proposal says why");
});

check("the Problems sheet says where, and says so when there is nothing", () => {
  const clean = readWorkbook(sheetsOf(sampleSheets()));
  const nothing = drawSheets(clean, drawWorkbook(clean, NOW)).find((s) => s.name === OUTPUT_SHEETS.problems).rows;
  assert.deepEqual(nothing, [
    ["Where", "Problem"],
    ["", "Nothing to report."],
  ]);

  const messy = readWorkbook({
    Event: event,
    Divisions: divisionsWith(singleElim("Open")),
    Entrants: entrantsWith(person("Aya", "Oda", "AKC", "black belt", "Open"), person("Kei", "Watanabe", "BAY", "1 dan", "Elsewhere")),
  });
  const rows = drawSheets(messy, drawWorkbook(messy, NOW)).find((s) => s.name === OUTPUT_SHEETS.problems).rows;
  assert.ok(rows.some((r) => /Entrants row 2 \(Aya Oda\)/.test(r[0]) && /NOT guessed/.test(r[1])));
  assert.ok(rows.some((r) => /Entrants row 3/.test(r[0]) && /Elsewhere/.test(r[1])));
});

check("the same workbook drawn twice is the same draw", () => {
  const read = readWorkbook(sheetsOf(sampleSheets()));
  const a = drawSheets(read, drawWorkbook(read, NOW));
  const b = drawSheets(read, drawWorkbook(read, NOW));
  assert.deepEqual(a, b);
});

check("a format is described in words", () => {
  assert.equal(
    formatSummary({ type: "single-elim", splits: [{ label: "A", court: "A" }, { label: "B", court: "B" }], finalStage: "end-of-tournament", thirdPlace: false }),
    "Single elimination on A, B, final held to the end"
  );
  assert.equal(formatSummary(undefined), "No format");
  assert.match(formatSummary({ type: "seeded-pools", court: "C", poolSize: 3, advancePerPool: 1, finalStage: "inline", thirdPlace: true }), /Pools of 3 on C, top 1 advance/);
});

// ── Summary ─────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`verify:workbook — ${failures.length} failed, ${passed} passed\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:workbook — ${passed} checks passed`);
