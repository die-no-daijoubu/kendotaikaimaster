"use server";

import { revalidatePath } from "next/cache";

import { redactRegistration } from "@/lib/redaction-admin";
import { recordPaperWaiver } from "@/lib/registration-waiver";
import { sendInvoice } from "@/lib/registration-admin";
import {
  reinstateRegistration,
  updateRegistrationAsOrganizer,
  withdrawRegistration,
} from "@/lib/registration-desk";
import { assignRegistrationToTeam } from "@/lib/teams";

/**
 * The desk's four actions.
 *
 * None of them guards here. Every one re-checks `requireAdmin()` inside the
 * library function it calls, because a Server Function is a public POST endpoint
 * routed to whatever path it was declared on — "the desk page already checked"
 * is an assumption about the caller, and the caller is whoever sent the request.
 *
 * What these *do* own is what has to be re-rendered afterwards, and the list is
 * longer than it looks. A registration is counted on the divisions screen,
 * summed on the registrations table, derived into the shinpan list, and shown on
 * its dojo's roster — so a change here that only revalidated this page would
 * leave four screens quietly stale.
 */
function revalidateEverywhere(registrationId: string) {
  revalidatePath(`/admin/registrations/${registrationId}`);
  revalidatePath("/admin/registrations");
  // Division counts, and whether a division still has enough entrants to run.
  revalidatePath("/admin/divisions");
  // The derived referee list and the schedule's referee-availability check both
  // read participation. See `derivesShinpan`.
  revalidatePath("/admin/shinpan");
  revalidatePath("/admin/schedule");
  revalidatePath("/admin/teams");
  // Withdrawing, or taking somebody off the tournament day, now marks their
  // seat in any bracket already drawn and settles the walkovers it can. Both
  // screens read that. See `withdrawSeatsFromDesk`.
  revalidatePath("/admin/brackets");
  revalidatePath("/admin/matches");
  // The rep's own view of their roster.
  revalidatePath("/dojo/roster");
  // And the registrant's, which is where the email they just got points.
  revalidatePath("/register/manage");
}

export async function saveDeskRegistrationAction(
  registrationId: unknown,
  input: unknown,
  override: unknown
) {
  const result = await updateRegistrationAsOrganizer(registrationId, input, override);
  if (result.ok && typeof registrationId === "string") revalidateEverywhere(registrationId);
  return result;
}

export async function withdrawRegistrationAction(registrationId: unknown, input: unknown) {
  const result = await withdrawRegistration(registrationId, input);
  if (result.ok && typeof registrationId === "string") revalidateEverywhere(registrationId);
  return result;
}

export async function reinstateRegistrationAction(registrationId: unknown, input: unknown) {
  const result = await reinstateRegistration(registrationId, input);
  if (result.ok && typeof registrationId === "string") revalidateEverywhere(registrationId);
  return result;
}

export async function assignTeamAction(registrationId: unknown, input: unknown) {
  const result = await assignRegistrationToTeam(registrationId, input);
  if (result.ok && typeof registrationId === "string") revalidateEverywhere(registrationId);
  return result;
}

/**
 * Ask for what is owed on one of this person's carts.
 *
 * Here as well as on the queue above the table, because the top-up an edit
 * created appears on the desk of the person whose edit created it — the organizer
 * who has just added somebody's Sunday lunch is the one who should be asking for
 * the $18, and making them navigate to a queue to do it is how the ask gets
 * forgotten.
 *
 * Revalidated even on failure: the attempt is recorded either way.
 */
export async function sendDeskInvoiceAction(registrationId: unknown, cartId: unknown) {
  const result = await sendInvoice(cartId);
  if (typeof registrationId === "string") revalidateEverywhere(registrationId);
  revalidatePath("/admin/changelog");
  return result;
}

/**
 * Remove one person's personal data and leave the year standing.
 *
 * Revalidated more widely than the others because redaction changes a *name*,
 * and the name is denormalized onto more surfaces than any other field —
 * rosters, the changelog, the mail log's own screen. `revalidateEverywhere`
 * covers the operational ones; the changelog is added here because this is the
 * only desk action that rewrites entries already in it.
 *
 * The guard is `requireGlobalAdmin()` inside `redactRegistration`, one rung
 * stricter than every other action in this file. See the note there: this is
 * the one thing the desk can do that has no undo.
 */
export async function redactRegistrationAction(registrationId: unknown) {
  const result = await redactRegistration(registrationId);
  if (result.ok && typeof registrationId === "string") {
    revalidateEverywhere(registrationId);
    revalidatePath("/admin/changelog");
    revalidatePath("/admin/dashboard");
  }
  return result;
}

/**
 * Record a paper signature against an entry that has none.
 *
 * The guard is `requireAdmin()` inside `recordPaperWaiver`, and it can never
 * overwrite an existing signature — `needsWaiver` is checked against what is
 * stored, so a replayed request writes nothing.
 *
 * Revalidated onto the dojo's roster as well as the desk: the club's own screen
 * is where "who has not signed" is read, and an organizer taking a form at the
 * door is exactly the event that list is waiting for.
 */
export async function recordPaperWaiverAction(registrationId: unknown, input: unknown) {
  const result = await recordPaperWaiver(registrationId, input);
  if (result.ok && typeof registrationId === "string") {
    revalidatePath(`/admin/registrations/${registrationId}`);
    revalidatePath("/admin/registrations");
    revalidatePath("/admin/changelog");
    revalidatePath("/dojo/roster");
    revalidatePath("/register/manage");
  }
  return result;
}
