"use server";

import { recordCheckIn } from "@/lib/check-in-admin";
import { getTournamentYear } from "@/lib/config";

/**
 * The volunteer's one write.
 *
 * Its own file rather than importing the organizer's, so that a Server Function
 * declared under `/admin` is never routed as a POST to `/door` or the reverse —
 * they are separate endpoints with separate matchers. What they share is the
 * thing that matters: `recordCheckIn`, which re-derives the year and re-checks
 * the caller with `requireDoorAccess`. A pass that does not cover this door is
 * refused here exactly as it is there.
 *
 * No `revalidatePath`. See `components/check-in-board.tsx` — the board folds
 * the returned record locally, because the whole point of this screen is that
 * it works on wifi that cannot carry a page payload two hundred times.
 */
export async function recordCheckInAtDoorAction(input: unknown) {
  return recordCheckIn(await getTournamentYear(), input);
}
