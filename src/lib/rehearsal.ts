import { hasRole } from "@/lib/roles-client";
import type { StaffRole } from "@/types";

/**
 * The rehearsal year — a whole tournament nobody but its organizer can reach.
 *
 * A registration cannot be walked end to end unless a registration
 * window is genuinely open (`createRegistrationCart` refuses otherwise, with no
 * staff exemption), and opening the live window announces itself on the landing
 * page. So the organizer works inside a **separate year**, copied from the live
 * one by the existing `createYear`, whose windows can be dragged open without
 * telling anybody.
 *
 * **The rule this file exists to hold, and it is one sentence longer than
 * `lib/view-as.ts`'s:**
 *
 * > A rehearsal cookie may change *which year is read*. It may never change
 * > *who you are* or *what you may do*.
 *
 * Everything in `lib/roles.ts` keeps reading the real session. `requireDojo`,
 * `requireRegistrant` and `loadOwnedCart` are untouched. Nothing here is ever
 * consulted by a guard or by a Firestore rule — the rules are deny-all and
 * nothing reaches a browser directly anyway.
 *
 * **And the public boundary is one value:** `settings/global.currentYear` may
 * never be `REHEARSAL_YEAR`. That is what every anonymous request reads, and
 * `setActiveYear` refuses it. Everything else in this design is about fidelity
 * and about an organizer not confusing themselves.
 *
 * Pure — no cookies, no Firestore, no React. `lib/rehearsal-session.ts` is the
 * request-bound half. `verify:rehearsal` runs every function here against the
 * cases that matter.
 *
 * Designed in
 */

/**
 * `2099`, and deliberately not `2027`.
 *
 * `YEAR` in `lib/schemas.ts` allows four digits between 2000 and 2100, so this
 * is a legal year id and `createYear` will make it without special-casing.
 * 2027 was rejected: it is the *next real year*, and a rehearsal squatting on
 * it is a landmine for whoever rolls the tournament over. 2099 cannot be
 * mistaken for a tournament at a glance in the year list, which is the point —
 * the sidebar prints "2099 tournament" on every screen while you are in one.
 */
export const REHEARSAL_YEAR = "2099";

export const REHEARSAL_COOKIE = "rehearsal_year";

/**
 * The dry run's other half.
 *
 * `preview_date` answers *"what will the public see on February 3"* on August
 * 26, without editing the windows. Editing them is the thing the organizers
 * have forbidden outright: the landing page reads them and would announce that
 * registration is open.
 *
 * **It is safe here and would not be anywhere else**, for two reasons worth
 * keeping written down. `resolveRegistrationState` is pure and date-in, and its
 * own comment says why it was built that way — *"so it can be checked without
 * waiting for April"*. And the registration windows are the **only
 * date-driven behaviour in the app**: `activeDayId` is set by hand, a match's
 * state is written rather than inferred, and age is measured against
 * `ageCutoffDate`. So a date preview has exactly one blast radius and it is the
 * one under test. It cannot show you tournament morning and does not pretend to.
 */
export const PREVIEW_DATE_COOKIE = "preview_date";

/**
 * Admin, and the reasoning here has been rewritten twice. It is worth keeping
 * the history, because both rewrites were prompted by the premise moving rather
 * than by the conclusion being wrong.
 *
 * The original argument ran: an admin can already call `createYear` and
 * `setActiveYear` and repoint the *entire public site* at another year, so
 * entering a rehearsal grants strictly less than a door that is already open.
 * A permissions rework closed that door by moving both calls up a rung;
 * removing that rung opened it again. An argument that flips twice on
 * something outside itself was never the argument.
 *
 * **The conclusion survives on its own feet, and always did.** A rehearsal
 * changes which year is read and nothing else. It cannot grant anybody one
 * thing they could not already do, which is the invariant this whole file
 * exists to hold — so the role it needs is simply the role that has business
 * rehearsing a registration flow, and that is an admin.
 *
 * A rehearsal still has to be *set up* — created, and its windows dragged open
 * — and those are ordinary writes guarded like every other. Entering one, once
 * it exists, is not a write at all.
 */
export const REHEARSAL_MIN_ROLE: StaffRole = "admin";

/**
 * Which PayPal environment a cart in this year belongs to.
 *
 * **A rehearsal cart is always sandbox, whatever `PAYPAL_ENV` says.** That is
 * what keeps a rehearsal safe flips the app to live, and it is
 * the reason this is a function of the *year* rather than a flag on the cart:
 * the year is on the cart's own path, and PayPal echoes it back on the webhook
 * in `custom_id` without being asked. A flag would have to be read correctly in
 * three places — create, capture and webhook — and getting one of them backwards
 * takes a real card through a fake gateway, or fake money through the live one.
 *
 * Pure, and given the configured environment rather than reading it, so
 * `verify:rehearsal` can check both sides of the flip without a deployment.
 */
