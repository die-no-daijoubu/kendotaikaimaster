/**
 * A whole tournament, read out of one workbook.
 *
 * Four sheets — Event, Divisions, Entrants, Teams — become the shapes the draw
 * already takes. Pure: it takes rows of cells and returns objects, and the file
 * is somebody else's problem (`lib/workbook-file.ts` for the app and the
 * command, whatever a browser build wants later).
 *
 * Three rules carried over from `roster-csv.ts`, because they were learned
 * there:
 *
 * - **Nothing is refused for being unreadable, only annotated.** A workbook
 *   rejected at the door tells the organizer nothing about which of two
 *   hundred rows was wrong. Every row arrives, carrying its own sentence.
 * - **A grade is never guessed.** `parseRank` says `null` for anything it is
 *   not sure of, and a null grade is written down as a problem in the first
 *   lines of the Problems sheet. The person is still drawn — a sheet with
 *   somebody missing is a worse draft than a sheet with somebody seeded low
 *   and a loud note — but it is never silent.
 * - **`#` lines are skipped**, which is what lets the template carry its own
 *   instructions without them arriving as competitors.
 *
 * The template dictates the columns and generous spellings are accepted for
 * each. A mapping sheet for a foreign workbook is deliberately not built until
 * the first one arrives.
 */
import { COMMENT_PREFIX, parseRank, splitName } from "@/lib/roster-csv";
import {
  RANK_VALUE,
  SPLIT_LABELS,
  type BracketFormat,
  type CourtId,
  type Division,
  type RankGrade,
  type RankValue,
  type SplitLabel,
} from "@/types";
import { headerKey, integer, slug, text, yesNo, type CellRows, type CellValue } from "./cells";

// ─────────────────────────────────────────────────────────────────────────────
// Shapes
// ─────────────────────────────────────────────────────────────────────────────

/** The sheets by name. Names are matched without case. */
export interface WorkbookSheets {
  [name: string]: CellRows;
}

export const SHEETS = {
  event: "Event",
  divisions: "Divisions",
  entrants: "Entrants",
  teams: "Teams",
} as const;

export interface WorkbookEvent {
  name: string;
  year: string;
  /** In the order given. Everything that names a court is checked against it. */
  courts: CourtId[];
}

export interface WorkbookDivision extends Omit<Division, "year" | "createdAt" | "updatedAt"> {
  /** 1-based row on the Divisions sheet, for the Problems sheet. */
  row: number;
  /** Whether the sheet named a format or left the draw to propose one. */
  formatGiven: boolean;
  problems: string[];
}

export interface WorkbookEntrant {
  row: number;
  firstName: string;
  lastName: string;
  /** "Kei Watanabe" — what the bracket prints. */
  label: string;
  club: string;
  /** `null` when the cell could not be read. Never defaulted. */
  grade: RankGrade | null;
  /** The floor when `grade` is null, and the Problems sheet says so. */
  rankValue: RankValue;
  divisionId?: string;
  priorPlace?: 1 | 2 | 3;
  /** The organizer's mark that money arrived. Unmarked is unpaid. */
  paid: boolean;
  /** A draw already made on paper: the split and the line, counted from the top. */
  split?: SplitLabel;
  line?: number;
  notes?: string;
  problems: string[];
}

export interface WorkbookTeam {
  row: number;
  club: string;
  name: string;
  /** "AKC A" — the club and the team's own name. */
  label: string;
  divisionId?: string;
  priorPlace?: 1 | 2 | 3;
  paid: boolean;
  problems: string[];
}

