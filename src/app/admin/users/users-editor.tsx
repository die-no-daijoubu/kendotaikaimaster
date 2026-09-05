"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

import { Choice, Problems, SaveBar, TextField, useDraft, type SaveOutcome } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { ROLE_DESCRIPTION, ROLE_LABEL } from "@/lib/roles-client";
import { cn } from "@/lib/utils";
import { STAFF_ROLE_RANK, type StaffRole } from "@/types";

import { saveStaffUsersAction } from "./actions";

/**
 * Who can sign in to the organizer app.
 *
 * Adding somebody is an invitation, not an account: the record exists first and
 * their Google sign-in attaches to it. That is why there is no password field
 * anywhere here and why an unsigned-in row is a normal state rather than an
 * error.
 *
 * Deactivating is offered next to removing, and is almost always the right one.
 * An inactive record grants nothing but keeps `lastSignInAt` and the audit
 * trail pointing at a person; a deleted one leaves last year's log attributed to
 * an address nobody recognises.
 */

export interface UserRow {
  email: string;
  name?: string;
  role: StaffRole;
  active: boolean;
  lastSignInAt?: string;
  /** True for the account currently signed in. */
  isSelf: boolean;
  /** False until they have signed in at least once. */
  hasSignedIn: boolean;
}

const BY_RANK = (a: StaffRole, b: StaffRole) => STAFF_ROLE_RANK[b] - STAFF_ROLE_RANK[a];

const ALL_ROLES = (Object.keys(STAFF_ROLE_RANK) as StaffRole[]).sort(BY_RANK);

/**
 * The roles on offer, described once above the list.
 *
 * A sentence under every row repeated the same four descriptions four or five
 * times and made each row three lines taller than the field beside it, which is
 * what pushed the columns out of line. One legend says the same thing once.
 */
function RoleLegend({ roles }: { roles: StaffRole[] }) {
  return (
    <dl className="space-y-1 rounded-lg border bg-muted/30 p-3 text-xs">
      {roles.map((role) => (
        <div key={role} className="flex gap-2">
          <dt className="w-24 shrink-0 font-medium text-foreground">{ROLE_LABEL[role]}</dt>
          <dd className="text-muted-foreground">{ROLE_DESCRIPTION[role]}</dd>
        </div>
      ))}
    </dl>
  );
}

