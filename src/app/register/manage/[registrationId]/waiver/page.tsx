import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

import { BRAND } from "@/lib/branding";
import { getTournamentYear } from "@/lib/config";
import { needsWaiver } from "@/lib/dojo-entry";
import { eventYear } from "@/lib/events-store";
import { getRegistration } from "@/lib/registration";
import { canActAsRegistrant, getSession } from "@/lib/session";

import { SignWaiverForm } from "./sign-form";

export const metadata = { title: "Sign your waiver" };
export const dynamic = "force-dynamic";

/**
 * Where the "sign your waiver" email lands, once somebody has signed in.
 *
 * Its own page rather than a panel on the edit screen, because it is the one
 * thing the recipient was asked to do and the edit screen is eleven other
 * things. Somebody who opens it having already signed is told so and sent back
 * rather than shown an empty form — that is the ordinary case for a second
 * click on an email, not an error.
 *
 * **Reachable while registration is closed**, unlike the edit screen next door.
 * An unsigned entry on the Friday of the event is exactly when this matters,
 * and the deadline that stops somebody changing their divisions has nothing to
 * do with whether they may sign for themselves.
 */
export default async function SignWaiverPage({
  params,
}: {
  params: Promise<{ registrationId: string }>;
}) {
  const { registrationId } = await params;

  const session = await getSession();
  if (!canActAsRegistrant(session)) {
    redirect(
      `/register/sign-in?from=${encodeURIComponent(`/register/manage/${registrationId}/waiver`)}`
    );
  }

  const year = await getTournamentYear();
  const shownYear = await eventYear(year);
  const registration = await getRegistration(year, registrationId);

  /*
   * Ownership by uid, which is what the claim already settled: signing in with
   * the address on the entry rewrites `registrantUid` inside authentication, so
   * by the time this page renders a dojo-entered person owns their own entry.
   * An organizer passes too, matching the edit screen — but the *write* checks
   * `mayWaiveFor` rather than this, so an organizer cannot sign for anybody.
   */
  const isOwner = registration?.registrantUid === session!.uid;
  const isOrganizer = Boolean(session!.staff);
  if (!registration || (!isOwner && !isOrganizer)) {
    return (
      <Shell title="Entry not found">
        <p className="text-muted-foreground">
          That entry could not be found, or it is not yours to sign. If your club entered you,
          sign in with the address they gave — it is the one this email arrived at.
        </p>
        <Link href="/register/manage" className="text-sm underline underline-offset-4">
          Back to your registrations
        </Link>
      </Shell>
    );
  }

  if (!needsWaiver(registration)) {
    return (
      <Shell title="Already signed">
        <p className="flex gap-2 text-muted-foreground">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            {registration.firstName} {registration.lastName} has a signed waiver on file. There is
            nothing left to do.
          </span>
        </p>
        <Link href="/register/manage" className="text-sm underline underline-offset-4">
          Back to your registrations
        </Link>
      </Shell>
    );
  }

  return (
    <main className="min-h-svh bg-background">
      <header className="border-b bg-brand-primary text-brand-primary-foreground">
        <div className="mx-auto flex max-w-3xl items-baseline justify-between gap-4 px-4 py-5 sm:px-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-widest text-brand-accent">
              {BRAND.name} {shownYear}
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight">Sign your waiver</h1>
          </div>
          <Link
            href="/register/manage"
            className="text-sm text-white/70 underline-offset-4 hover:underline"
          >
            Your registration
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        <p className="text-sm text-muted-foreground">
          Your club entered you for this event. Everything else is done — this is the one part
          they could not do for you, because a waiver has to be signed by the person it covers.
        </p>

        <SignWaiverForm
          registrationId={registration.id}
          participantName={`${registration.firstName} ${registration.lastName}`.trim()}
          minor={registration.isMinor}
          guardianName={
            registration.guardian
              ? `${registration.guardian.firstName} ${registration.guardian.lastName}`.trim()
              : ""
          }
        />
      </div>
    </main>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-lg flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {children}
    </main>
  );
}
