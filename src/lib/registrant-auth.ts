import "server-only";

import { z } from "zod";

import { getTournamentYear } from "@/lib/config";
import { adminAuth } from "@/lib/firebase/admin";
import { sendMail, wasHeld } from "@/lib/mail";
import { signInLink } from "@/lib/mail-templates";
import { getSettings } from "@/lib/tournament";
import { absoluteUrl, safeReturnPath } from "@/lib/urls";

/**
 * Email-link sign-in for registrants.
 *
 * Registration is gated on this rather than following it, which looks backwards
 * until you remember what the form ends in. The waiver is a signed legal record
 * and ESIGN attribution means tying the signature to a mailbox somebody has
 * actually proved they control. Collecting the signature first and verifying
 * the address afterwards would produce a waiver attributed to an address that
 * was merely typed — which is the one thing the attribution requirement exists
 * to prevent.
 *
 * The link is **generated** by the Admin SDK and **sent** by Resend. The client
 * SDK's `sendSignInLinkToEmail` would do both, but it sends from Firebase's own
 * infrastructure with Firebase's own wording, and this is the first message a
 * competitor ever receives from the tournament. It should look like the
 * tournament, come from `example.org`, and land in the same mailbox thread
 * as their confirmation. It also means every attempt lands in `mailLog`, which
 * is how "she says she never got the link" gets answered in March.
 */

const emailSchema = z.email("That is not an email address");

export type LinkRequest =
  | { ok: true; sent: boolean; /** Dev only, when no mail provider is configured. */ devLink?: string }
  | { ok: false; error: string };

/**
 * One link per address per minute.
 *
 * In-memory, so it is per-instance and resets on deploy — genuinely a courtesy
 * check rather than a security control, and worth being honest about. What it
 * actually protects is the Resend free tier's 100-a-day ceiling against a
 * double-clicked button or an impatient registrant, both of which are far more
 * likely than an attack. Anyone determined to burn the quota can, and the real
 * defence there is the daily cap alarm, not this.
 */
const THROTTLE_MS = 60_000;

declare global {
  var __taikaiSignInThrottle: Map<string, number> | undefined;
}

function throttled(email: string): boolean {
  const seen = (globalThis.__taikaiSignInThrottle ??= new Map());
  const now = Date.now();

  // Opportunistic sweep. The map is keyed by address and would otherwise grow
  // for the life of the instance.
  if (seen.size > 500) {
    for (const [key, at] of seen) if (now - at > THROTTLE_MS) seen.delete(key);
  }

  const last = seen.get(email);
  if (last != null && now - last < THROTTLE_MS) return true;
  seen.set(email, now);
  return false;
}

/**
 * Mail somebody a link that signs them in.
 *
 * Note what this never reports: whether the address already has an account.
 * Firebase creates the user on first use of the link, so there is nothing to
 * disclose and no branch that could disclose it — a registrant and a stranger
 * get identical responses. That is not a deliberate hardening measure so much
 * as a property worth not accidentally throwing away later by adding a helpful
 * "we don't have you on file" message.
 */
export async function sendRegistrantSignInLink(
  rawEmail: unknown,
  returnPath?: string
): Promise<LinkRequest> {
  const parsed = emailSchema.safeParse(
    typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : rawEmail
  );
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  const email = parsed.data;
  if (throttled(email)) {
    return {
      ok: false,
      error: "A link has just been sent to that address. Check your inbox, or try again in a minute.",
    };
  }

  const year = await getTournamentYear();
  const settings = await getSettings(year);

  // Where Firebase sends them after the code is validated. The `from` rides
  // along so somebody who clicked "register" and got bounced to sign-in lands
  // back on the form rather than on a generic page.
  const from = safeReturnPath(returnPath, "/register");
  const continueUrl = await absoluteUrl(
    `/register/sign-in/continue?from=${encodeURIComponent(from)}`
  );

  let link: string;
  try {
    link = await adminAuth().generateSignInWithEmailLink(email, {
      url: continueUrl,
      // Without this the link resolves on Firebase's own page and never reaches
      // the app, so the session cookie is never minted.
      handleCodeInApp: true,
    });
  } catch (err) {
    // The overwhelmingly likely cause is that the continue URL's domain is not
    // on the Auth authorized-domains list, and the raw message says so. Naming
    // it here saves the deploy cycle it otherwise costs.
    console.error("[auth] generateSignInWithEmailLink failed:", err);
    return {
      ok: false,
      error: "The sign-in link could not be created. The organizers have been notified.",
    };
  }

  const result = await sendMail({
    to: email,
    content: signInLink({
      year,
      url: link,
      contactEmail: settings?.contactEmail ?? "organiser@example.org",
    }),
    flow: "registrant-sign-in",
    year,
    // No bcc. Every other flow copies the organizers; this one carries a
    // credential in the body, and a shared mailbox holding live sign-in links
    // for two hundred people is a standing key to all of their registrations.
  });

  if (result.sent) return { ok: true, sent: true };

  /**
   * Mail is paused on purpose. The address is not told a lie either way — it is
   * told the same thing a real send is told, because saying "we could not send
   * it" would have somebody retrying a switch an organizer threw deliberately.
   * The link is in the mail log with its body; see `mail:log`.
   */
  if (wasHeld(result)) return { ok: true, sent: true };

  // Local development has no Resend key and must still be able to complete a
  // registration end to end. The link is surfaced rather than mailed — and only
  // when there is no mail provider at all, never as a fallback for a send that
  // genuinely failed in production.
  if (!result.configured && process.env.NODE_ENV !== "production") {
    return { ok: true, sent: false, devLink: link };
  }

  return {
    ok: false,
    error: "The link could not be sent. Please try again, or write to the organizers.",
  };
}
