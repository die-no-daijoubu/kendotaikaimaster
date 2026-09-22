/**
 * Your workbook is the database: draw a tournament from one spreadsheet.
 *
 *   npm run workbook -- template my-taikai.xlsx     # the empty workbook
 *   npm run workbook -- sample try-it.xlsx           # a filled one to try
 *   npm run workbook -- draw my-taikai.xlsx          # → my-taikai.drawn.xlsx
 *   npm run workbook -- draw my-taikai.xlsx --out day.xlsx
 *
 * No Firebase, no sign-in, nothing stored. The draw is the same `drawDivision`
 * the organizer app runs; this only reads the sheets in and writes three
 * sheets back — Draw, Matches, Problems — into a copy of the file beside the
 * sheets the organizer wrote. The input is never written to unless `--out` names
 * it and `--in-place` is given as well.
 *
 * Exits 0 whenever a draw was produced, problems or not: a draft with notes is
 * the outcome, and the notes are on the Problems sheet and printed below.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { allProblems, drawSheets, drawWorkbook, formatSummary, readWorkbook, sampleSheets, templateSheets } from "@/lib/workbook";
import { fileFromSheets, sheetsFromFile } from "@/lib/workbook-file";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const [command, file] = positional;

function usage() {
  console.error(`usage:
  npm run workbook -- template <out.xlsx>
  npm run workbook -- sample <out.xlsx>
  npm run workbook -- draw <in.xlsx> [--out <out.xlsx>] [--in-place]`);
  process.exit(2);
}

async function writeNew(sheets, out) {
  if (existsSync(out) && !flags.has("--force")) {
    console.error(`${out} already exists. Choose another name, or pass --force to replace it.`);
    process.exit(1);
  }
  writeFileSync(out, await fileFromSheets(sheets));
  console.log(`Wrote ${out}`);
}

async function draw(input) {
  if (!input || !existsSync(input)) usage();
  const outFlag = option("--out");
  const out = outFlag ?? input.replace(/\.xlsx$/i, "") + ".drawn.xlsx";
  if (path.resolve(out) === path.resolve(input) && !flags.has("--in-place")) {
    console.error(`Refusing to write over ${input}. Pass --in-place if that is what you mean.`);
    process.exit(1);
  }

  const original = readFileSync(input);
  const read = readWorkbook(await sheetsFromFile(original));
  const drawn = drawWorkbook(read, new Date().toISOString());
  const sheets = drawSheets(read, drawn);
  writeFileSync(out, await fileFromSheets(sheets, original));

  console.log(`${read.event.name || input} — ${read.event.year || "no year"}, courts ${read.event.courts.join(", ")}`);
  for (const d of drawn.divisions) {
    const matches = d.result?.matches.length ?? 0;
    const line = `  ${d.division.name}: ${d.entrants.length} entered, ${matches} match${matches === 1 ? "" : "es"} — ${formatSummary(d.division.format)}`;
    console.log(d.proposal ? `${line} (proposed)` : line);
  }
  const problems = allProblems(read, drawn);
  if (problems.length) {
    console.log(`\n${problems.length} thing${problems.length === 1 ? "" : "s"} to look at (also on the Problems sheet):`);
    for (const { where, problem } of problems.slice(0, 40)) console.log(`  ${where}: ${problem}`);
    if (problems.length > 40) console.log(`  … and ${problems.length - 40} more on the Problems sheet.`);
  }
  console.log(`\nWrote ${out}`);
}

switch (command) {
  case "template":
    if (!file) usage();
    await writeNew(templateSheets(), file);
    break;
  case "sample":
    if (!file) usage();
    await writeNew(sampleSheets(), file);
    break;
  case "draw":
    await draw(file);
    break;
  default:
    usage();
}
