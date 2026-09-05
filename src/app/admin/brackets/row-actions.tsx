"use client";

import * as React from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2, Shuffle } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { BracketRow } from "./board-types";

/**
 * Generate, redraw, publish — the buttons on a division's header line.
 *
 * Publication is a separate press that never happens as a side effect of
 * drawing, and a redraw that would destroy results asks first and says how
 * many.
 */
export function Actions({
  row,
  busy,
  onGenerate,
  onPublish,
}: {
  row: BracketRow;
  busy: string | null;
  onGenerate: (discardResults: boolean) => void;
  onPublish: (published: boolean) => void;
}) {
  const generating = busy === `gen-${row.divisionId}`;
  const publishing = busy === `pub-${row.divisionId}`;
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);

  if (row.missing.length) {
    return (
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link href="/admin/divisions" />}>
        Set the format
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {row.scoredCount > 0 && !confirmDiscard ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setConfirmDiscard(true)}
          disabled={generating}
        >
          <Shuffle className="size-3.5" />
          Redraw…
        </Button>
      ) : row.scoredCount > 0 ? (
        <>
          <span className="text-xs text-destructive">
            {/* Naming the number is the point. "Are you sure?" is a shrug;
                "this deletes 6 results" is a decision. */}
            Discards {row.scoredCount} scored {row.scoredCount === 1 ? "match" : "matches"}
          </span>
          <Button
            variant="destructive"
            size="sm"
            disabled={generating}
            onClick={() => {
              setConfirmDiscard(false);
              onGenerate(true);
            }}
          >
            {generating && <Loader2 className="size-3.5 animate-spin" />}
            Redraw anyway
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(false)}>
            Cancel
          </Button>
        </>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={generating || row.entrantCount === 0}
          onClick={() => onGenerate(false)}
        >
          {generating ? <Loader2 className="size-3.5 animate-spin" /> : <Shuffle className="size-3.5" />}
          {row.status === "none" ? "Generate" : "Regenerate"}
        </Button>
      )}

      {row.status !== "none" && (
        <Button
          variant={row.status === "published" ? "ghost" : "default"}
          size="sm"
          disabled={publishing}
          onClick={() => onPublish(row.status !== "published")}
        >
          {publishing ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : row.status === "published" ? (
            <EyeOff className="size-3.5" />
          ) : (
            <Eye className="size-3.5" />
          )}
          {row.status === "published" ? "Withdraw" : "Publish"}
        </Button>
      )}
    </div>
  );
}
