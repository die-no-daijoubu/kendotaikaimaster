import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { getTournamentYear } from "@/lib/config";
import { today } from "@/lib/dates";
import { getDojos } from "@/lib/dojos";
import { resolveRegistrationState } from "@/lib/registration-window";
import { requireAdmin } from "@/lib/roles";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { DoorEntry } from "./door-entry";

export const metadata = { title: "New registration" };
export const dynamic = "force-dynamic";

/**
 * Somebody at the desk who has not registered.
 *
 * The last Phase 1 registration gap. It is the organizer's form, not the
 * registrant's with a guard removed: it prices against a *named window* rather
 * than today's date, it takes cash, and its waiver is a piece of paper that an
 * organizer confirms rather than a typed signature. See the notes in
 * `lib/registration-door.ts`.
 *
 * Active divisions only. Everything else on this screen can be corrected on the
 * desk afterwards, but entering somebody into a division that is not running
 * puts them on a bracket sheet that will not be drawn.
 */
export default async function NewRegistrationPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [settings, pricing, divisions, dojos] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
    getDojos(year),
  ]);

  if (!settings || !pricing) {
    return (
      <main className="mx-auto max-w-3xl space-y-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Not configured</h1>
        <p className="text-sm text-muted-foreground">
          {year} has no settings or price list, so nothing can be priced. Set those up on
          Configuration and Prices first.
        </p>
      </main>
    );
  }

  const state = resolveRegistrationState(settings.registrationWindows, today());
  /**
   * Which window to offer first.
   *
   * Whatever is open, and otherwise the last one that closed — which is the
   * honest default for somebody typing up Saturday's walk-ups on Monday. Every
   * window stays selectable, because the organizer knows which day the person
   * actually turned up on and this screen does not.
   */
  const suggested =
    state.status === "open"
      ? state.window.id
      : ([...settings.registrationWindows].sort((a, b) => a.closesAt.localeCompare(b.closesAt)).at(-1)
          ?.id ?? "");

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

      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Register somebody at the door</h1>
        <p className="text-sm text-muted-foreground">
          For a walk-up who never registered online. Price it, take the money, then save — the
          entry is confirmed straight away and a receipt goes to the address you enter.
        </p>
      </header>

      <DoorEntry
        settings={settings}
        divisions={divisions}
        dojos={dojos.map((d) => ({ id: d.id, name: d.name, abbrev: d.abbrev }))}
        dayItems={pricing.items.filter((i) => i.kind === "event-day" && i.active)}
        mealItems={pricing.items.filter((i) => i.kind === "meal" && i.active)}
        windows={settings.registrationWindows.map((w) => ({
          id: w.id,
          label: w.label,
          opensAt: w.opensAt,
          closesAt: w.closesAt,
          allowedDayIds: w.allowedDayIds,
          mealsEnabled: w.mealsEnabled,
          lateFeePerEvent: w.lateFeePerEvent,
        }))}
        suggestedWindowId={suggested}
        registrationOpen={state.status === "open"}
        // So the desk can say what PayPal will keep before taking it. Shown
        // only; the payment record's own fee is computed again on the server.
        {...(pricing.paymentFeeEstimate ? { paymentFeeEstimate: pricing.paymentFeeEstimate } : {})}
      />
    </main>
  );
}
