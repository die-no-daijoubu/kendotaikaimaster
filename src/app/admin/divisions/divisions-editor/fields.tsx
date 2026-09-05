"use client";

/**
 * The four field groups inside a card: basics, eligibility, timing, stages.
 *
 * Split out of `divisions-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ChipToggles, Choice, TextField, useDraft } from "@/components/admin/editor";
import { courtClass } from "@/lib/courts";
import { formatFormat, formatShiai } from "@/lib/divisions";
import { cn } from "@/lib/utils";
import type { BracketFormat, CourtId, Division, DivisionEligibility, ShiaiRule, ShiaiRules } from "@/types";
import { Group } from "./editor";
import { ENCHO_OPTIONS, FINAL_STAGE_OPTIONS, FORMAT_OPTIONS, GENDER_OPTIONS, KIND_OPTIONS, RANK_OPTIONS, STATUS_OPTIONS } from "./options";

type DivisionDraft = ReturnType<typeof useDraft<Division>>;

export function Basics({ draft, siblings }: { draft: DivisionDraft; siblings: Division[] }) {
  const d = draft.value;
  const patch = (next: Partial<Division>) => draft.set((c) => ({ ...c, ...next }));

  return (
    <Group title="Name and status">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label="Name"
          value={d.name}
          onChange={(name) => patch({ name })}
          placeholder="Men's 3 Dan"
          className="sm:col-span-2"
        />
        <TextField
          label="Short name"
          value={d.shortName ?? ""}
          onChange={(shortName) => patch({ shortName })}
          placeholder="Optional"
          hint="Used where the full name will not fit — brackets, court boards."
        />
        {/*
          Not a backend number, which is what it looked like: it is the only
          control over the order divisions appear in — the printed program, the
          brackets index, the scores filter, this page. A new division gets the
          highest in use plus ten, so the gaps are there to insert into without
          renumbering everything.
        */}
        <TextField
          label="Position in lists"
          value={String(d.order)}
          onChange={(value) => patch({ order: Number(value.replace(/\D/g, "")) || 0 })}
          hint="Lowest first, everywhere a division is listed — the program, brackets, scores. New divisions get the last one plus ten; the gaps let you slot one in between."
        />
        <Choice
          label="Kind"
          value={d.kind}
          options={KIND_OPTIONS}
          onChange={(kind) =>
            patch({
              kind,
              // Team size is meaningless on an individual division and required
              // on a team one; switching kind has to move both together.
              teamSize: kind === "team" ? (d.teamSize ?? 5) : undefined,
            })
          }
        />
        {d.kind === "team" && (
          <Choice
            label="Team size"
            value={String(d.teamSize ?? 5)}
            options={[
              { value: "3", label: "3 — youth" },
              { value: "5", label: "5 — adult" },
            ]}
            onChange={(value) => patch({ teamSize: Number(value) as 3 | 5 })}
          />
        )}
        <Choice
          label="Status"
          value={d.status}
          options={STATUS_OPTIONS}
          onChange={(status) =>
            patch({ status, mergedIntoId: status === "merged" ? d.mergedIntoId : undefined })
          }
        />
        {d.status === "merged" && (
          <Choice
            label="Merged into"
            value={d.mergedIntoId ?? ""}
            options={siblings
              .filter((s) => s.id !== d.id && s.status === "active")
              .map((s) => ({ value: s.id, label: s.name }))}
            onChange={(mergedIntoId) => patch({ mergedIntoId })}
            className="sm:col-span-2"
          />
        )}
      </div>
    </Group>
  );
}

