"use server";

import { revalidatePath } from "next/cache";

import {
  savePaymentFeeRate,
  savePriceItems,
  saveRegistrationWindows,
} from "@/lib/mutations";

/**
 * The Prices screen's two writes.
 *
 * Thin on purpose: the guard, the validation and the audit entry all live in
 * `lib/mutations.ts`, and this file exists only to be the thing a Client
 * Component is allowed to import. Every one of these is a public POST endpoint
 * — Next routes a Server Function to whatever path it was declared on — so
 * none of them may assume the caller is the form.
 */

export async function savePriceItemsAction(items: unknown) {
  const result = await savePriceItems(items);
  if (result.ok) {
    revalidatePath("/admin/pricing");
    // The landing page quotes prices, and the dashboard's setup checklist
    // notices whether a price list exists at all.
    revalidatePath("/");
    revalidatePath("/admin");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}

export async function savePaymentFeeRateAction(rate: unknown) {
  const result = await savePaymentFeeRate(rate);
  if (result.ok) {
    revalidatePath("/admin/pricing");
    // The dashboard reports net takings off this rate.
    revalidatePath("/admin");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}

export async function saveRegistrationWindowsAction(windows: unknown) {
  const result = await saveRegistrationWindows(windows);
  if (result.ok) {
    revalidatePath("/admin/pricing");
    revalidatePath("/admin/config");
    // "Registration opens February 3" is on the landing page.
    revalidatePath("/");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}
