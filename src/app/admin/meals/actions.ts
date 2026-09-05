"use server";

import { revalidatePath } from "next/cache";

import { setSenseiOrder, setSenseiTable } from "@/lib/meals-admin";

/**
 * The two writes this screen can make.
 *
 * It re-checks the caller inside `setSenseiTable` — a Server Function is a
 * public POST endpoint routed to whatever path it was declared on, so nothing
 * here may assume it was reached from the meals screen.
 *
 * It **does** revalidate, unlike the check-in board's tick. Moving one person
 * between the sensei table and their dojo changes a total on every card on
 * this page and on the printed sheet, and it happens a handful of times a
 * year rather than two hundred times in a morning — so the honest answer is
 * to re-read rather than to fold it locally and hope the arithmetic agrees.
 */
export async function setSenseiTableAction(input: unknown) {
  const result = await setSenseiTable(input);
  if (result.ok) {
    revalidatePath("/admin/meals");
    revalidatePath("/print/meals");
    revalidatePath("/admin");
  }
  return result;
}

/**
 * Save the arrangement of the sensei table.
 *
 * Re-checked inside `setSenseiOrder` for the same reason as above — a Server
 * Function is a public POST wherever it was declared.
 *
 * It revalidates `/print/meals` as well as this screen, which is the whole
 * point of the field: the arrangement is made here and read off paper by the
 * people laying the table, and a printed sheet in yesterday's order is worse
 * than one in grade order, because it looks deliberate.
 */
export async function setSenseiOrderAction(input: unknown) {
  const result = await setSenseiOrder(input);
  if (result.ok) {
    revalidatePath("/admin/meals");
    revalidatePath("/print/meals");
  }
  return result;
}