export function Eligibility({
  draft,
  registrationsOpen,
  counts,
}: {
  draft: DivisionDraft;
  registrationsOpen: boolean;
  counts: { entrants: number; teams: number };
}) {
  const e = draft.value.eligibility;
  const patch = (next: Partial<DivisionEligibility>) =>
    draft.set((c) => ({ ...c, eligibility: { ...c.eligibility, ...next } }));

  const numeric = (value: string) => {
    const digits = value.replace(/\D/g, "");
    return digits === "" ? undefined : Number(digits);
  };

  return (
    <Group
      title="Who can enter"
      hint="Left blank means no limit. Eligibility fails open: someone who did not answer a question is offered the division anyway and sorted out at check-in."
    >
      {registrationsOpen && counts.entrants > 0 && (
        <p className="rounded-lg border border-warn/40 bg-warn/5 p-2.5 text-xs">
          {counts.entrants} {counts.entrants === 1 ? "person has" : "people have"} already entered.
          Narrowing this now will not remove them — it only stops the next person.
        </p>
      )}

      <ChipToggles
        label="Gender"
        options={GENDER_OPTIONS}
        selected={e.gender ?? []}
        onChange={(gender) => patch({ gender: gender.length ? gender : undefined })}
        hint="None selected means open to everyone."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label="Youngest age"
          value={e.ageMin == null ? "" : String(e.ageMin)}
          onChange={(v) => patch({ ageMin: numeric(v) })}
          placeholder="Any"
        />
        <TextField
          label="Oldest age"
          value={e.ageMax == null ? "" : String(e.ageMax)}
          onChange={(v) => patch({ ageMax: numeric(v) })}
          placeholder="Any"
        />
        <Choice
          label="Lowest rank"
          value={e.rankMin == null ? "" : String(e.rankMin)}
          options={RANK_OPTIONS}
          onChange={(v) => patch({ rankMin: v === "" ? undefined : Number(v) })}
        />
        <Choice
          label="Highest rank"
          value={e.rankMax == null ? "" : String(e.rankMax)}
          options={RANK_OPTIONS}
          onChange={(v) => patch({ rankMax: v === "" ? undefined : Number(v) })}
        />
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Note shown to registrants</p>
        <Textarea
          value={e.note ?? ""}
          onChange={(event) => patch({ note: event.target.value || undefined })}
          placeholder="Around 45 years old and over, open rank"
          rows={2}
        />
        <p className="text-xs text-muted-foreground">
          For what the numbers cannot say. The bounds above are what the app enforces; this is
          what a person reads.
        </p>
      </div>
    </Group>
  );
}

// ── Timing ───────────────────────────────────────────────────────────────────

export function Timing({ draft }: { draft: DivisionDraft }) {
  const shiai = draft.value.shiai;

  const setShiai = (next: ShiaiRules | undefined) => draft.set((c) => ({ ...c, shiai: next }));

  if (!shiai) {
    return (
      <Group
        title="Match times"
        hint="Not needed to open registration — only to build brackets."
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShiai({ minutes: 3, encho: {}, hantei: false })}
        >
          <Plus className="size-3.5" />
          Set match times
        </Button>
      </Group>
    );
  }

  const stage = (key: "semifinal" | "final") => shiai[key];

  const toggleStage = (key: "semifinal" | "final", on: boolean) =>
    setShiai({
      ...shiai,
      // Seeded from the regular rule, because an override is nearly always a
      // small change to it — finals are commonly the same length with encho
      // added, not a different set of rules.
      [key]: on ? { minutes: shiai.minutes, encho: shiai.encho, hantei: shiai.hantei } : undefined,
    });

  return (
    <Group
      title="Match times"
      hint="Not needed to open registration — only to build brackets. Later stages start from the regular rule and override it."
    >
      <div className="space-y-4 rounded-lg border p-4">
        <StageFields
          label="Regular and pool matches"
          rule={shiai}
          onChange={(next) => setShiai({ ...shiai, ...next })}
        />

        {(["semifinal", "final"] as const).map((key) => {
          const override = stage(key);
          const merged = { ...shiai, ...override } as ShiaiRule;
          return (
            <div key={key} className="space-y-3 border-t pt-4">
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={Boolean(override)}
                  onCheckedChange={(on) => toggleStage(key, on)}
                />
                <span>
                  {key === "semifinal"
                    ? "Semifinals differ from the regular rule"
                    : "The final differs from the regular rule"}
                </span>
              </label>
              {override && (
                <StageFields
                  label={key === "semifinal" ? "Semifinals" : "Final"}
                  rule={merged}
                  onChange={(next) =>
                    setShiai({ ...shiai, [key]: { ...merged, ...next } })
                  }
                />
              )}
            </div>
          );
        })}

        <p className="border-t pt-3 font-mono text-xs text-muted-foreground">
          {formatShiai(shiai)}
        </p>

        <Button variant="ghost" size="sm" onClick={() => setShiai(undefined)}>
          Clear match times
        </Button>
      </div>
    </Group>
  );
}

