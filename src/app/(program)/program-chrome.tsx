import Link from "next/link";
import { ArrowRight, Info } from "lucide-react";

import { courtClass } from "@/lib/courts";
import type { PublicMove } from "@/lib/program-day";
import type { PublicNotice } from "@/lib/publication";
import { cn } from "@/lib/utils";
import type { CourtId } from "@/types";

/**
 * The furniture every public program page shares.
 *
 * Server components — **every page under `src/app/(program)`, and everything in
 * this file**. These pages are read in a hall on venue wifi, mostly on a phone,
 * to answer one question; a page that ships a JavaScript bundle to answer it is
 * a page that sometimes does not.
 *
 * There are **two** `"use client"` files under here, and each argues its own
 * case: `program-menu.tsx` needs the current path to mark the page you are on,
 * and `division-strip.tsx` needs to scroll a box.
 *
 * **The second half of this rule has changed, and the change is worth stating
 * plainly rather than leaving to be discovered.** It used to read: *a page
 * under here passes nothing to a client component.* `division-strip.tsx` spends
 * that — it receives a division id, name and href, three fields of
 * `getPublicDraws`' already-projected public shape.
 *
 * What survives is the half that was actually load-bearing: **nothing about a
 * person crosses the boundary.** No registration, no competitor, no stored
 * document passed whole — and the three fields that do cross are printed on the
 * same page in plain text a few pixels away, so nothing reaches a browser that
 * was not already on the screen. Anything narrower than that is still a
 * server component, and adding a person to a client prop here is still the
 * mistake this note exists to prevent.
 */

export function PageHeading({
  title,
  lead,
  children,
}: {
  title: string;
  lead?: string;
  children?: React.ReactNode;
}) {
  /*
   * A breadcrumb, the title, and a rule under the lot.
   *
   * Thirteen pages render this, which is why the change is here and not in any
   * of them. The rule is the same one the landing page's bands are separated
   * by: a program page is one section rather than eight, so it gets one rule —
   * under the heading, where it says "the page starts here" instead of leaving
   * a title floating over its own content.
   *
   * **The trail is two levels and always the same two**, because that is the
   * shape of this site: every program page hangs directly off the landing page,
   * and none of them nests. Deriving it from the path would produce the same
   * two links with a way to get them wrong — and `usePathname` would make this
   * a client component, which everything under `(program)` deliberately is not.
   */
  return (
    <header className="space-y-2 border-b border-rule pb-5">
      <nav aria-label="Breadcrumb">
        <ol className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <li>
            <Link href="/" className="underline-offset-4 hover:underline">
              Home
            </Link>
          </li>
          <li aria-hidden>›</li>
          <li aria-current="page" className="text-foreground">
            {title}
          </li>
        </ol>
      </nav>
      <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
      {lead && <p className="max-w-2xl text-sm text-muted-foreground">{lead}</p>}
      {children}
    </header>
  );
}

/**
 * A heading inside a page, under its own rule.
 *
 * `<h2 className="text-lg font-medium">` was written out eight times across
 * seven pages — the same duplication `components/event-details/section.tsx`
 * was extracted to end, on the other half of the site. Eight copies is eight
 * chances for one heading to drift, and it is what kept the program pages on
 * the old vocabulary after the landing page moved to the new one.
 *
 * The rule is the point. A program page is a column of cards rather than a
 * stack of bands, so it separates its sections with the same line the bands
 * are separated by rather than with a colour it has nowhere to put.
 */
export function SectionHeading({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={cn(
        "font-heading border-b border-rule pb-2 text-lg font-semibold tracking-tight",
        className
      )}
    >
      {children}
    </h2>
  );
}

/**
 * A page whose switch is off.
 *
 * Says *not yet*, never *no*. Every one of these pages is published at some
 * point in the year and a visitor who reads "not found" concludes the
 * tournament does not have one — so the wording is about timing, and it points
 * at the page that is always live.
 *
 * `plural` because two of the five things this gates are plural nouns — the
 * brackets and the results — and a single hardcoded "is" published both of them
 * as *"The results for 2026 is not published yet"* for a day. `/divisions` is
 * the page it points at and is deliberately not switch-gated, which is what
 * makes it a safe landing place from here.
 */
export function NotPublished({
  what,
  year,
  plural = false,
}: {
  what: string;
  year: string;
  plural?: boolean;
}) {
  return (
    <div className="rounded-lg border bg-card p-8 text-center">
      <p className="font-medium">
        The {what} for {year} {plural ? "are" : "is"} not published yet.
      </p>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        Under construction. Check again nearer or on the day.
      </p>
      <Link
        href="/divisions"
        className="mt-4 inline-block text-sm underline underline-offset-4 hover:text-foreground"
      >
        See the divisions
      </Link>
    </div>
  );
}

