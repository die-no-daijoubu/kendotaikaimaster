"use client";

import * as React from "react";

import { CheckField, Fieldset, SelectField } from "./fields";
import { Problems, StepHeading, StepNav } from "@/components/step-chrome";

/**
 * Helping out — its own step, between the food and the waiver.
 *
 * **Moved off the participant cards**, on an organizer's instruction: *"move
 * all the organizers things as a separate page after food before waiver —
 * otherwise you're scrolling forever. Makes more sense together there (if
 * family, then they all commit to it)."* Asking it inside every card meant a
 * family of three read the same ask three times and scrolled past two of them.
 *
 * **The heading it used to carry is gone.** "How the weekend works" was a box
 * inside step 2; this is a step, and a step does not need a second title.
 *
 * model is unchanged and is what makes this a page rather than a
 * checklist: handing out lunches and helping on your own court are **stated**,
 * because they are what everybody does, and only the genuinely optional extras
 * are ticked. There is still no acknowledgement checkbox, so the app holds no
 * record anybody read this — chosen knowingly.
 */

/**
 * The genuinely optional asks.
 *
 * Setup, teardown, scorekeeping, timekeeping and handing out lunches are not
 * here, deliberately: they are default expectations of everybody, and five
 * checkboxes made them look voluntary — worse, they made somebody who ticked
 * none of them look as though they had declined. `volunteer.areas` is unchanged
 * and still holds exactly this list; only the strings moved.
 */
export const VOLUNTEER_AREAS = [
  "Prepping the registration packets",
  "Running check-in desk",
  "Photography",
  "Video",
];

export interface VolunteerStepProps {
  isHostDojo: boolean;
  areas: string[];
  dinner: "yes" | "no" | "maybe";
  onAreasChange: (areas: string[]) => void;
  onDinnerChange: (dinner: "yes" | "no" | "maybe") => void;
  /** Names of the people these answers will be recorded against. */
  adults: string[];
  problems: string[];
  onBack: () => void;
  backLabel: string;
  onContinue: () => void;
}

export function VolunteerStep(props: VolunteerStepProps) {
  return (
    <div className="space-y-6">
      <StepHeading title="Helping out" />

      <div className="space-y-3 rounded-lg border border-brand-accent/40 bg-brand-accent/5 p-4">
        <p className="text-sm leading-relaxed">
          We ask all members of the hosting dojos or its affiliated university clubs to lend a
          hand where they can — helping hand out lunches on both days, and assisting with
          scorekeeping, timekeeping or other requests. Please be proactive with seeing and asking
          how you can help as well!
        </p>
        {props.isHostDojo && (
          <p className="text-sm leading-relaxed">
            Also, please come early/when the doors open on Saturday and Sunday to help set up,
            and stay back on Sunday to help clean up and put things away.
          </p>
        )}
      </div>

      {/* Host dojos only, as before and by decision (organizer, 2026-08-27) —
          `toSubmission` writes `volunteer` for a host dojo and nobody else, and
          the organizers' dinner sits behind the same gate. */}
      {props.isHostDojo && (
        <Fieldset
          title="Interested in helping out in additional ways?"
        >
          <div className="space-y-2">
            {VOLUNTEER_AREAS.map((area) => (
              <CheckField
                key={area}
                checked={props.areas.includes(area)}
                onChange={(on) =>
                  props.onAreasChange(
                    on ? [...props.areas, area] : props.areas.filter((a) => a !== area)
                  )
                }
                label={area}
              />
            ))}
          </div>

          {/* An organizer's own wording, and it does two jobs the label
              cannot: it says what the dinner *is* — a thank-you after the
              tournament rather than another catered meal on the price list —
              and it gives a cost, which is the question anybody asked to say
              yes will ask next. Deliberately not a price item: this is not
              sold through the cart and nobody is charged here. */}
          <div className="space-y-2">
            <p className="text-sm font-medium">Sunday Dinner</p>
            <p className="text-sm text-muted-foreground">
              As part of our appreciation for your help and to celebrate a successful running of
              the tournament, we will also have dinner together after the tournament on Sunday
              evening (location TBD). Cost estimate is $20-$40 per adult.
            </p>
            <p className="text-sm text-muted-foreground">
              To help us with estimating headcount, please let us know if you plan on attending.
            </p>
          </div>

          <SelectField
            label="Are you planning to attend?"
            className="sm:max-w-xs"
            value={props.dinner}
            options={[
              { value: "yes", label: "Yes, I'll be there" },
              { value: "no", label: "No" },
              { value: "maybe", label: "Maybe" },
            ]}
            onChange={(v) => props.onDinnerChange(v as "yes" | "no" | "maybe")}
          />

          {/* Said out loud, because the answers are stored per person and these
              are not being recorded against the children in the cart. A
              nine-year-old down as running the registration desk is a wrong
              record, not a keen one. */}
          {props.adults.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Record for {props.adults.join(" and ")}.
            </p>
          )}
        </Fieldset>
      )}

      <Problems problems={props.problems} />

      <StepNav
        back={props.onBack}
        backLabel={props.backLabel}
        forward={props.onContinue}
        forwardLabel="Waiver"
      />
    </div>
  );
}
