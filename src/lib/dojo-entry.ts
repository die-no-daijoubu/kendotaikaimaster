import { emailKey } from "@/lib/names";
import type {
  DojoEntryWaiver,
  Registration,
  DojoEntryMethod,
  RegistrationMode,
} from "@/types";

/**
 * A dojo entering its own members.
 *
 * The decisions only — pure, no Firestore, no React — so `verify:dojo-entry`
 * can hold them without a server. The write is
 * `lib/dojo-portal-writes/entries.ts` and the screen is
 * `app/dojo/roster/entry-view.tsx`; both ask this file rather than deciding for
 * themselves, for the same reason `dojo-portal-guard.ts` exists: two surfaces
 * answering "may a rep do this?" differently is how one of them becomes wrong
 * without anybody noticing.
 *
 * ## Why this is a second path and not a flag on the first
 *
 * The public form was deliberately narrowed the other way. `step-people.tsx`
 * allows one adult and then their minors, and says outright that a rep cannot
 * enter their club from it — *"which is the point"*. What actually enforces it
 * is `signatureNames` in `lib/waiver.ts`: a waiver has to carry
 * that participant's own name, so a rep entering five adults would have to type
 * five other people's signatures. Widening that form would have deleted the one
 * rule keeping its signatures honest.
 *
 * So a rep gets their own path, and it answers the signature question openly
 * rather than routing around it — see `DojoEntryWaiver`.
 *
 * ## Three rules, and none of them is about convenience
 *
 * 1. **The dojo comes from the session.** Nothing here takes a dojo id, the
 *    same rule the whole portal is built on. The functions below take a mode
 *    and a count; the caller has already re-derived whose club it is.
 * 2. **A rep enters answers, never money.** No total, no window, no price is an
 *    argument to anything here. The server prices a dojo batch through exactly
 *    the same `priceCart` call the public form uses.
 * 3. **An unsigned entry is visible, not silent.** `needsWaiver` is the one
 *    predicate for it, and the rep's roster, the organizer's queue and the
 *    export all read that one function.
 */

/** `TournamentSettings.registrationMode` when the document does not say. */
export const DEFAULT_REGISTRATION_MODE: RegistrationMode = "individual";

/**
 * `TournamentSettings.dojoEntryWaiver` when the document does not say.
 *
 * Electronic, and the direction matters. An event that has never answered the
 * question has not authorised anybody to assert a signature for somebody else,
 * so the default is the mode where nobody does.
 */
export const DEFAULT_DOJO_ENTRY_WAIVER: DojoEntryWaiver = "electronic";

/**
 * `TournamentSettings.dojoEntryMethod` when the document does not say.
 *
 * The form, because that is the screen every event has had. A default of
 * `"spreadsheet"` would close hand-adding on an event whose organizers never
 * asked for that and never saw the question.
 */
export const DEFAULT_DOJO_ENTRY_METHOD: DojoEntryMethod = "form";

/**
 * How many people one submission may carry.
 *
 * A cap rather than none, and it is about a mistake rather than an attack: a
 * batch is written in a single Firestore commit, and the commit is the thing
 * that makes a cart and its registrations arrive together. Fifty entries plus
 * their cart is well inside the 500-write limit, and it is larger than any club
 * that has ever entered this event.
 *
 * The refusal names the number and says to submit again, because a rep with
 * sixty people has a second batch to make and not a problem to report.
 */
export const MAX_DOJO_ENTRY_BATCH = 50;

export function registrationMode(
  mode: RegistrationMode | undefined
): RegistrationMode {
  return mode ?? DEFAULT_REGISTRATION_MODE;
}

export function dojoEntryWaiver(
  waiver: DojoEntryWaiver | undefined
): DojoEntryWaiver {
  return waiver ?? DEFAULT_DOJO_ENTRY_WAIVER;
}

export function dojoEntryMethod(
  method: DojoEntryMethod | undefined
): DojoEntryMethod {
  return method ?? DEFAULT_DOJO_ENTRY_METHOD;
}

/** May a rep add a blank person? Closed when the club sends a file instead. */
export function handEntryAllowed(method: DojoEntryMethod | undefined): boolean {
  return dojoEntryMethod(method) === "form";
}

/** May a roster file be uploaded — by the rep, or by an organizer for them? */
export function spreadsheetEntryAllowed(method: DojoEntryMethod | undefined): boolean {
  return dojoEntryMethod(method) === "spreadsheet";
}

/** Whether a club representative may enter members at all on this event. */
export function dojoEntryAllowed(mode: RegistrationMode | undefined): boolean {
  const resolved = registrationMode(mode);
  return resolved === "dojo" || resolved === "both";
}

/**
 * Whether somebody may enter themselves through `/register`.
 *
 * `"dojo"` is the only answer that closes the public form, and closing it is
 * the whole of what that setting does to a visitor. `/register` still explains
 * itself and points at `/dojo` rather than disappearing — somebody whose club
 * is not listed has to be able to find out what to do.
 */
export function selfRegistrationAllowed(mode: RegistrationMode | undefined): boolean {
  return registrationMode(mode) !== "dojo";
}

