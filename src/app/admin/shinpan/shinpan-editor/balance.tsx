"use client";

/**
 * Whether the courts are evenly staffed, and by whom.
 *
 * Split out of `shinpan-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { Scale } from "lucide-react";
import { courtClass } from "@/lib/courts";
import { courtBalance } from "@/lib/shinpan";
import { cn } from "@/lib/utils";

/**
 * The imbalances worth a trade.
 *
 * Silent when the board is even, which is what keeps it worth reading. A panel
 * that always says something is a panel nobody reads.
 */
export function Balance({ report }: { report: ReturnType<typeof courtBalance> }) {
  if (!report.courts.length) return null;

  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Scale className="size-4 shrink-0 text-muted-foreground" />
        <p className="text-sm font-medium">Balance</p>
        {report.issues.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Courts are even in numbers and rank.
          </p>
        )}
      </div>

      {report.issues.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-sm text-warn">
          {report.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}

      <div className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-4">
        {report.courts.map((b) => (
          <div key={b.court} className="flex items-center gap-2 text-xs">
            <span
              className={cn("rounded px-1.5 py-0.5 font-medium", courtClass(b.court))}
            >
              {b.court}
            </span>
            <span className="tabular-nums">{b.count}</span>
            <span className="text-muted-foreground">
              {b.seniors} at 6 Dan+ · avg {b.meanRank.toFixed(1)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
