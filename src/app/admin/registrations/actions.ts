"use server";

import { revalidatePath } from "next/cache";

import { recordRefund, resolveFlag, sendInvoice } from "@/lib/registration-admin";

export async function resolveFlagAction(registrationId: unknown, flagId: unknown) {
  const result = await resolveFlag(registrationId, flagId);
  if (result.ok) {
    revalidatePath("/admin/registrations");
    // The rep who raised it sees it disappear from their roster.
    revalidatePath("/dojo/roster");
  }
  return result;
}

export async function recordRefundAction(cartId: unknown, index: unknown, note: unknown) {
  const result = await recordRefund(cartId, index, note);
  if (result.ok) revalidatePath("/admin/registrations");
  return result;
}

/**
 * Ask for money that is owed.
 *
 * Revalidated even when the send failed: the *asking* is recorded either way, so
 * the queue has to redraw to show the attempt and its failure rather than
 * offering an unchanged button that looks like it did nothing.
 */
export async function sendInvoiceAction(cartId: unknown) {
  const result = await sendInvoice(cartId);
  revalidatePath("/admin/registrations");
  if (typeof cartId === "string") revalidatePath("/admin/changelog");
  return result;
}
