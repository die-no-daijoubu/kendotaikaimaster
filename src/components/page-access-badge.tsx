"use client";

import { usePathname } from "next/navigation";

import { AccessBadge } from "@/components/access-badge";
import { renderedAccessLevelFor } from "@/lib/access";
import type { StaffRole } from "@/types";

/**
 * The badge for whatever page is currently on screen.
 *
 * A client component for the same reason `program-menu.tsx` is one: a layout is
 * rendered once and then kept across every navigation beneath it, so a
 * server-resolved path would be correct on first load and stale from the first
 * click onwards — the failure mode being a badge that confidently names the
 * wrong permission, which is worse than no badge at all.
 *
 * **It answers "who would be shown this", not "who is reading it".** Those come
 * apart on exactly one route and the difference is `renderedAccessLevelFor`:
 * `/admin` renders two different dashboards, and a badge that always said
 * Volunteer over the admin one was describing a screen the reader was not
 * looking at. Everywhere else the answer is the page's own requirement, which
 * is what lets an admin see that Users is admin-only without having to find
 * somebody who is locked out of it.
 *
 * `drawnAs` is therefore a *presentational* input and nothing more — the same
 * preview role the sidebar filters on. It cannot widen access; it decides which
 * of two already-rendered screens the badge is naming.
 */
export function PageAccessBadge({
  className,
  drawnAs,
}: {
  className?: string;
  drawnAs?: StaffRole;
}) {
  const pathname = usePathname();
  return (
    <AccessBadge level={renderedAccessLevelFor(pathname ?? "/", drawnAs)} className={className} />
  );
}
