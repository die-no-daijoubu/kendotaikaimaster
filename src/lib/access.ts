import { NAV } from "@/lib/nav";
import { hasRole } from "@/lib/roles-client";
import type { StaffRole } from "@/types";

/**
 * The lowest standing a person needs to open a given page.
 *
 * Pure — no React, no Firebase, no cookies. `npm run verify:nav` checks every
 * answer below against the guard the page actually runs, which is the only
 * thing that makes a badge worth drawing.
 *
 * **This decides what is *said*, never what is *allowed*.** Every page keeps
 * its own `require*()` call and this file cannot weaken one. That is the same
 * split `lib/view-as.ts` holds, for the same reason: a label that can change
 * access is a permission system with a font.
 *
 * **A badge that disagrees with its guard is worse than no badge**, because it
 * will be believed — by an organizer deciding who to hand an account to, and by
 * whoever reads it in a screenshot. So the admin answers are not written here
 * at all; they come from `NAV`, which the sidebar already draws from, and
 * `verify:nav` compares that against the guard in the page source. Writing them
 * out twice would create exactly the drift the badge is supposed to expose.
 */

/**
 * Staff roles are a hierarchy; the rest of these are not.
 *
 * A dojo contact is not "above" an entrant and not below a viewer — they are
 * different people with different doors. Flattening them into `StaffRole` would
 * force a lie about ordering, so they sit alongside it and the badge says which
 * door rather than how high.
 */
export type AccessLevel = "anyone" | "entrant" | "dojo" | "door" | StaffRole;

export const ACCESS_LABEL: Record<AccessLevel, string> = {
  anyone: "Anyone",
  entrant: "Entrant",
  dojo: "Dojo contact",
  door: "Door pass",
  /*
   * "Volunteer" rather than "Viewer".
   *
   * On an organizer page "Viewer" reads as a spectator, which is the
   * opposite of the role: it is somebody helping to run the event who can
   * see everything and change nothing. The dashboard, meals and check-in all
   * sit here, and those are exactly the screens a volunteer is handed.
   */
  viewer: "Volunteer",
  staff: "Staff",
  admin: "Admin",
};

/** What each badge means, for the tooltip and the System Info matrix. */
export const ACCESS_HINT: Record<AccessLevel, string> = {
  anyone: "No sign-in. Anybody with the link, subject to what has been published.",
  entrant: "The person who registered, signed in as themselves.",
  dojo: "A contact listed on a dojo, for that dojo's people only.",
  door: "Whoever holds the door pass for this checkpoint.",
  viewer: "Helping run the event. Sees everything, changes nothing.",
  staff: "Running the day — courts, scoring, the desk.",
  admin:
    "Changing the event — entries, prices, divisions, schedule — and the things that cannot be undone: accounts, the year switch, publishing.",
};

/**
 * Drawing order, and deliberately not a permission order.
 *
 * Used for the colour ramp and for sorting a legend. `hasRole()` in
 * `roles-client.ts` remains the only thing that decides whether one role
 * satisfies another, and it only knows about staff.
 */
export const ACCESS_ORDER: AccessLevel[] = [
  "anyone",
  "entrant",
  "dojo",
  "door",
  "viewer",
  "staff",
  "admin",
];

/**
 * Routes outside the organizer app, longest prefix wins.
 *
 * `/admin` is absent on purpose — those answers come from `NAV` below.
 */
const PUBLIC_PREFIXES: [string, AccessLevel][] = [
  ["/register/manage", "entrant"],
  ["/register", "anyone"],
  ["/dojo", "dojo"],
  ["/door", "door"],
  ["/login", "anyone"],
  ["/archive", "anyone"],
];

/** `NAV`'s answers, longest prefix first so `/admin/users` beats `/admin`. */
const NAV_PREFIXES: [string, AccessLevel][] = NAV.flatMap((g) =>
  g.items.map((i) => [i.href, i.minimumRole] as [string, AccessLevel])
).sort((a, b) => b[0].length - a[0].length);

const PREFIXES = [...NAV_PREFIXES, ...PUBLIC_PREFIXES].sort(
  (a, b) => b[0].length - a[0].length
);

/**
 * The lowest standing that can open `pathname`.
 *
 * Unknown paths answer `anyone`, which is the safe direction for a *label*: it
 * under-claims. Over-claiming would tell an organizer a page is protected when
 * nothing here has checked that it is.
 */
export function accessLevelFor(pathname: string): AccessLevel {
  const path = pathname.replace(/\/+$/, "") || "/";
  for (const [prefix, level] of PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return level;
  }
  return "anyone";
}

/**
 * Routes that render **two different pages** depending on the reader's role,
 * and the role at which the fuller one appears.
 *
 * There is one, and the badge was lying about it. `/admin` is the landing page,
 * so every role has to be able to open it — `accessLevelFor` therefore answers
 * `viewer`, correctly. But a volunteer and an admin do not get the same screen
 * with a section missing: they get two different screens. A volunteer gets meal
 * counts and two links; an admin gets money taken, entrant and team counts,
 * eligible shinpan and the setup checklist. `/admin/page.tsx` returns early for
 * the first, so the second is never even fetched.
 *
 * A badge reading "Visible to Volunteer" over the admin dashboard is therefore
 * a confident lie in the one corner people check before handing out an account
 * — reported 2026-09-04 from the deployed demo, and the reason this exists.
 *
 * **What does *not* belong in this table**: a page that shows one screen with a
 * block or a column withheld. `/admin/check-in` is the example — a volunteer
 * opens it and works a door, which is the substance of the page, and only the
 * checkpoint editor is admin's. "The lowest role that can open this" is a true
 * and useful answer there. The distinction is whether the lower role gets *the
 * page* or *a different page*.
 */
const CONTENT_TIERS: Record<string, StaffRole> = {
  "/admin": "admin",
};

/**
 * The lowest standing that would see **what is currently on the screen**.
 *
 * `accessLevelFor` answers "what does it take to open this URL"; this answers
 * "who would be shown this". They differ only where `CONTENT_TIERS` says a
 * route renders two different pages, and there the badge has to follow the one
 * actually drawn or it describes a screen the reader is not looking at.
 *
 * `drawnAs` is the **preview** role where one is in force, not the real one —
 * the same value the sidebar filters on. An admin previewing as a volunteer is
 * being shown the volunteer's dashboard, so the badge says Volunteer, which is
 * the whole point of the preview.
 *
 * Still only a label. Nothing here is consulted by a guard, and it cannot be:
 * it takes the role as an argument and returns a word.
 */
export function renderedAccessLevelFor(
  pathname: string,
  drawnAs: StaffRole | undefined
): AccessLevel {
  const path = pathname.replace(/\/+$/, "") || "/";
  const fuller = CONTENT_TIERS[path];
  if (fuller && hasRole(drawnAs, fuller)) return fuller;
  return accessLevelFor(path);
}

/** Every level the app actually uses, in drawing order — for the legend. */
export function levelsInUse(): AccessLevel[] {
  const used = new Set<AccessLevel>(["anyone"]);
  for (const [, level] of PREFIXES) used.add(level);
  return ACCESS_ORDER.filter((l) => used.has(l));
}
