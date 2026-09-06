"use client";

/**
 * Days, ages, rules and how the day is run.
 *
 * Split out of `event-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Choice, TextField } from "@/components/admin/editor";
import { LABELS } from "@/lib/branding";
import { weekdayName } from "@/lib/dates";
import { PUBLIC_SURFACES, PUBLIC_SURFACE_LABEL } from "@/lib/publication";
import { cn } from "@/lib/utils";
import type { AgeOption, EventDay, TournamentSettings, Venue } from "@/types";
import { DAY_KINDS, PHASES, slugify, type EventDraft } from "./draft";

// ─────────────────────────────────────────────────────────────────────────────
// Days
// ─────────────────────────────────────────────────────────────────────────────

export function DaysCard({
  days,
  venues,
  onChange,
}: {
  days: EventDay[];
  venues: Venue[];
  onChange: (days: EventDay[]) => void;
}) {
  const update = (i: number, patch: Partial<EventDay>) =>
    onChange(days.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const venueOptions = [
    { value: "none", label: "Not set yet" },
    ...venues.filter((v) => v.id).map((v) => ({ value: v.id, label: v.name || v.id })),
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Days and times</CardTitle>
        <CardDescription>
          Prices and registration windows are both attached to these days by id, so an existing
          day keeps its id however its label changes. A day&rsquo;s own Note below is where
          anything true of just that day belongs — parking, &ldquo;the gym will be vacated by
          6pm&rdquo; — rather than in Rules and instructions further down, which is about the
          whole event.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {days.map((day, i) => (
          <div key={day.id || i} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {day.id && (
                  <Badge variant="outline" className="font-mono text-xs font-normal">
                    {day.id}
                  </Badge>
                )}
                {day.date && (
                  <span className="text-xs text-muted-foreground">{weekdayName(day.date)}</span>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${day.label || "day"}`}
                onClick={() => onChange(days.filter((_, j) => j !== i))}
              >
                <Trash2 className="size-3.5 text-muted-foreground" />
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <TextField
                label="Label"
                value={day.label}
                onChange={(label) =>
                  // A day's id is frozen once it exists — see the card
                  // description. Only a brand-new day tracks its label.
                  update(i, { label, ...(day.id ? {} : { id: slugify(label).slice(0, 12) }) })
                }
                placeholder="Sunday — Kendo Tournament"
                className="sm:col-span-2"
              />
              <TextField
                label="Date"
                type="date"
                value={day.date}
                onChange={(date) => update(i, { date })}
              />
              <TextField
                label="Doors open"
                type="time"
                value={day.doorsOpen ?? ""}
                onChange={(doorsOpen) => update(i, { doorsOpen: doorsOpen || undefined })}
              />
              <Choice
                label="Kind"
                value={day.kind}
                options={DAY_KINDS}
                onChange={(kind) => update(i, { kind })}
              />
              {/*
                The advertised hours, beside the doors rather than in the Note
                below. The Note is prose and the 2026 Friday one had already
                grown a second copy of the doors time in it; a structured field
                next to a free-text box is duplicated into the box unless the
                box has nothing left to say.
              */}
              <TextField
                label="Starts"
                type="time"
                value={day.startsAt ?? ""}
                onChange={(startsAt) => update(i, { startsAt: startsAt || undefined })}
              />
              <TextField
                label="Finishes"
                type="time"
                value={day.endsAt ?? ""}
                onChange={(endsAt) => update(i, { endsAt: endsAt || undefined })}
              />
              <Choice
                label="Venue"
                value={day.venueId ?? "none"}
                options={venueOptions}
                onChange={(venueId) => update(i, { venueId: venueId === "none" ? undefined : venueId })}
                className="sm:col-span-2"
              />
            </div>

            {/* Only offered on the other two kinds. A day whose kind *is*
                the exam does not also need a flag saying one runs on it, and
                offering the checkbox there invites somebody to clear it. */}
            {day.kind !== "shinsa" && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={day.hasShinsa ?? false}
                  // Omitted rather than stored false: Firestore rejects
                  // `undefined`, and `false` on every day that never had an
                  // exam is noise in the document.
                  onChange={(e) => update(i, { hasShinsa: e.target.checked || undefined })}
                />
                A {LABELS.shinsa} runs alongside this day
              </label>
            )}

            {!day.venueId && (
              <p className="text-xs text-muted-foreground">
                Leaving the venue unset is supported — the public page will simply not mention a
                location for this day until one is confirmed.
              </p>
            )}

            {!day.startsAt && (
              <p className="text-xs text-muted-foreground">
                Starts and Finishes are the hours you advertise — &ldquo;9:00 AM to 4:00
                PM&rdquo;. Leave them blank and the day shows only when the doors open. They are
                not the running order: that is derived from what the courts actually do.
              </p>
            )}

            <TextField
              label="Note"
              value={day.note ?? ""}
              onChange={(note) => update(i, { note: note || undefined })}
              placeholder="Optional — shown with the day on the public schedule"
            />
          </div>
        ))}

        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            onChange([
              ...days,
              {
                id: "",
                label: "",
                date: "",
                kind: "seminar",
              },
            ])
          }
        >
          <Plus className="size-3.5" />
          Add day
        </Button>
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The age question
// ─────────────────────────────────────────────────────────────────────────────

