import "server-only";

import { cookies } from "next/headers";

import { getSession } from "@/lib/session";
import { hasRole } from "@/lib/roles-client";
import {
  parsePreviewSwitches,
  PREVIEW_PUBLISHED_COOKIE,
  resolveViewAsRole,
  VIEW_AS_DOJO_COOKIE,
  VIEW_AS_ROLE_COOKIE,
  type PreviewableSwitch,
} from "@/lib/view-as";
import type { StaffRole } from "@/types";

/**
 * The request-bound half of the preview: the only place a preview cookie is
 * read.
 *
 * Split from `lib/view-as.ts` so the decisions stay pure and testable and only
 * the plumbing needs a request. Every function here answers the same shape of
 * question — *given the real session, what may this browser be shown?* — and
 * each one resolves to "nothing" for anybody who is not entitled, so a copied
 * cookie in a stranger's browser is inert rather than merely unhelpful.
 *
 * **Nothing here is a guard.** `lib/roles.ts` and `lib/dojo-portal-guard.ts` are
 * the security boundary and neither imports this file.,
 *
 */

/** The role the organizer app should draw as, or null to draw normally. */
export async function viewAsRole(): Promise<StaffRole | null> {
  const session = await getSession();
  const real = session?.staff?.role;
  if (!real) return null;
  const jar = await cookies();
  return resolveViewAsRole(real, jar.get(VIEW_AS_ROLE_COOKIE)?.value);
}

/**
 * The publish switches this request is previewing, if it may.
 *
 * Empty for everybody who is not `admin` or above — which is what makes a
 * previewed page impossible to serve to the public even if the cookie escapes.
 * The switches themselves are applied by `previewPublished`, whose `allowed`
 * argument is the boolean this function has already decided.
 */
export async function previewSwitches(): Promise<PreviewableSwitch[]> {
  const jar = await cookies();
  const raw = jar.get(PREVIEW_PUBLISHED_COOKIE)?.value;
  // Cheapest check first: no cookie means no session lookup on the public
  // pages, which is every request but a handful a year.
  if (!raw) return [];

  const session = await getSession();
  const role = session?.staff?.role;
  if (!role || !hasRole(role, "admin")) return [];

  return parsePreviewSwitches(raw);
}

/**
 * The dojo whose portal an admin is previewing, or null.
 *
 * Admin only — this is the one preview that renders a page built for somebody
 * outside the organizer app, so it is kept to the smallest possible audience:
 * the top of the ladder. It grants **reading only**; the refusal of every
 * write lives in `requireDojoWrite()`, not here.
 */
export async function viewAsDojoId(): Promise<string | null> {
  const jar = await cookies();
  const dojoId = jar.get(VIEW_AS_DOJO_COOKIE)?.value;
  if (!dojoId) return null;

  const session = await getSession();
  if (session?.staff?.role !== "admin") return null;
  return dojoId;
}
