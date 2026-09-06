import { findPreviousEvent } from "@/lib/events-store";
import { BRAND } from "@/lib/branding";
import Link from "next/link";
import { ArrowRight, Check, Circle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/roles";
import { eventYear } from "@/lib/events-store";
import { getTournamentYear } from "@/lib/config";
import {
  getAllDivisions,
  getOfficials,
  getPricing,
  getSettings,
} from "@/lib/tournament";
import { missingForBrackets } from "@/lib/divisions";
import { getDojos } from "@/lib/dojos";
import { formatCents } from "@/lib/pricing";
import { formatRange } from "@/lib/dates";
import { SEED_SETTINGS } from "@/lib/seed/event";
import { setupLocked } from "@/lib/setup/store";
import { cn } from "@/lib/utils";
import type { FeeWaiverRule, TournamentSettings } from "@/types";
import { EventEditor, type EventDraft } from "./event-editor";
import { FeeWaiverEditor } from "./fee-waiver-editor";
import { OfficialsEditor } from "./officials-editor";

export const metadata = { title: "Configuration" };

/**
 * Everything about the event that is not a price and not a division.
 *
 * Prices and divisions have their own screens because they are long lists
 * edited by different people at different times. This page holds what is left
 * — dates, venues, times, the age question, the fee waiver, the guest list —
 * and reads the other two back so the shape of the whole thing is visible from
 * one place.
 */
export default async function ConfigPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  /*
   * What the headings print, which is not always what locates the documents.
   *
   * For an event whose id is not its year the threaded key is that id, so
   * these printed it. `eventYear` is the cached way back to the year the
   * event actually is, and it is a no-op for every ordinary event where the two
   * are the same string.
   */
  const shownYear = await eventYear(year);
  /*
   * The event before this one, rather than `String(Number(year) - 1)`.
   *
   * The subtraction was wrong the same two ways it was in `brackets-admin.ts`:
   * it cannot survive an id that is not a year, and it assumed a gap of exactly
   * one year, so a club that skipped one saw an empty "last year" column and
   * nothing explaining it.
   */
  const previous = await findPreviousEvent({ id: year, year });
  const [settings, pricing, divisions, officials, previousSettings, wizardClosed, dojos] =
    await Promise.all([
      getSettings(year),
      getPricing(year),
      getAllDivisions(year),
      getOfficials(year),
      previous ? getSettings(previous.id) : Promise.resolve(null),
      setupLocked(year),
      getDojos(year),
    ]);

  // Only ever used to warn on the Who-enters card — see `EntryCard`. Counted
  // here because that card is a client component and this is a server one.
  const dojosWithContact = dojos.filter((d) =>
    (d.contacts ?? []).some((c) => c.email?.trim())
  ).length;

  const draft = toDraft(settings, previousSettings);
  const waiver: FeeWaiverRule = pricing?.feeWaiver ?? {
    enabled: false,
    minRankValue: 7,
  };

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Configuration</h1>
        <p className="text-sm text-muted-foreground">
          {settings
            ? `${BRAND.name} ${shownYear}. Everything here is editable and takes effect immediately.`
            : `Nothing is configured for ${shownYear} yet. The form below starts from the previous event's shape. Change what has moved and save.`}
        </p>
      </header>

      <DrawnFrom
        year={shownYear}
        pricing={pricing}
        divisions={divisions}
        settings={settings}
        officials={officials.length}
      />

      <StartOver year={shownYear} closed={wizardClosed} />

      <EventEditor
        settings={draft}
        previousTournamentNumber={previousSettings?.tournamentNumber}
        previousSeminarNumber={previousSettings?.seminarNumber}
        dojosWithContact={dojosWithContact}
      />
      <FeeWaiverEditor waiver={waiver} officials={officials} />
      <OfficialsEditor officials={officials} />
    </main>
  );
}

/**
 * A year with no settings document is an ordinary starting state, not an
 * error. Falling back to the seeded shape means the first organizer to open
 * this page edits last year's event rather than facing eleven empty fields and
 * a date picker.
 *
 * The two event numbers are the exception: they must count up, not repeat the
 * seed's. A fresh year defaults each to one more than the previous year's own
 * number — independently, since the tournament and seminar are different ages
 * — and only falls back to the seed when there is no previous year to count
 * from at all.
 */
function toDraft(
  settings: TournamentSettings | null,
  previousSettings: TournamentSettings | null
): EventDraft {
  const source = settings ?? SEED_SETTINGS;
  return {
    tournamentNumber:
      settings?.tournamentNumber ??
      (previousSettings ? previousSettings.tournamentNumber + 1 : source.tournamentNumber),
    seminarNumber:
      settings?.seminarNumber ??
      (previousSettings ? previousSettings.seminarNumber + 1 : source.seminarNumber),
    venues: source.venues,
    // Absent on every year saved before hotels existed, which is all of them.
    hotels: source.hotels ?? [],
    days: source.days,
    ageCutoffDate: source.ageCutoffDate,
    ageOptions: source.ageOptions,
    hostDojoIds: source.hostDojoIds,
    ...(source.shinpanMinRankValue != null
      ? { shinpanMinRankValue: source.shinpanMinRankValue }
      : {}),
    courts: source.courts,
    activeDayId: source.activeDayId,
    phase: source.phase,
    published: source.published,
    contactEmail: source.contactEmail,
    /*
     * Absent on every year saved before dojo entry existed. Spread
     * conditionally rather than defaulted, so an untouched document stays
     * untouched — `lib/dojo-entry.ts` holds what an absence means, and the card
     * renders the same default without writing it down.
     */
    ...(source.registrationMode != null ? { registrationMode: source.registrationMode } : {}),
    ...(source.dojoEntryWaiver != null ? { dojoEntryWaiver: source.dojoEntryWaiver } : {}),
    ...(source.dojoEntryMethod != null ? { dojoEntryMethod: source.dojoEntryMethod } : {}),
    ...(source.bringNote != null ? { bringNote: source.bringNote } : {}),
    ...(source.entryRules != null ? { entryRules: source.entryRules } : {}),
    ...(source.teamRulesNote != null ? { teamRulesNote: source.teamRulesNote } : {}),
    ...(source.changesNote != null ? { changesNote: source.changesNote } : {}),
    ...(source.dojoReviewNote != null ? { dojoReviewNote: source.dojoReviewNote } : {}),
  };
}

