import type { NextRequest } from "next/server";

import { sampleSheets, templateSheets } from "@/lib/workbook";
import { fileFromSheets, toArrayBuffer } from "@/lib/workbook-file";

/**
 * The empty workbook, or with `?sample=1` a filled one to try.
 *
 * Built on request from the same `templateSheets` the command writes, so the
 * page and the command cannot hand out two different templates. No guard and
 * no audit entry: it carries no data about anybody, and the sample's names
 * are invented.
 */
export async function GET(request: NextRequest) {
  const sample = request.nextUrl.searchParams.get("sample") === "1";
  const file = await fileFromSheets(sample ? sampleSheets() : templateSheets());
  const filename = sample ? "sample-taikai.xlsx" : "taikai-template.xlsx";
  return new Response(toArrayBuffer(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
