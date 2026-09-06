import { ageMismatch, isMinor as isMinorFor } from "@/lib/eligibility";
import { competitionDayIds, divisionHold } from "@/lib/participation";
import { priceCart, resolvedDayChoices } from "@/lib/pricing";
import { admitToShinsa } from "@/lib/shinsa";
import type {
  AgeAnswer,
  DateString,
  Division,
  IsoTimestamp,
  Pricing,
  Registration,
  TournamentSettings,
  WaiverRecord,
} from "@/types";

/**
 * One person's answers, turned into one priced registration.
 *
 * **Pure.** It is handed the settings, the price list and the divisions rather
 * than reading them, which is what lets `verify:registration-build` assert the
 * whole answers-to-record path — the age resolution, the guardian rule, the
 * division hold, the exam admission and the money — with no server and no
 * database. Everything request-bound stays with the caller: the year, the
 * clock, the document ids, who is signed in.
 *
 * ## Why it was extracted
 *
 * It was the body of `createRegistrationCart`'s loop, and it stayed there while
 * there was one caller. Dojo entry is a second, and the rules it needs are the
 * same rules to the letter — an age band still has to resolve, a minor still
 * needs a guardian, a volunteer-only entry still loses its divisions, an exam
 * is still admitted by `admitToShinsa` and not by whoever filled the form in.
 * Copying them would have produced a second answer to every one of those, and
 * the copies would have disagreed the first time one was corrected.
 *
 * The door desk (`lib/registration-door.ts`) is deliberately **not** routed
 * through this yet. It differs in ways that are decisions rather than
 * duplication — a named window instead of today, a payment taken at the desk,
 * an organizer's latitude to sell a day that is off sale — and folding it in
 * would mean four flags controlling which of its four differences applied.
 * That is a refactor with its own argument to make; this is not it.
 *
 * ## What it does not do
 *
 * It does not decide **who may** submit, it does not write, and it does not
 * construct a signature. The waiver arrives already made, because the three
 * paths make genuinely different ones — an electronic signature carries an IP
 * and a user agent, a paper one carries `recordedBy` and consents to nothing,
 * and a dojo-entered person's is simply absent until they sign. Building it
 * here would mean this file knowing which path called it, which is the thing it
 * exists to stop mattering.
 */

/** The answers, in the shape all three participant schemas already agree on. */
export interface BuildablePerson {
  firstName: string;
  lastName: string;
  email: string;
  /** Both absent when the event does not ask — see `lib/collection-policy.ts`. */
  phone?: string;
  address?: Registration["address"];
  gender?: Registration["gender"];
  ageOptionId: string;
  dateOfBirth?: DateString;
  rank: Registration["rank"];
  dojoId: string;
  dojoNameRaw?: string;
  guardian?: Registration["guardian"];
  dayIds: string[];
  dayChoices?: { dayId: string; priceItemId: string }[];
  meals: Registration["meals"];
  individualDivisionId?: string;
  teamDivisionId?: string;
  teamPreference: Registration["teamPreference"];
  participation?: Registration["participation"];
  shinsa?: Parameters<typeof admitToShinsa>[0]["answers"];
  volunteer?: Registration["volunteer"];
  notes?: string;
}

export interface BuildContext {
  year: string;
  settings: TournamentSettings;
  pricing: Pricing;
  divisions: Division[];
  /** The date the server believes it is. Decides which window applies. */
  date: DateString;
  now: IsoTimestamp;
  cartId: string;
  registrationId: string;
  /**
   * Whose entry this is until somebody claims it — a Firebase uid, or one of
   * the two unclaimed prefixes (`door:`, `dojo:`). Never derived here; the
   * caller has already established it from a session.
   */
  registrantUid: string;
  /**
   * The signature, already made, or absent because nobody has signed yet.
   *
   * Absent is only ever correct for a dojo-entered person on an event whose
   * `dojoEntryWaiver` is `"electronic"` — see `Registration.waiver`. This
   * function does not police that, because the fact that decides it is the
   * event's setting and the caller is the one holding it.
   */
  waiver?: WaiverRecord;
  /** Written only alongside an absent waiver — who asked, and when. */
  waiverRequest?: { requestedAt: IsoTimestamp; requestedBy: string };
}

export type BuildOutcome =
  | { ok: true; registration: Registration }
  | { ok: false; problems: string[] };

/** Resolve an age option id against the configured question. */
export function resolveAge(
  settings: TournamentSettings,
  optionId: string
): AgeAnswer | null {
  const option = settings.ageOptions.find((a) => a.id === optionId);
  if (!option) return null;
  return {
    optionId: option.id,
    label: option.label,
    minYears: option.minYears,
    ...(option.maxYears != null ? { maxYears: option.maxYears } : {}),
  };
}

