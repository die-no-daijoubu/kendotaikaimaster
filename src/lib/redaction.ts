import { publicName } from "@/lib/publication";
import type { AuditLogEntry, Registration } from "@/types";

/**
 * Removing a person from a year without removing the year.
 *
 * The unit of deletion used to be the whole event: `year:delete` takes the
 * addresses and the results together, which is no answer at all to somebody who
 * asks to be forgotten in March while the archive page is still the reason the
 * club keeps records. This file is the other unit — one person, everything
 * identifying about them, and nothing else.
 *
 * **It redacts. It does not delete.** That distinction is the whole design, and
 * it comes from the one rule the audit log cannot give up: an organizer who can
 * erase the record of what they changed leaves a log worth nothing. So no entry
 * is ever removed. What changes is the *values inside* an entry — the old home
 * address that a correction wrote into the log stops being readable, while the
 * fact that somebody corrected an address at 14:02 on a Tuesday stays exactly
 * where it was.
 *
 * The same reasoning runs through the registration itself. A redacted entry
 * keeps its status, its division, its dojo, its rank and its money, because
 * those are what the event *is* and none of them identifies anybody once the
 * name is reduced. It loses the address, the phone number, the date of birth,
 * the guardian and the signature text.
 *
 * Pure — no Firebase, no request. `lib/redaction-admin.ts` is what writes it,
 * and `npm run verify:redaction` checks every decision below without a network.
 */

/**
 * What a redacted required field says.
 *
 * Deliberately not an empty string. `lib/desk-form.ts` already establishes that
 * an empty string means *nobody was asked*, and the difference between "we
 * never collected this" and "we collected it and then removed it on purpose"
 * is the entire content of a subject-access answer. A reader has to be able to
 * tell them apart, so the tombstone is visible.
 */
export const REDACTED = "[redacted]";

/**
 * The address a redacted registration carries.
 *
 * `.invalid` is reserved by RFC 2606 and can never resolve, so mail addressed
 * here fails at the address rather than reaching a stranger who inherited the
 * mailbox. It is keyed by registration id rather than being one shared
 * constant for two reasons: `findDuplicates` matches on `emailKey`, and a
 * hundred redacted people sharing one address would report a hundred false
 * `same-email` matches; and a log line naming the address still says *which*
 * record it came from, which is what makes a redaction auditable at all.
 */
export function redactedEmail(registrationId: string): string {
  return `redacted+${registrationId}@invalid`;
}

/**
 * A write, expressed without knowing what a database is.
 *
 * `set` is field path → new value. `clear` is the paths to remove outright.
 * They are separate because Firestore rejects `undefined` at any depth, so
 * "make this field go away" is a different operation from "give this field a
 * different value" — and which of the two applies is decided per field by
 * whether the type requires it. An optional field is removed; a required one
 * is tombstoned, because a stored document that no longer satisfies its own
 * type is a bug waiting for whoever reads it next.
 */
export interface RedactionPlan {
  set: Record<string, unknown>;
  clear: string[];
}

/**
 * The strings that identify one person, for scrubbing free text.
 *
 * Free-text fields — an organizer's note, a dojo rep's flag — cannot be
 * redacted by field name, because the whole point of them is that nobody knew
 * in advance what they would contain. What can be done is remove the person's
 * own identifiers from them, which is narrow, checkable, and leaves "moved to
 * the 4 Dan division at the rep's request" intact while removing the name in
 * front of it.
 */
export interface RedactionIdentity {
  terms: string[];
}

export function redactionIdentity(registration: Registration): RedactionIdentity {
  const first = (registration.firstName ?? "").trim();
  const last = (registration.lastName ?? "").trim();
  const guardian = registration.guardian;

  const terms = [
    `${first} ${last}`.trim(),
    first,
    last,
    registration.email,
    registration.phone,
    registration.address?.street1,
    registration.dateOfBirth,
    guardian ? `${guardian.firstName} ${guardian.lastName}`.trim() : "",
    guardian?.email,
    guardian?.phone,
  ]
    // A one-character given name would match every "A" in every sentence, and
    // scrubbing on it would destroy the note rather than redact it. Two is the
    // shortest thing worth matching on.
    .map((t) => (t ?? "").trim())
    .filter((t) => t.length > 1);

  // Longest first, so scrubbing "Kenji Oda" does not leave a bare "Oda" behind
  // that a later, shorter pass has to find again.
  return { terms: [...new Set(terms)].sort((a, b) => b.length - a.length) };
}

