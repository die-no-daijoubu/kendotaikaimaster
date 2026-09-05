"use client";

import * as React from "react";

import { LABELS } from "@/lib/branding";
import { formatLong } from "@/lib/dates";
import { formatCents, shinsaFeeFor } from "@/lib/pricing";
import { candidateGrades, checkShinsaEligibility } from "@/lib/shinsa";
import {
  RANK_LABEL,
  type EventDay,
  type PriceItem,
  type RankGrade,
  type ShinsaRules,
} from "@/types";

import { CheckField, Fieldset, SelectField, TextField } from "./fields";
import type { ParticipantDraft } from "./form-model";

/**
 * The promotion exam's questions, asked only of somebody sitting it.
 *
 * **A block behind one checkbox, and that is the whole design.** Every field
 * here is meaningless to a competitor — a federation id, where a certificate
 * was granted, whether this is a kata retest — and asking the hall for them is
 * how a form starts collecting everybody's date of birth. Nearly nobody sits
 * the exam; nearly nobody sees any of this.
 *
 * **The verdict is shown before it is submitted, and that is new on
 * 2026-09-04.** This block used to print the rule in words beside the field it
 * is measured from and stop there, on the reasoning that a browser
 * second-guessing the server would be a second answer to one question. The
 * reasoning was right and the conclusion did not follow: printing *"3 years at
 * the current grade"* over a date fourteen months short of it is not telling
 * somebody they are short, and the note claiming they would "find out before
 * they pay rather than after" was describing a thing the code did not do.
 * Reported from the deployed demo by a 3 Dan who filled the whole form in.
 *
 * So it runs `checkShinsaEligibility` — **the same pure function the server
 * runs**, over the same table and the same exam date, exactly as the desk's own
 * panel has always done. That is not a second implementation: there is one, in
 * `lib/shinsa.ts`, and the server runs it again on submission where it is the
 * copy that decides. What a browser cannot do is grant the exception, which is
 * why an organizer's screen and this one show the same refusal and only one of
 * them offers a way past it.
 *
 * Split out of `participant-form.tsx` rather than added to it: that file was
 * already the longest in the registration flow, and this is a self-contained
 * question with its own vocabulary.
 */

export interface ShinsaFieldsConfig {
  /** The grades this event examines, lowest first. Empty means it examines none. */
  grades: RankGrade[];
  /** The day it runs on, for saying which day it is. */
  day: EventDay;
  /** Fee items, so the block can print what it will cost. */
  feeItems: PriceItem[];
  /** Hidden for a waived guest, the same rule the rest of the form follows. */
  hidePrices?: boolean;
  /** What each rule asks, in words: `{ "1-dan": "3 months, from age 13" }`. */
  requirements: Record<string, string>;
  /**
   * The table itself, so the verdict can be previewed rather than only the
   * requirement printed. `requirements` is what the rule *asks*; this is what
   * decides whether this candidate meets it.
   */
  rules: ShinsaRules;
}

