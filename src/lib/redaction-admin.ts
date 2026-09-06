import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { db } from "@/lib/firebase/admin";
import {
  broadTerms,
  isRedacted,
  planRegistrationRedaction,
  redactAuditEntry,
  redactedEmail,
  redactionIdentity,
  scrubText,
  targetsRegistration,
  REDACTED,
} from "@/lib/redaction";
import { requireGlobalAdmin } from "@/lib/roles";
import type { AuditLogEntry, MailLogEntry, Registration } from "@/types";

/**
 * Answering an erasure request without destroying the year.
 *
 * `lib/redaction.ts` next door decides *what* comes out; this decides where it
 * all lives and writes it. Read that file first — every judgement worth
 * arguing with is there, and this one is mechanical on purpose.
 *
 * **Why `requireGlobalAdmin` and not `requireAdmin`.** Redaction is
 * irreversible: there is no undo, because keeping a copy to undo from would be
 * the exact thing the request asked us to stop doing. A sandbox is a throwaway
 * copy of one event and its visitors are granted a role by a cookie, which is
 * the right trade for letting somebody try the app out and the wrong one for
 * an operation whose entire nature is that it cannot be tried out. Same guard
 * as the root `users/` collection, for the same reason.
 */

export type RedactionResult =
  | { ok: true; summary: RedactionSummary }
  | { ok: false; problems: string[] };

export interface RedactionSummary {
  registrationId: string;
  /** Already-redacted entries report zero of everything and are not an error. */
  alreadyRedacted: boolean;
  auditEntriesRewritten: number;
  auditNotesScrubbed: number;
  mailEntriesRewritten: number;
  /**
   * What happened to the root `registrants/{uid}` record — the one thing this
   * touches that lives outside the year and outlives it.
   *
   * `"held"` means the person still has a live entry in another year, so the
   * record was left alone and the redaction is not finished. That is reported
   * rather than resolved, because finishing it means redacting the other year
   * too and only an organizer knows whether that was asked for.
   */
  registrantRecord: "redacted" | "held" | "absent";
  /** The years holding a live entry that stopped the record being redacted. */
  heldBy: string[];
}

/**
 * Remove one person from a year, and leave the year standing.
 *
 * The order matters in one place only: the registration is written **last**.
 * If this fails halfway — a dropped connection, a Firestore hiccup — the entry
 * that is still readable is the one that has *not* yet been marked redacted,
 * so running it again finishes the job. Marking the registration first and
 * failing afterwards would leave an entry that claims to be redacted while its
 * address is still sitting in the audit log, which is the one outcome here
 * that would be worse than doing nothing.
 */
