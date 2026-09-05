"use client";

import * as React from "react";
import { Eye, EyeOff, Loader2, Plus, Sparkles, Trash2, Trophy } from "lucide-react";
import { toast } from "sonner";

import { Problems, SaveBar, TextField, useDraft } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DivisionResult, Placement, SpecialAward } from "@/types";

import { saveResultsAction, setResultsPublishedAction } from "./actions";

/**
 * Placings and special awards.
 *
 * The shape is the one a results sheet already has: one row per
 * division with first, second and **two** thirds, plus tournament-level awards
 * that belong to nobody's division ("Youth Fighting Spirit").
 *
 * Every field is editable even where the bracket has an answer. The proposal
 * from the draw is offered with a one-line reason next to it and applied only
 * when somebody presses the button — because the reason a division's result
 * differs from its bracket is always a thing that happened on the day, and the
 * app was not there.
 */

export interface ProposalRow {
  divisionId: string;
  divisionName: string;
  first?: Placement;
  second?: Placement;
  third: Placement[];
  reasons: Record<string, string>;
  complete: boolean;
}

export function ResultsEditor({
  results,
  proposals,
  published,
}: {
  results: { divisionResults: DivisionResult[]; specialAwards: SpecialAward[] };
  proposals: ProposalRow[];
  published: boolean;
}) {
  const [publishing, setPublishing] = React.useState(false);

  const draft = useDraft(
    results,
    async (value) =>
      saveResultsAction({
        divisionResults: value.divisionResults.map((row) => ({
          divisionName: row.divisionName.trim(),
          ...(row.divisionId ? { divisionId: row.divisionId } : {}),
          ...(row.first?.name.trim() ? { first: clean(row.first) } : {}),
          ...(row.second?.name.trim() ? { second: clean(row.second) } : {}),
          third: row.third.filter((p) => p.name.trim()).map(clean),
          ...(row.note?.trim() ? { note: row.note.trim() } : {}),
        })),
        specialAwards: value.specialAwards
          .filter((award) => award.title.trim())
          .map((award) => ({
            title: award.title.trim(),
            recipients: award.recipients.filter((p) => p.name.trim()).map(clean),
          })),
      }),
    { successMessage: "Results saved" }
  );

  const proposalById = new Map(proposals.map((p) => [p.divisionId, p]));

  /** Divisions that have a draw but no row here yet. */
  const missingRows = proposals.filter(
    (p) => !draft.value.divisionResults.some((r) => r.divisionId === p.divisionId)
  );

  function applyProposals() {
    draft.set((current) => {
      const existing = new Map(current.divisionResults.map((r) => [r.divisionId ?? r.divisionName, r]));

      for (const proposal of proposals) {
        const row = existing.get(proposal.divisionId);

        // Only fills blanks. A stated result is never replaced by a derived
        // one — that is the whole difference between a proposal and an answer,
        // and an organizer who corrected a placing by hand must not lose it by
        // pressing this again.
        const first = row?.first ?? proposal.first;
        const second = row?.second ?? proposal.second;

        existing.set(proposal.divisionId, {
          divisionName: proposal.divisionName,
          divisionId: proposal.divisionId,
          ...(first ? { first } : {}),
          ...(second ? { second } : {}),
          third: row?.third?.length ? row.third : proposal.third,
          ...(row?.note ? { note: row.note } : {}),
        });
      }

      return { ...current, divisionResults: [...existing.values()] };
    });
    toast.success("Filled in from the brackets — nothing already stated was changed");
  }

  async function togglePublished() {
    setPublishing(true);
    try {
      const result = await setResultsPublishedAction(!published);
      if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
      else toast.success(published ? "Results withdrawn" : "Results published");
    } finally {
      setPublishing(false);
    }
  }

  const withWinner = draft.value.divisionResults.filter((r) => r.first?.name).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
        <div className="mr-auto">
          <p className="text-sm font-medium">
            {published ? "Results are public" : "Results are not public"}
          </p>
          <p className="text-xs text-muted-foreground">
            {withWinner} of {draft.value.divisionResults.length} division
            {draft.value.divisionResults.length === 1 ? "" : "s"} have a winner recorded.
            {draft.dirty && " Save before publishing — the public page reads the saved document."}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={applyProposals} disabled={!proposals.length}>
          <Sparkles className="size-3.5" />
          Fill in from the brackets
        </Button>
        <Button
          variant={published ? "ghost" : "default"}
          size="sm"
          onClick={togglePublished}
          disabled={publishing || draft.dirty}
        >
          {publishing ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : published ? (
            <EyeOff className="size-3.5" />
          ) : (
            <Eye className="size-3.5" />
          )}
          {published ? "Withdraw" : "Publish results"}
        </Button>
      </div>

      {missingRows.length > 0 && (
        <p className="rounded-lg border border-accent/60 bg-accent/10 p-3 text-xs">
          {missingRows.length} division{missingRows.length === 1 ? " has" : "s have"} a drawn
          bracket but no row here yet: {missingRows.map((p) => p.divisionName).join(", ")}.
          &ldquo;Fill in from the brackets&rdquo; adds them.
        </p>
      )}

      <Problems problems={draft.problems} />

      <div className="space-y-2">
        {draft.value.divisionResults.map((row, index) => (
          <DivisionRow
            key={row.divisionId ?? `${row.divisionName}-${index}`}
            row={row}
            proposal={row.divisionId ? proposalById.get(row.divisionId) : undefined}
            onChange={(patch) =>
              draft.set((current) => ({
                ...current,
                divisionResults: current.divisionResults.map((r, i) =>
                  i === index ? { ...r, ...patch } : r
                ),
              }))
            }
            onRemove={() =>
              draft.set((current) => ({
                ...current,
                divisionResults: current.divisionResults.filter((_, i) => i !== index),
              }))
            }
          />
        ))}

        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            draft.set((current) => ({
              ...current,
              divisionResults: [
                ...current.divisionResults,
                { divisionName: "", third: [] },
              ],
            }))
          }
        >
          <Plus className="size-3.5" />
          Add a division row
        </Button>
      </div>

      <SpecialAwards
        awards={draft.value.specialAwards}
        onChange={(specialAwards) => draft.set((current) => ({ ...current, specialAwards }))}
      />

      <SaveBar draft={draft} label="Save results" sticky />
    </div>
  );
}

