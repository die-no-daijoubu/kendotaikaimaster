"use server";

import { revalidatePath } from "next/cache";

import { saveShinpanMinRankValue } from "@/lib/mutations";
import { saveShinpan } from "@/lib/shinpan-admin";

export async function saveShinpanAction(shinpan: unknown) {
  const result = await saveShinpan(shinpan);
  if (result.ok) {
    revalidatePath("/admin/shinpan");
    // The printed program lists shinpan by court, and the dashboard counts how
    // many courts are still short.
    revalidatePath("/print");
    revalidatePath("/admin");
  }
  return result;
}

/** The rank bar the shinpan list is derived from — moved here from Configuration. */
export async function saveShinpanMinRankValueAction(value: number | null) {
  const result = await saveShinpanMinRankValue(value);
  if (result.ok) {
    revalidatePath("/admin/shinpan");
    revalidatePath("/admin/config");
    revalidatePath("/admin/schedule");
    revalidatePath("/print");
    revalidatePath("/admin");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}
