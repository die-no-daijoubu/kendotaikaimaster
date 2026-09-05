"use client";

import * as React from "react";
import { Check, ChevronDown, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { CheckField } from "./fields";
import { Problems, StepHeading, StepNav } from "@/components/step-chrome";
import { displayName, type ParticipantDraft } from "./form-model";
import { ParticipantForm, type ParticipantFormConfig } from "./participant-form";

/**
 * Step 2 — everybody in this registration.
 *
 * The accordion is unchanged from the three-stage form and is deliberately so:
 * a parent entering three children should see three cards they can open and
 * close, not a wizard eight screens deep repeated three times.
 *
 * **One adult, then their minors** (organizer, 2026-08-27). Everyone else
 * registers themselves — an eighteen-year-old has their own waiver to sign and
 * their own card to fill in. So the first card is the only one that may be an
 * adult, and everything added after it is a minor. Two consequences, both
 * deliberate: a couple registering together is now two submissions, and a dojo
 * representative cannot enter their club from one form, which is the point.
 *
 * The volunteering ask used to live at the bottom of this step. It is its own
 * page now (`step-volunteer.tsx`) — a family read it once per person here and
 * scrolled past all but the first.
 */

export interface PeopleStepProps {
  participants: ParticipantDraft[];
  config: ParticipantFormConfig;
  /** Per participant, because everyone after the first is a minor. */
  configFor: (index: number) => ParticipantFormConfig;
  openKey: string | null;
  onOpenChange: (key: string | null) => void;
  onChange: (key: string, next: ParticipantDraft) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
  /** What is still missing from each participant, keyed the same way. */
  missingFor: (draft: ParticipantDraft) => string[];
  /**
   * Whether the person filling this in is one of the people attending.
   *
   * The rule agreed with the organizer: *"Step 2 must offer 'I am not attending
   * myself' and produce a cart whose participants are all minors."* It already
   * worked — `Cart.registrantUid` carries the payer and a payer needs no
   * `Registration` — but nothing on the screen said so, and a parent who does
   * not compete had no way to tell whether the first card was supposed to be
   * them.
   *
   * It is one question at the top rather than a "you, or a minor?" on every
   * card, because the fact that actually decides anything is **age**: the
   * guardian block, the youth rate and the divisions all key off it, and asking
   * a second question that agrees with the first is how the two come to
   * disagree. It decides two things: whether the first card is pre-filled with
   * the address they signed in with, and whether the first card may be an adult
   * at all.
   *
   * **The wording names parents and children only, and that is deliberate**
   * (organizer, 2026-08-27). It read "a parent or a dojo representative
   * entering other people", which advertised a thing the organizers do not
   * want: a rep entering their whole club. Everyone registers themselves.
   *
   * The copy discourages it; it does not prevent it, and nothing here should be
   * read as if it did. What actually bites is per-participant signature
   * attribution — `signatureProblems` refuses a waiver that does not carry that
   * participant's own name — so a rep entering five adults has to type five
   * different people's names as their signatures. That is the honest limit,
   * and it was agreed in those terms.
   */
  registrantAttending: boolean;
  onRegistrantAttendingChange: (attending: boolean) => void;
  problems: string[];
  onBack: () => void;
  onContinue: () => void;
  continueLabel: string;
}

export function PeopleStep(props: PeopleStepProps) {
  /**
   * Scroll a newly added card into view.
   *
   * Without it, "Add a minor" appeared to do nothing: the new card opens
   * *above* the button, off the top of a phone screen, so the page looked
   * unchanged and people pressed it again. Keyed on the open card rather than
   * on a click handler so it also fires when a card is opened from the list.
   */
  const openRef = React.useRef<HTMLDivElement | null>(null);
  const lastScrolled = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!props.openKey || lastScrolled.current === props.openKey) return;
    lastScrolled.current = props.openKey;
    openRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [props.openKey]);

  return (
    <div className="space-y-4">
      <StepHeading title="Participant(s) Information">
        Every adult participant needs to complete their own entry — volunteers and shinpan
        included. Parents/guardians may register themselves and/or their children together.
      </StepHeading>

      <div className="rounded-lg border bg-muted/30 p-4">
        <CheckField
          checked={!props.registrantAttending}
          onChange={(on) => props.onRegistrantAttendingChange(!on)}
          label="Only registering my child(ren)"
          detail="Tick this if you are a parent/guardian who is not participating and registering your child(ren)."
        />
      </div>

      {props.participants.map((participant, index) => {
        const open = props.openKey === participant.key;
        const missing = props.missingFor(participant);

        return (
          <Card
            key={participant.key}
            ref={open ? openRef : null}
            className={cn("scroll-mt-4", open && "ring-1 ring-primary/20")}
          >
            <CardContent className="p-0">
              <div className="flex items-center gap-2 p-4">
                <button
                  type="button"
                  onClick={() => props.onOpenChange(open ? null : participant.key)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground transition-transform",
                      open && "rotate-180"
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {displayName(participant, index)}
                      {index > 0 && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          minor
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {missing.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-primary">
                          <Check className="size-3" /> Ready
                        </span>
                      ) : (
                        `${missing.length} thing${missing.length === 1 ? "" : "s"} still needed`
                      )}
                    </span>
                  </span>
                </button>

                {props.participants.length > 1 && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${displayName(participant, index)}`}
                    onClick={() => props.onRemove(participant.key)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </div>

              {open && (
                <div className="border-t p-4 sm:p-6">
                  <ParticipantForm
                    draft={participant}
                    config={props.configFor(index)}
                    onChange={(next) => props.onChange(participant.key, next)}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}

      {/* A question, not a bare button (organizer, 2026-08-27). "Add another
          person" invited a dojo rep to add their club; what this is actually
          for is a parent adding the children they are bringing. */}
      <div className="rounded-lg border border-dashed p-4 text-center">
        <p className="text-sm font-medium">Do you have a minor to add?</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Anyone 18 or over must submit their own separate registration.
        </p>
        <Button variant="outline" className="mt-3 w-full sm:w-auto" onClick={props.onAdd}>
          <Plus className="size-4" />
          Add a minor
        </Button>
      </div>

      <Problems problems={props.problems} />

      <StepNav
        back={props.onBack}
        backLabel="Dojo"
        forward={props.onContinue}
        forwardLabel={props.continueLabel}
      />
    </div>
  );
}
