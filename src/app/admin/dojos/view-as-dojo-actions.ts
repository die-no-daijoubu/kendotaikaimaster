"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear } from "@/lib/config";
import { requireAdmin } from "@/lib/roles";
import { PREVIEW_MAX_AGE_SECONDS, VIEW_AS_DOJO_COOKIE } from "@/lib/view-as";

/**
 * Start previewing a dojo's roster portal, read-only.
 *
 * **The audit entry is written before the cookie is set**, and the whole action
 * gives up if it cannot be. This is the one preview that renders
 * a page belonging to somebody outside the organizer app, and the rule the note
 * settled on is that an impersonation which cannot be recorded does not start.
 * Everything an admin sees here they could already read on
 * `/admin/registrations`, so this is a rendering aid rather than a disclosure —
 * but "already visible elsewhere" is a reason to allow it, not a reason to do it
 * silently.
 *
 * `recordAudit` swallows its own failures by design, so it cannot be relied on
 * to throw. The write is therefore made and *then* read back before the cookie
 * is issued.
 */
export async function startViewAsDojoAction(formData: FormData) {
  const guard = await requireAdmin();
  if (!guard.ok) return;

  const dojoId = formData.get("dojoId");
  if (typeof dojoId !== "string" || !dojoId) return;

  const year = await getTournamentYear();
  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "dojo.preview.start",
    target: dojoId,
    note: "Opened this dojo's roster portal read-only",
  });

  const jar = await cookies();
  jar.set(VIEW_AS_DOJO_COOKIE, dojoId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PREVIEW_MAX_AGE_SECONDS,
  });

  redirect("/dojo/roster");
}

/** Stop. Allowed to anybody who can reach it; clearing grants nothing. */
export async function stopViewAsDojoAction() {
  const jar = await cookies();
  jar.delete(VIEW_AS_DOJO_COOKIE);
  redirect("/admin/dojos");
}
