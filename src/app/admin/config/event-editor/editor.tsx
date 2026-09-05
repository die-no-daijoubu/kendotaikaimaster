"use client";

/**
 * The editor, its venues and its hotels.
 *
 * Split out of `event-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AddressField } from "@/components/address-field";
import { Field, Problems, SaveBar, TextField, useDraft } from "@/components/admin/editor";
import { formatRange } from "@/lib/dates";
import type { Hotel, Venue } from "@/types";
import { saveSettingsAction } from "../actions";
import { AgeCard, DaysCard, EntryCard, RulesCard, RunningCard } from "./cards";
import { slugify, type EventDraft } from "./draft";

export function EventEditor({
  settings,
  previousTournamentNumber,
  previousSeminarNumber,
  dojosWithContact,
}: {
  settings: EventDraft;
  /** Last year's own numbers, shown as a check against typing this year's. */
  previousTournamentNumber?: number;
  previousSeminarNumber?: number;
  /**
   * How many clubs have somebody who could act for them.
   *
   * Passed in rather than fetched, because this is a client component and the
   * answer is a Firestore read. Only ever used to warn: choosing "the dojo
   * enters everyone" on an event where no club has a contact is a choice with
   * no way to act on it, and the moment to say so is while it is being made.
   */
  dojosWithContact: number;
}) {
  const draft = useDraft<EventDraft>(settings, (value) => saveSettingsAction(value), {
    successMessage: "Configuration saved",
  });

  const patch = (next: Partial<EventDraft>) => draft.set((c) => ({ ...c, ...next }));
  const v = draft.value;

  const dates = [...v.days.map((d) => d.date)].sort();

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>The event</CardTitle>
          <CardDescription>
            {dates.length > 1
              ? formatRange(dates[0], dates[dates.length - 1])
              : dates[0] ?? "No dates set"}
            {" · "}
            {v.tournamentNumber}
            {ordinal(v.tournamentNumber)} tournament, {v.seminarNumber}
            {ordinal(v.seminarNumber)} seminar
            <br />
            {/*
              Says where the date came from. It is derived from the day list
              below, not typed here, and every year somebody will look for a
              "dates" field on this card and not find one.
            */}
            <span className="text-xs">
              The dates come from <strong>Days and times</strong> below — set each day&rsquo;s date
              there and this follows.
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextField
            label="Tournament number"
            value={String(v.tournamentNumber)}
            onChange={(value) => patch({ tournamentNumber: Number(value.replace(/\D/g, "")) || 0 })}
            hint={
              previousTournamentNumber != null
                ? `Previous: ${previousTournamentNumber}${ordinal(previousTournamentNumber)}`
                : "Which edition this is. Printed on the site and the program."
            }
          />
          <TextField
            label="Seminar number"
            value={String(v.seminarNumber)}
            onChange={(value) => patch({ seminarNumber: Number(value.replace(/\D/g, "")) || 0 })}
            hint={
              previousSeminarNumber != null
                ? `Previous: ${previousSeminarNumber}${ordinal(previousSeminarNumber)}`
                : "Counted separately from the tournament number."
            }
          />
          <TextField
            label="Contact address"
            type="email"
            value={v.contactEmail}
            onChange={(contactEmail) => patch({ contactEmail })}
            className="sm:col-span-2"
            hint="Printed on the site and used as the reply-to on every email."
          />
        </CardContent>
      </Card>

      <VenuesCard venues={v.venues} onChange={(venues) => patch({ venues })} />

      <HotelsCard hotels={v.hotels ?? []} onChange={(hotels) => patch({ hotels })} />

      <DaysCard
        days={v.days}
        venues={v.venues}
        onChange={(days) =>
          patch({
            days,
            // A removed day cannot go on being the active one.
            activeDayId: days.some((d) => d.id === v.activeDayId) ? v.activeDayId : null,
          })
        }
      />

      <AgeCard
        cutoff={v.ageCutoffDate}
        options={v.ageOptions}
        firstDay={dates[0]}
        onChange={(next) => patch(next)}
      />

      <RulesCard
        bringNote={v.bringNote}
        entryRules={v.entryRules}
        teamRulesNote={v.teamRulesNote}
        changesNote={v.changesNote}
        dojoReviewNote={v.dojoReviewNote}
        onChange={(next) => patch(next)}
      />

      <EntryCard draft={v} patch={patch} dojosWithContact={dojosWithContact} />

      <RunningCard draft={v} patch={patch} />

      {/*
        Outside a Card on purpose. `Card` sets `overflow-hidden`, which silently
        stops `position: sticky` working on anything inside it — and a save
        button five cards down that does not follow you is a save button nobody
        finds. Somebody typed the real March dates into the day list, scrolled
        past this, and left believing the app had ignored them.
      */}
      <Problems problems={draft.problems} />
      <SaveBar draft={draft} label="Save configuration" sticky />
    </div>
  );
}

function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return "th";
  return ["th", "st", "nd", "rd"][n % 10] ?? "th";
}

