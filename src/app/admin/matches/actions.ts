"use server";

import { revalidatePath } from "next/cache";

import {
  clearMatchForfeit,
  clearMatchOverride,
  holdMatch,
  moveMatch,
  overrideMatch,
  refreshPlaceholders,
  releaseMatchToCourt,
  saveMatchScore,
  setMatchState,
} from "@/lib/matches-admin";

/**
 * A result changes the results screen and the printed brackets as well as this
 * one, because the next round's names are derived from it.
 */
function touched() {
  revalidatePath("/admin/matches");
  revalidatePath("/admin/results");
  revalidatePath("/admin/brackets");
  revalidatePath("/print");
  revalidatePath("/score");
}

export async function saveMatchScoreAction(submission: unknown) {
  const result = await saveMatchScore(submission);
  if (result.ok) touched();
  return result;
}

/**
 * Claim or release the sheet.
 *
 * Deliberately does **not** revalidate: this fires every thirty seconds while
 * somebody has a match open, and re-rendering four courts' worth of board on a
 * heartbeat would fight with whoever is typing into it. The other screens pick
 * the claim up when they next load, which is soon enough for a courtesy.
 */
export async function holdMatchAction(matchId: string, release: boolean) {
  return holdMatch(matchId, release);
}

export async function overrideMatchAction(input: unknown) {
  const result = await overrideMatch(input);
  if (result.ok) touched();
  return result;
}

/**
 * Send a match to another court.
 *
 * Revalidates the schedule as well as the usual four: the projection is what
 * answers "when will this be fought", and a move changes it on both courts.
 */
export async function moveMatchAction(input: unknown) {
  const result = await moveMatch(input);
  if (result.ok) {
    touched();
    revalidatePath("/admin/schedule");
  }
  return result;
}

export async function releaseMatchToCourtAction(matchId: string) {
  const result = await releaseMatchToCourt(matchId);
  if (result.ok) {
    touched();
    revalidatePath("/score");
  }
  return result;
}

export async function clearMatchForfeitAction(matchId: string) {
  const result = await clearMatchForfeit(matchId);
  if (result.ok) touched();
  return result;
}

export async function clearMatchOverrideAction(matchId: string) {
  const result = await clearMatchOverride(matchId);
  if (result.ok) touched();
  return result;
}

export async function setMatchStateAction(matchId: string, state: string) {
  const result = await setMatchState(matchId, state);
  if (result.ok) touched();
  return result;
}

export async function refreshPlaceholdersAction() {
  const result = await refreshPlaceholders();
  if (result.ok) touched();
  return result;
}
