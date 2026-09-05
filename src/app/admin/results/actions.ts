"use server";

import { revalidatePath } from "next/cache";

import { saveResults, setResultsPublished } from "@/lib/results-admin";

export async function saveResultsAction(input: unknown) {
  const result = await saveResults(input);
  if (result.ok) {
    revalidatePath("/admin/results");
    revalidatePath("/admin/settings");
    revalidatePath("/print");
  }
  return result;
}

export async function setResultsPublishedAction(published: boolean) {
  const result = await setResultsPublished(published);
  if (result.ok) {
    revalidatePath("/admin/results");
    revalidatePath("/admin/settings");
    revalidatePath("/");
  }
  return result;
}
