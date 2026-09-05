import type { TournamentSettings } from "@/types";

/**
 * The public menu — one list, read by the program nav and the landing page.
 *
 * These two surfaces held **separate hand-maintained arrays** with the same
 * switch logic in each, and they had already drifted: `/about` was "About" in
 * the nav and "Venues & hotels" on the landing page, so the same page had two
 * names depending on which one you came from. Adding a page meant remembering
 * both. This file is the one place either of them reads.
 *
 * Pure — no React, no Firestore, no `Date`. `verify:nav` runs it with the
 * switches in every combination that matters, which is the point of keeping it
 * out of the components.
 *
 * **A link appears only when the page behind it has something on it.** The five
 * publish switches start off and go on one at a time over February and
 * March, so a menu listing all of them from July is a menu that is mostly
 * dead ends — and a dead end on the one page somebody opened in a hall is worse
 * than a shorter menu. Divisions, Officials, About and History have no switch
 * because they are the program's own information rather than the day's, so they
 * are always there. Typing a switched-off address still reaches the page, which
 * then says *not published yet* rather than 404ing.
 */

export type NavKey =
  | "next"
  | "schedule"
  | "brackets"
  | "scores"
  | "results"
  | "divisions"
  | "participants"
  | "shinpan"
  | "officials"
  | "about"
  | "history"
  | "archive";

export interface NavLink {
  key: NavKey;
  href: string;
  label: string;
}

/**
 * Three kinds of page, in the order somebody wants them.
 *
 * The groups are not decoration. `day` is read once, in a hall, on a phone;
 * `reference` is read beforehand while deciding what to enter; `meta` is read
 * once ever. A flat list gave "Past years" the same weight as "Find your
 * match", which is the wrong answer on the only day that matters.
 *
 * **The order never changes with the phase.** It does not need to: the day
 * group is empty until its switches go on, so Divisions is naturally first for
 * eleven months and fifth on tournament day without anything reordering itself.
 * A menu that rearranges is one nobody can learn, and the people using it hard
 * are volunteers who used it an hour ago.
 */
export interface ProgramNav {
  day: NavLink[];
  reference: NavLink[];
  meta: NavLink[];
}

export interface NavInput {
  published: TournamentSettings["published"];
  /** Whether any past year has been archived. No switch — it is either there or not. */
  hasArchive: boolean;
}

export function programNav({ published, hasArchive }: NavInput): ProgramNav {
  return {
    day: [
      // Gated by the brackets switch rather than one of its own: it reads the
      // draws, so it has nothing to show without them.
      ...(published.brackets ? [link("next", "/next", "Find your match")] : []),
      ...(published.schedule ? [link("schedule", "/schedule", "Schedule")] : []),
      ...(published.brackets ? [link("brackets", "/brackets", "Brackets")] : []),
      // After Brackets, because the day reads that way — the draw, then what
      // happened in it. **Both switches**, and `scores` alone is not enough:
      // it rides on `brackets` for the same reason `divisionVisibility` says,
      // so a menu offering it while brackets is off would link to a page that
      // renders "not published".
      ...(published.scores && published.brackets
        ? [link("scores", "/scores", "Scores")]
        : []),
      ...(published.results ? [link("results", "/results", "Results")] : []),
    ],
    reference: [
      link("divisions", "/divisions", "Divisions"),
      ...(published.participants ? [link("participants", "/participants", "Participants")] : []),
      ...(published.shinpan ? [link("shinpan", "/shinpan", "Shinpan")] : []),
      link("officials", "/officials", "Officials"),
    ],
    meta: [
      // `/` and not `/about`: the landing page *is* the about page, and
      // `/about` is a redirect kept only for links made before they merged.
      link("about", "/", "About"),
      // No switch — the lineage of the gathering is the program's own
      // information, like Divisions and Officials. It sits between About and
      // Past years because it is the story those placings are the end of.
      link("history", "/history", "History"),
      ...(hasArchive ? [link("archive", "/archive", "Past years")] : []),
    ],
  };
}

/** The same menu as one list, for surfaces that do not draw the groups. */
export function programNavFlat(input: NavInput): NavLink[] {
  const nav = programNav(input);
  return [...nav.day, ...nav.reference, ...nav.meta];
}

/**
 * The one thing to do right now — or nothing.
 *
 * Registration and Find your match are the **same slot**, because only one of
 * them is ever the answer: you are either signing up in March or standing in
 * the hall in April. Giving them one place to appear is what stops the menu
 * carrying two accent buttons, and it is why this returns a single link rather
 * than a list.
 *
 * They *can* both be live at once — `allowedDayIds` admits a day-of window for
 * the seminar, so somebody may still be registering on the Saturday while the
 * draws are up. Find your match wins that tie: the hall is the more urgent
 * room.
 *
 * Both booleans are the signals the pages already use — the registration
 * window's own dates and the brackets switch — deliberately **not**
 * `settings.phase`, which an organizer sets by hand and which would be a second
 * source of truth able to disagree with the button on the page it links to.
 */