const clean = (p: Placement): Placement => ({
  name: p.name.trim(),
  dojoAbbrev: p.dojoAbbrev.trim(),
  ...(p.registrationId ? { registrationId: p.registrationId } : {}),
  ...(p.teamId ? { teamId: p.teamId } : {}),
  ...(p.personId ? { personId: p.personId } : {}),
});

const blank = (): Placement => ({ name: "", dojoAbbrev: "" });

function DivisionRow({
  row,
  proposal,
  onChange,
  onRemove,
}: {
  row: DivisionResult;
  proposal?: ProposalRow;
  onChange: (patch: Partial<DivisionResult>) => void;
  onRemove: () => void;
}) {
  const thirds = row.third.length ? row.third : [blank(), blank()];

  return (
    <div className="rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <TextField
          label="Division"
          className="flex-1"
          value={row.divisionName}
          onChange={(divisionName) => onChange({ divisionName })}
        />
        <Button variant="ghost" size="icon-sm" aria-label="Remove row" onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <PlacementFields
          label="First"
          value={row.first ?? blank()}
          hint={proposal?.first ? proposal.reasons[proposal.first.name] : undefined}
          onChange={(first) => onChange({ first })}
        />
        <PlacementFields
          label="Second"
          value={row.second ?? blank()}
          hint={proposal?.second ? proposal.reasons[proposal.second.name] : undefined}
          onChange={(second) => onChange({ second })}
        />
        {thirds.slice(0, 2).map((third, i) => (
          <PlacementFields
            key={i}
            label={`Third${thirds.length > 1 ? ` (${i + 1} of 2)` : ""}`}
            value={third}
            hint={proposal?.third[i] ? proposal.reasons[proposal.third[i].name] : undefined}
            onChange={(next) => {
              const list = [...thirds];
              list[i] = next;
              onChange({ third: list });
            }}
          />
        ))}
      </div>

      <div className="mt-2">
        <TextField
          label="Note"
          value={row.note ?? ""}
          onChange={(note) => onChange({ note })}
          hint="Anything that explains an unusual result"
        />
      </div>
    </div>
  );
}

function PlacementFields({
  label,
  value,
  hint,
  onChange,
}: {
  label: string;
  value: Placement;
  hint?: string;
  onChange: (value: Placement) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
        <TextField
          label={label}
          value={value.name}
          onChange={(name) => onChange({ ...value, name })}
        />
        <TextField
          label="Dojo"
          value={value.dojoAbbrev}
          onChange={(dojoAbbrev) => onChange({ ...value, dojoAbbrev: dojoAbbrev.toUpperCase() })}
        />
      </div>
      {hint && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Trophy className="size-3" />
          {hint}
        </p>
      )}
    </div>
  );
}

function SpecialAwards({
  awards,
  onChange,
}: {
  awards: SpecialAward[];
  onChange: (awards: SpecialAward[]) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="text-sm font-medium">Special awards</p>
      <p className="text-xs text-muted-foreground">
        Awards that belong to the tournament rather than to a division — Fighting Spirit and the
        like. Several people can share one.
      </p>

      {awards.map((award, index) => {
        const recipients = award.recipients.length ? award.recipients : [blank()];
        const set = (patch: Partial<SpecialAward>) =>
          onChange(awards.map((a, i) => (i === index ? { ...a, ...patch } : a)));

        return (
          <div key={index} className={cn("space-y-2 rounded-md border p-2")}>
            <div className="flex items-center gap-2">
              <TextField
                label="Award"
                className="flex-1"
                value={award.title}
                onChange={(title) => set({ title })}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Remove award"
                onClick={() => onChange(awards.filter((_, i) => i !== index))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>

            {recipients.map((recipient, r) => (
              <div key={r} className="grid gap-2 sm:grid-cols-[1fr_6rem_auto] sm:items-end">
                <TextField
                  label="Recipient"
                  value={recipient.name}
                  onChange={(name) => {
                    const list = [...recipients];
                    list[r] = { ...recipient, name };
                    set({ recipients: list });
                  }}
                />
                <TextField
                  label="Dojo"
                  value={recipient.dojoAbbrev}
                  onChange={(dojoAbbrev) => {
                    const list = [...recipients];
                    list[r] = { ...recipient, dojoAbbrev: dojoAbbrev.toUpperCase() };
                    set({ recipients: list });
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove recipient"
                  className="mb-1"
                  onClick={() => set({ recipients: recipients.filter((_, i) => i !== r) })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}

            <Button
              variant="ghost"
              size="sm"
              onClick={() => set({ recipients: [...recipients, blank()] })}
            >
              <Plus className="size-3.5" />
              Add a recipient
            </Button>
          </div>
        );
      })}

      <Button
        variant="outline"
        size="sm"
        onClick={() => onChange([...awards, { title: "", recipients: [blank()] }])}
      >
        <Plus className="size-3.5" />
        Add an award
      </Button>
    </div>
  );
}
