"use server";

import { allProblems, drawSheets, drawWorkbook, formatSummary, readWorkbook } from "@/lib/workbook";
import { fileFromSheets, sheetsFromFile } from "@/lib/workbook-file";

/** Shaped for the screen, and nothing the screen does not draw. */
export type DrawUploadResult =
  | {
      ok: true;
      filename: string;
      /** The drawn workbook. Base64 because a Server Function returns values, not files. */
      fileBase64: string;
      event: { name: string; year: string; courts: string[] };
      divisions: {
        name: string;
        format: string;
        entered: number;
        matches: number;
        proposed: boolean;
        problems: number;
      }[];
      problems: { where: string; problem: string }[];
      problemCount: number;
    }
  | { ok: false; error: string };

/** Well under the framework's own cap, and far above any real workbook. */
const MAX_BYTES = 1_000_000;

/**
 * A workbook in, the same workbook with the draw in it out.
 *
 * **No guard, deliberately.** Every other Server Function in this app starts
 * with a `require*()` because it reads or writes the tournament. This one
 * reads nothing and writes nothing: the file is parsed in memory, drawn with
 * the same pure engine the organizer app uses, and handed straight back. There
 * is no record of it afterwards, which is what the page promises. What is
 * bounded instead is cost — the size above, and the framework's own limit
 * behind it.
 */
export async function drawUploadedWorkbook(formData: FormData): Promise<DrawUploadResult> {
  const file = formData.get("workbook");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose a workbook first." };
  if (!/\.xlsx$/i.test(file.name)) {
    return { ok: false, error: "This reads an .xlsx workbook. Google Sheets: File, Download, Microsoft Excel." };
  }
  if (file.size > MAX_BYTES) {
    return { ok: false, error: "That file is over 1 MB, which is more than a roster should be. Remove pictures or other sheets and try again." };
  }

  const original = Buffer.from(await file.arrayBuffer());
  let sheets;
  try {
    sheets = await sheetsFromFile(original);
  } catch {
    return { ok: false, error: "That file could not be read as a workbook." };
  }

  const read = readWorkbook(sheets);
  const draw = drawWorkbook(read, new Date().toISOString());
  const out = await fileFromSheets(drawSheets(read, draw), original);
  const problems = allProblems(read, draw);

  return {
    ok: true,
    filename: `${file.name.replace(/\.xlsx$/i, "")}.drawn.xlsx`,
    fileBase64: out.toString("base64"),
    event: { name: read.event.name, year: read.event.year, courts: read.event.courts },
    divisions: draw.divisions.map((d) => ({
      name: d.division.name,
      format: formatSummary(d.division.format),
      entered: d.entrants.length,
      matches: d.result?.matches.length ?? 0,
      proposed: Boolean(d.proposal),
      problems: d.problems.length,
    })),
    problems: problems.slice(0, 50),
    problemCount: problems.length,
  };
}
