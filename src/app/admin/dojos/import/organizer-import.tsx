"use client";

/**
 * The organizer's side of a club's roster.
 *
 * Almost nothing: it names the club, binds the submit to the admin action, and
 * hands everything else to the rep's own `EntryView`. That is the point — the
 * rules about what a complete entry looks like, what a grade may be, when a
 * guardian is needed and what a batch costs are one set of rules, and a second
 * screen implementing them would be a second set that eventually disagrees.
 */

import * as React from "react";

import { EntryView, type EntryViewConfig } from "@/app/dojo/roster/entry-view";
import type { DojoEntryMethod, DojoEntryWaiver } from "@/types";
import { importDojoRosterAction } from "./actions";

export function OrganizerImport({
  dojoId,
  dojoName,
  config,
  method,
  waiverMode,
  eventName,
  windowLabel,
  maxPerBatch,
  problems,
}: {
  dojoId: string;
  dojoName: string;
  config: EntryViewConfig;
  method: DojoEntryMethod;
  waiverMode: DojoEntryWaiver;
  eventName: string;
  windowLabel: string | null;
  maxPerBatch: number;
  problems: string[];
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{dojoName}</h1>
        <p className="text-sm text-muted-foreground">
          Entering this club&rsquo;s members from a file they sent you. Everything
          is priced and checked exactly as it would be if their representative
          did it — the only difference is that the changelog records you.
        </p>
      </div>

      <EntryView
        audience="organizer"
        /*
         * Bound here rather than passed down as a dojo id, so `EntryView` never
         * learns what a dojo is. The action re-checks `requireAdmin` and
         * re-reads the club server-side; this closure is a convenience, not a
         * permission.
         */
        submitBatch={(payload) => importDojoRosterAction(dojoId, payload)}
        config={config}
        method={method}
        eventName={eventName}
        waiverMode={waiverMode}
        windowLabel={windowLabel}
        maxPerBatch={maxPerBatch}
        problems={problems}
      />
    </div>
  );
}
