import "server-only";

import { getTournamentYear, tournamentRef } from "@/lib/config";
import { diff, recordAudit } from "@/lib/audit";
import { today } from "@/lib/dates";
import { isMinor as isMinorFor } from "@/lib/eligibility";
import { emailKey } from "@/lib/names";
import { competitionDayIds } from "@/lib/participation";
import { priceCart } from "@/lib/pricing";
import { buildRegistration, resolveAge } from "@/lib/registration-build";
import { cartMovesWith, doorTakenBy, selectClaimable } from "@/lib/registration-claim";
import { pricingDate } from "@/lib/registration-changes";
import { activeWindow } from "@/lib/registration-window";
import { collectionPolicy, collectionProblems, omitUncollected } from "@/lib/collection-policy";
import { cartSubmissionSchema, problems, quoteSubmissionSchema } from "@/lib/schemas";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { WAIVER_TEXT, WAIVER_VERSION } from "@/lib/waiver";
import type {
  Cart,
  LineItem,
  Registration,
  RegistrationWindowId,
  WaiverReason,
} from "@/types";

/**
 * Turning answers into priced registrations.
 *
 * The one rule that shapes this whole file: **the client sends answers, the
 * server draws conclusions.** The browser posts a day list, an age option id
 * and a meal choice. It never posts a price, a subtotal, a youth rate or a fee
 * waiver, and it is not asked to. Every one of those is recomputed here from
 * the configuration as it stands at this instant.
 *
 * That is not mainly about fraud. It is about staleness: a checkout tab left
 * open across the late-registration deadline would otherwise pay yesterday's
 * price, and a price list corrected at 9pm would otherwise still be selling
 * the old figure to whoever had the form open.
 */

export type CreateResult =
  | { ok: true; cartId: string; totalCents: number; registrationIds: string[] }
  | { ok: false; problems: string[] };

const fail = (...messages: string[]): CreateResult => ({ ok: false, problems: messages });

// ─────────────────────────────────────────────────────────────────────────────
// Quoting
// ─────────────────────────────────────────────────────────────────────────────

export interface QuotedParticipant {
  /** Whatever name has been typed so far, for labelling the block. */
  name: string;
  lineItems: LineItem[];
  subtotalCents: number;
  feeWaived: boolean;
  waiver: WaiverReason;
  rejected: { label: string; reason: string }[];
}

export type Quote =
  | {
      ok: true;
      windowId: RegistrationWindowId;
      windowLabel: string;
      mealsEnabled: boolean;
      participants: QuotedParticipant[];
      totalCents: number;
    }
  | { ok: false; problems: string[] };

/**
 * What this cart would cost, without creating anything.
 *
 * The review step's numbers come from here rather than from a copy of the
 * pricing rules in the browser, and that is the whole point: `priceCart` is the
 * only place a total is computed, so the figure somebody agrees to and the
 * figure they are charged are produced by the same call. A client-side
 * approximation would drift the first time a bundle rule or a youth cutoff
 * changed, and it would drift silently.
 *
 * Reads configuration but writes nothing, so it is safe to call on every edit.
 */
