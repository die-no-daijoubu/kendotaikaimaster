"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Link2,
  Loader2,
  Mail,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Problems, SaveBar, TextField, useDraft } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  frozenColumn,
  frozenColumnInner,
  frozenHead,
  frozenHeadInner,
} from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";
import type { DojoContact } from "@/types";

import {
  dismissSuggestedContactAction,
  issueRosterLinkAction,
  promoteSuggestedContactAction,
  saveDojosAction,
} from "./actions";

/**
 * The dojo records, as a table, and the roster portal.
 *
 * Contacts matter more here than they look: **this list is who may open that
 * dojo's roster.** a rep signs in as themselves and is
 * admitted if their address is here, so adding a row grants access and deleting
 * one revokes it on that person's next request. Editing this list is an
 * access-control action, and the screen says so rather than presenting it as an
 * address book. A table rather than one-at-a-time cards
 * because the abbreviation — the thing a provisional dojo actually needs
 * fixed — used to be two clicks deep; here it is a cell.
 */

export interface SuggestedContactRow {
  name: string;
  email: string;
  phone?: string;
  suggestedByEmail: string;
  suggestedAt: string;
}

export interface DojoRow {
  id: string;
  name: string;
  abbrev: string;
  contacts: DojoContact[];
  suggestedContacts: SuggestedContactRow[];
  provisional: boolean;
  entrantCount: number;
  confirmedCount: number;
  /**
   * Every registration naming this dojo, cancelled ones included — what decides
   * whether it can be removed. `entrantCount` is the number an organizer reads;
   * this is the number that says whether deleting the record would leave a
   * registration pointing at nothing. `lib/dojo-admin.ts` re-checks it.
   */
  registrationCount: number;
  /**
   * Removed on the screen, not yet saved.
   *
   * Kept in the draft rather than filtered out of it so that Discard undoes a
   * removal like any other edit, and so Save can name what to delete: the
   * Server Function deletes the ids it is given and nothing else, because a
   * list that is merely missing a dojo means "this tab never saw it".
   */
  removed?: boolean;
  rosterConfirmedAt?: string;
  /** Who signed it off, now that the portal knows. */
  rosterConfirmedByName?: string;
}

