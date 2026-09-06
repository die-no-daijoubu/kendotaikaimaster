import { REDACTED, isRedacted } from "@/lib/redaction";
import type { Registration } from "@/types";

/**
 * Shrinking a finished year to the parts that still have a job.
 *
 * The sibling of `lib/redaction.ts`, and the two answer different questions —
 * which is the whole reason they are separate files:
 *
 *   - **Redaction** is one person, because *they asked*. It takes everything
 *     identifying, including the name and the signature text, and it is a
 *     response to a request.
 *   - **Reduction** is a whole year, because *nobody needs it any more*. It
 *     takes the fields whose job ended with the event, and it is a retention
 *     policy rather than an answer to anybody.
 *
 * **Reduction never touches the waiver, and never touches the name.** Those two
 * rules are the same rule: a waiver's entire value is that it is a signed record
 * tied to a *named* person, so a year that kept its waivers and lost its names
 * would be holding a folder of documents that prove nothing. For a minor, that
 * folder may need to stand for a decade — in many places the period a claim can
 * be brought does not begin until they turn 18 — and it would be a poor trade to
 * destroy it in the same pass that removes a postcode nobody will ever read.
 *
 * What goes is the identity-theft material: the home address, the date of
 * birth, the phone numbers, and the free text nobody can vet in advance.
 *
 * Pure, and checked by `npm run verify:year-reduction`. `scripts/year-reduce.mjs`
 * is what applies it, deliberately and never on a timer.
 */

/**
 * What a reduction removes, in the words the script prints.
 *
 * Exported so the script and this module cannot describe different operations —
 * an organizer reading a dry run is being asked to approve exactly this list.
 */
export const REDUCED_SUMMARY: readonly string[] = [
  "Home address",
  "Phone number",
  "Date of birth",
  "Gender",
  "The guardian's email and phone — their name stays, because they signed",
  "Free-text notes",
] as const;

/**
 * What survives, and why. The second half matters more than the first: this is
 * the list somebody checks before agreeing to run it.
 */
export const RETAINED_SUMMARY: readonly string[] = [
  "The waiver, complete and untouched — signature, date, method, IP and all",
  "Their full name, without which the waiver proves nothing",
  "Email address — the only way left to answer a dispute or a question",
  "Dojo, rank and age band",
  "Divisions, teams, days, meals and results",
  "Every payment record and amount",
] as const;

export interface ReductionPlan {
  set: Record<string, unknown>;
  clear: string[];
  /** True when there is nothing left to take. */
  empty: boolean;
}

/** Has this entry already been through a reduction? */
export function isReduced(registration: Pick<Registration, "reducedAt">): boolean {
  return Boolean(registration.reducedAt);
}

/**
 * Everything to change on one registration, and nothing else.
 *
 * Returns an empty plan — rather than refusing — for an entry that is already
 * reduced or already redacted. Reduction is a pass over a whole year and will
 * meet both; making the caller special-case them would put the same rule in two
 * places, and a redacted entry has already had strictly more taken from it than
 * this would take.
 */
export function planRegistrationReduction(
  registration: Registration,
  now: string
): ReductionPlan {
  if (isReduced(registration) || isRedacted(registration)) {
    return { set: {}, clear: [], empty: true };
  }

  const set: Record<string, unknown> = {
    // Required by the type, so tombstoned rather than removed — the same
    // reasoning as `planRegistrationRedaction`, and the same visible marker, so
    // that a reader can tell a field that was cleared on purpose from one
    // nobody ever filled in.
    phone: REDACTED,
    "address.street1": REDACTED,
    "address.city": REDACTED,
    "address.state": REDACTED,
    "address.postalCode": REDACTED,
    reducedAt: now,
  };

  const clear: string[] = ["address.street2", "address.country", "dateOfBirth", "gender", "notes"];

  /*
   * The guardian keeps their name and loses their contact details.
   *
   * Not symmetry for its own sake: where a minor's waiver was signed by a
   * guardian, the guardian's name *is part of the signature* — it records who
   * consented on the child's behalf. Removing it would damage the waiver as
   * surely as removing the child's name. Their phone number, on the other hand,
   * existed so somebody could be rung on the day.
   */
  if (registration.guardian) {
    set["guardian.email"] = REDACTED;
    set["guardian.phone"] = REDACTED;
  }

  return { set, clear, empty: false };
}

/**
 * A year's worth of plans, counted.
 *
 * Pure so the dry run and the real run are the same computation — an organizer
 * approving a dry run has to be approving the operation that then happens, not
 * a separate estimate of it.
 */
export interface ReductionTally {
  /** Entries this pass would change. */
  reducible: number;
  /** Already reduced by an earlier run. */
  alreadyReduced: number;
  /** Already redacted at that person's request — strictly more was taken. */
  alreadyRedacted: number;
  /** How many still hold each field, before the pass. */
  holding: { addresses: number; phones: number; datesOfBirth: number; guardians: number; notes: number };
}

export function tallyReduction(registrations: Registration[]): ReductionTally {
  const tally: ReductionTally = {
    reducible: 0,
    alreadyReduced: 0,
    alreadyRedacted: 0,
    holding: { addresses: 0, phones: 0, datesOfBirth: 0, guardians: 0, notes: 0 },
  };

  for (const r of registrations) {
    if (isRedacted(r)) {
      tally.alreadyRedacted += 1;
      continue;
    }
    if (isReduced(r)) {
      tally.alreadyReduced += 1;
      continue;
    }
    tally.reducible += 1;

    // Counted only where something real is there — a tombstone is not a
    // holding, and reporting one as though it were would overstate what this
    // pass achieves.
    if (held(r.address?.street1)) tally.holding.addresses += 1;
    if (held(r.phone)) tally.holding.phones += 1;
    if (held(r.dateOfBirth)) tally.holding.datesOfBirth += 1;
    if (held(r.guardian?.phone) || held(r.guardian?.email)) tally.holding.guardians += 1;
    if (held(r.notes)) tally.holding.notes += 1;
  }

  return tally;
}

function held(value: string | undefined): boolean {
  const v = (value ?? "").trim();
  return v.length > 0 && v !== REDACTED;
}
