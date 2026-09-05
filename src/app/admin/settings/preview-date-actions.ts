"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { PREVIEW_DATE_COOKIE, resolvePreviewDate } from "@/lib/rehearsal";
import { requireAdmin } from "@/lib/roles";
import { PREVIEW_MAX_AGE_SECONDS } from "@/lib/view-as";

/**
 * Start or stop drawing the public pages for another date.
 *
 * A Server Function is a public POST endpoint, so this opens with the same
 * guard the settings page uses, and `resolvePreviewDate` then re-checks the
 * role from the resolved session and the shape of the value. Belt and braces
 * rather than duplication: the value being written is one a browser chooses.
 *
 * Anything unparseable clears rather than erroring. The only states this cookie
 * can reach are "a real calendar day" and "none".
 */
export async function setPreviewDateAction(formData: FormData) {
  const guard = await requireAdmin();
  if (!guard.ok) return;

  const jar = await cookies();
  const date = resolvePreviewDate(guard.session.staff!.role, formData.get("date"));

  if (!date) {
    jar.delete(PREVIEW_DATE_COOKIE);
  } else {
    jar.set(PREVIEW_DATE_COOKIE, date, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      // The same two hours as every other preview. A date preview left standing
      // is the one that would quietly mislead longest — the pages it changes
      // look completely ordinary.
      maxAge: PREVIEW_MAX_AGE_SECONDS,
    });
  }

  // The landing page, the program menu and the registration form all read it.
  revalidatePath("/", "layout");
  revalidatePath("/register", "layout");
  revalidatePath("/admin", "layout");
}
