"use server";

import { revalidatePath } from "next/cache";

import { createDojoEntry, type DojoEntryResult } from "@/lib/dojo-portal-writes";
import { requireDojo } from "@/lib/dojo-portal-guard";
import { quoteRegistrationCart, type Quote } from "@/lib/registration";

/**
 * Entering a club's members, and asking what it will cost first.
 *
 * Both re-derive the dojo from the session inside the library, and neither
 * takes a dojo id — the rule the whole portal is built on. What is here is only
 * the routing and the cache invalidation.
 */

/**
 * What this batch would cost. Writes nothing.
 *
 * Guarded with `requireDojo` rather than `requireRegistrant`: a rep is not
 * necessarily a registrant, and asking them to be one would mean a club
 * secretary who is not competing could not see a total. The guard still proves
 * a verified address on a dojo's contact list, which is the same bar every
 * other read in the portal clears.
 *
 * **No window is passed and none may be.** `quoteRegistrationCart`'s dry run is
 * for staff previewing outside a window; a rep gets the window that is open,
 * which is the one their batch will actually be priced against. Passing
 * `undefined` here is the whole of that decision, and `createDojoEntry` takes
 * no window at all.
 */
export async function quoteDojoEntryAction(participants: unknown): Promise<Quote> {
  const guard = await requireDojo();
  if (!guard.ok) return { ok: false, problems: [guard.error] };
  return quoteRegistrationCart(participants);
}

export type SubmitDojoEntryResult =
  | { ok: true; value: DojoEntryResult }
  | { ok: false; error: string };

export async function submitDojoEntryAction(
  participants: unknown
): Promise<SubmitDojoEntryResult> {
  const result = await createDojoEntry(participants);

  if (result.ok) {
    // The roster gains people; the organizer's queue and division counts move
    // with them. A club entering twenty is the largest single change either
    // screen sees.
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/registrations");
    revalidatePath("/admin/divisions");
    revalidatePath("/admin/dojos");
  }

  return result;
}