/**
 * The subset of a person's identifiers safe to hunt for across a whole log.
 *
 * Redacting the entries that *target* this registration is precise: the entry
 * is about them, so every value in it is theirs. Scanning the rest of the log
 * for stray mentions is not precise, and the failure mode is asymmetric — a
 * missed mention is a mention, but a false match silently rewrites somebody
 * else's record. A three-letter surname is a substring of a dojo name
 * somewhere, so the wide pass only ever looks for a full name, an email, a
 * phone number or a street: things long enough or structured enough that a
 * coincidence is not realistic.
 */
export function broadTerms(identity: RedactionIdentity): RedactionIdentity {
  return {
    terms: identity.terms.filter((t) => t.includes(" ") || t.includes("@") || t.length >= 8),
  };
}

/** Replaces every occurrence of an identifying term, case-insensitively. */
export function scrubText(text: string | undefined, identity: RedactionIdentity): string {
  if (!text) return "";
  let out = text;
  for (const term of identity.terms) {
    out = out.split(new RegExp(escapeRegExp(term), "gi")).join(REDACTED);
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The fields on a registration that carry identity rather than participation.
 *
 * Exported so `/admin` can show an organizer what redaction will take before
 * they do it, rather than asking them to trust a button. The list is the
 * decision; `planRegistrationRedaction` is only its application.
 */
export const REDACTED_FIELD_SUMMARY: readonly string[] = [
  "Email, phone and home address",
  "Date of birth and gender",
  "Guardian's name, email and phone",
  "The waiver's typed signature, IP address and browser",
  "Free-text notes and flag messages",
  "The link to their sign-in account",
] as const;

/** What survives, in the same words, because this is the half people query. */
export const RETAINED_FIELD_SUMMARY: readonly string[] = [
  "Their published name — \"K. Oda\", exactly as the program prints it",
  "Dojo, rank and age band",
  "Divisions, teams, days and meals",
  "Status, and whether they withdrew",
  "That a waiver was signed, by which method, and when",
  "Amounts owed and paid",
] as const;

/**
 * Everything to change on one registration, and nothing else.
 *
 * **The name is reduced, not removed.** `publicName` turns "Kenji Oda" into
 * "K. Oda", which is what `/participants` prints, what `meta/archive` already
 * stores, and what the bracket sheet has always shown a spectator. Blanking it
 * instead would leave an organizer looking at an unusable row and — worse —
 * would break nothing loudly enough to notice, because `BracketEntrant.label`
 * is denormalized and the bracket would keep printing the full name from its
 * own copy. Reducing it to the form the public already sees is the smallest
 * change that is honest on every surface at once.
 *
 * `publicName` is idempotent, so redacting twice is the same as redacting once.
 */
export function planRegistrationRedaction(
  registration: Registration,
  now: string,
  actor: string
): RedactionPlan {
  const identity = redactionIdentity(registration);

  const set: Record<string, unknown> = {
    // "Kenji" → "K.", surname kept. Splitting `publicName`'s output would be
    // fragile for a surname with a space in it, so the initial is taken here
    // and the surname is passed through untouched.
    firstName: publicName(registration, false).split(" ")[0] || REDACTED,
    email: redactedEmail(registration.id),
    phone: REDACTED,
    "address.street1": REDACTED,
    "address.city": REDACTED,
    "address.state": REDACTED,
    "address.postalCode": REDACTED,
    // Severing this is what stops a redacted person signing in and reading
    // their own emptied record from `/register/manage`, which would be a
    // confusing thing to leave working.
    registrantUid: REDACTED,
    redactedAt: now,
    redactedBy: actor,
  };

  const clear: string[] = [
    "address.street2",
    "address.country",
    "dateOfBirth",
    "gender",
    "guardian",
    "notes",
    "dojoNameRaw",
  ];

  // The waiver is reduced rather than dropped. Whether somebody signed, by
  // which method and on what date is the part with a legal life measured in
  // years — for a minor, potentially a decade past the event. The typed
  // signature, the IP and the user agent are the identifying part, and they
  // stop being useful the moment the name they attest to is gone.
  if (registration.waiver) {
    set["waiver.signedName"] = REDACTED;
    clear.push("waiver.guardianName", "waiver.ipAddress", "waiver.userAgent");
  }

  // Required within `shinsa` when a candidate has one, so tombstoned rather
  // than removed. It is a federation membership number: identifying on its own,
  // and the one field here that identifies somebody in a *different* system.
  if (registration.shinsa) {
    set["shinsa.federationId"] = REDACTED;
  }

  if (registration.volunteer?.note) {
    clear.push("volunteer.note");
  }

  // Flags are written by a dojo rep about somebody else, so the message can
  // hold this person's name while `raisedBy` holds a third party's. The
  // message is scrubbed and the rep's identity is left standing: they are not
  // the subject of this redaction, and who raised a flag is the accountability
  // half of the record.
  if (registration.flags?.length) {
    set.flags = registration.flags.map((flag) => ({
      ...flag,
      message: scrubText(flag.message, identity),
    }));
  }

  return { set, clear };
}

/** A registration that has been through the above. */
export function isRedacted(registration: Pick<Registration, "redactedAt">): boolean {
  return Boolean(registration.redactedAt);
}

/**
 * Audit `changes` whose values name one field label each.
 *
 * These are the labels `describeRegistrationChanges` writes in
 * `lib/registration-edit.ts` — not the camelCase keys, because a registration
 * diff is built for a person to read and has been since it was written. If a
 * label there is renamed, it has to be renamed here too, and
 * `verify:redaction` asserts the two lists still agree so that a rename cannot
 * quietly start leaking an address into a log nothing can delete.
 */
export const SENSITIVE_AUDIT_FIELDS: readonly string[] = [
  "Email",
  "Phone",
  "Address",
  "Gender",
  "Guardian",
  "Notes",
] as const;

/**
 * The one field whose change is worth keeping in reduced form rather than
 * tombstoning: a name correction is a real event in the life of an entry, and
 * "K. Oda → K. Ota" still says one happened.
 */
const REDUCED_AUDIT_FIELDS: readonly string[] = ["Name"] as const;

/**
 * One audit entry, with the personal data taken out and the entry left standing.
 *
 * Returns the fields to write. `actor`, `action`, `target` and `createdAt` are
 * never touched — they are the record that something happened and who did it,
 * and they are the reason this is redaction and not deletion.
 */
export function redactAuditEntry(
  entry: Pick<AuditLogEntry, "changes" | "note">,
  identity: RedactionIdentity
): { changes?: AuditLogEntry["changes"]; note?: string } {
  const out: { changes?: AuditLogEntry["changes"]; note?: string } = {};

  if (entry.changes?.length) {
    out.changes = entry.changes.map((change) => {
      if (REDUCED_AUDIT_FIELDS.includes(change.field)) {
        return {
          field: change.field,
          from: reduceName(change.from),
          to: reduceName(change.to),
        };
      }
      if (SENSITIVE_AUDIT_FIELDS.includes(change.field)) {
        return { field: change.field, from: REDACTED, to: REDACTED };
      }
      // Everything else is a division, a day, a status or an amount. Left
      // alone — scrubbing it would remove the reason the log is worth keeping.
      return change;
    });
  }

  if (entry.note) out.note = scrubText(entry.note, identity);

  return out;
}

/**
 * `"Kenji Oda"` → `"K. Oda"`, for a value that came out of an audit diff.
 *
 * The stored value is whatever `compare("Name", …)` wrote, which is a joined
 * string and not a `Registration`. Anything that is not a string — the log
 * holds whole arrays and objects for other fields — is tombstoned rather than
 * guessed at.
 */
function reduceName(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return REDACTED;
  const parts = value.trim().split(/\s+/);
  if (parts.length < 2) return REDACTED;
  return publicName({ firstName: parts[0], lastName: parts.slice(1).join(" ") }, false);
}

/**
 * Does this audit entry belong to the registration being redacted?
 *
 * Targets are `"registrations/{id}"` — see `parseTarget` in
 * `lib/audit-render.ts`, which this deliberately does not import, because that
 * module is about *rendering* a log and this is about rewriting one. The
 * format is one string comparison and sharing it would couple a data operation
 * to a display concern.
 */
export function targetsRegistration(target: string, registrationId: string): boolean {
  return target === `registrations/${registrationId}`;
}
