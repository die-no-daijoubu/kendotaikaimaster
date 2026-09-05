"use server";

import { revalidatePath } from "next/cache";

import { saveCourts, saveDivisionRules, saveSchedule } from "@/lib/mutations";

/**
 * The grid's one write.
 *
 * The projected times are not saved and never will be — they are derived on
 * every render from what the courts have actually done. What is stored is the
 * order of the day and the two numbers the estimate uses.
 */
/**
 * Change a division's shape or match times without leaving the grid.
 *
 * Revalidates the divisions screen too: it is the same fact, and the two
 * screens showing different answers for a minute is exactly the confusion the
 * single-source rule exists to prevent.
 */
export async function saveDivisionRulesAction(id: string, rules: unknown) {
  const result = await saveDivisionRules(id, rules);
  if (result.ok) {
    revalidatePath("/admin/schedule");
    revalidatePath("/admin/divisions");
    revalidatePath("/admin/brackets");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}

export async function saveScheduleAction(schedule: unknown) {
  const result = await saveSchedule(schedule);
  if (result.ok) {
    revalidatePath("/admin/schedule");
    revalidatePath("/print/schedule");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}

/** Which courts exist this year — moved here from Configuration. */
export async function saveCourtsAction(courts: unknown) {
  const result = await saveCourts(courts);
  if (result.ok) {
    revalidatePath("/admin/schedule");
    revalidatePath("/admin/config");
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/shinpan");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}
