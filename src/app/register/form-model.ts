import { DEFAULT_COLLECTION, type ResolvedCollectionPolicy } from "@/lib/collection-policy";
import { LABELS } from "@/lib/branding";
import { ageMismatch, isMinor } from "@/lib/eligibility";
import { checkShinsaEligibility } from "@/lib/shinsa";
import { signatureNames } from "@/lib/waiver";
import type {
  AgeAnswer,
  AgeOption,
  Gender,
  MealSelection,
  ParticipationType,
  RankGrade,
  Registration,
  ShinsaRules,
  ShogoTitle,
  TeamPreference,
} from "@/types";

/**
 * What the registration form holds while it is being filled in.
 *
 * Deliberately *not* the same shape as `ParticipantInput`. A form in progress
 * has empty strings where the submitted document has absent fields, and the two
 * must not be conflated: Firestore rejects `undefined` at any depth, and every
 * optional field in `participantSchema` is `.optional()` rather than
 * `.nullable()`. So the draft uses `""` freely and `toSubmission` is the single
 * place that turns "nothing typed" into "field omitted".
 *
 * Getting that boundary wrong produces a registration carrying `gender: ""`,
 * which passes nothing and reads as an answer nobody gave.
 */

export const OTHER_DOJO = "__other__";

/**
 * Chosen "I am not entering one", as distinct from `""` — not yet asked.
 *
 * Never sent: `toSubmission` drops it, because the stored shape says "no
 * division" by omitting the field. It exists only so the form can tell a
 * decision from a silence.
 */
export const NO_DIVISION = "none";

export interface ContactDraft {
  name: string;
  email: string;
  phone: string;
}

export interface DojoDraft {
  /** A dojo id, `OTHER_DOJO`, or `""` before anything is chosen. */
  dojoId: string;
  newDojo: { name: string; contacts: ContactDraft[] };
  /**
   * Offered when the chosen listed dojo has no contact on file.
   *
   * Never written straight into that dojo's contact list — see the note on
   * `resolveDojo` in `lib/dojos.ts`. It becomes a suggestion an admin reviews.
   */
  contactSuggestion: ContactDraft;
}

/**
 * The promotion exam's own questions, while they are being answered.
 *
 * Empty strings rather than absent fields, like every other draft here —
 * `toSubmission` is the one place "nothing typed" becomes "field omitted", and
 * the whole object is dropped when `entering` is false.
 *
 * `dateOfBirth` is **not** here. It is on the participant, because the
 * registration already has a place for it and a second copy would be a copy
 * that can disagree — the form simply starts asking for it once somebody says
 * they are sitting the exam.
 */
export interface ShinsaDraft {
  /** Whether they are sitting it at all. Everything below is hidden until. */
  entering: boolean;
  /** The governing body's number — an AUSKF ID. Required of a candidate. */
  federationId: string;
  rankDate: string;
  rankLocation: string;
  /** `""` is not answered yet — the same three-way split the rank picker makes. */
  testingFor: "" | RankGrade;
  kataOnly: boolean;
  federationMember: boolean;
  /**
   * The sensei who granted an exception, and the federation they grade under.
   *
   * Asked only of a candidate the rules refuse, and only once they are refused
   * — see `ShinsaFields`. Both or neither: `shinsaAnswersSchema` requires the
   * federation alongside the name, because a name on its own is not something
   * an organizer can go and check.
   */
  exceptionGrantedBy: string;
  exceptionFederation: string;
}

export interface WaiverDraft {
  consentToElectronicRecords: boolean;
  intentToSign: boolean;
  signedName: string;
  guardianName: string;
}

export interface ParticipantDraft {
  /** React key only. Never sent — the server assigns document ids. */
  key: string;

  firstName: string;
  lastName: string;
  email: string;
  phone: string;

  street1: string;
  street2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;

  gender: "" | Gender;
  ageOptionId: string;
  /**
   * Asked only of exam candidates, and required of them.
   *
   * A competitor answers an age *band* — see `AgeAnswer` — which is enough for
   * eligibility and is deliberately less than a date of birth. A candidate's
   * date goes on the panel's list and on the certificate, so it has to be
   * exact. `""` until somebody says they are sitting the exam.
   */
  dateOfBirth: string;
  /**
   * `""` means **not answered yet**, which is not the same as `"none"`.
   *
   * "No rank" is a legitimate answer — beginners have one — so the field cannot
   * simply refuse `"none"`. It has to tell an unanswered question from an
   * answered one, and before this existed it could not: the draft started at
   * `"none"`, `missing()` never mentioned rank, and the `*` beside the field
   * was decorative. Anyone who did not notice the picker registered as unranked,
   * which silently costs them the fee waiver at 7 Dan, a place on the shinpan
   * list at 4 Dan, and any division gated on grade.
   */
  rankGrade: "" | RankGrade;
  rankTitle: "" | ShogoTitle;

