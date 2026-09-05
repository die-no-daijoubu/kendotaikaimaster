"use client";

import * as React from "react";

import { Label } from "@/components/ui/label";
import { LABELS } from "@/lib/branding";
import { isDayPrice } from "@/lib/setup/model";
import type { SetupDraft } from "@/lib/setup/model";

import { MoneyField, RepeatingList, TextField } from "./fields";

type Day = NonNullable<SetupDraft["days"]>[number];
type Venue = NonNullable<SetupDraft["venues"]>[number];
type Price = NonNullable<SetupDraft["prices"]>[number];

/** Lowercase-kebab, matching the id rule the config schema enforces. */
function slug(input: string, fallback: string): string {
  const s = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return s || fallback;
}

/**
 * The days, and the places they happen.
 *
 * **Venues are in this step rather than their own.** Nobody thinks about a
 * venue except as "where Saturday is", and a separate step for two addresses
 * makes the rail longer without making the question clearer.
 */
export function WeekendStep({
  draft,
  onChange,
}: {
  draft: SetupDraft;
  onChange: (patch: Partial<SetupDraft>) => void;
}) {
  const venues = draft.venues ?? [];
  const days = draft.days ?? [];
  // The draft always carries a year — the shell seeds it from the live
  // tournament year before the first render. The fallback is only for a draft
  // hand-edited in Firestore, and deliberately not `new Date()`: this codebase
  // keeps calendar dates as strings and never lets one through a Date.
  const year = draft.year ?? "";

  const setVenue = (i: number, patch: Partial<Venue>) => {
    const next = venues.map((v, k) => (k === i ? { ...v, ...patch } : v));
    onChange({ venues: next });
  };
  const prices = draft.prices ?? [];

  const setDay = (i: number, patch: Partial<Day>) => {
    const next = days.map((d, k) => (k === i ? { ...d, ...patch } : d));
    /*
     * Renaming a day renames its id, and the price that names it has to follow
     * or it becomes a row pointing at a day that no longer exists.
     */
    const was = days[i]?.id;
    const now = next[i]?.id;
    const repriced =
      was && now && was !== now
        ? prices.map((p) => (isDayPrice(p, was) ? { ...p, dayIds: [now] } : p))
        : prices;
    onChange({ days: next, ...(repriced === prices ? {} : { prices: repriced }) });
  };

  /** The price row that belongs to one day, if it has one yet. */
  const priceFor = (dayId: string): Price | undefined =>
    prices.find((p) => isDayPrice(p, dayId));

  /**
   * Set a day's price, creating the row the first time.
   *
   * `kind: "event-day"` with exactly this one day is what `isDayPrice` reads,
   * so a row written here is one this screen can find again — and one the money
   * step deliberately does not show.
   */
  const setDayPrice = (day: Day, patch: Partial<Price>) => {
    const existing = priceFor(day.id);
    if (existing) {
      onChange({
        prices: prices.map((p) => (p === existing ? { ...p, ...patch } : p)),
      });
      return;
    }
    onChange({
      prices: [
        ...prices,
        {
          id: `day-${day.id}`,
          label: day.label || day.id,
          kind: "event-day" as const,
          amountCents: 0,
          dayIds: [day.id],
          active: true,
          order: (prices.length + 1) * 10,
          ...patch,
        },
      ],
    });
  };

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium">Venues</h3>
          <p className="text-xs text-muted-foreground">
            Everywhere the weekend happens. The address is printed and used to show a map link.
          </p>
        </div>
        <RepeatingList
          items={venues}
          empty="No venues yet."
          addLabel="Add a venue"
          onAdd={() =>
            onChange({
              venues: [...venues, { id: `venue-${venues.length + 1}`, name: "", address: "" }],
            })
          }
          onRemove={(i) => onChange({ venues: venues.filter((_, k) => k !== i) })}
        >
          {(v, i) => (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Name"
                value={v.name}
                placeholder="Riverside Sports Hall"
                onChange={(name) =>
                  setVenue(i, { name, id: slug(name, `venue-${i + 1}`) })
                }
              />
              <TextField
                label="Address"
                value={v.address}
                placeholder="100 Example Road, Springfield"
                onChange={(address) => setVenue(i, { address })}
              />
            </div>
          )}
        </RepeatingList>
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium">Days</h3>
          <p className="text-xs text-muted-foreground">
            One per day of the weekend. A day marked <em>tournament</em> is one that has brackets;
            everything else — seminar, godogeiko, jigeiko — is a seminar day with its own name.
          </p>
        </div>
        <RepeatingList
          items={days}
          empty="No days yet."
          addLabel="Add a day"
          onAdd={() =>
            onChange({
              days: [
                ...days,
                {
                  id: `day-${days.length + 1}`,
                  label: "",
                  date: `${year}-01-01`,
                  kind: "seminar" as const,
                },
              ],
            })
          }
          onRemove={(i) => {
            // The day's own price goes with it. Left behind it would be a row
            // naming a day that no longer exists, which `configProblems`
            // reports and nobody can find to fix.
            const gone = days[i]?.id;
            onChange({
              days: days.filter((_, k) => k !== i),
              prices: prices.filter((p) => !isDayPrice(p, gone)),
            });
          }}
        >
          {(d, i) => (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="What is it called?"
                  hint="What a competitor reads."
                  value={d.label}
                  placeholder="Saturday — Kendo Seminar & Godogeiko"
                  onChange={(label) => setDay(i, { label, id: slug(label, `day-${i + 1}`) })}
                />
                <TextField
                  label="Date"
                  type="date"
                  value={d.date}
                  onChange={(date) => setDay(i, { date })}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>What happens</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    value={d.kind}
                    onChange={(e) => setDay(i, { kind: e.target.value as Day["kind"] })}
                  >
                    <option value="seminar">Seminar — no brackets</option>
                    <option value="tournament">Tournament — brackets and scoring</option>
                    <option value="shinsa">{LABELS.Shinsa} — the promotion exam</option>
                  </select>
                  {/* Only offered on the other two. A day whose *kind* is the
                      exam does not also need a flag saying an exam runs on it,
                      and offering one invites somebody to turn it off. */}
                  {d.kind !== "shinsa" && (
                    <label className="flex items-center gap-2 pt-1 text-sm text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={d.hasShinsa ?? false}
                        onChange={(e) =>
                          // Omitted rather than stored false: Firestore rejects
                          // `undefined`, and a `false` on every day that never
                          // had an exam is noise in the document.
                          setDay(i, { hasShinsa: e.target.checked || undefined })
                        }
                      />
                      A {LABELS.shinsa} runs alongside this day
                    </label>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>Where</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    value={d.venueId ?? ""}
                    onChange={(e) => setDay(i, { venueId: e.target.value || undefined })}
                  >
                    <option value="">Not decided yet</option>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name || v.id}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <TextField
                  label="Doors open"
                  type="time"
                  value={d.doorsOpen ?? ""}
                  onChange={(v) => setDay(i, { doorsOpen: v || undefined })}
                />
                <TextField
                  label="Starts"
                  type="time"
                  value={d.startsAt ?? ""}
                  onChange={(v) => setDay(i, { startsAt: v || undefined })}
                />
                <TextField
                  label="Finishes"
                  type="time"
                  value={d.endsAt ?? ""}
                  onChange={(v) => setDay(i, { endsAt: v || undefined })}
                />
              </div>

              {/*
                What the day costs, on the day.

                This used to be three screens later, on a price list that named
                days by id — so an organizer who had just decided what Saturday
                *is* had to go and find Saturday again to say what it costs.
                Bundles and everything somebody sells alongside the event are
                still on the money step, because neither is a property of a day.
              */}
              <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                <MoneyField
                  label="What it costs"
                  hint="Zero for a day nobody is charged for."
                  cents={priceFor(d.id)?.amountCents ?? 0}
                  onChange={(amountCents) => setDayPrice(d, { amountCents })}
                />
                <MoneyField
                  label="Youth price"
                  hint="Leave at zero if there is no youth rate."
                  cents={priceFor(d.id)?.youthAmountCents ?? 0}
                  onChange={(v) =>
                    setDayPrice(d, { youthAmountCents: v > 0 ? v : undefined })
                  }
                />
              </div>
            </div>
          )}
        </RepeatingList>
      </section>
    </div>
  );
}
