/**
 * Minimal CSV serialization — RFC 4180 quoting, nothing else.
 *
 * No library, because there is nothing here a library earns its weight for:
 * one row is a `string[]`, quoting is four characters to check for, and this
 * is the one export format that needs no dependency to write or to open.
 */

/** Quotes a field only when it contains a comma, quote or newline. */
export function csvField(value: string | number | boolean | undefined | null): string {
  const s = value == null ? "" : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function csvRow(fields: (string | number | boolean | undefined | null)[]): string {
  return fields.map(csvField).join(",");
}

/** A full CSV document, header first. `\r\n` line endings — the RFC 4180 default, and what Excel expects. */
export function toCsv(
  header: string[],
  rows: (string | number | boolean | undefined | null)[][]
): string {
  return [csvRow(header), ...rows.map(csvRow)].join("\r\n") + "\r\n";
}
