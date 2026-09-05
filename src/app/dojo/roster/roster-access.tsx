"use client";

import * as React from "react";
import { Loader2, ShieldCheck, UserPlus, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_DOJO_CONTACTS } from "@/lib/dojo-access";
import type { DojoContact } from "@/types";

import { addContactAction, removeContactAction } from "./actions";

/**
 * Who can open this roster, and how a co-lead is added.
 *
 * An organizer agreed that a signed-in contact may add another, with one
 * condition in their own words: *"make sure it's clear that they're not
 * supposed to just add everyone to it (think data privacy) but that it's meant
 * for other admin in their dojo."*
 *
 * So this panel does three things in that order — **shows who already has
 * access**, says **what access means** in concrete terms rather than as a
 * policy sentence, and only then offers the form. Listing the people first is
 * the part that does the work: a rep about to add a fourth name can see the
 * three that are already there, which is a question the form alone never asks.
 * The cap is enforced server-side (`contactProblem`); saying so here is what
 * stops it being discovered as a refusal.
 */
export function RosterAccess({
  contacts: initial,
  me,
}: {
  contacts: DojoContact[];
  me: { name: string; email: string };
}) {
  const [contacts, setContacts] = React.useState(initial);
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const full = contacts.length >= MAX_DOJO_CONTACTS;

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await addContactAction(name, email);
      if (result.ok) {
        setContacts(result.value.contacts);
        setName("");
        setEmail("");
        setOpen(false);
        toast.success(`${email.trim()} can now open this roster. The organizers have been told.`);
      } else {
        toast.error(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(address: string) {
    setBusy(true);
    try {
      const result = await removeContactAction(address);
      if (result.ok) {
        setContacts(result.value.contacts);
        toast.success(`${address} can no longer open this roster.`);
      } else {
        toast.error(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-medium">Who can open this roster</h2>
      </div>

      <ul className="divide-y rounded-md border">
        {contacts.map((contact) => {
          const isMe = contact.email.toLowerCase() === me.email.toLowerCase();
          return (
            <li key={contact.email} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm">
                  {contact.name}
                  {isMe && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                  {contact.primary && (
                    <span className="ml-2 text-xs text-muted-foreground">main contact</span>
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground">{contact.email}</p>
              </div>
              {!isMe && contacts.length > 1 && (
                <button
                  type="button"
                  onClick={() => void remove(contact.email)}
                  disabled={busy}
                  aria-label={`Remove ${contact.email}`}
                  className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-50"
                >
                  <X className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-muted-foreground">
        {/* Concrete, not "personal data". A rep deciding whether to add somebody
            needs to know what that person will see. */}
        Everyone listed can see every entrant from your dojo and their details. (optional) Add
        people who help you run the dojo or will represent your leadership at the event. Up to{" "}
        {MAX_DOJO_CONTACTS}.
      </p>

      {open ? (
        <form onSubmit={add} className="space-y-3 rounded-md border bg-muted/20 p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-name">Their name</Label>
              <Input
                id="contact-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-email">Their email</Label>
              <Input
                id="contact-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="off"
                placeholder="them@example.com"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            They sign in at this page with that address — there is no password, and no link to
            forward.
          </p>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy || !name.trim() || !email.trim()}>
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              Give them access
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)} disabled={full}>
          <UserPlus className="size-4" />
          {full ? `That is ${MAX_DOJO_CONTACTS} people already` : "Add a co-lead"}
        </Button>
      )}
    </section>
  );
}
