import "server-only";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { today } from "@/lib/dates";
import { ageMismatch, isMinor as isMinorFor } from "@/lib/eligibility";
import { sendMail } from "@/lib/mail";
import { registrationEdited } from "@/lib/mail-templates";
import { describeCascade, reinstateSeatsFromDesk, withdrawSeatsFromDesk } from "@/lib/matches-admin";
import {
  competitionDayIds,
  divisionHold,
  PARTICIPATION_LABEL,
  participationOf,
  participationProblems,
} from "@/lib/participation";
import {
  dayItemsFor,
  formatCents,
  priceCart,
  resolvedDayChoices,
  type PricingLatitude,
} from "@/lib/pricing";
import {
  additionProblems,
  isWaivableGate,
  pricingDate,
  pricingWindow,
} from "@/lib/registration-changes";
import { activeWindow } from "@/lib/registration-window";
import { collectionPolicy, collectionProblems } from "@/lib/collection-policy";
import { problems, registrationEditSchema } from "@/lib/schemas";
import { admitToShinsa, type ShinsaAnswers } from "@/lib/shinsa";
import { removeFromTeamInBatch } from "@/lib/teams";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";
import { RANK_LABEL } from "@/types";
import type {
  AgeAnswer,
  Cart,
  DaySelection,
  Division,
  MealSelection,
  ParticipationType,
  PriceItem,
  Registration,
  ShinsaException,
  StaffRole,
  TournamentSettings,
} from "@/types";

/**
 * Changing a registration after it has been paid for.
 *
 * Two rules govern the money, and both exist because the obvious alternative is
 * unfair to somebody:
 *
 * 1. **An edit is priced at the window the registration was made in.** Fixing a
 *    typo in April must not retroactively apply a late fee to a February
 *    registration. The cost is a small loophole — somebody who registers early
 *    can add a day later at regular prices — and that is the right trade, since
 *    the alternative punishes the far more common case of correcting a mistake.
 *
 * 2. **What may be *added* is governed by the window that is open now.** Prices
 *    come from the past; availability does not. Catering is ordered from the
 *    head count at the regular deadline, so a meal added afterwards is a meal
 *    nobody bought, and a day the current window does not sell is a day that is
 *    no longer for sale.
 *
 * Removals are always allowed, and never charge anything.
 *
 * The financial record is append-only. The original cart is never rewritten: an
 * edit that costs more creates a **top-up cart** carrying `parentCartId`, and
 * one that costs less appends a **refund request** to the original cart for an
 * organizer to action by hand. Refunds are never automatic.
 *
 * ## Two paths through this file, and why they are two
 *
 * `updateRegistration` is the registrant's. It refuses outright when no window
 * is open, which is correct for somebody editing their own entry: they cannot
 * see what a change costs the tournament, and "write to the organizers" is the
 * right answer in April.
 *
 * `applyRegistrationChange` is the shared core, and `lib/registration-desk.ts`
 * is the organizer's entry into it. **Editing after the windows close is not an
 * exception on that path — it is the job.** March is when almost every change
 * arrives, and until this existed nobody could change anything after the
 * deadline: `/admin/registrations` linked to the registrant's own form and got
 * the registrant's refusal.
 *
 * What stays an exception is rule 2. Adding a day or a meal the current window
 * would not sell needs `policy.override`, which carries a reason, is recorded on
 * the audit entry beside the exact refusals it waived, and is demanded *only*
 * when there is something to justify — so correcting a phone number in December
 * asks nobody for a reason and adding a bento does.
 *
 * ## Rule 1, and what it is actually protecting
 *
 * Rule 1 used to have no override at all, on the reasoning that a day the
 * *original* window never sold has no price in that window and allowing it
 * would silently add a free day. The conclusion was right and the rule was too
 * wide: it also refused a Saturday lunch for somebody who had come off Sunday,
 * which has a price and always did. An organizer who gave a reason and was
 * refused anyway learns the app cannot be trusted at the moment they most need
 * it, and that is worse than having no override.
 *
 * So the two halves are now separate. **Availability** — which days and meals
 * this window lists — is `PricingLatitude`, and `deskLatitude` says a
 * admin may set it aside with a reason; whatever goes through is charged
 * at that window's list price. **Having a figure to charge at all** is the gate
 * `"no-price"`, and no role waives it, because what it stops is not a rule but
 * a free entry nobody decided to give away. That was always the load-bearing
 * half.
 *
 * ## Leaving the day the divisions run
 *
 * A change that takes somebody off the tournament day takes them out of their
 * divisions, off their team, and — where the draw has happened — marks their
 * seat in the bracket. See `divisionHold`; the reasoning is that dropping
 * somebody from Sunday is not an ambiguous signal, and the bracket mark carries
 * `source: "desk"` so reinstating lifts exactly what this put there.
 */

