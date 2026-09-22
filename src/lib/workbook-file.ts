/**
 * A workbook on disk, or in a request: the one place any spreadsheet library
 * is touched.
 *
 * Request-bound in the sense that matters — it runs in Node, for the
 * `/modules` page's Server Function and for `scripts/workbook.mjs` — and it
 * sits beside `lib/workbook/` rather than inside it for the same reason
 * `dojo-session.ts` sits beside `dojo-access.ts`: the moment the pure module
 * imported a file library, `verify:workbook` would need a file.
 *
 * Every cell is reduced to a string, a number, a boolean or null before the
 * pure reader sees it. A date cell arrives from the library as a `Date` built
 * from the serial in UTC; it goes back to the serial by arithmetic and on to a
 * `"YYYY-MM-DD"` string through `serialToDate`, so no calendar date is ever
 * rendered through a time zone.
 */
import "server-only";
import ExcelJS from "exceljs";

import { serialToDate, type CellValue, type SheetRows, type WorkbookSheets } from "@/lib/workbook";

type Loadable = ArrayBuffer | Buffer | Uint8Array;

/**
 * What the library's `load` is typed to take. Its declaration names a
 * `Buffer` of its own that a current Node `Buffer` no longer satisfies on
 * paper, while satisfying it in fact — the command and the page both feed it
 * one. The cast is confined to this alias so the mismatch has one address.
 */
type LoadInput = Parameters<ExcelJS.Xlsx["load"]>[0];

const DAY_MS = 86400000;
const EPOCH_SERIAL = 25569;

function normalize(value: ExcelJS.CellValue): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) {
    // The library made this Date from the serial, in UTC, so the serial comes
    // straight back out. `getTime` is a number here, never a rendering.
    return serialToDate(Math.round(value.getTime() / DAY_MS + EPOCH_SERIAL));
  }
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((r) => r.text).join("");
    if ("formula" in value || "sharedFormula" in value) {
      const result = (value as ExcelJS.CellFormulaValue).result;
      return result === undefined ? null : normalize(result as ExcelJS.CellValue);
    }
    if ("hyperlink" in value) {
      const text = (value as ExcelJS.CellHyperlinkValue).text;
      return typeof text === "string" ? text : normalize(text as ExcelJS.CellValue);
    }
    if ("error" in value) return null;
  }
  return String(value);
}

function toBuffer(data: Loadable): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

/** A `Buffer` as a plain `ArrayBuffer`, which a `Response` body wants. */
export function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

/** Every sheet, as rows of plain cells, blank rows kept so row numbers match what a spreadsheet shows. */
export async function sheetsFromFile(data: Loadable): Promise<WorkbookSheets> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(toBuffer(data) as unknown as LoadInput);
  const sheets: WorkbookSheets = {};
  workbook.eachSheet((sheet) => {
    const rows: CellValue[][] = [];
    for (let r = 1; r <= sheet.rowCount; r += 1) {
      const row = sheet.getRow(r);
      const cells: CellValue[] = [];
      for (let c = 1; c <= Math.max(row.cellCount, 1); c += 1) cells.push(normalize(row.getCell(c).value));
      rows.push(cells);
    }
    sheets[sheet.name] = rows;
  });
  return sheets;
}

/**
 * Sheets into a file. With `base`, into a copy of that workbook, replacing
 * any sheet of the same name and leaving every sheet the organizer wrote alone.
 */
export async function fileFromSheets(sheets: SheetRows[], base?: Loadable): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  if (base) await workbook.xlsx.load(toBuffer(base) as unknown as LoadInput);
  for (const { name, rows } of sheets) {
    const existing = workbook.getWorksheet(name);
    if (existing) workbook.removeWorksheet(existing.id);
    const sheet = workbook.addWorksheet(name);
    const widths: number[] = [];
    rows.forEach((row, i) => {
      const added = sheet.addRow(row.map((v) => (v === undefined ? null : v)));
      const first = typeof row[0] === "string" ? row[0] : "";
      if (i === 0 && !first.startsWith("#")) added.font = { bold: true };
      if (first.startsWith("#")) added.font = { italic: true, color: { argb: "FF6B6B6B" } };
      row.forEach((v, c) => {
        widths[c] = Math.max(widths[c] ?? 8, Math.min(48, String(v ?? "").length + 2));
      });
    });
    widths.forEach((w, c) => {
      sheet.getColumn(c + 1).width = w;
    });
  }
  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
