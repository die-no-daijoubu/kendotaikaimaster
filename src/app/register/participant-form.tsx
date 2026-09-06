"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PARTICIPATION_OPTIONS, participationProblems } from "@/lib/participation";
import { dayItemsFor, formatCents, unitPrice } from "@/lib/pricing";
import type { ResolvedCollectionPolicy } from "@/lib/collection-policy";
import type {
  AgeOption,
  Division,
  EventDay,
  Gender,
  ParticipationType,
  PriceItem,
} from "@/types";

import {
  SearchSelectField,
  AddressLookupField,
  CheckField,
  Fieldset,
  RankField,
  SelectField,
  TextAreaField,
  TextField,
} from "./fields";

import { DivisionPicker } from "./division-picker";
import { ShinsaFields, type ShinsaFieldsConfig } from "./shinsa-fields";
import { ageAnswerFor, draftIsMinor, type ParticipantDraft } from "./form-model";

/**
 * One participant's answers.
 *
 * The conditional reveals here are a paper form's rules, rebuilt from
 * configuration rather than hand-wired: the guardian block on age, the
 * divisions on whether the tournament day is among the chosen ones, and the
 * volunteer extras on whether the dojo hosts. That is the whole reason the form
 * is data-driven — a hand-built form encodes twelve of these by hand and every one
 * of them was a deploy to change.
 *
 * **The order is now the interview's order**. "What are you here
 * to do" used to sit above "which days", which asked whether somebody was
 * competing before knowing whether they were coming on the day the competition
 * happens; the server then overrode the answer anyway, because `divisionHold`
 * clears divisions when the tournament day is not among the chosen ones. It is
 * asked after the days now, and only when the tournament day is one of them.
 *
 * **Two blocks left this file for the party-wide steps around it.** Meals are
 * asked once for the whole registration (`step-food.tsx`) and the waiver once
 * with a signature per person (`step-waiver.tsx`). Both are still rendered here
 * for `mode="edit"`, where there is exactly one participant and no wizard —
 * the meal picker below is that, and `/register/manage` would otherwise lose
 * the ability to change an order at all.
 */


const GENDER_OPTIONS: { value: Gender | "none"; label: string }[] = [
  { value: "none", label: "Prefer not to answer" },
  { value: "man", label: "Man" },
  { value: "woman", label: "Woman" },
  { value: "nonbinary", label: "Non-binary" },
  { value: "other", label: "Other" },
];

export interface ParticipantFormConfig {
  /**
   * What this event asks for — `TournamentSettings.collect`, resolved by
   * `lib/collection-policy.ts`.
   *
   * A render decision only. The server re-checks it on submission for the same
   * reason it re-checks everything else: a browser is not where a rule is
   * enforced. What this buys is that a field the event does not collect is not
   * *shown*, which is the whole point — an address nobody typed cannot be
   * stored, leaked, or asked about.
   */
  collect: ResolvedCollectionPolicy;
  ageOptions: AgeOption[];
  ageCutoffDate: string;
  /** Only the days the active window will sell. */
  days: EventDay[];
  /** Every active `event-day` item, so a day that sells two can offer both. */
  dayItems: PriceItem[];
  mealItems: PriceItem[];
  mealsEnabled: boolean;
  divisions: Division[];
  isHostDojo: boolean;
  /**
   * Whether to draw prices for this participant at all.
   *
   * A waived 7 Dan used to read "$50.00" beside Saturday and then a total of
   * $0.00. Nothing was wrong with either half — the figures come from the price
   * list as the form draws, and the waiver is applied by `priceCart` at review
   * — but the pair is confusing, and the confusing half is the one the form
   * chose to show. Absent on the edit screen, where a stored registration
   * already carries its own answer.
   */
  hidePrices?: (draft: ParticipantDraft) => boolean;
  /**
   * Offer only the age bands under 18.
   *
   * Set for every participant after the first, and for the first one too when
   * the registrant has said they are not attending — an eighteen-year-old
   * registers themselves (organizer, 2026-08-27). It is a *filter on what is
   * offered*, not a validation: `draftIsMinor` still decides the guardian
   * block, so nothing downstream has to trust this.
   */
  minorsOnly?: boolean;
  /**
   * The name whose email and address this participant inherits.
   *
   * Set for an added minor, whose contact details are the adult's by
   * definition — the form already told them "for a competitor under 18, use the
   * guardian's address". Those fields are hidden rather than repeated, which is
   * most of what made a second card feel like filling the whole form again.
   * `carryForward` supplies the values; this only decides whether they are
   * drawn.
   */
  inheritedFrom?: string;
  /**
   * The promotion exam, when this event runs one.
   *
   * Absent means it does not, and no question about it is asked — the same
   * shape as `hidePrices` and for the same reason: whether an exam exists is
   * read off the settings, which this component has never been handed.
   */
  shinsa?: ShinsaFieldsConfig;
}