  guardianFirstName: string;
  guardianLastName: string;
  guardianEmail: string;
  guardianPhone: string;
  guardianRelationship: string;

  dayIds: string[];
  /**
   * Which product was picked for a day that sells more than one — keyed by day
   * id, so choosing is a single lookup and a day with one product never appears
   * here at all. Turned into a `DaySelection[]` on the way out.
   */
  dayChoices: Record<string, string>;
  /** Keyed by price item id, so a checkbox toggle is a single lookup. */
  meals: Record<string, { optionId: string; quantity: number }>;

  /**
   * What they are here to do. A form built by hand could not ask this.
   *
   * `""` is **not answered yet**, and is why this is not simply
   * `ParticipationType`. It used to start at `"competing"` — the commonest
   * answer, and therefore the one nobody read: a shinpan who scrolled past the
   * question was entered as a competitor and charged the entry fee. Asked only
   * when the tournament day is among the chosen ones, and refused blank by
   * `detailProblems` when it is (organizer, 2026-08-27).
   */
  participation: "" | ParticipationType;

  /**
   * A division id, `NO_DIVISION`, or `""` before either has been chosen.
   *
   * The three-way split is the point. `""` and "not entering one" used to be
   * the same empty string, so a competitor who never opened the picker looked
   * exactly like one who had deliberately declined — and sailed through. Both
   * are now explicit answers a competitor has to give (organizer, 2026-08-27).
   */
  individualDivisionId: string;
  teamDivisionId: string;
  teamPreference: TeamPreference;

  shinsa: ShinsaDraft;

  volunteerCanHelp: boolean;
  volunteerAreas: string[];
  volunteerDinner: "yes" | "no" | "maybe";
  volunteerNote: string;

  notes: string;
  waiver: WaiverDraft;
}

/** Not sitting it, and nothing typed. What every new participant starts at. */
export function blankShinsa(): ShinsaDraft {
  return {
    entering: false,
    federationId: "",
    rankDate: "",
    rankLocation: "",
    testingFor: "",
    exceptionGrantedBy: "",
    exceptionFederation: "",
    kataOnly: false,
    // Defaults to *member*, which is the commoner answer and the cheaper one.
    // A surcharge somebody is charged because they missed a checkbox is worse
    // than one they have to tick to avoid, and the desk can correct either.
    federationMember: true,
  };
}

let counter = 0;

/**
 * A new participant, carrying forward what the previous one established.
 *
 * The dojo, the address, the contact details and the guardian are inherited,
 * because everybody after the first card is a minor that adult is bringing —
 * their email and phone *are* the adult's, and the form hides those fields
 * rather than asking twice. The name, age and rank are not inherited, because
 * inheriting those is how somebody's brother ends up registered twice under one
 * name.
 *
 * The waiver is never inherited. It is a separate signature each time.
 */
export function blankParticipant(carry?: Partial<ParticipantDraft>): ParticipantDraft {
  counter += 1;
  return {
    key: `p${counter}-${Math.random().toString(36).slice(2, 8)}`,

    firstName: "",
    lastName: "",
    // Inherited, unlike the name — see `carryForward`. Hardcoding `""` here
    // silently discarded what `carryForward` handed over, which left an added
    // minor with a hidden-but-required email and a form that could not be
    // finished. Found by walking it, 2026-08-27.
    email: carry?.email ?? "",
    phone: carry?.phone ?? "",

    street1: carry?.street1 ?? "",
    street2: carry?.street2 ?? "",
    city: carry?.city ?? "",
    state: carry?.state ?? "",
    postalCode: carry?.postalCode ?? "",
    country: carry?.country ?? "",

    gender: "",
    ageOptionId: "",
    dateOfBirth: "",
    rankGrade: "",
    rankTitle: "",

    guardianFirstName: carry?.guardianFirstName ?? "",
    guardianLastName: carry?.guardianLastName ?? "",
    guardianEmail: carry?.guardianEmail ?? "",
    guardianPhone: carry?.guardianPhone ?? "",
    guardianRelationship: carry?.guardianRelationship ?? "",

    dayIds: carry?.dayIds ? [...carry.dayIds] : [],
    dayChoices: carry?.dayChoices ? { ...carry.dayChoices } : {},
    meals: {},

    participation: "",

    individualDivisionId: "",
    teamDivisionId: "",
    teamPreference: "none",

    shinsa: blankShinsa(),

    volunteerCanHelp: false,
    volunteerAreas: [],
    volunteerDinner: "no",
    volunteerNote: "",

    notes: "",
    waiver: {
      consentToElectronicRecords: false,
      intentToSign: false,
      signedName: "",
      guardianName: "",
    },
  };
}

