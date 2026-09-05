"use client";

import { CircleMinus, CirclePlus, Clock, UtensilsCrossed } from "lucide-react";

import { cn } from "@/lib/utils";
import { isImportant, type DojoChange, type DojoChangeKind } from "@/lib/dojo-changes";

const ICONS: Record<DojoChangeKind, React.ComponentType<{ className?: string }>> = {
  dropped: CircleMinus,
  added: CirclePlus,
  days: Clock,
  meals: UtensilsCrossed,
};

/**
 * What has moved.
 *
 * The roster shows what people are doing; this shows what happened. The two are
 * separate on the organizer's instruction, and the separation is the design:
 *
 * > on the roster, it should only show what people are doing. change should show
 * > ppl who dropped or such.
 *
 * Read as a list of sentences rather than a table. There is no column worth a
 * heading here — every row is one person and one verb — and a table of four
 * columns would be a table to learn for something read once a season.
 */
export function ChangesView({
  changes,
  confirmedAt,
}: {
  changes: DojoChange[];
  confirmedAt?: string;
}) {
  if (!changes.length) {
    return (
      <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
        Nothing has changed. Anybody who drops out, or moves their days or lunch, will show up here
        — and so will anybody who registers after you confirm the roster.
      </p>
    );
  }

  const unseen = changes.filter((c) => c.sinceConfirmed);
  const rest = changes.filter((c) => !c.sinceConfirmed);

  return (
    <div className="space-y-6">
      {unseen.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">
            Since you confirmed the roster
            {confirmedAt ? ` on ${formatDay(confirmedAt)}` : ""}
          </h2>
          {/*
            Split rather than merely marked. "What do I need to look at" is the
            question this page is opened with, and a flat list with badges makes
            the rep do the filtering themselves.
          */}
          <ul className="space-y-2">
            {unseen.map((change) => (
              <ChangeRow key={rowKey(change)} change={change} highlight />
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            If these are right, confirm the roster again so the organizers know you have seen them.
          </p>
        </section>
      )}

      {rest.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">
            {unseen.length > 0 ? "Earlier" : "Everything so far"}
            {/*
              The shape before the detail. Chronological order is the honest one
              and it buries the row that matters: a club with sixteen people has
              sixteen "registered" entries and one withdrawal, and the withdrawal
              is the only line anybody opened this page for. Counting the kinds
              first means it is found without reordering the truth.
            */}
            <span className="ml-2 font-normal">{summarise(rest)}</span>
          </h2>
          <ul className="space-y-2">
            {rest.map((change) => (
              <ChangeRow key={rowKey(change)} change={change} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** "1 dropped · 16 registered · 2 changed their days" — the shape, in one line. */
function summarise(changes: DojoChange[]): string {
  const count = (kind: DojoChangeKind) => changes.filter((c) => c.kind === kind).length;
  const parts: string[] = [];
  const dropped = count("dropped");
  const added = count("added");
  const days = count("days");
  const meals = count("meals");
  // Drops first whatever the dates say. The list below stays chronological;
  // this line is the index to it.
  if (dropped) parts.push(`${dropped} dropped`);
  if (added) parts.push(`${added} registered`);
  if (days) parts.push(`${days} changed their days`);
  if (meals) parts.push(`${meals} changed their meals`);
  return parts.join(" · ");
}

/** Two changes of different kinds can land on one person at one instant. */
function rowKey(change: DojoChange): string {
  return `${change.registrationId}:${change.kind}:${change.at}`;
}

function ChangeRow({ change, highlight }: { change: DojoChange; highlight?: boolean }) {
  const Icon = ICONS[change.kind];
  return (
    <li
      className={cn(
        "flex items-start gap-2 rounded-lg border p-3 text-sm",
        // Flagged on what it *is*, not on when it happened. A withdrawal from
        // three weeks ago is still the row somebody opened this page for; a
        // person joining is worth seeing and is not a problem. The organizer:
        // "flag the important ones (withdrawn, changes to their registrations)".
        isImportant(change.kind)
          ? "border-warn/50 bg-warn/5"
          : highlight
            ? "border-primary/30"
            : ""
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          change.kind === "dropped"
            ? "text-destructive"
            : isImportant(change.kind)
              ? "text-warn"
              : "text-muted-foreground"
        )}
        aria-hidden
      />
      <div className="min-w-0">
        <p>
          <span className="font-medium">{change.name}</span>
          {change.kind === "added" && " registered"}
          {change.kind === "dropped" && ` — ${(change.detail ?? "dropped").toLowerCase()}`}
          {change.kind === "days" && " changed which days they are coming"}
          {change.kind === "meals" && " changed their meals"}
          {/*
            A drop is the one kind where the person is gone from the roster, and
            saying so here is the whole point of the page — a rep who cannot find
            somebody needs to be told they are not there rather than left
            searching a list that no longer holds them.
          */}
          {change.kind === "dropped" && (
            <span className="text-muted-foreground">, so they are no longer on your roster</span>
          )}
        </p>
        <p className="text-xs text-muted-foreground">{formatDay(change.at)}</p>
      </div>
    </li>
  );
}

function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso.slice(0, 10)
    : date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}