export function UsersEditor({
  users,
  save = saveStaffUsersAction,
  roles = ALL_ROLES,
  readOnly = false,
  warnOnLastAdmin = true,
}: {
  users: UserRow[];
  /**
   * The roles this screen may hand out, highest first.
   *
   * Narrowed rather than assumed, because who may be created is a property of
   * the deployment. It changes what is *offered*; what is allowed is the
   * schema the save runs against.
   */
  roles?: StaffRole[];
  /**
   * Where Save posts.
   *
   * Passed in rather than reached for directly, so this component never decides
   * *which* collection it is writing. The action re-checks its own conditions
   * server-side regardless: `saveStaffUsers` is `requireGlobalAdmin()`.
   */
  save?: (users: unknown) => Promise<SaveOutcome>;
  /**
   * Show the screen, save nothing.
   *
   * Not a permission — the actions above guard themselves. What this avoids is
   * the *shape* of a refusal: a screen that invites an edit and then answers it
   * with an error toast reads as a broken feature rather than as a boundary.
   */
  readOnly?: boolean;
  /**
   * Whether emptying the list of active admins is worth warning about.
   *
   * True for the deployment's own accounts, where `staffUsersSchema` refuses it
   * and the consequence is permanent — the last admin removing themselves locks
   * everybody out with no way back in from the app.
   */
  warnOnLastAdmin?: boolean;
}) {
  const draft = useDraft<UserRow[]>(
    users,
    async (value) =>
      save(
        value.map((u) => ({
          email: u.email.trim().toLowerCase(),
          ...(u.name?.trim() ? { name: u.name.trim() } : {}),
          role: u.role,
          active: u.active,
        }))
      ),
    { successMessage: "Accounts saved" }
  );

  const update = (email: string, patch: Partial<UserRow>) => {
    // A read-only screen that still edits its own draft would show changes that
    // can never be saved, which is a worse lie than not offering the field.
    if (readOnly) return;
    draft.set((current) => current.map((u) => (u.email === email ? { ...u, ...patch } : u)));
  };

  const roleOptions = roles.map((role) => ({ value: role, label: ROLE_LABEL[role] }));

  /*
   * Only shown where the save would actually refuse it.
   *
   * `staffUsersSchema` requires an active admin to remain;
   * `staffUsersWithoutOwnerSchema` does not, because such a list has no
   * deployment to be locked out of. `readOnly` is not the flag for that — this
   * is — so the warning is tied to whether the list being edited is the real
   * one. Until 2026-09-03 the same warning was about superadmin, and it was
   * gated on whether that role was on the menu at all.
   */
  const activeAdmins = draft.value.filter((u) => u.role === "admin" && u.active).length;

  return (
    <div className="space-y-4">
      {warnOnLastAdmin && activeAdmins === 0 && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          {/* The schema refuses this too. Saying it here means finding out
              before pressing Save rather than after. */}
          At least one active admin has to remain, or nobody can reach this screen again.
        </p>
      )}

      <Problems problems={draft.problems} />

      <RoleLegend roles={roles} />

      {/*
        A native `fieldset` rather than a `disabled` prop on each control.
        One attribute disables every input, select and button inside it — text,
        checkbox and the role picker alike — and it is the browser doing it, so
        nothing depends on each field remembering to check. Read-only is a
        whole-form state here, not a per-field one.
      */}
      <fieldset disabled={readOnly} className="space-y-2 disabled:opacity-80">
        {draft.value.map((user) => (
          <div
            key={user.email}
            className={cn("rounded-lg border p-3", !user.active && "bg-muted/40")}
          >
            {/* `items-start`, so a field that wraps does not drag the whole
                row down with it and leave the labels on four different lines. */}
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-start">
              <TextField
                label="Email"
                type="email"
                value={user.email}
                onChange={(email) => update(user.email, { email })}
              />
              <TextField
                label="Name"
                value={user.name ?? ""}
                onChange={(name) => update(user.email, { name })}
                hint={
                  user.hasSignedIn
                    ? user.lastSignInAt
                      ? `Last signed in ${user.lastSignInAt.slice(0, 10)}`
                      : undefined
                    : "Has never signed in"
                }
              />
              <Choice
                label="Role"
                value={user.role}
                /*
                 * A stored role the screen does not hand out is still shown.
                 * Dropping it from the options renders the field as "Not set",
                 * which reads as missing data rather than as a role this screen
                 * cannot grant.
                 */
                options={
                  roleOptions.some((o) => o.value === user.role)
                    ? roleOptions
                    : [...roleOptions, { value: user.role, label: ROLE_LABEL[user.role] }]
                }
                onChange={(role) => update(user.email, { role })}
              />
              <div className="flex items-center gap-2 pt-6">
                <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={user.active}
                    onChange={(e) => update(user.email, { active: e.target.checked })}
                  />
                  active
                </label>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${user.email}`}
                  // Removing yourself is refused by the server anyway; not
                  // offering the button is friendlier than the error.
                  disabled={user.isSelf || readOnly}
                  onClick={() =>
                    draft.set((current) => current.filter((u) => u.email !== user.email))
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>

            {user.isSelf && (
              <p className="mt-2 text-xs text-muted-foreground">
                This is you. Lowering your own role removes your access to this screen.
              </p>
            )}
          </div>
        ))}
      </fieldset>

      {readOnly ? (
        <p className="text-sm text-muted-foreground">
          On a real deployment there is an <strong className="font-medium">Add an account</strong>
          {" "}button here. Type an address, choose a role, and save.
        </p>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            draft.set((current) => [
              ...current,
              {
                email: "",
                // The least the screen can hand out. Somebody adding an account
                // chooses the role deliberately rather than accepting a default.
                role: roles[roles.length - 1] ?? "viewer",
                active: true,
                isSelf: false,
                hasSignedIn: false,
              },
            ])
          }
        >
          <Plus className="size-3.5" />
          Add an account
        </Button>
      )}

      {!readOnly && <SaveBar draft={draft} label="Save accounts" sticky />}
    </div>
  );
}
