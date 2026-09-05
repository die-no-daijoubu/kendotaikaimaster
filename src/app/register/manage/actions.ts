"use server";

import { revalidatePath } from "next/cache";

import { getTournamentYear } from "@/lib/config";
import { getRegistration } from "@/lib/registration";
import { updateRegistration, type EditResult } from "@/lib/registration-edit";
import { requireRegistrant } from "@/lib/roles";

/**
 * Saving a change to an existing registration.
 *
 * Ownership is re-checked here rather than inherited from the page that
 * rendered the form. A Server Function is a public POST endpoint routed to
 * whatever path it was declared on, so "the edit page already checked" is not a
 * check — it is an assumption about the caller, and the caller is whoever sent
 * the request.
 */
export async function saveRegistrationAction(
  registrationId: unknown,
  input: unknown
): Promise<EditResult> {
  const guard = await requireRegistrant();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  if (typeof registrationId !== "string" || !registrationId) {
    return { ok: false, problems: ["Missing registration"] };
  }

  const year = await getTournamentYear();
  const registration = await getRegistration(year, registrationId);
  if (!registration) {
    return { ok: false, problems: ["That registration could not be found."] };
  }

  const isOwner = registration.registrantUid === guard.session.uid;
  const isOrganizer = Boolean(guard.session.staff);
  if (!isOwner && !isOrganizer) {
    // Same wording as not-found. Distinguishing them confirms the id exists.
    return { ok: false, problems: ["That registration could not be found."] };
  }

  const result = await updateRegistration(registrationId, input, {
    actorEmail: guard.session.email,
    actorKind: isOwner ? "registrant" : "staff",
  });

  if (result.ok) {
    revalidatePath("/register/manage");
    revalidatePath(`/register/manage/${registrationId}`);
    // Division counts on the admin screens move when somebody changes theirs.
    revalidatePath("/admin/divisions");
  }

  return result;
}
