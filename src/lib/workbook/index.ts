/**
 * Your workbook is the database: a whole tournament read from one spreadsheet,
 * drawn with the same engine the organizer app uses, and written back as
 * sheets.
 *
 * Pure, all of it. Cells in, cells out. The file on disk is
 * `lib/workbook-file.ts`; the command is `scripts/workbook.mjs`; the page is
 * `/modules`. Each of those is a thin caller of the four functions below, and
 * that is deliberate — the app's own import and export are meant to be the
 * fifth and sixth callers of the same two functions rather than a second
 * definition of what a complete workbook is.
 *
 * `npm run verify:workbook` checks all of it without a file, including that a
 * workbook transcribed from the sample program reproduces the matches the
 * program printed.
 */
export { headerKey, integer, serialToDate, slug, text, yesNo } from "./cells";
export type { CellRows, CellValue } from "./cells";

export {
  DIVISION_COLUMNS,
  DIVISION_HEADER,
  ENTRANT_COLUMNS,
  ENTRANT_HEADER,
  EVENT_KEYS,
  FORMAT_CHOICES,
  SHEETS,
  TEAM_COLUMNS,
  TEAM_HEADER,
  readWorkbook,
  rowsWithProblems,
} from "./read";
export type {
  WorkbookDivision,
  WorkbookEntrant,
  WorkbookEvent,
  WorkbookRead,
  WorkbookSheets,
  WorkbookTeam,
} from "./read";

export { allProblems, drawWorkbook } from "./draw";
export type { DrawnDivision, WorkbookDraw } from "./draw";

export { MATCHES_HEADER, OUTPUT_SHEETS, drawSheets, formatSummary } from "./write";
export type { SheetRows } from "./write";

export { sampleSheets, templateSheets } from "./template";