export function paypalEnvForYear<E extends string>(year: string, configured: E): E | "sandbox" {
  return isRehearsalYear(year) ? "sandbox" : configured;
}

/**
 * Whether a cart in this year may be paid at all.
 *
 * **A real year must never transact against the sandbox.** `paypalEnvForYear`
 * decides *which* gateway; this decides whether there is an honest one to use,
 * and the case it exists for is the one nobody notices: a deployment still on
 * `PAYPAL_ENV=sandbox` when the registration window opens. Nothing is
 * misconfigured in that state — the sandbox credentials are real credentials,
 * so `paypalConfig` returns them and the checkout page renders working PayPal
 * buttons. They send a registrant with a real card to `sandbox.paypal.com`,
 * where the card cannot work and the failure looks like PayPal's.
 *
 * So the rule is the plain one: the rehearsal year may always pay, because
 * fake money through a fake gateway is the entire point of it, and every other
 * year may pay only once the deployment is genuinely live.
 *
 * Pure and given the configured environment, like its sibling above, so
 * `verify:rehearsal` can check both sides of the flip without a deployment.
 */
export function mayTakePayment(year: string, configured: string): boolean {
  return isRehearsalYear(year) || configured === "live";
}

/**
 * The date presentation should use, or null for "use today".
 *
 * **This is the sharpest edge in this file.** The same trap is there for the
 * preview role — *"it is tempting to implement this by lowering
 * `session.staff.role` at the source so everything follows automatically. That
 * is exactly wrong."* Here the temptation is to override `today()` at the
 * source, and it is wrong for the same reason with worse consequences. Of the
 * app's `today()` call sites, four must never see a preview:
 *
 * - `createRegistrationCart`'s date, **twenty lines below the quote's** in the
 *   same file. One may take a preview; the other may never, or the server stops
 *   drawing the conclusion and starts taking it from a cookie.
 * - `signedOn` on the door's paper waiver. A preview date there **falsifies a
 *   legal record**.
 * - `withdrawalPolicy`, which decides cancelled against withdrawn and therefore
 *   whether money goes back.
 * - What an edit is priced against.
 *
 * So, once: **`today()` keeps being called directly by every write. This is a
 * separate value that only reads consult**, and `verify:rehearsal` checks that
 * at source level.
 *
 * Staff only — `hasRole` against the same minimum as the rehearsal, so a
 * copied cookie in a stranger's browser resolves to null. The format is checked
 * rather than trusted: dates are `"YYYY-MM-DD"` strings everywhere in this app
 * and a malformed one would compare lexicographically against real ones with
 * results nobody could predict.
 */
export function resolvePreviewDate(
  realRole: StaffRole | undefined,
  requested: unknown
): string | null {
  if (!hasRole(realRole, REHEARSAL_MIN_ROLE)) return null;
  if (typeof requested !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requested)) return null;
  // A real calendar day, not merely a well-shaped string: "2026-02-31" passes
  // the pattern and is not a date, and `isWithin` would happily compare it.
  const [y, m, d] = requested.split("-").map(Number);
  const asDate = new Date(Date.UTC(y, m - 1, d));
  if (
    asDate.getUTCFullYear() !== y ||
    asDate.getUTCMonth() !== m - 1 ||
    asDate.getUTCDate() !== d
  ) {
    return null;
  }
  return requested;
}

/** Whether this year is the rehearsal. The only place the constant is compared. */
export function isRehearsalYear(year: string | null | undefined): boolean {
  return year === REHEARSAL_YEAR;
}

/**
 * The year this request should read, or null for "read the live one".
 *
 * **The cookie is a boolean wearing a year's clothes.** Its only legal value is
 * `REHEARSAL_YEAR` itself, so it cannot be used to browse a past year, or this one as it
 * stood, or anything else — the one thing it can say is "the rehearsal". That
 * is narrower than it needs to be and it stays that way: a cookie that could
 * name any year would be a way to make one organizer's screens disagree with
 * another's about which tournament is happening.
 *
 * The real role is the first argument and is checked with the same `hasRole`
 * the guards use, so a copied cookie in a stranger's browser resolves to null
 * and their page is byte-identical to one served without it.
 */
export function resolveRehearsalYear(
  realRole: StaffRole | undefined,
  requested: unknown
): string | null {
  if (!hasRole(realRole, REHEARSAL_MIN_ROLE)) return null;
  if (requested !== REHEARSAL_YEAR) return null;
  return REHEARSAL_YEAR;
}
