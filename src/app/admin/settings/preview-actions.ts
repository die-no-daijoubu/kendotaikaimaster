"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/roles";
import {
  parsePreviewSwitches,
  PREVIEW_MAX_AGE_SECONDS,
  PREVIEW_PUBLISHED_COOKIE,
} from "@/lib/view-as";

/**
 * Start, change or stop previewing the public site with switches forced on.
 *
 * A Server Function is a public POST endpoint, so it opens with the same guard
 * the settings page itself uses. `parsePreviewSwitches` then drops anything it
 * does not recognise, so the cookie can only ever hold the five real switch
 * names — a hand-written value naming `teamRostersConfirmed`, or anything else,
 * writes nothing.
 *
 * Setting no switches clears the cookie rather than storing an empty preview.
 * "Previewing nothing" and "not previewing" are the same state and there is no
 * value in being able to reach it two ways.
 */
export async function setPreviewAction(formData: FormData) {
  const guard = await requireAdmin();
  if (!guard.ok) return;

  const jar = await cookies();

  const clearing = formData.get("clear") === "1";
  const switches = clearing
    ? []
    : parsePreviewSwitches(formData.getAll("switches").join(","));

  if (!switches.length) {
    jar.delete(PREVIEW_PUBLISHED_COOKIE);
  } else {
    jar.set(PREVIEW_PUBLISHED_COOKIE, switches.join(","), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: PREVIEW_MAX_AGE_SECONDS,
    });
  }

  revalidatePath("/admin/settings");
}
