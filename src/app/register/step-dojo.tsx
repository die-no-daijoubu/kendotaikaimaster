"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

import { SearchSelectField, TextField } from "./fields";
import { Problems, StepHeading, StepNav } from "@/components/step-chrome";
import { OTHER_DOJO, type ContactDraft, type DojoDraft } from "./form-model";

/**
 * Step 1 — which dojo.
 *
 * Moved out of `registration-form.tsx` unchanged when the form became a
 * five-step interview; nothing about this step needed rethinking. It is asked
 * first because everything after it inherits the answer: whether the volunteer
 * ask is the host-dojo one, and which dojo every participant in the cart
 * belongs to.
 */
export function DojoStep({
  dojo,
  dojos,
  needsDojoContact,
  onChange,
  onContinue,
  problems,
}: {
  dojo: DojoDraft;
  dojos: { id: string; name: string; abbrev: string; hasContact: boolean }[];
  needsDojoContact: boolean;
  onChange: (next: DojoDraft) => void;
  onContinue: () => void;
  problems: string[];
}) {
  const other = dojo.dojoId === OTHER_DOJO;

  const setContact = (index: number, patch: Partial<ContactDraft>) =>
    onChange({
      ...dojo,
      newDojo: {
        ...dojo.newDojo,
        contacts: dojo.newDojo.contacts.map((c, i) => (i === index ? { ...c, ...patch } : c)),
      },
    });

  return (
    <div className="space-y-6">
      <StepHeading title="Which dojo?">
        If your dojo is not listed, please select &ldquo;Other - Not Listed&rdquo; and provide the
        requested dojo information.
      </StepHeading>

      {/* Type to find — a full roster is too long to scroll past, and
          several clubs begin with the same word. Typing an existing dojo's
          name into the *Other* box below is not a way to create a duplicate:
          `resolveDojo` matches on a normalised name (accents, case,
          punctuation and hyphens all folded) and reuses the real one. */}
      <SearchSelectField
        label="Dojo"
        required
        value={dojo.dojoId}
        options={[
          ...dojos.map((d) => ({ value: d.id, label: `${d.name} (${d.abbrev})` })),
          { value: OTHER_DOJO, label: "Other - Not Listed" },
        ]}
        onChange={(v) => onChange({ ...dojo, dojoId: v })}
        placeholder="Type to find your dojo…"
        emptyMessage="No dojo matches - choose “Other - Not Listed”"
      />

      {other && (
        <div className="space-y-4 rounded-lg border p-4">
          <TextField
            label="Dojo name"
            required
            value={dojo.newDojo.name}
            onChange={(v) => onChange({ ...dojo, newDojo: { ...dojo.newDojo, name: v } })}
            hint="Please spell out the full name of your dojo. Do not provide abbreviations."
          />

          <div className="space-y-4">
            {dojo.newDojo.contacts.map((contact, index) => (
              <div key={index} className="grid gap-3 sm:grid-cols-3">
                <TextField
                  label={index === 0 ? "Contact name" : "Additional contact"}
                  required={index === 0}
                  value={contact.name}
                  onChange={(v) => setContact(index, { name: v })}
                />
                <TextField
                  label="Contact email"
                  type="email"
                  required={index === 0}
                  value={contact.email}
                  onChange={(v) => setContact(index, { email: v })}
                />
                <TextField
                  label="Contact phone"
                  type="tel"
                  value={contact.phone}
                  onChange={(v) => setContact(index, { phone: v })}
                />
              </div>
            ))}
          </div>

          {dojo.newDojo.contacts.length < 6 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onChange({
                  ...dojo,
                  newDojo: {
                    ...dojo.newDojo,
                    contacts: [...dojo.newDojo.contacts, { name: "", email: "", phone: "" }],
                  },
                })
              }
            >
              <Plus className="size-3.5" />
              Add another contact
            </Button>
          )}

          <p className="text-xs text-muted-foreground">
            Contact(s) should be the dojo leader(s) and are responsible for ensuring registrations
            from their dojo are complete and accurate. If you are the only person participating from
            your dojo, you may add yourself as a contact to make communications smoother.
          </p>
        </div>
      )}

      {!other && needsDojoContact && (
        <div className="space-y-4 rounded-lg border p-4">
          <p className="text-sm">
            Please provide updated contact(s) for your dojo.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField
              label="Contact name"
              required
              value={dojo.contactSuggestion.name}
              onChange={(v) =>
                onChange({ ...dojo, contactSuggestion: { ...dojo.contactSuggestion, name: v } })
              }
            />
            <TextField
              label="Contact email"
              type="email"
              required
              value={dojo.contactSuggestion.email}
              onChange={(v) =>
                onChange({ ...dojo, contactSuggestion: { ...dojo.contactSuggestion, email: v } })
              }
            />
            <TextField
              label="Contact phone"
              type="tel"
              value={dojo.contactSuggestion.phone}
              onChange={(v) =>
                onChange({ ...dojo, contactSuggestion: { ...dojo.contactSuggestion, phone: v } })
              }
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Contact(s) should be the dojo leader(s) and are responsible for ensuring registrations
            from their dojo are complete and accurate. If you are the only person participating from
            your dojo, you may add yourself as a contact to make communications smoother.
          </p>
        </div>
      )}

      <Problems problems={problems} />

      <StepNav forward={onContinue} forwardLabel="Participant Information" />
    </div>
  );
}
