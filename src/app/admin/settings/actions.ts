"use server";

import { revalidatePath } from "next/cache";

import {
  archiveYear,
  createYear,
  savePublishToggles,
  setActiveYear,
} from "@/lib/system-admin";

/**
 * Switching the year repoints every screen in the app, so this revalidates the
 * layout rather than a page: the sidebar itself shows the year.
 */
export async function setActiveYearAction(year: string) {
  const result = await setActiveYear({ year });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function createYearAction(input: unknown) {
  const result = await createYear(input);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function savePublishTogglesAction(input: unknown) {
  const result = await savePublishToggles(input);
  if (result.ok) {
    revalidatePath("/admin/settings");
    revalidatePath("/");
  }
  return result;
}

export async function archiveYearAction(year: string, note?: string) {
  const result = await archiveYear({ year, ...(note ? { note } : {}) });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
