/**
 * Giving and revoking access to a dojo roster.
 *
 * Split out of `dojo-portal-writes.ts`, which had grown past the point where
 * it could be read or edited cheaply. `index.ts` next door is a barrel, so
 * every importer is unchanged.
 */


import { recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { actorLabel, contactProblem, normalizeEmail, removalProblem } from "@/lib/dojo-access";
import { requireDojoWrite, type PortalResult } from "@/lib/dojo-portal-guard";
import { sendMail } from "@/lib/mail";
import { dojoContactAdded } from "@/lib/mail-templates";
import { getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";
import type { Dojo, DojoContact } from "@/types";

/**
 * Give a co-lead access, or take it away.
 *
 * Agreed with an organizer as the answer to the failure mode the access model
 * creates: a co-lead who is not on the contact list cannot get in, and without
 * this the person who has to fix that at 9pm the night before the deadline is
 * an organizer.
 *
 * It is delegation with a name on it, which is the whole difference from
 * forwarding a link. Three things make it safe enough to hand over:
 *
 *   - **A cap of `MAX_DOJO_CONTACTS`.** The organizer's instruction was that
 *     reps *"are not supposed to just add everyone — think data privacy"*, and
 *     a number is how that becomes a rule rather than a hope. The screen says
 *     the same thing in words, because a refusal at the sixth person teaches it
 *     too late.
 *   - **The organizers are told**, every time, with a link to the screen where
 *     it can be undone. Told, not asked: a request queue would put them back in
 *     the 9pm phone call. Mail failure is not an error here — the access has
 *     been granted either way, and refusing afterwards would be a lie.
 *   - **Nobody can remove themselves**, and the last contact cannot be removed,
 *     so a dojo cannot lock itself out of its own roster.
 */
export async function addDojoContact(
  name: unknown,
  emailInput: unknown
): Promise<PortalResult<{ contacts: DojoContact[] }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const root = tournamentRef(year);

  const snap = await root.collection("dojos").doc(dojoId).get();
  if (!snap.exists) return { ok: false, error: "That dojo is no longer on file." };
  const dojo = { id: snap.id, ...snap.data() } as Dojo;
  const existing = dojo.contacts ?? [];

  const problem = contactProblem({ name, email: emailInput }, existing);
  if (problem) return { ok: false, error: problem };

  const added: DojoContact = {
    name: String(name).trim(),
    email: normalizeEmail(emailInput),
    // Never primary. Which contact is the club's principal one is an
    // organizer's record of the club, not something a co-lead invitation
    // should reassign.
    primary: false,
  };
  const contacts = [...existing, added];
  const now = new Date().toISOString();

  try {
    await root.collection("dojos").doc(dojoId).set({ contacts, updatedAt: now }, { merge: true });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "dojo.contact.added",
    target: `dojos/${dojoId}`,
    note: `${actorLabel(contactName, email)} gave roster access to ${added.name} <${added.email}>. ${contacts.length} contact(s).`,
  });

  /**
   * Confirmed by an organizer: `organiser@example.org`, which is what
   * `settings.contactEmail` already holds — so this reads configuration and
   * falls back to the same address every other flow in the app falls back to
   * (`dojo-admin.ts`, `registrant-auth.ts`).
   *
   * The fallback is the point rather than a formality. Without it a year whose
   * settings had not been filled in yet would grant a co-lead access and tell
   * nobody, which is the one thing this notification exists to prevent — and it
   * would fail silently, at the moment somebody is being given a list of names,
   * ages and minors.
   */
  const settings = await getSettings(year);
  await sendMail({
    to: settings?.contactEmail ?? "organiser@example.org",
    content: dojoContactAdded({
      year,
      dojoName: dojo.name,
      addedName: added.name,
      addedEmail: added.email,
      byName: contactName,
      byEmail: email,
      totalContacts: contacts.length,
      dojosUrl: await absoluteUrl("/admin/dojos"),
    }),
    flow: "dojo-contact-added",
    relatedDoc: `dojos/${dojoId}`,
    year,
  });

  return { ok: true, value: { contacts } };
}

export async function removeDojoContact(
  emailInput: unknown
): Promise<PortalResult<{ contacts: DojoContact[] }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const root = tournamentRef(year);

  const snap = await root.collection("dojos").doc(dojoId).get();
  if (!snap.exists) return { ok: false, error: "That dojo is no longer on file." };
  const dojo = { id: snap.id, ...snap.data() } as Dojo;
  const existing = dojo.contacts ?? [];

  const problem = removalProblem(emailInput, email, existing);
  if (problem) return { ok: false, error: problem };

  const target = normalizeEmail(emailInput);
  const contacts = existing.filter((c) => normalizeEmail(c.email) !== target);
  const now = new Date().toISOString();

  try {
    await root.collection("dojos").doc(dojoId).set({ contacts, updatedAt: now }, { merge: true });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "dojo.contact.removed",
    target: `dojos/${dojoId}`,
    note: `${actorLabel(contactName, email)} removed roster access from ${target}. ${contacts.length} contact(s).`,
  });

  return { ok: true, value: { contacts } };
}