// ─────────────────────────────────────────────────────────────────────────────
// Venues
// ─────────────────────────────────────────────────────────────────────────────

function VenuesCard({
  venues,
  onChange,
}: {
  venues: Venue[];
  onChange: (venues: Venue[]) => void;
}) {
  const update = (i: number, patch: Partial<Venue>) =>
    onChange(venues.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Venues</CardTitle>
        <CardDescription>
          A day can be held at a different venue from the rest of the event.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {venues.map((venue, i) => (
          <div key={venue.id || i} className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
            <TextField
              label="Name"
              value={venue.name}
              onChange={(name) =>
                update(i, { name, ...(venue.id ? {} : { id: slugify(name) }) })
              }
              className="min-w-52 flex-1"
              placeholder="Northgate Community Gym"
            />
            <Field label="Address" className="min-w-64 flex-[2]">
              {(id) => (
                <AddressField
                  id={id}
                  value={venue.address}
                  onChange={(address) => update(i, { address })}
                  bias="local"
                  placeholder="42 Sample Street, Northgate, IL"
                />
              )}
            </Field>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${venue.name || "venue"}`}
              onClick={() => onChange(venues.filter((_, j) => j !== i))}
            >
              <Trash2 className="size-3.5 text-muted-foreground" />
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange([...venues, { id: "", name: "", address: "" }])}
        >
          <Plus className="size-3.5" />
          Add venue
        </Button>
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Hotels
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Hotels with a negotiated rate.
 *
 * Separate from venues even though both are buildings with addresses, because
 * nothing else in the app treats them alike: a venue holds an event day and is
 * referenced by id from the day list, while a hotel is a link and a deadline
 * that competitors act on themselves. Merging them would put a venue dropdown
 * on the day editor containing the Marriott.
 *
 * The booking deadline is the field that matters most and the one most likely
 * to go stale — it is usually weeks before the tournament, and the whole point
 * of a group rate is that it stops working. It is shown next to the rate rather
 * than tucked in a note for that reason.
 */
function HotelsCard({
  hotels,
  onChange,
}: {
  hotels: Hotel[];
  onChange: (hotels: Hotel[]) => void;
}) {
  const update = (i: number, patch: Partial<Hotel>) =>
    onChange(hotels.map((h, j) => (j === i ? { ...h, ...patch } : h)));

  /** Blank rather than absent — the schema rejects `""` for an optional url. */
  const set = (i: number, key: keyof Hotel, value: string) =>
    update(i, { [key]: value.trim() === "" ? undefined : value });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hotels</CardTitle>
        <CardDescription>
          Where visiting dojos stay, and the rate they can book at. Optional — leave it empty in a
          year with no arrangement rather than listing a hotel at rack rate.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {hotels.map((hotel, i) => (
          <div key={hotel.id || i} className="space-y-3 rounded-lg border p-3">
            <div className="flex flex-wrap items-end gap-3">
              <TextField
                label="Hotel"
                value={hotel.name}
                onChange={(name) =>
                  update(i, { name, ...(hotel.id ? {} : { id: slugify(name) }) })
                }
                className="min-w-52 flex-1"
                placeholder="Riverside Grand Hotel"
              />
              <Field label="Address" className="min-w-64 flex-[2]">
                {(fieldId) => (
                  <AddressField
                    id={fieldId}
                    value={hotel.address}
                    onChange={(address) => update(i, { address })}
                    bias="local"
                    placeholder="200 Example Avenue, Springfield, MA"
                  />
                )}
              </Field>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${hotel.name || "hotel"}`}
                onClick={() => onChange(hotels.filter((_, j) => j !== i))}
              >
                <Trash2 className="size-3.5 text-muted-foreground" />
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <TextField
                label="Booking link"
                value={hotel.url ?? ""}
                onChange={(url) => set(i, "url", url)}
                className="sm:col-span-2"
                placeholder="https://…"
                hint="Best if the group code is already in the link"
              />
              <TextField
                label="Group rate"
                value={hotel.rate ?? ""}
                onChange={(rate) => set(i, "rate", rate)}
                placeholder="$149/night + tax"
              />
              <TextField
                label="Rate code"
                value={hotel.rateCode ?? ""}
                onChange={(code) => set(i, "rateCode", code)}
                placeholder="EVENT2026"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
              <TextField
                label="Book by"
                type="date"
                value={hotel.bookByDate ?? ""}
                onChange={(date) => set(i, "bookByDate", date)}
                hint="The rate stops working"
              />
              <TextField
                label="Note"
                value={hotel.note ?? ""}
                onChange={(note) => set(i, "note", note)}
                placeholder="Optional — shuttle, parking, distance to the hall"
              />
            </div>
          </div>
        ))}

        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange([...hotels, { id: "", name: "", address: "" }])}
        >
          <Plus className="size-3.5" />
          Add hotel
        </Button>
      </CardContent>
    </Card>
  );
}