function StageFields({
  label,
  rule,
  onChange,
}: {
  label: string;
  rule: ShiaiRule;
  onChange: (next: Partial<ShiaiRule>) => void;
}) {
  const enchoMode = rule.encho === false ? "none" : rule.encho.minutes != null ? "fixed" : "sudden-death";

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Length</p>
          <div className="flex items-center gap-1.5">
            <Input
              aria-label={`${label} length in minutes`}
              inputMode="numeric"
              value={String(rule.minutes)}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, ""));
                if (n > 0) onChange({ minutes: n });
              }}
              className="h-8 w-16 text-center tabular-nums"
            />
            <span className="text-sm text-muted-foreground">minutes</span>
          </div>
        </div>

        <Choice
          label="Encho"
          value={enchoMode}
          options={ENCHO_OPTIONS}
          onChange={(mode) =>
            onChange({
              encho:
                mode === "none" ? false : mode === "fixed" ? { minutes: 2 } : ({} as { minutes?: number }),
            })
          }
        />

        {enchoMode === "fixed" && rule.encho !== false && (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">Encho length</p>
            <div className="flex items-center gap-1.5">
              <Input
                aria-label={`${label} encho length`}
                inputMode="numeric"
                value={String(rule.encho.minutes ?? 2)}
                onChange={(e) => {
                  const n = Number(e.target.value.replace(/\D/g, ""));
                  if (n > 0) onChange({ encho: { minutes: n } });
                }}
                className="h-8 w-16 text-center tabular-nums"
              />
              <span className="text-sm text-muted-foreground">minutes</span>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Hantei</p>
          <label className="flex h-8 items-center gap-2 text-sm">
            <Switch checked={rule.hantei} onCheckedChange={(hantei) => onChange({ hantei })} />
            <span>{rule.hantei ? "Decision allowed" : "No decision"}</span>
          </label>
        </div>
      </div>
    </div>
  );
}

// ── Format ───────────────────────────────────────────────────────────────────

function defaultFormat(type: BracketFormat["type"], court: CourtId): BracketFormat {
  switch (type) {
    case "single-elim":
      return {
        type: "single-elim",
        splits: [{ label: "A", court }],
        finalStage: "inline",
        thirdPlace: false,
      };
    case "round-robin":
      return {
        type: "round-robin",
        court,
        groups: 1,
        advancePerGroup: 2,
        knockout: "final",
        finalStage: "inline",
      };
    case "seeded":
      return {
        type: "seeded",
        court,
        seedingMatches: "round-robin",
        seedCount: 4,
        finalStage: "inline",
      };
    case "seeded-pools":
      return {
        type: "seeded-pools",
        court,
        poolSize: 3,
        advancePerPool: 2,
        finalStage: "inline",
        thirdPlace: false,
      };
    case "double-elim":
      return { type: "double-elim", court, finalStage: "inline", thirdPlace: false };
  }
}

export function courtsOf(format: BracketFormat): CourtId[] {
  return format.type === "single-elim"
    ? [...new Set(format.splits.map((s) => s.court))]
    : [format.court];
}

