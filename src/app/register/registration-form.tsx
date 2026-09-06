"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";

import { collectionPolicy } from "@/lib/collection-policy";
import { allocateMeals, type MealCandidate, type PartyMealOrder } from "@/lib/meal-allocation";
import { evaluateDivisions } from "@/lib/eligibility";
import { feeWaiverReason } from "@/lib/pricing";
import { shinsaOffer } from "@/lib/shinsa";
import type {
  Division,
  EventDay,
  FeeWaiverRule,
  PriceItem,
  RegistrationWindow,
  TournamentSettings,
} from "@/types";

import { submitRegistrationAction } from "./actions";
import { Stepper, type StepDefinition } from "@/components/step-chrome";

/** Registration's own steps. The chrome is generic; this union is not. */
type StepId = "dojo" | "people" | "food" | "volunteer" | "waiver" | "review";
import {
  ageAnswerFor,
  blankParticipant,
  carryForward,
  detailProblems,
  displayName,
  draftIsMinor,
  OTHER_DOJO,
  signatureProblems,
  toQuote,
  toSubmission,
  type DojoDraft,
  type ParticipantDraft,
} from "./form-model";
import { DojoStep } from "./step-dojo";
import { FoodStep } from "./step-food";
import { PeopleStep } from "./step-people";
import { ReviewStep } from "./step-review";
import { VolunteerStep } from "./step-volunteer";
import { WaiverStep } from "./step-waiver";
import type { ParticipantFormConfig } from "./participant-form";

/**
 * Registration, as an interview rather than a scroll.
 *
 * Five steps: the dojo, everybody who is coming, the food once for the whole
 * party, the waiver, then review and pay. The order is the point, and it is the
 * organizer's own — taken from filling the previous form in by hand for the
 * first time. Three things fall out of it that a single page could not do:
 *
 *  - **"What are you here to do" comes after "which days"**, and is asked only
 *    when the tournament day is among them. A conditional reveal
 *    that depends on a later answer cannot work when every answer is visible at
 *    once.
 *  - **Food is asked once for the whole party**, which is only
 *    possible once everybody is known — hence its position, and hence
 *    `lib/meal-allocation.ts`.
 *  - **Nobody whose fee is waived is shown a price**. The waiver
 *    follows from rank and identity, both collected in step 2, so by step 3 the
 *    answer exists.
 *
 * **Nothing below this form changed.** `Registration`, `Cart`, `priceCart`,
 * `createRegistrationCart`, check-in, the caterer's counts, the exports, the
 * desk and the door are all exactly as they were — see
 * That constraint is what made shipping
 * this four days before registration opens survivable at all.
 *
 * Nothing is priced here either. The review step asks the server what this
 * costs and renders the answer, so the number somebody agrees to is produced by
 * the same `priceCart` call that will charge them.
 */