export async function redactRegistration(registrationId: unknown): Promise<RedactionResult> {
  const guard = await requireGlobalAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  if (typeof registrationId !== "string" || !registrationId.trim()) {
    return { ok: false, problems: ["Missing registration."] };
  }

  const year = await getTournamentYear();
  const root = tournamentRef(year);
  const ref = root.collection("registrations").doc(registrationId);

  const snap = await ref.get();
  if (!snap.exists) {
    return { ok: false, problems: ["That registration could not be found."] };
  }

  const registration = { id: snap.id, ...snap.data() } as Registration;

  if (isRedacted(registration)) {
    return {
      ok: true,
      summary: {
        registrationId,
        alreadyRedacted: true,
        auditEntriesRewritten: 0,
        auditNotesScrubbed: 0,
        mailEntriesRewritten: 0,
        registrantRecord: "absent",
        heldBy: [],
      },
    };
  }

  const now = new Date().toISOString();
  const actor = guard.session.email;
  const identity = redactionIdentity(registration);
  const wide = broadTerms(identity);

  const audit = await redactAuditFor(root, registration, identity, wide);
  const mailEntriesRewritten = await redactMailFor(root, registration);
  const registrant = await redactRegistrantRecord(registration, year);

  const plan = planRegistrationRedaction(registration, now, actor);
  await ref.update({
    ...plan.set,
    ...Object.fromEntries(plan.clear.map((path) => [path, FieldValue.delete()])),
    updatedAt: now,
  });

  // The redaction is itself an audited act, and this entry is the one thing in
  // the log that is *supposed* to name what happened to this person — which is
  // why it records the id and never the name. An erasure nobody can see having
  // happened is indistinguishable from data loss.
  await recordAudit(year, {
    actor,
    actorKind: "staff",
    action: "registration.redacted",
    target: `registrations/${registrationId}`,
    note:
      `Personal data removed at request. ${audit.rewritten} log entr` +
      `${audit.rewritten === 1 ? "y" : "ies"} rewritten, ` +
      `${audit.scrubbed} note${audit.scrubbed === 1 ? "" : "s"} scrubbed, ` +
      `${mailEntriesRewritten} mail entr${mailEntriesRewritten === 1 ? "y" : "ies"} rewritten. ` +
      `Sign-in record ${
        registrant.outcome === "held"
          ? `left standing — still entered in ${registrant.heldBy.join(", ")}`
          : registrant.outcome
      }.`,
  });

  return {
    ok: true,
    summary: {
      registrationId,
      alreadyRedacted: false,
      auditEntriesRewritten: audit.rewritten,
      auditNotesScrubbed: audit.scrubbed,
      mailEntriesRewritten,
      registrantRecord: registrant.outcome,
      heldBy: registrant.heldBy,
    },
  };
}

/**
 * The sign-in record at `registrants/{uid}` — the one thing here that outlives
 * the year.
 *
 * It holds a *verified* email address tied to an auth account, which makes it
 * the most identifying document in the database and the one a year delete has
 * never touched. Redacting a registration without it would leave the thing the
 * request was actually about sitting in a root collection.
 *
 * **But it is keyed by uid, not by year.** Somebody who competed in 2025 and
 * 2026 has one of these and two registrations, so emptying it because one year
 * was redacted would break their access to the other. So every other event is
 * checked first, and a record still in use is reported rather than touched —
 * "this is not finished, and here is what is holding it" is a true answer an
 * organizer can act on. Silently finishing it would be a guess about what was
 * asked for.
 *
 * The Firebase Auth account behind the uid is **not** deleted here. Nothing in
 * this app deletes a production Auth user; that is a separate, deliberate step
 * through the console or the Admin SDK, and `docs/DATA-RETENTION.md` says so.
 */
