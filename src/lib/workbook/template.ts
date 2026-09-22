/**
 * The empty workbook, and a filled one to try.
 *
 * The template carries its instructions inside the file, on `#` lines the
 * reader skips, because that is where somebody filling it in will read them.
 * Every column it writes is one the reader maps — `verify:workbook` asserts it
 * — so it cannot teach a spelling that is then ignored.
 *
 * The sample is a separate file rather than example rows in the template,
 * because a template that has to be cleaned up before it is safe will one day
 * print a person called "Example" on a bracket. Its names are invented and its
 * clubs are the demo's.
 */
import { COMMENT_PREFIX } from "@/lib/roster-csv";
import { DIVISION_HEADER, ENTRANT_HEADER, FORMAT_CHOICES, SHEETS, TEAM_HEADER } from "./read";
import type { SheetRows } from "./write";

const note = (line: string) => [`${COMMENT_PREFIX} ${line}`];

export function templateSheets(): SheetRows[] {
  return [
    {
      name: SHEETS.event,
      rows: [
        note("Fill in the right-hand column. Lines starting with # are ignored."),
        ["Name", ""],
        ["Year", ""],
        ["Courts", "A, B, C, D"],
      ],
    },
    {
      name: SHEETS.divisions,
      rows: [
        DIVISION_HEADER,
        note("One row per division. Kind is individual or team. Team size is 3 or 5."),
        note(`Format: ${FORMAT_CHOICES.join(", ")}. Leave it blank and one is proposed from how many enter.`),
        note("Courts: one letter, or several for a single elimination split across courts (A, B)."),
        note("Groups and Advance are for round robin; Pool size (3 or 4) and Advance for pools; Advance is the seed count for seeded."),
        note("Knockout after groups: none, final, or semis and final. Third place: yes or no. Final: inline, or end to hold it to the end."),
      ],
    },
    {
      name: SHEETS.entrants,
      rows: [
        ENTRANT_HEADER,
        note("One row per competitor. A single Name column works instead of First name and Last name."),
        note("Grade: 3 dan, 3D, sandan, 1 kyu, ikkyu, mudansha. A grade that cannot be read is reported, never guessed."),
        note("Division: exactly as written on the Divisions sheet. Teams go on the Teams sheet."),
        note("Prior place: 1, 2 or 3 if they placed in this division last year. Paid: yes or no."),
        note("Split and Line: only for a draw already made on paper. The split's letter and the line counted from the top."),
      ],
    },
    {
      name: SHEETS.teams,
      rows: [
        TEAM_HEADER,
        note("One row per team in a team division. Team is the team's own name: A, B, Red."),
        note("Who is on a team is decided on the day. A club's teams are seeded on the club's grades, A strongest."),
      ],
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// A filled sample
// ─────────────────────────────────────────────────────────────────────────────

// The same invented people the sample program is transcribed with, recombined,
// so a name here is never one that could belong to anybody.
const FIRST = ["Arden", "Blake", "Casey", "Dakota", "Ellis", "Finley", "Gray", "Harper", "Indigo", "Jordan", "Kai", "Lennox", "Marlow", "Noel", "Oakley", "Parker", "Quinn", "Reese", "Sage", "Tatum", "Umber", "Vesper", "Wren", "Yarrow", "Zephyr", "Micah"];
const LAST = ["Abbott", "Braddock", "Calloway", "Delacroix", "Eastwood", "Fairbanks", "Garrison", "Hawthorne", "Ingram", "Jennings", "Kirkland", "Lockhart", "Merrick", "Northrop", "Oakhurst", "Pemberton", "Quill", "Radcliffe", "Sinclair", "Thorne", "Ulverston", "Vance", "Westbrook", "Yates"];
const CLUBS = ["AKC", "BAY", "CDK", "CLK", "EVU", "FRK", "GLK", "HAR"];

function person(i: number): [string, string] {
  return [FIRST[i % FIRST.length], LAST[(i * 7) % LAST.length]];
}

function people(from: number, count: number, division: string, grades: string[]): (string | number)[][] {
  return Array.from({ length: count }, (_, k) => {
    const i = from + k;
    const [first, last] = person(i);
    return [first, last, CLUBS[i % CLUBS.length], grades[k % grades.length], division, "", i % 5 === 3 ? "no" : "yes", "", "", ""];
  });
}

export function sampleSheets(): SheetRows[] {
  const template = Object.fromEntries(templateSheets().map((s) => [s.name, s.rows]));
  return [
    {
      name: SHEETS.event,
      rows: [
        ["Name", "Sample tournament"],
        ["Year", "2026"],
        ["Courts", "A, B, C, D"],
      ],
    },
    {
      name: SHEETS.divisions,
      rows: [
        DIVISION_HEADER,
        ["Men's Kyu", "", "individual", "", "single elimination", "A, B", "", "", "", "", "no", "inline"],
        ["Men's 1–2 Dan", "", "individual", "", "single elimination", "C", "", "", "", "", "no", ""],
        ["Women's Kyu", "", "individual", "", "round robin", "D", 1, 2, "final", "", "", ""],
        ["Junior Youth", "", "individual", "", "pools", "D", "", 1, "", 3, "yes", ""],
        ["Men's 3 Dan and above", "Men's 3 Dan+", "individual", "", "", "C", "", "", "", "", "", ""],
        ["Teams", "Adult Teams", "team", 5, "single elimination", "A, B", "", "", "", "", "no", "end"],
      ],
    },
    {
      name: SHEETS.entrants,
      rows: [
        ENTRANT_HEADER,
        ...template[SHEETS.entrants].slice(1),
        ...people(0, 11, "Men's Kyu", ["1 kyu", "2 kyu", "3 kyu", "1 kyu", "mudansha", "2 kyu", "1 kyu"]),
        ...people(11, 7, "Men's 1–2 Dan", ["1 dan", "2 dan", "1 dan", "2 dan", "1 dan"]),
        ...people(18, 5, "Women's Kyu", ["1 kyu", "3 kyu", "2 kyu", "1 kyu", "mudansha"]),
        ...people(23, 9, "Junior Youth", ["2 kyu", "4 kyu", "mudansha", "3 kyu", "1 kyu", "5 kyu"]),
        ...people(32, 6, "Men's 3 Dan and above", ["3 dan", "4 dan", "3 dan", "5 dan", "3 dan", "4 dan"]),
      ],
    },
    {
      name: SHEETS.teams,
      rows: [
        TEAM_HEADER,
        ...template[SHEETS.teams].slice(1),
        ["AKC", "A", "Teams", 1, "yes", ""],
        ["AKC", "B", "Teams", "", "yes", ""],
        ["BAY", "A", "Teams", 2, "yes", ""],
        ["CDK", "A", "Teams", "", "no", ""],
        ["CLK", "A", "Teams", "", "yes", ""],
        ["EVU", "A", "Teams", 3, "yes", ""],
      ],
    },
  ];
}
