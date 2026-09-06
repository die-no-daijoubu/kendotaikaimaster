"use client";

import * as React from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { COLLECTABLE_FIELDS } from "@/lib/collection-policy";
import { cn } from "@/lib/utils";
import type { SetupDraft } from "@/lib/setup/model";

import { MoneyField, RepeatingList, TextField } from "./fields";

type Window = NonNullable<SetupDraft["registrationWindows"]>[number];

const MODES: { id: NonNullable<SetupDraft["registrationMode"]>; label: string; hint: string }[] = [
  {
    id: "individual",
    label: "People enter themselves",
    hint: "Each competitor fills the form and pays for themselves. Their dojo confirms the roster afterwards.",
  },
  {
    id: "dojo",
    label: "The dojo enters everyone",
    hint: "A club representative enters their members from the roster portal and pays for the batch, or you invoice them. The public form closes and explains where to go instead.",
  },
  {
    id: "both",
    label: "Either",
    hint: "People may enter themselves, and a club may also enter members. Somebody unattached to a listed dojo can still get in.",
  },
];

const METHODS: {
  id: NonNullable<SetupDraft["dojoEntryMethod"]>;
  label: string;
  hint: string;
}[] = [
  {
    id: "form",
    label: "They type their members into the app",
    hint: "A representative adds one card at a time on their roster page. What every event has done until now.",
  },
  {
    id: "spreadsheet",
    label: "They send a spreadsheet",
    hint: "Typing in is closed and a file is uploaded instead — by the representative, or by you on their behalf if they would rather email it. The app gives them a template with your event's own days, ages, meals and divisions already in it.",
  },
];

const WAIVERS: {
  id: NonNullable<SetupDraft["dojoEntryWaiver"]>;
  label: string;
  hint: string;
}[] = [
  {
    id: "electronic",
    label: "Each person signs for themselves",
    hint: "The representative enters everyone; each person is emailed a link and signs in their own browser, against an address they have proved they control. The strongest signature this can take — and an entry is not complete on the day it is submitted. Both the club and you can see who is outstanding.",
  },
  {
    id: "paper",
    label: "The club collects signed paper forms",
    hint: "The representative types the name written on each signed form and confirms they have it, exactly as your desk does for a walk-up. Complete immediately, and it rests on trusting a representative the way the desk already trusts an organizer. The paper is the record; what is stored is the index to it.",
  },
];

/**
 * Who enters, when they can, and — when a club may — whose signature is on the
 * waiver.
 *
 * The waiver question is asked only when the answer to the first one lets a
 * club enter people. On a self-registration event nobody is ever entered by
 * somebody else, so the policy decides nothing, and asking an organizer to
 * choose between two options the app will then ignore is how a setup interview
 * teaches people that its questions do not matter.
 */
