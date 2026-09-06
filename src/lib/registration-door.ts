import "server-only";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { today } from "@/lib/dates";
import { ageMismatch, isMinor as isMinorFor } from "@/lib/eligibility";
import { competitionDayIds, divisionHold, participationProblems } from "@/lib/participation";
import { formatCents, MANUAL_METHOD_LABEL, manualPaymentFee, priceCart, resolvedDayChoices } from "@/lib/pricing";
import { findSimilarRegistrations } from "@/lib/registration";
import { pricingDate } from "@/lib/registration-changes";
import {
  duplicateRefusal,
  duplicatesNeedingAcknowledgement,
  findDuplicates,
  type DuplicateMatch,
} from "@/lib/registration-duplicates";
import { sendCartConfirmation } from "@/lib/registration-mail";
import { requireAdmin } from "@/lib/roles";
import { collectionPolicy, collectionProblems } from "@/lib/collection-policy";
import { doorQuoteSchema, doorRegistrationSchema, problems } from "@/lib/schemas";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { WAIVER_TEXT, WAIVER_VERSION } from "@/lib/waiver";
import type {
  AgeAnswer,
  Cart,
  LineItem,
  Registration,
  TournamentSettings,
  WaiverRecord,
} from "@/types";

/**
 * Taking an entry at the desk, on the day.
 *
 * The last gap in Phase 1 registration, and the one place in this app where an
 * organizer types somebody else's registration from scratch. Four things make it
 * different from the public form, and each is a decision rather than a
 * convenience:
 *
 * 1. **The price comes from a named window, not from today.** `priceCart`
 *    resolves a window from a date, and an organizer entering Saturday's
 *    walk-ups on Monday evening would otherwise get whatever window Monday falls
 *    in — or none. Naming the window and letting `pricingDate` pick a date
 *    inside it means the door prices are the door prices, and it is not a free
 *    text field: an arbitrary date is a way to charge an arbitrary price, while a
 *    window is one of three things an organizer can point at.
 * 2. **The waiver is paper, and says so.** See the long note on `WaiverRecord`.
 *    Nothing here fabricates consent to transact electronically for somebody who
 *    signed with a pen.
 * 3. **Cash carries no processor fee, and PayPal does.** A cash or cheque
 *    payment records `feeCents: 0, feeEstimated: false`, because otherwise
 *    `takings()` would fall back to the configured PayPal estimate and quietly
 *    deduct 3.49% plus 49¢ from money that came out of a cash box. A PayPal
 *    transfer taken at the desk records the estimate instead — the money really
 *    did go through PayPal, and pretending it was free would overstate the
 *    takings by the same arithmetic in the other direction. `manualPaymentFee`
 *    is the one place that decision is made.
 * 4. **There is no registrant account** *at first*. `registrantUid` is
 *    `door:<organizer email>`, which records who took the entry and deliberately
 *    matches no signed-in user, so an organizer's own session cannot edit it as
 *    if it were theirs. It stays that way until the person it is about signs in
 *    with the address on their receipt and **claims** it — see
 *    `lib/registration-claim.ts`.
 *
 * And one rule that is about the queue rather than the record:
 *
 * 5. **Only what this window can actually sell is offered.** The day-of window
 *    is seminar-only, because by the time somebody is registering at the door the
 *    Sunday roster is fixed and the brackets are drawn. `priceCart` already
 *    refused those days; what was wrong was the form asking. The days are
 *    filtered to `allowedDayIds` and the divisions follow `divisionHold`, the
 *    same pure rule the desk and the registrant's edit path use — so a
 *    seminar-only entry cannot be written into a division whose bracket exists.
 */

export type DoorQuote =
  | {
      ok: true;
      windowLabel: string;
      lineItems: LineItem[];
      subtotalCents: number;
      feeWaived: boolean;
      rejected: { label: string; reason: string }[];
      /**
       * Anybody already on file who this might be a second copy of.
       *
       * Carried on the quote rather than fetched on its own, because the quote
       * is already the step nobody can skip — the save button stays shut until
       * it has been fetched — and the price key already includes the name and
       * the address, so **changing either forces a re-quote**. A duplicate
       * warning cannot go stale against the identity it was computed for, for
       * the same reason the total cannot.
       */
      duplicates: DuplicateMatch[];
    }
  | { ok: false; problems: string[] };

export type DoorResult =
  | { ok: true; registrationId: string; cartId: string; totalCents: number }
  | {
      ok: false;
      problems: string[];
      /** Set when a tick would let it through — see the gate in `createDoorRegistration`. */
      duplicates?: DuplicateMatch[];
    };