export type EditResult =
  | {
      ok: true;
      /** Set when the change costs more and a top-up must be paid. */
      topUpCartId?: string;
      amountDueCents: number;
      refundDueCents: number;
      changed: boolean;
    }
  | {
      ok: false;
      problems: string[];
      /**
       * Set when a reason from *this* organizer would let it through. A flag
       * rather than the screen matching on the wording of a message, which is
       * how a reworded sentence silently removes the override button.
       */
      overridable?: boolean;
      /**
       * Set when a reason would let it through but not from this organizer.
       * Names the role that could, so the screen says "an admin can allow
       * this" instead of presenting a dead end — the failure mode this session
       * exists to fix is an override that asks for a reason and refuses anyway.
       */
      needsRole?: StaffRole;
    };

const fail = (...messages: string[]): EditResult => ({ ok: false, problems: messages });

export interface EditContext {
  actorEmail: string;
  actorKind: "registrant" | "staff";
}

/**
 * How the two paths differ, stated rather than sniffed from `actorKind`.
 *
 * A policy the caller passes in is checkable; a function that inspects who is
 * calling and decides what they may do is a function whose rules are discovered
 * by reading all of it.
 */
export interface ChangePolicy {
  /** The registrant's path. False for an organizer, who edits after the close. */
  requireOpenWindow: boolean;
  /** Permission to add what the current window will not sell, with its reason. */
  override?: { reason: string };
  /**
   * How far the *original* window's availability may be bent, from
   * `deskLatitude(role)`. Empty for an admin and for every registrant.
   *
   * **Only applied when `override` is present**, because latitude is what may
   * be waived and the reason is the record of waiving it. An admin editing
   * a phone number is asked for nothing; one adding a spectator's lunch says
   * why, and the sentence is stored beside exactly what it allowed.
   */
  latitude?: PricingLatitude;
}

/** The fields a change may set. `dojoId` and `participation` are organizer-only. */
export interface ChangeFields {
  firstName: string;
  lastName: string;
  email: string;
  /** Both absent when the event does not ask — see `lib/collection-policy.ts`. */
  phone?: string;
  address?: Registration["address"];
  gender?: Registration["gender"];
  ageOptionId: string;
  dateOfBirth?: string;
  rank: Registration["rank"];
  guardian?: Registration["guardian"];
  dayIds: string[];
  dayChoices?: DaySelection[];
  meals: MealSelection[];
  individualDivisionId?: string;
  teamDivisionId?: string;
  teamPreference: Registration["teamPreference"];
  volunteer?: Registration["volunteer"];
  notes?: string;
  dojoId?: string;
  participation?: ParticipationType;
  /**
   * The exam answers, if any. Absent removes an entry that was there.
   *
   * `exception` reaches this only from the desk schema — the registrant's own
   * edit schema does not have the field, so a self-service edit cannot grant
   * one and cannot silently keep one either: `admitToShinsa` re-decides, and a
   * candidate who still needs an exception and can no longer name one is
   * refused rather than quietly carried forward.
   */
  shinsa?: ShinsaAnswers & { exception?: ShinsaException };
}

/** Everything the pricing and validation below needs, loaded once. */
export interface EditConfig {
  settings: TournamentSettings;
  pricing: { items: PriceItem[] } & Parameters<typeof priceCart>[0]["pricing"];
  divisions: Division[];
}