/**
 * What to hand `blankParticipant` when adding a minor.
 *
 * **The email is inherited too**, and it has to be: the field is hidden for an
 * added minor (their contact details are the adult's by definition) while
 * `detailProblems` still demands a valid one. Without this the second card
 * asked for something it did not show, and could not be completed at all.
 *
 * It used to be excluded deliberately — "inheriting those is how somebody's
 * brother ends up registered twice under one name" — which was the right call
 * when "add another participant" could add an adult. It cannot any more.
 */
export function carryForward(from: ParticipantDraft): Partial<ParticipantDraft> {
  return {
    email: from.email,
    phone: from.phone,
    street1: from.street1,
    street2: from.street2,
    city: from.city,
    state: from.state,
    postalCode: from.postalCode,
    country: from.country,
    // The guardian of an added minor is, in the ordinary case, the adult on the
    // first card — so their own details seed it when they have no guardian of
    // their own to pass down. Left visible and editable rather than hidden:
    // naming somebody as a legal guardian is a claim, not a convenience.
    guardianFirstName: from.guardianFirstName || from.firstName,
    guardianLastName: from.guardianLastName || from.lastName,
    guardianEmail: from.guardianEmail || from.email,
    guardianPhone: from.guardianPhone || from.phone,
    guardianRelationship: from.guardianRelationship,
    dayIds: from.dayIds,
    dayChoices: from.dayChoices,
  };
}

/** The age band this draft has chosen, resolved against the configured options. */
export function ageAnswerFor(
  options: AgeOption[],
  optionId: string
): AgeAnswer | undefined {
  const option = options.find((o) => o.id === optionId);
  if (!option) return undefined;
  return {
    optionId: option.id,
    label: option.label,
    minYears: option.minYears,
    ...(option.maxYears != null ? { maxYears: option.maxYears } : {}),
  };
}

/** Under 18 as far as the chosen band can tell. Drives the guardian block. */
export function draftIsMinor(options: AgeOption[], draft: ParticipantDraft): boolean {
  return isMinor(ageAnswerFor(options, draft.ageOptionId));
}

const trimmed = (value: string) => value.trim();
const omitEmpty = <K extends string>(key: K, value: string) =>
  value.trim() ? ({ [key]: value.trim() } as Record<K, string>) : ({} as Record<K, never>);

/**
 * The chosen day products, as the schema wants them.
 *
 * Entries for days no longer selected are dropped rather than sent: leaving a
 * Saturday choice on a registration that no longer includes Saturday is refused
 * by `dayChoicesRule`, and the person who unticked Saturday should not have to
 * decode a validation error to find that out.
 */
function dayChoiceArray(draft: ParticipantDraft) {
  return Object.entries(draft.dayChoices)
    .filter(([dayId]) => draft.dayIds.includes(dayId))
    .map(([dayId, priceItemId]) => ({ dayId, priceItemId }));
}

function mealArray(draft: ParticipantDraft) {
  return Object.entries(draft.meals).map(([priceItemId, choice]) => ({
    priceItemId,
    ...(choice.optionId ? { optionId: choice.optionId } : {}),
    quantity: Math.max(1, Math.min(10, Math.round(choice.quantity || 1))),
  }));
}

/**
 * The pricing-relevant subset, for the running total on the review step.
 *
 * Takes the same `meals` override as `toSubmission`, and for the same reason:
 * the figure on the review step and the figure that gets charged have to be
 * produced from the *same* answers, and the party's food order is not held on
 * any one draft.
 */
export function toQuote(
  draft: ParticipantDraft,
  meals?: MealSelection[],
  options?: { shinsaOffered?: boolean }
) {
  return {
    firstName: trimmed(draft.firstName),
    lastName: trimmed(draft.lastName),
    email: trimmed(draft.email).toLowerCase(),
    ageOptionId: draft.ageOptionId,
    rank: {
      // `missing()` refuses an unanswered rank, so this is only ever reached
      // once one has been chosen. "none" is a chosen answer.
      grade: draft.rankGrade || "none",
      ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
    },
    // Blank only when the tournament day is not being attended, where the
    // question is never asked and the answer changes no price — `chargedForDay`
    // charges seminar days regardless. "competing" is what `participationOf`
    // reads an absent value as, so it is the same answer said out loud.
    participation: draft.participation || "competing",
    dayIds: draft.dayIds,
    dayChoices: dayChoiceArray(draft),
    meals: meals ?? mealArray(draft),
    /*
     * The exam fee, under exactly the condition `toSubmission` sends the exam
     * under.
     *
     * Without this the running total was the examination *day* alone — $20
     * against a $130 4 Dan fee that checkout then added. The two figures have
     * to come from the same answers, which is the whole reason this function
     * exists beside `toSubmission` rather than being derived from it.
     */
    ...(options?.shinsaOffered && draft.shinsa.entering && draft.shinsa.testingFor
      ? {
          shinsa: {
            testingFor: draft.shinsa.testingFor,
            federationMember: draft.shinsa.federationMember,
          },
        }
      : {}),
  };
}

