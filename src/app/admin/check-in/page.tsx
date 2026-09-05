import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { CheckInSettings } from "@/app/admin/check-in/check-in-settings";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCheckInOverview } from "@/lib/check-in-admin";
import { getTournamentYear } from "@/lib/config";
import { listDoorPasses } from "@/lib/door-admin";
import { requireViewer } from "@/lib/roles";
import { hasRole } from "@/lib/roles-client";

export const metadata = { title: "Check-in" };
export const dynamic = "force-dynamic";

/**
 * Every door, and how far through each one is.
 *
 * The doors are **derived** — this year's event days and this year's active
 * meal items — so a year with four days or three dinners needs no code and
 * nothing typed in. What an organizer sets here is only the mode, whether a
 * door is run at all, and what gets handed out at it.
 *
 * **Anybody from `viewer` up may work a door; only an admin may change what the
 * doors are or issue a pass** — issuing a pass is an access decision. That is
 * why the settings below are conditional and the list above them is not.
 *
 * The settings block is gated rather than rendered read-only for staff. The
 * matrix says staff *read* checkpoint setup and passes; a disabled editor would
 * satisfy that more exactly, and this is the smaller thing — a volunteer sees
 * every door and how far through it is, and does not see controls that would
 * refuse them. Written down because it is a narrowing, not the whole cell.
 */
export default async function CheckInPage() {
  const guard = await requireViewer();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const isAdmin = hasRole(guard.session.staff?.role ?? "viewer", "admin");
  const year = await getTournamentYear();
  const overview = await getCheckInOverview(year);

  if (!overview) {
    return (
      <main className="mx-auto max-w-4xl space-y-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Check-in</h1>
        <p className="text-sm text-muted-foreground">
          {year} has no settings or price list yet, so there are no doors to run. Set the event
          days on Configuration and the meals on Prices first.
        </p>
      </main>
    );
  }

  const passes = isAdmin ? await listDoorPasses(year) : [];

  const open = overview.summaries.filter((s) => s.checkpoint.enabled);
  const closed = overview.summaries.filter((s) => !s.checkpoint.enabled);

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Check-in</h1>
        <p className="text-sm text-muted-foreground">
          One door per day and per meal, from the event days and the price list. A door takes
          one person at a time or a whole dojo, set below.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>The doors</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {open.map((summary) => (
            <Link
              key={summary.checkpoint.id}
              href={`/admin/check-in/${encodeURIComponent(summary.checkpoint.id)}`}
              className="flex min-h-14 items-center gap-3 rounded-lg border p-3 hover:bg-accent"
            >
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-2 font-medium">
                  {summary.checkpoint.label}
                  <Badge variant="secondary" className="text-[10px]">
                    {summary.checkpoint.mode === "dojo" ? "By dojo" : "One at a time"}
                  </Badge>
                </p>
                <p className="text-xs text-muted-foreground">
                  {summary.checkpoint.dayLabel}
                  {summary.checkpoint.kind === "meal" &&
                    ` · ${summary.expectedPortions} portion${summary.expectedPortions === 1 ? "" : "s"}`}
                </p>
              </div>
              <p className="shrink-0 tabular-nums">
                <span className="text-lg font-semibold">{summary.arrived}</span>
                <span className="text-sm text-muted-foreground"> / {summary.expected}</span>
              </p>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          ))}
          {open.length === 0 && (
            <p className="text-sm text-muted-foreground">Every door is switched off for {year}.</p>
          )}
          {closed.length > 0 && (
            <p className="pt-1 text-xs text-muted-foreground">
              Not being run this year: {closed.map((s) => s.checkpoint.label).join(", ")}.
            </p>
          )}
        </CardContent>
      </Card>

      {isAdmin && (
        <CheckInSettings
          checkpoints={overview.summaries.map((s) => s.checkpoint)}
          handouts={overview.handouts}
          passes={passes.map((pass) => ({
            id: pass.id,
            label: pass.label,
            checkpointIds: pass.checkpointIds ?? [],
            expiresAt: pass.expiresAt,
            issuedBy: pass.issuedBy,
            revokedAt: pass.revokedAt,
          }))}
        />
      )}
    </main>
  );
}