/**
 * The registrant changing their own registration.
 *
 * Thin on purpose: it validates against the schema that omits what a registrant
 * may not touch, then hands the rest to the shared core with the registrant's
 * policy. Everything about money, auditing and mail is in one place for both
 * paths, because two copies of the top-up rule is how they come to disagree.
 */
export async function updateRegistration(
  registrationId: string,
  input: unknown,
  context: EditContext
): Promise<EditResult> {
  const parsed = registrationEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  return applyRegistrationChange(registrationId, parsed.data, context, {
    requireOpenWindow: true,
  });
}

export async function applyRegistrationChange(
  registrationId: string,
  fields: ChangeFields,
  context: EditContext,
  policy: ChangePolicy
): Promise<EditResult> {
  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const [settings, pricing, divisions] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
  ]);
  if (!settings || !pricing) return fail("Registration is not configured for this year.");

  const snap = await root.collection("registrations").doc(registrationId).get();
  if (!snap.exists) return fail("That registration could not be found.");
  const before = { id: snap.id, ...snap.data() } as Registration;

  if (before.status === "cancelled" || before.status === "withdrawn") {
    return fail(
      policy.requireOpenWindow
        ? "This registration has been withdrawn. Write to the organizers to reinstate it."
        : "This registration has been withdrawn. Reinstate it before changing anything else."
    );
  }

  const now = today();
  const current = activeWindow(settings.registrationWindows, now);
  if (!current && policy.requireOpenWindow) {
    return fail(
      "Registration has closed, so this can no longer be changed here. Write to the organizers."
    );
  }

  // ── Rule 2: what may be added is governed by the window open now ──────────
  //
  // With nothing open, `current` is null and every addition is refused — which
  // is right, because nothing is for sale. An organizer may waive these, and
  // the sentences they waived are recorded verbatim.
  const additions = additionProblems({
    before,
    after: fields,
    current,
    items: pricing.items,
    days: settings.days,
  });
  if (additions.length && !policy.override) {
    return {
      ok: false,
      problems: additions,
      ...(policy.requireOpenWindow ? {} : { overridable: true }),
    };
  }

  /*
   * Checked here, in the shared path, so the registrant's own edit and the
   * organizer's desk cannot disagree about what this event asks for. Both
   * arrive through `applyRegistrationChange`, and putting it in either caller
   * would leave the other able to save an entry the other could not.
   */
  const collect = collectionPolicy(settings);
  const missingFields = collectionProblems(fields, collect);
  if (missingFields.length) return fail(...missingFields);

  const age = resolveAge(settings, fields.ageOptionId);
  if (!age) return fail("That age is not one of the choices offered.");

  // The age answered and the date of birth typed have to agree — `ageMismatch`.
  const disagrees = ageMismatch(age, fields.dateOfBirth, settings.ageCutoffDate);
  if (disagrees) return fail(`This registration needs ${disagrees}.`);

  const minor = isMinorFor(age);
  if (minor && !fields.guardian) {
    return fail("This competitor is under 18, so a parent or guardian's details are required.");
  }

  /**
   * Participation, and what it clears.
   *
   * Absent leaves whatever the registration already said — the registrant's path
   * never sends this field, and an edit to a phone number must not quietly turn
   * a shinpan-only referee back into a competitor.
   */
  const participation = fields.participation ?? participationOf(before);
  const participationIssues = participationProblems(participation, fields.rank);
  if (participationIssues.length) {
    /**
     * Reachable on the registrant's path too, and it needs different words
     * there: somebody marked shinpan-only who corrects their own grade down to
     * 1 Dan has produced a record saying an unqualified referee will judge, and
     * the fix — volunteer-only — is a field they cannot see, let alone set.
     */
    return {
      ok: false,
      problems:
        fields.participation == null
          ? [
              "This registration is recorded as refereeing rather than competing, and that rank cannot referee. Write to the organizers and they will sort it out.",
            ]
          : participationIssues,
    };
  }

  /**
   * Whether they are still in a division, from two facts rather than one.
   *
   * Participation says whether they are competing at all; the tournament day
   * says whether they are in the hall when the divisions run. Taking somebody
   * off Sunday used to leave them enrolled, counted, and sitting in a drawn
   * bracket, reported against a real person.
   */
  const keeps = divisionHold({ participation, dayIds: fields.dayIds, days: settings.days });
  const individualDivisionId = keeps.keepsDivisions ? fields.individualDivisionId : undefined;
  const teamDivisionId = keeps.keepsDivisions ? fields.teamDivisionId : undefined;
  const teamPreference = keeps.keepsDivisions ? fields.teamPreference : "none";

  // ── Rule 1: priced at the window this registration was made in ────────────
  const original = pricingWindow(settings.registrationWindows, before.windowId, now);
  if (!original) return fail("This registration cannot be re-priced. Write to the organizers.");

  // Latitude needs a reason: it is applied only alongside an override. See
  // `ChangePolicy.latitude` and `deskLatitude`.
  const latitude = policy.override ? (policy.latitude ?? {}) : {};

  /**
   * The exam, re-decided on every edit rather than carried over.
   *
   * An edit can move somebody off the day the exam runs on, change the grade
   * they hold, or change what they are testing for — and each of those changes
   * the answer. Trusting the stored entry because it was accepted once is how a
   * candidate ends up on the panel's list for a day they are no longer coming.
   */
  const shinsa = admitToShinsa({
    ...(fields.shinsa ? { answers: fields.shinsa } : {}),
    ...(fields.shinsa?.exception ? { exception: fields.shinsa.exception } : {}),
    ...(settings.shinsa ? { rules: settings.shinsa } : {}),
    days: settings.days,
    dayIds: fields.dayIds,
    currentRank: fields.rank.grade,
    ...(fields.dateOfBirth ? { dateOfBirth: fields.dateOfBirth } : {}),
  });
  if (shinsa.problems.length) return fail(...shinsa.problems);

  const priced = priceCart({
    pricing,
    windows: settings.registrationWindows,
    date: pricingDate(original, now),
    dayIds: fields.dayIds,
    ...(fields.dayChoices ? { dayChoices: fields.dayChoices } : {}),
    meals: fields.meals,
    age,
    rank: fields.rank,
    identity: {
      email: fields.email,
      firstName: fields.firstName,
      lastName: fields.lastName,
    },
    latitude,
    participation,
    competitionDayIds: competitionDayIds(settings.days),
    ...(shinsa.entry
      ? {
          shinsa: {
            testingFor: shinsa.entry.testingFor,
            federationMember: shinsa.entry.federationMember,
          },
        }
      : {}),
  });

  if (!priced.windowId) {
    // Only reachable if the windows were reconfigured under this registration.
    return fail("This registration cannot be re-priced. Write to the organizers.");
  }
  if (priced.rejected.length) {
    /**
     * The refusals the *original* window produced, split by whether anybody may
     * waive them.
     *
     * A waivable gate is availability — this window does not list that day, or
     * its catering had closed, or the meal is for a day they are not attending.
     * Everything else is the app having no figure to charge, and no reason
     * makes that acceptable: it would add a free entry nobody decided to give
     * away. See `deskLatitude` for who may waive which.
     */
    const waivable = priced.rejected.filter((r) => isWaivableGate(r.gate));
    const absolute = priced.rejected.filter((r) => !isWaivableGate(r.gate));
    const hasLatitude = Object.values(policy.latitude ?? {}).some(Boolean);

    // The window clause belongs only on the refusals the window caused. "You
    // are not attending that day" is true of any window and reads as nonsense
    // with "it was not on sale in regular registration" bolted on.
    const fromWindow = (gate: (typeof priced.rejected)[number]["gate"]) =>
      gate === "day-off-sale" || gate === "meals-after-catering";
    const explain = (r: (typeof priced.rejected)[number]) =>
      `${r.label} — ${r.reason}` +
      (!policy.requireOpenWindow && fromWindow(r.gate)
        ? ` It was not on sale in ${original.label.toLowerCase()}, which is what this entry is priced at.`
        : "");

    if (absolute.length || policy.requireOpenWindow) {
      return { ok: false, problems: priced.rejected.map(explain) };
    }
    return {
      ok: false,
      problems: waivable.map(explain),
      // An admin who has not yet given a reason is one reason away; staff are
      // not, and are told so rather than handed a box that will refuse.
      ...(hasLatitude ? { overridable: true } : { needsRole: "admin" as StaffRole }),
    };
  }

  const editDayChoices = resolvedDayChoices(priced.lineItems, pricing.items, fields.dayIds);

  const divisionIds = new Set(divisions.map((d) => d.id));
  for (const id of [individualDivisionId, teamDivisionId]) {
    if (id && !divisionIds.has(id)) return fail("That division is not open for entry.");
  }

  const stamp = new Date().toISOString();

  const after: Registration = {
    ...before,
    firstName: fields.firstName,
    lastName: fields.lastName,
    email: fields.email,
    ...(collect.phone ? { phone: fields.phone } : {}),
    ...(collect.address ? { address: fields.address } : {}),
    ...(fields.gender ? { gender: fields.gender } : {}),
    age,
    ...(fields.dateOfBirth ? { dateOfBirth: fields.dateOfBirth } : {}),
    rank: fields.rank,
    isMinor: minor,
    ...(fields.guardian ? { guardian: fields.guardian } : {}),
    ...(fields.dojoId ? { dojoId: fields.dojoId } : {}),
    dayIds: fields.dayIds,
    ...(editDayChoices.length ? { dayChoices: editDayChoices } : {}),
    meals: fields.meals,
    ...(individualDivisionId ? { individualDivisionId } : {}),
    ...(teamDivisionId ? { teamDivisionId } : {}),
    teamPreference,
    // Absent removes it. The document is `set` wholesale below, so an entry
    // withdrawn on the form is an entry gone rather than one left behind by a
    // merge that could not tell an absence from a reset.
    ...(shinsa.entry ? { shinsa: shinsa.entry } : {}),
    // Written explicitly, including "competing": a Firestore merge cannot tell
    // an absent field from a deliberate reset, and this document is `set`
    // wholesale below — the same reasoning as `saveFeeWaiver`'s `includesMeals`.
    participation,
    ...(fields.volunteer ? { volunteer: fields.volunteer } : {}),
    ...(fields.notes ? { notes: fields.notes } : {}),
    lineItems: priced.lineItems,
    subtotalCents: priced.subtotalCents,
    feeWaived: priced.feeWaived,
    updatedAt: stamp,
  };

  /**
   * **Cleared means deleted, not omitted** — and this is the third field to
   * learn it the hard way.
   *
   * `after` is spread from `before`, so `...(x ? { x } : {})` contributes
   * nothing when `x` is undefined and **the old value survives**. That is not
   * "cleared", it is "kept", and the difference is invisible at the call site
   * because the conditional spread *looks* like a clear.
   *
   * `teamId` has had an explicit delete since `dayChoices` needed one when the
   * half day landed. The two division ids never had one, so a registration
   * marked shinpan-only or volunteer-only kept the divisions that
   * `ParticipationType` documents it as not having — *"carries no divisions
   * and no team … which is why `getDivisionCounts` and the draw can trust the
   * ids they find"*. They could not. Found walking a real event, on a real
   * entry whose seat had just been withdrawn from a drawn bracket while her
   * record still named the division.
   *
   * Harmless while every reader goes through `competingDivisionIds` and its
   * siblings, which return nothing for a non-competitor. Not harmless the
   * moment one reads the id directly and believes the documentation.
   */
  if (!editDayChoices.length) delete after.dayChoices;
  if (!individualDivisionId) delete after.individualDivisionId;
  if (!teamDivisionId) delete after.teamDivisionId;

  // Coming off a team has to actually leave the team, or the team lists a
  // member who no longer says they are on it. `teamId` is a mirror of
  // `teams.members[]`; see `lib/teams.ts`.
  const leavesTeam = Boolean(before.teamId) && (!keeps.keepsTeam || teamDivisionId !== before.teamDivisionId);
  if (leavesTeam) delete after.teamId;

  const config: EditConfig = { settings, pricing, divisions };
  const changes = describeChanges(before, after, config);
  if (!changes.length) {
    return { ok: true, amountDueCents: 0, refundDueCents: 0, changed: false };
  }

  const delta = after.subtotalCents - before.subtotalCents;

  // ── Write ─────────────────────────────────────────────────────────────────
  //
  // The registration is updated whatever the money does, so that rosters,
  // division counts and the dojo portal are right immediately. An unpaid top-up
  // is money owed, tracked as its own cart — it is not a reason to un-confirm
  // somebody who has already paid for most of their entry.
  let topUpCartId: string | undefined;

  try {
    const batch = root.firestore.batch();
    /*
     * Removed, not merely left unset.
     *
     * `after` is spread from `before`, so an event that switches a field off
     * mid-season would otherwise carry every existing address forward for ever:
     * it would survive every later edit precisely *because* nobody was editing
     * it. Deleting the key is what makes turning the setting off reach the
     * entries that already exist, and this is a whole-document `set`, so an
     * absent key is an absent field.
     *
     * `delete` rather than assigning `undefined`, because this repository's
     * rule is to omit rather than to set undefined — `ignoreUndefinedProperties`
     * would in fact strip it, and a rule that only holds while a global setting
     * stays switched on is not one worth relying on.
     */
    if (!collect.phone) delete after.phone;
    if (!collect.address) delete after.address;

    batch.set(root.collection("registrations").doc(registrationId), after);

    if (leavesTeam && before.teamId) {
      await removeFromTeamInBatch(root, before.teamId, registrationId, stamp, batch);
    }

    if (delta > 0) {
      const cartRef = root.collection("carts").doc();
      const topUp: Cart = {
        id: cartRef.id,
        year,
        registrantUid: before.registrantUid,
        registrationIds: [registrationId],
        totalCents: delta,
        status: "awaiting-payment",
        // The link back to what was already paid. Nothing about the original
        // cart is touched — financial records are append-only.
        parentCartId: before.cartId,
        createdAt: stamp,
        updatedAt: stamp,
      };
      batch.set(cartRef, topUp);
      topUpCartId = cartRef.id;
    }

    if (delta < 0) {
      // Recorded as a *request*, with no completion. An organizer makes the
      // refund in PayPal and records it; nothing here moves money.
      const cartRef = root.collection("carts").doc(before.cartId);
      const cartSnap = await cartRef.get();
      const cart = cartSnap.data() as Cart | undefined;
      if (cart?.payment) {
        batch.update(cartRef, {
          "payment.refunds": [
            ...(cart.payment.refunds ?? []),
            {
              amountCents: Math.abs(delta),
              reason: `Registration edited: ${changes.map((c) => c.field).join(", ")}`,
              requestedBy: context.actorEmail,
              requestedAt: stamp,
            },
          ],
          updatedAt: stamp,
        });
      }
    }

    await batch.commit();
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  /**
   * The draw follows, in both directions.
   *
   * Only the *individual* division: in a team division the bracket seat is the
   * team, and one member leaving is why the team fights a member short rather
   * than why the team is scratched. `withdrawSeatsFromDesk` enforces that by
   * matching seats on `registrationId` alone.
   *
   * Rejoining lifts only marks this app made (`source: "desk"`). A seat an
   * organizer marked "did not appear" at the court table is a different fact
   * and stays exactly as they left it — that half of was right.
   */
  let cascade: Awaited<ReturnType<typeof withdrawSeatsFromDesk>> = [];
  let lifted: Awaited<ReturnType<typeof reinstateSeatsFromDesk>> = [];
  let cascadeFailure = "";
  try {
    cascade = await withdrawSeatsFromDesk(
      year,
      registrationId,
      before.individualDivisionId && before.individualDivisionId !== individualDivisionId
        ? [before.individualDivisionId]
        : [],
      {
        reason: keeps.because ?? "No longer entered in this division.",
        byEmail: context.actorEmail,
        at: stamp,
      }
    );
    lifted = await reinstateSeatsFromDesk(
      year,
      registrationId,
      individualDivisionId && individualDivisionId !== before.individualDivisionId
        ? [individualDivisionId]
        : []
    );
  } catch (err) {
    // The registration is already written and that write is right. Reporting
    // the whole save as failed would be a lie an organizer would act on, so the
    // shortfall is recorded instead — and `/admin/brackets` is showing the
    // truth either way, which is that the seat is still in the draw.
    cascadeFailure = `The bracket could not be updated: ${
      err instanceof Error ? err.message : String(err)
    } Mark the seat on Brackets.`;
  }

  const notes = [
    delta > 0 ? `Owes a further ${formatCents(delta)} (cart ${topUpCartId}).` : "",
    delta < 0 ? `Refund of ${formatCents(Math.abs(delta))} requested.` : "",
    // The exception, verbatim, beside exactly what it waived. renders
    // this; December reads it.
    policy.override && additions.length
      ? `Allowed against the closed window — “${policy.override.reason}” — waiving: ${additions.join(" ")}`
      : "",
    // The other half of the same reason: what the *original* window would not
    // have sold, allowed by an admin's latitude and charged at list price.
    policy.override && priced.allowed.length
      ? `Allowed against ${original.label.toLowerCase()} — “${policy.override.reason}” — ${priced.allowed
          .map((a) => `${a.label}: ${a.reason.toLowerCase()}`)
          .join(" ")}`
      : "",
    cascade.length ? describeCascade(cascade) : "",
    lifted.length
      ? lifted
          .map(
            (l) =>
              `${l.divisionName}: seat un-withdrawn` +
              (l.walkoversStanding
                ? `, ${l.walkoversStanding} recorded walkover(s) left standing`
                : "") +
              "."
          )
          .join(" ")
      : "",
    cascadeFailure,
  ]
    .filter(Boolean)
    .join(" ");

  await recordAudit(year, {
    actor: context.actorEmail,
    actorKind: context.actorKind,
    action: "registration.edited",
    target: `registrations/${registrationId}`,
    changes: changes.map((c) => ({ field: c.field, from: c.from, to: c.to })),
    ...(notes ? { note: notes } : {}),
  });

  // Sent whoever made the change — including an organizer. A silent edit to
  // somebody's division is how a competitor turns up on the wrong court.
  await sendMail({
    to: after.email,
    content: registrationEdited({
      year,
      participantName: `${after.firstName} ${after.lastName}`.trim(),
      changes,
      ...(delta > 0 ? { amountDueCents: delta } : {}),
      ...(topUpCartId ? { payUrl: await absoluteUrl(`/register/checkout/${topUpCartId}`) } : {}),
      ...(delta < 0 ? { refundDueCents: Math.abs(delta) } : {}),
      manageUrl: await absoluteUrl("/register/manage"),
      contactEmail: settings.contactEmail,
    }),
    flow: "registration-edited",
    relatedDoc: `registrations/${registrationId}`,
    ...(process.env.ADMIN_EMAIL ? { bcc: process.env.ADMIN_EMAIL } : {}),
    year,
  });

  return {
    ok: true,
    ...(topUpCartId ? { topUpCartId } : {}),
    amountDueCents: Math.max(0, delta),
    refundDueCents: Math.max(0, -delta),
    changed: true,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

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

function mealKey(meal: MealSelection): string {
  return `${meal.priceItemId}:${meal.optionId ?? ""}`;
}

export interface FieldChange {
  field: string;
  from: string;
  to: string;
}

/**
 * The diff, in the words the registrant will read.
 *
 * Field *labels*, not paths, and resolved *values*, not ids — "Division:
 * Men's 3 Dan → Men's 4 Dan and above", never "individualDivisionId:
 * mens-3-dan → mens-4-dan-and-above". This goes into an email that exists to
 * let somebody notice a change they did not expect, and an id they have never
 * seen cannot do that job. changelog renders exactly these pairs.
 */
export function describeChanges(
  before: Registration,
  after: Registration,
  config: EditConfig
): FieldChange[] {
  /**
   * The day, or **what was bought for it** where the day sells more than one.
   *
   * Not cosmetic. Moving from a full Saturday to the afternoon changes nothing
   * but `dayChoices` — so without this the diff comes back empty, the edit
   * short-circuits as "no change", and a $25 refund never happens. It is also
   * the line that makes the refund explicable in the email.
   */
  const dayLabel = (id: string, r: Registration) => {
    const base = config.settings.days.find((d) => d.id === id)?.label.split("—")[0].trim() ?? id;
    const options = dayItemsFor(config.pricing.items, id);
    if (options.length < 2) return base;
    const chosen = r.dayChoices?.find((c) => c.dayId === id)?.priceItemId;
    return (options.find((i) => i.id === chosen) ?? options[0]).label;
  };
  const divisionLabel = (id?: string) =>
    id ? (config.divisions.find((d) => d.id === id)?.name ?? id) : "none";
  const mealLabel = (meal: MealSelection) => {
    const item = config.pricing.items.find((i) => i.id === meal.priceItemId);
    const option = item?.options?.find((o) => o.id === meal.optionId);
    const name = item?.label ?? meal.priceItemId;
    return [option ? `${name} (${option.label})` : name, meal.quantity > 1 ? `×${meal.quantity}` : ""]
      .filter(Boolean)
      .join(" ");
  };
  const rankLabel = (r: Registration["rank"]) =>
    [r.title, RANK_LABEL[r.grade]].filter(Boolean).join(" ");
  // Absent where the event does not ask for one, so the diff reports the field
  // as "none" on both sides and `compare` drops it rather than reporting a
  // change from nothing to nothing.
  const addressLabel = (a: Registration["address"] | undefined) =>
    a ? [a.street1, a.street2, a.city, a.state, a.postalCode, a.country].filter(Boolean).join(", ") : "";

  const changes: FieldChange[] = [];
  const compare = (field: string, from: string, to: string) => {
    if (from !== to) changes.push({ field, from: from || "none", to: to || "none" });
  };

  compare("Name", `${before.firstName} ${before.lastName}`.trim(), `${after.firstName} ${after.lastName}`.trim());
  compare("Email", before.email, after.email);
  compare("Phone", before.phone ?? "", after.phone ?? "");
  compare("Address", addressLabel(before.address), addressLabel(after.address));
  compare("Age", before.age.label, after.age.label);
  compare("Rank", rankLabel(before.rank), rankLabel(after.rank));
  compare("Gender", before.gender ?? "not answered", after.gender ?? "not answered");

  // Only an organizer can move somebody between dojos, and it changes whose
  // roster they appear on — so it belongs in the diff the registrant reads.
  compare("Dojo", before.dojoId, after.dojoId);

  // Sorted, so a reordered list is not reported as a change.
  compare(
    "Days",
    [...before.dayIds].sort().map((d) => dayLabel(d, before)).join(", "),
    [...after.dayIds].sort().map((d) => dayLabel(d, after)).join(", ")
  );
  compare(
    "Meals",
    [...before.meals].sort((a, b) => mealKey(a).localeCompare(mealKey(b))).map(mealLabel).join(", "),
    [...after.meals].sort((a, b) => mealKey(a).localeCompare(mealKey(b))).map(mealLabel).join(", ")
  );

  compare(
    "Taking part as",
    PARTICIPATION_LABEL[participationOf(before)],
    PARTICIPATION_LABEL[participationOf(after)]
  );

  compare(
    "Individual division",
    divisionLabel(before.individualDivisionId),
    divisionLabel(after.individualDivisionId)
  );
  compare("Team division", divisionLabel(before.teamDivisionId), divisionLabel(after.teamDivisionId));
  compare("Team", before.teamPreference, after.teamPreference);

  compare(
    "Guardian",
    before.guardian ? `${before.guardian.firstName} ${before.guardian.lastName}` : "none",
    after.guardian ? `${after.guardian.firstName} ${after.guardian.lastName}` : "none"
  );
  compare("Notes", before.notes ?? "", after.notes ?? "");

  // Last, because it is the consequence of the others rather than a field
  // anybody edited — but it is the line people look for.
  compare("Total", formatCents(before.subtotalCents), formatCents(after.subtotalCents));

  return changes;
}
