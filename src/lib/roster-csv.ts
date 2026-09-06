import { csvRow } from "@/lib/csv";
import type { RankGrade, ShogoTitle } from "@/types";

/**
 * Reading a club's own spreadsheet into the roster portal.
 *
 * A rep with thirty members to enter has them in a spreadsheet already. Retyping
 * that into a form, one card at a time, is the actual cost of the dojo-entry
 * path, and it is the reason a club secretary emails the organizers a file
 * instead — which is how a roster full of names and grades ends up in an inbox
 * and then in three volunteers' download folders.
 *
 * So this is a **typing-saver, not a second entry path**, and the distinction is
 * load-bearing:
 *
 *   - It produces *drafts for the rep to review*, never a submission. Nothing it
 *     returns has been written anywhere; the rep still presses the button.
 *   - It never carries a dojo. `createDojoEntry` stamps that from the session,
 *     and a column here would be an invitation to enter another club's people
 *     by editing a spreadsheet.
 *   - It touches nothing about the waiver. Whichever `dojoEntryWaiver` mode the
 *     event chose runs afterwards exactly as it does for a hand-typed entry.
 *
 * **Nothing is ever refused for being unreadable.** A row whose grade cannot be
 * parsed still arrives, carrying a sentence saying so, because a file rejected
 * at the door tells the rep nothing about which of their thirty rows was wrong.
 * That is the same position `DrawResult.problems` takes: something a person can
 * see and fix beats an error message.
 *
 * Pure — no React, no Firestore, no `File` — so `npm run verify:roster-csv` can
 * check every rule below against strings. The browser reads the file and hands
 * the text in.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Reading the file
// ─────────────────────────────────────────────────────────────────────────────

/**
 * RFC 4180, and only RFC 4180.
 *
 * `lib/csv.ts` writes this format and deliberately took no dependency to do it;
 * reading it back is the same size of problem. Quoted fields may contain commas,
 * newlines and doubled quotes, and that is the whole grammar.
 *
 * A trailing newline does not produce a final empty row, and a row of nothing
 * but empty cells is dropped — spreadsheets export both, constantly, and
 * neither is a person.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  // A byte-order mark from Excel becomes part of the first header otherwise,
  // and the mapper then cannot match a column it can plainly see.
  const input = text.replace(/^﻿/, "");

  for (let i = 0; i < input.length; i += 1) {
    const c = input[i];

    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      // `\r\n` is one break, not two.
      if (c === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }

  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter(
    (r) =>
      // Not blank, and not a comment. See `COMMENT_PREFIX`.
      r.some((cell) => cell.trim() !== "") && !r[0]?.trim().startsWith(COMMENT_PREFIX)
  );
}

/**
 * A row the reader skips entirely.
 *
 * This exists so the downloadable template can carry worked examples and the
 * accepted spelling of every column *inside the file itself*, where somebody
 * filling it in will actually see them, without those lines arriving as
 * competitors when the rep forgets to delete them. A template that has to be
 * cleaned up before it is safe is a template that will one day enter a person
 * called "Example — delete this row".
 */
export const COMMENT_PREFIX = "#";

/** RFC 4180's line ending, and what Excel expects — as `lib/csv.ts` writes. */
const CRLF = "\r\n";

// ─────────────────────────────────────────────────────────────────────────────
// Ranks
// ─────────────────────────────────────────────────────────────────────────────

/** Japanese numerals as they turn up in a club's own spreadsheet. */
const JAPANESE_NUMBER: Record<string, number> = {
  sho: 1, ichi: 1, ni: 2, san: 3, yon: 4, shi: 4, go: 5, roku: 6, nana: 7, shichi: 7, hachi: 8,
  ik: 1, ni_: 2, sam: 3,
};

const TITLES: ShogoTitle[] = ["Renshi", "Kyoshi", "Hanshi"];

export interface ParsedRank {
  grade: RankGrade;
  title?: ShogoTitle;
}

