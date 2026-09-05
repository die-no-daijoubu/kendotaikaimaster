import { isDojoEntry } from "@/lib/dojo-entry";
import { emailKey } from "@/lib/names";

/**
 * Handing an entry back to the person it is about.
 *
 * Two paths create an entry that belongs to nobody yet, and they carry the same
 * shape of placeholder for the same reason. An entry taken at the desk carries
 * `registrantUid: "door:<organizer email>"`, explained at the top of
 * `registration-door.ts`; one a club entered carries `"dojo:<dojoId>"`,
 * explained at `dojoEntryUid` in `lib/dojo-entry.ts`. Neither matches a signed-in
 * user, so nobody else's session can edit those registrations as though they
 * were their own. The cost is the other half of the same fact — the person it is
 * about cannot reach it either. `/register/manage` is keyed on `registrantUid`,
 * so they sign in with their own address and are shown nothing.
 *
 * Claiming closes that gap by rewriting `registrantUid` **once**, and the rules
 * are the whole design:
 *
 *   1. **A verified address only.** Not a signed-in one. Email-link sign-in
 *      proves control of the mailbox; a password account merely asserts the
 *      address. Without that distinction, claiming is a way to reach somebody
 *      else's registration, waiver and payment history by typing their address
 *      — which is exactly what `canActAsRegistrant` exists to prevent, and this
 *      is the highest-value thing behind it.
 *   2. **Unclaimed entries only.** One of the two prefixes is the definition of
 *      unclaimed — `isUnclaimed` below. Nothing here can take an entry away
 *      from a real account, whether it was created online or claimed a minute
 *      ago.
 *   3. **Idempotent by construction.** Claiming replaces the prefix with a
 *      Firebase uid, and a uid never matches rule 2 again. Running it on every
 *      sign-in — which is what happens — writes once and then does nothing,
 *      with no flag to keep in step.
 *   4. **The guardian is the normal case, not the edge.** Somebody who
 *      registered two children at the door has two entries carrying one
 *      address, and both are theirs. So this returns a *set*, claims all of it
 *      in one batch, and `/register/manage` — which already lists per
 *      registration rather than per cart — shows two rows. Matching on
 *      `guardian.email` as well as `email` is what makes it work when the
 *      children have their own addresses on the form and the guardian's is
 *      underneath.
 *
 * Pure, so `npm run verify` can hold the rules. The Firestore side is
 * `claimUnclaimedRegistrations` in `lib/registration.ts`.
 */

/** What `createDoorRegistration` writes in place of an account. */
export const DOOR_UID_PREFIX = "door:";

export function isDoorEntry(registrantUid: string | undefined): boolean {
  return Boolean(registrantUid?.startsWith(DOOR_UID_PREFIX));
}

/**
 * Whether this entry belongs to nobody yet — a door entry, or one a dojo
 * entered.
 *
 * The two prefixes are the same idea and the rules above hold for both without
 * change: neither matches a Firebase uid, so neither can be taken away from a
 * real account, and replacing the prefix is idempotent by construction.
 *
 * `DOJO_UID_PREFIX` is imported from `lib/dojo-entry.ts` rather than restated,
 * because the string that creates these entries and the string that recognises
 * them being two literals is how they eventually differ by a colon.
 */
export function isUnclaimed(registrantUid: string | undefined): boolean {
  return isDoorEntry(registrantUid) || isDojoEntry(registrantUid);
}

/** The organizer who took it, for the audit note. `null` for a real account. */
export function doorTakenBy(registrantUid: string | undefined): string | null {
  return isDoorEntry(registrantUid)
    ? (registrantUid as string).slice(DOOR_UID_PREFIX.length) || null
    : null;
}

/** Enough of a registration to decide whether this person may claim it. */
export interface ClaimCandidate {
  id: string;
  registrantUid: string;
  email: string;
  guardianEmail?: string;
  cartId?: string;
}

/**
 * Whether a verified address entitles somebody to this entry.
 *
 * Two addresses count, and the second is not a convenience: for a minor the
 * form carries the participant's address in `email` and the guardian's in
 * `guardian.email`, and the person who will actually be changing a division in
 * March is the guardian.
 */
export function claimableBy(verifiedEmail: string, candidate: ClaimCandidate): boolean {
  if (!isUnclaimed(candidate.registrantUid)) return false;
  const mine = emailKey(verifiedEmail);
  if (!mine) return false;
  return emailKey(candidate.email) === mine || emailKey(candidate.guardianEmail) === mine;
}

export function selectClaimable(
  verifiedEmail: string,
  candidates: readonly ClaimCandidate[]
): ClaimCandidate[] {
  return candidates.filter((c) => claimableBy(verifiedEmail, c));
}

/**
 * Whether the cart that paid for these entries moves across with them.
 *
 * It should: `loadOwnedCart` compares `cart.registrantUid` to the session, so
 * leaving the cart behind would give somebody a registration they can edit and
 * a receipt they cannot open. But only when **every** registration on that cart
 * is being claimed by this person. A door cart is always one registration, so
 * in practice this is always true — and a cart covering two people, one of whom
 * has a different address, would otherwise hand one of them the other's
 * payment record.
 *
 * **A dojo's cart never moves, and that is `isDoorEntry` here rather than
 * `isUnclaimed` on purpose.** The club paid for that batch, the club is who a
 * refund is owed to, and the rep has to be able to open the receipt next week.
 * The every-registration rule would already hold it back for any batch of two
 * or more; relying on that would have made a batch of *one* behave differently
 * from a batch of two, which is the kind of rule nobody discovers until a club
 * enters a single member and loses its receipt.
 */
export function cartMovesWith(
  cart: { registrantUid: string; registrationIds: readonly string[] },
  claimedRegistrationIds: readonly string[]
): boolean {
  if (!isDoorEntry(cart.registrantUid)) return false;
  if (!cart.registrationIds.length) return false;
  const claimed = new Set(claimedRegistrationIds);
  return cart.registrationIds.every((id) => claimed.has(id));
}
