import { DEFAULT_COLLECTION, type ResolvedCollectionPolicy } from "@/lib/collection-policy";
import { isMinor } from "@/lib/eligibility";
import { participationOf } from "@/lib/participation";
import type {
  AgeAnswer,
  AgeOption,
  DaySelection,
  Gender,
  MealSelection,
  ParticipationType,
  RankGrade,
  Registration,
  ShogoTitle,
  TeamPreference,
} from "@/types";

/**
 * What the organizer's desk holds while somebody is editing it.
 *
 * The same boundary `app/register/form-model.ts` draws for the public form, and
 * drawn again here rather than shared, because the two forms hold different
 * fields: this one has a dojo and a participation type and no waiver, and a
 * shared draft would have to carry every field either screen might want. What is
 * *not* duplicated is any rule about money or eligibility — those are in
 * `lib/pricing.ts`, `lib/eligibility.ts` and `lib/registration-changes.ts`, and
 * this file computes none of them.
 *
 * The one thing it does that matters: **an empty string becomes an absent
 * field.** Firestore rejects `undefined` at any depth and every optional field
 * in the schema is `.optional()` rather than `.nullable()`, so a draft that sent
 * `gender: ""` would produce a registration carrying an answer nobody gave.
 * `toDeskInput` is the only place that conversion happens, which is why it is
 * pure and checked by `npm run verify:desk`.
 */

export interface DeskDraft {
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
  dateOfBirth: string;
  rankGrade: RankGrade;
  rankTitle: "" | ShogoTitle;

  guardianFirstName: string;
  guardianLastName: string;
  guardianEmail: string;
  guardianPhone: string;
  guardianRelationship: string;

  dojoId: string;
  participation: ParticipationType;

  dayIds: string[];
  /** Which product was picked, for a day that sells more than one. By day id. */
  dayChoices: Record<string, string>;
  /** Keyed by price item id, so a checkbox toggle is a single lookup. */
  meals: Record<string, { optionId: string; quantity: number }>;

  individualDivisionId: string;
  teamDivisionId: string;
  teamPreference: TeamPreference;

  volunteerCanHelp: boolean;
  volunteerAreas: string[];
  volunteerDinner: "yes" | "no" | "maybe";
  volunteerNote: string;

  /**
   * The promotion exam, plus the exception this screen can actually *grant*.
   *
   * The public form has an exception box too, and the two are not the same
   * thing. A candidate types a **claim** — "Sensei X of our federation said I
   * could" — which `admitToShinsa` stamps `selfDeclared` and every screen
   * shows as unverified. What is typed here is a decision by somebody with the
   * authority to make it, and it outranks any claim on the same entry.
   *
   * `shinsaExceptionNote` exists only on this side, because the desk is where
   * the reasoning gets written down.
   *
   * A name, never a tick. `admitToShinsa` records it **only** when the rules
   * actually needed one, so typing a name against an eligible candidate stores
   * nothing — the field is a record of a decision, not a permission that gets
   * left switched on.
   */
  shinsaEntering: boolean;
  shinsaFederationId: string;
  shinsaRankDate: string;
  shinsaRankLocation: string;
  shinsaTestingFor: "" | RankGrade;
  shinsaKataOnly: boolean;
  shinsaFederationMember: boolean;
  shinsaExceptionGrantedBy: string;
  /** Which body that sensei grades under. Optional here — see `ShinsaException`. */
  shinsaExceptionFederation: string;
  shinsaExceptionNote: string;

  notes: string;
}

export function deskDraftFrom(registration: Registration): DeskDraft {
  return {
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

    dojoId: registration.dojoId,
    participation: participationOf(registration),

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

    individualDivisionId: registration.individualDivisionId ?? "",
    teamDivisionId: registration.teamDivisionId ?? "",
    teamPreference: registration.teamPreference,

    shinsaEntering: registration.shinsa != null,
    // `?? ""` because entries written before the id became required do not
    // carry one — see `ShinsaEntry.federationId`.
    shinsaFederationId: registration.shinsa?.federationId ?? "",
    shinsaRankDate: registration.shinsa?.rankDate ?? "",
    shinsaRankLocation: registration.shinsa?.rankLocation ?? "",
    shinsaTestingFor: registration.shinsa?.testingFor ?? "",
    shinsaKataOnly: registration.shinsa?.kataOnly ?? false,
    // Member unless it was recorded otherwise — the commoner and cheaper
    // answer, the same default the public form takes.
    shinsaFederationMember: registration.shinsa?.federationMember ?? true,
    shinsaExceptionGrantedBy: registration.shinsa?.exception?.grantedBy ?? "",
    shinsaExceptionFederation: registration.shinsa?.exception?.federation ?? "",
    shinsaExceptionNote: registration.shinsa?.exception?.note ?? "",

    volunteerCanHelp: registration.volunteer?.canHelp ?? false,
    volunteerAreas: registration.volunteer?.areas ?? [],
    volunteerDinner: registration.volunteer?.organizerDinner ?? "no",
    volunteerNote: registration.volunteer?.note ?? "",

    notes: registration.notes ?? "",
  };
}

