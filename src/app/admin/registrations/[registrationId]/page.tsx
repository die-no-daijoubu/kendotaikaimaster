import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { getCheckInHistoryView } from "@/lib/check-in-admin";
import { getTournamentYear, mailPause } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import { heldByPause } from "@/lib/mail-policy";
import { getRegistration } from "@/lib/registration";
import { getDeskContext } from "@/lib/registration-desk";
import { requireAdmin } from "@/lib/roles";
import { getAllDivisions, getPricing, getSettings } from "@/lib/tournament";
import { activeWindow } from "@/lib/registration-window";
import { today } from "@/lib/dates";
import { RegistrationDesk } from "./desk";

export const metadata = { title: "Registration" };
export const dynamic = "force-dynamic";

/**
 * One registration, as an organizer works on it.
 *
 * **This is not `/register/manage/[id]` with an admin guard**, and until it
 * existed there was no organizer edit path at all: the table linked to the
 * registrant's own form, and that form refuses the moment every registration
 * window has closed. So from the March deadline onward — which is when almost
 * every change arrives — nobody could change anything. Recorded as.
 *
 * The differences are rules, not chrome: editing after the close is normal here,
 * a day or a meal that is no longer on sale can be added with a recorded reason,
 * somebody can be moved between dojos, marked as refereeing rather than
 * competing, placed on a team, cancelled with a refund or dropped without one.
 * The registrant's form can do none of those and should not be able to.
 *
 * Divisions are loaded with `getAllDivisions` rather than the active ones,
 * because somebody may be sitting in a division that has since been cancelled
 * and a picker that cannot show where they are is a picker that loses it on the
 * next save.
 */
export default async function RegistrationDeskPage({
  params,
}: {
  params: Promise<{ registrationId: string }>;
}) {
  const { registrationId } = await params;

  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  // The one flow this screen's save sends. Asked per-flow rather than as
  // "is mail paused", because a pause may now let a named flow through and
  // the toast would otherwise tell an organizer the diff was held while it
  // was landing in somebody's inbox.
  //
  // **With the year**, which this dropped. It was harmless while an unnarrowed
  // exception was the only thing the year could change; it stopped being
  // harmless when a rehearsal began holding its own mail, because the banner
  // would then promise a diff was being emailed from a year that sends nothing.
  // `sendMail` is asked the same question with the same three arguments, and
  // `verify:mail` pins that call site at source for the same reason.
  const mailIsPaused = heldByPause(await mailPause(), "registration-edited", year);
  const registration = await getRegistration(year, registrationId);

  if (!registration) {
    return (
      <main className="mx-auto max-w-3xl space-y-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Not found</h1>
        <p className="text-sm text-muted-foreground">
          There is no registration with that id in {year}.
        </p>
        <Link href="/admin/registrations" className="text-sm underline underline-offset-4">
          Back to registrations
        </Link>
      </main>
    );
  }

  const [settings, pricing, divisions, dojos, context, checkIns] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getAllDivisions(year),
    getDojos(year),
    getDeskContext(year, registration),
    getCheckInHistoryView(year, registrationId),
  ]);

  if (!settings || !pricing) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">
          This year has no settings or price list, so a registration cannot be re-priced.
        </p>
      </main>
    );
  }

  const current = activeWindow(settings.registrationWindows, today());

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <Link
          href="/admin/registrations"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          <ArrowLeft className="size-3.5" />
          All registrations
        </Link>
      </div>

      <RegistrationDesk
        registration={registration}
        settings={settings}
        divisions={divisions}
        dojos={dojos.map((d) => ({ id: d.id, name: d.name, abbrev: d.abbrev }))}
        mailPaused={mailIsPaused}
        dayItems={pricing.items.filter((i) => i.kind === "event-day" && i.active)}
        mealItems={pricing.items.filter((i) => i.kind === "meal" && i.active)}
        context={context}
        currentWindow={
          current
            ? {
                id: current.id,
                label: current.label,
                allowedDayIds: current.allowedDayIds,
                mealsEnabled: current.mealsEnabled,
              }
            : null
        }
        originalWindowLabel={
          settings.registrationWindows.find((w) => w.id === registration.windowId)?.label ??
          registration.windowId
        }
        // What this organizer may waive, not what they are. The screen turns it
        // into a sentence; `deskLatitude` is where the policy is decided, and
        // the server applies it again rather than trusting this.
        role={guard.session.staff?.role}
        checkIns={checkIns}
      />
    </main>
  );
}
