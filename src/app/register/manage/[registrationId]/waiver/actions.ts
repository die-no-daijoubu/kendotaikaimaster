"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { getTournamentYear } from "@/lib/config";
import { signWaiver, type SignResult } from "@/lib/registration-waiver";

/**
 * Signing an entry that was left unsigned.
 *
 * Every check is inside `signWaiver` — who is asking, whose entry it is,
 * whether it is still unsigned, and whether the typed name is the right name.
 * None of them is inherited from the page that rendered the form, because a
 * Server Function is a public POST endpoint routed to wherever it was declared.
 *
 * What is here and cannot be there is the request itself: the IP and the user
 * agent that go into the record. `x-forwarded-for` is a list when there are
 * proxies in front, and the first entry is the client — the same reading
 * `submitRegistrationAction` does, because two answers to "what is this
 * person's address" is two different things being written into two waivers.
 */
export async function signWaiverAction(
  registrationId: unknown,
  input: unknown
): Promise<SignResult> {
  const jar = await headers();
  const year = await getTournamentYear();

  const result = await signWaiver(year, registrationId, input, {
    ipAddress: (jar.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown",
    userAgent: jar.get("user-agent") ?? "unknown",
  });

  if (result.ok) {
    revalidatePath("/register/manage");
    if (typeof registrationId === "string") {
      revalidatePath(`/register/manage/${registrationId}`);
    }
    // The rep's roster counts who is still outstanding.
    revalidatePath("/dojo/roster");
  }

  return result;
}