/**
 * `"3 dan"`, `"Sandan"`, `"3D"`, `"3-dan"`, `"ikkyu"`, `"Kyoshi 7 Dan"` — and
 * **`null` for anything it is not sure about.**
 *
 * The refusal is the important half. A grade that cannot be read must never
 * quietly become `"none"`: mudansha is a real answer, it seeds last, and a 5 Dan
 * dropped into a beginners' division by a silent default is the worst thing this
 * importer could produce. `null` means "ask the rep", and the row says so.
 *
 * An empty cell is also `null` rather than mudansha, for the same reason —
 * "they left it blank" and "they are ungraded" are different facts and the file
 * cannot tell them apart.
 */
export function parseRank(text: string | undefined): ParsedRank | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;

  const lower = raw.toLowerCase();

  // A title can sit in front of a grade — "Kyoshi 7 Dan" — or on its own, which
  // is not a grade and cannot be turned into one.
  const title = TITLES.find((t) => lower.includes(t.toLowerCase()));
  const withoutTitle = title ? lower.replace(title.toLowerCase(), " ") : lower;

  const grade = parseGrade(withoutTitle);
  if (!grade) return null;
  return title ? { grade, title } : { grade };
}

function parseGrade(text: string): RankGrade | null {
  // Every dash people actually type, ASCII first — a class of only the Unicode
  // dashes silently left "3-dan" joined and unreadable.
  const s = text.replace(/[.\-‐-―]/g, " ").replace(/\s+/g, " ").trim();

  if (/^(mudansha|no rank|none|ungraded|unranked)$/.test(s)) return "none";
  if (/below\s*1\s*kyu|below\s*ikkyu/.test(s)) return "below-1-kyu";

  // "3 dan", "3dan", "3 d", "3d", "sandan", "san dan"
  const digit = s.match(/(\d+)\s*(dan|kyu|d\b|k\b|q\b)/);
  if (digit) {
    const n = Number(digit[1]);
    const kind = digit[2].startsWith("d") ? "dan" : "kyu";
    return gradeFor(n, kind);
  }

  const word = s.match(/([a-z]+)\s*(dan|kyu)/);
  if (word) {
    const n = JAPANESE_NUMBER[word[1]] ?? JAPANESE_NUMBER[word[1].replace(/[kmp]$/, "")];
    if (n) return gradeFor(n, word[2] as "dan" | "kyu");
  }

  // "ikkyu", "sankyu", "nidan" — no separator at all.
  const joined = s.match(/^(sho|ik|ichi|ni|san|sam|yon|shi|go|roku|nana|shichi|hachi)(dan|kyu)$/);
  if (joined) {
    const n = JAPANESE_NUMBER[joined[1]];
    if (n) return gradeFor(n, joined[2] as "dan" | "kyu");
  }

  return null;
}

