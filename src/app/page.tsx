import { BRAND } from "@/lib/branding";
import Image from "next/image";
import Link from "next/link";
import { ClipboardPen, Search } from "lucide-react";
import { getLiveTournamentYear, getTournamentYear } from "@/lib/config";
import { isRehearsalYear } from "@/lib/rehearsal";
import { displayDate, previewDate } from "@/lib/rehearsal-session";
import { getProgramContext, getPublicOfficials, listArchivedYears } from "@/lib/program";
import { getPricing } from "@/lib/tournament";
import { primaryAction, programNav, secondaryAction, sellsSeminarOnly } from "@/lib/program-nav";
import { DeskNav, MobileMenu } from "./(program)/program-menu";
import { PreviewBar } from "./(program)/preview-bar";
import { PreviewDateBar } from "./admin/preview-date-bar";
import { RehearsalBar } from "./admin/rehearsal-bar";
import { EventDetails } from "@/components/event-details";
import { ThemeToggle } from "@/components/theme-toggle";
import { resolveRegistrationState } from "@/lib/registration-window";
import { townOf } from "@/lib/venues";
import { formatLong, formatRange } from "@/lib/dates";
import type { TournamentSettings } from "@/types";

/**
 * Dynamic, where it used to cache for five minutes.
 *
 * `getProgramContext()` reads the publish-switch preview cookie,
 * and a cookie read opts the route out of static rendering. That is a real cost
 * on the busiest page in the app and it was taken deliberately: this page
 * carries the menu, so a cached copy of it would show the **live** link set to
 * somebody in the middle of previewing, and a preview that lies on the one page
 * everybody lands on is not a preview worth having.
 *
 * It also closes the leak by construction — a page that reads the cookie is
 * never written to a shared cache, so a previewed render cannot be served on to
 * the public.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: BRAND.longName,
  description:
    `Dates, venues, divisions, hotels and how to enter the annual ${BRAND.longName}, hosted by ${BRAND.organiser}.`,
};

export default async function HomePage() {
  const [context, archived, pricing] = await Promise.all([
    getProgramContext(),
    listArchivedYears(),
    // **Prices reach the page**, and this comment used to say they did not:
    // the fetch was here only so `venuesWithUses` could name the restaurant a
    // dinner is served at. "What it costs" now reads the same document — the
    // day and bundle rates, the meals, the late fee and the fee waiver — so a
    // price changed on /admin/pricing is changed here in the same click.
    // Nothing about it is gated: see the note on `EventDetails`.
    getPricing(await getTournamentYear()),
  ]);
  const { divisions, previewing, settings, year } = context;
  // The guest sensei, name and grade only — the same list `/officials` prints
  // first, shown here right after the dates because inviting them is why there
  // is a seminar. `getPublicOfficials` is the projected read; nothing stored
  // reaches the page.
  const guestSensei =
    (await getPublicOfficials(context)).find((s) => s.group === "guest-sensei")?.rows ?? [];
  // Outside `(program)`, so this page carries its own chrome — including the
  // rehearsal bar. It is the page an organizer lands on, so it is the one that
  // most needs to say which tournament it is showing.
  const rehearsalLiveYear = isRehearsalYear(year) ? await getLiveTournamentYear() : null;

  // The date this page is *drawn* for. an organizer can ask what
  // the landing page says on February 3 without editing the windows, which
  // would announce that registration is open.
  const now = await displayDate();
  const previewedDate = await previewDate();
  const hasArchive = archived.length > 0;

  /**
   * The one thing to do right now. Registration and Find your match share this
   * slot because only one of them is ever the answer — see `lib/program-nav.ts`
   * for the tie-break on the Saturday, when both can be live at once.
   */
  const registration = settings
    ? resolveRegistrationState(settings.registrationWindows, now)
    : null;
  const seminarOnly = sellsSeminarOnly(
    registration?.status === "open" ? registration.window : null,
    settings?.days ?? []
  );
  const primary = primaryAction({
    registrationOpen: registration?.status === "open",
    bracketsPublished: context.published.brackets,
    // at the door sells the seminar, not the tournament.
    seminarOnly,
  });
  /**
   * The way through to the form when the accent button is pointing somewhere
   * else — which on this demo it always is, because the brackets are published.
   * Null in every state where registration is already the primary or is not
   * open at all. See `secondaryAction` for why this is not the two-button hero
   * coming back.
   */
  const secondary = secondaryAction({
    primary,
    registrationOpen: registration?.status === "open",
    seminarOnly,
  });

  // `context.published` already carries any preview — see getProgramContext.
  const nav = programNav({ published: context.published, hasArchive });

  return (
    <div className="min-h-svh bg-background">
      {rehearsalLiveYear && <RehearsalBar liveYear={rehearsalLiveYear} />}
      {previewedDate && <PreviewDateBar date={previewedDate} />}
      <PreviewBar switches={previewing} />

      <Hero
        settings={settings}
        year={year}
        now={now}
        primary={primary}
        secondary={secondary}
        nav={nav}
      />

      {settings ? (
        /*
          Full width, and the tint alternates by `nth-of-type`.

          Each section is its own full-bleed band and constrains its own column
          — see `components/event-details/section.tsx`. The alternation lives
          here because this is where the sections are siblings, and it is a CSS
          selector rather than an index because a section that has nothing to
          say renders nothing at all: counting in JavaScript would put two quiet
          bands together the first time a tournament had no hotels.
        */
        <div className="[&>section:nth-of-type(even)]:bg-band-quiet [&>section:nth-of-type(even)]:text-band-quiet-foreground">
          <EventDetails
            settings={settings}
            divisions={divisions}
            pricing={pricing}
            guestSensei={guestSensei}
            now={now}
            year={year}
          />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
          <p className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
            Details for {year} will be announced here shortly.
          </p>
        </div>
      )}

      <footer className="border-t bg-muted/40">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-6 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            Organized by{" "}
            <strong className="font-medium text-foreground">{BRAND.organiser}</strong>.
          </p>
          <div className="flex items-center gap-4">
            <a
              href={`mailto:${settings?.contactEmail ?? "organiser@example.org"}`}
              className="underline-offset-4 hover:underline"
            >
              Contact
            </a>
            {/* Same footer entry as the program pages — see `(program)/layout.tsx`. */}
            <Link href="/privacy" className="underline-offset-4 hover:underline">
              Privacy
            </Link>
            <Link href="/login" className="underline-offset-4 hover:underline">
              Organizer sign-in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Hero({
  settings,
  year,
  now,
  primary,
  secondary,
  nav,
}: {
  settings: TournamentSettings | null;
  year: string;
  now: string;
  primary: ReturnType<typeof primaryAction>;
  secondary: ReturnType<typeof secondaryAction>;
  nav: ReturnType<typeof programNav>;
}) {
  const registration = settings ? resolveRegistrationState(settings.registrationWindows, now) : null;
  const days = settings?.days ?? [];
  const dateLine =
    days.length > 1
      ? formatRange(days[0].date, days[days.length - 1].date)
      : days.length === 1
        ? formatLong(days[0].date)
        : null;

  // Only venues a day actually points at — an unplaced day contributes
  // nothing, and a venue configured for some other reason must not leak into
  // a line about where *this* weekend happens. If no day has a venue yet,
  // `towns` is empty and the whole "· towns, MA" clause is skipped below.
  const usedVenueIds = new Set(days.map((d) => d.venueId).filter((id): id is string => Boolean(id)));
  const venues = (settings?.venues ?? []).filter((v) => usedVenueIds.has(v.id));
  // `townOf` rather than a slice of the address here, and it can return null.
  // This line read "100 Example Rd. Springfield, IL" for a month, because the
  // stored address has a full stop where the comma after "St." belongs and the
  // inline version could not tell a street from a town. See `lib/venues.ts`.
  const towns = [...new Set(venues.map((v) => townOf(v.address)))]
    .filter((town): town is string => Boolean(town))
    .join(" & ");

  return (
    // A single committed dark panel.
    // `brand-primary` rather than a theme-aware token because it must not be theme-reactive —
    // see the note in globals.css.
    <header className="bg-brand-primary text-brand-primary-foreground">
      {/*
        The menu, in the same place it sits on every other page: the bottom edge
        of the indigo panel on a laptop, behind a button at the top of it on a
        phone. The landing page used to carry a row of bordered chips halfway
        down instead, so the one page most people arrive on was the one page
        with no navigation where navigation lives.

        This row holds the theme switch and, below `lg`, the menu button. It is
        its own row because the panel `MobileMenu` opens is positioned against
        the nearest positioned ancestor, and hanging it off the whole hero would
        drop the menu below the fold. On a laptop the menu button is gone and
        the switch sits here alone, which is where it sits on every other page.
      */}
      <div className="relative mx-auto flex max-w-5xl items-center justify-end gap-1 px-6 pt-4">
        <ThemeToggle className="size-10 text-white/90 hover:bg-white/10 hover:text-white dark:hover:bg-white/10 [&_svg]:size-4" />
        <MobileMenu nav={nav} />
      </div>

      <div className="mx-auto flex max-w-5xl flex-col items-center gap-8 px-6 pb-14 pt-6 text-center sm:pb-16 md:flex-row md:items-center md:gap-12 lg:pt-10">
        {/*
          The mark and the numbering are one block. The numbering is a caption
          on the mark rather than the first line of the text, which is a line
          off the stack and reads as what it is: which time this has been run.
        */}
        <div className="flex shrink-0 flex-col items-center gap-3">
          <Image
            src="/brand-mark-light.svg"
            alt=""
            width={446}
            height={419}
            priority
            className="h-20 w-auto sm:h-24 md:h-28"
          />
          {settings && (
            <p className="text-center text-xs font-medium uppercase tracking-widest text-brand-accent">
              {ordinal(settings.seminarNumber)} Seminar
              <span className="mx-1.5 text-white/40">·</span>
              {ordinal(settings.tournamentNumber)} Tournament
            </p>
          )}
        </div>

        <div className="space-y-5">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
            {BRAND.name}
          </h1>

          {/*
            Label and value, not a sentence. The date and the hall are the two
            facts somebody checks at a glance, and a run-on line made them one
            thing to read rather than two to scan. The labels are boxed so the
            values line up whatever length they are.
          */}
          {(dateLine || towns) && (
            <dl className="flex flex-col items-center gap-2 text-sm">
              {dateLine && (
                <div className="flex items-center gap-3">
                  <dt className="min-w-16 bg-white/10 px-2.5 py-1 text-center text-xs font-semibold uppercase tracking-wider text-white/70">
                    Date
                  </dt>
                  <dd className="text-base text-white/90 sm:text-lg">{dateLine}</dd>
                </div>
              )}
              {towns && (
                <div className="flex items-center gap-3">
                  <dt className="min-w-16 bg-white/10 px-2.5 py-1 text-center text-xs font-semibold uppercase tracking-wider text-white/70">
                    Venue
                  </dt>
                  <dd className="text-base text-white/90 sm:text-lg">{towns}</dd>
                </div>
              )}
            </dl>
          )}

          {!settings && (
            <p className="max-w-md text-white/80">
              Details for {year} will be announced here shortly.
            </p>
          )}

          {primary?.key !== "register" && (
            <RegistrationCallout settings={settings} now={now} />
          )}

          {/*
            One accent button, whichever one is the answer today,
            and the most prominent place in the app on purpose: this is the
            address on the QR code at the door, and on the day the thing a
            competitor wants is not the price list.

            **Beside it, an outlined second one where there is somewhere else
            to go.** The hero used to be able to show two accent buttons and
            that was rightly removed — neither said which was the answer. What
            replaced it went one step too far: with the brackets published and
            registration still open, the page everybody lands on had no way at
            all to reach the form, and the callout above announced a closing
            date for a door with no handle on it. `secondaryAction` decides
            whether there is a second thing to offer; the weight decides which
            of the two the page thinks you want.
          */}
          {primary && (
            <div className="pt-1">
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link
                  href={primary.href}
                  className="inline-flex items-center gap-2 rounded-md bg-brand-accent px-5 py-2.5 text-sm font-semibold text-brand-accent-foreground transition-opacity hover:opacity-90"
                >
                  {primary.key === "next" && <Search className="size-4" aria-hidden />}
                  {primary.label}
                </Link>
                {/*
                  Outlined, not accent. One button is the answer to "what do I
                  do now" and keeps the colour; this one exists because the
                  form was otherwise unreachable from the page everybody lands
                  on. The difference in weight is what stops it becoming the
                  two-shouting-buttons hero that was removed.
                */}
                {secondary && (
                  <Link
                    href={secondary.href}
                    className="inline-flex items-center gap-2 rounded-md border border-white/40 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                  >
                    <ClipboardPen className="size-4" aria-hidden />
                    {secondary.label}
                  </Link>
                )}
              </div>
              {/*
                Only when there is something the label does not already say.
                The line under "Find your match" described the button beside
                it, and the same sentence is on the page it leads to.
              */}
              {primary.key !== "next" && registration?.status === "open" && (
                <p className="mt-2 text-sm text-white/70">
                  {`${registration.window.label} closes ${formatLong(
                    registration.window.closesAt
                  )}.`}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <DeskNav nav={nav} />
    </header>
  );
}

/**
 * Where registration stands, as a sentence.
 *
 * It draws no button of its own, and it is not rendered at all when
 * registration *is* the hero's primary action — there the accent button
 * carries the verb and the closing date sits under it. What is left is every
 * other state, including the one that matters on the Saturday: registration
 * still open for the seminar while Find your match has taken the slot, said
 * plainly rather than not said at all.
 *
 * When that state is reachable — open, and not the primary — `secondaryAction`
 * now draws the outlined button beside the accent one, so this sentence has
 * something to be a sentence *about*.
 */
function RegistrationCallout({
  settings,
  now,
}: {
  settings: TournamentSettings | null;
  now: string;
}) {
  if (!settings) return null;

  const state = resolveRegistrationState(settings.registrationWindows, now);

  const message =
    state.status === "open"
      ? sellsSeminarOnly(state.window, settings.days)
        ? "Tournament registration is now closed."
        : `Registration Deadline: ${formatLong(state.window.closesAt)}`
      : state.status === "before"
        ? // The deadline as well as the opening: the flyer's April 4 is the
          // fact somebody reading this in August is deciding against, and it
          // used to appear nowhere until the window itself opened.
          `Registration opens ${formatLong(state.next.opensAt)}.`
        : state.status === "between"
          ? `${state.previous.label} has closed. ${state.next.label} accepted until ${formatLong(
              state.next.closesAt
            )}.`
          : state.status === "closed"
            ? "Registration has closed."
            : null;

  if (!message) return null;

  return (
    <p className="inline-flex rounded-md bg-white/10 px-4 py-2 text-sm text-white/90">{message}</p>
  );
}

function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}
