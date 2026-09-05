import { ACCESS_HINT, ACCESS_LABEL, type AccessLevel } from "@/lib/access";
import { cn } from "@/lib/utils";

/**
 * Who can see this page, said on the page.
 *
 * The organizer app is one sidebar with twenty entries at four different
 * permission levels, and until now the only way to learn which was which was to
 * hand somebody an account and see what they complained about. The badge is for
 * the person deciding what to hand out, and for anybody reading a screenshot of
 * a screen they cannot themselves open.
 *
 * **It reports; it does not enforce.** `lib/access.ts` says why, and
 * `verify:nav` compares every answer to the guard the page actually runs.
 *
 * **Colour is never the only signal.** Each badge says its role in words. A
 * four-step colour ramp is unreadable to a good fraction of any kendo club, and
 * a permission level is exactly the wrong thing to make somebody guess at. The
 * ramp is a neutral-to-warm progression from the theme's own tokens rather than
 * the brand accent, which belongs to actions.
 */

const TONE: Record<AccessLevel, string> = {
  anyone: "border-transparent bg-muted text-muted-foreground",
  entrant: "border-transparent bg-muted text-muted-foreground",
  dojo: "border-transparent bg-muted text-muted-foreground",
  door: "border-transparent bg-muted text-muted-foreground",
  viewer: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  staff: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  admin: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

export function AccessBadge({
  level,
  className,
  prefix = true,
}: {
  level: AccessLevel;
  className?: string;
  /** "Visible to Staff" on a page; a bare "Staff" in a dense list. */
  prefix?: boolean;
}) {
  return (
    <span
      title={ACCESS_HINT[level]}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5",
        "text-[11px] font-medium leading-none whitespace-nowrap",
        TONE[level],
        className
      )}
    >
      {/*
        The trailing space is inside the string on purpose. `gap-1` puts a gap
        on the screen but not in the text, so the accessible name came out as
        "Visible toAnyone" — read aloud as one word.
      */}
      {prefix && <span className="opacity-70">Visible to </span>}
      {ACCESS_LABEL[level]}
    </span>
  );
}

/**
 * The same badge at the size a sidebar row can spare.
 *
 * Words only, no prefix, and it is hidden when the sidebar is collapsed to
 * icons — a floating pill beside nothing reads as a notification count.
 */
export function AccessDot({ level }: { level: AccessLevel }) {
  return (
    <span
      title={`${ACCESS_LABEL[level]} — ${ACCESS_HINT[level]}`}
      className={cn(
        "ml-auto rounded-full border px-1.5 py-px text-[10px] font-medium leading-none",
        "group-data-[collapsible=icon]:hidden",
        TONE[level]
      )}
    >
      {ACCESS_LABEL[level]}
    </span>
  );
}