export async function quoteRegistrationCart(
  input: unknown,
  /**
   * Price as if this named window were open — dry run.
   *
   * **Only ever passed by a caller that has checked the session is staff.**
   * This function does not check, for the same reason it never has: the guard
   * lives in `app/register/actions.ts` where every entry to this file is
   * guarded, and putting a second one here would be two answers to who may do
   * it. Absent for every registrant, which is everybody.
   *
   * A *named window*, never a date. settled that for the desk and
   * the reason carries over unchanged: a window is one of three things an
   * organizer can point at, whereas a free-text date is a way to produce an
   * arbitrary price. `pricingDate` then puts the clock inside that window,
   * clamping to its close when today is outside it.
   *
   * This is a **read**. `createRegistrationCart` takes no such argument and
   * must never take one — a cart priced against a window that is not open is a
   * registration sold at a price nobody was offering. `verify:rehearsal`
   * asserts the two stay different.
   */
  asWindowId?: string
): Promise<Quote> {
  const parsed = quoteSubmissionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const [settings, pricing] = await Promise.all([getSettings(year), getPricing(year)]);

  if (!settings) return { ok: false, problems: ["Registration is not configured for this year yet."] };
  if (!pricing) return { ok: false, problems: ["There is no price list yet, so nothing can be totalled."] };

  const named = asWindowId
    ? settings.registrationWindows.find((w) => w.id === asWindowId)
    : undefined;
  if (asWindowId && !named) {
    return { ok: false, problems: ["That is not one of the registration windows."] };
  }

  const window = named ?? activeWindow(settings.registrationWindows, today());
  if (!window) return { ok: false, problems: ["Registration is not open at the moment."] };

  // Inside the named window rather than today, or today when nothing was named
  // — `pricingDate` returns today when it already falls in the window, so an
  // ordinary quote is unchanged to the day.
  const date = pricingDate(window, today());

  const participants: QuotedParticipant[] = parsed.data.map((person) => {
    const age = resolveAge(settings, person.ageOptionId);

    const priced = priceCart({
      pricing,
      windows: settings.registrationWindows,
      date,
      dayIds: person.dayIds,
      ...(person.dayChoices ? { dayChoices: person.dayChoices } : {}),
      meals: person.meals,
      ...(age ? { age } : {}),
      rank: person.rank,
      identity: {
        email: person.email,
        firstName: person.firstName,
        lastName: person.lastName,
      },
      ...(person.participation ? { participation: person.participation } : {}),
      // The exam fee, so the review step totals what checkout will charge. It
      // is priced from what was answered rather than from what will be
      // admitted — see `quoteParticipantSchema.shinsa`.
      ...(person.shinsa ? { shinsa: person.shinsa } : {}),
      competitionDayIds: competitionDayIds(settings.days),
    });

    return {
      name: `${person.firstName} ${person.lastName}`.trim(),
      lineItems: priced.lineItems,
      subtotalCents: priced.subtotalCents,
      feeWaived: priced.feeWaived,
      waiver: priced.waiver,
      rejected: priced.rejected,
    };
  });

  return {
    ok: true,
    windowId: window.id,
    windowLabel: window.label,
    mealsEnabled: window.mealsEnabled,
    participants,
    totalCents: participants.reduce((sum, p) => sum + p.subtotalCents, 0),
  };
}

export interface SubmissionContext {
  /** The signed-in registrant. Their verified email attributes the waiver. */
  registrantUid: string;
  registrantEmail: string;
  ipAddress: string;
  userAgent: string;
}

/**
 * Create a cart and its registrations, priced and ready to pay for.
 *
 * Everything is written in one batch. A cart that exists without its
 * registrations, or registrations with no cart to pay for them, is a support
 * ticket that cannot be resolved from the data.
 */
