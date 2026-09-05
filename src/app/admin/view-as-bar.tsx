import { Eye } from "lucide-react";

import { ROLE_LABEL } from "@/lib/roles-client";
import { PREVIEWABLE_ROLES } from "@/lib/view-as";
import type { StaffRole } from "@/types";
import { setViewAsRoleAction } from "./view-as-actions";

/**
 * The bar that says you are not seeing your own app.
 *
 * The whole risk of role preview is forgetting you are in it:
 * an admin reads a screen as a viewer, sees no *Record result* button, and
 * concludes it is broken. So the bar is not dismissible and not subtle — it is
 * the one thing on the page in `--warn`, it names the role, and the way out is
 * the first control on it.
 *
 * It also states the thing that surprises people: **your permissions have not
 * changed.** The preview only removes chrome. Anything you can still reach, you
 * can still do, and it will be recorded against your own name — because the
 * guards in `lib/roles.ts` never read the preview. Saying so here is cheaper
 * than the support round that follows not saying it.
 */
export function ViewAsBar({ role }: { role: StaffRole }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn/50 bg-warn/10 px-4 py-2 text-sm">
      <Eye className="size-4 shrink-0 text-warn" aria-hidden />
      <p className="min-w-0">
        Viewing the app as <strong className="font-semibold">{ROLE_LABEL[role]}</strong>.{" "}
        <span className="text-muted-foreground">
          Menus only — your own permissions are unchanged, and anything you do is still recorded as
          you.
        </span>
      </p>
      <form action={setViewAsRoleAction} className="ml-auto shrink-0">
        <input type="hidden" name="role" value="" />
        <button
          type="submit"
          className="rounded-md border border-warn/50 px-3 py-1 text-sm font-medium hover:bg-warn/20"
        >
          Stop previewing
        </button>
      </form>
    </div>
  );
}

/**
 * The picker. Lives on `/admin/users`, which is already admin-only and is
 * where somebody is thinking about roles in the first place.
 */
export function ViewAsPicker({ active }: { active: StaffRole | null }) {
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="font-medium">See the app as somebody else</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Draws the menu as that role sees it, so you can check what a volunteer gets before you
          hand out an account. It changes nothing you are allowed to do — the permission checks keep
          reading your real role, so this is a preview of the menu and not of the powers.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {PREVIEWABLE_ROLES.map((role) => (
          <form key={role} action={setViewAsRoleAction}>
            <input type="hidden" name="role" value={role} />
            <button
              type="submit"
              disabled={active === role}
              className="rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
            >
              {active === role ? `Viewing as ${ROLE_LABEL[role]}` : ROLE_LABEL[role]}
            </button>
          </form>
        ))}

        {active && (
          <form action={setViewAsRoleAction}>
            <input type="hidden" name="role" value="" />
            <button
              type="submit"
              className="rounded-md border border-warn/50 px-3 py-1.5 text-sm font-medium hover:bg-warn/20"
            >
              Stop previewing
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
