/**
 * Raising an issue with an entry.
 *
 * Split out of `dojo-portal-writes.ts`, which had grown past the point where
 * it could be read or edited cheaply. `index.ts` next door is a barrel, so
 * every importer is unchanged.
 */


import { recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { actorLabel } from "@/lib/dojo-access";
import { ownedRegistration, requireDojoWrite, type PortalResult } from "@/lib/dojo-portal-guard";
import { sendMail } from "@/lib/mail";
import { flagRaised } from "@/lib/mail-templates";
import { getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";
import type { Dojo, RegistrationFlag } from "@/types";
import { FieldValue } from "firebase-admin/firestore";

export type FlagKind = RegistrationFlag["kind"];

const FLAG_KINDS: FlagKind[] = ["should-be-on-team", "wrong-division", "not-attending", "other"];

/**
 * The words a rep chose from, for the mail that tells the organizers.
 *
 * Kept beside `FLAG_KINDS` rather than imported from the row component: this is
 * server code and that is a client one, and a subject line reading
 * "wrong-division" would be the stored id leaking into a sentence.
 */
const FLAG_LABELS: Record<string, string> = {
  "should-be-on-team": "Should be on a team but isn't",
  "wrong-division": "In the wrong division",
  "not-attending": "No longer coming",
  other: "Something else",
};

/**
 * Raise an issue against one of the dojo's own entrants.
 *
 * A flag, not an edit. The common failure this exists for — somebody entered in
 * an individual division who should have been on a team — changes what they
 * compete in and possibly what they owe, so a rep reports it and an organizer
 * acts on it. Letting the portal make the change directly would put a pricing
 * decision in the hands of someone who cannot see the price.
 */
export async function raiseFlag(
  registrationId: unknown,
  kind: unknown,
  message: unknown
): Promise<PortalResult<{ flag: RegistrationFlag }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;

  if (typeof kind !== "string" || !FLAG_KINDS.includes(kind as FlagKind)) {
    return { ok: false, error: "Choose what kind of issue this is." };
  }
  const text = typeof message === "string" ? message.trim() : "";
  if (!text) return { ok: false, error: "Say what the problem is." };

  const owned = await ownedRegistration(year, dojoId, registrationId);
  if (!owned.ok) return owned;

  const flag: RegistrationFlag = {
    id: crypto.randomUUID(),
    kind: kind as FlagKind,
    message: text.slice(0, 500),
    // Was `dojo:{id}` — a club, because that was all a shared link could
    // attribute. Now it is the person, in the same shape an organizer's own
    // flag already used (`mutations.ts` writes `auth.email`).
    raisedBy: email,
    raisedByName: contactName,
    raisedAt: new Date().toISOString(),
  };

  try {
    await tournamentRef(year)
      .collection("registrations")
      .doc(owned.value.id)
      .update({
        // Appended, so two reps raising issues at once do not overwrite each
        // other — a read-modify-write here would lose one of them.
        flags: FieldValue.arrayUnion(flag),
        updatedAt: flag.raisedAt,
      });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "registration.flagged",
    target: `registrations/${owned.value.id}`,
    note: `${actorLabel(contactName, email)} (${dojoId}) — ${kind}: ${flag.message}`,
  });

  /**
   * Tell the organizers.
   *
   * Reporting an issue is the one thing a rep can *ask of the organizers* from
   * this portal, and it arrived nowhere: the flag was written and an audit entry
   * recorded, and the only way to learn of it was to open `/admin/registrations`
   * and notice a number. A club that reports a wrong division in February and
   * hears nothing has been handed a suggestion box with no back to it.
   *
   * After the write and never blocking it, like every other send in this file. A
   * rep who has reported something has reported it; an email that cannot leave
   * must not turn that into an error on their screen.
   */
  const settings = await getSettings(year);
  const dojoDoc = (await tournamentRef(year).collection("dojos").doc(dojoId).get()).data() as
    | Dojo
    | undefined;
  await sendMail({
    to: settings?.contactEmail ?? "organiser@example.org",
    content: flagRaised({
      year,
      dojoName: dojoDoc?.name ?? dojoId,
      participantName: `${owned.value.firstName} ${owned.value.lastName}`.trim() || "(no name)",
      kind: FLAG_LABELS[flag.kind] ?? flag.kind,
      message: flag.message,
      byName: contactName,
      byEmail: email,
      // Straight to the queue that clears it. A link to a list to search is a
      // second job for somebody who has already been interrupted.
      queueUrl: await absoluteUrl("/admin/registrations"),
    }),
    flow: "dojo-flag-raised",
    relatedDoc: `registrations/${owned.value.id}`,
    year,
  });

  return { ok: true, value: { flag } };
}