export interface WorkbookRead {
  event: WorkbookEvent;
  divisions: WorkbookDivision[];
  entrants: WorkbookEntrant[];
  teams: WorkbookTeam[];
  /** About the file as a whole: a missing sheet, a missing column. */
  problems: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Columns
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A column the template offers, with the spellings a header may use for it.
 * `verify:workbook` asserts that every header the template writes is found
 * here, so the template cannot teach a spelling the reader then ignores.
 */
interface Column<F extends string> {
  field: F;
  /** The header the template writes. */
  title: string;
  /** Header keys (see `headerKey`) that mean this column. */
  keys: string[];
}

type EntrantField =
  | "firstName"
  | "lastName"
  | "name"
  | "club"
  | "grade"
  | "division"
  | "priorPlace"
  | "paid"
  | "split"
  | "line"
  | "notes";

export const ENTRANT_COLUMNS: Column<EntrantField>[] = [
  { field: "firstName", title: "First name", keys: ["firstname", "first", "givenname", "given", "forename"] },
  { field: "lastName", title: "Last name", keys: ["lastname", "last", "surname", "familyname"] },
  { field: "name", title: "Name", keys: ["name", "fullname", "competitor", "entrant", "player"] },
  { field: "club", title: "Club", keys: ["club", "dojo", "school", "affiliation", "association"] },
  { field: "grade", title: "Grade", keys: ["grade", "rank", "dankyu", "dan", "kyu"] },
  { field: "division", title: "Division", keys: ["division", "category", "event", "bracket", "class"] },
  {
    field: "priorPlace",
    title: "Prior place",
    keys: ["priorplace", "lastyear", "lastyearsplace", "placing", "placedlastyear", "prior"],
  },
  { field: "paid", title: "Paid", keys: ["paid", "payment", "feepaid", "moneyreceived", "fee"] },
  { field: "split", title: "Split", keys: ["split", "sheet", "court"] },
  { field: "line", title: "Line", keys: ["line", "lineno", "linenumber", "position"] },
  { field: "notes", title: "Notes", keys: ["notes", "note", "comments", "comment", "remarks"] },
];

/** The header the template writes, in this order. "Name" is an alternative, not a column. */
export const ENTRANT_HEADER = ENTRANT_COLUMNS.filter((c) => c.field !== "name").map((c) => c.title);

type TeamField = "club" | "team" | "division" | "priorPlace" | "paid" | "notes";

export const TEAM_COLUMNS: Column<TeamField>[] = [
  { field: "club", title: "Club", keys: ["club", "dojo", "school", "affiliation"] },
  { field: "team", title: "Team", keys: ["team", "teamname", "name", "letter"] },
  { field: "division", title: "Division", keys: ["division", "category", "event", "bracket"] },
  { field: "priorPlace", title: "Prior place", keys: ["priorplace", "lastyear", "placing", "prior"] },
  { field: "paid", title: "Paid", keys: ["paid", "payment", "feepaid", "fee"] },
  { field: "notes", title: "Notes", keys: ["notes", "note", "comments", "comment"] },
];

export const TEAM_HEADER = TEAM_COLUMNS.map((c) => c.title);

type DivisionField =
  | "name"
  | "shortName"
  | "kind"
  | "teamSize"
  | "format"
  | "courts"
  | "groups"
  | "advance"
  | "knockout"
  | "poolSize"
  | "thirdPlace"
  | "final";

export const DIVISION_COLUMNS: Column<DivisionField>[] = [
  { field: "name", title: "Division", keys: ["division", "name", "title"] },
  { field: "shortName", title: "Short name", keys: ["shortname", "short", "abbreviation", "abbrev"] },
  { field: "kind", title: "Kind", keys: ["kind", "type", "individualorteam"] },
  { field: "teamSize", title: "Team size", keys: ["teamsize", "playersperteam", "size"] },
  { field: "format", title: "Format", keys: ["format", "system", "draw", "bracket"] },
  { field: "courts", title: "Courts", keys: ["courts", "court"] },
  { field: "groups", title: "Groups", keys: ["groups", "groupcount", "numberofgroups"] },
  {
    field: "advance",
    title: "Advance",
    keys: ["advance", "advanceper", "advancepergroup", "advanceperpool", "qualifiers", "top", "seeds", "seedcount"],
  },
  { field: "knockout", title: "Knockout", keys: ["knockout", "afterpools", "aftergroups", "playoff", "playoffs"] },
  { field: "poolSize", title: "Pool size", keys: ["poolsize", "perpool", "poolof"] },
  { field: "thirdPlace", title: "Third place", keys: ["thirdplace", "bronze", "thirdplacematch", "third"] },
  { field: "final", title: "Final", keys: ["final", "finalstage", "finals", "finalheld"] },
];

export const DIVISION_HEADER = DIVISION_COLUMNS.map((c) => c.title);

/** The sheet named Event is key/value rows; these are the keys. */
export const EVENT_KEYS = {
  name: ["name", "event", "eventname", "title", "tournament"],
  year: ["year"],
  courts: ["courts", "court"],
};

const DEFAULT_COURTS: CourtId[] = ["A", "B", "C", "D"];
const COURT_IDS = new Set<string>(["A", "B", "C", "D", "E", "F"]);

// ─────────────────────────────────────────────────────────────────────────────
// Rows
// ─────────────────────────────────────────────────────────────────────────────

function isComment(row: CellValue[]): boolean {
  const first = row.find((c) => text(c) !== "");
  return text(first).startsWith(COMMENT_PREFIX);
}

function isBlank(row: CellValue[]): boolean {
  return row.every((c) => text(c) === "");
}

/** The header row and the data rows, with row numbers as a spreadsheet counts them. */
function tableOf(rows: CellRows): { header: CellValue[]; body: { row: number; cells: CellValue[] }[] } | null {
  let header: CellValue[] | null = null;
  const body: { row: number; cells: CellValue[] }[] = [];
  rows.forEach((cells, i) => {
    if (isBlank(cells) || isComment(cells)) return;
    if (!header) {
      header = cells;
      return;
    }
    body.push({ row: i + 1, cells });
  });
  return header ? { header, body } : null;
}

/** Column index per field, from the header, first match winning. */
function mapHeader<F extends string>(header: CellValue[], columns: Column<F>[]): Partial<Record<F, number>> {
  const mapping: Partial<Record<F, number>> = {};
  header.forEach((cell, index) => {
    const key = headerKey(cell);
    if (!key) return;
    const column = columns.find((c) => c.keys.includes(key));
    if (column && mapping[column.field] === undefined) mapping[column.field] = index;
  });
  return mapping;
}

function sheetNamed(sheets: WorkbookSheets, name: string): CellRows | undefined {
  const wanted = name.trim().toLowerCase();
  const found = Object.keys(sheets).find((k) => k.trim().toLowerCase() === wanted);
  return found === undefined ? undefined : sheets[found];
}

function parseCourts(cell: CellValue | undefined): { courts: CourtId[]; unknown: string[] } {
  const courts: CourtId[] = [];
  const unknown: string[] = [];
  for (const part of text(cell).split(/[\s,\/;]+/)) {
    if (!part) continue;
    const id = part.toUpperCase().replace(/^COURT/, "");
    if (COURT_IDS.has(id)) {
      if (!courts.includes(id as CourtId)) courts.push(id as CourtId);
    } else {
      unknown.push(part);
    }
  }
  return { courts, unknown };
}

function priorPlaceOf(cell: CellValue | undefined, problems: string[]): 1 | 2 | 3 | undefined {
  const s = text(cell);
  if (!s) return undefined;
  const n = integer(cell);
  if (n === 1 || n === 2 || n === 3) return n;
  problems.push(`Prior place "${s}" is not 1, 2 or 3 and was ignored.`);
  return undefined;
}

function paidOf(cell: CellValue | undefined, problems: string[]): boolean {
  const paid = yesNo(cell);
  if (paid === null) {
    problems.push(`Paid "${text(cell)}" is not yes or no; treated as unpaid.`);
    return false;
  }
  return paid;
}

// ─────────────────────────────────────────────────────────────────────────────
// Event
// ─────────────────────────────────────────────────────────────────────────────

function readEvent(rows: CellRows | undefined, problems: string[]): WorkbookEvent {
  const event: WorkbookEvent = { name: "", year: "", courts: DEFAULT_COURTS };
  if (!rows) {
    problems.push(`There is no "${SHEETS.event}" sheet. Courts A to D are assumed.`);
    return event;
  }
  let courtsGiven = false;
  for (const cells of rows) {
    if (isBlank(cells) || isComment(cells)) continue;
    const key = headerKey(cells[0]);
    const value = cells[1];
    if (EVENT_KEYS.name.includes(key)) event.name = text(value);
    else if (EVENT_KEYS.year.includes(key)) event.year = text(value);
    else if (EVENT_KEYS.courts.includes(key)) {
      const { courts, unknown } = parseCourts(value);
      for (const u of unknown) problems.push(`Event sheet: "${u}" is not a court (A to F).`);
      if (courts.length) {
        event.courts = courts;
        courtsGiven = true;
      }
    }
  }
  if (!event.year) problems.push(`Event sheet: no Year. The draw needs one for its match ids.`);
  if (!courtsGiven) problems.push(`Event sheet: no Courts row. Courts A to D are assumed.`);
  return event;
}

// ─────────────────────────────────────────────────────────────────────────────
// Divisions
// ─────────────────────────────────────────────────────────────────────────────

const FORMAT_WORDS: Record<string, BracketFormat["type"] | "double-elim"> = {
  singleelimination: "single-elim",
  singleelim: "single-elim",
  elimination: "single-elim",
  knockout: "single-elim",
  se: "single-elim",
  roundrobin: "round-robin",
  rr: "round-robin",
  matrix: "round-robin",
  league: "round-robin",
  groups: "round-robin",
  pools: "seeded-pools",
  pool: "seeded-pools",
  seededpools: "seeded-pools",
  poolsintoknockout: "seeded-pools",
  seeded: "seeded",
  seeding: "seeded",
  doubleelimination: "double-elim",
  doubleelim: "double-elim",
};

/** The words the template lists as accepted, for its guidance line. */
export const FORMAT_CHOICES = ["single elimination", "round robin", "pools", "seeded"];

function readFormat(
  cells: CellValue[],
  at: Partial<Record<DivisionField, number>>,
  event: WorkbookEvent,
  problems: string[]
): BracketFormat | undefined {
  const cell = (field: DivisionField) => (at[field] === undefined ? undefined : cells[at[field]!]);

  const word = headerKey(cell("format"));
  if (!word) return undefined;
  const type = FORMAT_WORDS[word];
  if (!type) {
    problems.push(`Format "${text(cell("format"))}" is not one of: ${FORMAT_CHOICES.join(", ")}. A format will be proposed instead.`);
    return undefined;
  }
  if (type === "double-elim") {
    problems.push(`Double elimination is not drawn by this tool. A format will be proposed instead.`);
    return undefined;
  }

  const { courts, unknown } = parseCourts(cell("courts"));
  for (const u of unknown) problems.push(`"${u}" is not a court (A to F).`);
  for (const c of courts) {
    if (!event.courts.includes(c)) problems.push(`Court ${c} is not on the Event sheet's list (${event.courts.join(", ")}).`);
  }
  const first = courts[0] ?? event.courts[0] ?? "A";

  const finalWord = headerKey(cell("final"));
  const finalStage: BracketFormat["finalStage"] =
    ["end", "endoftournament", "last", "held", "heldtotheend", "atend", "endofday"].includes(finalWord)
      ? "end-of-tournament"
      : "inline";

  const third = yesNo(cell("thirdPlace"));
  if (third === null) problems.push(`Third place "${text(cell("thirdPlace"))}" is not yes or no; no third-place match.`);
  const thirdPlace = third === true;

  const advance = integer(cell("advance"));

  if (type === "single-elim") {
    const on = courts.length ? courts : [first];
    if (on.length > SPLIT_LABELS.length) problems.push(`Only ${SPLIT_LABELS.length} splits are possible; extra courts ignored.`);
    return {
      type,
      splits: on.slice(0, SPLIT_LABELS.length).map((court, i) => ({ label: SPLIT_LABELS[i], court })),
      finalStage,
      thirdPlace,
    };
  }

  if (courts.length > 1) problems.push(`A ${text(cell("format"))} division runs on one court; ${first} is used.`);

  if (type === "round-robin") {
    const groups = integer(cell("groups")) ?? 1;
    if (groups < 1) problems.push(`Groups "${text(cell("groups"))}" makes no sense; one group is used.`);
    const g = Math.max(1, groups);
    const knockoutWord = headerKey(cell("knockout"));
    const knockout: Extract<BracketFormat, { type: "round-robin" }>["knockout"] =
      ["none", "no", "nothing"].includes(knockoutWord)
        ? "none"
        : knockoutWord === "final"
          ? "final"
          : ["semis", "semisandfinal", "semifinals", "semifinalsandfinal", "semisfinal"].includes(knockoutWord)
            ? "semis-and-final"
            : g > 1
              ? "semis-and-final"
              : "final";
    if (knockoutWord && !["none", "no", "nothing", "final", "semis", "semisandfinal", "semifinals", "semifinalsandfinal", "semisfinal"].includes(knockoutWord)) {
      problems.push(`Knockout "${text(cell("knockout"))}" is not none, final, or semis and final; "${knockout}" is used.`);
    }
    return { type, court: first, groups: g, advancePerGroup: advance ?? 2, knockout, finalStage };
  }

  if (type === "seeded-pools") {
    const size = integer(cell("poolSize"));
    if (size !== null && size !== 3 && size !== 4) problems.push(`Pool size "${size}" is not 3 or 4; pools of 4 are used.`);
    const poolSize: 3 | 4 = size === 3 ? 3 : 4;
    if (advance !== null && advance !== 1 && advance !== 2) problems.push(`Advance "${advance}" per pool is not 1 or 2; 2 is used.`);
    const advancePerPool: 1 | 2 = advance === 1 ? 1 : 2;
    return { type, court: first, poolSize, advancePerPool, finalStage, thirdPlace };
  }

  return { type: "seeded", court: first, seedingMatches: "round-robin", seedCount: advance ?? 4, finalStage };
}

function readDivisions(rows: CellRows | undefined, event: WorkbookEvent, problems: string[]): WorkbookDivision[] {
  if (!rows) {
    problems.push(`There is no "${SHEETS.divisions}" sheet, so nothing can be drawn.`);
    return [];
  }
  const table = tableOf(rows);
  if (!table) {
    problems.push(`The ${SHEETS.divisions} sheet has no header row.`);
    return [];
  }
  const at = mapHeader(table.header, DIVISION_COLUMNS);
  if (at.name === undefined) {
    problems.push(`The ${SHEETS.divisions} sheet has no "Division" column.`);
    return [];
  }

  const divisions: WorkbookDivision[] = [];
  const ids = new Set<string>();
  table.body.forEach(({ row, cells }, order) => {
    const cell = (field: DivisionField) => (at[field] === undefined ? undefined : cells[at[field]!]);
    const own: string[] = [];
    const name = text(cell("name"));
    if (!name) {
      problems.push(`${SHEETS.divisions} row ${row} has no name and was skipped.`);
      return;
    }
    let id = slug(name) || `division-${row}`;
    if (ids.has(id)) {
      own.push(`Another division is also called "${name}". Rows on the other sheets cannot tell them apart.`);
      let n = 2;
      while (ids.has(`${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    ids.add(id);

    const kindWord = headerKey(cell("kind"));
    const kind: Division["kind"] = ["team", "teams"].includes(kindWord) ? "team" : "individual";
    if (kindWord && kind === "individual" && !["individual", "single", "singles", "person"].includes(kindWord)) {
      own.push(`Kind "${text(cell("kind"))}" is not individual or team; individual is assumed.`);
    }

    let teamSize: 3 | 5 | undefined;
    const size = integer(cell("teamSize"));
    if (size === 3 || size === 5) teamSize = size;
    else if (size !== null) own.push(`Team size "${size}" is not 3 or 5; the usual size for the division is used.`);

    const format = readFormat(cells, at, event, own);
    const shortName = text(cell("shortName"));

    divisions.push({
      id,
      name,
      ...(shortName ? { shortName } : {}),
      kind,
      order: (order + 1) * 10,
      status: "active",
      eligibility: {},
      ...(teamSize ? { teamSize } : {}),
      ...(format ? { format } : {}),
      specialRules: [],
      row,
      formatGiven: Boolean(format),
      problems: own,
    });
  });
  return divisions;
}

// ─────────────────────────────────────────────────────────────────────────────
// Entrants and teams
// ─────────────────────────────────────────────────────────────────────────────

/** How a Division cell finds its division: by name, short name or id, spelling loosely. */
function divisionIndex(divisions: WorkbookDivision[]): Map<string, WorkbookDivision> {
  const index = new Map<string, WorkbookDivision>();
  for (const d of divisions) {
    for (const key of [headerKey(d.name), headerKey(d.shortName), headerKey(d.id)]) {
      if (key && !index.has(key)) index.set(key, d);
    }
  }
  return index;
}

function readEntrants(
  rows: CellRows | undefined,
  divisions: WorkbookDivision[],
  problems: string[]
): WorkbookEntrant[] {
  if (!rows) {
    problems.push(`There is no "${SHEETS.entrants}" sheet.`);
    return [];
  }
  const table = tableOf(rows);
  if (!table) {
    problems.push(`The ${SHEETS.entrants} sheet has no header row.`);
    return [];
  }
  const at = mapHeader(table.header, ENTRANT_COLUMNS);
  const hasName = at.name !== undefined || (at.firstName !== undefined && at.lastName !== undefined);
  if (!hasName) {
    problems.push(`The ${SHEETS.entrants} sheet needs "First name" and "Last name" columns, or one "Name" column.`);
    return [];
  }
  for (const field of ["club", "grade", "division"] as const) {
    if (at[field] === undefined) {
      problems.push(`The ${SHEETS.entrants} sheet has no "${ENTRANT_COLUMNS.find((c) => c.field === field)!.title}" column.`);
    }
  }
  const byName = divisionIndex(divisions);

  const entrants: WorkbookEntrant[] = [];
  for (const { row, cells } of table.body) {
    const cell = (field: EntrantField) => (at[field] === undefined ? undefined : cells[at[field]!]);
    const own: string[] = [];

    let firstName: string;
    let lastName: string;
    if (at.firstName !== undefined && at.lastName !== undefined && (text(cell("firstName")) || text(cell("lastName")))) {
      firstName = text(cell("firstName"));
      lastName = text(cell("lastName"));
    } else {
      ({ firstName, lastName } = splitName(text(cell("name"))));
    }
    if (!firstName && !lastName) {
      problems.push(`${SHEETS.entrants} row ${row} has no name and was skipped.`);
      continue;
    }
    if (!lastName) own.push(`Only one name was given; it is printed as a surname.`);
    const label = [firstName, lastName].filter(Boolean).join(" ");

    const club = text(cell("club"));
    if (!club) own.push(`No club. The draw keeps clubmates apart, and cannot for this person.`);

    const gradeText = text(cell("grade"));
    const parsed = parseRank(gradeText);
    const grade = parsed?.grade ?? null;
    if (grade === null) {
      own.push(
        gradeText
          ? `Grade "${gradeText}" could not be read and was NOT guessed. Seeded as ungraded until it is fixed.`
          : `No grade. Seeded as ungraded until one is given.`
      );
    }
    const rankValue = RANK_VALUE[grade ?? "none"];

    let divisionId: string | undefined;
    const divisionText = text(cell("division"));
    if (divisionText) {
      const division = byName.get(headerKey(divisionText));
      if (!division) own.push(`Division "${divisionText}" is not on the ${SHEETS.divisions} sheet. Not drawn.`);
      else if (division.kind === "team") own.push(`"${division.name}" is a team division; teams go on the ${SHEETS.teams} sheet. Not drawn.`);
      else divisionId = division.id;
    } else {
      own.push(`No division. Not drawn.`);
    }

    const priorPlace = priorPlaceOf(cell("priorPlace"), own);
    const paid = paidOf(cell("paid"), own);

    let split: SplitLabel | undefined;
    const splitText = text(cell("split")).toUpperCase();
    if (splitText) {
      if ((SPLIT_LABELS as readonly string[]).includes(splitText)) split = splitText as SplitLabel;
      else own.push(`Split "${splitText}" is not a letter A to F and was ignored.`);
    }
    let line: number | undefined;
    const lineText = text(cell("line"));
    if (lineText) {
      const n = integer(cell("line"));
      if (n !== null && n >= 1) line = n;
      else own.push(`Line "${lineText}" is not a line number counted from the top of the sheet and was ignored.`);
    }
    const notes = text(cell("notes"));

    entrants.push({
      row,
      firstName,
      lastName,
      label,
      club,
      grade,
      rankValue,
      ...(divisionId ? { divisionId } : {}),
      ...(priorPlace ? { priorPlace } : {}),
      paid,
      ...(split ? { split } : {}),
      ...(line ? { line } : {}),
      ...(notes ? { notes } : {}),
      problems: own,
    });
  }
  return entrants;
}

function readTeams(rows: CellRows | undefined, divisions: WorkbookDivision[], problems: string[]): WorkbookTeam[] {
  if (!rows) {
    // Optional: an event with no team division has no reason to have the sheet.
    if (divisions.some((d) => d.kind === "team")) {
      problems.push(`There is a team division but no "${SHEETS.teams}" sheet, so no teams are drawn.`);
    }
    return [];
  }
  const table = tableOf(rows);
  if (!table) return [];
  const at = mapHeader(table.header, TEAM_COLUMNS);
  for (const field of ["club", "team", "division"] as const) {
    if (at[field] === undefined) {
      problems.push(`The ${SHEETS.teams} sheet has no "${TEAM_COLUMNS.find((c) => c.field === field)!.title}" column.`);
    }
  }
  const byName = divisionIndex(divisions);

  const teams: WorkbookTeam[] = [];
  const labels = new Set<string>();
  for (const { row, cells } of table.body) {
    const cell = (field: TeamField) => (at[field] === undefined ? undefined : cells[at[field]!]);
    const own: string[] = [];
    const club = text(cell("club"));
    const name = text(cell("team"));
    if (!club && !name) {
      problems.push(`${SHEETS.teams} row ${row} has no club and no team name and was skipped.`);
      continue;
    }
    if (!club) own.push(`No club. The draw cannot keep this team apart from its clubmates.`);
    const label = !name ? club : name.toUpperCase().startsWith(club.toUpperCase()) ? name : `${club} ${name}`;
    if (labels.has(label)) own.push(`Another team is also called "${label}".`);
    labels.add(label);

    let divisionId: string | undefined;
    const divisionText = text(cell("division"));
    if (divisionText) {
      const division = byName.get(headerKey(divisionText));
      if (!division) own.push(`Division "${divisionText}" is not on the ${SHEETS.divisions} sheet. Not drawn.`);
      else if (division.kind !== "team") own.push(`"${division.name}" is an individual division; people go on the ${SHEETS.entrants} sheet. Not drawn.`);
      else divisionId = division.id;
    } else {
      own.push(`No division. Not drawn.`);
    }

    const priorPlace = priorPlaceOf(cell("priorPlace"), own);
    const paid = paidOf(cell("paid"), own);
    teams.push({
      row,
      club,
      name,
      label,
      ...(divisionId ? { divisionId } : {}),
      ...(priorPlace ? { priorPlace } : {}),
      paid,
      problems: own,
    });
  }
  return teams;
}

// ─────────────────────────────────────────────────────────────────────────────
// The whole file
// ─────────────────────────────────────────────────────────────────────────────

export function readWorkbook(sheets: WorkbookSheets): WorkbookRead {
  const problems: string[] = [];
  const event = readEvent(sheetNamed(sheets, SHEETS.event), problems);
  const divisions = readDivisions(sheetNamed(sheets, SHEETS.divisions), event, problems);
  const entrants = readEntrants(sheetNamed(sheets, SHEETS.entrants), divisions, problems);
  const teams = readTeams(sheetNamed(sheets, SHEETS.teams), divisions, problems);
  return { event, divisions, entrants, teams, problems };
}

/** How many rows carry a problem of their own — the number the screen shows first. */
export function rowsWithProblems(read: WorkbookRead): number {
  return (
    read.divisions.filter((d) => d.problems.length).length +
    read.entrants.filter((e) => e.problems.length).length +
    read.teams.filter((t) => t.problems.length).length
  );
}
