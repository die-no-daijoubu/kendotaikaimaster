"use client";

import * as React from "react";
import { Archive, CalendarPlus, Check, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Choice, Problems, SaveBar, TextField, useDraft } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { PUBLIC_SURFACES, type PublicSurface } from "@/lib/publication";
import { cn } from "@/lib/utils";
import type { ScoresDetail, TournamentSettings } from "@/types";

import {
  archiveYearAction,
  createYearAction,
  savePublishTogglesAction,
  setActiveYearAction,
} from "./actions";

/**
 * The year, what is public, and closing a year out.
 *
 * Three sections that all look like settings and are not: each one changes what
 * the outside world sees or which tree the whole app writes to. So none of them
 * autosave, none of them share a Save button, and each says in words what it is
 * about to do before it does it.
 */

export interface YearRow {
  year: string;
  isActive: boolean;
  phase?: TournamentSettings["phase"];
  divisionCount: number;
  registrationCount: number;
  archived: boolean;
  /** Its archive was transcribed from a spreadsheet, not recorded here. */
  archiveImported?: boolean;
}

type Published = TournamentSettings["published"];

/**
 * What the block edits: the switches, plus the one setting that is not a switch.
 *
 * `scoresDetail` lives beside `published` on the settings document and is
 * flattened into one draft here because the organizer sets it with **one
 * control** — Off / Results only / Full marks. `savePublishToggles` splits it
 * back out. The reason it cannot simply be a third value of the switch is on
 * `TournamentSettings["scoresDetail"]`.
 */
export type PublishDraft = Published & { scoresDetail: ScoresDetail };

/**
 * Keyed by the surface union rather than listed as an array, so adding a
 * seventh `PublicSurface` fails to compile here instead of quietly rendering
 * five switches for six pages.
 */
const PUBLISH_FIELDS: Record<PublicSurface, { label: string; detail: string }> = {
  participants: {
    label: "Participants",
    detail: "Names and dojos of everyone entered. Never addresses or contact details.",
  },
  shinpan: { label: "Shinpan", detail: "The referee list and court assignments." },
  schedule: { label: "Schedule", detail: "Running order and what is on which court." },
  brackets: {
    label: "Brackets",
    // The old wording said only the first sentence, which describes
    // this switch as a floor and is silent on it being the gate — so an
    // organizer who had published all sixteen draws and saw nothing on the
    // public site had nothing on this screen to tell them why. The nav omits
    // the link entirely when this is off, so there is no page to land on and
    // read a message either.
    detail:
      "Off means no bracket is public, however many you have published individually — and the Brackets link disappears from the public menu. On, only the divisions you have published individually appear. Also turns on Find your match.",
  },
  scores: {
    label: "Scores",
    // The dependency is stated in the same breath as the switch, in the terms
    // established: say what off *does*, and say what the other
    // switch does to this one, rather than leaving it to be discovered by
    // publishing and looking.
    detail:
      "What each court has recorded, updating through the day. Needs Brackets on as well — a score names who fought whom, which is the draw. Off means no Scores page and no link to one anywhere.",
  },
  results: { label: "Results", detail: "Placings and special awards." },
};

/** The three states of the Scores control, in the order they are offered. */
const SCORES_CHOICES: { value: "off" | ScoresDetail; label: string; detail: string }[] = [
  {
    value: "off",
    label: "Off",
    detail: "No Scores page, and nothing anywhere that says one exists.",
  },
  {
    value: "results",
    label: "Results only",
    detail: "The scoreline and who won — “2–1 to Clove Thorne”. A live match shows its running score, marked as not final.",
  },
  {
    value: "marks",
    label: "Full marks",
    detail:
      "The same, plus every strike in the order it was made — men, kote, do, tsuki — with a point taken back shown struck through. Costs a court table nothing extra: this is what they already enter.",
  },
];