export function buildRegistration(
  person: BuildablePerson,
  context: BuildContext
): BuildOutcome {
  const { settings, pricing, divisions, date, now } = context;
  const where = `${person.firstName} ${person.lastName}`.trim() || "this participant";
  const fail = (...problems: string[]): BuildOutcome => ({ ok: false, problems });

  const age = resolveAge(settings, person.ageOptionId);
  if (!age) return fail(`${where}: that age is not one of the choices offered.`);

  // Two answers to the same question, and they have to agree — see
  // `ageMismatch`. Only ever reached for somebody who gave a date of birth,
  // which today means an examination candidate.
  const disagrees = ageMismatch(age, person.dateOfBirth, settings.ageCutoffDate);
  if (disagrees) return fail(`${where} needs ${disagrees}.`);

  const dayIds = new Set(settings.days.map((d) => d.id));
  for (const dayId of person.dayIds) {
    if (!dayIds.has(dayId)) return fail(`${where}: “${dayId}” is not one of the event days.`);
  }

  const minor = isMinorFor(age);
  if (minor && !person.guardian) {
    // A paper form asks for a guardian's details for anyone under 18, and
    // the waiver is not enforceable against a minor's own signature.
    return fail(`${where} is under 18, so a parent or guardian's details are required.`);
  }

  /**
   * What they said they are here to do, and what follows from it.
   *
   * The form hides the divisions when somebody is not competing, but the server
   * draws the conclusion rather than trusting that it did: `divisionHold` reads
   * participation *and* whether they are in the hall on the day the divisions
   * run, and clears both divisions and the team preference when either says
   * they are not. A browser that posts a division alongside "volunteer only" is
   * answered, not believed.
   */
  const participation = person.participation ?? "competing";
  const keeps = divisionHold({ participation, dayIds: person.dayIds, days: settings.days });
  const individualDivisionId = keeps.keepsDivisions ? person.individualDivisionId : undefined;
  const teamDivisionId = keeps.keepsDivisions ? person.teamDivisionId : undefined;
  const teamPreference = keeps.keepsDivisions ? person.teamPreference : "none";

  const divisionIds = new Set(divisions.map((d) => d.id));
  for (const id of [individualDivisionId, teamDivisionId]) {
    if (id && !divisionIds.has(id)) {
      return fail(`${where}: that division is not open for entry.`);
    }
  }

  /**
   * The promotion exam, decided here rather than believed.
   *
   * `admitToShinsa` is the one place an entry is admitted — it checks the event
   * runs an exam at all, that this person is in the hall on the day it runs,
   * and the waiting period against the exam's own date. A browser that posts a
   * candidate who is two years short is answered, not stored.
   */
  const shinsa = admitToShinsa({
    ...(person.shinsa ? { answers: person.shinsa } : {}),
    ...(settings.shinsa ? { rules: settings.shinsa } : {}),
    days: settings.days,
    dayIds: person.dayIds,
    currentRank: person.rank.grade,
    ...(person.dateOfBirth ? { dateOfBirth: person.dateOfBirth } : {}),
  });
  if (shinsa.problems.length) {
    return fail(...shinsa.problems.map((p) => `${where}: ${p}`));
  }

  const priced = priceCart({
    pricing,
    windows: settings.registrationWindows,
    date,
    dayIds: person.dayIds,
    ...(person.dayChoices ? { dayChoices: person.dayChoices } : {}),
    meals: person.meals,
    age,
    rank: person.rank,
    identity: {
      email: person.email,
      firstName: person.firstName,
      lastName: person.lastName,
    },
    participation,
    competitionDayIds: competitionDayIds(settings.days),
    // What the server admitted, never what the form sent — the fee follows the
    // grade that was actually accepted.
    ...(shinsa.entry
      ? {
          shinsa: {
            testingFor: shinsa.entry.testingFor,
            federationMember: shinsa.entry.federationMember,
          },
        }
      : {}),
  });

  const dayChoices = resolvedDayChoices(priced.lineItems, pricing.items, person.dayIds);

  if (!priced.windowId) return fail("Registration is not open at the moment.");
  if (priced.rejected.length) {
    // Rather than quietly dropping what this window will not sell. Somebody who
    // ticked Saturday lunch during late registration needs to be told, not
    // charged for a lunch that was never ordered.
    return fail(...priced.rejected.map((r) => `${where}: ${r.label} — ${r.reason}`));
  }

  return {
    ok: true,
    registration: {
      id: context.registrationId,
      year: context.year,
      cartId: context.cartId,
      registrantUid: context.registrantUid,

      firstName: person.firstName,
      lastName: person.lastName,
      email: person.email,
      // Omitted rather than written as undefined when this event does not
      // collect them — Firestore rejects `undefined` at any depth, and an
      // absent key is the honest record of a question nobody was asked.
      ...(person.phone ? { phone: person.phone } : {}),
      ...(person.address ? { address: person.address } : {}),
      ...(person.gender ? { gender: person.gender } : {}),
      age,
      ...(person.dateOfBirth ? { dateOfBirth: person.dateOfBirth } : {}),
      rank: person.rank,

      dojoId: person.dojoId,
      ...(person.dojoNameRaw ? { dojoNameRaw: person.dojoNameRaw } : {}),

      isMinor: minor,
      ...(person.guardian ? { guardian: person.guardian } : {}),

      dayIds: person.dayIds,
      // What the server resolved, not what the form troubled to send — see
      // `resolvedDayChoices`.
      ...(dayChoices.length ? { dayChoices } : {}),
      meals: person.meals,

      ...(individualDivisionId ? { individualDivisionId } : {}),
      ...(teamDivisionId ? { teamDivisionId } : {}),
      teamPreference,

      ...(shinsa.entry ? { shinsa: shinsa.entry } : {}),

      // Written even for "competing", so the record says what was asked rather
      // than leaving a reader to infer it from an absence.
      participation,

      ...(person.volunteer ? { volunteer: person.volunteer } : {}),

      ...(context.waiver ? { waiver: context.waiver } : {}),
      ...(context.waiverRequest
        ? {
            waiverRequestedAt: context.waiverRequest.requestedAt,
            waiverRequestedBy: context.waiverRequest.requestedBy,
          }
        : {}),

      lineItems: priced.lineItems,
      subtotalCents: priced.subtotalCents,
      feeWaived: priced.feeWaived,
      windowId: priced.windowId,

      // Nothing is confirmed until it is paid for — or until the total is zero,
      // which the caller settles.
      status: "awaiting-payment",
      ...(person.notes ? { notes: person.notes } : {}),
      flags: [],

      createdAt: now,
      updatedAt: now,
    },
  };
}
