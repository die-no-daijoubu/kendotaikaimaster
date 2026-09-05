"use client";

import * as React from "react";

import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { PRESETS, generateDivisions, presetById } from "@/lib/setup/presets";
import type { Band, BandGender, DivisionRules } from "@/lib/setup/presets";
import type { SetupDraft } from "@/lib/setup/model";

import { TextField } from "./fields";

const COURT_LETTERS = ["A", "B", "C", "D", "E", "F"];

/** Three or five, for one age group. */
function TeamSize({
  label,
  value,
  onChange,
}: {
  label: string;
  value: 3 | 5;
  onChange: (size: 3 | 5) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <select
        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value) as 3 | 5)}
      >
        <option value="3">Three</option>
        <option value="5">Five</option>
      </select>
    </div>
  );
}

/**
 * Courts, divisions and teams.
 *
 * **A preset first, then the rules behind it.** Organizers think "the usual,
 * minus Women's Senior" rather than in cross-products, so the list of divisions
 * is shown as soon as a preset is picked and each one can be switched off
 * individually. The rules — whether a band splits by gender, whether teams run
 * — regenerate the list underneath.
 *
 * Removals are keyed on the band, not on position, so turning a gender split
 * off and on again does not resurrect something switched off earlier.
 */
export function CompetitionStep({
  draft,
  onChange,
}: {
  draft: SetupDraft;
  onChange: (patch: Partial<SetupDraft>) => void;
}) {
  const spec = draft.divisions;
  const courts = draft.courts ?? [];
  const rules: DivisionRules | undefined = spec?.rules ?? presetById(spec?.preset ?? "")?.rules;
  const exclude = spec?.exclude ?? [];

  const setRules = (next: DivisionRules) =>
    onChange({ divisions: { ...spec, rules: next, exclude } });

  /** One band in one group, by position. */
  const setBand = (
    group: "youth" | "adult" | "senior",
    index: number,
    patch: Partial<Band>
  ) => {
    if (!rules) return;
    setRules({
      ...rules,
      [group]: rules[group].map((b, k) => (k === index ? { ...b, ...patch } : b)),
    });
  };

  const generated = rules ? generateDivisions(rules, []) : [];

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium">Courts</h3>
          <p className="text-xs text-muted-foreground">
            How many shiaijo run at once. Which division goes on which is decided later, in the
            schedule.
          </p>
        </div>
        {/*
          A count, because that is the question. This was six letter buttons,
          which asked somebody to work out that pressing D meant four. The
          letters are still what the courts are called — the stored value is
          unchanged — they are just no longer how the number is chosen.
        */}
        <div className="flex items-center gap-3">
          <select
            aria-label="How many courts"
            className="h-9 w-24 rounded-md border border-input bg-background px-3 text-sm text-foreground"
            value={String(courts.length)}
            onChange={(e) =>
              onChange({ courts: COURT_LETTERS.slice(0, Number(e.target.value)) })
            }
          >
            {COURT_LETTERS.map((_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
          <p className="text-sm text-muted-foreground">
            {courts.length > 0
              ? `Called ${courts.join(", ")}.`
              : "Pick how many run at once."}
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium">Divisions</h3>
          <p className="text-xs text-muted-foreground">
            Start from a set close to your event, then switch off what you do not run. Match times
            and court assignments are set later, per division.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                onChange({ divisions: { preset: p.id, rules: p.rules, exclude: [] } })
              }
              className={cn(
                "rounded-lg border p-3 text-left text-sm",
                spec?.preset === p.id ? "border-primary ring-1 ring-primary" : "hover:bg-muted/50"
              )}
              aria-pressed={spec?.preset === p.id}
            >
              <span className="font-medium">{p.label}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{p.description}</span>
            </button>
          ))}
        </div>
      </section>

      {rules && (
        <>
          <section className="space-y-3">
            <h3 className="text-sm font-medium">Teams</h3>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={rules.teams.enabled}
                onCheckedChange={(v) =>
                  setRules({ ...rules, teams: { ...rules.teams, enabled: v === true } })
                }
              />
              This event runs team divisions
            </label>

            {rules.teams.enabled && (
              <div className="space-y-4 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={rules.teams.adult}
                      onCheckedChange={(v) =>
                        setRules({ ...rules, teams: { ...rules.teams, adult: v === true } })
                      }
                    />
                    Adult teams
                  </label>
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={rules.teams.youth}
                      onCheckedChange={(v) =>
                        setRules({ ...rules, teams: { ...rules.teams, youth: v === true } })
                      }
                    />
                    Youth teams
                  </label>
                </div>

                {/*
                  A size each. Youth teams of three alongside adult teams of
                  five is ordinary, and one number for the whole event could not
                  say it.
                */}
                <div className="grid gap-4 sm:grid-cols-2">
                  {rules.teams.adult && (
                    <TeamSize
                      label="People per adult team"
                      value={rules.teams.adultSize}
                      onChange={(adultSize) => setRules({ ...rules, teams: { ...rules.teams, adultSize } })}
                    />
                  )}
                  {rules.teams.youth && (
                    <TeamSize
                      label="People per youth team"
                      value={rules.teams.youthSize}
                      onChange={(youthSize) => setRules({ ...rules, teams: { ...rules.teams, youthSize } })}
                    />
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Three or five. The lineup, ordering and scoring all assume one of the two.
                </p>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-medium">Divisions</h3>
              <p className="text-xs text-muted-foreground">
                Rename any of them, choose who each is for, and add your own. A band set to{" "}
                <em>women&rsquo;s and men&rsquo;s</em> becomes two divisions.
              </p>
            </div>

            <div className="space-y-4">
              {(["youth", "adult", "senior"] as const).map((group) => (
                <div key={group} className="space-y-2">
                  <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                    {group === "youth" ? "Youth" : group === "adult" ? "By grade" : "By age"}
                  </Label>
                  <ul className="space-y-2">
                    {rules[group].map((band, i) => (
                      <li
                        key={band.id}
                        className="flex flex-col gap-2 rounded-md border bg-card p-3 sm:flex-row sm:items-center"
                      >
                        <input
                          className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                          aria-label="Division name"
                          value={band.label}
                          onChange={(e) => setBand(group, i, { label: e.target.value })}
                        />
                        <select
                          className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground sm:w-56"
                          aria-label="Who it is for"
                          value={band.gender}
                          onChange={(e) => setBand(group, i, { gender: e.target.value as BandGender })}
                        >
                          <option value="open">One division, open</option>
                          <option value="split">Two — women&rsquo;s and men&rsquo;s</option>
                          <option value="women">Women only</option>
                          <option value="men">Men only</option>
                        </select>
                        <button
                          type="button"
                          className="h-9 shrink-0 rounded-md border px-3 text-sm text-muted-foreground hover:bg-muted/50"
                          onClick={() =>
                            setRules({ ...rules, [group]: rules[group].filter((_, k) => k !== i) })
                          }
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="rounded-md border px-3 py-1.5 text-xs hover:bg-muted/50"
                    onClick={() =>
                      setRules({
                        ...rules,
                        [group]: [
                          ...rules[group],
                          {
                            // Time-stamped rather than counted, so removing a
                            // band and adding another cannot reuse an id that
                            // an exclusion is still keyed on.
                            id: `${group}-${Date.now().toString(36)}`,
                            label: "New division",
                            gender: "open" as BandGender,
                          },
                        ],
                      })
                    }
                  >
                    Add a division
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-medium">
              What that gives you
              <span className="ml-2 font-normal text-muted-foreground">
                {generated.length - exclude.length} division
                {generated.length - exclude.length === 1 ? "" : "s"}
              </span>
            </h3>
            <ul className="divide-y rounded-lg border bg-card">
              {generated.map(({ key, division }) => {
                const off = exclude.includes(key);
                return (
                  <li key={key} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <Checkbox
                      checked={!off}
                      onCheckedChange={(v) =>
                        onChange({
                          divisions: {
                            ...spec,
                            rules,
                            exclude:
                              v === true ? exclude.filter((k) => k !== key) : [...exclude, key],
                          },
                        })
                      }
                    />
                    <span className={cn(off && "text-muted-foreground line-through")}>
                      {division.name}
                    </span>
                    {division.kind === "team" && (
                      <span className="ml-auto text-xs text-muted-foreground">
                        {division.teamSize}-person team
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <TextField
        label="Age is measured on"
        hint="A date near the event. Somebody who turns 16 the week after is still 15 for entry."
        type="date"
        value={draft.ageCutoffDate ?? ""}
        onChange={(v) => onChange({ ageCutoffDate: v || undefined })}
      />
    </div>
  );
}
