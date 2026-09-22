/**
 * What a spreadsheet cell says, once the file format is out of the way.
 *
 * Pure. The file itself is read by `lib/workbook-file.ts`, which hands every
 * cell over as one of the four values below and nothing else — the same split
 * as `roster-csv.ts` and its upload handler, so everything that decides
 * anything can be checked by `npm run verify:workbook` without a file on disk.
 */
import type { DateString } from "@/types";

/** A cell as this module sees it. A date arrives as a serial number. */
export type CellValue = string | number | boolean | null;

/** One sheet: rows of cells, header included, comment lines included. */
export type CellRows = CellValue[][];

/** The cell as text, trimmed. A number prints as a number, a blank as "". */
export function text(cell: CellValue | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "boolean") return cell ? "yes" : "no";
  if (typeof cell === "number") return Number.isInteger(cell) ? String(cell) : String(cell);
  return cell.trim();
}

/** A whole number, or `null` for a blank or anything that is not one. */
export function integer(cell: CellValue | undefined): number | null {
  const s = text(cell);
  if (!/^-?\d+$/.test(s)) return null;
  return Number(s);
}

/**
 * A yes/no cell. `true`, `false`, or `null` when the cell says something
 * else — "maybe" is a problem to report, not a no.
 *
 * A blank is `false`: the paid column is a mark somebody makes when money
 * arrives, and an unmarked row is the ordinary state of an unpaid entry.
 */
export function yesNo(cell: CellValue | undefined): boolean | null {
  if (typeof cell === "boolean") return cell;
  const s = text(cell).toLowerCase();
  if (s === "") return false;
  if (["yes", "y", "true", "paid", "x", "1", "✓", "✔"].includes(s)) return true;
  if (["no", "n", "false", "unpaid", "0", "-"].includes(s)) return false;
  return null;
}

/**
 * A header cell reduced to letters and digits, lower case, so that
 * "First Name", "first_name" and "FIRSTNAME" are one column.
 */
export function headerKey(cell: CellValue | undefined): string {
  return text(cell).toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * An Excel date serial as a calendar date, by integer arithmetic.
 *
 * Spreadsheets store a date as days since 1899-12-30, and a library reading
 * the file turns that into a `Date` — which this codebase never lets a
 * calendar date pass through, because midnight UTC renders as the day before
 * in every American time zone. So the number is converted here, in the open,
 * with no clock and no zone involved.
 *
 * Serial 60 is 1900-02-29, a day that never happened; spreadsheets keep it
 * for compatibility and this returns `null` rather than invent a date.
 * Serials below 1 are not dates.
 */
export function serialToDate(serial: number): DateString | null {
  if (!Number.isFinite(serial)) return null;
  const whole = Math.floor(serial);
  if (whole < 1 || whole === 60) return null;
  // Days since 1970-01-01. Before the phantom leap day the serial is one high.
  const days = whole - 25569 + (whole < 60 ? 1 : 0);
  return civilFromDays(days);
}

/** The standard civil-from-days conversion, for a count of days since 1970-01-01. */
function civilFromDays(days: number): DateString {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const year = m <= 2 ? y + 1 : y;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(m)}-${pad(d)}`;
}

/** `"Men's Kyu"` → `"mens-kyu"`: an id a row can be matched on. */
export function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