async function redactRegistrantRecord(
  registration: Registration,
  currentYear: string
): Promise<{ outcome: "redacted" | "held" | "absent"; heldBy: string[] }> {
  const uid = (registration.registrantUid ?? "").trim();
  if (!uid || uid === REDACTED) return { outcome: "absent", heldBy: [] };

  const ref = db().collection("registrants").doc(uid);
  const snap = await ref.get();
  if (!snap.exists) return { outcome: "absent", heldBy: [] };

  const years = await db().collection("tournaments").listDocuments();
  const heldBy: string[] = [];

  for (const year of years) {
    if (year.id === currentYear) continue;
    const others = await year
      .collection("registrations")
      .where("registrantUid", "==", uid)
      .select("redactedAt")
      .get();
    // An already-redacted entry elsewhere is not a reason to keep the record:
    // it has no personal data left to reach.
    if (others.docs.some((doc) => !doc.data().redactedAt)) heldBy.push(year.id);
  }

  if (heldBy.length) return { outcome: "held", heldBy };

  await ref.set(
    {
      email: redactedEmail(registration.id),
      name: FieldValue.delete(),
      redactedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  return { outcome: "redacted", heldBy: [] };
}

/**
 * The log, rewritten in place — never shortened.
 *
 * Two passes over one read, because the two are different operations on
 * different evidence. An entry whose `target` is this registration is *about*
 * this person, so every value in it is theirs and the field-level rules in
 * `redactAuditEntry` apply. An entry about a division or a price list might
 * merely *mention* them in a note somebody typed, and there the only safe move
 * is a narrow scrub for the identifiers a coincidence cannot produce.
 *
 * The whole collection is read rather than queried, because the second pass
 * has nothing to query on: a note that happens to contain a name is not
 * indexed by it. A year's log is in the low hundreds of entries.
 */
async function redactAuditFor(
  root: FirebaseFirestore.DocumentReference,
  registration: Registration,
  identity: ReturnType<typeof redactionIdentity>,
  wide: ReturnType<typeof broadTerms>
): Promise<{ rewritten: number; scrubbed: number }> {
  const snap = await root.collection("audit").get();

  let rewritten = 0;
  let scrubbed = 0;
  let batch = root.firestore.batch();
  let pending = 0;

  for (const doc of snap.docs) {
    const entry = { id: doc.id, ...doc.data() } as AuditLogEntry;

    if (targetsRegistration(entry.target ?? "", registration.id)) {
      const next = redactAuditEntry(entry, identity);
      batch.set(
        doc.ref,
        {
          ...(next.changes ? { changes: next.changes } : {}),
          ...(next.note !== undefined ? { note: next.note } : {}),
        },
        { merge: true }
      );
      rewritten += 1;
      pending += 1;
    } else if (entry.note) {
      const cleaned = scrubText(entry.note, wide);
      if (cleaned !== entry.note) {
        batch.set(doc.ref, { note: cleaned }, { merge: true });
        scrubbed += 1;
        pending += 1;
      }
    }

    // Firestore caps a batch at 500 writes. A year with a long log and a
    // person who was edited often is nowhere near it, but a cap you only meet
    // in the worst year is a cap you meet at the worst time.
    if (pending >= 400) {
      await batch.commit();
      batch = root.firestore.batch();
      pending = 0;
    }
  }

  if (pending) await batch.commit();
  return { rewritten, scrubbed };
}

/**
 * Every message this person was sent, reduced to the fact that it was sent.
 *
 * The log's job is answering "she says she never got the link" in October, and
 * that question is answered by the flow, the status and the timestamp. The
 * recipient address is what makes the collection a mailing list, so it goes;
 * the held body — which only ever exists while mail is paused — goes with it.
 *
 * Matched on the address rather than on `relatedDoc`, because a registrant is
 * mailed about their cart and their waiver as well as their entry, and those
 * carry different related documents or none at all.
 */
async function redactMailFor(
  root: FirebaseFirestore.DocumentReference,
  registration: Registration
): Promise<number> {
  const address = (registration.email ?? "").trim().toLowerCase();
  if (!address) return 0;

  const snap = await root.collection("mailLog").get();
  const tombstone = redactedEmail(registration.id);

  const identity = redactionIdentity(registration);
  let batch = root.firestore.batch();
  let pending = 0;
  let matched = 0;

  for (const doc of snap.docs) {
    const entry = { id: doc.id, ...doc.data() } as MailLogEntry;
    const to = (entry.to ?? "").trim().toLowerCase();
    const bcc = (entry.bcc ?? "").trim().toLowerCase();
    if (to !== address && bcc !== address) continue;

    batch.set(
      doc.ref,
      {
        ...(to === address ? { to: tombstone } : {}),
        ...(bcc === address ? { bcc: tombstone } : {}),
        // A subject is app-written and usually says nothing about who it went
        // to, but "Your registration, Kenji" is one template away from being
        // written, so it is scrubbed rather than trusted.
        subject: scrubText(entry.subject, identity) || REDACTED,
        body: FieldValue.delete(),
      },
      { merge: true }
    );
    pending += 1;
    matched += 1;

    if (pending >= 400) {
      await batch.commit();
      batch = root.firestore.batch();
      pending = 0;
    }
  }

  if (pending) await batch.commit();
  return matched;
}