const trimmed = (value: string) => value.trim();
const omitEmpty = <K extends string>(key: K, value: string) =>
  value.trim() ? ({ [key]: value.trim() } as Record<K, string>) : ({} as Record<K, never>);

/**
 * The chosen day products, dropping any for a day no longer being attended.
 *
 * `dayChoicesRule` refuses those, and an organizer who has just unticked
 * Saturday should not be handed a validation error about it.
 */
export function deskDayChoiceArray(draft: DeskDraft): DaySelection[] {
  return Object.entries(draft.dayChoices)
    .filter(([dayId]) => draft.dayIds.includes(dayId))
    .map(([dayId, priceItemId]) => ({ dayId, priceItemId }));
}

export function deskMealArray(draft: DeskDraft): MealSelection[] {
  return Object.entries(draft.meals).map(([priceItemId, choice]) => ({
    priceItemId,
    ...(choice.optionId ? { optionId: choice.optionId } : {}),
    quantity: Math.max(1, Math.min(10, Math.round(choice.quantity || 1))),
  }));
}

export interface DeskOptions {
  /**
   * What this event asks for. Absent means everything, matching
   * `DEFAULT_COLLECTION` — see `lib/collection-policy.ts`.
   */
  collect?: ResolvedCollectionPolicy;
  ageOptions: AgeOption[];
  /** Only host-dojo members are asked the volunteer questions. */
  isHostDojo: boolean;
  /**
   * Whether this event examines at all. False drops the whole block on the way
   * out, so a screen left open across a configuration change cannot post an
   * entry to an exam that no longer exists.
   */
  shinsaOffered?: boolean;
}

/** The age band this draft has chosen, so a youth price can be shown on screen. */
export function deskAgeAnswer(options: DeskOptions, draft: DeskDraft): AgeAnswer | undefined {
  const option = options.ageOptions.find((a) => a.id === draft.ageOptionId);
  if (!option) return undefined;
  return {
    optionId: option.id,
    label: option.label,
    minYears: option.minYears,
    ...(option.maxYears != null ? { maxYears: option.maxYears } : {}),
  };
}

export function deskIsMinor(options: DeskOptions, draft: DeskDraft): boolean {
  const option = options.ageOptions.find((a) => a.id === draft.ageOptionId);
  if (!option) return false;
  return isMinor({
    optionId: option.id,
    label: option.label,
    minYears: option.minYears,
    ...(option.maxYears != null ? { maxYears: option.maxYears } : {}),
  });
}

/**
 * The draft as `registrationDeskSchema` wants it.
 *
 * Divisions and the team preference are sent as typed even when participation is
 * not `"competing"`: the *server* clears them, and it has to be the server —
 * clearing here would mean a browser deciding what a referee's entry looks like,
 * and a stale tab could then re-post a division the desk had removed. What the
 * screen does instead is stop showing the pickers, so the fields simply do not
 * change while somebody is not competing.
 */
