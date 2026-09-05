"use server";

import { revalidatePath } from "next/cache";

import { applySetup, saveSetupDraft } from "@/lib/setup/store";

/**
 * Setup's two writes.
 *
 * Deliberately two, and only one of them validates. Keeping a half-finished
 * interview is not the same act as publishing a tournament: a draft is allowed
 * to be incomplete, and refusing to save one because step five is blank would
 * lose an afternoon's answers to a browser tab closing.
 */

/** Keep what has been answered so far. Safe to call on every step change. */
export async function saveDraftAction(draft: unknown) {
  return saveSetupDraft(draft);
}

/**
 * Write the tournament.
 *
 * Revalidates broadly because this changes almost everything a page reads —
 * the dates and venue on the landing page, the division list, the price table,
 * the dashboard's setup checklist.
 */
export async function applySetupAction(draft: unknown) {
  const result = await applySetup(draft);
  if (!result.ok) return result;

  for (const path of ["/", "/divisions", "/admin", "/admin/setup", "/admin/config", "/admin/pricing", "/admin/divisions"]) {
    revalidatePath(path);
  }
  return result;
}
