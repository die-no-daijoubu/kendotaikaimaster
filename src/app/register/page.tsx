import { BRAND } from "@/lib/branding";
import { eventYear } from "@/lib/events-store";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getTournamentYear } from "@/lib/config";
import { formatLong } from "@/lib/dates";
import { getDojos } from "@/lib/dojos";
import { selfRegistrationAllowed } from "@/lib/dojo-entry";
import { resolveRegistrationState } from "@/lib/registration-window";
import { displayDate } from "@/lib/rehearsal-session";
import { canActAsRegistrant, getSession } from "@/lib/session";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { RegistrationForm } from "./registration-form";

export const metadata = { title: "Register" };

/**
 * Never cached. Which window is open depends on today's date, the price list
 * changes up to the moment registration opens, and a stale copy of either would
 * quote last month's prices to somebody about to pay them.
 */
export const dynamic = "force-dynamic";

export default async function RegisterPage({
  searchParams,
}: {
  // `/register/manage`'s "Start another registration" carries the
  // dojo forward as `?dojo=<id>`. Validated against the real list inside
  // `RegistrationForm` — an unknown or forged id is simply ignored, not shown.
  //
  // adds `?minors=1` to the same link, which opens the form as a
  // parent adding a child rather than as somebody entering themselves. Neither
  // is a permission: both only decide what the first screen is already filled
  // in with, and the server checks everything it always checked.
  searchParams: Promise<{ dojo?: string; minors?: string }>;
}) {
  const { dojo, minors } = await searchParams;
  const year = await getTournamentYear();
  /*
   * What the headings print. For an event whose id is not its year the
   * threaded key is that id, which read at the top of the
   * registration form. A no-op for every ordinary event.
   */
  const shownYear = await eventYear(year);
  const [settings, pricing, divisions, dojos, session] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
    getDojos(year),
    getSession(),
  ]);

  if (!settings || !pricing) {
    return (
      <Shell title={`${BRAND.name} ${shownYear}`}>
        <p>Registration for {shownYear} is not set up yet. Please check back shortly.</p>
      </Shell>
    );
  }

  // `displayDate()` rather than `today()`. A read, and this
  // page's only one: the *submit* below is still priced against the server's
  // own date inside `createRegistrationCart`, which takes no preview.
  const state = resolveRegistrationState(settings.registrationWindows, await displayDate());
  const isOrganizer = Boolean(session?.staff);

  /**
   * The event enters people through their clubs, not through this form.
   *
   * Shown before the sign-in gate and before the window check, for the same
   * reason the closed state is: somebody who cannot use this page should be
   * told why on arrival, not asked to prove who they are and told afterwards.
   *
   * **It explains and points rather than disappearing.** A 404 would be the
   * cleanest story and the least useful one — the person most likely to hit
   * this is somebody whose club is not listed, and they need an address to
   * write to. Organizers still get through, exactly as they do outside a
   * window, because previewing the form is how they check it.
   *
   * The submit is unaffected either way. `createRegistrationCart` has never
   * consulted `registrationMode` and does not now: this setting decides what
   * the public is *offered*, and an organizer entering somebody through the
   * desk on a dojo-mode event is a thing that should keep working.
   */
  if (!selfRegistrationAllowed(settings.registrationMode) && !isOrganizer) {
    return (
      <Shell title={`${BRAND.name} ${shownYear} registration`}>
        <p>
          Entries for this event come through your dojo. Your club representative enters everyone
          together, and you will be emailed anything that needs your own signature.
        </p>
        <p className="text-sm text-muted-foreground">
          If you are the representative,{" "}
          <Link href="/dojo" className="underline underline-offset-4">
            open your dojo&rsquo;s roster
          </Link>
          .
        </p>
        {settings.contactEmail && (
          <p className="text-sm text-muted-foreground">
            Not attached to a listed dojo? Write to{" "}
            <a href={`mailto:${settings.contactEmail}`} className="underline underline-offset-4">
              {settings.contactEmail}
            </a>{" "}
            and the organizers will enter you.
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          <Link href="/" className="underline underline-offset-4">
            Back to the event details
          </Link>
        </p>
      </Shell>
    );
  }

  // The closed state is shown before the sign-in gate on purpose: somebody who
  // arrives in August should be told when registration opens, not asked to
  // prove who they are first and told afterwards.
  if (state.status !== "open" && !isOrganizer) {
    return (
      <Shell title={`${BRAND.name} ${shownYear} registration`}>
        <p>{closedMessage(state)}</p>
        <p className="text-sm text-muted-foreground">
          <Link href="/" className="underline underline-offset-4">
            Back to the event details
          </Link>
        </p>
      </Shell>
    );
  }

  /**
   * Registration needs a **verified** address.
   *
   * The gate is not about coming back later — that is the part people assume.
   * It is the waiver: a signature is attributed to somebody who proved they own
   * the mailbox, which the email-link sign-in does and a self-serve password
   * account does not. `canActAsRegistrant` has the whole argument.
   */
  if (!canActAsRegistrant(session)) redirect("/register/sign-in?from=%2Fregister");

  // For an organizer previewing outside a window, the nearest window's rules
  // stand in — so the form renders with real days and real meal availability
  // rather than an empty shell. Submitting is still refused server-side.
  const window =
    state.status === "open"
      ? state.window
      : state.status === "before"
        ? state.next
        : state.status === "between"
          ? state.next
          : state.status === "closed"
            ? state.last
            : settings.registrationWindows[0];

  if (!window) {
    return (
      <Shell title={`${BRAND.name} ${shownYear} registration`}>
        <p>No registration windows are configured yet.</p>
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
            <h1 className="mt-1 text-xl font-semibold tracking-tight">Registration</h1>
          </div>
          <Link href="/" className="text-sm text-white/70 underline-offset-4 hover:underline">
            Event details
          </Link>
        </div>
      </header>

      <RegistrationForm
        settings={settings}
        divisions={divisions}
        dayItems={pricing.items.filter((i) => i.active && i.kind === "event-day")}
        mealItems={pricing.items.filter((i) => i.kind === "meal")}
        shinsaItems={pricing.items.filter((i) => i.active && i.kind === "shinsa")}
        dojos={dojos.map((d) => ({
          id: d.id,
          name: d.name,
          abbrev: d.abbrev,
          hasContact: d.contacts.some((c) => c.email.trim()),
        }))}
        window={window}
        preview={state.status !== "open"}
        initialDojoId={dojo}
        minorsOnly={minors === "1"}
        {...(pricing.feeWaiver
          ? {
              /*
               * — the form draws no prices for somebody who will
               * not be charged, so it has to know the rule.
               *
               * **The guest list is stripped.** `FeeWaiverRule.guests` is the
               * organizers' list of comped people, by name and email, and this
               * component's props are serialized into the page for every
               * registrant to read. The two threshold numbers are already
               * public — `publicPriceList` prints "7 Dan and above" on the
               * landing page — and they are all the form needs to suppress a
               * price. A named guest therefore sees prices until the review
               * step, where the server's own answer arrives with a total of
               * $0.00 and the reason beside it. That is the safe direction.
               */
              feeWaiver: {
                enabled: pricing.feeWaiver.enabled,
                minRankValue: pricing.feeWaiver.minRankValue,
                ...(pricing.feeWaiver.titledMinRankValue != null
                  ? { titledMinRankValue: pricing.feeWaiver.titledMinRankValue }
                  : {}),
                ...(pricing.feeWaiver.includesMeals != null
                  ? { includesMeals: pricing.feeWaiver.includesMeals }
                  : {}),
                guests: [],
              },
            }
          : {})}
        {...(state.status !== "open" && isOrganizer
          ? {
              /*
               * dry run. Offered only when nothing is open *and*
               * the viewer is staff — with a window open there is one honest
               * answer to what a cart costs, and offering three would invite
               * quoting somebody the wrong one.
               *
               * The list decides what is offered; `quoteAction` checks the
               * session again before honouring any of it.
               */
              dryRunWindows: settings.registrationWindows.map((w) => ({
                id: w.id,
                label: w.label,
              })),
            }
          : {})}
        signedInEmail={session?.email ?? ""}
      />
    </main>
  );
}

function closedMessage(state: ReturnType<typeof resolveRegistrationState>): string {
  switch (state.status) {
    case "before":
      return `Registration opens ${formatLong(state.next.opensAt)}.`;
    case "between":
      return `${state.previous.label} closed on ${formatLong(state.previous.closesAt)}. ${
        state.next.label
      } opens ${formatLong(state.next.opensAt)}.`;
    case "closed":
      return `Registration closed on ${formatLong(state.last.closesAt)}. If you still need to enter, write to the organizers.`;
    default:
      return "Registration is not open at the moment.";
  }
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-lg flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {children}
    </main>
  );
}