export async function createRegistrationCart(
  input: unknown,
  context: SubmissionContext
): Promise<CreateResult> {
  const parsed = cartSubmissionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const [settings, pricing, divisions] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
  ]);

  if (!settings) return fail("Registration is not configured for this year yet.");
  if (!pricing) return fail("There is no price list yet, so nothing can be totalled.");

  // The date the server believes it is, not one the client offered. This is
  // what decides which registration window applies.
  const date = today();

  const root = tournamentRef(year);
  const cartRef = root.collection("carts").doc();
  const now = new Date().toISOString();

  const registrations: Registration[] = [];

  /*
   * What this event actually asks for. Read once, outside the loop, because it
   * is a property of the event and not of the person — and because a policy
   * that could differ between two participants in one cart would be a cart
   * priced under two sets of rules.
   */
  const collect = collectionPolicy(settings);

  for (const person of parsed.data) {
    const where = `${person.firstName} ${person.lastName}`.trim() || "this participant";

    // The schema calls both fields optional because their requiredness depends
    // on configuration it cannot see. This is where the configuration is seen.
    const missing = collectionProblems(person, collect);
    if (missing.length) {
      return fail(...missing.map((m) => `${where}: ${m.toLowerCase()}`));
    }

    // Checked here rather than in `buildRegistration`, because it is a rule
    // about *this* path: a minor signing their own waiver is the public form's
    // problem to refuse. A dojo-entered minor has no signature yet at all.
    const age = resolveAge(settings, person.ageOptionId);
    if (age && isMinorFor(age) && !person.waiver.signedByGuardian) {
      return fail(`${where} is under 18, so a parent or guardian has to sign.`);
    }

    // Dropped on the way in, not merely left unvalidated. Refusing to *require*
    // an address achieves nothing if a browser that still posts one has it
    // written to the database anyway.
    const built = buildRegistration(omitUncollected(person, collect), {
      year,
      settings,
      pricing,
      divisions,
      date,
      now,
      cartId: cartRef.id,
      registrationId: root.collection("registrations").doc().id,
      registrantUid: context.registrantUid,
      waiver: {
        version: WAIVER_VERSION,
        // The snapshot is the point. Editing the wording next year must not
        // silently rewrite what this person agreed to.
        textSnapshot: WAIVER_TEXT,
        consentToElectronicRecords: person.waiver.consentToElectronicRecords,
        intentToSign: person.waiver.intentToSign,
        signedName: person.waiver.signedName.trim(),
        signedByGuardian: person.waiver.signedByGuardian,
        ...(person.waiver.guardianName?.trim()
          ? { guardianName: person.waiver.guardianName.trim() }
          : {}),
        signedDate: date,
        signedAt: now,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
      },
    });

    if (!built.ok) return fail(...built.problems);
    registrations.push(built.registration);
  }

  const totalCents = registrations.reduce((sum, r) => sum + r.subtotalCents, 0);

  /**
   * A cart that costs nothing is already settled.
   *
   * Waived sensei are the common case, and sending them to PayPal to approve
   * a payment of $0.00 would fail — Orders v2 rejects a zero amount — and
   * would look to them like a broken registration rather than a courtesy.
   */
  const free = totalCents === 0;

  const cart: Cart = {
    id: cartRef.id,
    year,
    registrantUid: context.registrantUid,
    registrationIds: registrations.map((r) => r.id),
    totalCents,
    status: free ? "paid" : "awaiting-payment",
    ...(free
      ? {
          payment: {
            provider: "manual",
            amountCents: 0,
            currency: "USD",
            manualMethod: "comped",
            capturedAt: now,
            recordedBy: "system",
            refunds: [],
          },
        }
      : {}),
    createdAt: now,
    updatedAt: now,
  };

  try {
    const batch = root.firestore.batch();
    batch.set(cartRef, cart);
    for (const registration of registrations) {
      batch.set(root.collection("registrations").doc(registration.id), {
        ...registration,
        ...(free ? { status: "confirmed", confirmedAt: now } : {}),
      });
    }
    await batch.commit();
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: context.registrantEmail,
    actorKind: "registrant",
    action: free ? "registration.created.comped" : "registration.created",
    target: `carts/${cartRef.id}`,
    note: `${registrations.length} registration(s), ${totalCents} cents.`,
  });

  return {
    ok: true,
    cartId: cartRef.id,
    totalCents,
    registrationIds: registrations.map((r) => r.id),
  };
}

/** A cart with its registrations, for the confirmation page and the receipt. */
export async function getCartWithRegistrations(
  year: string,
  cartId: string
): Promise<{ cart: Cart; registrations: Registration[] } | null> {
  try {
    const root = tournamentRef(year);
    const cartSnap = await root.collection("carts").doc(cartId).get();
    if (!cartSnap.exists) return null;

    const cart = { id: cartSnap.id, ...cartSnap.data() } as Cart;
    if (!cart.registrationIds?.length) return { cart, registrations: [] };

    const snaps = await root.firestore.getAll(
      ...cart.registrationIds.map((id) => root.collection("registrations").doc(id))
    );

    return {
      cart,
      registrations: snaps
        .filter((s) => s.exists)
        .map((s) => ({ id: s.id, ...s.data() }) as Registration),
    };
  } catch {
    return null;
  }
}

/**
 * Mark a cart paid and confirm everything in it.
 *
 * Idempotent on purpose: the inline capture and the webhook both call it, and
 * whichever arrives second must not double-confirm, double-email or overwrite
 * the capture id recorded by the first.
 */