export interface SubmissionOptions {
  /**
   * What this event asks for. Optional, and **absent means everything** — the
   * same default `lib/collection-policy.ts` resolves, restated here only so an
   * older caller that has not been updated keeps refusing an empty address
   * rather than silently accepting one.
   */
  collect?: ResolvedCollectionPolicy;
  ageOptions: AgeOption[];
  /**
   * The date the age question is asked "as of".
   *
   * Only used to check a typed date of birth against the age answered — see
   * `ageMismatch`. The server checks the same thing on every path; this is so
   * the contradiction is caught next to the two fields rather than after
   * payment.
   */
  ageCutoffDate: string;
  /** Only host-dojo members are asked the volunteer questions. */
  isHostDojo: boolean;
  /** Whether the tournament day is among the days on sale and selected. */
  entersTournament: boolean;
  /**
   * Whether `DivisionPicker` is actually drawing a team select for this person.
   *
   * Required because the team question is only *shown* when `evaluateDivisions`
   * offers a team division — so demanding an answer unconditionally would
   * refuse a registration for a field nobody was given. Computed by the caller
   * from the same `evaluateDivisions` call the picker makes, rather than
   * re-derived here, so the question asked and the question enforced cannot
   * disagree. Absent means "not offered", which demands nothing.
   */
  teamDivisionsOffered?: boolean;
  /**
   * This person's share of the party's food order, when the form asked for it
   * once for everybody, and `lib/meal-allocation.ts`.
   *
   * Overrides `draft.meals` rather than being merged with it, and the draft's
   * own record is left untouched so the edit screen (which asks per person)
   * keeps working unchanged. It has to be an override rather than a write back
   * into the draft because `ParticipantDraft.meals` is keyed by price item and
   * so cannot hold two bentos with different fillings — which is exactly what a
   * quantity-per-option food screen produces.
   */
  meals?: MealSelection[];
  /**
   * Whether this event examines at all, and on a day being attended.
   *
   * Decided by the caller, which has the settings; the draft only records what
   * somebody answered. False drops the whole block on the way out, so a form
   * left open across a configuration change cannot post an entry to an exam
   * that no longer exists.
   */
  shinsaOffered?: boolean;
  /**
   * The exam's table and the date it runs, so Continue can refuse what the
   * server will refuse.
   *
   * **Not the security boundary and not a second rule.** `admitToShinsa` on the
   * server decides, and it runs `checkShinsaEligibility` over these same two
   * values; this is the same pure function reached earlier so somebody short of
   * a waiting period finds out at the question rather than after filling in
   * every other one. A 3 Dan whose certificate is fourteen months too recent
   * walked the whole form and was refused at the end — reported 2026-09-04.
   *
   * Absent where the event examines nothing, and then nothing is checked.
   */
  shinsaCheck?: { rules: ShinsaRules; examDate: string };
}

/**
 * The draft as `participantSchema` wants it.
 *
 * `dojoId` is absent on purpose: the server stamps it after resolving the dojo,
 * so the browser never names one directly.
 */
