"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/roles";
import {
  PREVIEW_MAX_AGE_SECONDS,
  resolveViewAsRole,
  VIEW_AS_ROLE_COOKIE,
} from "@/lib/view-as";

/**
 * Start or stop previewing a lower staff role.
 *
 * A Server Function is a public POST endpoint, so this begins where every other
 * one in the app does: with a guard. `requireAdmin()` is the real check —
 * `resolveViewAsRole` re-checks the same thing from the resolved session, which
 * is belt and braces rather than duplication, because the value being written
 * is the one thing a browser must not be able to choose freely.
 *
 * Clearing is always allowed to anybody who passes the guard, and an
 * unrecognised role clears rather than erroring: the only states this cookie can
 * reach are "a role I may preview" and "none".
 */
export async function setViewAsRoleAction(formData: FormData) {
  const guard = await requireAdmin();
  if (!guard.ok) return;

  const jar = await cookies();
  const requested = formData.get("role");
  const role = resolveViewAsRole(guard.session.staff!.role, requested);

  if (!role) {
    jar.delete(VIEW_AS_ROLE_COOKIE);
  } else {
    jar.set(VIEW_AS_ROLE_COOKIE, role, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: PREVIEW_MAX_AGE_SECONDS,
    });
  }

  // The sidebar is drawn in the admin layout, so every admin page's chrome is
  // stale until this runs.
  revalidatePath("/admin", "layout");
}
