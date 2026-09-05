import { requireGlobalAdmin } from "@/lib/roles";
import { getStaffUsers } from "@/lib/users-admin";
import { viewAsRole } from "@/lib/view-as-session";
import { ViewAsPicker } from "../view-as-bar";
import { UsersEditor, type UserRow } from "./users-editor";
import type { StaffUser } from "@/types";

export const metadata = { title: "Users" };
export const dynamic = "force-dynamic";

export default async function UsersPage() {
  /**
   * **`requireGlobalAdmin()` first, and it must stay first.**
   *
   * The screen is gated at **admin** — that is what the sidebar badge says and
   * what `verify:nav` checks — but not at *any* admin. Accounts live in
   * `users/`, a root collection outside every event, and they are the one thing
   * an event does not own. `users/` decides who may sign in to the whole
   * deployment, so the guard has to be drawn around the collection rather than
   * around a rung of the role ladder — a distinction that survives a change to
   * the ladder, which `requireSuperAdmin()` did not when that rung was removed.
   *
   * `verify:nav` reads the first `require*()` in this file and compares it to
   * the sidebar's badge.
   */
  const guard = await requireGlobalAdmin();

  if (!guard.ok) {
    const refusal = guard.error;

    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{refusal}</p>
      </main>
    );
  }

  const users = await getStaffUsers();
  const previewing = await viewAsRole();
  const me = guard.session.email.toLowerCase();

  const rows = toRows(users, me);

  const active = rows.filter((r) => r.active).length;

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        <p className="text-sm text-muted-foreground">
          {active} active {active === 1 ? "account" : "accounts"} of {rows.length}. An account is
          created from an address and takes effect when that person signs in with Google.
        </p>
      </header>

      <UsersEditor users={rows} />

      {/* Below the table on purpose: you decide somebody's role first, then
          check what it gets them. */}
      <ViewAsPicker active={previewing} />
    </main>
  );
}

/**
 * `StaffUser` rows as the editor wants them.
 *
 * `me` is the signed-in address, so "this is you" and "has never signed in"
 * are derived once rather than at each row.
 */
function toRows(users: StaffUser[], me: string): UserRow[] {
  return users.map((user) => ({
    email: user.email,
    ...(user.name ? { name: user.name } : {}),
    role: user.role,
    active: user.active,
    ...(user.lastSignInAt ? { lastSignInAt: user.lastSignInAt } : {}),
    isSelf: user.email.toLowerCase() === me.toLowerCase(),
    hasSignedIn: Boolean(user.lastSignInAt),
  }));
}