export async function markCartPaid(
  year: string,
  cartId: string,
  payment: {
    orderId: string;
    captureId?: string;
    amountCents: number;
    /** What PayPal kept, as PayPal reported it. Never estimated here. */
    feeCents?: number;
    payerEmail?: string;
  }
): Promise<{ alreadyPaid: boolean; cart: Cart; registrations: Registration[] } | null> {
  const root = tournamentRef(year);
  const loaded = await getCartWithRegistrations(year, cartId);
  if (!loaded) return null;

  if (loaded.cart.status === "paid") {
    return { alreadyPaid: true, ...loaded };
  }

  const now = new Date().toISOString();
  const batch = root.firestore.batch();

  batch.set(
    root.collection("carts").doc(cartId),
    {
      status: "paid",
      payment: {
        provider: "paypal",
        orderId: payment.orderId,
        ...(payment.captureId ? { captureId: payment.captureId } : {}),
        amountCents: payment.amountCents,
        // Recorded only when PayPal actually said. An absent fee is unknown,
        // not zero, and `takings()` falls back to the configured estimate —
        // which must never silently overwrite a real figure.
        ...(payment.feeCents != null
          ? { feeCents: payment.feeCents, feeEstimated: false }
          : {}),
        currency: "USD",
        capturedAt: now,
        ...(payment.payerEmail ? { payerEmail: payment.payerEmail } : {}),
        refunds: [],
      },
      updatedAt: now,
    },
    { merge: true }
  );

  for (const registration of loaded.registrations) {
    batch.update(root.collection("registrations").doc(registration.id), {
      status: "confirmed",
      confirmedAt: now,
      updatedAt: now,
    });
  }

  await batch.commit();

  await recordAudit(year, {
    actor: payment.payerEmail ?? "paypal",
    actorKind: "system",
    action: "payment.captured",
    target: `carts/${cartId}`,
    note: `${payment.amountCents} cents, order ${payment.orderId}.`,
  });

  const after = await getCartWithRegistrations(year, cartId);
  return after ? { alreadyPaid: false, ...after } : null;
}

/**
 * Every registration this person submitted, newest first.
 *
 * Keyed on `registrantUid` rather than on an email, because the email on a
 * registration is the *participant's* — for a minor, their guardian's — and a
 * parent who registered three children is one registrant with three
 * registrations that may carry three different addresses.
 */
export async function getRegistrantRegistrations(
  year: string,
  registrantUid: string
): Promise<Registration[]> {
  try {
    const snap = await tournamentRef(year)
      .collection("registrations")
      .where("registrantUid", "==", registrantUid)
      .get();
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Registration)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

/**
 * Every registration for the year, with the carts that paid for them.
 *
 * Two whole-collection reads rather than a join per row: ~250 registrations and
 * ~150 carts is a couple of hundred kilobytes, and the alternative is 250
 * sequential document gets to render one table. Filtering and sorting happen in
 * the browser for the same reason — at this size, a query per keystroke would
 * be slower and far more code than holding the list.
 *
 * Deliberately unfiltered by status: an organizer looking for somebody who
 * withdrew needs to find them, and a cancelled registration is still a record
 * of what happened.
 */
export async function getAllRegistrations(
  year: string
): Promise<{ registrations: Registration[]; carts: Map<string, Cart> }> {
  try {
    const root = tournamentRef(year);
    const [registrationSnap, cartSnap] = await Promise.all([
      root.collection("registrations").get(),
      root.collection("carts").get(),
    ]);

    return {
      registrations: registrationSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as Registration)
        .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName)),
      carts: new Map(cartSnap.docs.map((d) => [d.id, { id: d.id, ...d.data() } as Cart])),
    };
  } catch {
    return { registrations: [], carts: new Map() };
  }
}

/** One registration, with the cart that paid for it. Ownership is the caller's job. */
export async function getRegistration(
  year: string,
  registrationId: string
): Promise<Registration | null> {
  try {
    const snap = await tournamentRef(year).collection("registrations").doc(registrationId).get();
    return snap.exists ? ({ id: snap.id, ...snap.data() } as Registration) : null;
  } catch {
    return null;
  }
}

