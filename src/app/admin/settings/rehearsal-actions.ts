"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { recordAudit } from "@/lib/audit";
import { getLiveTournamentYear } from "@/lib/config";
import {
  REHEARSAL_COOKIE,
  REHEARSAL_YEAR,
  resolveRehearsalYear,
} from "@/lib/rehearsal";
import { requireAdmin } from "@/lib/roles";
import { PREVIEW_MAX_AGE_SECONDS } from "@/lib/view-as";

/**
 * Enter or leave the rehearsal year.
 *
 * A Server Function is a public POST endpoint, so this begins where every other
 * one does: with a guard. `resolveRehearsalYear` then re-checks the same thing
 * from the resolved session — belt and braces rather than duplication, because
 * the value being written is the one thing a browser must not choose freely.
 *
 * **Leaving is always allowed**, to anybody who passes the guard, and anything
 * unrecognised leaves rather than erroring. The only states this cookie can
 * reach are "the rehearsal" and "none"; there is deliberately nothing in
 * between and no way to point it at a third year.
 */
export async function setRehearsalAction(formData: FormData) {
  const guard = await requireAdmin();
  if (!guard.ok) return;

  const jar = await cookies();
  const wanted = resolveRehearsalYear(guard.session.staff!.role, formData.get("year"));

  /**
   * The audit entry goes in the **live** year, not the rehearsal one, and is
   * written before the cookie is set.
   *
   * Two reasons, and the second is the one that matters: a rehearsal tree is
   * dropped and rebuilt by `rehearsal:reset`, so an entry written inside it is
   * a record designed to be destroyed. And an organizer entering a preview is
   * an organizer doing an organizer thing — it belongs in the log an organizer
   * actually reads. D made the same call.
   */
  const liveYear = await getLiveTournamentYear();
  await recordAudit(liveYear, {
    actor: guard.session.email,
    actorKind: "staff",
    action: wanted ? "rehearsal.start" : "rehearsal.end",
    target: `tournaments/${REHEARSAL_YEAR}`,
    note: wanted
      ? `Started working in the rehearsal year. ${liveYear} is unchanged and is still what the public sees.`
      : `Left the rehearsal year and went back to ${liveYear}.`,
  });

  if (!wanted) {
    jar.delete(REHEARSAL_COOKIE);
  } else {
    jar.set(REHEARSAL_COOKIE, wanted, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      // The same two hours as every other preview, from the same constant
      // rather than a second one that can drift away from it.
      maxAge: PREVIEW_MAX_AGE_SECONDS,
    });
  }

  /**
   * Everything, not just `/admin`.
   *
   * Unlike the role preview, this changes *which year is read* — so the public
   * program pages, the registration form and every admin screen are all stale
   * at once. `layout` on `/` covers the program tree; `/admin` covers the
   * organizer app; `/register` is its own tree and carries the form this exists
   * to exercise.
   */
  revalidatePath("/", "layout");
  revalidatePath("/admin", "layout");
  revalidatePath("/register", "layout");
}
