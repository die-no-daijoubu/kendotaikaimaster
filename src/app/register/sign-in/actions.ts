"use server";

import { sendRegistrantSignInLink } from "@/lib/registrant-auth";

/**
 * The sign-in screen's only write.
 *
 * Unguarded on purpose — this *is* the front door, and there is no session yet
 * to check. The throttle and the email validation in `registrant-auth.ts` are
 * what stand in for a guard, and they have to, because a Server Function is a
 * public POST endpoint whatever form appears to be calling it.
 */
export async function requestSignInLinkAction(email: unknown, from?: string) {
  return sendRegistrantSignInLink(email, typeof from === "string" ? from : undefined);
}