export interface RegistrationFormProps {
  settings: TournamentSettings;
  divisions: Division[];
  dayItems: PriceItem[];
  mealItems: PriceItem[];
  /** The exam fees, one per grade. Empty where the event examines nothing. */
  shinsaItems?: PriceItem[];
  dojos: { id: string; name: string; abbrev: string; hasContact: boolean }[];
  window: RegistrationWindow;
  /**
   * The fee-waiver rule, **with its guest list removed** — see `page.tsx`.
   *
   * Used for one thing only: deciding whether to draw prices at all. The
   * server still decides what anybody is charged, and a browser that
   * gets this wrong changes what is *displayed* and nothing else.
   */
  feeWaiver?: FeeWaiverRule;
  /** Set when an organizer is looking at a form that is not open to the public. */
  preview: boolean;
  /**
   * The windows an organizer may price against — dry run.
   *
   * Present only when `preview` is set, which is to say only when nothing is
   * actually open to the public. When a window *is* open there is one honest
   * answer to what a cart costs and offering a choice of three would invite
   * quoting somebody the wrong one.
   *
   * The server checks the session again before honouring any of these; this
   * list decides what is *offered*, never what is allowed.
   */
  dryRunWindows?: { id: string; label: string }[];
  signedInEmail: string;
  /**
   * Pre-fills the dojo step, from `/register/manage`'s "Start another
   * registration" link. **Still fully changeable**: this seeds
   * `DojoStep`'s ordinary controlled state, nothing locks it, because the
   * organizer's own rule is that a second dojo is a second submission and
   * somebody genuinely may be entering one. Ignored if it does not name a real
   * dojo — a stale or forged value falls back to the ordinary blank choice
   * rather than silently selecting `OTHER_DOJO`.
   */
  initialDojoId?: string;
  /**
   * Opens the form as *a parent adding a child*, from `/register/manage`'s
   * "Need to add a minor?".
   *
   * pointed that prompt at the registration's own edit page, on the
   * reasoning that a second submission is only ever right for another adult.
   * The reasoning was sound and the destination was not: the edit page renders
   * one participant and `updateRegistration` mutates one registration, so there
   * was nowhere on it to add anybody, and the offer was a dead end somebody
   * answered by typing "Add Minor Pls" into the notes box.
   *
   * So the prompt comes back here, narrowed to the case it names: the
   * registrant is seeded as *not* attending, which makes the first card a
   * minor's — `configFor` already passes `minorsOnly` for every card when that
   * is set, and the guardian block, the youth rate and the division filter all
   * follow from the age band it leaves on offer.
   *
   * **Seeded, not locked** — the same reasoning as `initialDojoId`. Nothing is
   * prevented here that is not already possible by typing `/register`, and a
   * tick somebody cannot untick is a wrong answer they cannot correct. What
   * actually holds the organizer's line is per-participant signature
   * attribution in `signatureProblems`, which is where it has always been.
   *
   * This is a second cart, not a top-up on the one already paid: a new person
   * is a new entry, priced by `createRegistrationCart` at the window that is
   * open now, exactly as it would be if they had come to `/register` cold.
   */
  minorsOnly?: boolean;
}