export function Format({ draft }: { draft: DivisionDraft }) {
  const format = draft.value.format;
  const setFormat = (next: BracketFormat | undefined) => draft.set((c) => ({ ...c, format: next }));

  if (!format) {
    return (
      <Group title="Format" hint="Not needed to open registration — only to build brackets.">
        <Choice
          value={undefined}
          placeholder="Choose a format"
          options={FORMAT_OPTIONS}
          onChange={(type) => setFormat(defaultFormat(type, "A"))}
          className="max-w-80"
        />
      </Group>
    );
  }

  return (
    <Group title="Format" hint="Not needed to open registration — only to build brackets.">
      <div className="space-y-4 rounded-lg border p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice
            label="Bracket shape"
            value={format.type}
            options={FORMAT_OPTIONS}
            onChange={(type) =>
              // Keep the court when changing shape; it is nearly always the
              // same hall in the same corner.
              setFormat(defaultFormat(type, courtsOf(format)[0] ?? "A"))
            }
          />
          <Choice
            label="Final"
            value={format.finalStage}
            options={FINAL_STAGE_OPTIONS}
            onChange={(finalStage) => setFormat({ ...format, finalStage })}
          />
        </div>

        {format.type === "single-elim" && (
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={format.thirdPlace}
                onCheckedChange={(thirdPlace) => setFormat({ ...format, thirdPlace })}
              />
              <span>Play off for third</span>
            </label>
            <p className="text-xs text-muted-foreground">
              Kendo awards two thirds by default — the beaten semifinalists — so a play-off is the
              exception, not the norm.
            </p>
          </div>
        )}

        {format.type === "round-robin" && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Choice
              label="Groups"
              value={String(format.groups)}
              options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))}
              onChange={(value) => setFormat({ ...format, groups: Number(value) })}
            />
            <Choice
              label="Advance per group"
              value={String(format.advancePerGroup)}
              options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))}
              onChange={(value) => setFormat({ ...format, advancePerGroup: Number(value) })}
            />
            <Choice
              label="Knockout"
              value={format.knockout}
              options={[
                { value: "none", label: "None — the table decides" },
                { value: "final", label: "A final" },
                { value: "semis-and-final", label: "Semifinals and a final" },
              ]}
              onChange={(knockout) => setFormat({ ...format, knockout })}
            />
          </div>
        )}

        {format.type === "seeded" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice
              label="Seeding matches"
              value={format.seedingMatches}
              options={[
                { value: "round-robin", label: "Everyone plays everyone" },
                { value: "manual", label: "A listed set of matches" },
              ]}
              onChange={(seedingMatches) => setFormat({ ...format, seedingMatches })}
            />
            <Choice
              label="Seeds into the knockout"
              value={String(format.seedCount)}
              options={[2, 4, 8].map((n) => ({ value: String(n), label: String(n) }))}
              onChange={(value) => setFormat({ ...format, seedCount: Number(value) })}
            />
          </div>
        )}

        {format.type === "seeded-pools" && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Choice
                label="Pool size"
                value={String(format.poolSize)}
                options={[3, 4].map((n) => ({ value: String(n), label: String(n) }))}
                onChange={(value) =>
                  setFormat({ ...format, poolSize: Number(value) as 3 | 4 })
                }
              />
              <Choice
                label="Advance per pool"
                value={String(format.advancePerPool)}
                options={[
                  { value: "1", label: "1 — pool winners only" },
                  { value: "2", label: "2 — winner and runner-up" },
                ]}
                onChange={(value) =>
                  setFormat({ ...format, advancePerPool: Number(value) as 1 | 2 })
                }
              />
            </div>
            <p className="text-xs text-muted-foreground">
              A target, not a guarantee: the pool count is worked out from the entry list, so a
              remainder widens a pool to {format.poolSize + 1} rather than opening one with nobody
              to fight.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={format.thirdPlace}
                onCheckedChange={(thirdPlace) => setFormat({ ...format, thirdPlace })}
              />
              <span>Play off for third</span>
            </label>
          </div>
        )}

        {format.type === "double-elim" && (
          <div className="space-y-3">
            {/*
              The control says "Double elimination" because that is what people
              call it. This is where the difference gets said, because somebody
              picking it expecting a textbook losers' bracket would get a
              shorter tournament than they planned for.
            */}
            <p className="text-xs text-muted-foreground">
              Everybody fights once, then the winners are crossed against the losers and it becomes
              an ordinary knockout. Not a full losers&apos; bracket — a second loss is not what puts
              you out, and nobody travels to fight once.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={format.thirdPlace}
                onCheckedChange={(thirdPlace) => setFormat({ ...format, thirdPlace })}
              />
              <span>Play off for third</span>
            </label>
          </div>
        )}

        {/*
          Courts are shown here and set on the Schedule.

          Which court a division runs on depends on what else is on that court
          and how long the morning takes — it is a fact about the grid, not
          about the division. Editing it in both places is how the printed grid
          and the bracket sheets end up disagreeing about where to stand.
        */}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {courtsOf(format).length > 0 ? (
            courtsOf(format).map((court) => (
              <span
                key={court}
                className={cn("rounded px-1.5 py-0.5 text-xs font-medium", courtClass(court))}
              >
                Court {court}
              </span>
            ))
          ) : (
            <span className="text-xs text-muted-foreground">No court yet</span>
          )}
          <span className="text-xs text-muted-foreground">{formatFormat(format)}</span>
          <Link
            href="/admin/schedule"
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            Set courts and splits on the schedule
          </Link>
        </div>

        <Button variant="ghost" size="sm" onClick={() => setFormat(undefined)}>
          Clear format
        </Button>
      </div>
    </Group>
  );
}

/**
 * Firestore rejects `undefined` at any depth, and an eligibility object full of
 * explicit undefineds is also a lie: "no age limit" and "age limit not yet
 * decided" must look the same to `checkEligibility`, and they do only if the
 * key is absent.
 */
export function pruneEligibility(e: DivisionEligibility): DivisionEligibility {
  const out: DivisionEligibility = {};
  if (e.gender?.length) out.gender = e.gender;
  if (e.ageMin != null) out.ageMin = e.ageMin;
  if (e.ageMax != null) out.ageMax = e.ageMax;
  if (e.rankMin != null) out.rankMin = e.rankMin;
  if (e.rankMax != null) out.rankMax = e.rankMax;
  if (e.note?.trim()) out.note = e.note.trim();
  return out;
}
