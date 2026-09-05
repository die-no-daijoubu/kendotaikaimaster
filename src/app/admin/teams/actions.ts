"use server";

import { revalidatePath } from "next/cache";

import { saveTeams } from "@/lib/teams";

/** The whole board, plus the stamps it was opened with — see `lib/teams.ts`. */
export async function saveTeamsAction(board: unknown) {
  const result = await saveTeams(board);
  if (result.ok) {
    revalidatePath("/admin/teams");
    // Division counts show teams alongside entrants, and the registrations
    // table reads the mirrored teamId.
    revalidatePath("/admin/divisions");
    revalidatePath("/admin/registrations");
  }
  return result;
}