export function primaryAction({
  registrationOpen,
  bracketsPublished,
  seminarOnly = false,
}: {
  registrationOpen: boolean;
  bracketsPublished: boolean;
  /**
   * The open window sells some days but **not the tournament**.
   *
   * At-the-door registration is for the seminar: somebody arriving on the
   * Friday can still be entered for Friday and Saturday, and the draws for
   * Sunday are long since made. One button that says "Click to register!"
   * during that window invites a competitor to try to enter a tournament that
   * closed a week ago, so the verb names what is still on sale.
   */
  seminarOnly?: boolean;
}): { href: string; label: string; key: NavKey | "register" } | null {
  if (bracketsPublished) return { href: "/next", label: "Find your match!", key: "next" };
  if (registrationOpen) {
    return {
      href: "/register",
      label: seminarOnly ? SEMINAR_ONLY_LABEL : "Click to register!",
      key: "register",
    };
  }
  return null;
}

/**
 * The other thing on offer, when the hero's one accent button is not it.
 *
 * **This is not the two-button hero coming back.** That was two *accent*
 * buttons, each shouting, with nothing to say which was the answer — and on
 * the Saturday morning it invited a competitor standing in the hall to go and
 * register for a tournament whose draws were already up. `primaryAction` is
 * still the single answer to "what do I do now", and it still wins the accent.
 *
 * What this fixes is the other half of that state: registration open, the
 * brackets published, and **no way to reach the form at all** from the page
 * everybody lands on. The callout beside it says when registration closes,
 * which is a sentence about a door with no handle on it. So the door gets a
 * handle, drawn quietly — an outline against the accent — and the reader can
 * still tell in one glance which one the page thinks they want.
 *
 * Returns `null` whenever registration is already the primary, when it is not
 * open, or when there is no primary at all: in each of those the accent button
 * either *is* this or there is nothing to be second to.
 */
export function secondaryAction({
  primary,
  registrationOpen,
  seminarOnly = false,
  demo = false,
}: {
  primary: { key: NavKey | "register" } | null;
  registrationOpen: boolean;
  seminarOnly?: boolean;
  /**
   * This deployment is the public demo.
   *
   * The only thing it changes is the wording. A club running its own
   * tournament has competitors on this page and the verb is "Register"; the
   * demo has people evaluating the software, and inviting them to *try* the
   * flow is both more accurate about what they are about to do and the thing
   * they came for. Read from the deployment's own flag, which is exactly the
   * "this deployment is the shop window" flag — see `apphosting.yaml`.
   */
  demo?: boolean;
}): { href: string; label: string; key: "register" } | null {
  if (!primary || primary.key === "register" || !registrationOpen) return null;
  return {
    href: "/register",
    label: seminarOnly ? SEMINAR_ONLY_LABEL : demo ? "Try the registration flow" : "Register",
    key: "register",
  };
}

/**
 * Whether the window that is open right now can still sell the tournament.
 *
 * Pure, and asked of the days rather than of a window id, so a year that names
 * its windows differently still gets the right answer. A window with no
 * `allowedDayIds` sells everything — that is what absent means everywhere else
 * in the price list — and a year with no tournament day cannot be seminar-only
 * because there is nothing to exclude.
 */
/**
 * What the accent button says while only the seminar is still on sale.
 *
 * Exported because **two** buttons say it — the hero's, through
 * `primaryAction`, and the one in the landing page's Registration Info
 * section. They are the same state and the same action, and they sat a
 * hundred lines apart in different files saying different things until
 * 2026-08-29, when the section's still read "Register" underneath a sentence
 * announcing that the tournament had closed.
 */
export const SEMINAR_ONLY_LABEL = "Click to Register for Seminar only";

export function sellsSeminarOnly(
  window: { allowedDayIds?: string[] } | null,
  days: { id: string; kind: string }[]
): boolean {
  const tournament = days.find((d) => d.kind === "tournament");
  if (!tournament || !window?.allowedDayIds?.length) return false;
  return !window.allowedDayIds.includes(tournament.id);
}

const KEYS: Record<string, NavKey> = {
  next: "next",
  schedule: "schedule",
  brackets: "brackets",
  scores: "scores",
  results: "results",
  divisions: "divisions",
  participants: "participants",
  shinpan: "shinpan",
  officials: "officials",
  about: "about",
  history: "history",
  archive: "archive",
};

/**
 * Which menu item a path belongs to, for the "you are here" mark.
 *
 * The **first segment only**, so `/brackets/mens-kyu` and `/archive/2024` light
 * their parent rather than nothing — a competitor deep in one division's sheet
 * is still on Brackets.
 *
 * `/` marks **About**, because the landing page is the about page: it carries
 * the dates, the venues, the hotels and the divisions, and a menu whose About
 * entry points at a page it then refuses to mark is a menu that looks broken.
 */
export function activeNavKey(pathname: string | null | undefined): NavKey | null {
  if (!pathname) return null;
  const path = pathname.split("?")[0];
  const first = path.split("/").filter(Boolean)[0];
  if (!first) return path.startsWith("/") ? "about" : null;
  return KEYS[first] ?? null;
}

function link(key: NavKey, href: string, label: string): NavLink {
  return { key, href, label };
}
