import { BRAND } from "@/lib/branding";
import Image from "next/image";
import Link from "next/link";
import { getProgramContext, listArchivedYears } from "@/lib/program";
import { primaryAction, programNav } from "@/lib/program-nav";
import { resolveRegistrationState } from "@/lib/registration-window";
import { ThemeToggle } from "@/components/theme-toggle";
import { PageAccessBadge } from "@/components/page-access-badge";
import { cn, ordinal } from "@/lib/utils";
import { DeskNav, MobileBar, MobileMenu } from "./program-menu";
import { PreviewBar } from "./preview-bar";
import { PreviewDateBar } from "../admin/preview-date-bar";
import { RehearsalBar } from "../admin/rehearsal-bar";
import { getLiveTournamentYear } from "@/lib/config";
import { isRehearsalYear } from "@/lib/rehearsal";
import { displayDate, previewDate } from "@/lib/rehearsal-session";

/**
 * The public program: one header, one menu, one footer, on every page a
 * competitor or a spectator ever sees.
 *
 * The menu itself — which links exist, in what order, in which group — is
 * `lib/program-nav.ts`, shared with the landing page so the two cannot drift
 * again. What is decided *here* is how that list is drawn, and it is drawn
 * twice, because a hall and a desk are not the same room:
 *
 * - **Desktop** keeps the horizontal strip. It has the width for all ten items,
 *   so nothing is hidden behind a tap.
 * - **Phones and tablets** get a disclosure instead. The strip used to
 *   side-scroll, which meant that at the ten-item maximum — *tournament day*,
 *   the one moment the hall is reading it — everything past Results was off the
 *   screen with no fade, no chevron, nothing to suggest more existed. A menu
 *   you cannot see the end of is one people assume they have seen all of.
 *
 * The line between them is `lg`, not `sm`. Ten items and the accent button
 * measure ~950px; at `sm` an iPad in portrait drew the strip in 753px, which
 * overlapped Results with Divisions and scrolled the whole page sideways. The
 * breakpoint is sized for the **longest** the menu ever gets, because the short
 * version looks fine at any width and the long one is the version that is up on
 * the day.
 *
 * The disclosure is a plain `<details>`, so it opens before hydration. The menu
 * around it is a client component — marking the page you are on needs the
 * current path, and a layout is rendered once and then kept across every
 * navigation beneath it, so no server-side answer survives a click.
 * `program-menu.tsx` carries the full reasoning and the one property that must
 * not be given up with it; `program-chrome.tsx` says why everything else here
 * stays on the server.
 *
 * `PageAccessBadge` is the **second** such component, added with the access
 * badges, and it is here for the same reason: it names the current page's
 * requirement, so it needs the path that survives a click. This note used to
 * say "the one client component" and is corrected rather than quietly left —
 * the count was load-bearing, because it is what tells the next person that
 * adding a third needs the same justification.
 */