export function toDeskInput(draft: DeskDraft, options: DeskOptions) {
  const minor = deskIsMinor(options, draft);
  const collect = options.collect ?? DEFAULT_COLLECTION;

  return {
    firstName: trimmed(draft.firstName),
    lastName: trimmed(draft.lastName),
    email: trimmed(draft.email).toLowerCase(),
    ...(collect.phone ? { phone: trimmed(draft.phone) } : {}),
    /*
     * Sent only when this event collects it, and only when there is something
     * to send.
     *
     * `addressSchema` refuses a half-filled address, so posting an object of
     * empty strings from a form that never drew the fields would be refused as
     * malformed rather than accepted as absent — which is the shape of a bug
     * that only appears once somebody turns the setting off.
     */
    ...(collect.address && trimmed(draft.street1)
      ? {
          address: {
            street1: trimmed(draft.street1),
            ...omitEmpty("street2", draft.street2),
            city: trimmed(draft.city),
            state: trimmed(draft.state),
            postalCode: trimmed(draft.postalCode),
            ...omitEmpty("country", draft.country),
          },
        }
      : {}),
    ...(draft.gender ? { gender: draft.gender } : {}),
    ageOptionId: draft.ageOptionId,
    ...omitEmpty("dateOfBirth", draft.dateOfBirth),
    rank: {
      grade: draft.rankGrade,
      ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
    },
    dojoId: trimmed(draft.dojoId),
    participation: draft.participation,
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
    dayChoices: deskDayChoiceArray(draft),
    meals: deskMealArray(draft),
    ...omitEmpty("individualDivisionId", draft.individualDivisionId),
    ...omitEmpty("teamDivisionId", draft.teamDivisionId),
    teamPreference: draft.teamPreference,
    ...(options.shinsaOffered && draft.shinsaEntering && draft.shinsaTestingFor
      ? {
          shinsa: {
            federationId: trimmed(draft.shinsaFederationId),
            // Omitted rather than blank: a candidate holding no rank has no
            // certificate to read either off. See `ShinsaEntry.rankDate`.
            ...omitEmpty("rankDate", draft.shinsaRankDate),
            ...omitEmpty("rankLocation", draft.shinsaRankLocation),
            testingFor: draft.shinsaTestingFor,
            kataOnly: draft.shinsaKataOnly,
            federationMember: draft.shinsaFederationMember,
            // Sent whenever a name has been typed. Whether it is *stored* is
            // `admitToShinsa`'s decision, and it stores one only where the
            // rules refused the candidate without it.
            ...(draft.shinsaExceptionGrantedBy.trim()
              ? {
                  exception: {
                    grantedBy: trimmed(draft.shinsaExceptionGrantedBy),
                    ...omitEmpty("federation", draft.shinsaExceptionFederation),
                    ...omitEmpty("note", draft.shinsaExceptionNote),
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
    ...omitEmpty("notes", draft.notes),
  };
}

/**
 * What is still missing, in the order somebody reads the screen.
 *
 * Checked in the browser so Save points at the empty box rather than bouncing
 * off the server with a list of field paths. It is not the validation that
 * matters — `registrationDeskSchema` is, and it runs on every submission
 * regardless of what this said.
 */
export function deskProblems(draft: DeskDraft, options: DeskOptions): string[] {
  const missing: string[] = [];
  const minor = deskIsMinor(options, draft);

  if (!draft.firstName.trim() || !draft.lastName.trim()) missing.push("a full name");
  if (!/^\S+@\S+\.\S+$/.test(draft.email.trim())) missing.push("a valid email address");
  // The desk asks for exactly what the public form asks for, no more and no
  // less. The server re-checks with the same policy on save.
  const collect = options.collect ?? DEFAULT_COLLECTION;
  if (collect.phone && !draft.phone.trim()) missing.push("a phone number");
  if (
    collect.address &&
    (!draft.street1.trim() || !draft.city.trim() || !draft.state.trim() || !draft.postalCode.trim())
  ) {
    missing.push("a full address");
  }
  if (!draft.dojoId.trim()) missing.push("a dojo");
  if (!draft.ageOptionId) missing.push("an age");
  // Nobody attends nothing. An entry with no days is a withdrawal, and there is
  // a button for that which handles the money.
  if (!draft.dayIds.length) missing.push("at least one day — or withdraw them instead");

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
    draft.participation === "competing" &&
    draft.teamDivisionId &&
    draft.teamPreference === "none"
  ) {
    missing.push("whether they have a team");
  }

  // Only what has not been filled in. Whether the candidate is *eligible* is
  // `admitToShinsa`'s answer and the server's, and a second copy of the waiting
  // periods on this screen would be a second answer to the one question that
  // decides whether the entry is taken.
  if (options.shinsaOffered && draft.shinsaEntering) {
    if (!draft.dateOfBirth) missing.push("a date of birth for the examination");
    if (!draft.shinsaTestingFor) missing.push("which grade is being tested for");
    // Only of somebody who holds a grade — a beginner's first kyu grading has
    // no certificate behind it. See `ShinsaEntry.rankDate`.
    if (draft.rankGrade && draft.rankGrade !== "none") {
      if (!draft.shinsaRankDate) missing.push("when the current grade was granted");
      if (!draft.shinsaRankLocation.trim()) missing.push("where the current grade was granted");
    }
  }

  return missing;
}
