"use client";

import * as React from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { drawUploadedWorkbook, type DrawUploadResult } from "./actions";

type Drawn = Extract<DrawUploadResult, { ok: true }>;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Choose a workbook, draw it, read what came back, download it.
 *
 * The file goes to the Server Function as it is; nothing is parsed in the
 * browser. The drawn workbook comes back inside the result, so the download
 * is a `Blob` built here rather than a second request that would draw it
 * again — and the summary on screen and the file on disk are one draw.
 */
export function ModulesForm() {
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<Drawn | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("workbook");
    if (!(file instanceof File) || !file.size) {
      toast.error("Choose a workbook first.");
      return;
    }
    setBusy(true);
    try {
      const drawn = await drawUploadedWorkbook(form);
      if (!drawn.ok) {
        toast.error(drawn.error);
        return;
      }
      setResult(drawn);
    } catch {
      toast.error("The draw could not be made. Try again, or run the command from the repository.");
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    if (!result) return;
    const bytes = Uint8Array.from(atob(result.fileBase64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: XLSX }));
    const a = document.createElement("a");
    a.href = url;
    a.download = result.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          ref={input}
          type="file"
          name="workbook"
          accept=".xlsx"
          required
          onChange={() => setResult(null)}
          className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-rule file:bg-band-quiet file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground"
        />
        <Button type="submit" disabled={busy} className="shrink-0">
          {busy ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Drawing…
            </>
          ) : (
            "Draw the brackets"
          )}
        </Button>
      </form>

      {result && (
        <div className="space-y-4 border-t border-rule pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-medium">
                {result.event.name || "Your event"}
                {result.event.year ? ` · ${result.event.year}` : ""}
              </p>
              <p className="text-sm text-muted-foreground">
                Courts {result.event.courts.join(", ")}.{" "}
                {result.problemCount === 0
                  ? "Nothing to report."
                  : `${result.problemCount} thing${result.problemCount === 1 ? "" : "s"} to look at, listed below and on the Problems sheet.`}
              </p>
            </div>
            <Button type="button" onClick={download} className="shrink-0">
              <Download className="size-4" aria-hidden />
              Download {result.filename}
            </Button>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Division</TableHead>
                  <TableHead>Format</TableHead>
                  <TableHead className="text-right">Entered</TableHead>
                  <TableHead className="text-right">Matches</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.divisions.map((d) => (
                  <TableRow key={d.name}>
                    <TableCell className="font-medium">{d.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {d.format}
                      {d.proposed && <span className="ml-2 text-xs">(proposed)</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{d.entered}</TableCell>
                    <TableCell className="text-right tabular-nums">{d.matches}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {result.problems.length > 0 && (
            <ul className="space-y-1 text-sm">
              {result.problems.map((p, i) => (
                <li key={i}>
                  <span className="text-muted-foreground">{p.where}: </span>
                  {p.problem}
                </li>
              ))}
              {result.problemCount > result.problems.length && (
                <li className="text-muted-foreground">
                  … and {result.problemCount - result.problems.length} more on the Problems sheet.
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
