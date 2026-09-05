"use server";

import { headers } from "next/headers";

import { getTournamentYear } from "@/lib/config";
import { resolveDojo, type DojoChoice } from "@/lib/dojos";
import { createRegistrationCart, quoteRegistrationCart, type Quote } from "@/lib/registration";
import { sendCartConfirmation } from "@/lib/registration-mail";
import { requireRegistrant } from "@/lib/roles";

/**
 * The registration form's two writes — one of which does not write.
 *
 * Both are guarded, and `requireRegistrant` is the guard rather than
 * `requireSession`: it demands a *verified* email, which is what the waiver's
 * attribution rests on. A Server Function is a public POST endpoint whatever
 * form appears to be calling it, so neither of these may assume it was reached
 * through the page.
 */

/**
 * What this cart would cost. Writes nothing.
 *
 * `asWindowId` is dry run — *price as if that window were open* —
 * and **it is honoured only for a staff session**. That check is here, not in
 * `quoteRegistrationCart`, because this is where every entry to that file is
 * already guarded and a second answer to "who may" is how two answers start
 * disagreeing. A registrant passing one is ignored rather than refused: they
 * cannot tell the difference, and there is nothing to warn them about.
 *
 * It stays a read. `submitRegistrationAction` below takes no window and must
 * not — the price somebody agrees to and the price they are charged both come
 * from the window that is genuinely open.
 */
export async function quoteAction(
  participants: unknown,
  asWindowId?: string
): Promise<Quote> {
  const guard = await requireRegistrant();
  if (!guard.ok) return { ok: false, problems: [guard.error] };
  const asStaff = Boolean(guard.session.staff);
  return quoteRegistrationCart(
    participants,
    asStaff && typeof asWindowId === "string" ? asWindowId : undefined
  );
}

export interface SubmitInput {
  dojo: DojoChoice;
  participants: unknown[];
}

export type SubmitResult =
  | { ok: true; cartId: string; totalCents: number }
  | { ok: false; problems: string[] };

export async function submitRegistrationAction(input: SubmitInput): Promise<SubmitResult> {
  const guard = await requireRegistrant();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const { session } = guard;
  const jar = await headers();

  // The dojo is resolved before anything is priced, because an unlisted one
  // becomes a real document and every participant in this cart needs its id.
  const dojo = await resolveDojo(await getTournamentYear(), input.dojo, {
    suggestedByEmail: session.email,
  });
  if (!dojo.ok) return { ok: false, problems: dojo.problems };

  const participants = (Array.isArray(input.participants) ? input.participants : []).map((p) => ({
    ...(p as Record<string, unknown>),
    // Stamped server-side. The browser chose *which* dojo; it does not get to
    // decide what that resolves to, or to name one that does not exist.
    dojoId: dojo.dojoId,
    ...(dojo.dojoNameRaw ? { dojoNameRaw: dojo.dojoNameRaw } : {}),
  }));

  const result = await createRegistrationCart(participants, {
    registrantUid: session.uid,
    registrantEmail: session.email,
    // Attribution for the waiver. `x-forwarded-for` is a list when there are
    // proxies in front; the first entry is the client.
    ipAddress: (jar.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown",
    userAgent: jar.get("user-agent") ?? "unknown",
  });

  if (!result.ok) return { ok: false, problems: result.problems };

  // A waived cart is settled at creation and never reaches PayPal, so nothing
  // downstream will ever send its receipt. Sent here rather than from the
  // confirmation page, because a page render can repeat and an email cannot be
  // unsent.
  if (result.totalCents === 0) {
    await sendCartConfirmation(await getTournamentYear(), result.cartId);
  }

  return { ok: true, cartId: result.cartId, totalCents: result.totalCents };
}
