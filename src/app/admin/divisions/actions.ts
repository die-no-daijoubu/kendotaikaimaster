"use server";

import { revalidatePath } from "next/cache";

import { getTournamentYear } from "@/lib/config";
import { deleteDivision, reassignEntrants, saveDivision } from "@/lib/mutations";
import { requireAdmin } from "@/lib/roles";
import { getDivisionRoster } from "@/lib/tournament";
import { tournamentRef } from "@/lib/config";
import type { Division } from "@/types";

/**
 * The Divisions screen's writes.
 *
 * `id` is null when creating. It is never derived from the form on the client,
 * because a division's id is what brackets, matches and results reference —
 * the server decides it once, from the name, and freezes it.
 */
export async function saveDivisionAction(id: string | null, division: unknown) {
  const result = await saveDivision(id, division);
  if (result.ok) {
    revalidatePath("/admin/divisions");
    // The dashboard counts divisions, and the public page lists them.
    revalidatePath("/admin");
    revalidatePath("/");
    return { ok: true as const, id: result.value.id };
  }
  return { ok: false as const, problems: result.problems };
}

export async function deleteDivisionAction(id: string) {
  const result = await deleteDivision(id);
  if (result.ok) {
    revalidatePath("/admin/divisions");
    revalidatePath("/admin");
    revalidatePath("/");
    return { ok: true as const };
  }
  return { ok: false as const, problems: result.problems };
}

/**
 * Who is in a division, fetched when the reassignment dialog opens.
 *
 * Deliberately not loaded with the page. Names are needed in exactly one place
 * on this screen, and there is no reason for two hundred of them to cross the
 * wire every time somebody opens Divisions to check a match time.
 */
export async function loadRosterAction(divisionId: string) {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false as const, problems: [guard.error] };

  const year = await getTournamentYear();
  const snap = await tournamentRef(year).collection("divisions").doc(divisionId).get();
  if (!snap.exists) return { ok: false as const, problems: ["That division no longer exists."] };

  const roster = await getDivisionRoster(year, { id: snap.id, ...snap.data() } as Division);
  return { ok: true as const, ...roster };
}

export async function reassignEntrantsAction(fromDivisionId: string, assignments: unknown) {
  const result = await reassignEntrants(fromDivisionId, assignments);
  if (result.ok) {
    revalidatePath("/admin/divisions");
    revalidatePath("/admin");
    return { ok: true as const, moved: result.value.moved };
  }
  return { ok: false as const, problems: result.problems };
}
