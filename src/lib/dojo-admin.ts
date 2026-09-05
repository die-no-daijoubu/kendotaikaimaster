import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { describeSend, sendMail, wasHeld, type SendResult } from "@/lib/mail";
import { dojoRosterLink } from "@/lib/mail-templates";
import { requireAdmin } from "@/lib/roles";
import { dojosEditSchema, problems } from "@/lib/schemas";
import { getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";
import type { Dojo } from "@/types";

/**
 * Writes to the dojo records, and the roster link.
 *
 * The guard, the validation and the audit entry all live here rather than in
 * the Server Function that calls them, matching the rest of the admin
 * mutations: a Server Function is a public POST endpoint routed to whatever
 * path it was declared on, so the check has to be somewhere the caller cannot
 * skip.
 */

export type MutationResult = { ok: true } | { ok: false; problems: string[] };

const fail = (...messages: string[]): MutationResult => ({ ok: false, problems: messages });

/**
 * Ids the screen is asking to delete.
 *
 * A separate list rather than "whatever is missing from the array", and that
 * distinction is the whole point — see the comment in `saveDojos`.
 */
const removedDojoIdsSchema = z.array(z.string().trim().min(1).max(64)).max(120);

export async function saveDojos(
  input: unknown,
  removedInput: unknown = []
): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = dojosEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const parsedRemoved = removedDojoIdsSchema.safeParse(removedInput);
  if (!parsedRemoved.success) return { ok: false, problems: problems(parsedRemoved.error) };

  const year = await getTournamentYear();
  const root = tournamentRef(year);
  const now = new Date().toISOString();

  try {
    const existing = await root.collection("dojos").get();
    const known = new Map(existing.docs.map((d) => [d.id, d.data() as Dojo]));

    /**
     * Removal is what the screen *said* to remove, never what its list happens
     * to be missing.
     *
     * Two faults, both real, an hour apart. The first: this function only ever
     * wrote the rows it was given, so removing a dojo saved cleanly and the
     * row was back on the next render — the document was never touched. The
     * second came from fixing that the obvious way. Deleting everything absent
     * from the submitted list means a tab that loaded before a dojo was added
     * deletes it on save, having never seen it: two admins were on this screen
     * at once and a real dojo added by one vanished when the other pressed
     * Save ninety seconds later.
     *
     * So an omission means "I do not know about this one" and is left alone;
     * only an explicit id is deleted. Everything else on the screen stays
     * last-write-wins, which is what it has always been.
     */
    const submitted = new Set(parsed.data.map((d) => d.id));
    const removed = [...new Set(parsedRemoved.data)].filter(
      (id) => known.has(id) && !submitted.has(id)
    );

    if (removed.length > 0) {
      // Checked here rather than trusted from the screen: this is a Server
      // Function, so the caller can skip whatever the button did. Any
      // registration counts, cancelled ones included — a cancelled entry still
      // names its dojo on the desk and in the export, and deleting the record
      // it points at leaves a bare id there.
      const blocked = await dojosWithRegistrations(root, removed);
      if (blocked.size > 0) {
        const names = [...blocked].map((id) => known.get(id)?.name ?? id);
        return fail(
          `${names.join(", ")} ${names.length === 1 ? "has" : "have"} registrations and cannot be removed. Nothing was saved.`
        );
      }
    }

    const batch = root.firestore.batch();
    const created: string[] = [];

    for (const dojo of parsed.data) {
      if (!known.has(dojo.id)) created.push(dojo.id);
      batch.set(
        root.collection("dojos").doc(dojo.id),
        {
          year,
          name: dojo.name,
          abbrev: dojo.abbrev,
          contacts: dojo.contacts.map((c) => ({
            name: c.name,
            email: c.email.toLowerCase(),
            ...(c.phone ? { phone: c.phone } : {}),
            primary: c.primary,
          })),
          provisional: dojo.provisional,
          updatedAt: now,
          ...(known.has(dojo.id) ? {} : { createdAt: now }),
        },
        // Merged, never replaced: `rosterConfirmedAt` and who confirmed it are
        // not on this form, and a full overwrite would erase a dojo's
        // confirmation the moment somebody corrected a spelling.
        //
        // `contacts` *is* replaced, and deliberately: it is the access list for
        // the roster portal, so this form is where somebody is removed from it.
        { merge: true }
      );
    }

    for (const id of removed) batch.delete(root.collection("dojos").doc(id));

    await batch.commit();

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "dojos.saved",
      target: "dojos",
      note: `${parsed.data.length} dojo(s)${created.length ? `, ${created.length} new` : ""}${
        removed.length
          ? `, ${removed.length} removed (${removed.map((id) => known.get(id)?.name ?? id).join(", ")})`
          : ""
      }.`,
    });

    return { ok: true };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/**
 * Which of these dojos still has a registration pointing at it.
 *
 * One `limit(1)` query per dojo rather than a pass over the whole
 * registrations collection: a save removes one or two dojos, so this is one or
 * two tiny reads, and it says *which* dojo blocked rather than only that one
 * did.
 *
 * Deliberately unfiltered by status. `getDojosWithCounts` counts entrants and
 * so ignores cancelled and withdrawn ones; this asks a different question —
 * whether anything at all would be left pointing at a document that no longer
 * exists — and a cancelled registration still points.
 */
