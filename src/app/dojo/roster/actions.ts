"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import {
  addDojoContact,
  confirmRoster,
  createDojoTeam,
  deleteDojoTeam,
  drawDojoTeams,
  raiseFlag,
  removeDojoContact,
  renameDojoTeam,
  setDojoTeamOrder,
  setTeamChoice,
  setTeamCount,
} from "@/lib/dojo-portal-writes";
import {
  DOJO_CHOICE_COOKIE,
  DOJO_CHOICE_COOKIE_OPTIONS,
  getDojoAccess,
} from "@/lib/dojo-session";

/**
 * The portal's writes.
 *
 * None of them takes a dojo id. Every one re-derives it from the session inside
 * `lib/dojo-portal.ts`, which is what stops one dojo reaching another's roster —
 * a Server Function is a public POST endpoint, and a `dojoId` parameter here
 * would be a parameter an attacker chooses.
 *
 * `chooseDojoAction` looks like the exception and is not: it writes a
 * *preference*, and the value is resolved against the dojos the signed-in
 * address already grants every time it is read. Setting it to somebody else's
 * dojo selects nothing.
 */

export async function confirmRosterAction(note: unknown) {
  const result = await confirmRoster(note);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/dojos");
  }
  return result;
}

export async function raiseFlagAction(registrationId: unknown, kind: unknown, message: unknown) {
  const result = await raiseFlag(registrationId, kind, message);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    // The flag count on the registrations table is how an organizer finds it.
    revalidatePath("/admin/registrations");
  }
  return result;
}

/**
 * How many teams this dojo is entering in one division.
 *
 * Revalidates `/admin/teams` alongside the portal for the same reason
 * `setTeamChoiceAction` does: this is the number the organizers draw a bracket
 * from, so a board an organizer already has open must not keep showing the old
 * one.
 */
/**
 * The fighting order for one of this dojo's own teams.
 *
 * Revalidates the portal only. This writes the same `TeamMember.position` a
 * court table writes on the day, but nothing on the organizers' boards is
 * *derived* from it — the bracket comes from team counts — so there is no admin
 * screen holding a stale copy to refresh.
 */
export async function setDojoTeamOrderAction(teamId: unknown, assignments: unknown) {
  const result = await setDojoTeamOrder(teamId, assignments);
  if (result.ok) revalidatePath("/dojo/roster");
  return result;
}

export async function setTeamCountAction(divisionId: unknown, count: unknown) {
  const result = await setTeamCount(divisionId, count);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/teams");
  }
  return result;
}

export async function setTeamChoiceAction(registrationId: unknown, choice: unknown) {
  const result = await setTeamChoice(registrationId, choice);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    // Both halves of the team board read this: the open-team pool is built from
    // `teamPreference`, and the teams themselves from what this may now write.
    revalidatePath("/admin/teams");
  }
  return result;
}

/**
 * The four team-building writes.
 *
 * Same shape as the rest: no dojo id, no team the session does not own. Each one
 * revalidates `/admin/teams` as well, because a rep making a team is a team an
 * organizer's board has to be showing before they next press Save — and if they
 * already have it open, drift check refuses that save rather than
 * deleting what the rep just did.
 */
export async function createTeamAction(divisionId: unknown, name: unknown) {
  const result = await createDojoTeam(divisionId, name);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/teams");
  }
  return result;
}

export async function renameTeamAction(teamId: unknown, name: unknown) {
  const result = await renameDojoTeam(teamId, name);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/teams");
  }
  return result;
}

export async function deleteTeamAction(teamId: unknown) {
  const result = await deleteDojoTeam(teamId);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/teams");
  }
  return result;
}

export async function drawTeamsAction(divisionId: unknown) {
  const result = await drawDojoTeams(divisionId);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/teams");
  }
  return result;
}

export async function addContactAction(name: unknown, email: unknown) {
  const result = await addDojoContact(name, email);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/dojos");
  }
  return result;
}

export async function removeContactAction(email: unknown) {
  const result = await removeDojoContact(email);
  if (result.ok) {
    revalidatePath("/dojo/roster");
    revalidatePath("/admin/dojos");
  }
  return result;
}

/**
 * Switch which dojo a contact listed on two of them is looking at.
 *
 * Refuses a dojo this address does not already have access to — not because the
 * cookie would grant anything (it would not; every read re-resolves it), but so
 * that a wrong value is reported here rather than silently ignored later.
 */
export async function chooseDojoAction(dojoId: unknown) {
  const access = await getDojoAccess();
  if (!access) return { ok: false as const, error: "You are not signed in." };

  const found = access.dojos.find((d) => d.dojoId === dojoId);
  if (!found) return { ok: false as const, error: "You do not have access to that dojo." };

  const jar = await cookies();
  jar.set(DOJO_CHOICE_COOKIE, found.dojoId, DOJO_CHOICE_COOKIE_OPTIONS);
  revalidatePath("/dojo/roster");
  return { ok: true as const, value: { dojoId: found.dojoId } };
}
