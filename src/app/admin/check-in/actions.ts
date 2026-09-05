"use server";

import { revalidatePath } from "next/cache";

import { recordCheckIn, saveCheckInConfig } from "@/lib/check-in-admin";
import { getTournamentYear } from "@/lib/config";
import { issueDoorPass, revokeDoorPass } from "@/lib/door-admin";

/**
 * The organizer's half of check-in.
 *
 * Every one of these re-derives the year and re-checks the caller inside
 * `lib/*-admin.ts` — a Server Function is a public POST endpoint routed to
 * whatever path it was declared on, so nothing here may assume it was reached
 * from this screen.
 *
 * **`recordCheckInAction` deliberately does not revalidate.** The board folds
 * the record it gets back with `applyCheckIn`, the same pure function the
 * server used, and sending the whole list down again after each of two hundred
 * ticks is exactly what venue wifi cannot carry. The config and pass actions
 * do revalidate: they are rare, and they change what every door shows.
 */

export async function recordCheckInAction(input: unknown) {
  return recordCheckIn(await getTournamentYear(), input);
}

export async function saveCheckInConfigAction(input: unknown) {
  const year = await getTournamentYear();
  const result = await saveCheckInConfig(year, input);
  if (result.ok) revalidatePath("/admin/check-in");
  return result;
}

export async function issueDoorPassAction(input: unknown) {
  const year = await getTournamentYear();
  const result = await issueDoorPass(year, input);
  if (result.ok) revalidatePath("/admin/check-in");
  return result;
}

export async function revokeDoorPassAction(input: unknown) {
  const year = await getTournamentYear();
  const result = await revokeDoorPass(year, input);
  if (result.ok) revalidatePath("/admin/check-in");
  return result;
}