/**
 * The divisions this page is not showing, and why.
 *
 * The single most important thing on any of these pages when something has gone
 * wrong on the day. A competitor who cannot find their division and is told
 * nothing assumes the app has lost them and keeps refreshing; the standing
 * sentence — "Running on paper — check at the court, not here" — sends them to
 * the one place that does know. The wording is `lib/publication.ts`', never
 * this component's.
 */
export function Notices({ notices }: { notices: PublicNotice[] }) {
  if (!notices.length) return null;

  return (
    <section
      aria-label="Divisions not shown here"
      className="space-y-2 rounded-lg border border-warn/50 bg-warn/5 p-4"
    >
      {notices.map((notice) => (
        <p key={notice.divisionId} className="flex items-start gap-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-warn" />
          <span>
            <strong className="font-medium">{notice.divisionName}</strong> — {notice.notice}
          </span>
        </p>
      ))}
    </section>
  );
}

/** "Court B", in the colour the hall, the program and the brackets all use. */
export function CourtBadge({ court, className }: { court: CourtId; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold",
        courtClass(court),
        className
      )}
    >
      Court {court}
    </span>
  );
}

/** Several courts, or a plain sentence when a division has none yet. */
export function CourtBadges({ courts }: { courts: CourtId[] }) {
  if (!courts.length) {
    return <span className="text-xs text-muted-foreground">Court to be announced</span>;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {courts.map((court) => (
        <CourtBadge key={court} court={court} />
      ))}
    </span>
  );
}

/** Upcoming · On now · Finished, with the one that matters coloured. */
export function RunBadge({ state }: { state: "upcoming" | "live" | "done" }) {
  if (state === "live") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
        <span className="size-1.5 rounded-full bg-primary" />
        On now
      </span>
    );
  }
  if (state === "done") {
    return (
      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
        Finished
      </span>
    );
  }
  return null;
}

/**
 * "Changes today" — the matches being fought somewhere other than the sheet says.
 *
 * **One section, three pages.** It was written for `/schedule` and
 * `/brackets` needs exactly the same thing said exactly the same way — a reader
 * who has been sent to the wrong side of the hall is not helped by two pages
 * wording it differently, so it lives here rather than being copied.
 *
 * The move is drawn as a **change**, struck-through court to new court, and
 * never as a bare destination: somebody standing at court C holding a sheet
 * that says court C has to be told the match went to B, not quietly shown a B
 * and left to conclude the app is wrong.
 *
 * `scope` is what changes between the pages. The division page has already
 * named its division in the heading, so repeating it on every row is noise;
 * everywhere else the division is the first thing a reader needs.
 */
export function Changes({
  moves,
  scope = "all",
}: {
  moves: PublicMove[];
  /** `"division"` drops the division name from each row — the page already said it. */
  scope?: "all" | "division";
}) {
  if (!moves.length) return null;

  return (
    <section className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-4">
      <h2 className="text-sm font-semibold">Changes today</h2>
      <p className="text-xs text-muted-foreground">
        These matches are being played somewhere other than the court printed on the bracket
        sheet. The match keeps its number.
      </p>
      <ul className="space-y-2 pt-1">
        {moves.map((move) => (
          <li key={move.matchId} className="flex flex-wrap items-center gap-2 text-sm">
            {move.code && (
              <span className="font-mono text-xs text-muted-foreground">{move.code}</span>
            )}
            {scope === "all" && <span className="font-medium">{move.divisionName}</span>}
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <CourtBadge court={move.movedFrom} className="opacity-60 line-through" />
              <ArrowRight className="size-3.5" />
              <CourtBadge court={move.court} />
            </span>
            <RunBadge state={move.state} />
            <span className="w-full text-xs text-muted-foreground sm:w-auto">{move.notice}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/**
 * The sentence that goes on anything with a time on it.
 *
 * Every clock time on these pages is `projectSchedule`'s estimate from the
 * running order, not a called time — the printed program has never carried more
 * than "lunch around 12:00" and the finals at 5:30, for the honest reason that
 * a hand-maintained timetable is wrong by half past ten. Saying so once, in the
 * same words everywhere, is what stops somebody treating 11:20 as a summons.
 */
export const ESTIMATE_NOTE =
  "Times are estimates from the running order, not called times. Listen for announcements.";
