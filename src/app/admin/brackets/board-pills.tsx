"use client";

import { cn } from "@/lib/utils";

import type { BracketRow } from "./board-types";

/**
 * The two read-only chips of the board: a summary tile and a division's state.
 *
 * Neither takes a callback, which is the reason they sit together — everything
 * else on this screen does something when pressed.
 */

export function Stat({
  label,
  value,
  tone = "plain",
}: {
  label: string;
  value: string;
  tone?: "plain" | "warn";
}) {
  return (
    <div
      className={cn(
        "rounded-lg border p-3",
        tone === "warn" && "border-destructive/40 bg-destructive/5"
      )}
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export function StatusPill({ row }: { row: BracketRow }) {
  if (row.missing.length) {
    return (
      <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
        needs {row.missing.join(" and ")}
      </span>
    );
  }
  if (row.status === "published") {
    return <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Published</span>;
  }
  if (row.status === "draft") {
    return <span className="rounded-full bg-accent/25 px-2 py-0.5 text-xs">Draft</span>;
  }
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      Not drawn
    </span>
  );
}