function resolveAge(settings: TournamentSettings, optionId: string): AgeAnswer | null {
  const option = settings.ageOptions.find((a) => a.id === optionId);
  if (!option) return null;
  return {
    optionId: option.id,
    label: option.label,
    minYears: option.minYears,
    ...(option.maxYears != null ? { maxYears: option.maxYears } : {}),
  };
}

/**
 * What this entry will cost, before any money changes hands.
 *
 * The desk needs the figure *first* — somebody is standing there holding notes —
 * so unlike every other screen in the app this one shows a total before it saves
 * anything. It is still the server's total: the same `priceCart` the checkout
 * uses, over the same price list, so the number the organizer reads out is the
 * number that gets stored.
 */
export async function quoteDoorRegistration(input: unknown): Promise<DoorQuote> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const parsed = doorQuoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const [settings, pricing] = await Promise.all([getSettings(year), getPricing(year)]);
  if (!settings || !pricing) {
    return { ok: false, problems: ["This year has no settings or price list."] };
  }

  const window = settings.registrationWindows.find((w) => w.id === parsed.data.windowId);
  if (!window) return { ok: false, problems: ["That is not one of the registration windows."] };

  const age = resolveAge(settings, parsed.data.ageOptionId);

  const priced = priceCart({
    pricing,
    windows: settings.registrationWindows,
    date: pricingDate(window, today()),
    dayIds: parsed.data.dayIds,
    ...(parsed.data.dayChoices ? { dayChoices: parsed.data.dayChoices } : {}),
    meals: parsed.data.meals,
    ...(age ? { age } : {}),
    rank: parsed.data.rank,
    identity: {
      email: parsed.data.email,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
    },
    ...(parsed.data.participation ? { participation: parsed.data.participation } : {}),
    competitionDayIds: competitionDayIds(settings.days),
  });

  return {
    ok: true,
    windowLabel: window.label,
    lineItems: priced.lineItems,
    subtotalCents: priced.subtotalCents,
    feeWaived: priced.feeWaived,
    rejected: priced.rejected,
    duplicates: await lookUpDuplicates(year, parsed.data),
  };
}

/**
 * Who is already on file under this name or this address.
 *
 * Shared by the quote, which shows them, and the save, which refuses on the
 * strongest kind without an acknowledgement. Running it in both places is the
 * point: the browser sends `acknowledgedDuplicate` as an answer, never as a
 * finding, and a save that skipped the quote is not a save that skips the check.
 */
async function lookUpDuplicates(
  year: string,
  person: { firstName: string; lastName: string; email: string }
): Promise<DuplicateMatch[]> {
  const existing = await findSimilarRegistrations(year, {
    lastName: person.lastName,
    email: person.email,
  });
  return findDuplicates(person, existing);
}

/**
 * Create the registration and its cart, already settled.
 *
 * One batch, like `createRegistrationCart`: a cart without its registration, or a
 * registration with no cart to account for it, is a support ticket that cannot be
 * resolved from the data.
 *
 * Anything the chosen window will not sell is **refused rather than dropped**.
 * The day-of window sells the seminar only, so an organizer ticking Sunday for a
 * walk-up is told, not quietly charged for two days and given three.
 */