export function SettingsEditor({
  year,
  years,
  published,
  hasResults,
  preview,
}: {
  year: string;
  years: YearRow[];
  /** The switches **and** the scores detail level — one block, one save. */
  published: PublishDraft;
  hasResults: boolean;
  /**
   * The publish preview, as a slot rather than a component
   * this file imports.
   *
   * It belongs between the year and the switches — you pick the year, decide
   * what the public would see, and only then throw anything — but it is a
   * server component and this file is `"use client"`. Passing it in as a node
   * is what lets it sit there without dragging its Firestore read across the
   * boundary. It is `null` when every switch is already on, which is most of
   * the time.
   */
  preview?: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <ActiveYear years={years} />
      {preview}
      <PublishToggles published={published} />
      <CloseOut year={year} years={years} hasResults={hasResults} />
    </div>
  );
}


// ─────────────────────────────────────────────────────────────────────────────

function ActiveYear({ years }: { years: YearRow[] }) {
  const [switching, setSwitching] = React.useState<string | null>(null);

  async function switchTo(target: string) {
    setSwitching(target);
    try {
      const result = await setActiveYearAction(target);
      if (!result.ok) toast.error(result.problems[0] ?? "Could not switch year");
      else toast.success(`Now working on ${target}`);
    } finally {
      setSwitching(null);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div>
        <h2 className="text-sm font-medium">Active year</h2>
        <p className="text-xs text-muted-foreground">
          {/* The warning that matters. Every admin screen looks identical
              between years, so an accidental switch is invisible. */}
          Every screen in the organizer app reads and writes the active year. Switching changes
          what the registration form, the dojo portal and the public pages are talking about.
        </p>
      </div>

      <div className="space-y-2">
        {years.map((row) => (
          <div
            key={row.year}
            className={cn(
              "flex flex-wrap items-center gap-3 rounded-md border p-3",
              row.isActive && "border-primary/50 bg-primary/5"
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-medium">
                {row.year}
                {row.isActive && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                    <Check className="size-3" />
                    active
                  </span>
                )}
                {row.archived && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    archived
                  </span>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {row.divisionCount} division{row.divisionCount === 1 ? "" : "s"} ·{" "}
                {row.registrationCount} registration{row.registrationCount === 1 ? "" : "s"}
                {row.phase && ` · ${row.phase.replace(/-/g, " ")}`}
              </p>
            </div>

            {!row.isActive && (
              <Button
                variant="outline"
                size="sm"
                disabled={switching !== null}
                onClick={() => switchTo(row.year)}
              >
                {switching === row.year && <Loader2 className="size-3.5 animate-spin" />}
                Work on {row.year}
              </Button>
            )}
          </div>
        ))}

        {years.length === 0 && (
          <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
            No years exist yet. Run <code className="font-mono">npm run seed</code> to create the
            first one.
          </p>
        )}
      </div>

      <NewYear years={years} />
    </section>
  );
}

function NewYear({ years }: { years: YearRow[] }) {
  const [open, setOpen] = React.useState(false);
  const [year, setYear] = React.useState("");
  const [copyFrom, setCopyFrom] = React.useState(years[0]?.year ?? "");
  const [tournamentNumber, setTournamentNumber] = React.useState("");
  const [seminarNumber, setSeminarNumber] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} disabled={years.length === 0}>
        <CalendarPlus className="size-3.5" />
        Set up a new year
      </Button>
    );
  }

  return (
    <div className="space-y-3 rounded-md border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">
        Copies divisions, dojos, prices and the event shape. Does <strong>not</strong> copy
        registrations, teams, brackets, matches or results. Dates are moved forward by the
        difference in years as a starting point — check them on Configuration afterwards.
      </p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField label="New year" value={year} onChange={setYear} placeholder="2027" />
        <Choice
          label="Copy from"
          value={copyFrom}
          options={years.map((y) => ({ value: y.year, label: y.year }))}
          onChange={setCopyFrom}
        />
        <TextField
          label="Tournament no."
          type="number"
          value={tournamentNumber}
          onChange={setTournamentNumber}
        />
        <TextField
          label="Seminar no."
          type="number"
          value={seminarNumber}
          onChange={setSeminarNumber}
        />
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={saving}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={saving || !year.trim() || !copyFrom || !tournamentNumber || !seminarNumber}
          onClick={async () => {
            setSaving(true);
            try {
              const result = await createYearAction({
                year: year.trim(),
                copyFrom,
                tournamentNumber: Number(tournamentNumber),
                seminarNumber: Number(seminarNumber),
              });
              if (!result.ok) toast.error(result.problems[0] ?? "Could not create that year");
              else {
                toast.success(`${result.value.year} created — it is not active yet`);
                setOpen(false);
                setYear("");
              }
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving && <Loader2 className="size-3.5 animate-spin" />}
          Create
        </Button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function PublishToggles({ published }: { published: PublishDraft }) {
  const draft = useDraft<PublishDraft>(published, savePublishTogglesAction, {
    successMessage: "Publishing updated",
  });

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div>
        <h2 className="text-sm font-medium">What is public</h2>
        {/*
          Was "Each switch controls one page on the public site", which stopped
          being true when the team-roster assertion moved in here. The organizer
          asked for one block and one mental model on the morning; the honest
          version of that is to say the last one is a different kind of thing
          rather than to let it pass as a seventh page.
        */}
        <p className="text-xs text-muted-foreground">
          The first six each control one page on the public site. Everything starts off.
        </p>
      </div>

      <Problems problems={draft.problems} />

      <div className="space-y-2">
        {PUBLIC_SURFACES.map((surface) =>
          surface === "scores" ? (
            <ScoresControl key={surface} draft={draft.value} onChange={draft.set} />
          ) : (
            <label
              key={surface}
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3"
            >
              <input
                type="checkbox"
                className="mt-0.5"
                checked={draft.value[surface] ?? false}
                onChange={(e) => draft.set({ ...draft.value, [surface]: e.target.checked })}
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{PUBLISH_FIELDS[surface].label}</span>
                <span className="block text-xs text-muted-foreground">
                  {PUBLISH_FIELDS[surface].detail}
                </span>
              </span>
            </label>
          )
        )}
      </div>

      <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-medium text-muted-foreground">
          Not a page — something you are telling the app
        </p>
        <label className="flex cursor-pointer items-start gap-3 rounded-md border border-dashed p-3">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={draft.value.divisionTimes ?? false}
            onChange={(e) => draft.set({ ...draft.value, divisionTimes: e.target.checked })}
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium">Division match times</span>
            <span className="block text-xs text-muted-foreground">
              Prints how long each division&rsquo;s matches run on the public Divisions page —
              length, encho, what the final does. The division list itself is always public,
              because the registration form points at it. Leave this off until the times are
              settled: a figure published in February is one the hall contradicts in April.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 rounded-md border border-dashed p-3">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={draft.value.teamRostersConfirmed ?? false}
            onChange={(e) => draft.set({ ...draft.value, teamRostersConfirmed: e.target.checked })}
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium">Team rosters confirmed</span>
            <span className="block text-xs text-muted-foreground">
              The names on the team sheets are the people who registered, not placeholders. Only
              then will searching a competitor&rsquo;s own name on Find your match show their team
              matches. Leaving this off is fine — team names and dojo names still find team matches
              either way.
            </span>
          </span>
        </label>
      </div>

      <SaveBar draft={draft} label="Save publishing" />
    </section>
  );
}

/**
 * The one control with three answers: Off, Results only, Full marks.
 *
 * **Radios rather than a dropdown**, for two reasons that are both documented
 * elsewhere in this codebase. The styled `Choice` is a Base UI listbox that
 * cannot be driven by the keyboard or by a dispatched click — found on
 * 2026-08-13 — and this is precisely the class of field that note reserves the
 * native control for: its value decides what a stranger in the hall can read.
 * And each answer needs a sentence of its own, which a dropdown has nowhere to
 * put.
 *
 * Off is a value here, not the absence of one. The three sit in one bordered
 * block so the row reads as a single decision among the checkboxes above and
 * below it, rather than as three more switches.
 */
function ScoresControl({
  draft,
  onChange,
}: {
  draft: PublishDraft;
  onChange: (next: PublishDraft) => void;
}) {
  const current: "off" | ScoresDetail = draft.scores ? draft.scoresDetail : "off";

  return (
    <fieldset className="rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{PUBLISH_FIELDS.scores.label}</legend>
      <p className="text-xs text-muted-foreground">{PUBLISH_FIELDS.scores.detail}</p>

      {/*
        The dependency, said again where the consequence is. The detail line
        above states the rule; this says whether it is currently biting — an
        organizer who picks a detail level and sees nothing appear has to be
        told which other switch is holding it, not left to work it out.
      */}
      {!draft.brackets && current !== "off" && (
        <p className="mt-2 flex items-start gap-2 rounded-md border border-warn/40 bg-warn/5 p-2 text-xs">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
          <span>
            Brackets is off, so nothing will appear until you turn it on. Nobody sees a Scores
            page or a link to one in the meantime.
          </span>
        </p>
      )}

      <div className="mt-2 space-y-2">
        {SCORES_CHOICES.map((choice) => (
          <label
            key={choice.value}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-md border p-2.5",
              current === choice.value && "border-primary/50 bg-primary/5"
            )}
          >
            <input
              type="radio"
              name="scores-detail"
              className="mt-0.5"
              checked={current === choice.value}
              onChange={() =>
                onChange({
                  ...draft,
                  scores: choice.value !== "off",
                  // Off keeps whatever detail was last chosen rather than
                  // resetting it. An organizer who switches the page off for an
                  // hour has not withdrawn their decision about how much of a
                  // score it should print.
                  ...(choice.value === "off" ? {} : { scoresDetail: choice.value }),
                })
              }
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{choice.label}</span>
              <span className="block text-xs text-muted-foreground">{choice.detail}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function CloseOut({
  year,
  years,
  hasResults,
}: {
  year: string;
  years: YearRow[];
  hasResults: boolean;
}) {
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const current = years.find((y) => y.year === year);

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div>
        <h2 className="text-sm font-medium">Close out {year}</h2>
        <p className="text-xs text-muted-foreground">
          Writes a permanent snapshot of the results, participant and dojo counts, dates and
          venue, and sets the year&rsquo;s phase to complete. The snapshot stands on its own, so
          editing a division next year cannot change what {year} says.
        </p>
      </div>

      {/*
        **An imported archive is a reason to allow this, not to refuse it.**
        A year transcribed from a results spreadsheet and never scored in this
        app has no `meta/results` — so this said "record them first" about a
        year whose results were sitting right there on the archive page. The
        close-out keeps them and marks the year complete around them.
      */}
      {!hasResults && !current?.archiveImported && (
        <p className="flex items-start gap-2 rounded-md border border-accent/60 bg-accent/10 p-3 text-xs">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          No results have been recorded for {year} yet. Record them on Results first — archiving
          an empty year would publish a blank page under it.
        </p>
      )}

      {!hasResults && current?.archiveImported && (
        <p className="rounded-md border p-3 text-xs text-muted-foreground">
          {year}&rsquo;s results were transcribed from the printed results rather than recorded in
          this app, and nothing has been scored here to replace them.{" "}
          <span className="font-medium">They will be kept exactly as they are</span> — closing out
          only marks the year complete.
        </p>
      )}

      {current?.archived && !current?.archiveImported && (
        <p className="rounded-md border p-3 text-xs text-muted-foreground">
          {year} has already been archived. Running it again refreshes the snapshot, which is
          what you want if a placing has since been corrected.
        </p>
      )}

      <TextField
        label="Note"
        value={note}
        onChange={setNote}
        hint="Optional — anything about this year worth reading in five years' time"
      />

      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          disabled={saving || (!hasResults && !current?.archiveImported)}
          onClick={async () => {
            setSaving(true);
            try {
              const result = await archiveYearAction(year, note.trim() || undefined);
              if (!result.ok) toast.error(result.problems[0] ?? "Could not archive");
              else toast.success(`${year} archived`);
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Archive className="size-3.5" />}
          {current?.archived ? `Refresh the ${year} snapshot` : `Archive ${year}`}
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        Next: set up the following year above, then switch to it. Archiving does not change which
        year is active — a tournament is not over the day it finishes, and refunds and
        corrections keep arriving for weeks.
      </p>
    </section>
  );
}
