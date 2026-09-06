import Link from "next/link";
import { redirect } from "next/navigation";
import { Lock } from "lucide-react";

import { getTournamentYear } from "@/lib/config";
import { formatLong, today } from "@/lib/dates";
import { formatCents } from "@/lib/pricing";
import { getRegistration } from "@/lib/registration";
import { resolveRegistrationState } from "@/lib/registration-window";
import { canActAsRegistrant, getSession } from "@/lib/session";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { EditRegistrationForm } from "./edit-form";

export const metadata = { title: "Change your registration" };
export const dynamic = "force-dynamic";

export default async function EditRegistrationPage({
  params,
}: {
  params: Promise<{ registrationId: string }>;
}) {
  const { registrationId } = await params;

  const session = await getSession();
  if (!canActAsRegistrant(session)) {
    redirect(
      `/register/sign-in?from=${encodeURIComponent(`/register/manage/${registrationId}`)}`
    );
  }

  const year = await getTournamentYear();
  const registration = await getRegistration(year, registrationId);

  // Ownership, not obscurity. This document holds a home address, a minor's
  // guardian's contact details and a signed waiver.
  const isOwner = registration?.registrantUid === session!.uid;
  const isOrganizer = Boolean(session!.staff);
  if (!registration || (!isOwner && !isOrganizer)) {
    return (
      <Shell title="Registration not found">
        <p className="text-muted-foreground">
          That registration could not be found, or it is not yours to change.
        </p>
        <Link href="/register/manage" className="text-sm underline underline-offset-4">
          Back to your registrations
        </Link>
      </Shell>
    );
  }

  const [settings, pricing, divisions] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
  ]);
  if (!settings || !pricing) {
    return (
      <Shell title="Not available">
        <p className="text-muted-foreground">This tournament is not configured.</p>
      </Shell>
    );
  }

  const state = resolveRegistrationState(settings.registrationWindows, today());

  // Read-only once every window has closed. Deliberately still shows the
  // record: "what did I sign up for" is the question people ask in the week
  // before the event, and it is a fair one long after editing has stopped.
  if (state.status !== "open") {
    return (
      <Shell title={`${registration.firstName} ${registration.lastName}`}>
        <p className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>
            {state.status === "closed"
              ? `Registration closed on ${formatLong(state.last.closesAt)}.`
              : state.status === "before"
                ? `Registration opens ${formatLong(state.next.opensAt)}.`
                : "Registration is not open at the moment."}{" "}
            Write to {settings.contactEmail} for anything that needs changing.
          </span>
        </p>
        <ReadOnly registration={registration} settings={settings} divisions={divisions} />
      </Shell>
    );
  }

  return (
    <Shell title={`${registration.firstName} ${registration.lastName}`}>
      <p className="text-sm text-muted-foreground">
        {registration.dojoNameRaw ?? registration.dojoId} · currently{" "}
        {formatCents(registration.subtotalCents)}
      </p>

      <EditRegistrationForm
        registration={registration}
        settings={settings}
        divisions={divisions}
        dayItems={pricing.items.filter((i) => i.active && i.kind === "event-day")}
        mealItems={pricing.items.filter((i) => i.kind === "meal")}
        shinsaItems={pricing.items.filter((i) => i.active && i.kind === "shinsa")}
        window={state.window}
        isHostDojo={settings.hostDojoIds.includes(registration.dojoId)}
      />
    </Shell>
  );
}

function ReadOnly({
  registration,
  settings,
  divisions,
}: {
  registration: Awaited<ReturnType<typeof getRegistration>>;
  settings: NonNullable<Awaited<ReturnType<typeof getSettings>>>;
  divisions: Awaited<ReturnType<typeof getDivisions>>;
}) {
  if (!registration) return null;

  const days = registration.dayIds
    .map((id) => settings.days.find((d) => d.id === id)?.label ?? id)
    .join(", ");
  const divisionName = (id?: string) => divisions.find((d) => d.id === id)?.name;

  const rows: [string, string][] = [
    ["Days", days],
    ["Individual division", divisionName(registration.individualDivisionId) ?? "—"],
    ["Team division", divisionName(registration.teamDivisionId) ?? "—"],
    ["Age", registration.age.label],
    ["Rank", [registration.rank.title, registration.rank.grade].filter(Boolean).join(" ")],
    ["Email", registration.email],
    ["Phone", registration.phone ?? "—"],
    ["Total", formatCents(registration.subtotalCents)],
  ];

  return (
    <dl className="divide-y rounded-lg border">
      {rows.map(([label, value]) => (
        <div key={label} className="flex gap-4 px-4 py-2.5 text-sm">
          <dt className="w-40 shrink-0 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 flex-1">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="min-h-svh bg-background">
      <header className="border-b bg-brand-primary text-brand-primary-foreground">
        <div className="mx-auto flex max-w-3xl items-baseline justify-between gap-4 px-4 py-5 sm:px-6">
          <h1 className="truncate text-xl font-semibold tracking-tight">{title}</h1>
          <Link
            href="/register/manage"
            className="shrink-0 text-sm text-white/70 underline-offset-4 hover:underline"
          >
            All registrations
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        {children}
        {/*
          The one screen a registrant reaches *about themselves*, which makes it
          the place somebody looks when they want their details out. The footer
          on the public pages carries the same link, but this page has no footer
          — it is its own shell — so without this the person most likely to want
          the notice is the one person who cannot see a link to it.
        */}
        <p className="pt-2 text-xs text-muted-foreground">
          What is kept about you, for how long, and how to have it removed is set
          out in our{" "}
          <Link href="/privacy" className="underline underline-offset-4">
            privacy notice
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
