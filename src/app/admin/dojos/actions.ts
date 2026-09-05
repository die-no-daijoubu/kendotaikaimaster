"use server";

import { revalidatePath } from "next/cache";

import {
  dismissSuggestedContact,
  issueDojoRosterLink,
  promoteSuggestedContact,
  saveDojos,
} from "@/lib/dojo-admin";

/**
 * Thin on purpose. The guard, the validation and the audit entry live in
 * `lib/dojo-admin.ts`; this file exists only to be the thing a Client
 * Component is allowed to import.
 */

export async function saveDojosAction(dojos: unknown, removedDojoIds: unknown = []) {
  const result = await saveDojos(dojos, removedDojoIds);
  if (result.ok) {
    revalidatePath("/admin/dojos");
    // The registration form's dojo list and the registrations table's labels
    // both read these records.
    revalidatePath("/admin/registrations");
    revalidatePath("/register");
  }
  return result;
}

export async function issueRosterLinkAction(dojoId: unknown, send: unknown) {
  const result = await issueDojoRosterLink(dojoId, { send: send === true });
  if (result.ok) revalidatePath("/admin/dojos");
  return result;
}

export async function promoteSuggestedContactAction(dojoId: unknown, index: unknown) {
  const result = await promoteSuggestedContact(dojoId, index);
  if (result.ok) revalidatePath("/admin/dojos");
  return result;
}

export async function dismissSuggestedContactAction(dojoId: unknown, index: unknown) {
  const result = await dismissSuggestedContact(dojoId, index);
  if (result.ok) revalidatePath("/admin/dojos");
  return result;
}