export async function createDoorRegistration(input: unknown): Promise<DoorResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const parsed = doorRegistrationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };
  const person = parsed.data;

  const year = await getTournamentYear();
  const [settings, pricing, divisions] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
  ]);
  if (!settings || !pricing) {
    return { ok: false, problems: ["This year has no settings or price list."] };
  }

  // The desk asks for exactly what the public form asks for. An organizer typing
  // an entry at the door must not be able to record less than a registrant
  // would have had to give — nor be nagged for an address this event stopped
  // collecting.
  const collect = collectionPolicy(settings);
  const missing = collectionProblems(person, collect);
  if (missing.length) return { ok: false, problems: missing };

  const window = settings.registrationWindows.find((w) => w.id === person.windowId);
  if (!window) return { ok: false, problems: ["That is not one of the registration windows."] };

  const age = resolveAge(settings, person.ageOptionId);
  if (!age) return { ok: false, problems: ["That age is not one of the choices offered."] };

  // The age answered and the date of birth typed have to agree — `ageMismatch`.
  const disagrees = ageMismatch(age, person.dateOfBirth, settings.ageCutoffDate);
  if (disagrees) return { ok: false, problems: [`This entry needs ${disagrees}.`] };

  const dayIds = new Set(settings.days.map((d) => d.id));
  for (const dayId of person.dayIds) {
    if (!dayIds.has(dayId)) return { ok: false, problems: [`“${dayId}” is not an event day.`] };
  }

  const minor = isMinorFor(age);
  if (minor && !person.guardian) {
    return {
      ok: false,
      problems: ["This competitor is under 18, so a parent or guardian's details are required."],
    };
  }
  if (minor && !person.paperWaiver.signedByGuardian) {
    return {
      ok: false,
      problems: ["This competitor is under 18, so the waiver has to be signed by a guardian."],
    };
  }

  const participationIssues = participationProblems(person.participation, person.rank);
  if (participationIssues.length) return { ok: false, problems: participationIssues };

  /**
   * Whether this entry leaves them in a division at all — **two facts, not one**.
   *
   * Participation is the obvious half. The other is whether they are in the hall
   * on the `kind: "tournament"` day, and at the door that is the half that
   * bites: the day-of window sells the seminar only, so a walk-up who is not
   * there on Sunday cannot be in a Sunday division however the form was filled
   * in. The desk learned this as; writing it here means the door
   * cannot create the state the desk exists to clean up.
   *
   * Cleared rather than refused, the same as everywhere else `divisionHold` is
   * read. An organizer at a desk with a queue should not have to empty two
   * fields before the save will go through.
   */
  const keeps = divisionHold({
    participation: person.participation,
    dayIds: person.dayIds,
    days: settings.days,
  });
  const individualDivisionId = keeps.keepsDivisions ? person.individualDivisionId : undefined;
  const teamDivisionId = keeps.keepsDivisions ? person.teamDivisionId : undefined;
  const teamPreference = keeps.keepsDivisions ? person.teamPreference : "none";

  const divisionIds = new Set(divisions.map((d) => d.id));
  for (const id of [individualDivisionId, teamDivisionId]) {
    if (id && !divisionIds.has(id)) {
      return { ok: false, problems: ["That division is not open for entry."] };
    }
  }

  const priced = priceCart({
    pricing,
    windows: settings.registrationWindows,
    date: pricingDate(window, today()),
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
    participation: person.participation,
    competitionDayIds: competitionDayIds(settings.days),
  });

  const doorDayChoices = resolvedDayChoices(priced.lineItems, pricing.items, person.dayIds);

  if (!priced.windowId) {
    return { ok: false, problems: ["That window cannot price anything — check its dates."] };
  }
  if (priced.rejected.length) {
    return {
      ok: false,
      problems: priced.rejected.map(
        (r) => `${r.label} — ${r.reason} ${window.label} does not sell it.`
      ),
    };
  }

  /**
   * The duplicate gate, and it is the last thing before the write.
   *
   * Looked up again here rather than trusted from the quote: the browser sends
   * whether an organizer *said* yes, and the server decides whether there was
   * anything to say yes to. Somebody who filled the form, priced it, and then
   * corrected the surname would otherwise carry an acknowledgement of a match
   * that no longer applies.
   *
   * Overridable by construction — a tick, not a role — because the whole point
   * is that a family sharing an address is normal and only the person at the
   * desk can see which of the two this is.
   */
  const duplicates = await lookUpDuplicates(year, person);
  const blocking = duplicatesNeedingAcknowledgement(duplicates);
  if (blocking.length && !person.acknowledgedDuplicate) {
    return { ok: false, problems: [duplicateRefusal(duplicates)], duplicates };
  }

  const root = tournamentRef(year);
  const cartRef = root.collection("carts").doc();
  const registrationRef = root.collection("registrations").doc();
  const now = new Date().toISOString();
  const signedOn = today();

  /**
   * The index to a piece of paper.
   *
   * `consentToElectronicRecords` is false and there is no IP or user agent,
   * because none of those things happened. The snapshot and version are still
   * stored: the printed form carries the same wording, and recording which
   * version was in force is what makes the paper reproducible later.
   */
  const waiver: WaiverRecord = {
    version: WAIVER_VERSION,
    textSnapshot: WAIVER_TEXT,
    method: "paper",
    consentToElectronicRecords: false,
    intentToSign: true,
    signedName: person.paperWaiver.signedName,
    signedByGuardian: person.paperWaiver.signedByGuardian,
    ...(person.paperWaiver.guardianName?.trim()
      ? { guardianName: person.paperWaiver.guardianName.trim() }
      : {}),
    signedDate: signedOn,
    signedAt: now,
    recordedBy: guard.session.email,
  };

  const comped = person.payment.method === "comped";
  const takenCents = comped ? 0 : priced.subtotalCents;
  // Zero for a cash box, the configured estimate for a PayPal transfer. See
  // `manualPaymentFee` — this is the whole difference between the four methods.
  const fee = manualPaymentFee(person.payment.method, takenCents, pricing.paymentFeeEstimate);

  const registration: Registration = {
    id: registrationRef.id,
    year,
    cartId: cartRef.id,
    // Records who took the entry, and matches no signed-in user by design — see
    // the note at the top of this file.
    registrantUid: `door:${guard.session.email}`,

    firstName: person.firstName,
    lastName: person.lastName,
    email: person.email,
    /*
     * Gated on the *policy*, not merely on whether a value arrived.
     *
     * Truthiness alone would store an address that a stale browser posted to an
     * event which had stopped asking for one — the setting would look as though
     * it worked while quietly doing nothing, which is the failure mode
     * `omitUncollected` exists to prevent. Omitted rather than set to undefined,
     * because Firestore rejects `undefined` at any depth.
     */
    ...(collect.phone && person.phone ? { phone: person.phone } : {}),
    ...(collect.address && person.address ? { address: person.address } : {}),
    ...(person.gender ? { gender: person.gender } : {}),
    age,
    ...(person.dateOfBirth ? { dateOfBirth: person.dateOfBirth } : {}),
    rank: person.rank,

    dojoId: person.dojoId,
    ...(person.dojoNameRaw ? { dojoNameRaw: person.dojoNameRaw } : {}),

    isMinor: minor,
    ...(person.guardian ? { guardian: person.guardian } : {}),

    dayIds: person.dayIds,
    ...(doorDayChoices.length ? { dayChoices: doorDayChoices } : {}),
    meals: person.meals,

    ...(individualDivisionId ? { individualDivisionId } : {}),
    ...(teamDivisionId ? { teamDivisionId } : {}),
    teamPreference,
    participation: person.participation,

    ...(person.volunteer ? { volunteer: person.volunteer } : {}),
    waiver,

    lineItems: priced.lineItems,
    subtotalCents: priced.subtotalCents,
    feeWaived: priced.feeWaived,
    windowId: priced.windowId,

    // Paid at the desk before the record exists, so it is confirmed on creation.
    status: "confirmed",
    ...(person.notes ? { notes: person.notes } : {}),
    flags: [],

    createdAt: now,
    updatedAt: now,
    confirmedAt: now,
  };

  const cart: Cart = {
    id: cartRef.id,
    year,
    registrantUid: registration.registrantUid,
    registrationIds: [registrationRef.id],
    // What the entry cost, even when it was comped. "It cost $68 and we charged
    // nothing" is a different fact from "it cost nothing", and only the first is
    // true of a comped walk-up.
    totalCents: priced.subtotalCents,
    status: "paid",
    payment: {
      // `"manual"` even when the money went through PayPal: an organizer
      // recorded this, no order was ever created here, and there is no capture
      // to reconcile it against. See `ManualPaymentMethod`.
      provider: "manual",
      amountCents: takenCents,
      /**
       * Cash and cheques state a zero; a PayPal transfer states the estimate,
       * or nothing at all when no rate is configured. `takings()` falls back to
       * the configured rate for a fee it does not have, which is why a cash box
       * must say zero out loud and PayPal must not. See `manualPaymentFee`.
       */
      ...fee,
      currency: "USD",
      capturedAt: now,
      manualMethod: person.payment.method,
      recordedBy: guard.session.email,
      refunds: [],
    },
    createdAt: now,
    updatedAt: now,
  };

  try {
    const batch = root.firestore.batch();
    batch.set(registrationRef, registration);
    batch.set(cartRef, cart);
    await batch.commit();
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "registration.created.door",
    target: `registrations/${registrationRef.id}`,
    note:
      `${registration.firstName} ${registration.lastName}`.trim() +
      ` · ${window.label} prices · ${formatCents(priced.subtotalCents)}` +
      ` · ${comped ? "comped" : `paid by ${MANUAL_METHOD_LABEL[person.payment.method].toLowerCase()}`}` +
      (fee.feeCents ? `, ${formatCents(fee.feeCents)} estimated fee` : "") +
      (person.payment.reference ? ` (${person.payment.reference})` : "") +
      " · paper waiver collected." +
      // The exception, recorded verbatim beside what it allowed — the same
      // discipline as a desk override. "Who entered Kenji Oda twice" has an
      // answer in April rather than an argument in December.
      (blocking.length
        ? ` Registered despite ${blocking.length} existing entry under the same name and address` +
          ` (${blocking.map((m) => m.registrationId).join(", ")}), confirmed by the organizer.`
        : "") +
      (keeps.because ? ` No division: ${keeps.because}` : ""),
  });

  // The receipt. Re-read from the cart by `sendCartConfirmation`, so a walk-up
  // gets the same email as anybody else — which is also their copy of the waiver
  // wording they signed on paper.
  await sendCartConfirmation(year, cartRef.id);

  return {
    ok: true,
    registrationId: registrationRef.id,
    cartId: cartRef.id,
    totalCents: priced.subtotalCents,
  };
}
