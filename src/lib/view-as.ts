import { hasRole } from "@/lib/roles-client";
import type { StaffRole, TournamentSettings } from "@/types";

/**
 * Preview state — what an organizer is pretending to be, and nothing else.
 *
 * **The rule this whole file exists to hold: the chrome lies, the boundary does
 * not.** Everything here decides what is *drawn*. Nothing here is ever consulted
 * by a `require*()` guard in `lib/roles.ts`, by `requireDojo()`, or by any
 * Firestore rule. A preview cannot grant anything, because the only questions it
 * answers are presentational ones.
 *
 * That is why every function takes the **real** role or session as its first
 * argument and returns a preview only when the real one already outranks it. A
 * cookie is a value the browser chooses; these functions are what stop a chosen
 * value from meaning anything it should not.
 *
 * Pure — no cookies, no Firestore, no React. `lib/view-as-session.ts` is the
 * request-bound half that actually reads the cookies. `verify:view-as` runs
 * every function here against the cases that matter.
 *
 * Designed in
 */

export const VIEW_AS_ROLE_COOKIE = "view_as_role";
export const VIEW_AS_DOJO_COOKIE = "view_as_dojo";
export const PREVIEW_PUBLISHED_COOKIE = "preview_published";

/** Preview cookies last one working session and no longer. */
export const PREVIEW_MAX_AGE_SECONDS = 60 * 60 * 2;

/** The roles a preview may assume. Admin is absent on purpose — see below. */
export const PREVIEWABLE_ROLES: StaffRole[] = ["staff", "viewer"];

/**
 * The role the organizer app should *draw* as, or null for "draw normally".
 *
 * Three conditions, all required:
 *
 * - the real role is `admin`. Only the top role may preview, because only the
 *   top role is guaranteed to already see everything the preview shows. The
 *   condition is "the top of the ladder", whatever that ladder is;
 * - the requested role is one of `PREVIEWABLE_ROLES`. `admin` is not in that
 *   list, so this can never be used to *raise* anything — a staff member cannot
 *   ask to be drawn as an admin, and an admin cannot usefully ask to be drawn
 *   as themselves;
 * - the requested role ranks strictly below the real one, checked with the same
 *   `hasRole` the guards use rather than a second ordering that could disagree.
 *
 * A `null` return is the safe direction and is what every malformed, unknown or
 * over-reaching value produces.
 */
export function resolveViewAsRole(realRole: StaffRole, requested: unknown): StaffRole | null {
  if (realRole !== "admin") return null;
  if (typeof requested !== "string") return null;
  const role = PREVIEWABLE_ROLES.find((r) => r === requested);
  if (!role) return null;
  // Strictly below: `hasRole(real, role)` says the real role reaches it, and the
  // inequality rules out previewing your own role, which would be a no-op that
  // still lit the banner.
  if (!hasRole(realRole, role) || role === realRole) return null;
  return role;
}

/**
 * The role presentation should use: the preview if there is one, else the real
 * one.
 *
 * Exists so no caller has to write `viewAs ?? realRole` and get it backwards.
 */
export function effectiveRole(realRole: StaffRole, viewAs: StaffRole | null): StaffRole {
  return viewAs ?? realRole;
}

// ─────────────────────────────────────────────────────────────────────────────
// Publish-switch preview
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The six switches that gate a page. `teamRostersConfirmed` is not one.
 *
 * **`scores` is previewable and is not special-cased**, even though it shows
 * nothing unless `brackets` is on too. Forcing `brackets` on alongside it was
 * considered and rejected: a preview exists to answer *what will they get when
 * I turn this on*, and the honest answer to "scores on, brackets off" is an
 * empty menu — which is the state, not a bug in the preview. Teaching this
 * function to fix the organizer's selection would make it the one place that
 * quietly disagrees with `divisionVisibility` about what a switch does.
 *
 * The picker is where the pair is offered together; see `PreviewPicker`.
 */
export const PREVIEWABLE_SWITCHES = [
  "participants",
  "shinpan",
  "schedule",
  "brackets",
  "scores",
  "results",
] as const;

export type PreviewableSwitch = (typeof PREVIEWABLE_SWITCHES)[number];

/** `"brackets,results"` → the two switches, ignoring anything unrecognised. */
export function parsePreviewSwitches(raw: unknown): PreviewableSwitch[] {
  if (typeof raw !== "string" || !raw) return [];
  const wanted = new Set(raw.split(",").map((s) => s.trim()));
  return PREVIEWABLE_SWITCHES.filter((s) => wanted.has(s));
}

/**
 * The switches as the preview should see them.
 *
 * **Forces on, never off.** A preview answers "what will they get when I turn
 * this on", which is the question that cost a support round in The
 * reverse — hiding something already public — is not a question anybody has
 * asked, and leaving it out means a preview can never make the site look *more*
 * restricted than it is, so nothing an organizer checks here can lull them into
 * thinking a live page is still hidden.
 *
 * `allowed` is the caller's authorization decision, passed in rather than
 * decided here: this file is pure and has no session to inspect. When it is
 * false the real switches are returned untouched, which is what makes an
 * anonymous request carrying the cookie identical to one without it.
 */
export function previewPublished(
  published: TournamentSettings["published"],
  switches: PreviewableSwitch[],
  allowed: boolean
): TournamentSettings["published"] {
  if (!allowed || !switches.length) return published;
  const next = { ...published };
  for (const key of switches) next[key] = true;
  return next;
}

/**
 * Whether a preview is actually showing anything the public cannot already see.
 *
 * Drives the banner. A preview whose every switch is already on is a preview
 * that changes nothing, and saying "previewing" over a page identical to the
 * live one trains an organizer to ignore the bar.
 */
export function previewIsChanging(
  published: TournamentSettings["published"],
  switches: PreviewableSwitch[]
): boolean {
  return switches.some((key) => !published[key]);
}
