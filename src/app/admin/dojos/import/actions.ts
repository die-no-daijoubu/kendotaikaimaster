"use server";

import { revalidatePath } from "next/cache";

import { enterDojoBatchAsOrganizer } from "@/lib/dojo-batch";

/**
 * Enter a club's roster on its behalf.
 *
 * No guard here. `enterDojoBatchAsOrganizer` re-checks `requireAdmin()` and
 * re-reads the club, because a Server Function is a public POST endpoint routed
 * to wherever it was declared — "the admin page already checked" is an
 * assumption about the caller, and the caller is whoever sent the request.
 *
 * The dojo id is passed and *is* trusted from the browser, which is the one
 * place in this feature that is true: an organizer choosing which club a file
 * belongs to is the whole action, and `requireAdmin` is what makes it safe.
 * The rep's own path takes no dojo at all — see `lib/dojo-portal-writes/`.
 */
export async function importDojoRosterAction(dojoId: unknown, payload: unknown) {
  const result = await enterDojoBatchAsOrganizer(dojoId, payload);
  if (result.ok) {
    revalidatePath("/admin/dojos");
    revalidatePath("/admin/registrations");
    revalidatePath("/admin/divisions");
    revalidatePath("/admin/meals");
    // The club's own screen now holds these people.
    revalidatePath("/dojo/roster");
  }
  return result;
}