export default async function ProgramLayout({ children }: { children: React.ReactNode }) {
  const context = await getProgramContext();
  const archived = await listArchivedYears();
  const { published, previewing, settings, year } = context;

  /*
   * The rehearsal bar belongs on the public pages more than anywhere else:
   * walking `/register` as a competitor would is the entire point of the
   * feature, and those pages carry nothing else that says which year they are.
   *
   * It costs no cache. `getProgramContext()` above has already read a cookie,
   * so this route was dynamic before this line existed.
   */
  const rehearsalLiveYear = isRehearsalYear(year) ? await getLiveTournamentYear() : null;


  const nav = programNav({ published, hasArchive: archived.length > 0 });
  // The Register button appears when a window is open. Under a date preview
  // it appears when one *would be* — which is the question being asked, and
  // why the menu has to follow the preview as well as the page.
  const drawnFor = await displayDate();
  const previewedDate = await previewDate();
  const primary = primaryAction({
    registrationOpen: settings
      ? resolveRegistrationState(settings.registrationWindows, drawnFor).status === "open"
      : false,
    bracketsPublished: published.brackets,
  });

  /**
   * The thumb-reach bar: the one action, plus the next two day-of pages.
   *
   * Derived rather than listed, so it empties itself. In March the day group
   * is still switched off and the bar is Register alone; on the Saturday it is
   * Find your match, Schedule, Brackets. Results is deliberately not on it — a
   * placing is read once, afterwards, and it is one tap away in the menu.
   */
  const barLinks = primary ? nav.day.filter((l) => l.href !== primary.href).slice(0, 2) : [];

  return (
    <div className="flex min-h-svh flex-col bg-background">
      {rehearsalLiveYear && <RehearsalBar liveYear={rehearsalLiveYear} />}
      {previewedDate && <PreviewDateBar date={previewedDate} />}
      <PreviewBar switches={previewing} />

      {/* The one committed dark panel, matching the landing page and the
          event's own artwork. `brand-primary` rather than a theme-aware token because it must
          *not* be theme-reactive — see the note in globals.css. */}
      <header className="relative bg-brand-primary text-brand-primary-foreground">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
          <Link href="/" className="flex shrink-0 items-center gap-3">
            <Image
              src="/brand-mark-light.svg"
              alt=""
              width={446}
              height={419}
              className="h-9 w-auto"
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight">{BRAND.name}</span>
              <span className="block text-xs text-white/70">
                {/*
                  `settings.year`, not the threaded key, which for an event whose
                  id is not its year is the id — the event's own year is what a
                  reader wants, and it is already loaded here.
                */}
                {settings
                  ? `${settings.year} · ${ordinal(settings.tournamentNumber)} Tournament`
                  : year}
              </span>
            </span>
          </Link>

          {/*
            Everything on the right of the logo, in one row.

            The theme switch is here rather than in the footer because the
            people most likely to want it are reading a phone in a bright hall
            and are not going to scroll a long page to find it. Its own colours
            are spelled out rather than left to the `ghost` variant, whose hover
            is `bg-muted` — a light grey that would flash on the dark panel.

            The accent button is on this row rather than in the strip below for a
            measured reason: ten items plus a ~156px button need more than
            `max-w-5xl` leaves them, so in the strip it either overflowed or
            squeezed Results into Divisions. Up here it uses space the header
            was wasting.

            `relative` is on the header, and `MobileMenu` hangs its panel off
            that — so this row must not introduce a positioned ancestor of its
            own.
          */}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {/*
              The same badge the organizer app carries, so the answer to "who
              can see this?" is in the same corner everywhere. On the public
              program it always reads Anyone — which is the point: it is the
              page that proves the badge is reporting rather than decorating.
              Hidden below `sm`, where the header is already carrying a mark, a
              menu and the gold button.
            */}
            <PageAccessBadge className="hidden border-white/25 bg-white/10 text-white/90 sm:inline-flex" />
            <ThemeToggle className="size-10 text-white/90 hover:bg-white/10 hover:text-white dark:hover:bg-white/10 [&_svg]:size-4" />

            {primary && (
              <Link
                href={primary.href}
                className="hidden shrink-0 items-center rounded-md bg-brand-accent px-4 py-2 text-sm font-semibold text-brand-accent-foreground transition-opacity hover:opacity-90 lg:flex"
              >
                {primary.label}
              </Link>
            )}

            {/* Phones and tablets. */}
            <MobileMenu nav={nav} />
          </div>
        </div>

        <DeskNav nav={nav} />
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-10">
        {children}
      </main>

      {/*
        The one thing somebody is trying to do, on the screen size they are
        trying to do it on.

        Phones only — on a laptop the whole menu is already visible and a bar
        pinned over the content would be taking room to say what is two inches
        above it. `pb-*` on the footer keeps the last line of the page clear of
        it, since a fixed element is out of flow and would otherwise cover the
        contact address. It carries no "More": the menu button in the header is
        always there, so nothing here needs to duplicate it.
      */}
      {primary && <MobileBar primary={primary} links={barLinks} />}

      {/* The band vocabulary, not a one-off wash: `bg-muted/40` over `border-t`
          was a fourth way of saying "a different section starts here". */}
      <footer className={cn("border-t border-rule bg-band-quiet", primary && "pb-16 lg:pb-0")}>
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            Organized by{" "}
            <strong className="font-medium text-foreground">{BRAND.organiser}</strong>.
          </p>
          <div className="flex items-center gap-4">
            <Link href="/" className="underline-offset-4 hover:underline">
              Home
            </Link>
            <a
              href={`mailto:${settings?.contactEmail ?? "organiser@example.org"}`}
              className="underline-offset-4 hover:underline"
            >
              Contact
            </a>
            {/*
              In the footer rather than the menu, which is where people look for
              one — and it has to be *somewhere* on every page. The registration
              form links it too, at the step that asks for the data, but that
              link is only reachable by somebody part-way through registering:
              a parent checking before they start, or somebody who registered
              months ago and now wants their data removed, would never see it.
            */}
            <Link href="/privacy" className="underline-offset-4 hover:underline">
              Privacy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
