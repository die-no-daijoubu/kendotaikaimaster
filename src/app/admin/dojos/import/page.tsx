import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { BRAND } from "@/lib/branding";
import { collectionPolicy } from "@/lib/collection-policy";
import { getTournamentYear } from "@/lib/config";
import { dojoEntryAllowed, dojoEntryMethod, dojoEntryWaiver, MAX_DOJO_ENTRY_BATCH } from "@/lib/dojo-entry";
import { getDojos } from "@/lib/dojos";
import { requireAdmin } from "@/lib/roles";
import { activeWindow } from "@/lib/registration-window";
import { today } from "@/lib/dates";
import { shinsaOffer } from "@/lib/shinsa";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import type { EntryViewConfig } from "@/app/dojo/roster/entry-view";
import { OrganizerImport } from "./organizer-import";

export const metadata = { title: "Import a roster" };
export const dynamic = "force-dynamic";

/**
 * An organizer entering a club's roster from a file the club sent them.
 *
 * **Not `view-as-dojo`.** That preview is read-only on purpose, so that an
 * impersonation cannot write — an organizer wearing a club's session would file
 * the club's entries as the club. This screen is the opposite: the organizer is
 * plainly themselves, the club is named, and the changelog records who did it.
 *
 * The screen itself is the rep's `EntryView`, with a different submit and
 * different wording. One component rather than two, because "what a complete
 * entry looks like" is one rule and a second implementation of it is how the
 * two would come to disagree.
 */
export default async function ImportRosterPage({
  searchParams,
}: {
  searchParams: Promise<{ dojo?: string }>;
}) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const { dojo: dojoId } = await searchParams;
  const year = await getTournamentYear();
  const [settings, pricing, divisions, dojos] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
    getDojos(year),
  ]);

  const shell = (children: React.ReactNode) => (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <Link
        href="/admin/dojos"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        <ArrowLeft className="size-4" />
        Dojos
      </Link>
      {children}
    </main>
  );

  if (!settings || !pricing) {
    return shell(<p className="text-sm text-muted-foreground">This year is not configured yet.</p>);
  }

  /*
   * The same question the rep's tab asks, of the same document. An organizer
   * importing for a club on an event that never opened dojo entry would be
   * creating entries through a door the event closed.
   */
  if (!dojoEntryAllowed(settings.registrationMode)) {
    return shell(
      <p className="text-sm text-muted-foreground">
        This event does not take entries from clubs, so there is no roster to
        import. Change <span className="font-medium">Who enters</span> on{" "}
        <Link href="/admin/config" className="underline underline-offset-4">
          the event screen
        </Link>{" "}
        first.
      </p>
    );
  }

  const dojo = dojos.find((d) => d.id === dojoId);
  if (!dojo) {
    return shell(
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Import a roster</h1>
        <p className="text-sm text-muted-foreground">Choose the club the file belongs to.</p>
        <ul className="divide-y rounded-lg border">
          {dojos.map((d) => (
            <li key={d.id}>
              <Link
                href={`/admin/dojos/import?dojo=${d.id}`}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/50"
              >
                <span className="font-medium">{d.name}</span>
                <span className="text-xs text-muted-foreground">{d.abbrev}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const window = activeWindow(settings.registrationWindows, today());
  const shinsa = shinsaOffer(settings);

  const config: EntryViewConfig = {
    collect: collectionPolicy(settings),
    ageOptions: settings.ageOptions,
    ageCutoffDate: settings.ageCutoffDate,
    days: settings.days.filter((d) => (window?.allowedDayIds ?? []).includes(d.id)),
    dayItems: pricing.items.filter((i) => i.active && i.kind === "event-day"),
    mealItems: pricing.items.filter((i) => i.kind === "meal"),
    mealsEnabled: Boolean(window?.mealsEnabled),
    divisions,
    // As on the rep's screen: the host dojo's volunteer questions are asked of
    // the person, on their own form, never of somebody entering them.
    isHostDojo: false,
    shinsaOffered: shinsa != null,
    ...(shinsa
      ? {
          shinsa: {
            day: shinsa.day,
            grades: shinsa.grades,
            requirements: shinsa.requirements,
            rules: shinsa.rules,
            feeItems: pricing.items.filter((i) => i.active && i.kind === "shinsa"),
          },
        }
      : {}),
  };

  return shell(
    <OrganizerImport
      dojoId={dojo.id}
      dojoName={dojo.name}
      config={config}
      method={dojoEntryMethod(settings.dojoEntryMethod)}
      waiverMode={dojoEntryWaiver(settings.dojoEntryWaiver)}
      eventName={BRAND.longName}
      windowLabel={window?.label ?? null}
      maxPerBatch={MAX_DOJO_ENTRY_BATCH}
      problems={window ? [] : ["No registration window is open, so nothing can be entered today."]}
    />
  );
}
