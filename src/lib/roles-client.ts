import { STAFF_ROLE_RANK, type StaffRole } from "@/types";

/**
 * Pure role logic, safe to import from client components.
 *
 * The rank map itself lives in `@/types` so this file and the server guards in
 * `lib/roles.ts` share one definition rather than two copies that drift.
 *
 * **There is no second copy.** This comment used to claim `firestore.rules`
 * duplicated the ladder and had to be edited alongside it. It does not: that
 * file denies every read and write to every path and knows nothing about roles,
 * because everything reaches Firestore through the Admin SDK on the server.
 * Corrected 2026-08-29 — nobody had been misled yet, and somebody would have
 * been.
 */

/** Derived from the rank map so the two can never disagree. Highest first. */
export const STAFF_ROLES: readonly StaffRole[] = (
  Object.keys(STAFF_ROLE_RANK) as StaffRole[]
).sort((a, b) => STAFF_ROLE_RANK[b] - STAFF_ROLE_RANK[a]);

/**
 * `Object.hasOwn`, not `in` — `"constructor" in STAFF_ROLE_RANK` is true via
 * the prototype chain, so `in` would accept `constructor`, `toString` and
 * friends as roles. Role values come out of Firestore documents that a human
 * can hand-edit, so this is a real input, not a hypothetical one.
 */
export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && Object.hasOwn(STAFF_ROLE_RANK, value);
}

/** True when `role` ranks at or above `minimum`. */
export function hasRole(role: StaffRole | undefined, minimum: StaffRole): boolean {
  // Validate rather than index blindly: an unrecognized value must grant
  // nothing, not produce NaN comparisons whose result is an accident.
  if (!isStaffRole(role) || !isStaffRole(minimum)) return false;
  return STAFF_ROLE_RANK[role] >= STAFF_ROLE_RANK[minimum];
}

/**
 * What each role is called on screen.
 *
 * **`viewer` is "Volunteer", the same word `ACCESS_LABEL` uses**, and the two
 * agreeing is the point. They once disagreed: the sidebar badge and the access
 * dots said Volunteer, while this — the Users screen, the role table on System
 * info, the view-as bar — said Viewer. One role under two names, on adjacent
 * screens, is how somebody concludes there are five roles.
 *
 * "Volunteer" is the right one for the reason `ACCESS_LABEL` sets out at
 * length: on an organizer page "Viewer" reads as a spectator, and the role is
 * somebody helping run the event who can see a good deal and change nothing.
 *
 * The stored value is still `"viewer"` and nothing compares on the label —
 * `hasRole` is the only thing that decides anything.
 */
export const ROLE_LABEL: Record<StaffRole, string> = {
  admin: "Admin",
  staff: "Staff",
  viewer: "Volunteer",
};

/**
 * What each role can do, written so the **inheritance** is legible.
 *
 * Each sentence starts from the one below it, because that is the rule and it
 * is the thing people get wrong: a role is not a different set of screens, it
 * is the previous set plus more. Stated once here rather than restated per
 * screen, so the Users picker, the role table and the badges all say it the
 * same way.
 */
export const ROLE_DESCRIPTION: Record<StaffRole, string> = {
  admin:
    "Everything. Running the tournament — registrations, dojos, teams, prices, configuration, divisions, the schedule, shinpan, brackets and results — and the things that cannot be undone: accounts, the active year, publishing, and closing a year out.",
  staff: "Everything a Volunteer can, plus scoring a court and setting the fighting order.",
  viewer: "The dashboard, meal counts, and working a check-in door. Changes nothing.",
};
