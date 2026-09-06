import { BRAND } from "@/lib/branding";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Eye } from "lucide-react";

import { getPastRosters, getPortalView } from "@/lib/dojo-portal";
import { getDojoEntryContext } from "@/lib/dojo-portal-writes";
import { getDojoAccess } from "@/lib/dojo-session";
import { collectionPolicy } from "@/lib/collection-policy";
import { dojoEntryMethod, dojoEntryAllowed } from "@/lib/dojo-entry";
import { shinsaOffer } from "@/lib/shinsa";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { viewAsDojoId } from "@/lib/view-as-session";
import { DojoSwitcher } from "./dojo-switcher";
import { RosterShell } from "./roster-shell";
import type { EntryViewConfig } from "./entry-view";

export const metadata = { title: "Dojo roster" };
export const dynamic = "force-dynamic";

export default async function DojoRosterPage() {
  const [view, past, access, readOnlyPreview] = await Promise.all([
    getPortalView(),
    getPastRosters(),
    getDojoAccess(),
    viewAsDojoId(),
  ]);

  // Not signed in, or signed in as somebody who is not a contact anywhere.
  // `/dojo` handles both and explains the difference.
  if (!view.ok) redirect("/dojo");

  const { dojo, year, entrants, contact } = view.value;
  const pastYears = past.ok ? past.value : [];

  /**
   * The Enter tab's props, or nothing at all.
   *
   * Built here rather than inside `RosterShell`, because everything it needs is
   * a server read and the shell is a client component. Absent whenever this
   * event does not offer dojo entry — see `RosterTabs.canEnter` for why that is
   * an absence rather than a disabled tab.
   *
   * **The fee waiver's guest list is never sent.** These props are serialized
   * into the page, and `FeeWaiverRule.guests` is the organizers' list of comped
   * people by name and address — the same reasoning `/register` gives for
   * stripping it there. The consequence is the same and is the safe direction:
   * a rep entering a waived sensei sees a price on the card until the quote
   * comes back from the server with the real figure.
   */
  const entry = await entryProps(year);

  return (
    <main className="min-h-svh bg-background">
      {/*
        D. An admin is looking at somebody else's portal, and
        the one thing that must not happen is forgetting it — reading this
        roster, acting on it, and believing it was their own screen. So the bar
        is above the header, in `--warn`, not dismissible, and it says the two
        things that matter: whose view this is, and that every control below
        will refuse. The refusal itself is `requireDojoWrite()`'s, not this
        bar's; this only explains it in advance.
      */}
      {readOnlyPreview && (
        <div className="border-b border-warn/50 bg-warn/10">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm sm:px-6">
            <Eye className="size-4 shrink-0 text-warn" aria-hidden />
            <p className="min-w-0">
              <strong className="font-semibold">
                Previewing {dojo.name}&rsquo;s portal as an organizer.
              </strong>{" "}
              <span className="text-muted-foreground">
                Read-only — nothing here will save. This was written to the audit log.
              </span>
            </p>
            <Link
              href="/admin/dojos"
              className="ml-auto shrink-0 rounded-md border border-warn/50 px-3 py-1 font-medium hover:bg-warn/20"
            >
              Stop
            </Link>
          </div>
        </div>
      )}

      <header className="border-b bg-brand-primary text-brand-primary-foreground">
        <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
          <p className="text-xs font-medium tracking-widest text-brand-accent uppercase">{BRAND.name} {year}</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">
            {dojo.name}
            {dojo.abbrev && <span className="ml-2 text-white/60">{dojo.abbrev}</span>}
          </h1>
          <p className="mt-1 text-sm text-white/70">
            {entrants.length} {entrants.length === 1 ? "person" : "people"} registered · signed in as{" "}
            {contact.name}
          </p>
          {/* Only rendered for somebody listed on more than one dojo — a
              regional lead on their own club and the one they founded. */}
          {access && access.dojos.length > 1 && (
            <DojoSwitcher dojos={access.dojos} currentId={dojo.id} />
          )}
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <RosterShell view={view.value} pastYears={pastYears} {...(entry ? { entry } : {})} />

        <p className="border-t pt-4 text-xs text-muted-foreground">
          {/* This paragraph used to say the opposite — that anyone with the link
              could see and edit the page. It is the shortest summary of what
 changed, and it is worth a rep reading it once. */}
          Only the people listed under &ldquo;Who can open this roster&rdquo; can see this page, and
          only this dojo&apos;s roster.
        </p>
      </div>
    </main>
  );
}

/**
 * Everything the Enter tab needs, read once, or `undefined`.
 *
 * `getDojoEntryContext` answers what this event permits — it re-derives the
 * session itself and is the same function `createDojoEntry` agrees with. What
 * is added here is only the shape of the questions: the days on sale, the
 * price items, the divisions and the exam, exactly as `/register` assembles
 * them for the public form.
 */
async function entryProps(year: string) {
  const context = await getDojoEntryContext();
  if (!context.ok) return undefined;

  const [settings, pricing, divisions] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
  ]);
  if (!settings || !pricing) return undefined;
  // Asked of the settings rather than trusted from the context, so the tab and
  // the write cannot disagree about whether this event offers dojo entry at all.
  if (!dojoEntryAllowed(settings.registrationMode)) return undefined;

  const shinsa = shinsaOffer(settings);

  const config: EntryViewConfig = {
    collect: collectionPolicy(settings),
    ageOptions: settings.ageOptions,
    ageCutoffDate: settings.ageCutoffDate,
    // Only the days the open window will actually sell. With nothing open the
    // list is empty and the screen refuses to submit, which is the honest shape
    // of "you cannot enter anybody today".
    days: settings.days.filter((d) => context.value.allowedDayIds.includes(d.id)),
    dayItems: pricing.items.filter((i) => i.active && i.kind === "event-day"),
    mealItems: pricing.items.filter((i) => i.kind === "meal"),
    mealsEnabled: context.value.mealsEnabled,
    divisions,
    // A rep is never asked the host dojo's volunteer questions on somebody
    // else's behalf, whichever club they represent. Those are the person's own.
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

  return {
    config,
    /*
     * Read from the settings rather than carried in the portal context, for
     * the same reason `dojoEntryAllowed` is: the tab and the write must not be
     * able to disagree about what this event accepts.
     */
    method: dojoEntryMethod(settings.dojoEntryMethod),
    eventName: BRAND.longName,
    waiverMode: context.value.waiverMode,
    windowLabel: context.value.windowLabel,
    maxPerBatch: context.value.maxPerBatch,
    problems: context.value.problems,
  };
}
