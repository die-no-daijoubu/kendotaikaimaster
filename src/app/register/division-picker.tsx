"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";

import { formatEligibility } from "@/lib/divisions";
import { evaluateDivisions } from "@/lib/eligibility";
import type { TeamPreference } from "@/types";

import { Fieldset, SelectField } from "./fields";
import { ageAnswerFor, NO_DIVISION, type ParticipantDraft } from "./form-model";
import type { ParticipantFormConfig } from "./participant-form";

/**
 * Which divisions this participant may enter, and what each one is for.
 *
 * Split out of `participant-form.tsx` when that file crossed the 800-line
 * ceiling — the same reason `/admin/brackets` is five files. It is also the
 * natural seam: this is the only block that reasons about eligibility, and it
 * is the one the form adds help text to.
 *
 * **Most of the "people kept doing it wrong" class of error is already gone**
 * and this deliberately does not re-solve it with prose: `evaluateDivisions`
 * offers only what a participant's age and rank allow, so a 15-year-old is
 * never shown Men's 3 Dan. What is wanted on top of that is the *reason* — each
 * offered division's age and rank band, the same `formatEligibility` the public
 * page prints, and a link out to `/divisions` that opens in a new tab so a
 * half-filled form is not lost.
 */
export function DivisionPicker({
  draft,
  config,
  onChange,
}: {
  draft: ParticipantDraft;
  config: ParticipantFormConfig;
  onChange: (next: ParticipantDraft) => void;
}) {
  const participant = {
    ...(ageAnswerFor(config.ageOptions, draft.ageOptionId)
      ? { age: ageAnswerFor(config.ageOptions, draft.ageOptionId) }
      : {}),
    rank: {
      grade: draft.rankGrade || "none",
      ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
    },
    ...(draft.gender ? { gender: draft.gender } : {}),
  };

  const individual = evaluateDivisions(config.divisions, participant, "individual");
  const team = evaluateDivisions(config.divisions, participant, "team");

  const offered = individual.filter((r) => r.eligible);
  const excluded = individual.filter((r) => !r.eligible);
  const offeredTeams = team.filter((r) => r.eligible);

  return (
    <Fieldset
      title="Divisions"
      description={
        <>
          You may enter one individual division and one team division. Only the divisions your age
          and rank allow are listed —{" "}
          {/* Opens in a new tab so a half-filled form is not
              lost, which is the whole reason this is a link rather than a
              paragraph of duplicated bands. */}
          <Link
            href="/divisions"
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 underline underline-offset-4"
          >
            the full list is on the divisions page
            <ExternalLink className="size-3" />
          </Link>
          .
        </>
      }
    >
      {/* The age and rank band of every division being offered, from the same
          `formatEligibility` the public page prints. A "hover or expander on
          each division": a `<select>` cannot carry one per option, so it is one
          expander beneath the field, which also survives a phone. */}
      {offered.length > 0 && (
        <details className="rounded-lg border bg-muted/30 p-3">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            Division Details
          </summary>
          <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
            {offered.map((r) => (
              <li key={r.division.id}>
                <span className="font-medium text-foreground">{r.division.name}</span> —{" "}
                {r.division.eligibility.note ?? formatEligibility(r.division.eligibility)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* **Required, and starting blank** (organizer, 2026-08-27). "Not
          entering an individual division" is still an answer somebody may give
          — it just has to be given, rather than being the value the field
          already held while they scrolled past it. */}
      <SelectField
        label="Individual division"
        required
        value={draft.individualDivisionId}
        options={[
          { value: NO_DIVISION, label: "Not entering an individual division" },
          ...offered.map((r) => ({
            value: r.division.id,
            label: r.division.name,
          })),
        ]}
        onChange={(v) => onChange({ ...draft, individualDivisionId: v })}
        hint={
          // The band of whichever one is chosen, said under the field where it
          // is being read. `note` first — an organizer's own sentence beats a
          // generated one — then `formatEligibility`.
          (() => {
            const chosen = offered.find((r) => r.division.id === draft.individualDivisionId);
            if (!chosen) return undefined;
            return chosen.division.eligibility.note ?? formatEligibility(chosen.division.eligibility);
          })()
        }
      />

      {offeredTeams.length > 0 && (
        <>
          <SelectField
            label="Team division"
            required
            value={draft.teamDivisionId}
            options={[
              { value: NO_DIVISION, label: "Not entering a team division" },
              ...offeredTeams.map((r) => ({ value: r.division.id, label: r.division.name })),
            ]}
            onChange={(v) =>
              onChange({
                ...draft,
                teamDivisionId: v,
                // Clearing the division clears the answer that only made sense
                // alongside it, rather than leaving a stale "looking for a team"
                // on somebody who is not entering one.
                teamPreference: v === NO_DIVISION ? "none" : draft.teamPreference,
              })
            }
          />

          {draft.teamDivisionId && draft.teamDivisionId !== NO_DIVISION && (
            <SelectField
              label="Do you have a team?"
              required
              value={draft.teamPreference === "none" ? "" : draft.teamPreference}
              options={[
                { value: "own-dojo" as TeamPreference, label: "Yes — my dojo is entering a team" },
                {
                  value: "looking-for-open-team" as TeamPreference,
                  label: "No — please place me on an open team",
                },
              ]}
              onChange={(v) => onChange({ ...draft, teamPreference: v })}
              hint="Your dojo's contact will confirm team membership."
            />
          )}
        </>
      )}

      {excluded.length > 0 && (
        <details className="rounded-lg border bg-muted/30 p-3">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            {excluded.length} division{excluded.length === 1 ? "" : "s"} not offered to you
          </summary>
          <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
            {excluded.map((r) => (
              <li key={r.division.id}>
                <span className="font-medium text-foreground">{r.division.name}</span> —{" "}
                {r.reasons.join(" ")}{" "}
                <span className="text-muted-foreground/70">
                  ({r.division.eligibility.note ?? formatEligibility(r.division.eligibility)})
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            {/* Because eligibility fails open, anything hidden here is a definite
                conflict rather than a guess — but the answer might still be
                wrong, and the person to fix it is a human. */}
            If there&rsquo;s an error in which divisions are available, please email
            organiser@example.org.
          </p>
        </details>
      )}
    </Fieldset>
  );
}
