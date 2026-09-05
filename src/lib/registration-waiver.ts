import "server-only";

import { recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { today } from "@/lib/dates";
import { mayWaiveFor, needsWaiver } from "@/lib/dojo-entry";
import { requireRegistrant } from "@/lib/roles";
import { waiverAgreementSchema, problems } from "@/lib/schemas";
import {
  signatureNames,
  WAIVER_TEXT,
  WAIVER_VERSION,
  waiverProblems,
} from "@/lib/waiver";
import type { Registration, WaiverRecord } from "@/types";

/**
 * Signing a waiver that was left unsigned.
 *
 * The other half of `dojoEntryWaiver: "electronic"` — a rep entered somebody,
 * and this is where that person signs for themselves. It is the **only** way an
 * absent `Registration.waiver` becomes a present one, and every rule below
 * exists so that what it writes is a real signature rather than a field being
 * filled in.
 *
 * ## Five refusals, and why each is here rather than on the screen
 *
 * A Server Function is a public POST endpoint routed to wherever it is
 * declared, so a form that only offers this to the right person is a suggestion.
 * Each of these is checked against what is stored:
 *
 *   1. **A verified address**, via `requireRegistrant` — not merely a signed-in
 *      one. Attribution is the whole reason the registration path demands
 *      email-link sign-in, and a signature attributed to an unverified claim of
 *      an address is the one thing that would make every other signature in the
 *      system worth less.
 *   2. **Their entry, or their child's.** `mayWaiveFor` reads the two addresses
 *      the record actually carries. A registration id in a POST body is an id an
 *      attacker chooses.
 *   3. **Still unsigned.** `needsWaiver` is the predicate, and this is what
 *      makes the whole thing safe to leave open: it can never overwrite a
 *      signature, so a replayed request writes nothing and there is no flag to
 *      keep in step. The same argument `registration-claim.ts` makes for being
 *      idempotent by construction.
 *   4. **A signature in the right name**, via `signatureNames` — the rule that
 *      already stops "asdf" signing the public form. A rep who entered five
 *      adults cannot come back and sign for them, because they would have to
 *      type five other people's names *and* prove five mailboxes.
 *   5. **A guardian for a minor**, signing in their own name, which is the same
 *      pair of checks the public form makes.
 *
 * ## What it never touches
 *
 * The division, the days, the meals, the money, the status. Signing is not an
 * edit — `updateRegistration` is where an entry changes, with its own append-only
 * top-up rules — and letting a signature carry a change would put a price change
 * behind a legal act nobody reads as one.
 */

export type SignResult = { ok: true } | { ok: false; problems: string[] };

export async function signWaiver(
  year: string,
  registrationId: unknown,
  input: unknown,
  context: { ipAddress: string; userAgent: string }
): Promise<SignResult> {
  const guard = await requireRegistrant();
  if (!guard.ok) return { ok: false, problems: [guard.error] };
  const { session } = guard;

  if (typeof registrationId !== "string" || !registrationId) {
    return { ok: false, problems: ["Missing registration"] };
  }

  const parsed = waiverAgreementSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };
  const agreement = parsed.data;

  const ref = tournamentRef(year).collection("registrations").doc(registrationId);
  const snap = await ref.get();
  // Deliberately the same wording throughout, whether the entry does not exist,
  // belongs to somebody else, or is already signed by them. Distinguishing them
  // would confirm which registration ids are real and whose they are.
  const missing = { ok: false as const, problems: ["That entry could not be found."] };
  if (!snap.exists) return missing;

  const registration = { id: snap.id, ...snap.data() } as Registration;

  if (!session.email || !mayWaiveFor(session.email, registration)) return missing;
  if (!needsWaiver(registration)) return missing;

  const shortfall = waiverProblems(agreement);
  if (shortfall.length) return { ok: false, problems: shortfall };

  if (!signatureNames(agreement.signedName, registration.firstName, registration.lastName)) {
    return {
      ok: false,
      problems: [
        `The signature has to be in the participant's own name (${registration.firstName} ${registration.lastName}).`,
      ],
    };
  }

  if (registration.isMinor) {
    if (!agreement.signedByGuardian) {
      return {
        ok: false,
        problems: ["This entry is for someone under 18, so a parent or guardian has to sign."],
      };
    }
    const guardian = registration.guardian;
    if (
      guardian &&
      !signatureNames(agreement.guardianName ?? "", guardian.firstName, guardian.lastName)
    ) {
      return {
        ok: false,
        problems: [
          `The guardian has to sign in their own name (${guardian.firstName} ${guardian.lastName}).`,
        ],
      };
    }
  }

  const now = new Date().toISOString();

  /**
   * A full electronic signature, with nothing borrowed from the rep.
   *
   * The IP and the user agent are **this** request's, the consent is the one
   * ticked on this screen, and the snapshot is the wording shown above it. That
   * is the entire point of the electronic mode: the record names the browser
   * the person signed in, not the one their club secretary typed in a fortnight
   * ago.
   */
  const waiver: WaiverRecord = {
    version: WAIVER_VERSION,
    textSnapshot: WAIVER_TEXT,
    consentToElectronicRecords: agreement.consentToElectronicRecords,
    intentToSign: agreement.intentToSign,
    signedName: agreement.signedName.trim(),
    signedByGuardian: agreement.signedByGuardian,
    ...(agreement.guardianName?.trim() ? { guardianName: agreement.guardianName.trim() } : {}),
    signedDate: today(),
    signedAt: now,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  };

  try {
    // `update`, not `set(…, { merge: true })`: this document exists — it was
    // read three lines ago — and an update fails loudly if it has since been
    // deleted, where a merge would recreate it as a fragment holding a waiver
    // and nothing else.
    await ref.update({ waiver, updatedAt: now });
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }

  await recordAudit(year, {
    actor: session.email,
    actorKind: "registrant",
    action: "registration.waiver-signed",
    target: `registrations/${registrationId}`,
    note: `Signed by ${waiver.signedName}${
      waiver.signedByGuardian ? ` as guardian (${waiver.guardianName ?? "unnamed"})` : ""
    }.`,
  });

  return { ok: true };
}