async function dojosWithRegistrations(
  root: ReturnType<typeof tournamentRef>,
  dojoIds: string[]
): Promise<Set<string>> {
  const found = await Promise.all(
    dojoIds.map(async (id) => {
      const snap = await root
        .collection("registrations")
        .where("dojoId", "==", id)
        .limit(1)
        .get();
      return snap.empty ? null : id;
    })
  );
  return new Set(found.filter((id): id is string => id !== null));
}

/**
 * Turn a registrant's suggested contact into a real one — the one and only
 * path onto `contacts`, so granting roster-portal access is still always an
 * admin's own click, never something a registration form did on its behalf.
 */
export async function promoteSuggestedContact(
  dojoId: unknown,
  index: unknown
): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof dojoId !== "string" || !dojoId.trim()) return fail("Missing dojo");
  if (typeof index !== "number" || index < 0) return fail("Missing suggestion");

  const year = await getTournamentYear();
  const ref = tournamentRef(year).collection("dojos").doc(dojoId);

  try {
    const snap = await ref.get();
    if (!snap.exists) return fail("That dojo could not be found.");
    const dojo = { id: snap.id, ...snap.data() } as Dojo;
    const suggestion = (dojo.suggestedContacts ?? [])[index];
    if (!suggestion) return fail("That suggestion is no longer there.");

    const contacts: Dojo["contacts"] = [
      ...dojo.contacts,
      {
        name: suggestion.name,
        email: suggestion.email,
        ...(suggestion.phone ? { phone: suggestion.phone } : {}),
        primary: dojo.contacts.length === 0,
      },
    ];

    await ref.set(
      {
        contacts,
        suggestedContacts: (dojo.suggestedContacts ?? []).filter((_, i) => i !== index),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "dojo.contact.promoted",
      target: `dojos/${dojoId}`,
      note: `${suggestion.name} <${suggestion.email}>, suggested at registration by ${suggestion.suggestedByEmail}.`,
    });

    return { ok: true };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/** Clears a suggestion an admin looked at and did not want, without touching `contacts`. */
export async function dismissSuggestedContact(
  dojoId: unknown,
  index: unknown
): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof dojoId !== "string" || !dojoId.trim()) return fail("Missing dojo");
  if (typeof index !== "number" || index < 0) return fail("Missing suggestion");

  const year = await getTournamentYear();
  const ref = tournamentRef(year).collection("dojos").doc(dojoId);

  try {
    const snap = await ref.get();
    if (!snap.exists) return fail("That dojo could not be found.");
    const dojo = snap.data() as Dojo;

    await ref.set(
      { suggestedContacts: (dojo.suggestedContacts ?? []).filter((_, i) => i !== index) },
      { merge: true }
    );

    return { ok: true };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

export type RosterLinkResult =
  | { ok: true; url: string; emailed: string[]; failed: string[] }
  | { ok: false; problems: string[] };

/**
 * Tell a dojo's contacts where their roster is.
 *
 * **This used to mint a credential and no longer does.** Until 2026-08-11 it
 * issued a bearer token, which meant sending a link was the same act as
 * revoking the previous one, and an organizer wanting to re-send a message they
 * had already sent could not — issuing replaced. moved the portal to
 * an email-link sign-in for people on `contacts`, so what goes out now is the
 * portal's own permanent address: safe to re-send, safe to forward, and worth
 * nothing to anybody not on the list.
 *
 * `send: false` still exists and is now the ordinary case rather than an escape
 * hatch — the URL is the same for every dojo, so an organizer copying it into
 * their own message is a normal thing to do.
 *
 * It also clears any `repTokenHash` left over from the old model, so the dead
 * credential goes away as the screen is used rather than sitting in Firestore
 * indefinitely. Nothing reads it: the route that accepted a token is deleted.
 */
export async function issueDojoRosterLink(
  dojoId: unknown,
  options: { send: boolean }
): Promise<RosterLinkResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  if (typeof dojoId !== "string" || !dojoId.trim()) {
    return { ok: false, problems: ["Missing dojo"] };
  }

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const snap = await root.collection("dojos").doc(dojoId).get();
  if (!snap.exists) return { ok: false, problems: ["That dojo could not be found."] };

  const dojo = { id: snap.id, ...snap.data() } as Dojo;
  const url = await absoluteUrl("/dojo");

  const stale = snap.get("repTokenHash") ?? snap.get("repTokenIssuedAt");
  if (stale !== undefined) {
    try {
      await root.collection("dojos").doc(dojoId).update({
        repTokenHash: FieldValue.delete(),
        repTokenIssuedAt: FieldValue.delete(),
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Nothing reads the field, so failing to tidy it up is not worth
      // refusing to send the invitation over.
    }
  }

  const emailed: string[] = [];
  const failed: string[] = [];
  // Held is not failed. See `wasHeld` — reporting a pause as a delivery failure
  // is what this list exists to keep apart.
  const held: string[] = [];

  if (options.send) {
    const settings = await getSettings(year);
    const deadline = settings?.registrationWindows.find((w) => w.id === "regular")?.closesAt;

    for (const contact of dojo.contacts ?? []) {
      if (!contact.email) continue;
      const result = await sendMail({
        to: contact.email,
        content: dojoRosterLink({
          year,
          dojoName: dojo.name,
          url,
          // Named in the message, because signing in with any other address
          // will correctly refuse and look like a fault.
          recipientEmail: contact.email,
          ...(deadline ? { deadline } : {}),
          contactEmail: settings?.contactEmail ?? "organiser@example.org",
        }),
        flow: "dojo-roster-link",
        relatedDoc: `dojos/${dojoId}`,
        year,
      });
      if (result.sent) emailed.push(contact.email);
      else if (wasHeld(result)) held.push(contact.email);
      else failed.push(contact.email);
    }
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "dojo.roster-link.sent",
    target: `dojos/${dojoId}`,
    note: options.send
      ? `${dojo.name}, ${describeSend([
          ...emailed.map(() => ({ sent: true }) as SendResult),
          ...held.map(() => ({ sent: false, error: "", configured: true, paused: true }) as SendResult),
          ...failed.map(() => ({ sent: false, error: "", configured: true }) as SendResult),
        ])}.`
      : `${dojo.name}, link shown but not emailed.`,
  });

  return { ok: true, url, emailed, failed };
}