/**
 * The way back to the setup interview, from the screen people look on.
 *
 * `/admin/setup` is deliberately absent from the sidebar — after the first run
 * it is the wrong tool, because the editors below handle "change one price" and
 * a wizard does not. The dashboard offers it while it is the right answer, but
 * the dashboard is not where somebody goes when they have decided the whole
 * shape is wrong. They come here, to the screen called Configuration, in the
 * sidebar group called Tournament setup — and until now there was nothing here
 * to find.
 *
 * **It is stated either way rather than hidden when closed.** A card that
 * vanishes once somebody registers teaches nothing; an organizer who half
 * remembers a guided setup goes looking for it and concludes the app has lost
 * a feature. Saying "it existed, it is closed, and this is what closed it" is
 * the answer to the question they actually have — and it is why this does not
 * repeat the dashboard's rule about links that lead to refusals: when it is
 * closed, there is no link.
 */
function StartOver({ year, closed }: { year: string; closed: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Start over</CardTitle>
        <CardDescription>
          The guided setup asks about dates, divisions and prices, then writes all three at once —
          which is the right tool for shaping an event and the wrong one for changing a detail.
          Everything below edits one piece at a time.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {closed ? (
          <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
            Closed for {year}, because somebody has already registered. Rewriting the division set
            and the price list underneath people who have paid is not something to offer as a
            button. Everything it would have set is editable one piece at a time, below and on the{" "}
            <Link href="/admin/pricing" className="underline underline-offset-4">
              Prices
            </Link>{" "}
            and{" "}
            <Link href="/admin/divisions" className="underline underline-offset-4">
              Divisions
            </Link>{" "}
            screens.
          </p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Nobody has registered for {year}, so the whole event can still be rebuilt in one pass.
            </p>
            <Button nativeButton={false} render={<Link href="/admin/setup" />}>
              Run the guided setup
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// What the other screens say
// ─────────────────────────────────────────────────────────────────────────────

function DrawnFrom({
  year,
  pricing,
  divisions,
  settings,
  officials,
}: {
  year: string;
  pricing: Awaited<ReturnType<typeof getPricing>>;
  divisions: Awaited<ReturnType<typeof getAllDivisions>>;
  settings: TournamentSettings | null;
  officials: number;
}) {
  const active = pricing?.items.filter((i) => i.active) ?? [];
  const cheapest = active.length ? Math.min(...active.map((i) => i.amountCents)) : 0;
  const dearest = active.length ? Math.max(...active.map((i) => i.amountCents)) : 0;

  const activeDivisions = divisions.filter((d) => d.status === "active");
  const bracketReady = activeDivisions.filter((d) => missingForBrackets(d).length === 0).length;

  const dates = [...(settings?.days.map((d) => d.date) ?? [])].sort();

  const rows: { label: string; detail: string; done: boolean; href?: string }[] = [
    {
      label: "Dates and venues",
      detail: settings
        ? `${dates.length ? formatRange(dates[0], dates[dates.length - 1]) : "no dates"} · ${settings.venues.length} venue${settings.venues.length === 1 ? "" : "s"}`
        : "Not saved yet",
      done: Boolean(settings && dates.length),
    },
    {
      label: "Price list",
      detail: active.length
        ? `${active.length} item${active.length === 1 ? "" : "s"} on sale, ${formatCents(cheapest)}–${formatCents(dearest)}`
        : "Nothing on sale",
      done: active.length > 0,
      href: "/admin/pricing",
    },
    {
      label: "Divisions",
      detail: activeDivisions.length
        ? `${activeDivisions.length} active, ${bracketReady} ready for a bracket`
        : "None yet",
      done: activeDivisions.length > 0,
      href: "/admin/divisions",
    },
    {
      label: "Fee waiver",
      detail: pricing?.feeWaiver?.enabled ? "In effect" : "Off — everybody pays",
      done: Boolean(pricing?.feeWaiver),
    },
    {
      label: "Officials and guest sensei",
      detail: officials ? `${officials} named` : "Nobody named yet",
      done: officials > 0,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{BRAND.name} {year} at a glance</CardTitle>
        <CardDescription>
          Read back from the price list and the division set, so it matches what the rest of the
          app is using.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {rows.map((row) => (
            <li key={row.label} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              {row.done ? (
                <Check className="size-4 shrink-0 text-success" />
              ) : (
                <Circle className="size-4 shrink-0 text-muted-foreground" />
              )}
              <div className="flex-1">
                <p className="text-sm font-medium leading-none">{row.label}</p>
                <p className={cn("text-sm", row.done ? "text-muted-foreground" : "text-warn")}>
                  {row.detail}
                </p>
              </div>
              {row.href && (
                <Button
                  variant="ghost"
                  size="sm"
                  nativeButton={false}
                  render={<Link href={row.href} />}
                >
                  Edit
                  <ArrowRight className="size-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
