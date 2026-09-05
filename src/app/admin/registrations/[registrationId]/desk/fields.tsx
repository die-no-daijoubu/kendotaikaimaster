"use client";

/**
 * The three fields that change what a competitor is entered in.
 *
 * Split out of `desk.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Choice, Field } from "@/components/admin/editor";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { type DeskDraft } from "@/lib/desk-form";
import { checkEligibility } from "@/lib/eligibility";
import { formatCents } from "@/lib/pricing";
import type { DeskContext } from "@/lib/registration-desk";
import type { Division, PriceItem, Registration, TournamentSettings } from "@/types";
import { assignTeamAction } from "../actions";

/**
 * A division picker that says when the choice does not fit.
 *
 * Warned, never blocked — the same rule the reassignment dialog follows. An
 * organizer putting somebody into a division deliberately knows something the
 * age band does not, and eligibility fails open everywhere else in this app.
 *
 * Cancelled and merged divisions are offered *only* when somebody is already in
 * one, so a picker cannot lose where they are, and cannot be used to enter a
 * division that will not run.
 */
export function DivisionPicker({
  label,
  kind,
  divisions,
  value,
  onChange,
  participant,
}: {
  label: string;
  kind: "individual" | "team";
  divisions: Division[];
  value: string;
  onChange: (id: string) => void;
  participant: {
    rank: Registration["rank"];
    ageOptionId: string;
    gender: DeskDraft["gender"];
    settings: TournamentSettings;
  };
}) {
  const ofKind = divisions.filter((d) => d.kind === kind);
  const offered = ofKind.filter((d) => d.status === "active" || d.id === value);

  const age = participant.settings.ageOptions.find((a) => a.id === participant.ageOptionId);
  const chosen = ofKind.find((d) => d.id === value);
  const verdict =
    chosen && age
      ? checkEligibility(chosen, {
          age: {
            optionId: age.id,
            label: age.label,
            minYears: age.minYears,
            ...(age.maxYears != null ? { maxYears: age.maxYears } : {}),
          },
          rank: participant.rank,
          ...(participant.gender ? { gender: participant.gender } : {}),
        })
      : null;

  return (
    <div className="space-y-1.5">
      <Choice
        label={label}
        value={value || "__none__"}
        options={[
          { value: "__none__", label: "None" },
          ...offered.map((d) => ({
            value: d.id,
            label: d.status === "active" ? d.name : `${d.name} (${d.status})`,
          })),
        ]}
        onChange={(next) => onChange(next === "__none__" ? "" : next)}
      />
      {verdict && !verdict.eligible && (
        <p className="flex gap-1.5 text-xs text-warn">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
          {verdict.reasons.join(" ")} Saved anyway if you mean it.
        </p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Meals
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The meals, with the ones that can no longer be ordered still shown.
 *
 * A meal already paid for has to stay visible and removable after catering
 * closes, or the next save silently drops it. Adding one is what needs a reason —
 * and the server is what decides that, not this list.
 */
export function MealsField({
  items,
  draft,
  days,
  mealsEnabled,
  onChange,
}: {
  items: PriceItem[];
  draft: DeskDraft;
  days: TournamentSettings["days"];
  mealsEnabled: boolean;
  onChange: (meals: DeskDraft["meals"]) => void;
}) {
  const attending = new Set(draft.dayIds);

  const toggle = (item: PriceItem, on: boolean) => {
    const next = { ...draft.meals };
    if (on) next[item.id] = { optionId: item.options?.[0]?.id ?? "", quantity: 1 };
    else delete next[item.id];
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Meals</p>
      {items.length === 0 && <p className="text-xs text-muted-foreground">No meals are on the price list.</p>}
      {items.map((item) => {
        const chosen = draft.meals[item.id];
        const forDayNotAttending = !item.dayIds.some((d) => attending.has(d));
        const dayNames = item.dayIds
          .map((id) => days.find((d) => d.id === id)?.label.split("—")[0].trim() ?? id)
          .join(", ");

        return (
          <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-2.5">
            <Checkbox
              checked={Boolean(chosen)}
              onCheckedChange={(on) => toggle(item, on === true)}
              aria-label={item.label}
            />
            <div className="min-w-40 flex-1">
              <p className="text-sm">{item.label}</p>
              <p className="text-xs text-muted-foreground">
                {dayNames} · {formatCents(item.amountCents)}
                {!mealsEnabled && " · not on sale"}
                {forDayNotAttending && " · they are not attending that day"}
              </p>
            </div>
            {chosen && item.options?.length ? (
              <Choice
                value={chosen.optionId || item.options[0].id}
                options={item.options.map((o) => ({ value: o.id, label: o.label }))}
                onChange={(next) =>
                  onChange({ ...draft.meals, [item.id]: { ...chosen, optionId: next } })
                }
                className="w-44"
              />
            ) : null}
            {chosen && (
              <Input
                type="number"
                min={1}
                max={10}
                value={chosen.quantity}
                aria-label={`${item.label} quantity`}
                onChange={(e) =>
                  onChange({
                    ...draft.meals,
                    [item.id]: { ...chosen, quantity: Number(e.target.value) || 1 },
                  })
                }
                className="h-8 w-16 text-right tabular-nums"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Team
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Putting one person on one team, saved on its own.
 *
 * Not part of the draft above, because it writes to the team as well as the
 * registration and has to do both in one commit. It is also deliberately *not*
 * the teams board's save, which rewrites every team in the year — two organizers
 * with that screen open overwrite each other, and this one touches
 * three documents.
 */
export function TeamAssignment({
  registration,
  context,
}: {
  registration: Registration;
  context: DeskContext;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [teamId, setTeamId] = React.useState(registration.teamId ?? "");

  const assign = async (next: string) => {
    setTeamId(next);
    setBusy(true);
    const result = await assignTeamAction(registration.id, { teamId: next });
    setBusy(false);

    if (result.ok) {
      toast.success(next ? `On ${result.teamName}` : "Taken off their team");
      router.refresh();
    } else {
      setTeamId(registration.teamId ?? "");
      toast.error(result.problems[0] ?? "That could not be saved");
    }
  };

  if (!registration.teamDivisionId) {
    return (
      <Field label="Team" hint="They have not entered a team division.">
        {() => <p className="text-sm text-muted-foreground">—</p>}
      </Field>
    );
  }

  return (
    <Field
      label="Team"
      hint={
        context.teams.length
          ? "Saved immediately, on its own — it writes to the team as well."
          : "No teams exist in that division yet. Build them on Teams."
      }
    >
      {() => (
        <div className="flex items-center gap-2">
          <Choice
            value={teamId || "__none__"}
            options={[
              { value: "__none__", label: "No team" },
              ...context.teams.map((t) => ({
                value: t.id,
                label: `${t.name} · ${t.memberCount} member${t.memberCount === 1 ? "" : "s"}`,
              })),
            ]}
            onChange={(next) => assign(next === "__none__" ? "" : next)}
            className="flex-1"
          />
          {busy && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </div>
      )}
    </Field>
  );
}