export function AgeCard({
  cutoff,
  options,
  firstDay,
  onChange,
}: {
  cutoff: string;
  options: AgeOption[];
  firstDay: string | undefined;
  onChange: (next: { ageCutoffDate?: string; ageOptions?: AgeOption[] }) => void;
}) {
  const [open, setOpen] = React.useState(false);

  const sorted = [...options].sort((a, b) => a.order - b.order);
  const update = (id: string, patch: Partial<AgeOption>) =>
    onChange({ ageOptions: options.map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  const numeric = (value: string) => {
    const digits = value.replace(/\D/g, "");
    return digits === "" ? undefined : Number(digits);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>The age question</CardTitle>
        <CardDescription>
          Age is asked as a choice, not a number. A youth&rsquo;s exact age decides their division —
          13 and 15 are different divisions — while an adult&rsquo;s age only decides whether the
          senior divisions are open, so adults pick a band.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <TextField
          label="Age as of"
          type="date"
          value={cutoff}
          onChange={(ageCutoffDate) => onChange({ ageCutoffDate })}
          className="max-w-56"
          hint={
            firstDay && cutoff > firstDay
              ? "This falls after the event starts, which asks competitors to predict a birthday."
              : "About ten days before the event, matching how the form has always been worded."
          }
        />

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          aria-expanded={open}
        >
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
          {options.length} choices offered
        </button>

        {open && (
          <div className="space-y-2">
            {sorted.map((option) => (
              <div key={option.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                <Input
                  aria-label="Age label"
                  value={option.label}
                  onChange={(e) => update(option.id, { label: e.target.value })}
                  className="h-8 min-w-40 flex-1"
                />
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span>from</span>
                  <Input
                    aria-label={`${option.label} youngest`}
                    inputMode="numeric"
                    value={String(option.minYears)}
                    onChange={(e) => update(option.id, { minYears: numeric(e.target.value) ?? 0 })}
                    className="h-8 w-14 text-center tabular-nums"
                  />
                  <span>to</span>
                  <Input
                    aria-label={`${option.label} oldest`}
                    inputMode="numeric"
                    placeholder="∞"
                    value={option.maxYears == null ? "" : String(option.maxYears)}
                    onChange={(e) => update(option.id, { maxYears: numeric(e.target.value) })}
                    className="h-8 w-14 text-center tabular-nums"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${option.label}`}
                  onClick={() =>
                    onChange({ ageOptions: options.filter((o) => o.id !== option.id) })
                  }
                >
                  <Trash2 className="size-3.5 text-muted-foreground" />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onChange({
                  ageOptions: [
                    ...options,
                    {
                      id: `age-${Date.now().toString(36)}`,
                      label: "",
                      minYears: 0,
                      order: Math.max(0, ...options.map((o) => o.order)) + 10,
                    },
                  ],
                })
              }
            >
              <Plus className="size-3.5" />
              Add choice
            </Button>
            <p className="text-xs text-muted-foreground">
              An empty upper bound means open-ended, such as &ldquo;50 and over&rdquo;. Bands may
              overlap: somebody whose age falls in two of them is offered the divisions both
              open.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Rules and instructions
// ─────────────────────────────────────────────────────────────────────────────

type RulesDraft = Pick<
  TournamentSettings,
  "bringNote" | "entryRules" | "teamRulesNote" | "changesNote" | "dojoReviewNote"
>;

/**
 * The flyer's rules and instructions, as free text the organizer pastes.
 *
 * Nothing here renders on the public site yet does that. Every
 * field is optional and none is seeded: a blank box means the section will
 * not appear at all, which is the point. Nothing invents placeholder copy on
 * the organizer's behalf.
 */
export function RulesCard({
  bringNote,
  entryRules,
  teamRulesNote,
  changesNote,
  dojoReviewNote,
  onChange,
}: RulesDraft & {
  onChange: (next: Partial<RulesDraft>) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rules and instructions</CardTitle>
        <CardDescription>
          The organizer&rsquo;s own words. Leave any box blank and its section simply will not
          appear — never a placeholder. Nothing is seeded here on purpose; paste the real text
          when it is ready. Not shown on the public site yet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">What to bring</p>
          <Textarea
            value={bringNote ?? ""}
            onChange={(e) => onChange({ bringNote: e.target.value || undefined })}
            placeholder="Please bring a set of bokuto for the seminar. People without bogu can participate in the non-bogu portions."
            rows={3}
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Rules for entering</p>
          <Textarea
            value={(entryRules ?? []).join("\n")}
            onChange={(e) => {
              const rules = e.target.value
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean);
              onChange({ entryRules: rules.length ? rules : undefined });
            }}
            placeholder={
              "One individual and one team division per person\nUnranked adults may enter with their sensei's permission\n9 and under may enter with their sensei's permission\nEach dojo brings its own tasuki\nDivisions are subject to change based on the numbers entered"
            }
            rows={5}
          />
          <p className="text-xs text-muted-foreground">
            One rule per line. Shown as an ordered list, in the order typed here.
          </p>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Team composition</p>
          <Textarea
            value={teamRulesNote ?? ""}
            onChange={(e) => onChange({ teamRulesNote: e.target.value || undefined })}
            placeholder="How a team may be made up — dojo mixing, minimum and maximum members, and anything else a captain needs to know before entering one."
            rows={3}
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Changes notice</p>
          <Textarea
            value={changesNote ?? ""}
            onChange={(e) => onChange({ changesNote: e.target.value || undefined })}
            placeholder="There may be changes to the precise time or location of events. Please check your email for any updates."
            rows={2}
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Dojo review window</p>
          <Textarea
            value={dojoReviewNote ?? ""}
            onChange={(e) => onChange({ dojoReviewNote: e.target.value || undefined })}
            placeholder="The per-dojo roster review list and the 24-hour window to flag a correction before it is final."
            rows={3}
          />
        </div>
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Running the day, and publishing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Who may enter, and whose signature is on the waiver.
 *
 * Its own card rather than a row inside "Running and publishing", because the
 * two questions on it are the only ones on this screen that change what a
 * *visitor* can do. Everything else here is the shape of the event; this is who
 * is allowed to put somebody into it.
 *
 * Both are native selects. `Choice`'s `native` prop is documented as being for
 * "the field that decides who referees, who is in a division and who pays the
 * entry fee" — a setting that closes the public registration form, and one that
 * decides whether a club may assert a signature on somebody's behalf, are
 * squarely in that class and have to be exercisable by a smoke test.
 *
 * The waiver question is drawn only when it can matter. On an event running
 * self-registration nobody is ever entered by a club, so the answer changes
 * nothing — and an organizer choosing between two policies that have no effect
 * is being asked to make a decision the app will then ignore.
 */
export function EntryCard({
  draft,
  patch,
  dojosWithContact,
}: {
  draft: EventDraft;
  patch: (next: Partial<EventDraft>) => void;
  /** Clubs with somebody who could act for them. See the warning below. */
  dojosWithContact: number;
}) {
  const mode = draft.registrationMode ?? "individual";
  const showsWaiverChoice = mode === "dojo" || mode === "both";
  /**
   * The choice has been made and nobody can act on it.
   *
   * `applySetup` deletes every sample dojo and only the public form's
   * "Other — Not Listed" creates one automatically, so a from-scratch event
   * switched to `dojo` has no clubs, no contacts and a closed form. Nothing
   * errors; registration simply cannot happen, and the organizer finds out
   * when somebody tells them. Said here because this is where the choice is
   * made — the dashboard row says the same thing afterwards.
   */
  const stranded = showsWaiverChoice && dojosWithContact === 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Who enters</CardTitle>
        <CardDescription>
          Whether people enter themselves, their club enters them, or both. Changing this changes
          what a visitor to the registration page is offered.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <Choice
          native
          label="Who may create a registration"
          value={mode}
          options={[
            { value: "individual", label: "People enter themselves" },
            { value: "dojo", label: "Their dojo enters them" },
            { value: "both", label: "Either" },
          ]}
          onChange={(registrationMode) => patch({ registrationMode })}
          hint={
            mode === "dojo"
              ? "The public registration form is closed. It explains that entries come through the dojo and points at the roster portal, so nobody is left with nowhere to go."
              : mode === "both"
                ? "Both paths are open at once. Somebody unattached to a listed club can still enter themselves."
                : "Only the public form. A club representative sees their roster, and no way to add to it."
          }
        />

        {stranded && (
          <div className="rounded-lg border border-warn/50 bg-warn/10 p-3 text-sm">
            <p className="font-medium">No club can act on this yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              A representative is somebody whose <strong>verified</strong>{" "}
              {/*
                `{" "}` rather than a plain space. JSX drops the space between a
                closing tag and a text node that wraps to the next line.
              */}
              email address is on their club&rsquo;s contact list, and no dojo currently has one.
              So nobody can enter anybody.{" "}
              {mode === "dojo" &&
                "The public form is closed in this mode as well, so there is currently no way in at all. "}
              Add a dojo and a contact on the Dojos screen. Your own address works: signing in
              with Google verifies it, so you can act as a representative to try this out.
            </p>
          </div>
        )}

        {showsWaiverChoice && (
          <Choice
            native
            label="How a club hands its members over"
            value={draft.dojoEntryMethod ?? "form"}
            options={[
              { value: "form", label: "They type them into the app" },
              { value: "spreadsheet", label: "They send a spreadsheet" },
            ]}
            onChange={(dojoEntryMethod) => patch({ dojoEntryMethod })}
            hint={
              (draft.dojoEntryMethod ?? "form") === "spreadsheet"
                ? "Typing in one at a time is closed and a file is uploaded instead — by the representative, or by you on their behalf. They get a template carrying this event's own days, ages, meals and divisions, so the words in their file are the words the app expects. Rows still land as cards to check before anything is entered."
                : "A representative adds one card at a time on their roster page. No file is accepted, so there is only ever one source for a club's entries."
            }
          />
        )}

        {showsWaiverChoice && (
          <Choice
            native
            label="How a dojo-entered person's waiver is signed"
            value={draft.dojoEntryWaiver ?? "electronic"}
            options={[
              { value: "electronic", label: "Each person signs for themselves" },
              { value: "paper", label: "The club collects signed paper forms" },
            ]}
            onChange={(dojoEntryWaiver) => patch({ dojoEntryWaiver })}
            hint={
              (draft.dojoEntryWaiver ?? "electronic") === "paper"
                ? "The representative types the name as written on each signed form and confirms they have it. Entries are complete immediately, and this rests on trusting a representative the way the door desk already trusts an organizer. The paper is the record; what is stored is the index to it."
                : "The representative enters everyone; each person is emailed a link and signs in their own browser, against an address they have proved they control. The strongest signature this app can take, and the cost is that an entry is not complete on the day it is submitted. Both the club and the organizers can see who is outstanding."
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

export function RunningCard({
  draft,
  patch,
}: {
  draft: EventDraft;
  patch: (next: Partial<EventDraft>) => void;
}) {
  const phase = PHASES.find((p) => p.value === draft.phase);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Running and publishing</CardTitle>
        <CardDescription>
          Nothing is public until it is switched on here. Publishing brackets before they are
          checked is the mistake this exists to prevent.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice
            label="Phase"
            value={draft.phase}
            options={PHASES.map((p) => ({ value: p.value, label: p.label }))}
            onChange={(phaseValue) => patch({ phase: phaseValue })}
            hint={phase?.detail}
          />
          <Choice
            label="Active day"
            value={draft.activeDayId ?? ""}
            options={[
              { value: "", label: "None" },
              ...draft.days.filter((d) => d.id).map((d) => ({ value: d.id, label: d.label || d.id })),
            ]}
            onChange={(value) => patch({ activeDayId: value === "" ? null : value })}
            hint="Which day the court boards and scorekeeper screens are showing."
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Host dojos</p>
          <Textarea
            value={draft.hostDojoIds.join(", ")}
            onChange={(e) =>
              patch({
                hostDojoIds: e.target.value
                  .split(",")
                  .map((s) => s.trim().toUpperCase())
                  .filter(Boolean),
              })
            }
            placeholder="AKC, ORC, BUK, HKC"
            rows={2}
          />
          <p className="text-xs text-muted-foreground">
            Three-letter abbreviations, comma separated. Members of these dojos see the volunteer
            questions and the organizers&rsquo; dinner RSVP.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Published to the public site</p>
          {/*
            The same switches as `/admin/settings`, drawn from `PUBLIC_SURFACES`
            rather than from a second hand-written list. This block held its own
            array of five added a sixth surface, at which
            point the two screens would have disagreed about what "published"
            means — and this one saves the whole `published` object, so the
            screen with the shorter list is the one that quietly wins.

            Scores is a plain on/off here on purpose. Its detail level is an
            editorial decision that belongs with the copy explaining it, and
            `/admin/settings` is where that copy lives; this screen is the
            event's shape, where a switch is a switch.
          */}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PUBLIC_SURFACES.map((key) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                <Switch
                  checked={draft.published[key] ?? false}
                  onCheckedChange={(on) =>
                    patch({ published: { ...draft.published, [key]: on } })
                  }
                />
                <span>{PUBLIC_SURFACE_LABEL[key]}</span>
              </label>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