function gradeFor(n: number, kind: "dan" | "kyu"): RankGrade | null {
  if (kind === "dan" && n >= 1 && n <= 8) return `${n}-dan` as RankGrade;
  if (kind === "kyu" && n >= 1 && n <= 6) return `${n}-kyu` as RankGrade;
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// The columns a file can carry
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a column can be mapped to.
 *
 * **No dojo, and no waiver.** Both absences are deliberate and are the reason
 * this importer cannot widen into a second entry path — see the note at the top.
 */
export type ImportField =
  | "firstName"
  | "lastName"
  | "fullName"
  | "email"
  | "phone"
  | "street1"
  | "street2"
  | "city"
  | "state"
  | "postalCode"
  | "country"
  | "rank"
  | "age"
  | "days"
  | "individualDivision"
  | "teamDivision"
  | "notes"
  /** A meal item, keyed by price-item id: `meal:sat-lunch`. */
  | `meal:${string}`;

export interface ColumnMapping {
  /** Column index → what it is. Unlisted columns are ignored, not an error. */
  [columnIndex: number]: ImportField;
}

/** Header spellings that reliably mean one field, lowercased and trimmed. */
const HEADER_HINTS: { field: ImportField; matches: RegExp }[] = [
  { field: "firstName", matches: /^(first|given|forename)\s*(name)?$/ },
  { field: "lastName", matches: /^(last|family|sur)\s*(name)?$/ },
  { field: "fullName", matches: /^(full\s*)?name$/ },
  { field: "email", matches: /^e-?mail(\s*address)?$/ },
  { field: "phone", matches: /^(phone|mobile|cell|telephone)(\s*(number|no\.?))?$/ },
  { field: "street1", matches: /^(street|address|address\s*(line\s*)?1|street\s*address)$/ },
  { field: "street2", matches: /^(address\s*(line\s*)?2|apartment|apt|suite|unit)$/ },
  { field: "city", matches: /^(city|town)$/ },
  { field: "state", matches: /^(state|province|state\s*\/?\s*province|county|region)$/ },
  { field: "postalCode", matches: /^(postal\s*code|post\s*code|postcode|zip(\s*code)?)$/ },
  { field: "country", matches: /^country$/ },
  { field: "rank", matches: /^(rank|grade|dan\/?kyu|kyu\/?dan)$/ },
  { field: "age", matches: /^(age|age\s*(group|band|division|category))$/ },
  { field: "days", matches: /^(days?|attending|attendance)$/ },
  { field: "individualDivision", matches: /^(individual\s*)?division$/ },
  { field: "teamDivision", matches: /^team\s*division$/ },
  { field: "notes", matches: /^(notes?|comments?)$/ },
];

export interface MealColumn {
  priceItemId: string;
  label: string;
  /** Option labels this item offers, if it offers a choice. */
  options: { id: string; label: string }[];
}

export interface ImportVocabulary {
  ageOptions: { id: string; label: string }[];
  days: { id: string; label: string }[];
  meals: MealColumn[];
  divisions: { id: string; name: string }[];
}

/**
 * A first guess at what each column is, from its header.
 *
 * A guess and nothing more — the rep confirms it on screen before anything is
 * imported. It exists so the common file, whose headers say "Name" and "Rank",
 * needs no confirming at all beyond a glance.
 */
export function guessMapping(header: string[], vocabulary: ImportVocabulary): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<ImportField>();

  header.forEach((raw, index) => {
    const name = raw.trim().toLowerCase();
    if (!name) return;

    const hint = HEADER_HINTS.find((h) => h.matches.test(name));
    if (hint && !used.has(hint.field)) {
      mapping[index] = hint.field;
      used.add(hint.field);
      return;
    }

    // A meal item matches on its own label — "Saturday lunch" — so a file
    // exported from last year's roster lines up without being told to.
    const meal = vocabulary.meals.find((m) => m.label.trim().toLowerCase() === name);
    if (meal) mapping[index] = `meal:${meal.priceItemId}`;
  });

  return mapping;
}

// ─────────────────────────────────────────────────────────────────────────────
// One row, read
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A person as the file describes them, with everything it could not resolve
 * said out loud.
 *
 * Deliberately **not** a `ParticipantDraft`. That type lives beside the form in
 * `app/register/form-model.ts`, and a module under `lib/` reaching into `app/`
 * would invert the layering the whole repository depends on. The roster screen
 * maps this into a draft, which is a dozen lines and keeps the direction of
 * dependency honest — and leaves this module usable by anything else that ever
 * needs to read a roster file.
 */
export interface ImportedPerson {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  /** Present only when the file carried a street line — see `readPerson`. */
  address?: {
    street1: string;
    street2?: string;
    city: string;
    state: string;
    postalCode: string;
    country?: string;
  };
  rankGrade?: RankGrade;
  rankTitle?: ShogoTitle;
  ageOptionId?: string;
  dayIds: string[];
  meals: { priceItemId: string; optionId?: string; quantity: number }[];
  individualDivisionId?: string;
  teamDivisionId?: string;
  notes?: string;
  /** Sentences for the rep. A row with problems still arrives. */
  problems: string[];
}

