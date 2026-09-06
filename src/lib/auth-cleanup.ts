import type { IsoTimestamp } from "@/types";

/**
 * Which sign-in accounts are still doing a job, and which are just a list of
 * everybody who ever registered.
 *
 * A registrant gets a Firebase Auth account the first time they follow an
 * email sign-in link, so that they can come back and read their own entry. That
 * account lives outside every tournament year, and **nothing in this app has
 * ever removed one**: deleting a year leaves it, and so does redacting the
 * person it belongs to. Left alone across a few events it becomes a permanent
 * record of the email address of everybody who has ever entered anything —
 * held in the one place nobody looks, serving nothing.
 *
 * This is the file that decides who may go. `scripts/auth-cleanup.mjs` gathers
 * the facts and does the deleting; keeping the judgement here is what lets
 * `npm run verify:auth-cleanup` check every rule without touching a real
 * account, which matters more here than anywhere else in the codebase because
 * a wrongly deleted Auth user cannot be restored and takes somebody's access to
 * their own registration with it.
 *
 * **Every rule below is a reason to keep, not a reason to delete.** An account
 * is removed only when nothing at all argues for it, and an unknown fact always
 * argues for keeping. That asymmetry is deliberate: the cost of keeping one too
 * many is an email address nobody reads, and the cost of deleting one too many
 * is a person locked out of their own record with no way back.
 */

export type AuthVerdict = "staff" | "registered" | "too-recent" | "orphan";

export interface AuthUserFacts {
  uid: string;
  email?: string;
  /** When the account was created, ISO. */
  createdAt: IsoTimestamp;
  /** Named in the root `users/{email}` collection, or in `ALLOWED_EMAILS`. */
  isStaff: boolean;
  /** Holds a registration in any year — including sandboxes, deliberately. */
  hasRegistration: boolean;
}

export interface AuthDecision {
  uid: string;
  email?: string;
  verdict: AuthVerdict;
  /** Why, in the words the script prints. */
  reason: string;
}

/**
 * How old an account must be before it is even considered.
 *
 * The hazard this exists for: somebody who followed a sign-in link ten minutes
 * ago has an Auth account and does **not** yet have a registration, because
 * they are still filling the form in. To a naive sweep they look exactly like
 * an account from 2019 that nobody has used since. Six months is chosen to
 * match the rhythm the rest of this is run on — after the refund and chargeback
 * window has closed — rather than to be precise; the point is only that it is
 * comfortably longer than anybody spends registering.
 */
export const DEFAULT_MIN_AGE_DAYS = 180;

export function classifyAuthUser(
  facts: AuthUserFacts,
  options: { now: IsoTimestamp; minAgeDays?: number }
): AuthDecision {
  const base = { uid: facts.uid, email: facts.email };

  // First, and never overridden. An organizer's account is not a leftover, and
  // deleting one locks a person out of the admin app entirely.
  if (facts.isStaff) {
    return { ...base, verdict: "staff", reason: "An organizer — never removed by this." };
  }

  if (facts.hasRegistration) {
    return {
      ...base,
      verdict: "registered",
      reason: "Still holds a registration. They can still read their own entry.",
    };
  }

  const days = ageInDays(facts.createdAt, options.now);
  const minimum = options.minAgeDays ?? DEFAULT_MIN_AGE_DAYS;

  // An unreadable or future-dated creation time counts as brand new. Guessing
  // the other way would delete an account on the strength of a bad timestamp.
  if (days === null || days < minimum) {
    return {
      ...base,
      verdict: "too-recent",
      reason:
        days === null
          ? "No usable creation date — treated as new."
          : `Created ${Math.floor(days)} day(s) ago; may be part-way through registering.`,
    };
  }

  return {
    ...base,
    verdict: "orphan",
    reason: `No registration in any year, and ${Math.floor(days)} day(s) old.`,
  };
}

/**
 * Whole days between two ISO timestamps, or `null` when that cannot be told.
 *
 * A negative result — an account claiming to be created in the future — comes
 * back as `null` rather than as a large number, because the only safe reading
 * of a clock that disagrees with itself is "I do not know how old this is".
 */
export function ageInDays(createdAt: string | undefined, now: string): number | null {
  const then = Date.parse(createdAt ?? "");
  const nowMs = Date.parse(now);
  if (Number.isNaN(then) || Number.isNaN(nowMs)) return null;
  const days = (nowMs - then) / 86_400_000;
  return days < 0 ? null : days;
}

export interface AuthCleanupSummary {
  staff: number;
  registered: number;
  tooRecent: number;
  orphans: number;
}

export function summarize(decisions: AuthDecision[]): AuthCleanupSummary {
  return {
    staff: decisions.filter((d) => d.verdict === "staff").length,
    registered: decisions.filter((d) => d.verdict === "registered").length,
    tooRecent: decisions.filter((d) => d.verdict === "too-recent").length,
    orphans: decisions.filter((d) => d.verdict === "orphan").length,
  };
}

/** The only verdict that is ever acted on. */
export function removable(decisions: AuthDecision[]): AuthDecision[] {
  return decisions.filter((d) => d.verdict === "orphan");
}
