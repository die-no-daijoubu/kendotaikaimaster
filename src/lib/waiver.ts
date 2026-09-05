import { BRAND } from "@/lib/branding";

/**
 * The liability waiver, and what it takes for a typed signature to hold up.
 *
 * Pure, and versioned. The version matters more than it looks: `WaiverRecord`
 * stores a **snapshot** of the exact text each person agreed to, so editing
 * this wording next year cannot retroactively change what somebody signed this
 * year. If you change `WAIVER_TEXT`, bump `WAIVER_VERSION` — a snapshot that
 * claims to be v1 but is not is worse than no snapshot.
 *
 * ESIGN and UETA both want four things, and the form collects all four
 * separately rather than rolling them into one ticked box:
 *
 *   1. Consent to transact electronically, given knowingly.
 *   2. An act of signing that is distinct from that consent.
 *   3. Attribution — which is why registration requires a verified email
 *      rather than merely a typed one.
 *   4. A record of what was agreed, retained and reproducible.
 *
 * None of this is legal advice, and the wording below is carried over from the
 * paper form rather than drafted here. An organizer should have a lawyer
 * read it before it is used in anger.
 */

export const WAIVER_VERSION = "2026.1";

export const WAIVER_TEXT = `RELEASE OF LIABILITY, WAIVER OF CLAIMS, AND ASSUMPTION OF RISK

In consideration of being permitted to participate in the ${BRAND.longName} (the "Event"), I acknowledge and agree to the following:

1. ASSUMPTION OF RISK. Kendo is a physical contact martial art conducted with bamboo swords (shinai) and protective armour (bogu). I understand that participation involves inherent risks of injury, including but not limited to bruising, sprains, fractures, concussion, heat illness, and in rare cases serious or catastrophic injury. I voluntarily assume all such risks, both known and unknown.

2. FITNESS TO PARTICIPATE. I confirm that I am physically fit and have no medical condition that would make participation unsafe for me or for others. I will inform the organizers of any condition that arises before or during the Event.

3. RELEASE. I release and hold harmless the organizers of the Event, the host dojos, the venues, and their officers, instructors, volunteers and agents from any and all claims arising out of my participation, except for claims arising from their gross negligence or wilful misconduct.

4. MEDICAL TREATMENT. I authorise the organizers to arrange emergency medical treatment on my behalf if I am unable to consent, and I accept responsibility for the cost of that treatment.

5. IMAGES. I understand that photographs and video are taken at the Event and may be used in programs, on the Event website, and in social media posts about the Event. If I do not wish to appear, I will say so in writing to the organizers.

6. RULES. I agree to follow the rules of the Event, the decisions of the shinpan, and the instructions of the organizers.

I have read this document and understand it. I sign it freely and voluntarily.`;

/** Shown above the signature box, for a minor. */
export const GUARDIAN_PREAMBLE = `I am the parent or legal guardian of the participant named above. I have read this document on their behalf, I understand it, and I agree to it for them and for myself.`;

/** The separate, explicit consent to do this electronically at all. */
export const ELECTRONIC_CONSENT_TEXT = `I agree to sign this document electronically. I understand that my typed name is a legal signature, that this record will be kept electronically, and that I may request a copy from the organizers at any time.`;

export interface WaiverAgreement {
  consentToElectronicRecords: boolean;
  intentToSign: boolean;
  signedName: string;
  signedByGuardian: boolean;
  guardianName?: string;
}

/**
 * Whether a signature is complete enough to store.
 *
 * Returns the reasons it is not, so the form can say which box is missing
 * rather than refusing as a whole. The name check is deliberately weak — it
 * asserts that *something* was typed, not that it matches the participant.
 * People sign with married names, with initials, and in a different script
 * from the one they registered in, and refusing those is both wrong and
 * insulting.
 */
export function waiverProblems(agreement: WaiverAgreement): string[] {
  const problems: string[] = [];

  if (!agreement.consentToElectronicRecords) {
    problems.push("Agree to sign electronically before signing.");
  }
  if (!agreement.intentToSign) {
    problems.push("Confirm that you intend this to be your signature.");
  }
  if (!agreement.signedName.trim()) {
    problems.push("Type your name as your signature.");
  }
  if (agreement.signedByGuardian && !agreement.guardianName?.trim()) {
    problems.push("A guardian signing for a minor has to give their own name.");
  }

  return problems;
}

/**
 * Does a typed signature name the person it is supposed to?
 *
 * A typed name is only a signature because it is *that person's* name — the
 * waiver text says so, and the record stores it as their electronic signature.
 * Before this, `signedName` was checked for emptiness and nothing else, so
 * "asdf" signed a legally-operative document. Found by signing a waiver
 * with somebody else's name and watching it go through.
 *
 * **Deliberately forgiving about form and strict about identity.** Case,
 * accents, punctuation and repeated spaces are all normalised away, and a
 * middle name or a suffix on the signature is accepted — people sign
 * "Robert J. Smith Jr." on a form that asked for "Robert Smith". What it
 * refuses is a signature that does not contain the name given above it.
 *
 * The failure mode worth knowing: somebody registered as "Bob" who signs
 * "Robert" is refused, and has to change one or the other. That is the right
 * side to err on for a liability waiver — a rejected signature is a moment's
 * confusion, and an unenforceable one is discovered only after an injury.
 */
export function signatureNames(signed: string, first: string, last: string): boolean {
  const norm = (v: string) =>
    v
      .normalize("NFKD")
      // Combining marks, so "Ōtani" and "Otani" are the same signature.
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const signature = norm(signed);
  if (!signature) return false;
  const parts = [norm(first), norm(last)].filter(Boolean);
  if (!parts.length) return false;
  // Every part of the registered name has to appear, as a whole word.
  return parts.every((part) => ` ${signature} `.includes(` ${part} `));
}

/** True when this participant needs a guardian to sign for them. */
export function needsGuardian(isMinor: boolean): boolean {
  return isMinor;
}