export interface ImportResult {
  people: ImportedPerson[];
  /** Problems with the file itself rather than with a row. */
  problems: string[];
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * `"Kenji Oda"` → first and last. `"Oda, Kenji"` → the same.
 *
 * Everything after the first token is the surname, because a surname is far
 * more likely to be two words than a given name is — and the reverse split cuts
 * a particled or hyphenated surname in half, which puts a wrong name on a
 * bracket sheet.
 */
export function splitName(full: string): { firstName: string; lastName: string } {
  const text = full.trim().replace(/\s+/g, " ");
  if (!text) return { firstName: "", lastName: "" };

  if (text.includes(",")) {
    const [last, first] = text.split(",", 2);
    return { firstName: (first ?? "").trim(), lastName: last.trim() };
  }

  const parts = text.split(" ");
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

/** `"sat, sun"`, `"Saturday and Sunday"`, `"Sat/Sun"` → day ids. */
function parseDays(text: string, days: ImportVocabulary["days"]): { ids: string[]; unknown: string[] } {
  const tokens = text.split(/[,;/|]|\band\b/i).map((t) => t.trim()).filter(Boolean);
  const ids: string[] = [];
  const unknown: string[] = [];

  for (const token of tokens) {
    const t = norm(token);
    const match = days.find(
      (d) => norm(d.id) === t || norm(d.label) === t || norm(d.label).startsWith(t) || t.startsWith(norm(d.id))
    );
    if (match) {
      if (!ids.includes(match.id)) ids.push(match.id);
    } else {
      unknown.push(token);
    }
  }

  return { ids, unknown };
}

/** `"yes"`, `"y"`, `"1"`, `"x"`, `"true"` — a tick in a spreadsheet. */
function isTick(value: string): boolean {
  return /^(y|yes|1|x|true|✓|✔)$/i.test(value.trim());
}

export function readRoster(
  rows: string[][],
  mapping: ColumnMapping,
  vocabulary: ImportVocabulary
): ImportResult {
  const problems: string[] = [];
  if (!rows.length) return { people: [], problems: ["That file has no rows in it."] };

  const fields = new Set(Object.values(mapping));
  if (!fields.has("fullName") && !(fields.has("firstName") && fields.has("lastName"))) {
    problems.push("No name column is mapped, so there is nobody to enter.");
  }

  const body = rows.slice(1);
  const people = body.map((row) => readPerson(row, mapping, vocabulary));
  return { people, problems };
}

function readPerson(
  row: string[],
  mapping: ColumnMapping,
  vocabulary: ImportVocabulary
): ImportedPerson {
  const cell = (field: ImportField): string => {
    const index = Object.keys(mapping).find((i) => mapping[Number(i)] === field);
    return index === undefined ? "" : (row[Number(index)] ?? "").trim();
  };

  const person: ImportedPerson = { firstName: "", lastName: "", dayIds: [], meals: [], problems: [] };

  const full = cell("fullName");
  if (full) {
    const split = splitName(full);
    person.firstName = split.firstName;
    person.lastName = split.lastName;
  } else {
    person.firstName = cell("firstName");
    person.lastName = cell("lastName");
  }
  if (!person.firstName && !person.lastName) person.problems.push("No name in this row.");

  const email = cell("email");
  if (email) person.email = email;
  const phone = cell("phone");
  if (phone) person.phone = phone;
  const notes = cell("notes");
  if (notes) person.notes = notes;

  /*
   * All or nothing, keyed on the street line.
   *
   * `addressSchema` refuses a half-filled address, so assembling one from
   * whichever cells happened to be filled would produce a submission the server
   * rejects as malformed rather than one the rep can see is incomplete. With no
   * street there is no address, and the card shows the fields as missing — which
   * is the state a half-typed card is already in.
   */
  const street1 = cell("street1");
  if (street1) {
    person.address = {
      street1,
      ...(cell("street2") ? { street2: cell("street2") } : {}),
      city: cell("city"),
      state: cell("state"),
      postalCode: cell("postalCode"),
      ...(cell("country") ? { country: cell("country") } : {}),
    };
  }

  const rankText = cell("rank");
  if (rankText) {
    const rank = parseRank(rankText);
    if (rank) {
      person.rankGrade = rank.grade;
      if (rank.title) person.rankTitle = rank.title;
    } else {
      // Named rather than defaulted. See `parseRank`.
      person.problems.push(`"${rankText}" is not a grade this could read — set it by hand.`);
    }
  }

  const ageText = cell("age");
  if (ageText) {
    const age = vocabulary.ageOptions.find(
      (a) => norm(a.id) === norm(ageText) || norm(a.label) === norm(ageText)
    );
    if (age) person.ageOptionId = age.id;
    else person.problems.push(`"${ageText}" is not one of the age choices — set it by hand.`);
  }

  const daysText = cell("days");
  if (daysText) {
    const { ids, unknown } = parseDays(daysText, vocabulary.days);
    person.dayIds = ids;
    for (const u of unknown) person.problems.push(`"${u}" is not one of the event's days.`);
  }

  for (const [key, field] of [
    ["individualDivision", "individualDivisionId"],
    ["teamDivision", "teamDivisionId"],
  ] as const) {
    const text = cell(key);
    if (!text) continue;
    const division = vocabulary.divisions.find((d) => norm(d.name) === norm(text) || d.id === text);
    if (division) person[field] = division.id;
    else person.problems.push(`"${text}" is not one of this event's divisions.`);
  }

  for (const meal of vocabulary.meals) {
    const text = cell(`meal:${meal.priceItemId}`);
    if (!text) continue;

    if (!meal.options.length) {
      if (isTick(text)) person.meals.push({ priceItemId: meal.priceItemId, quantity: 1 });
      continue;
    }

    const option = meal.options.find((o) => norm(o.label) === norm(text) || o.id === text);
    if (option) {
      person.meals.push({ priceItemId: meal.priceItemId, optionId: option.id, quantity: 1 });
    } else if (isTick(text)) {
      // A tick against an item that needs a choice is an order with the choice
      // missing — worth saying, because the alternative is silently picking one.
      person.problems.push(`${meal.label} needs a choice, not a tick.`);
    } else {
      person.problems.push(`"${text}" is not a choice offered for ${meal.label}.`);
    }
  }

  return person;
}

/** How many rows need a person's attention before the batch can be entered. */
export function rowsNeedingAttention(people: ImportedPerson[]): number {
  return people.filter((p) => p.problems.length > 0).length;
}

/** The grades this file used that could not be read, each named once. */
export function unreadableGrades(people: ImportedPerson[]): string[] {
  const found = new Set<string>();
  for (const person of people) {
    for (const problem of person.problems) {
      const m = problem.match(/^"([^"]+)" is not a grade/);
      if (m) found.add(m[1]);
    }
  }
  return [...found];
}

// ─────────────────────────────────────────────────────────────────────────────
// The template
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A blank roster file, shaped for *this* event.
 *
 * The single most valuable thing here, and the reason is a real failure rather
 * than a nicety: the first file tried against a live event said "18 and over"
 * in its age column, and that event's age options are individual years. Every
 * row flagged. Nothing was wrong with the importer and nothing was wrong with
 * the file — they simply came from different vocabularies, and no amount
 * of forgiving matching fixes that, because the app cannot know that "Adult"
 * means 18 through 99 here and 16 through 40 somewhere else.
 *
 * So the file is generated from the event's own days, ages, meals and
 * divisions. The header row is exactly what `guessMapping` recognises, and the
 * accepted values are written into the file as comment rows, which
 * `parseCsv` skips — so the guidance sits where somebody filling it in will
 * read it, and costs nothing if they leave it there.
 *
 * CSV rather than a real `.xlsx`: it opens in Excel, Numbers and Sheets by
 * double-clicking, and `lib/csv.ts` already makes the case for taking no
 * dependency to produce one.
 */
export function rosterTemplate(
  vocabulary: ImportVocabulary,
  eventName: string,
  /**
   * What this event asks for — `lib/collection-policy.ts`.
   *
   * Without it the template omitted the very columns the event requires, so a
   * file made from it could never produce a complete entry: every card arrived
   * needing an email and an address that the file had nowhere to put. A
   * template that cannot be filled in correctly is worse than none, because it
   * looks official.
   *
   * Email is always here and is not a choice — a registration cannot exist
   * without one.
   */
  collect: { address: boolean; phone: boolean } = { address: true, phone: true }
): string {
  const header = ["First name", "Last name", "Email"];
  if (collect.phone) header.push("Phone");
  if (collect.address) header.push("Street", "City", "State", "Postal code");
  header.push("Grade", "Age", "Days");
  for (const meal of vocabulary.meals) header.push(meal.label);
  header.push("Individual division", "Team division", "Notes");

  const say = (text: string) => [`${COMMENT_PREFIX} ${text}`];

  const ages = vocabulary.ageOptions.map((a) => a.label);
  const agesSaid =
    ages.length > 8 ? `${ages[0]} to ${ages[ages.length - 1]}` : ages.join(" / ");

  const lines: (string[] | string)[] = [
    header,
    ...say(`Roster for ${eventName}. Fill in one row per person and upload this file.`),
    ...say(`Lines starting with ${COMMENT_PREFIX} are ignored — leave them or delete them.`),
    ...say("Your club is taken from your sign-in, so there is no column for it."),
    ...say(
      "Every person needs an email address — it is how they are sent the link to sign their own waiver."
    ),
    ...say(""),
    ...say("Grade — 3 dan / sandan / 3-dan / 1 kyu / ikkyu / mudansha. Shogo titles are fine: Kyoshi 7 Dan."),
    ...say(`Age — ${agesSaid}`),
    ...say(
      `Days — ${vocabulary.days.map((d) => d.id).join(" / ")}` +
        `${vocabulary.days.length > 1 ? ', several separated by commas: "' + vocabulary.days.slice(0, 2).map((d) => d.id).join(",") + '"' : ""}`
    ),
  ];

  for (const meal of vocabulary.meals) {
    lines.push(
      ...say(
        meal.options.length
          ? `${meal.label} — ${meal.options.map((o) => o.label).join(" / ")}, or leave blank`
          : `${meal.label} — yes, or leave blank`
      )
    );
  }

  if (vocabulary.divisions.length) {
    lines.push(...say(`Divisions — ${vocabulary.divisions.map((d) => d.name).join(" / ")}`));
  }

  // A worked row, using this event's real vocabulary rather than invented
  // words, so the shape of an answer is visible beside the rule about it.
  /*
   * The middle age rather than the first, and the first two days rather than
   * one.
   *
   * An event whose ages are individual years starts at 5, and an example row
   * reading "Kenji, Oda, 3 dan, 5" is a 3 Dan five-year-old — which teaches the
   * wrong thing about the column and makes the whole file look unconsidered.
   * The midpoint is a real option whatever shape the list is.
   */
  const example = ["Kenji", "Oda", "kenji.oda@example.com"];
  if (collect.phone) example.push("555-0101");
  if (collect.address) example.push("1 Sample Street", "Springfield", "MA", "02134");
  example.push(
    "3 dan",
    ages[Math.floor(ages.length / 2)] ?? ages[0] ?? "",
    vocabulary.days.slice(0, 2).map((d) => d.id).join(",")
  );
  /*
   * Meals are left blank in the example, and the guidance lines above say what
   * each one accepts.
   *
   * Ticking them all produced a row that orders Monday lunch while attending
   * only Saturday and Sunday — which the server correctly refuses with "you are
   * not attending that day". An example that cannot be submitted is worse than
   * an incomplete one: it teaches the format and then fails, and the person
   * reading it has no way to tell which half was wrong. The same reason the
   * division column is blank.
   */
  for (let i = 0; i < vocabulary.meals.length; i += 1) example.push("");
  /*
   * The division is left blank in the example, and the guidance line above
   * lists them instead.
   *
   * Filling it took the first division, which paired the example's age with
   * whichever division happens to sort first — a 52-year-old in "Freshman
   * Youth". The example is teaching the *shape* of an answer, and one that
   * reads as nonsense teaches doubt about the rest of the row.
   */
  example.push("", "", "");
  lines.push(...say("Example:"), [`${COMMENT_PREFIX} ${example[0]}`, ...example.slice(1)]);

  return lines
    .map((line) => (typeof line === "string" ? line : csvRow(line)))
    .join(CRLF)
    .concat(CRLF);
}