/** Carts this registrant owns. Ownership is checked, never assumed. */
export async function getRegistrantCarts(year: string, registrantUid: string): Promise<Cart[]> {
  try {
    const snap = await tournamentRef(year)
      .collection("carts")
      .where("registrantUid", "==", registrantUid)
      .get();
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Cart)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

/**
 * Anybody already on file who might be this person.
 *
 * Two equality queries rather than the whole collection: `getAllRegistrations`
 * reads ~250 documents to render a table once, and this runs every time an
 * organizer prices a walk-up. Both fields are single-field indexed
 * automatically, so no index has to be deployed for it.
 *
 * The email query is the load-bearing one — the only match that stops anybody
 * needs the address to agree — and addresses are stored lowercased on every
 * path that writes one. The surname query is matched **as typed**, so a
 * differently-cased surname loses the weaker "same name, different address"
 * warning and nothing else. See `findDuplicates` for what is done with them.
 */
export async function findSimilarRegistrations(
  year: string,
  person: { lastName: string; email: string }
): Promise<Registration[]> {
  const email = person.email.trim().toLowerCase();
  const lastName = person.lastName.trim();
  if (!email && !lastName) return [];

  try {
    const collection = tournamentRef(year).collection("registrations");
    const [byEmail, byName] = await Promise.all([
      email ? collection.where("email", "==", email).get() : null,
      lastName ? collection.where("lastName", "==", lastName).get() : null,
    ]);

    const found = new Map<string, Registration>();
    for (const snap of [byEmail, byName]) {
      for (const doc of snap?.docs ?? []) {
        found.set(doc.id, { id: doc.id, ...doc.data() } as Registration);
      }
    }
    return [...found.values()];
  } catch {
    // A duplicate check that cannot run must never stop an entry being taken.
    // The desk is the place where somebody is standing there waiting.
    return [];
  }
}

/**
 * Give a signed-in registrant the door entries that are about them.
 *
 * The rules and the reasoning are in `lib/registration-claim.ts`;
 * this is the write. Called from the session route on every registrant sign-in,
 * which is what makes it idempotent in practice as well as in principle — the
 * second run finds nothing, because a claimed entry no longer carries the
 * `door:` prefix it is selected by.
 *
 * The cart moves with the registrations, or the receipt they were just given
 * ownership of would refuse to open for them — see `cartMovesWith`.
 *
 * Never throws. This runs inside authentication, and a failed claim must cost
 * somebody a page they cannot see yet, never the ability to sign in at all.
 */
export async function claimUnclaimedRegistrations(
  year: string,
  registrant: { uid: string; email: string }
): Promise<{ claimed: string[] }> {
  const email = emailKey(registrant.email);
  if (!email || !registrant.uid) return { claimed: [] };

  try {
    const root = tournamentRef(year);
    const collection = root.collection("registrations");

    // Both addresses an unclaimed entry can carry, per `claimableBy`. Equality
    // queries on a top-level and a nested field; neither needs an index.
    const [byEmail, byGuardian] = await Promise.all([
      collection.where("email", "==", email).get(),
      collection.where("guardian.email", "==", email).get(),
    ]);

    const candidates = new Map<string, Registration>();
    for (const doc of [...byEmail.docs, ...byGuardian.docs]) {
      candidates.set(doc.id, { id: doc.id, ...doc.data() } as Registration);
    }

    const claimable = selectClaimable(
      email,
      [...candidates.values()].map((r) => ({
        id: r.id,
        registrantUid: r.registrantUid,
        email: r.email,
        ...(r.guardian?.email ? { guardianEmail: r.guardian.email } : {}),
        cartId: r.cartId,
      }))
    );
    if (!claimable.length) return { claimed: [] };

    const claimedIds = claimable.map((c) => c.id);
    const now = new Date().toISOString();
    const batch = root.firestore.batch();

    for (const id of claimedIds) {
      batch.update(collection.doc(id), { registrantUid: registrant.uid, updatedAt: now });
    }

    // One read per distinct cart, and a door cart is one registration — so this
    // is one read in every real case. The guard is for the shape, not the count.
    const cartIds = [...new Set(claimable.map((c) => c.cartId).filter(Boolean))] as string[];
    const carts = await Promise.all(cartIds.map((id) => root.collection("carts").doc(id).get()));
    for (const snap of carts) {
      if (!snap.exists) continue;
      const cart = snap.data() as Cart;
      if (!cartMovesWith(cart, claimedIds)) continue;
      batch.update(snap.ref, { registrantUid: registrant.uid, updatedAt: now });
    }

    await batch.commit();

    for (const candidate of claimable) {
      await recordAudit(year, {
        actor: email,
        actorKind: "registrant",
        action: "registration.claimed",
        target: `registrations/${candidate.id}`,
        changes: diff(
          { registrantUid: candidate.registrantUid },
          { registrantUid: registrant.uid }
        ),
        note:
          `Claimed by ${email} on sign-in. Taken at the door by ` +
          `${doorTakenBy(candidate.registrantUid) ?? "an organizer"}; ` +
          `they can now change it themselves while a window is open.`,
      });
    }

    return { claimed: claimedIds };
  } catch (err) {
    console.error("[claim] claiming door registrations failed:", err);
    return { claimed: [] };
  }
}
