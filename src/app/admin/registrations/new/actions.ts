"use server";

import { revalidatePath } from "next/cache";

import { getTournamentYear } from "@/lib/config";
import { resolveDojo, type DojoChoice } from "@/lib/dojos";
import {
  createDoorRegistration,
  quoteDoorRegistration,
  type DoorQuote,
  type DoorResult,
} from "@/lib/registration-door";
import { requireAdmin } from "@/lib/roles";

/**
 * The door's two actions — one of which does not write.
 *
 * Both re-check `requireAdmin()` inside the library function they call. A Server
 * Function is a public POST endpoint routed to whatever path it was declared on,
 * so the page having checked is an assumption about the caller.
 */

export async function quoteDoorAction(input: unknown): Promise<DoorQuote> {
  return quoteDoorRegistration(input);
}

export interface DoorSubmitInput {
  dojo: DojoChoice;
  participant: Record<string, unknown>;
}

/**
 * Take the entry.
 *
 * The dojo is resolved before anything is priced, for the same reason the public
 * form does it: an unlisted club becomes a real document and the registration
 * needs its id. A walk-up from a dojo nobody has heard of is a normal Saturday,
 * and making an organizer leave the queue to create it first is how the queue
 * becomes a paper list nobody transcribes.
 *
 * The browser chooses *which* dojo; it never says what that resolves to.
 */
export async function createDoorAction(input: DoorSubmitInput): Promise<DoorResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const year = await getTournamentYear();
  const dojo = await resolveDojo(year, input.dojo, { suggestedByEmail: guard.session.email });
  if (!dojo.ok) return { ok: false, problems: dojo.problems };

  const result = await createDoorRegistration({
    ...input.participant,
    dojoId: dojo.dojoId,
    ...(dojo.dojoNameRaw ? { dojoNameRaw: dojo.dojoNameRaw } : {}),
  });

  if (result.ok) {
    revalidatePath("/admin/registrations");
    revalidatePath("/admin/divisions");
    revalidatePath("/admin/dojos");
    // A walk-up at or above the rank bar joins the derived shinpan list, and the
    // schedule's referee count with them.
    revalidatePath("/admin/shinpan");
    revalidatePath("/admin/schedule");
    revalidatePath("/admin/changelog");
  }

  return result;
}