export function EntryStep({
  draft,
  onChange,
}: {
  draft: SetupDraft;
  onChange: (patch: Partial<SetupDraft>) => void;
}) {
  const windows = draft.registrationWindows ?? [];
  const days = draft.days ?? [];

  const setWindow = (i: number, patch: Partial<Window>) =>
    onChange({ registrationWindows: windows.map((w, k) => (k === i ? { ...w, ...patch } : w)) });

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className="text-sm font-medium">Who enters</h3>
        <div className="space-y-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onChange({ registrationMode: m.id })}
              aria-pressed={draft.registrationMode === m.id}
              className={cn(
                "block w-full rounded-lg border p-3 text-left text-sm",
                draft.registrationMode === m.id
                  ? "border-primary ring-1 ring-primary"
                  : "hover:bg-muted/50"
              )}
            >
              <span className="font-medium">{m.label}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{m.hint}</span>
            </button>
          ))}
        </div>
      </section>

      {/*
        Asked here, next to "who enters", because it is the other half of the
        same question — who is entering, and what are they being asked for.

        Framed as *what to stop asking* rather than as a list of switches to
        turn on. Every field here is on by default and the useful direction of
        travel is off: the point of this question is to be a moment where
        somebody says out loud what the address is for, and finds they cannot.
      */}
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium">What the form asks for</h3>
          <p className="text-xs text-muted-foreground">
            Do you need additional information outside of name, email, rank,
            dojo, and age? Bias towards minimizing collection of personal
            information unless needed.
          </p>
        </div>
        <div className="space-y-2">
          {COLLECTABLE_FIELDS.map((field) => {
            // Absent means asked — the same default the server resolves, so an
            // untouched wizard describes the behaviour every event has had.
            const on = draft.collect?.[field.key] ?? true;
            return (
              <label
                key={field.key}
                className="flex cursor-pointer gap-3 rounded-lg border p-3 text-sm hover:bg-muted/50"
              >
                <Checkbox
                  className="mt-0.5 shrink-0"
                  checked={on}
                  onCheckedChange={(v) =>
                    onChange({ collect: { ...draft.collect, [field.key]: v === true } })
                  }
                />
                <span>
                  <span className="font-medium">Ask for a {field.label.toLowerCase()}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{field.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
      </section>

      {(draft.registrationMode === "dojo" || draft.registrationMode === "both") && (
        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-medium">How a club hands its members over</h3>
            <p className="text-xs text-muted-foreground">
              One or the other, never both. A club that types some people in and
              sends a file with the rest has entered somebody twice, and nothing
              here can tell which copy is the real one — the names match and the
              grades match, and only the club knows.
            </p>
          </div>
          <div className="space-y-2">
            {METHODS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChange({ dojoEntryMethod: m.id })}
                aria-pressed={(draft.dojoEntryMethod ?? "form") === m.id}
                className={cn(
                  "block w-full rounded-lg border p-3 text-left text-sm",
                  (draft.dojoEntryMethod ?? "form") === m.id
                    ? "border-primary ring-1 ring-primary"
                    : "hover:bg-muted/50"
                )}
              >
                <span className="font-medium">{m.label}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{m.hint}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {(draft.registrationMode === "dojo" || draft.registrationMode === "both") && (
        <section className="space-y-3">
          <div>
            <h3 className="text-sm font-medium">Whose signature is on the waiver</h3>
            <p className="text-xs text-muted-foreground">
              A representative cannot sign for another adult, so a club entering people has to
              do one of these two things. It is your decision rather than theirs — it is your
              liability, and a representative offered the choice would take whichever finishes
              the job today.
            </p>
          </div>
          <div className="space-y-2">
            {WAIVERS.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => onChange({ dojoEntryWaiver: w.id })}
                aria-pressed={(draft.dojoEntryWaiver ?? "electronic") === w.id}
                className={cn(
                  "block w-full rounded-lg border p-3 text-left text-sm",
                  (draft.dojoEntryWaiver ?? "electronic") === w.id
                    ? "border-primary ring-1 ring-primary"
                    : "hover:bg-muted/50"
                )}
              >
                <span className="font-medium">{w.label}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{w.hint}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium">When registration is open</h3>
          <p className="text-xs text-muted-foreground">
            Most events run two or three: a regular window, a late one that adds a fee on top, and
            sometimes a door window for the seminar only.
          </p>
        </div>
        <RepeatingList
          items={windows}
          empty="No windows yet, so nobody could enter."
          addLabel="Add a window"
          onAdd={() =>
            onChange({
              registrationWindows: [
                ...windows,
                {
                  id: `window-${windows.length + 1}`,
                  label: "",
                  opensAt: draft.year ? `${draft.year}-01-01` : "",
                  closesAt: draft.year ? `${draft.year}-12-31` : "",
                  lateFeePerEvent: 0,
                  mealsEnabled: true,
                  allowedDayIds: days.map((d) => d.id),
                },
              ],
            })
          }
          onRemove={(i) =>
            onChange({ registrationWindows: windows.filter((_, k) => k !== i) })
          }
        >
          {(w, i) => (
            <div className="space-y-4">
              <TextField
                label="Name"
                value={w.label}
                placeholder="Regular registration"
                onChange={(label) => setWindow(i, { label })}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="Opens"
                  type="date"
                  value={w.opensAt}
                  onChange={(opensAt) => setWindow(i, { opensAt })}
                />
                <TextField
                  label="Closes"
                  type="date"
                  value={w.closesAt}
                  onChange={(closesAt) => setWindow(i, { closesAt })}
                />
              </div>
              {/*
                Named as an addition, not as a price. "Surcharge per chargeable
                day" was read as *the* price of a day in that window, which is
                the opposite of what it does — it is added on top of whatever
                the day already costs, and it is the price list that says what
                that is.
              */}
              <MoneyField
                label="Late fee to add per chargeable day"
                hint={
                  <>
                    <strong>Added to the price, not instead of it.</strong> A day priced at $50 in a
                    window with a $10 late fee costs $60. Zero for a regular window. Charged once
                    per day entered, not once per entry.
                  </>
                }
                cents={w.lateFeePerEvent}
                onChange={(lateFeePerEvent) => setWindow(i, { lateFeePerEvent })}
              />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={w.mealsEnabled}
                  onCheckedChange={(v) => setWindow(i, { mealsEnabled: v === true })}
                />
                Meals can still be ordered in this window
              </label>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Days this window sells</p>
                {days.length === 0 && (
                  <p className="text-xs text-muted-foreground">Add days first.</p>
                )}
                <div className="flex flex-wrap gap-3">
                  {days.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={w.allowedDayIds.includes(d.id)}
                        onCheckedChange={(v) =>
                          setWindow(i, {
                            allowedDayIds:
                              v === true
                                ? [...w.allowedDayIds, d.id]
                                : w.allowedDayIds.filter((id) => id !== d.id),
                          })
                        }
                      />
                      {d.label || d.id}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
        </RepeatingList>
      </section>
    </div>
  );
}