export function toSubmission(draft: ParticipantDraft, options: SubmissionOptions) {
  const minor = draftIsMinor(options.ageOptions, draft);
  // Two facts, and both have to hold: they are here to compete, and they are
  // here on the day the divisions run. `divisionHold` says the same thing on
  // the server, which is the copy that decides.
  const competing = options.entersTournament && draft.participation === "competing";

  return {
    firstName: trimmed(draft.firstName),
    lastName: trimmed(draft.lastName),
    email: trimmed(draft.email).toLowerCase(),
    phone: trimmed(draft.phone),
    address: {
      street1: trimmed(draft.street1),
      ...omitEmpty("street2", draft.street2),
      city: trimmed(draft.city),
      state: trimmed(draft.state),
      postalCode: trimmed(draft.postalCode),
      ...omitEmpty("country", draft.country),
    },
    ...(draft.gender ? { gender: draft.gender } : {}),
    ageOptionId: draft.ageOptionId,
    ...omitEmpty("dateOfBirth", draft.dateOfBirth),
    rank: {
      // `missing()` refuses an unanswered rank, so this is only ever reached
      // once one has been chosen. "none" is a chosen answer.
      grade: draft.rankGrade || "none",
      ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
    },
    ...(minor
      ? {
          guardian: {
            firstName: trimmed(draft.guardianFirstName),
            lastName: trimmed(draft.guardianLastName),
            email: trimmed(draft.guardianEmail).toLowerCase(),
            phone: trimmed(draft.guardianPhone),
            ...omitEmpty("relationship", draft.guardianRelationship),
          },
        }
      : {}),
    dayIds: draft.dayIds,
    dayChoices: dayChoiceArray(draft),
    meals: options.meals ?? mealArray(draft),
    participation: draft.participation || "competing",
    // Divisions are dropped when the tournament day is not being attended.
    // Leaving them would enter somebody in a bracket for a day they are not
    // coming to, which is worse than making them re-pick if they change back.
    ...(competing && draft.individualDivisionId && draft.individualDivisionId !== NO_DIVISION
      ? { individualDivisionId: draft.individualDivisionId }
      : {}),
    ...(competing && draft.teamDivisionId && draft.teamDivisionId !== NO_DIVISION
      ? { teamDivisionId: draft.teamDivisionId }
      : {}),
    teamPreference: competing ? draft.teamPreference : ("none" as TeamPreference),
    /**
     * The exam, sent only when it is actually being sat and only when the
     * event runs one.
     *
     * `admitToShinsa` on the server decides whether it is taken — this cannot
     * be the check, for the reason every other conditional here is not the
     * check either. What it does do is keep a half-filled draft from being
     * posted by somebody who ticked the box and then untick it.
     */
    ...(options.shinsaOffered && draft.shinsa.entering && draft.shinsa.testingFor
      ? {
          shinsa: {
            federationId: trimmed(draft.shinsa.federationId),
            // Omitted rather than sent blank for a candidate holding no rank —
            // there is no certificate to read them off. Firestore rejects
            // `undefined` and the schema is `.optional()`, not `.nullable()`,
            // so "nothing typed" has to become "field absent" here.
            ...omitEmpty("rankDate", draft.shinsa.rankDate),
            ...omitEmpty("rankLocation", draft.shinsa.rankLocation),
            testingFor: draft.shinsa.testingFor,
            kataOnly: draft.shinsa.kataOnly,
            federationMember: draft.shinsa.federationMember,
            /*
             * Sent only when both halves are there, because the schema wants
             * both — a name with no federation would be refused server-side
             * after the form had already let it past.
             *
             * It is a *claim*, not a grant. `admitToShinsa` stamps it
             * `selfDeclared` and stores it only where the rules actually
             * needed one, so a candidate who types a sensei's name and then
             * corrects their certificate date does not leave that name on a
             * record nothing was excepted for.
             */
            ...(draft.shinsa.exceptionGrantedBy.trim() &&
            draft.shinsa.exceptionFederation.trim()
              ? {
                  exception: {
                    grantedBy: trimmed(draft.shinsa.exceptionGrantedBy),
                    federation: trimmed(draft.shinsa.exceptionFederation),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(options.isHostDojo
      ? {
          volunteer: {
            canHelp: draft.volunteerCanHelp,
            areas: draft.volunteerAreas,
            organizerDinner: draft.volunteerDinner,
            ...omitEmpty("note", draft.volunteerNote),
          },
        }
      : {}),
    waiver: {
      consentToElectronicRecords: draft.waiver.consentToElectronicRecords,
      intentToSign: draft.waiver.intentToSign,
      signedName: trimmed(draft.waiver.signedName),
      signedByGuardian: minor,
      ...(minor ? { guardianName: trimmed(draft.waiver.guardianName) } : {}),
    },
    ...omitEmpty("notes", draft.notes),
  };
}

/**
 * What is still missing from a participant, in the order somebody reads the
 * form.
 *
 * Checked in the browser so that pressing Continue points at the empty box
 * rather than bouncing off the server with a list of field paths. It is *not*
 * the validation that matters — `participantSchema` is, and it runs on every
 * submission regardless of what this said.
 */
export function draftProblems(
  draft: ParticipantDraft,
  options: SubmissionOptions
): string[] {
  return [...detailProblems(draft, options), ...signatureProblems(draft, options)];
}

/**
 * Everything except the signature.
 *
 * Its own function because the interview form asks the two in different places:
 * step 2 gathers the answers and step 4 collects the signatures, so "Continue"
 * on step 2 must not refuse a participant for a waiver nobody has been shown
 * yet. The edit screen wants the same half for a different reason — a signature
 * already exists and is not re-collected — which is why `editProblems` is now
 * this function rather than a filter over the other one's sentences.
 */
export function detailProblems(
  draft: ParticipantDraft,
  options: SubmissionOptions
): string[] {
  const missing: string[] = [];
  const minor = draftIsMinor(options.ageOptions, draft);

  if (!draft.firstName.trim() || !draft.lastName.trim()) missing.push("a full name");
  if (!/^\S+@\S+\.\S+$/.test(draft.email.trim())) missing.push("a valid email address");
  // Asked only where the event asks. The server re-checks with the same policy
  // — `collectionProblems` — so this is about not demanding a field the form
  // has not drawn, never about what is ultimately allowed through.
  const collect = options.collect ?? DEFAULT_COLLECTION;
  if (collect.phone && !draft.phone.trim()) missing.push("a phone number");
  if (
    collect.address &&
    (!draft.street1.trim() || !draft.city.trim() || !draft.state.trim() || !draft.postalCode.trim())
  ) {
    missing.push("a full address");
  }
  if (!draft.ageOptionId) missing.push("an age");
  /*
   * The age answered and the date of birth typed, checked against each other.
   *
   * Only ever fires for somebody who has given a date of birth, which today
   * means an examination candidate — a competitor answers the age question and
   * nothing else, so there is nothing for it to contradict.
   */
  const disagrees = ageMismatch(
    ageAnswerFor(options.ageOptions, draft.ageOptionId),
    draft.dateOfBirth || undefined,
    options.ageCutoffDate
  );
  if (disagrees) missing.push(disagrees);
  // Not `=== "none"` — "No rank" is a real answer. This is the unanswered case.
  if (!draft.rankGrade) missing.push("a rank");
  if (!draft.dayIds.length) missing.push("at least one day");

  if (minor) {
    if (!draft.guardianFirstName.trim() || !draft.guardianLastName.trim()) {
      missing.push("a parent or guardian's name");
    }
    if (!/^\S+@\S+\.\S+$/.test(draft.guardianEmail.trim())) {
      missing.push("a parent or guardian's email");
    }
    if (!draft.guardianPhone.trim()) missing.push("a parent or guardian's phone number");
  }

  if (
    draft.teamDivisionId &&
    draft.teamDivisionId !== NO_DIVISION &&
    draft.teamPreference === "none"
  ) {
    missing.push("whether you already have a team");
  }

  /**
   * Sunday's questions, and neither may be walked past — organizer, 2026-08-27.
   *
   * Only when the tournament day is actually being attended, which is the same
   * condition the questions are drawn under: somebody coming Friday and
   * Saturday is never shown them and must not be refused for them.
   *
   * "Not entering one" stays a valid answer and is deliberately not the same
   * as silence. Requiring a *real* division instead would lock out anybody
   * `evaluateDivisions` offers nothing to, which fails closed on the one thing
   * eligibility is written to fail open on.
   */
  if (options.entersTournament) {
    if (!draft.participation) {
      missing.push("what capacity you are attending Sunday in");
    } else if (draft.participation === "competing") {
      if (!draft.individualDivisionId) missing.push("an individual division answer");
      if (options.teamDivisionsOffered && !draft.teamDivisionId) {
        missing.push("a team division answer");
      }
    }
  }

  /**
   * The exam's own questions, and only for somebody sitting it.
   *
   * Whether they are *eligible* is not asked here. That is `admitToShinsa` on
   * the server, which has the table, the grace period and the exam's date, and
   * a second implementation of it in the browser is two answers to one
   * question. This only says what has not been filled in yet.
   */
  if (options.shinsaOffered && draft.shinsa.entering) {
    if (!draft.dateOfBirth) missing.push("a date of birth for the examination");
    if (!draft.shinsa.testingFor) missing.push("which grade is being tested for");
    if (!draft.shinsa.federationId.trim()) missing.push(`an ${LABELS.federationId}`);

    /*
     * And whether the rules actually take them.
     *
     * A noun phrase like every other entry in this list, because the *reason*
     * is already on screen: `ShinsaFields` prints the verdict's own sentence
     * beside the dates it is measured from. Repeating it here would say the
     * same paragraph twice, once in a summary that has room for a clause.
     *
     * Runs only once the answers it needs are present, so an incomplete block
     * is reported as incomplete rather than as ineligible.
     *
     * **Deliberately run without the exception**, which is why it can then ask
     * which half of one is missing. `admitToShinsa` runs it *with* the claim
     * and takes the entry; this asks the prior question — would the rules
     * refuse them at all — because that is what decides whether the exception
     * box is required in the first place. The desk's panel splits it the same
     * way, for the same reason.
     */
    if (options.shinsaCheck && draft.shinsa.testingFor && draft.dateOfBirth) {
      const verdict = checkShinsaEligibility(
        {
          currentRank: draft.rankGrade || "none",
          testingFor: draft.shinsa.testingFor,
          dateOfBirth: draft.dateOfBirth,
          ...(draft.shinsa.rankDate ? { rankDate: draft.shinsa.rankDate } : {}),
        },
        options.shinsaCheck.rules,
        options.shinsaCheck.examDate
      );
      if (!verdict.ok) {
        /*
         * Refused, and the exception box is the way past it — so the thing
         * they still need depends on whether they have started filling it in.
         * Naming the half that is missing beats repeating "a grade the rules
         * allow" at somebody who has typed a sensei's name and stopped.
         */
        const name = draft.shinsa.exceptionGrantedBy.trim();
        const federation = draft.shinsa.exceptionFederation.trim();
        if (!name && !federation) {
          missing.push("a grade the examination's rules allow, or the sensei who excepted it");
        } else if (!name) {
          missing.push("the name of the sensei who granted the exception");
        } else if (!federation) {
          missing.push("the federation that sensei grades under");
        }
      }
    }
    /*
     * Only of somebody who holds a grade. A beginner sitting their first kyu
     * grading has no certificate, so the form does not draw these two fields —
     * and demanding what was never asked for is how "Continue" starts refusing
     * for a reason nobody can see. The same condition `ShinsaFields` draws them
     * under.
     */
    if (draft.rankGrade && draft.rankGrade !== "none") {
      if (!draft.shinsa.rankDate) missing.push("when the current grade was granted");
      if (!draft.shinsa.rankLocation.trim()) missing.push("where the current grade was granted");
    }
  }

  return missing;
}

/**
 * The signature half, on its own — step 4 of the interview form.
 *
 * Kept in the same file as the identity checks it depends on: whether a
 * guardian must sign is `draftIsMinor`, and whether a typed name *is* a
 * signature is `signatureNames` in `lib/waiver.ts`, which needs the registered name.
 */
export function signatureProblems(
  draft: ParticipantDraft,
  options: SubmissionOptions
): string[] {
  const missing: string[] = [];
  const minor = draftIsMinor(options.ageOptions, draft);

  if (!draft.waiver.consentToElectronicRecords) missing.push("agreement to sign electronically");
  if (!draft.waiver.intentToSign) missing.push("confirmation that you intend to sign");
  if (!draft.waiver.signedName.trim()) {
    missing.push("a typed signature");
  } else if (!signatureNames(draft.waiver.signedName, draft.firstName, draft.lastName)) {
    // Named rather than merely refused: "that is not a signature" with no
    // reason is a form somebody abandons.
    missing.push(`a signature in the participant's own name (${draft.firstName} ${draft.lastName})`.replace(/\s+/g, " "));
  }
  if (minor) {
    if (!draft.waiver.guardianName.trim()) {
      missing.push("the guardian's own name as signer");
    } else if (
      !signatureNames(draft.waiver.guardianName, draft.guardianFirstName, draft.guardianLastName)
    ) {
      missing.push("the guardian to sign in their own name");
    }
  }

  return missing;
}

/**
 * A stored registration, back into an editable draft.
 *
 * The inverse of `toSubmission`, and the place the same boundary is crossed in
 * the other direction: absent optional fields become empty strings, because a
 * text input bound to `undefined` is an uncontrolled input and React will say
 * so the moment somebody types in it.
 *
 * The waiver is not restored. It is not editable, so a draft that carried it
 * could only ever be a way to overwrite a signature.
 */
export function fromRegistration(registration: Registration): ParticipantDraft {
  counter += 1;
  return {
    key: `r-${registration.id}-${counter}`,

    firstName: registration.firstName,
    lastName: registration.lastName,
    email: registration.email,
    phone: registration.phone ?? "",

    street1: registration.address?.street1 ?? "",
    street2: registration.address?.street2 ?? "",
    city: registration.address?.city ?? "",
    state: registration.address?.state ?? "",
    postalCode: registration.address?.postalCode ?? "",
    country: registration.address?.country ?? "",

    gender: registration.gender ?? "",
    ageOptionId: registration.age.optionId,
    dateOfBirth: registration.dateOfBirth ?? "",
    rankGrade: registration.rank.grade,
    rankTitle: registration.rank.title ?? "",

    guardianFirstName: registration.guardian?.firstName ?? "",
    guardianLastName: registration.guardian?.lastName ?? "",
    guardianEmail: registration.guardian?.email ?? "",
    guardianPhone: registration.guardian?.phone ?? "",
    guardianRelationship: registration.guardian?.relationship ?? "",

    // The stored entry, back into a draft. `exception` is deliberately not
    // restored: it is the organizer's record of a decision, not one of the
    // candidate's answers, and `admitToShinsa` re-decides on every save from
    // whatever the desk sends this time.
    shinsa: registration.shinsa
      ? {
          entering: true,
          // `?? ""` because entries written before the id became required do
          // not carry one — see `ShinsaEntry.federationId`. Editing one of
          // those now asks for it, which is the right moment to collect it.
          federationId: registration.shinsa.federationId ?? "",
          // A draft holds `""` where the document omits a field — the boundary
          // this whole file exists to keep — and both of these are absent for a
          // candidate who held no grade.
          rankDate: registration.shinsa.rankDate ?? "",
          rankLocation: registration.shinsa.rankLocation ?? "",
          testingFor: registration.shinsa.testingFor,
          kataOnly: registration.shinsa.kataOnly,
          federationMember: registration.shinsa.federationMember,
          /*
           * A stored exception comes back into the draft so an edit does not
           * silently drop it — and `admitToShinsa` re-decides on every save,
           * so a candidate who fixes their certificate date has the name
           * dropped for them rather than carrying it forever.
           *
           * An organizer's exception is restored too, and that is deliberate:
           * blanking it here would make the registrant's own edit screen the
           * thing that revoked a decision an organizer made.
           */
          exceptionGrantedBy: registration.shinsa.exception?.grantedBy ?? "",
          exceptionFederation: registration.shinsa.exception?.federation ?? "",
        }
      : blankShinsa(),

    dayIds: [...registration.dayIds],
    dayChoices: Object.fromEntries(
      (registration.dayChoices ?? []).map((c) => [c.dayId, c.priceItemId])
    ),
    meals: Object.fromEntries(
      registration.meals.map((m) => [
        m.priceItemId,
        { optionId: m.optionId ?? "", quantity: m.quantity },
      ])
    ),

    participation: registration.participation ?? "competing",

    individualDivisionId: registration.individualDivisionId ?? NO_DIVISION,
    teamDivisionId: registration.teamDivisionId ?? NO_DIVISION,
    teamPreference: registration.teamPreference,

    volunteerCanHelp: registration.volunteer?.canHelp ?? false,
    volunteerAreas: registration.volunteer?.areas ?? [],
    volunteerDinner: registration.volunteer?.organizerDinner ?? "no",
    volunteerNote: registration.volunteer?.note ?? "",

    notes: registration.notes ?? "",
    waiver: {
      consentToElectronicRecords: false,
      intentToSign: false,
      signedName: "",
      guardianName: "",
    },
  };
}

/**
 * The edit payload — everything `toSubmission` produces except the waiver.
 *
 * `registrationEditSchema` omits it, so sending one would be silently dropped
 * rather than rejected, and a field that is silently dropped is a field
 * somebody eventually believes is being saved.
 */
export function toEdit(draft: ParticipantDraft, options: SubmissionOptions) {
  const { waiver, ...rest } = toSubmission(draft, options);
  // Deliberately dropped rather than never built, so this stays one function
  // behind `toSubmission` instead of a second copy that can drift from it.
  void waiver;
  return rest;
}

/** What a rep transcribes off a signed paper form, when the event uses them. */
export interface PaperWaiverDraft {
  collected: boolean;
  signedName: string;
  guardianName: string;
}

/**
 * The dojo-entry payload — `toSubmission` without the signature, plus a paper
 * one where the event collects those.
 *
 * Defined in terms of `toEdit` rather than `toSubmission`, so the field a rep
 * must never send stays dropped in exactly one place. The two paths that omit
 * the waiver omit it for different reasons — an edit because a signature
 * already exists, a dojo entry because the rep is not the signer — and both
 * would be wrong to send one, which is the whole reason neither schema accepts
 * it.
 *
 * `signedByGuardian` is derived from the age answer here rather than being a
 * box the rep ticks. The rep has already said how old somebody is; asking a
 * second question that agrees with the first is how the two come to disagree,
 * and `createDojoEntry` refuses a minor whose form was not signed by a
 * guardian regardless of what this sent.
 */
export function toDojoEntry(
  draft: ParticipantDraft,
  options: SubmissionOptions,
  paper?: PaperWaiverDraft
) {
  const rest = toEdit(draft, options);
  if (!paper) return rest;

  const minor = draftIsMinor(options.ageOptions, draft);
  return {
    ...rest,
    paperWaiver: {
      collected: paper.collected,
      signedName: trimmed(paper.signedName),
      signedByGuardian: minor,
      ...(minor ? { guardianName: trimmed(paper.guardianName) } : {}),
    },
  };
}

/**
 * Missing pieces for an edit — the same checks minus the signature's.
 *
 * Was a filter over `draftProblems`'s *sentences*, which meant rewording a
 * message silently changed what an edit demanded. It is now the same function
 * step 2 of the registration form gates on, so the two cannot drift.
 */
export const editProblems = detailProblems;

export function displayName(draft: ParticipantDraft, index: number): string {
  const name = `${draft.firstName} ${draft.lastName}`.trim();
  return name || `Participant ${index + 1}`;
}
