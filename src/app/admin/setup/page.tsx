import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getTournamentYear } from "@/lib/config";
import { eventYear } from "@/lib/events-store";
import { requireAdmin } from "@/lib/roles";
import { loadSetupState } from "@/lib/setup/store";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

/**
 * The first-run interview.
 *
 * **Admin, and only before anybody has entered.** It writes settings,
 * prices and the whole division set in one go, which is exactly what a fresh
 * install needs and exactly what a running tournament must never be subjected
 * to. Once a registration exists the page still renders — an organizer who
 * followed a link deserves an explanation rather than a redirect — but it
 * explains and points at the editors instead.
 *
 * It is deliberately not linked from the sidebar once setup is done. There is
 * nothing here that `/admin/config`, `/admin/pricing` and `/admin/divisions` do
 * not do better with real data behind them.
 */
export default async function SetupPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const state = await loadSetupState(year);
  /*
   * What the headings print, which is not what locates the documents.
   *
   * `year` here is the *event id*, which for an event that has one is not a
   * year at all — this page announced "Set up" followed by that id
   * the first time it was reachable from one. `/admin/config` already drew this
   * distinction; this page did not.
   */
  const shownYear = await eventYear(year);

  if (state.locked) {
    return (
      <main className="mx-auto max-w-2xl space-y-6 p-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Setup</h1>
          <p className="text-sm text-muted-foreground">{shownYear}</p>
        </header>
        <Card>
          <CardContent className="space-y-4 p-6 text-sm">
            <p>
              Somebody has already registered for {shownYear}, so setup will not run. It writes the
              whole division set and price list at once, and doing that underneath people who have
              paid is not something to offer as a button.
            </p>
            <p className="text-muted-foreground">
              Everything it would have set is editable one piece at a time, with the entries in
              front of you:
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/admin/config" />}>
                Dates and venues
              </Button>
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/admin/divisions" />}>
                Divisions
              </Button>
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/admin/pricing" />}>
                Prices
              </Button>
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/admin/dojos" />}>
                Dojos
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  return <SetupForm year={shownYear} initial={state.draft} />;
}