export function DojosEditor({ dojos }: { dojos: DojoRow[] }) {
  const [search, setSearch] = React.useState("");
  const [missingOnly, setMissingOnly] = React.useState(false);
  const [openId, setOpenId] = React.useState<string | null>(null);

  const draft = useDraft<DojoRow[]>(
    dojos,
    async (value) =>
      saveDojosAction(
        value
          .filter((d) => !d.removed)
          .map((d) => ({
            id: d.id,
            name: d.name.trim(),
            abbrev: d.abbrev.trim().toUpperCase(),
            contacts: d.contacts
              .filter((c) => c.name.trim() || c.email.trim())
              .map((c) => ({
                name: c.name.trim(),
                email: c.email.trim(),
                ...(c.phone?.trim() ? { phone: c.phone.trim() } : {}),
                primary: c.primary,
              })),
            provisional: d.provisional,
          })),
        // Only a dojo that was on this screen and was removed on it. A dojo
        // added by somebody else since this tab loaded is in neither list, and
        // the Server Function leaves anything it is not given alone.
        value.filter((d) => d.removed).map((d) => d.id)
      ),
    { successMessage: "Dojos saved" }
  );

  const update = (id: string, patch: Partial<DojoRow>) =>
    draft.set((current) => current.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  const needle = search.trim().toLowerCase();
  // A removed row is still in the draft — that is what makes Discard work — but
  // it is gone as far as the screen is concerned.
  const live = draft.value.filter((d) => !d.removed);
  const visible = live.filter((d) => {
    if (needle && !`${d.name} ${d.abbrev}`.toLowerCase().includes(needle)) return false;
    if (missingOnly && d.contacts.length > 0) return false;
    return true;
  });

  const provisional = live.filter((d) => d.provisional);
  const missingCount = live.filter((d) => d.contacts.length === 0).length;

  function addDojo() {
    // A local id derived from the abbreviation would collide with the seeded
    // ones and cannot be changed later, so a new dojo gets an explicit
    // placeholder the organizer completes before saving.
    const id = `new-${Date.now().toString(36)}`;
    draft.set((current) => [
      ...current,
      {
        id,
        name: "",
        abbrev: "",
        contacts: [{ name: "", email: "", primary: true }],
        suggestedContacts: [],
        provisional: false,
        entrantCount: 0,
        confirmedCount: 0,
        registrationCount: 0,
      },
    ]);
    setOpenId(id);
  }

  return (
    <div className="space-y-4">
      {provisional.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-accent/60 bg-accent/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">
              {provisional.length} dojo{provisional.length === 1 ? "" : "s"} arrived through
              &ldquo;Other, not listed&rdquo;
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {/* The abbreviation is guessed from the name at registration time,
                  and it goes on the bracket sheets. Fixing it is the one thing
                  that has to happen before the program is printed. */}
              Their three-letter codes were guessed from the dojo name. Check each one, then
              clear the &ldquo;provisional&rdquo; box so it stops appearing here:{" "}
              {provisional.map((d) => d.name || d.id).join(", ")}.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a dojo"
            className="h-8 pl-8"
          />
        </div>
        <button
          type="button"
          onClick={() => setMissingOnly((v) => !v)}
          className={cn(
            "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium",
            missingOnly ? "border-destructive/60 bg-destructive/10 text-destructive" : "hover:bg-muted"
          )}
        >
          <AlertTriangle className="size-3" />
          Missing contact{missingCount > 0 && ` (${missingCount})`}
        </button>
        <Button variant="outline" size="sm" onClick={addDojo}>
          <Plus className="size-3.5" />
          Add a dojo
        </Button>
      </div>

      <Problems problems={draft.problems} />

      {visible.length === 0 ? (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          {search ? `No dojo matches "${search}".` : "No dojo has a missing contact."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[48rem] text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <Th className={cn("w-8", frozenHeadInner)} />
                <Th className={cn(frozenHead, FROZEN_NAME_LEFT)}>Name</Th>
                <Th>Abbrev.</Th>
                <Th>Contact</Th>
                <Th>Entrants</Th>
                <Th>Roster</Th>
                <Th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {visible.map((dojo) => (
                <DojoRows
                  key={dojo.id}
                  dojo={dojo}
                  open={openId === dojo.id}
                  onToggle={() => setOpenId(openId === dojo.id ? null : dojo.id)}
                  onChange={(patch) => update(dojo.id, patch)}
                  onRemove={
                    dojo.registrationCount === 0
                      ? () =>
                          draft.set((current) =>
                            current.flatMap((d) => {
                              if (d.id !== dojo.id) return [d];
                              // A row added on this screen and removed again
                              // before it was ever saved has no document to
                              // delete, so it simply goes. Anything the server
                              // sent is marked instead, and named at save.
                              return dojos.some((row) => row.id === d.id)
                                ? [{ ...d, removed: true }]
                                : [];
                            })
                          )
                      : undefined
                  }
                  dirty={draft.dirty}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <SaveBar draft={draft} label="Save dojos" sticky />
    </div>
  );
}

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <th className={cn("px-3 py-2 text-left font-medium", className)}>{children}</th>;
}

/**
 * How far in the Name column sits once the expander column is frozen beside it.
 *
 * `left-*` offsets do not accumulate — a second sticky column has to be told
 * the width of the first — so this is the *measured* width of that cell, 40px,
 * not its `w-8`: `w-8` is the content box and `px-3` adds the rest. Measured in
 * the browser rather than reasoned about, because guessing it puts a seam or an
 * overlap between the two frozen columns. Change the first column and re-measure.
 */
const FROZEN_NAME_LEFT = "left-10";

function DojoRows({
  dojo,
  open,
  onToggle,
  onChange,
  onRemove,
  dirty,
}: {
  dojo: DojoRow;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<DojoRow>) => void;
  onRemove?: () => void;
  dirty: boolean;
}) {
  const primary = dojo.contacts.find((c) => c.primary) ?? dojo.contacts[0];

  return (
    <>
      <tr className={cn("align-top", open && "bg-muted/20")}>
        <td className={cn("w-8 px-3 py-2", frozenColumnInner, open && "bg-muted/20")}>
          <button
            type="button"
            onClick={onToggle}
            aria-label={open ? "Collapse" : "Expand"}
            className="text-muted-foreground"
          >
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          </button>
        </td>
        <td className={cn("px-3 py-2", frozenColumn, FROZEN_NAME_LEFT, open && "bg-muted/20")}>
          <button type="button" onClick={onToggle} className="text-left font-medium hover:underline">
            {dojo.name || "(unnamed dojo)"}
          </button>
          {dojo.provisional && (
            <span className="ml-2 rounded-full bg-accent/25 px-2 py-0.5 text-xs">provisional</span>
          )}
        </td>
        <td className="px-3 py-2">
          <Input
            value={dojo.abbrev}
            onChange={(e) => onChange({ abbrev: e.target.value.toUpperCase() })}
            className="h-7 w-20 font-mono text-xs"
            maxLength={3}
          />
        </td>
        <td className="px-3 py-2">
          {primary ? (
            <div className="text-xs">
              <p className="font-medium">{primary.name}</p>
              <p className="text-muted-foreground">{primary.email}</p>
            </div>
          ) : (
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs text-destructive">
                <AlertTriangle className="size-3" />
                No contact
              </span>
              {dojo.suggestedContacts.length > 0 && (
                <SuggestedContacts dojoId={dojo.id} suggestions={dojo.suggestedContacts} />
              )}
            </div>
          )}
        </td>
        <td className="px-3 py-2 text-xs whitespace-nowrap">
          {dojo.entrantCount === 0 ? (
            <span className="text-muted-foreground">No entries</span>
          ) : (
            `${dojo.entrantCount} entered, ${dojo.confirmedCount} confirmed`
          )}
        </td>
        <td className="px-3 py-2 text-xs whitespace-nowrap">
          {dojo.rosterConfirmedAt ? (
            // Who and when, which is what was raised to get: a dojo
            // with three contacts has three people who could have confirmed it.
            <span className="text-primary">
              confirmed {dojo.rosterConfirmedAt.slice(0, 10)}
              {dojo.rosterConfirmedByName && (
                <span className="block text-muted-foreground">{dojo.rosterConfirmedByName}</span>
              )}
            </span>
          ) : (
            <span className="text-muted-foreground">not confirmed</span>
          )}
        </td>
        <td className="px-3 py-2">
          {onRemove && (
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${dojo.name}`} onClick={onRemove}>
              <Trash2 className="size-4" />
            </Button>
          )}
        </td>
      </tr>

      {open && (
        <tr>
          <td colSpan={7} className="border-t bg-muted/10 p-4">
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField
                  label="Name"
                  className="sm:col-span-2"
                  value={dojo.name}
                  onChange={(v) => onChange({ name: v })}
                />
                <TextField
                  label="Abbreviation"
                  value={dojo.abbrev}
                  onChange={(v) => onChange({ abbrev: v.toUpperCase() })}
                  hint="Printed on the brackets"
                />
              </div>

              <Contacts contacts={dojo.contacts} onChange={(contacts) => onChange({ contacts })} />

              {dojo.provisional && (
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={dojo.provisional}
                    onChange={(e) => onChange({ provisional: e.target.checked })}
                  />
                  Still provisional — the abbreviation has not been checked
                </label>
              )}

              <RosterLink dojo={dojo} dirty={dirty} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * What a registrant offered when their dojo had no contact on file.
 *
 * "Promote" is the only path onto `contacts` from here — same button an
 * admin would reach for anyway, just prefilled. "Dismiss" clears it without
 * touching `contacts` at all, for a suggestion that looks wrong.
 */
function SuggestedContacts({
  dojoId,
  suggestions,
}: {
  dojoId: string;
  suggestions: SuggestedContactRow[];
}) {
  const [busy, setBusy] = React.useState<number | null>(null);

  async function promote(index: number) {
    setBusy(index);
    try {
      const result = await promoteSuggestedContactAction(dojoId, index);
      if (!result.ok) toast.error(result.problems[0] ?? "Could not add that contact");
      else toast.success("Contact added");
    } finally {
      setBusy(null);
    }
  }

  async function dismiss(index: number) {
    setBusy(index);
    try {
      await dismissSuggestedContactAction(dojoId, index);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-1">
      {suggestions.map((s, index) => (
        <div key={`${s.email}-${index}`} className="flex items-center gap-1 rounded border bg-background p-1">
          <div className="min-w-0 flex-1 text-xs">
            <p className="truncate">
              {s.name} <span className="text-muted-foreground">{s.email}</span>
            </p>
            <p className="text-muted-foreground">suggested by {s.suggestedByEmail}</p>
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Use as contact"
            disabled={busy === index}
            onClick={() => promote(index)}
          >
            {busy === index ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Dismiss suggestion"
            disabled={busy === index}
            onClick={() => dismiss(index)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ))}
    </div>
  );
}

function Contacts({
  contacts,
  onChange,
}: {
  contacts: DojoContact[];
  onChange: (contacts: DojoContact[]) => void;
}) {
  const set = (index: number, patch: Partial<DojoContact>) =>
    onChange(contacts.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">
        Contacts — everyone here can sign in and open this dojo&apos;s roster
      </p>

      {contacts.map((contact, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_9rem_auto] sm:items-end">
          <TextField label="Name" value={contact.name} onChange={(v) => set(index, { name: v })} />
          <TextField
            label="Email"
            type="email"
            value={contact.email}
            onChange={(v) => set(index, { email: v })}
          />
          <TextField
            label="Phone"
            value={contact.phone ?? ""}
            onChange={(v) => set(index, { phone: v })}
          />
          <div className="flex items-center gap-2 pb-1">
            <label className="flex items-center gap-1 text-xs whitespace-nowrap">
              <input
                type="radio"
                name="primary-contact"
                checked={contact.primary}
                onChange={() =>
                  // Exactly one primary. A radio rather than a checkbox because
                  // the schema refuses two, and offering a control that can
                  // produce an invalid state is how a save fails at the end.
                  onChange(contacts.map((c, i) => ({ ...c, primary: i === index })))
                }
              />
              primary
            </label>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Remove contact"
              onClick={() => onChange(contacts.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>
      ))}

      <Button
        variant="outline"
        size="sm"
        onClick={() => onChange([...contacts, { name: "", email: "", primary: contacts.length === 0 }])}
      >
        <Plus className="size-3.5" />
        Add a contact
      </Button>
    </div>
  );
}

/**
 * The invitation, which used to be a credential.
 *
 * Until 2026-08-11 this button minted a bearer token: sending a link *was*
 * revoking the previous one, the plaintext could be shown exactly once, and an
 * organizer who wanted to re-send a message they had already sent could not.
 * moved the portal to a sign-in for the addresses in `contacts`
 * above, so what this sends is the portal's own permanent address. It can be
 * re-sent, copied into another message, and pasted anywhere — it grants nothing
 * on its own.
 *
 * **Which makes the contacts list, three fields up, the access control.**
 * Adding somebody there gives them the roster; removing them takes it away on
 * their next request. That is why this panel points at it rather than at a
 * revoke button that no longer has anything to revoke.
 */
function RosterLink({ dojo, dirty }: { dojo: DojoRow; dirty: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const [url, setUrl] = React.useState<string | null>(null);

  async function send(email: boolean) {
    setBusy(true);
    try {
      const result = await issueRosterLinkAction(dojo.id, email);
      if (!result.ok) {
        toast.error(result.problems[0] ?? "The invitation could not be sent");
        return;
      }
      setUrl(result.url);
      if (!email) {
        toast.success("Link shown below");
      } else if (result.failed.length) {
        toast.error(`Sent to ${result.emailed.length}, failed for ${result.failed.join(", ")}`);
      } else if (result.emailed.length === 0) {
        toast.error("This dojo has no contacts to email.");
      } else {
        toast.success(`Sent to ${result.emailed.join(", ")}`);
      }
    } finally {
      setBusy(false);
    }
  }

  const contactCount = dojo.contacts.filter((c) => c.email.trim()).length;

  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
      <p className="text-xs font-medium">Roster portal</p>

      <p className="text-xs text-muted-foreground">
        The contacts above sign in at <code className="rounded bg-background px-1">/dojo</code> with
        their own email address — the page is the same for every dojo and holds no secret. Who may
        open this roster is exactly the list above, plus anybody they add themselves.
        {dojo.rosterConfirmedAt && ` Confirmed on ${dojo.rosterConfirmedAt.slice(0, 10)}.`}
      </p>

      {dirty && (
        <p className="text-xs text-accent-foreground">
          {/* The email greets them and is addressed to a saved contact. Sending
              before saving mails the old details. */}
          Save your changes first — the email is built from the saved record.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || dirty || contactCount === 0} onClick={() => send(true)}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Mail className="size-3.5" />}
          Email the contacts
          {contactCount > 0 && ` (${contactCount})`}
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => send(false)}>
          <Link2 className="size-3.5" />
          Just show me the link
        </Button>
      </div>

      {url && (
        <div className="space-y-1">
          <p className="flex items-center gap-1 text-xs text-primary">
            <Check className="size-3" />
            Safe to copy anywhere — signing in is what grants access.
          </p>
          <code className="block break-all rounded border bg-background p-2 text-xs">{url}</code>
          <Button
            size="sm"
            className="w-full"
            onClick={async () => {
              await navigator.clipboard.writeText(url);
              toast.success("Link copied");
            }}
          >
            <Copy className="size-3.5" />
            Copy link
          </Button>
        </div>
      )}
    </div>
  );
}
