"use server";

import { revalidatePath } from "next/cache";

import { holdMatch, saveMatchScore, setMatchState, setTeamLineup } from "@/lib/matches-admin";

/**
 * Deliberately a short list.
 *
 * A court table can record what happened and say which match is on — both are
 * observations made at the court. Somebody not appearing is now one of the
 * things it records: a no-show is a forfeit, and a forfeit is a mark on a bout
 * so it arrives through `scoreMatchAction` with
 * everything else rather than through a door of its own.
 *
 * It cannot declare a winner, undo a withdrawal made at the desk, regenerate a
 * bracket or touch results; those need an organizer, and the guards for them
 * live in `lib/matches-admin.ts`, not here.
 *
 * `scoreMatchAction` passes the **court** through, and that is not decoration:
 * a live match may only be saved from its own court board. See `saveMatchScore`.
 */

function touched(court: string) {
  revalidatePath(`/score/${court}`);
  revalidatePath("/admin/matches");
  revalidatePath("/admin/results");
}

/**
 * Name who fights each position.
 *
 * A court-table action rather than an organizer's, because the transcription
 * happens beside the paper sheet the table is already holding, and because 39
 * teams × 5 names typed centrally at lunch is work that does not get done.
 *
 * Never required. An empty assignment clears the lineup and every screen reads
 * bare positions when there is none.
 */
export async function setTeamLineupAction(court: string, input: unknown) {
  const result = await setTeamLineup(input);
  if (result.ok) touched(court);
  return result;
}

export async function scoreMatchAction(court: string, submission: unknown) {
  const result = await saveMatchScore(submission, court);
  if (result.ok) touched(court);
  return result;
}

/** Claim or release the sheet. No revalidation — see the admin action. */
export async function holdMatchAction(matchId: string, release: boolean) {
  return holdMatch(matchId, release);
}

export async function callMatchOnAction(court: string, matchId: string, state: string) {
  const result = await setMatchState(matchId, state);
  if (result.ok) touched(court);
  return result;
}