// ─────────────────────────────────────────────────────────────────────────────
// Whose entry it is, until the person it is about takes it
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a dojo batch writes in place of an account — `dojo:<dojoId>`.
 *
 * Deliberately the same shape as `door:<organizer email>` and for the same
 * reason, set out at length in `lib/registration-claim.ts`: it records who
 * created the entry, and it **matches no Firebase uid**, so no signed-in
 * session can edit it as though it were their own. The person it is about
 * claims it by signing in with the address on it.
 *
 * The dojo id and not the rep's address, which is the one difference from the
 * door. A club's entries outlive the rep who typed them — a co-lead added next
 * week has to be able to see the same batch — and `Registration.dojoId` is what
 * the portal filters on either way. Who typed it is in the audit log, where a
 * fact that does not decide access belongs.
 */
export const DOJO_UID_PREFIX = "dojo:";

export function dojoEntryUid(dojoId: string): string {
  return `${DOJO_UID_PREFIX}${dojoId}`;
}

export function isDojoEntry(registrantUid: string | undefined): boolean {
  return Boolean(registrantUid?.startsWith(DOJO_UID_PREFIX));
}

/** The dojo that entered them, or `null` for anything else. */
export function dojoEnteredBy(registrantUid: string | undefined): string | null {
  return isDojoEntry(registrantUid)
    ? (registrantUid as string).slice(DOJO_UID_PREFIX.length) || null
    : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// The signature
// ─────────────────────────────────────────────────────────────────────────────

/** Enough of an entry to say whether it is still waiting for a signature. */
export interface WaiverCandidate {
  waiver?: unknown;
  status?: Registration["status"];
}

/**
 * Whether this entry is still waiting for somebody to sign.
 *
 * **The single predicate**, read by the rep's roster, the organizer's queue,
 * the registrant's own `/register/manage` and the export. An absent `waiver` is
 * the only thing that means it, and it is spelled out here rather than written
 * as `!r.waiver` in five places so that a later change — a second unsigned
 * state, an event that waives the waiver — lands once.
 *
 * A cancelled or withdrawn entry is not waiting for anything. Chasing a
 * signature from somebody who has already pulled out is the kind of automated
 * nagging that makes an organizer switch a feature off.
 */
export function needsWaiver(entry: WaiverCandidate): boolean {
  if (entry.status === "cancelled" || entry.status === "withdrawn") return false;
  return !entry.waiver;
}

/**
 * Whether a verified address entitles this person to sign that entry.
 *
 * The same two addresses `claimableBy` accepts, and for the same reason: a
 * minor's entry carries their address in `email` and the guardian's underneath,
 * and the guardian is who will actually sign. Kept as its own function rather
 * than reusing the claim one because the claim asks *is this unclaimed*, which
 * stops being true the moment they sign in — and they still have to sign
 * afterwards.
 */
export function mayWaiveFor(
  verifiedEmail: string,
  entry: { email: string; guardian?: { email: string } }
): boolean {
  const mine = emailKey(verifiedEmail);
  if (!mine) return false;
  return emailKey(entry.email) === mine || emailKey(entry.guardian?.email) === mine;
}

// ─────────────────────────────────────────────────────────────────────────────
// What a batch has to satisfy before it is worth pricing
// ─────────────────────────────────────────────────────────────────────────────

export interface BatchContext {
  mode: RegistrationMode | undefined;
  waiverMode: DojoEntryWaiver | undefined;
  /** Whether a registration window is open today. */
  windowOpen: boolean;
  /** Reading a roster the organizers are previewing, not signed in as a rep. */
  readOnly?: boolean;
  count: number;
}

/**
 * Why a batch cannot be submitted, in the order somebody would fix them.
 *
 * Empty means nothing structural is wrong — it does **not** mean the entries
 * are valid. Each person is still checked by the schema and then by the server,
 * which is where "this division is not open for entry" and "that day is not on
 * sale in this window" are answered, because those need the event's own
 * documents and this file has none.
 *
 * Every message names the thing to change. "You cannot do that" sends a rep to
 * the organizers, which is the outcome a refusal is supposed to prevent.
 */
export function batchProblems(context: BatchContext): string[] {
  const problems: string[] = [];

  if (!dojoEntryAllowed(context.mode)) {
    problems.push(
      "This event has not opened dojo entry. Your members enter themselves through the registration form."
    );
  }
  if (context.readOnly) {
    problems.push(
      "You are previewing this dojo's roster, which is read-only. Stop previewing to enter people as an organizer."
    );
  }
  if (!context.windowOpen) {
    problems.push("Registration is not open at the moment, so nothing can be entered.");
  }
  if (context.count < 1) {
    problems.push("Add at least one person before submitting.");
  }
  if (context.count > MAX_DOJO_ENTRY_BATCH) {
    problems.push(
      `${MAX_DOJO_ENTRY_BATCH} people at a time. Submit these and enter the rest in a second batch — each one is its own cart, so nothing is lost.`
    );
  }

  return problems;
}

/**
 * What the rep is told the waiver mode means, on the screen where they type.
 *
 * Here rather than in the component because it is a statement about what the
 * app will do with what they enter, and a rep reading "signed on paper" has to
 * be reading the same rule the server applies. The two modes' sentences are the
 * two branches of `createDojoEntry`.
 */
export function waiverModeNote(mode: DojoEntryWaiver | undefined): string {
  return dojoEntryWaiver(mode) === "paper"
    ? "Your club collects the signed paper waivers. Type each person's name as it is written on their form, and hand the forms to the organizers."
    : "Each person signs for themselves. We will email them a link, and their entry stays marked as unsigned until they do — you can see who is outstanding on the roster.";
}