export function RegistrationForm(props: RegistrationFormProps) {
  const router = useRouter();

  /**
   * Whether there is an exam at all, and what it asks.
   *
   * `shinsaOffer` is the one place that question is answered — the desk and the
   * printed list read it too — so the form cannot come to a different view of
   * whether the exam exists than the server that will refuse the entry.
   */
  const shinsa = React.useMemo(() => shinsaOffer(props.settings), [props.settings]);

  const [step, setStep] = React.useState<StepId>("dojo");
  const [dojo, setDojo] = React.useState<DojoDraft>({
    dojoId:
      props.initialDojoId && props.dojos.some((d) => d.id === props.initialDojoId)
        ? props.initialDojoId
        : "",
    newDojo: { name: "", contacts: [{ name: "", email: "", phone: "" }] },
    contactSuggestion: { name: "", email: "", phone: "" },
  });
  const [registrantAttending, setRegistrantAttending] = React.useState(!props.minorsOnly);
  const [participants, setParticipants] = React.useState<ParticipantDraft[]>(() => [
    // Prefilled with the address they proved they own. It is the only thing we
    // know about them, and re-typing it is friction for nothing.
    //
    // Not when the first card is a child's, though — the same rule
    // `onRegistrantAttendingChange` applies when the box is ticked by hand.
    // Their own address on a card that is not theirs is a wrong answer somebody
    // has to notice and delete.
    { ...blankParticipant(), ...(props.minorsOnly ? {} : { email: props.signedInEmail }) },
  ]);
  /**
   * The party's food order — quantities, not people.
   *
   * Held here rather than on any draft because it belongs to the *cart*: a
   * family orders three dinners, and which three registrations carry them is
   * decided by `allocateMeals` on the way out. It also cannot live on a draft:
   * `ParticipantDraft.meals` is keyed by price item and so cannot hold two
   * bentos with different fillings, which a quantity-per-choice screen produces
   * constantly.
   */
  const [partyMeals, setPartyMeals] = React.useState<PartyMealOrder[]>([]);
  // Seeded from the first participant rather than opened by an effect. Setting
  // state synchronously in an effect just to open the card that was always
  // going to be open costs an extra render pass and a frame of collapsed form.
  const [openKey, setOpenKey] = React.useState<string | null>(
    () => participants[0]?.key ?? null
  );
  const [problems, setProblems] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);

  // The days this window will actually sell, in the order they were configured.
  const days: EventDay[] = React.useMemo(
    () => props.settings.days.filter((d) => props.window.allowedDayIds.includes(d.id)),
    [props.settings.days, props.window.allowedDayIds]
  );

  const isHostDojo =
    dojo.dojoId !== OTHER_DOJO && props.settings.hostDojoIds.includes(dojo.dojoId);

  // Set only for a listed dojo with nobody down as a contact — the case that
  // asks the registrant for one. `resolveDojo` re-checks this server-side
  // rather than trusting it; this just decides what the form shows.
  const selectedDojo =
    dojo.dojoId !== OTHER_DOJO ? props.dojos.find((d) => d.id === dojo.dojoId) : undefined;
  const needsDojoContact = Boolean(selectedDojo && !selectedDojo.hasContact);

  /**
   * Whether this person will be charged anything.
   *
   * Computed in the browser from a rule the browser was given, and used for
   * exactly one thing: whether to draw a price. `priceCart` decides the money,
   * and the review step shows its answer. The guest list is deliberately not in
   * the rule this component holds, so a named guest sees prices until the
   * review — which is the safe direction, and a great deal safer than shipping
   * the comped-guest list to every registrant's browser.
   */
  const isWaived = React.useCallback(
    (draft: ParticipantDraft) =>
      feeWaiverReason(
        props.feeWaiver,
        { grade: draft.rankGrade || "none", ...(draft.rankTitle ? { title: draft.rankTitle } : {}) },
        {
          email: draft.email.trim().toLowerCase(),
          firstName: draft.firstName.trim(),
          lastName: draft.lastName.trim(),
        }
      ).waived,
    [props.feeWaiver]
  );

  const config: ParticipantFormConfig = React.useMemo(
    () => ({
      collect: collectionPolicy(props.settings),
      ageOptions: props.settings.ageOptions,
      ageCutoffDate: props.settings.ageCutoffDate,
      days,
      dayItems: props.dayItems,
      mealItems: props.mealItems,
      mealsEnabled: props.window.mealsEnabled,
      divisions: props.divisions,
      isHostDojo,
      hidePrices: isWaived,
      // Absent when the event examines nothing, and then no question about the
      // exam is drawn at all.
      ...(shinsa
        ? {
            shinsa: {
              day: shinsa.day,
              grades: shinsa.grades,
              requirements: shinsa.requirements,
              rules: shinsa.rules,
              feeItems: props.shinsaItems ?? [],
            },
          }
        : {}),
    }),
    [
      days,
      isHostDojo,
      isWaived,
      props.dayItems,
      // `collectionPolicy` is derived from the whole settings document, so the
      // memo has to re-run when it changes rather than only when one field does.
      props.settings,
      props.divisions,
      props.mealItems,
      props.shinsaItems,
      props.window.mealsEnabled,
      shinsa,
    ]
  );

  /**
   * The first card is the only one that may be an adult.
   *
   * Everyone after it is a minor being brought by them (organizer,
   * 2026-08-27), and when the registrant has said they are not attending, the
   * first card is a minor too — the payer is not a participant at all. The
   * added minors also inherit the first person's email, phone and address
   * rather than being asked for them again, which is most of what made a second
   * card feel like starting over.
   */
  const configFor = React.useCallback(
    (index: number): ParticipantFormConfig => {
      const first = participants[0];
      const inheritedFrom =
        index > 0 && first ? displayName(first, 0) : undefined;
      return {
        ...config,
        minorsOnly: index > 0 || !registrantAttending,
        ...(inheritedFrom ? { inheritedFrom } : {}),
      };
    },
    [config, participants, registrantAttending]
  );

  /** Who the volunteering answers are recorded against — adults only. */
  const adultIndexes = participants
    .map((p, index) => ({ p, index }))
    .filter(({ p }) => p.ageOptionId && !draftIsMinor(props.settings.ageOptions, p))
    .map(({ index }) => index);

  /**
   * **Whether the Helping out step is walked at all.**
   *
   * Two answers from an organizer, and together they mean the step is skipped
   * rather than drawn with nothing in it. The ask is addressed to the hosting
   * dojos and their university clubs, so a club that is not one of them should
   * not be asked; and it must not show for a party of children — it used to
   * render and then explain that there was nobody to record an answer against,
   * which is a step admitting it should not have drawn.
   *
   * `volunteer` was already only ever written for an adult in a host dojo, so
   * nothing is lost by not asking; this only stops the question being put.
   */
  const showsVolunteer = isHostDojo && adultIndexes.length > 0;

  /**
   * Whether this person is actually shown a team division to pick.
   *
   * The same `evaluateDivisions` call `DivisionPicker` makes, for the same
   * participant — so "the question was asked" and "the question is enforced"
   * are one answer rather than two that can drift. Cheap: sixteen divisions,
   * pure, no I/O.
   */
  const teamDivisionsOffered = (draft: ParticipantDraft) =>
    evaluateDivisions(
      props.divisions,
      {
        ...(ageAnswerFor(props.settings.ageOptions, draft.ageOptionId)
          ? { age: ageAnswerFor(props.settings.ageOptions, draft.ageOptionId) }
          : {}),
        rank: {
          grade: draft.rankGrade || "none",
          ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
        },
        ...(draft.gender ? { gender: draft.gender } : {}),
      },
      "team"
    ).some((r) => r.eligible);

  const submissionOptionsFor = (draft: ParticipantDraft, meals?: ReturnType<typeof allocateMeals>[number]) => ({
    // The same policy the fields are drawn from, so "Continue" cannot demand a
    // field this form has not shown.
    collect: collectionPolicy(props.settings),
    ageOptions: props.settings.ageOptions,
    ageCutoffDate: props.settings.ageCutoffDate,
    // The table and the exam's date, so "Continue" refuses what the server
    // would refuse rather than carrying it to the end — see `shinsaCheck`.
    ...(shinsa ? { shinsaCheck: { rules: shinsa.rules, examDate: shinsa.day.date } } : {}),
    isHostDojo,
    entersTournament: days.some((d) => d.kind === "tournament" && draft.dayIds.includes(d.id)),
    // The same two facts the divisions need: the event runs an exam, and this
    // person is here on the day it runs.
    shinsaOffered: Boolean(shinsa && draft.dayIds.includes(shinsa.day.id)),
    teamDivisionsOffered: teamDivisionsOffered(draft),
    ...(meals ? { meals } : {}),
  });

  /**
   * The party's order, spread over the people who can carry it.
   *
   * Derived rather than stored, so it cannot go stale: unticking Saturday or
   * removing a child re-runs it on the next render and the portions that no
   * longer have anywhere to go are simply gone. Both the quote and the
   * submission are built from this one array, which is what makes the reviewed
   * figure and the charged figure the same figure.
   */
  const allocated = React.useMemo(() => {
    const candidates: MealCandidate[] = participants.map((p, index) => ({
      index,
      ...(ageAnswerFor(props.settings.ageOptions, p.ageOptionId)
        ? { age: ageAnswerFor(props.settings.ageOptions, p.ageOptionId) }
        : {}),
      dayIds: p.dayIds,
      feeWaived: isWaived(p),
    }));
    return allocateMeals(partyMeals, props.mealItems, candidates);
  }, [participants, partyMeals, props.mealItems, props.settings.ageOptions, isWaived]);

  const updateParticipant = (key: string, next: ParticipantDraft) =>
    setParticipants((current) => current.map((p) => (p.key === key ? next : p)));

  /**
   * The steps this registration actually has.
   *
   * Food is dropped entirely when the open window sells none — the late and
   * day-of windows do not, because catering is ordered from the numbers at the
   * regular deadline. A step that can only say "nothing here" is a step nobody
   * should have to walk through.
   */
  const steps: StepDefinition<StepId>[] = React.useMemo(() => {
    const all: StepDefinition<StepId>[] = [
      { id: "dojo", label: "Dojo" },
      { id: "people", label: "People" },
      { id: "food", label: "Food" },
      { id: "volunteer", label: "Helping out" },
      { id: "waiver", label: "Waiver" },
      { id: "review", label: "Review & pay" },
    ];
    return all.filter(
      (s) =>
        (s.id !== "food" || props.window.mealsEnabled) &&
        (s.id !== "volunteer" || showsVolunteer)
    );
  }, [props.window.mealsEnabled, showsVolunteer]);

  const stepAfterPeople: StepId = props.window.mealsEnabled
    ? "food"
    : showsVolunteer
      ? "volunteer"
      : "waiver";
  const stepAfterFood: StepId = showsVolunteer ? "volunteer" : "waiver";
  const stepBeforeVolunteer: StepId = props.window.mealsEnabled ? "food" : "people";
  /** Back from the waiver skips whichever of the two middle steps is absent. */
  const stepBeforeWaiver: StepId = showsVolunteer
    ? "volunteer"
    : props.window.mealsEnabled
      ? "food"
      : "people";

  // ── Step transitions ──────────────────────────────────────────────────────

  function continueFromDojo() {
    if (!dojo.dojoId) {
      setProblems(["Choose your dojo, or “Other - Not Listed”."]);
      return;
    }
    if (dojo.dojoId === OTHER_DOJO) {
      const found: string[] = [];
      if (dojo.newDojo.name.trim().length < 2) found.push("Enter your dojo's name.");
      const first = dojo.newDojo.contacts[0];
      if (!first?.name.trim()) found.push("A contact name for the dojo is required.");
      if (!/^\S+@\S+\.\S+$/.test(first?.email.trim() ?? "")) {
        found.push("A valid contact email for the dojo is required.");
      }
      if (found.length) {
        setProblems(found);
        return;
      }
    } else if (needsDojoContact) {
      const found: string[] = [];
      if (!dojo.contactSuggestion.name.trim()) found.push("A contact name for the dojo is required.");
      if (!/^\S+@\S+\.\S+$/.test(dojo.contactSuggestion.email.trim())) {
        found.push("A valid contact email for the dojo is required.");
      }
      if (found.length) {
        setProblems(found);
        return;
      }
    }
    setProblems([]);
    setStep("people");
  }

  function continueFromPeople() {
    // The signature is *not* checked here — it is step 4, and refusing somebody
    // for a waiver they have not been shown yet is how a form loses people.
    const found = participants.flatMap((p, index) => {
      const missing = detailProblems(p, submissionOptionsFor(p));
      return missing.length ? [`${displayName(p, index)} still needs ${missing.join(", ")}.`] : [];
    });
    if (found.length) {
      setProblems(found);
      return;
    }
    setProblems([]);
    setStep(stepAfterPeople);
  }

  function continueFromWaiver() {
    const found = participants.flatMap((p, index) => {
      const missing = signatureProblems(p, submissionOptionsFor(p));
      return missing.length ? [`${displayName(p, index)} still needs ${missing.join(", ")}.`] : [];
    });
    if (found.length) {
      setProblems(found);
      return;
    }
    setProblems([]);
    setStep("review");
  }

  async function submit() {
    setBusy(true);
    setProblems([]);
    try {
      const result = await submitRegistrationAction({
        dojo:
          dojo.dojoId === OTHER_DOJO
            ? {
                kind: "other",
                newDojo: {
                  name: dojo.newDojo.name.trim(),
                  contacts: dojo.newDojo.contacts
                    .filter((c) => c.name.trim() && c.email.trim())
                    .map((c) => ({
                      name: c.name.trim(),
                      email: c.email.trim().toLowerCase(),
                      ...(c.phone.trim() ? { phone: c.phone.trim() } : {}),
                    })),
                },
              }
            : {
                kind: "listed",
                dojoId: dojo.dojoId,
                ...(needsDojoContact && dojo.contactSuggestion.name.trim() && dojo.contactSuggestion.email.trim()
                  ? {
                      contact: {
                        name: dojo.contactSuggestion.name.trim(),
                        email: dojo.contactSuggestion.email.trim().toLowerCase(),
                        ...(dojo.contactSuggestion.phone.trim()
                          ? { phone: dojo.contactSuggestion.phone.trim() }
                          : {}),
                      },
                    }
                  : {}),
              },
        participants: participants.map((p, i) => toSubmission(p, submissionOptionsFor(p, allocated[i]))),
      });

      if (!result.ok) {
        setProblems(result.problems);
        setBusy(false);
        return;
      }

      // Checkout redirects straight on to the confirmation when the cart was
      // already settled — a waived registration totals zero and must never be
      // sent to PayPal to approve a payment of nothing.
      router.push(`/register/checkout/${result.cartId}`);
    } catch (err) {
      setProblems([err instanceof Error ? err.message : String(err)]);
      setBusy(false);
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const quoteInput = React.useMemo(
    () =>
      participants.map((p, i) =>
        // The same two facts `submissionOptionsFor` computes for the real
        // submission: the event examines, and this person is here on the day it
        // runs. Quoting an exam fee for somebody not attending the exam day
        // would over-state the total by as much as omitting it under-stated it.
        toQuote(p, allocated[i], {
          shinsaOffered: Boolean(shinsa && p.dayIds.includes(shinsa.day.id)),
        })
      ),
    [participants, allocated, shinsa]
  );

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Stepper steps={steps} current={step} />

      {props.preview && (
        <p className="mb-6 flex gap-2 rounded-lg border border-accent/50 bg-accent/10 p-3 text-sm">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>
            Registration is not open to the public yet — you can see this because you are signed in
            as an organizer. Submitting will be refused until a registration window opens.
          </span>
        </p>
      )}

      {step === "dojo" && (
        <DojoStep
          dojo={dojo}
          dojos={props.dojos}
          needsDojoContact={needsDojoContact}
          onChange={setDojo}
          onContinue={continueFromDojo}
          problems={problems}
        />
      )}

      {step === "people" && (
        <PeopleStep
          participants={participants}
          config={config}
          configFor={configFor}
          openKey={openKey}
          onOpenChange={setOpenKey}
          onChange={updateParticipant}
          onAdd={() => {
            const last = participants[participants.length - 1];
            const next = blankParticipant(last ? carryForward(last) : undefined);
            setParticipants((current) => [...current, next]);
            setOpenKey(next.key);
          }}
          onRemove={(key) =>
            setParticipants((current) => current.filter((p) => p.key !== key))
          }
          missingFor={(draft) => detailProblems(draft, submissionOptionsFor(draft))}
          registrantAttending={registrantAttending}
          onRegistrantAttendingChange={(attending) => {
            setRegistrantAttending(attending);
            setParticipants((current) =>
              current.map((p, i) => {
                if (i !== 0) return p;
                // The signed-in address is only a sensible prefill for somebody
                // entering themselves. Left on a card that is now a child's, it
                // is a wrong answer somebody has to notice and delete.
                const email =
                  p.email === (attending ? "" : props.signedInEmail)
                    ? attending
                      ? props.signedInEmail
                      : ""
                    : p.email;
                // Ticking the box makes this card a minor's, so an adult band
                // chosen a moment ago is no longer on offer. Cleared rather
                // than left: a value the picker will not show is a value nobody
                // can correct, and it silently drives the guardian block, the
                // youth rate and the divisions.
                const keepsAge =
                  attending ||
                  !p.ageOptionId ||
                  draftIsMinor(props.settings.ageOptions, p);
                return { ...p, email, ...(keepsAge ? {} : { ageOptionId: "" }) };
              })
            );
          }}
          problems={problems}
          onBack={() => setStep("dojo")}
          onContinue={continueFromPeople}
          continueLabel={props.window.mealsEnabled ? "Food" : "Helping out"}
        />
      )}

      {step === "food" && (
        <FoodStep
          mealItems={props.mealItems}
          days={days}
          people={participants.map((p, index) => ({
            name: displayName(p, index),
            ...(ageAnswerFor(props.settings.ageOptions, p.ageOptionId)
              ? { age: ageAnswerFor(props.settings.ageOptions, p.ageOptionId) }
              : {}),
            dayIds: p.dayIds,
            feeWaived: isWaived(p),
          }))}
          orders={partyMeals}
          onChange={setPartyMeals}
          onBack={() => setStep("people")}
          onContinue={() => {
            setProblems([]);
            setStep(stepAfterFood);
          }}
          allWaived={participants.length > 0 && participants.every(isWaived)}
          forwardLabel={showsVolunteer ? "Helping out" : "Waiver"}
        />
      )}

      {step === "volunteer" && showsVolunteer && (
        <VolunteerStep
          isHostDojo={isHostDojo}
          areas={participants[adultIndexes[0] ?? 0]?.volunteerAreas ?? []}
          dinner={participants[adultIndexes[0] ?? 0]?.volunteerDinner ?? "no"}
          /*
           * Asked once, written to every adult in the cart — the organizer's
           * "if family, then they all commit to it", narrowed to the people who
           * can actually do it. Running the desk is not a job for a
           * nine-year-old, and a record saying it is would be wrong rather than
           * merely odd. Minors are cleared rather than left alone, so a child
           * who was an adult a moment ago (an age corrected on the card behind
           * this one) does not keep an answer nobody gave for them.
           */
          onAreasChange={(areas) =>
            setParticipants((current) =>
              current.map((p, index) =>
                adultIndexes.includes(index)
                  ? { ...p, volunteerAreas: areas, volunteerCanHelp: areas.length > 0 }
                  : { ...p, volunteerAreas: [], volunteerCanHelp: false }
              )
            )
          }
          onDinnerChange={(dinner) =>
            setParticipants((current) =>
              current.map((p, index) =>
                adultIndexes.includes(index) ? { ...p, volunteerDinner: dinner } : p
              )
            )
          }
          adults={adultIndexes.map((index) => displayName(participants[index], index))}
          problems={problems}
          onBack={() => setStep(stepBeforeVolunteer)}
          backLabel={props.window.mealsEnabled ? "Food" : "People"}
          onContinue={() => {
            setProblems([]);
            setStep("waiver");
          }}
        />
      )}

      {step === "waiver" && (
        <WaiverStep
          participants={participants}
          isMinor={(draft) => draftIsMinor(props.settings.ageOptions, draft)}
          onChange={updateParticipant}
          problems={problems}
          onBack={() => setStep(stepBeforeWaiver)}
          backLabel={showsVolunteer ? "Helping out" : stepBeforeWaiver === "food" ? "Food" : "People"}
          onContinue={continueFromWaiver}
        />
      )}

      {step === "review" && (
        <ReviewStep
          participants={quoteInput}
          onBack={() => setStep("waiver")}
          backLabel="Waiver"
          onSubmit={submit}
          busy={busy}
          problems={problems}
          {...(props.dryRunWindows ? { dryRunWindows: props.dryRunWindows } : {})}
          defaultWindowId={props.window.id}
        />
      )}
    </div>
  );
}