export function ParticipantForm({
  draft,
  config,
  onChange,
  /**
   * `"edit"` drops the waiver block. A signature already exists, made on a
   * particular day from a particular address, and the date somebody signed is
   * part of what makes it one — re-collecting it on every edit would quietly
   * replace it with today's.
   */
  mode = "create",
}: {
  draft: ParticipantDraft;
  config: ParticipantFormConfig;
  onChange: (next: ParticipantDraft) => void;
  mode?: "create" | "edit";
}) {
  /**
   * Change several fields at once — **the only safe way to change more than
   * one**, and `set` is defined in terms of it rather than the other way round.
   *
   * `draft` is a prop, so it is the value from *this* render. Two `set` calls in
   * one handler therefore both spread the same stale draft and the second wins;
   * the first field silently reverts. That is not theoretical — it shipped, and
   * it made the rank picker impossible to use: `set("rankGrade")` followed by
   * `set("rankTitle")` discarded the grade every time, so every registrant was
   * stuck on "No rank" and no sensei could be fee-waived. The address lookup had
   * it too, five calls deep, and filled in one field of five.
   *
   * Found, driving the real form. exercised the same
   * paths through the Server Functions and could not have seen it.
   */
  const patch = (fields: Partial<ParticipantDraft>) => onChange({ ...draft, ...fields });

  const set = <K extends keyof ParticipantDraft>(key: K, value: ParticipantDraft[K]) =>
    patch({ [key]: value } as Partial<ParticipantDraft>);

  const minor = draftIsMinor(config.ageOptions, draft);
  const age = ageAnswerFor(config.ageOptions, draft.ageOptionId);
  /**
   * — nothing is priced on screen for somebody who will not be
   * charged. Decided by the caller, because whether a fee is waived depends on
   * the fee-waiver *rule*, which this component has never been handed and
   * should not be: it carries the list of comped guests.
   */
  const hidePrices = Boolean(config.hidePrices?.(draft));

  const selectedDays = config.days.filter((d) => draft.dayIds.includes(d.id));
  const onTournamentDay = selectedDays.some((d) => d.kind === "tournament");
  // Two facts again: here to compete, and here on the day it happens. The
  // divisions are asked about only when both hold — `divisionHold` on the
  // server draws the same conclusion, and it is the one that counts.
  const competing = draft.participation === "competing";
  const entersTournament = onTournamentDay && competing;
  // Unanswered raises nothing: the shinpan floor only has an opinion once a
  // capacity has been chosen, and `detailProblems` is what refuses a blank.
  const participationIssues = !draft.participation
    ? []
    : participationProblems(draft.participation, {
    // Unanswered reads as "no rank" for the previews below — the same thing the
    // form showed before an unanswered rank was distinguishable at all. The
    // list re-evaluates the moment a rank is picked, and `missing()` refuses
    // the submission until one is.
        grade: draft.rankGrade || "none",
        ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
      });

  const toggleDay = (dayId: string) => {
    const next = draft.dayIds.includes(dayId)
      ? draft.dayIds.filter((d) => d !== dayId)
      : config.days.filter((d) => d.id === dayId || draft.dayIds.includes(d.id)).map((d) => d.id);

    // Dropping a day drops the meals that belonged to it. Leaving a Saturday
    // lunch on a registration that no longer includes Saturday is a catering
    // number that is wrong in a way nobody notices until the day.
    const meals = Object.fromEntries(
      Object.entries(draft.meals).filter(([itemId]) => {
        const item = config.mealItems.find((m) => m.id === itemId);
        return item?.dayIds.some((d) => next.includes(d));
      })
    );

    // A choice about a day they are no longer attending is refused by the
    // schema, and would otherwise sit in the draft until submission.
    const dayChoices = Object.fromEntries(
      Object.entries(draft.dayChoices).filter(([dayId]) => next.includes(dayId))
    );

    onChange({ ...draft, dayIds: next, dayChoices, meals });
  };

  /**
   * All the days at once — the select-all.
   *
   * Clears rather than being a one-way door, because the commonest use of it is
   * "everything except Friday": tick all three, then untick one. Clearing drops
   * the day choices and meals with them, on the same reasoning as `toggleDay` —
   * a Saturday afternoon choice on a registration with no Saturday is refused
   * by the schema, and a lunch on it is a catering number nobody notices is
   * wrong until the day.
   */
  const allDaysChosen =
    config.days.length > 0 && config.days.every((d) => draft.dayIds.includes(d.id));

  const selectAllDays = () => {
    if (allDaysChosen) {
      onChange({ ...draft, dayIds: [], dayChoices: {}, meals: {} });
      return;
    }
    onChange({ ...draft, dayIds: config.days.map((d) => d.id) });
  };

  return (
    <div className="space-y-8">
      {/* ── Who is competing ────────────────────────────────────────────── */}
      <Fieldset title="Participant">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="First name"
            required
            autoComplete="given-name"
            value={draft.firstName}
            onChange={(v) => set("firstName", v)}
          />
          <TextField
            label="Last name"
            required
            autoComplete="family-name"
            value={draft.lastName}
            onChange={(v) => set("lastName", v)}
          />
          {/* Hidden for an added minor: their email and phone are the adult's
              by definition, and the form has already said so ("for a
              competitor under 18, use the guardian's address"). Inherited by
              `carryForward`, stated below rather than re-typed. */}
          {!config.inheritedFrom && (
            <>
              <TextField
                label="Email"
                type="email"
                required
                autoComplete="email"
                value={draft.email}
                onChange={(v) => set("email", v)}
                hint={minor ? "For a competitor under 18, use the guardian's address." : undefined}
              />
              {config.collect.phone && (
                <TextField
                  label="Phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  value={draft.phone}
                  onChange={(v) => set("phone", v)}
                />
              )}
            </>
          )}
        </div>


        {/*
          The whole address block, or none of it.

          Not field-by-field: a form asking for a city and a postcode with no
          street above them is a worse form than either asking for an address or
          not. `collect.address` is one switch because an address is one answer.
        */}
        {!config.inheritedFrom && config.collect.address && (
        <div className="grid gap-4 sm:grid-cols-2">
          {/*
            Picking a suggestion fills the city, state and ZIP below rather than
            replacing the street line with a whole formatted address — those
            three are separate fields on this form, and pasting "200 Example
            Avenue, Springfield, MA 02026, USA" into "Street address" is worse than
            what people type themselves. Everything stays editable afterwards.
          */}
          <AddressLookupField
            label="Street address"
            required
            className="sm:col-span-2"
            value={draft.street1}
            onChange={(v) => set("street1", v)}
            onResolved={(candidate) => {
              // One write, not five — see `patch`. As five `set` calls this
              // filled in whichever field happened to be last and threw the
              // rest away.
              patch({
                ...(candidate.street ? { street1: candidate.street } : {}),
                ...(candidate.city ? { city: candidate.city } : {}),
                ...(candidate.state ? { state: candidate.state } : {}),
                ...(candidate.postalCode ? { postalCode: candidate.postalCode } : {}),
                ...(candidate.country ? { country: candidate.country } : {}),
              });
            }}
          />
          <TextField
            label="Apartment, suite (optional)"
            autoComplete="address-line2"
            className="sm:col-span-2"
            value={draft.street2}
            onChange={(v) => set("street2", v)}
          />
          <TextField
            label="City"
            required
            autoComplete="address-level2"
            value={draft.city}
            onChange={(v) => set("city", v)}
          />
          <TextField
            label="State or province"
            required
            autoComplete="address-level1"
            value={draft.state}
            onChange={(v) => set("state", v)}
          />
          <TextField
            label="ZIP or postal code"
            required
            autoComplete="postal-code"
            value={draft.postalCode}
            onChange={(v) => set("postalCode", v)}
          />
          <TextField
            label="Country (optional)"
            autoComplete="country-name"
            placeholder="United States"
            value={draft.country}
            onChange={(v) => set("country", v)}
          />
        </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          {/*
            Searchable, because the list is one option per year now.

            The same control the rank picker uses: type "34" and it is there,
            rather than scrolling ninety-five rows on a phone. A plain
            `SelectField` was fine for six bands and is not fine for this.
          */}
          <SearchSelectField
            label="Age"
            required
            value={draft.ageOptionId}
            options={[...config.ageOptions]
              // 18 and over registers themselves, so those years are not on
              // offer here at all — see `minorsOnly`.
              .filter((o) => !config.minorsOnly || (o.maxYears != null && o.maxYears < 18))
              .sort((a, b) => a.order - b.order)
              .map((o) => ({ value: o.id, label: o.label }))}
            onChange={(v) => set("ageOptionId", v)}
            placeholder="Type your age"
            emptyMessage="No age like that"
            hint={`As of ${config.ageCutoffDate}`}
          />
          <RankField
            required
            value={
              draft.rankGrade
                ? {
                    grade: draft.rankGrade,
                    ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
                  }
                : null
            }
            // Grade and title are one answer and are written as one — see
            // `patch`. Two calls here is what made rank unsettable.
            onChange={(rank) => patch({ rankGrade: rank.grade, rankTitle: rank.title ?? "" })}
            className="sm:col-span-2"
          />
        </div>

        <SelectField
          label="Gender"
          className="sm:max-w-xs"
          value={draft.gender || "none"}
          options={GENDER_OPTIONS}
          onChange={(v) => set("gender", v === "none" ? "" : (v as Gender))}
          // Said out loud because the honest answer is reassuring, and because
          // not one of 201 submissions answered this question.
          hint="Optional. Divisions are chosen directly below — this does not filter them."
        />
      </Fieldset>

      {/* ── Guardian, revealed by age ───────────────────────────────────── */}
      {minor && (
        <Fieldset
          title="Parent / Guardian"
          description="Guardian information and signature required for participants 17 and under."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Guardian's first name"
              required
              value={draft.guardianFirstName}
              onChange={(v) => set("guardianFirstName", v)}
            />
            <TextField
              label="Guardian's last name"
              required
              value={draft.guardianLastName}
              onChange={(v) => set("guardianLastName", v)}
            />
            <TextField
              label="Guardian's email"
              type="email"
              required
              value={draft.guardianEmail}
              onChange={(v) => set("guardianEmail", v)}
            />
            <TextField
              label="Guardian's phone"
              type="tel"
              required
              value={draft.guardianPhone}
              onChange={(v) => set("guardianPhone", v)}
            />
            <TextField
              label="Relationship (optional)"
              placeholder="Mother, Father, Guardian"
              value={draft.guardianRelationship}
              onChange={(v) => set("guardianRelationship", v)}
            />
          </div>
        </Fieldset>
      )}

      {/* ── Days ────────────────────────────────────────────────────────── */}
      <Fieldset
        title="Select Event(s)"
        description="Select every event the participant is attending - including as a shinpan or volunteer."
      >
        {config.days.length > 1 && (
          <Button variant="outline" size="sm" onClick={selectAllDays}>
            {allDaysChosen ? "Clear all days" : "Select all days"}
          </Button>
        )}

        {/* **One column, one left edge.** Saturday sells two products and so
            carries a follow-up question; wrapping only that day in a bordered
            box indented its checkbox a few pixels further than Friday's and
            Sunday's, which is small and impossible to stop seeing. The border
            is gone and the follow-up hangs under the row it belongs to, so all
            three boxes line up. */}
        <div className="space-y-3">
          {config.days.map((day) => {
            const options = dayItemsFor(config.dayItems, day.id);
            const chosen = draft.dayChoices[day.id] ?? options[0]?.id ?? "";

            return (
              <div key={day.id}>
                <CheckField
                  checked={draft.dayIds.includes(day.id)}
                  onChange={() => toggleDay(day.id)}
                  label={day.label}
                  detail={day.date}
                />

                {/* Only where the day genuinely sells more than one thing.
                    Saturday has a full day and an afternoon; Friday and Sunday
                    have one each and show nothing extra. */}
                {options.length > 1 && draft.dayIds.includes(day.id) && (
                  <div className="mt-3 ml-7">
                    <SelectField
                      /* **A yes/no where the day sells exactly two things**
. "How much of the day" with the two item
                         labels under it made the reader compare two long
                         strings to answer what is really one question.

                         Which is which comes from `order`, not from an id:
                         `dayItemsFor` sorts by it and `defaultDayItem` already
                         treats the lowest as the full day, so Yes is
                         `options[0]` by the same rule the server prices on.
                         `verify:pricing` asserts that holds for Saturday.

                         Three or more options falls back to naming them, since
                         a yes/no cannot carry a third answer. No day sells
                         three today. */
                      label={
                        options.length === 2 ? "Attending the full day?" : "How much of the day"
                      }
                      className="sm:max-w-sm"
                      value={chosen}
                      /* **No prices here** (organizer, 2026-08-27). A figure
                         beside one day and not the others invites the reader to
                         total the form up in their head, which is the review
                         step's job and the only place the answer is authoritative.
                         What it costs is one link away, below. */
                      options={
                        options.length === 2
                          ? [
                              { value: options[0].id, label: "Yes - full day" },
                              { value: options[1].id, label: "No - afternoon only" },
                            ]
                          : options.map((item) => ({ value: item.id, label: item.label }))
                      }
                      onChange={(v) =>
                        onChange({ ...draft, dayChoices: { ...draft.dayChoices, [day.id]: v } })
                      }
                    />
                  </div>
                )}

                {/* **The capacity question, under the day it is about.**
                    It sat in a section of its own headed "Sunday" until
                    2026-08-29, which repeated the day's name two rows below
                    the day itself and read as a second, unrelated question.
                    The organizer asked for it where Saturday's follow-up sits
                    — same indent, same relationship. Only the position moved;
                    all three rules that got it here still hold:

                    **Asked after the days, and only when the tournament day is
                    among them**. The form used to ask whether
                    somebody was competing before knowing whether they were
                    coming on the day the competition happens, and the server
                    overrode the answer anyway — `divisionHold` clears
                    divisions when the tournament day is not chosen. Nesting it
                    under that day is the same rule, said in the layout.

                    **It starts unanswered** (organizer, 2026-08-27). It used
                    to default to "Competing", which is the commonest answer
                    and therefore the one nobody read — a shinpan who skipped
                    the question was entered as a competitor and charged the
                    entry fee. `detailProblems` refuses a blank, so it cannot
                    be walked past.

                    **Asked on the way in, never on the way back.** Changing it
                    afterwards moves money — a competitor turned volunteer-only
                    stops being charged the entry fee — and takes them out of a
                    division that may already have been drawn, so it lives on
                    the desk. `registrationEditSchema` omits the field
                    entirely; `mode === "create"` is that rule in the UI. */}
                {mode === "create" &&
                  day.kind === "tournament" &&
                  draft.dayIds.includes(day.id) && (
                    <div className="mt-3 ml-7 space-y-2">
                      <SelectField
                        label="In what capacity are you attending?"
                        required
                        className="sm:max-w-md"
                        value={draft.participation}
                        options={PARTICIPATION_OPTIONS.map((o) => ({
                          value: o.value,
                          label: o.label,
                        }))}
                        onChange={(v) => set("participation", v as ParticipationType)}
                        hint={
                          draft.participation && !competing
                            ? "You are not charged the tournament entry fee. Seminar days and meals are priced as usual."
                            : undefined
                        }
                      />
                      {participationIssues.map((problem) => (
                        <p
                          key={problem}
                          className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive"
                        >
                          <Info className="mt-0.5 size-3.5 shrink-0" />
                          {problem}
                        </p>
                      ))}
                    </div>
                  )}
              </div>
            );
          })}
        </div>

        {/* New tab, so a half-filled form is not lost — the same rule as the
            divisions link. Suppressed for a waived guest, who has no prices to
            look up. */}
        {!hidePrices && (
          <p className="text-xs text-muted-foreground">
            <Link
              href="/#costs"
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 underline underline-offset-4"
            >
              What each day costs
              <ExternalLink className="size-3" />
            </Link>
          </p>
        )}
      </Fieldset>

      {/* ── Meals ───────────────────────────────────────────────────────── */}
      {/* Only on the edit screen. Creating a registration asks for food once
          for the whole party, on its own step, and
          `lib/meal-allocation.ts` for why the quantities are per band. An edit
          is one person by definition, so the per-person picker is still the
          right control there and is the only way to change an order at all. */}
      {mode === "edit" && config.mealsEnabled && selectedDays.length > 0 && (
        <MealPicker draft={draft} config={config} onChange={onChange} />
      )}

      {mode === "edit" && !config.mealsEnabled && (
        <p className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          Meals are not available at this stage — catering is ordered from the head count taken at
          the regular deadline.
        </p>
      )}

      {/* ── Divisions, revealed by the tournament day ───────────────────── */}
      {entersTournament && <DivisionPicker draft={draft} config={config} onChange={onChange} />}

      {/* ── The exam, revealed by the day it runs on ────────────────────────
          The same rule as the divisions: asked only of somebody who is
          actually in the hall when it happens. A candidate who is not coming
          that day is refused by `admitToShinsa` anyway, and being asked a
          block of questions the server will then reject is worse than not
          being asked. */}
      {config.shinsa && draft.dayIds.includes(config.shinsa.day.id) && (
        <ShinsaFields draft={draft} config={{ ...config.shinsa, hidePrices }} onChange={onChange} />
      )}

      {/* the "Injuries, dietary needs, arriving late…" placeholder
          is gone. It was suggesting categories nobody asked for rather than
          explaining the field, and the label already says what it is for. */}
      <TextAreaField
        label="(Optional) Any other notes or details you wish to share with the organizers?"
        value={draft.notes}
        onChange={(v) => set("notes", v)}
      />

      {age && !age.maxYears && age.minYears >= 45 && (
        <p className="text-xs text-muted-foreground">
          You chose an open-ended age band, so any division limited by age will still be offered.
          An organizer will confirm at check-in.
        </p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function MealPicker({
  draft,
  config,
  onChange,
}: {
  draft: ParticipantDraft;
  config: ParticipantFormConfig;
  onChange: (next: ParticipantDraft) => void;
}) {
  const age = ageAnswerFor(config.ageOptions, draft.ageOptionId);

  const available = config.mealItems.filter(
    (item) => item.active && item.dayIds.some((d) => draft.dayIds.includes(d))
  );

  if (!available.length) return null;

  const setMeal = (itemId: string, value: { optionId: string; quantity: number } | null) => {
    const meals = { ...draft.meals };
    if (value) meals[itemId] = value;
    else delete meals[itemId];
    onChange({ ...draft, meals });
  };

  return (
    <Fieldset
      title="Meals"
      description="Ordered in advance from these numbers, so please only tick what will be eaten."
    >
      <div className="space-y-4">
        {available.map((item) => {
          const chosen = draft.meals[item.id];
          const price = unitPrice(item, age);

          return (
            <div key={item.id} className="rounded-lg border p-3">
              <CheckField
                checked={Boolean(chosen)}
                onChange={(on) =>
                  setMeal(
                    item.id,
                    on ? { optionId: item.options?.[0]?.id ?? "", quantity: 1 } : null
                  )
                }
                label={
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span>{item.label}</span>
                    <span className="text-xs text-muted-foreground">{formatCents(price)}</span>
                  </span>
                }
              />

              {chosen && (
                <div className="mt-3 ml-7 grid gap-3 sm:grid-cols-2">
                  {item.options?.length ? (
                    <SelectField
                      label="Choice"
                      value={chosen.optionId}
                      options={item.options.map((o) => ({
                        value: o.id,
                        label: o.surchargeCents
                          ? `${o.label} (+${formatCents(o.surchargeCents)})`
                          : o.label,
                      }))}
                      onChange={(v) => setMeal(item.id, { ...chosen, optionId: v })}
                    />
                  ) : null}

                  <SelectField
                    label="How many"
                    value={String(chosen.quantity)}
                    options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))}
                    onChange={(v) => setMeal(item.id, { ...chosen, quantity: Number(v) })}
                    hint="Extra meals for family or guests joining you."
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Fieldset>
  );
}

