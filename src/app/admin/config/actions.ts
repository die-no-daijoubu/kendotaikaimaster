"use server";

import { revalidatePath } from "next/cache";

import { saveFeeWaiver, saveOfficials, saveSettings } from "@/lib/mutations";

/**
 * Configuration's writes.
 *
 * Split into three because they are three independent decisions made at
 * different times by different people — the dates come from the venue, the
 * waiver from the committee, the guest list from whoever is inviting. One
 * "Save configuration" button would make each of them wait for the others to
 * be right.
 */

/** Dates, venues, doors-open times, the age question, courts, publishing. */
export async function saveSettingsAction(settings: unknown) {
  const result = await saveSettings(settings);
  if (result.ok) {
    revalidatePath("/admin/config");
    revalidatePath("/admin/pricing");
    revalidatePath("/admin");
    // The landing page reads the dates and the venue straight off this.
    revalidatePath("/");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}

export async function saveFeeWaiverAction(waiver: unknown) {
  const result = await saveFeeWaiver(waiver);
  if (result.ok) {
    revalidatePath("/admin/config");
    revalidatePath("/admin/pricing");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}

export async function saveOfficialsAction(officials: unknown) {
  const result = await saveOfficials(officials);
  if (result.ok) {
    revalidatePath("/admin/config");
    revalidatePath("/");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}
