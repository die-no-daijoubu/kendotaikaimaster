import type { CollectionPolicy } from "@/types";

/**
 * Which questions this event's registration form asks at all.
 *
 * **The only measure in this codebase with no downside.** Redaction,
 * `year:reduce` and `auth:cleanup` all clean up data after the fact and all
 * trade something away — an audit trail emptied, an address gone that somebody
 * might have wanted. Not asking costs nothing: a field that was never collected
 * needs no retention policy, cannot be the subject of a request, cannot leak,
 * and does not have to be protected.
 *
 * ## Why only two fields
 *
 * Most of the form is not a choice. A name and an email are what an entry *is*;
 * a grade and a dojo are what a division is drawn from; an age band decides
 * which division somebody is eligible for and what they are charged. Offering
 * those as switches would be offering to break the app.
 *
 * These two are different. The **home address** is the field nobody involved
 * has been able to give a use for — it is asked because the paper form asked
 * for it — and it is simultaneously the most dangerous thing on the form, since
 * an address beside a date of birth is the raw material for impersonating
 * somebody. The **phone number** has a real use on the day and a great many
 * events still do not need one.
 *
 * ## Where the requirement is enforced
 *
 * Not in the schema. `lib/schemas/registration.ts` describes the *shape* of a
 * submission and deliberately holds no rule about money or eligibility — those
 * live in `lib/pricing.ts` and `lib/eligibility.ts` — and this is the same kind
 * of rule: it depends on the event's configuration, not on the request. So both
 * fields are structurally optional in the schema and `collectionProblems` below
 * is what refuses a submission that is missing one the event does ask for.
 *
 * **Every path that writes a registration calls it**, and there are five: the
 * public form, the door, the dojo portal, and — through the one shared
 * `applyRegistrationChange` — a registrant's own edit and the organizer's desk.
 *
 * The quote taken before payment deliberately does not. A quote prices an
 * entry, no price has ever depended on an address, and refusing to total
 * somebody's meals until they have filled in a field further down the form
 * would break the running total the form is built around.
 *
 * Pure, and checked by `npm run verify:collection-policy`.
 */

export type ResolvedCollectionPolicy = Required<CollectionPolicy>;

/**
 * **Absent means asked.**
 *
 * The default has to reproduce the behaviour of every event that ran before
 * this setting existed, because a stored registration carries no record of
 * which policy was in force when it was made. Reading an absence as "not
 * collected" would make an old year look as though it had never asked for an
 * address it plainly did ask for.
 */
export const DEFAULT_COLLECTION: ResolvedCollectionPolicy = {
  address: true,
  phone: true,
};

export function collectionPolicy(
  settings: { collect?: CollectionPolicy } | null | undefined
): ResolvedCollectionPolicy {
  return {
    address: settings?.collect?.address ?? DEFAULT_COLLECTION.address,
    phone: settings?.collect?.phone ?? DEFAULT_COLLECTION.phone,
  };
}

/**
 * The switches, as the setup wizard draws them.
 *
 * Here rather than in the wizard so that the question an organizer is asked and
 * the rule the server enforces are the same list. A third field added to the
 * policy and not to this array would be a rule nobody was ever asked about.
 */
export interface CollectableField {
  key: keyof ResolvedCollectionPolicy;
  label: string;
  /** What it is for, when it is for something. */
  hint: string;
}

export const COLLECTABLE_FIELDS: readonly CollectableField[] = [
  {
    key: "address",
    label: "Home address",
    hint: "Turn this off unless you can say what you use it for. It is the most sensitive thing on the form — an address next to a date of birth is what identity theft is made of — and most events never look at it.",
  },
  {
    key: "phone",
    label: "Phone number",
    hint: "Useful for reaching somebody on the day. Turn it off if you would only ever email.",
  },
] as const;

/** What a submission is missing, given what this event asks for. */
export interface CollectableInput {
  phone?: string;
  /**
   * Present-or-absent, never half-filled: `addressSchema` already refuses an
   * incomplete one, so the only question left for this module is whether the
   * event wanted an address at all.
   */
  address?: { street1?: string };
}

/**
 * Refuses a submission that omits a field this event does collect.
 *
 * Returns sentences rather than field paths, matching what every caller does
 * with `problems` from a schema parse — the six entry paths all render a list
 * of sentences and none of them maps a path back to a control.
 *
 * **It never complains about a field the event does not collect**, even when
 * one is supplied. A browser posting an address to an event that stopped asking
 * for one is not an attack and not worth an error; the address is simply
 * dropped on the way to storage by `omitUncollected`, which is the function
 * that keeps a switched-off field out of the database.
 */
export function collectionProblems(
  input: CollectableInput,
  policy: ResolvedCollectionPolicy
): string[] {
  const problems: string[] = [];

  if (policy.phone && !(input.phone ?? "").trim()) {
    problems.push("A phone number is needed.");
  }

  // Presence only. Completeness is `addressSchema`'s job and stating it twice
  // would let the two drift into disagreeing about what a usable address is.
  if (policy.address && !(input.address?.street1 ?? "").trim()) {
    problems.push("A home address is needed.");
  }

  return problems;
}

/**
 * Drops what this event does not collect, on the way to storage.
 *
 * The counterpart to `collectionProblems`, and the half that actually delivers
 * the privacy benefit: refusing to *require* an address achieves nothing on its
 * own if a form that still posts one has it written to the database anyway.
 *
 * Fields are **removed rather than emptied**. Firestore rejects `undefined` and
 * an empty string would be indistinguishable from an answer nobody gave, so a
 * field this event does not ask for is simply not a key on the document.
 */
export function omitUncollected<T extends CollectableInput>(
  input: T,
  policy: ResolvedCollectionPolicy
): T {
  const out = { ...input };
  if (!policy.phone) delete out.phone;
  if (!policy.address) delete out.address;
  return out;
}

/** Does this event ask for anything beyond the unavoidable minimum? */
export function collectsAnythingOptional(policy: ResolvedCollectionPolicy): boolean {
  return policy.address || policy.phone;
}