export function ShinsaFields({
  draft,
  config,
  onChange,
}: {
  draft: ParticipantDraft;
  config: ShinsaFieldsConfig;
  onChange: (next: ParticipantDraft) => void;
}) {
  // One `patch`, never two `set`s — see the long note in `participant-form.tsx`
  // about why two calls in one handler silently discard the first.
  const patch = (fields: Partial<ParticipantDraft>) => onChange({ ...draft, ...fields });
  const setShinsa = (fields: Partial<ParticipantDraft["shinsa"]>) =>
    patch({ shinsa: { ...draft.shinsa, ...fields } });

  const dayName = config.day.label.split("—")[0].trim();

  /*
   * The grades **this candidate** may sit for, not the grades the event runs.
   *
   * `candidateGrades` is the ladder and lives in `lib/shinsa.ts`, which is also
   * what `checkShinsaEligibility` enforces on the server. Drawing the picker
   * from the same function is the only reason it is safe to draw it at all: a
   * client-side list that guessed differently from the server would offer
   * somebody a grade their submission is then refused for.
   *
   * Narrowed by the event's own table too, so an event that stops at 2 Dan
   * offers a 2 Dan nothing rather than an exam it does not run.
   */
  const offered = React.useMemo(() => {
    const examined = new Set(config.grades);
    return candidateGrades(draft.rankGrade || "none").filter((g) => examined.has(g));
  }, [config.grades, draft.rankGrade]);

  const gradeOptions = offered.map((grade) => ({
    value: grade,
    label: RANK_LABEL[grade],
  }));

  /*
   * Whether there is a current grade to ask questions about.
   *
   * `""` is nobody has answered the rank question yet and `"none"` is "No
   * rank", a real answer a beginner gives. Both mean the same thing here:
   * there is no certificate, so the two questions about one are not asked.
   * `below-1-kyu` is an import artefact meaning "some kyu, unspecified" —
   * those people do hold something, and their certificate is what says what.
   */
  const holdsAGrade = Boolean(draft.rankGrade) && draft.rankGrade !== "none";

  /*
   * The next grade up, chosen for them.
   *
   * Almost every candidate has exactly one answer here — 1 Kyu tests for 1 Dan
   * and there is nothing else it could be — and a required picker with one
   * option is a click that exists only to be made. The lowest offered grade is
   * the one immediately above what they hold, which is the answer for everyone
   * except a kyu grade deliberately reaching higher.
   *
   * It also **clears a choice that has stopped being valid**: somebody who
   * picks 1 Dan and then corrects their rank downward must not carry the old
   * answer through to a submission the server would refuse.
   */
  const chosen = draft.shinsa.testingFor;
  React.useEffect(() => {
    if (!draft.shinsa.entering) return;
    if (chosen && offered.includes(chosen)) return;
    const next = offered[0] ?? "";
    if (next !== chosen) setShinsa({ testingFor: next });
    // `setShinsa` closes over the draft and is rebuilt every render; depending
    // on it would re-run this on every keystroke in the block.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.shinsa.entering, chosen, offered]);

  /*
   * `shinsaFeeFor`, not a `find` of its own — and it was a `find` of its own
   * once, which is how the form came to tell a 6 Kyu candidate *"There is no
   * fee listed for 6 Kyu yet — please write to the organizers"* over a price
   * list that prices every kyu grade at once.
   *
   * The lookup has a rule in it now (one kyu fee covers the kyu grades) and the
   * rule lived in `lib/pricing`, where the cart reads it. A second copy here
   * disagreed with the copy that does the charging, which is the drift this
   * codebase keeps saying not to introduce — the sentence on screen said the
   * exam could not be priced while `priceCart` was perfectly willing to charge
   * for it.
   */
  const fee = draft.shinsa.testingFor
    ? shinsaFeeFor(config.feeItems, draft.shinsa.testingFor)
    : undefined;
  const surcharge = fee?.nonMemberSurchargeCents ?? 0;

  /*
   * The server's answer, run here as the fields are typed.
   *
   * Only once there is enough typed to have an opinion — a verdict about a
   * blank form is a refusal for not being filled in, which the Continue button
   * already says more usefully. `rankDate` is deliberately *not* in that
   * condition: a candidate holding no rank never types one, and the rule knows
   * that a kyu grade asks for no history.
   *
   * `exceptionGrantedBy` is absent and cannot be supplied, because a registrant
   * does not get to grant themselves one — `participantSchema` has no field for
   * it. So this is the verdict an organizer would also see before deciding
   * whether to bend it, which is the honest thing to show.
   */
  const verdict =
    draft.shinsa.entering && draft.shinsa.testingFor && draft.dateOfBirth
      ? checkShinsaEligibility(
          {
            currentRank: draft.rankGrade || "none",
            testingFor: draft.shinsa.testingFor,
            dateOfBirth: draft.dateOfBirth,
            ...(draft.shinsa.rankDate ? { rankDate: draft.shinsa.rankDate } : {}),
          },
          config.rules,
          config.day.date
        )
      : null;

  /*
   * Whether the exception box is the way past this.
   *
   * The verdict above is computed **without** the claim on purpose, so it keeps
   * answering the prior question — would the rules refuse them at all — however
   * much of the box has been filled in. Asking it *with* the claim would make
   * the box disappear the moment somebody typed into it, taking the sentence
   * explaining why they needed it along too.
   *
   * The desk's panel splits it the same way, for the same reason.
   */
  // Narrowed rather than a boolean, so the refusal's own sentence is reachable
  // without TypeScript having to be told twice which arm of the union it is.
  const refusal = verdict && !verdict.ok ? verdict : null;
  const exceptionNamed =
    draft.shinsa.exceptionGrantedBy.trim() !== "" &&
    draft.shinsa.exceptionFederation.trim() !== "";

  return (
    <Fieldset
      title={LABELS.Shinsa}
      description={
        <>
          The promotion examination, on {dayName}
          {config.day.date ? ` (${formatLong(config.day.date)})` : ""}. Leave this alone if you are
          not testing.
        </>
      }
    >
      <CheckField
        checked={draft.shinsa.entering}
        onChange={(entering) => setShinsa({ entering })}
        label={`I am sitting the ${LABELS.shinsa}`}
        detail={
          config.grades.length
            ? `Grades examined at this event: ${config.grades.map((g) => RANK_LABEL[g]).join(", ")}.`
            : // Said out loud rather than drawn as an empty picker. An event
              // that runs an exam and lists no grades is a half-finished setup,
              // and a candidate should be told rather than left choosing from
              // nothing.
              "No grades have been set up for the examination yet — please write to the organizers."
        }
      />

      {/* Ticked, but the ladder and this event's table have nothing in common
          for them — a 4 Dan at an event that examines up to 4 Dan, or somebody
          who has not answered their own rank yet. Said in a sentence rather
          than shown as an empty picker, because "there is nothing here for
          you" and "this is still loading" look identical otherwise. */}
      {draft.shinsa.entering && config.grades.length > 0 && offered.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {draft.rankGrade
            ? `There is no grade at this event for a ${RANK_LABEL[draft.rankGrade]} to test for — ` +
              `promotions are one grade at a time, and the next one above ${LABELS.rank} ` +
              `${RANK_LABEL[draft.rankGrade]} is not examined here.`
            : `Choose your current ${LABELS.rank} above and the grade you may test for will follow from it.`}
        </p>
      )}

      {draft.shinsa.entering && offered.length > 0 && (
        <div className="space-y-4 rounded-lg border bg-muted/30 p-4">
          {/* One option is not a question. A 1 Kyu tests for 1 Dan and there
              is nothing else on offer, so the answer is stated rather than
              asked for — the picker only appears where a kyu candidate really
              does have a range to choose from. */}
          {gradeOptions.length === 1 ? (
            <div className="space-y-1">
              <p className="text-sm font-medium">Testing for</p>
              <p className="text-sm">
                {RANK_LABEL[offered[0]]}
                <span className="text-muted-foreground">
                  {" — the next grade above "}
                  {RANK_LABEL[draft.rankGrade || "none"]}.
                </span>
              </p>
              {config.requirements[offered[0]] && (
                <p className="text-xs text-muted-foreground">{config.requirements[offered[0]]}</p>
              )}
            </div>
          ) : (
            <SelectField
              label="Which grade are you testing for?"
              value={draft.shinsa.testingFor}
              options={gradeOptions}
              onChange={(testingFor) => setShinsa({ testingFor })}
              required
              hint={
                draft.shinsa.testingFor && config.requirements[draft.shinsa.testingFor]
                  ? config.requirements[draft.shinsa.testingFor]
                  : `Up to ${RANK_LABEL[offered[offered.length - 1]]} from ${RANK_LABEL[draft.rankGrade || "none"]}.`
              }
            />
          )}

          {/* The date the waiting period is measured *from*, so the rule is
              printed against the field it applies to rather than in a note
              somebody scrolls past.

              **Both are hidden for a candidate holding no rank**, because
              neither has a truthful answer: there is no current grade, so there
              is no certificate, no date on it and nowhere it was granted. A
              beginner sitting their first kyu grading was being shown two
              required fields they could only invent something for. The rule
              that needs the date has not moved — `checkShinsaEligibility`
              refuses a missing one wherever the grade carries a waiting period,
              which is every dan grade and no kyu grade, so it is asked exactly
              when it means something. */}
          {holdsAGrade && (
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="When was your current grade granted?"
                type="date"
                value={draft.shinsa.rankDate}
                onChange={(rankDate) => setShinsa({ rankDate })}
                hint="As printed on the certificate."
                required
              />
              <TextField
                label="Where was it granted?"
                value={draft.shinsa.rankLocation}
                onChange={(rankLocation) => setShinsa({ rankLocation })}
                placeholder="Spring Shinsa, Chicago"
                required
              />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {/* On the participant, not on the exam block: the registration
                already has a place for a date of birth and a second copy is a
                copy that can disagree. It is asked here because this is the
                only thing that needs it. */}
            <TextField
              label="Date of birth"
              type="date"
              value={draft.dateOfBirth}
              onChange={(dateOfBirth) => patch({ dateOfBirth })}
              hint="For the examiners' list and the certificate."
              required
            />
            <TextField
              label={LABELS.federationId}
              value={draft.shinsa.federationId}
              onChange={(federationId) => setShinsa({ federationId })}
              hint="The federation files the grading against this number."
              required
            />
          </div>

          {/*
            The verdict, next to the two dates it is measured from.

            Three of the four answers are worth showing and the fourth is not:
            "clear" is the ordinary case and a green tick on it would be noise
            beside a form that is simply working. What must never be silent is a
            refusal, which used to be — the entry was taken all the way to
            submission and refused there, after every other question had been
            answered.

            The grace period gets a note of its own because it is *taken*: a
            candidate a fortnight short is accepted, nothing is recorded as an
            exception, and telling them they are short without telling them it
            is fine would invent a problem the rules do not have.
          */}
          {refusal && (
            <div className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
              <div>
                <p className="text-sm font-medium">Not eligible to test yet.</p>
                <p className="mt-1 text-sm text-muted-foreground">{refusal.because}</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Check the date on the {LABELS.menjo} first for any typos. If it is right and you
                  have been granted an exception by a {LABELS.sensei}, provide their name and
                  federation.
                </p>
              </div>

              {/*
                The way past it, and the only one a candidate has.

                Both halves are required together — a name with no federation is
                not something an organizer can check, and kendo has more than one
                Tanaka Sensei. `shinsaAnswersSchema` demands the pair, so asking
                for one here would let a submission through the form and have it
                refused on the server.

                What this records is a **claim**, said plainly on the line below
                so nobody reads the box as approval. `admitToShinsa` stamps it
                `selfDeclared` and the panel's list prints it as unverified.
              */}
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label={`Name of the ${LABELS.sensei} who granted it`}
                  value={draft.shinsa.exceptionGrantedBy}
                  onChange={(exceptionGrantedBy) => setShinsa({ exceptionGrantedBy })}
                  placeholder="K. Tanaka"
                  required
                />
                <TextField
                  label="Their federation"
                  value={draft.shinsa.exceptionFederation}
                  onChange={(exceptionFederation) => setShinsa({ exceptionFederation })}
                  placeholder="Your federation"
                  required
                />
              </div>

              <p className="text-xs text-muted-foreground">
                {exceptionNamed
                  ? "Recorded as your own account of it. The organizers will check with " +
                    `${draft.shinsa.exceptionGrantedBy.trim()} before the examination.`
                  : "This is recorded as your own account of it, not as an approval — the " +
                    "organizers check it before the examination."}
              </p>
            </div>
          )}

          {verdict?.ok && verdict.state === "within-grace" && (
            <p className="text-xs text-muted-foreground">{verdict.note} This entry is fine.</p>
          )}

          <CheckField
            checked={draft.shinsa.kataOnly}
            onChange={(kataOnly) => setShinsa({ kataOnly })}
            label="This is a kata-only retest"
            detail="Tick this only if you have already passed the shiai half."
          />

          <CheckField
            checked={!draft.shinsa.federationMember}
            onChange={(notMember) => setShinsa({ federationMember: !notMember })}
            label="I am not a member of the hosting federation"
            {...(surcharge && !config.hidePrices
              ? { detail: `A non-member surcharge of ${formatCents(surcharge)} applies.` }
              : {})}
          />

          {/* What it costs, from the price list, the same way the day items
              print theirs. A grade with no fee item says so rather than
              printing nothing: the server refuses that entry, and finding out
              here beats finding out at the review step. */}
          {!config.hidePrices && draft.shinsa.testingFor && (
            <p className="text-xs text-muted-foreground">
              {fee
                ? `${RANK_LABEL[draft.shinsa.testingFor]}: ${formatCents(
                    fee.amountCents
                  )}${surcharge && !draft.shinsa.federationMember ? ` + ${formatCents(surcharge)} non-member` : ""}.`
                : `There is no fee listed for ${RANK_LABEL[draft.shinsa.testingFor]} yet — please write to the organizers.`}
            </p>
          )}
        </div>
      )}
    </Fieldset>
  );
}
