/**
 * A dojo entering its own members.
 *
 * The decisions are pure and live in `lib/dojo-entry.ts`; the rules that turn
 * one person's answers into one priced registration are `buildRegistration` in
 * `lib/registration-build.ts`, shared with the public form. What is here is
 * everything that needs a request or the database: the guard, the settings, the
 * batch, the audit entry and the mail.
 */

import { recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { today } from "@/lib/dates";
import { actorLabel } from "@/lib/dojo-access";
import {
  batchProblems,
  dojoEntryUid,
  dojoEntryWaiver,
  MAX_DOJO_ENTRY_BATCH,
} from "@/lib/dojo-entry";
import { requireDojo, requireDojoWrite, type PortalResult } from "@/lib/dojo-portal-guard";
import { isMinor as isMinorFor } from "@/lib/eligibility";
import { buildRegistration, resolveAge } from "@/lib/registration-build";
import { sendCartConfirmation, sendWaiverRequests } from "@/lib/registration-mail";
import { activeWindow } from "@/lib/registration-window";
import { collectionPolicy, collectionProblems, omitUncollected } from "@/lib/collection-policy";
import { dojoEntrySchema, problems } from "@/lib/schemas";
import { getDivisions, getPricing, getSettings } from "@/lib/tournament";
import { WAIVER_TEXT, WAIVER_VERSION } from "@/lib/waiver";
import type { Cart, Dojo, DojoEntryWaiver, Registration, WaiverRecord } from "@/types";

/** What the screen needs to know before it lets a rep type anything. */
export interface DojoEntryContext {
  /** Whether this event has opened dojo entry at all. */
  allowed: boolean;
  /** How the signature is captured — the event's policy, not the rep's. */
  waiverMode: DojoEntryWaiver;
  /** The window that would price a batch submitted now, if one is open. */
  windowLabel: string | null;
  /** Days that window will sell, so the screen cannot offer one it will not. */
  allowedDayIds: string[];
  mealsEnabled: boolean;
  maxPerBatch: number;
  /** Everything wrong before a single person has been typed in. */
  problems: string[];
}

/**
 * What the Enter-people screen may offer, decided server-side.
 *
 * A read, and it goes through `requireDojo` rather than `requireDojoWrite`: an
 * organizer previewing a dojo's portal should see the screen and what it would
 * do, and be refused at the submit. Hiding it from them would mean the one
 * person who can answer "why can't my rep enter anybody?" cannot see the
 * answer.
 */
export async function getDojoEntryContext(): Promise<PortalResult<DojoEntryContext>> {
  const guard = await requireDojo();
  if (!guard.ok) return guard;

  const { year } = guard.value;
  const settings = await getSettings(year);
  if (!settings) {
    return { ok: false, error: "This year is not set up yet, so nothing can be entered." };
  }

  const window = activeWindow(settings.registrationWindows, today());
  const waiverMode = dojoEntryWaiver(settings.dojoEntryWaiver);

  return {
    ok: true,
    value: {
      allowed: true,
      waiverMode,
      windowLabel: window?.label ?? null,
      allowedDayIds: window?.allowedDayIds ?? [],
      mealsEnabled: window?.mealsEnabled ?? false,
      maxPerBatch: MAX_DOJO_ENTRY_BATCH,
      problems: batchProblems({
        mode: settings.registrationMode,
        waiverMode: settings.dojoEntryWaiver,
        windowOpen: Boolean(window),
        ...(guard.value.readOnly ? { readOnly: true } : {}),
        // Not a real batch yet. The count check is the submit's, and reporting
        // "add at least one person" on a screen nobody has typed into is
        // scolding somebody for not having started.
        count: 1,
      }),
    },
  };
}

export interface DojoEntryResult {
  cartId: string;
  totalCents: number;
  registrationIds: string[];
  /** How many are waiting for the person to sign. Zero on a paper event. */
  unsignedCount: number;
  /** How many waiver requests actually went out — routinely zero. */
  waiverRequestsSent: number;
}

/**
 * Enter a batch of members, priced and ready to pay for.
 *
 * ## What this does not take from the browser
 *
 * The dojo, any price, any total, any window, and — on an electronic event —
 * any signature. The dojo comes from the session, exactly as every other write
 * in this directory does; the money comes from `buildRegistration`, which is
 * the same call the public form makes; the window is whichever one is genuinely
 * open on the server's own date.
 *
 * ## The waiver, and the one attack worth naming
 *
 * `dojoEntryWaiver` is the **event's** setting, read here and never sent. A
 * batch that carries `paperWaiver` on an electronic event is refused rather
 * than ignored, because ignoring it would create the entries unsigned and tell
 * the rep nothing — and refusing it is what stops a rep choosing the mode by
 * posting. The mirror case, a paper event with no `paperWaiver`, is refused
 * too: on that event the signed form is the thing being indexed, and an entry
 * with no name transcribed indexes nothing.
 *
 * ## One batch, one cart
 *
 * Written in a single commit, for the reason `createRegistrationCart` gives: a
 * cart without its registrations, or registrations with no cart to pay for
 * them, is a support ticket that cannot be resolved from the data. A second
 * batch is a second cart and never an edit of the first — carts are
 * append-only, and a club adding three more people next week owes three more
 * people's money rather than a rewritten total.
 */
export async function createDojoEntry(input: unknown): Promise<PortalResult<DojoEntryResult>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;

  const [settings, pricing, divisions] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getDivisions(year),
  ]);
  if (!settings) return { ok: false, error: "Registration is not configured for this year yet." };
  if (!pricing) return { ok: false, error: "There is no price list yet, so nothing can be totalled." };

  const parsed = dojoEntrySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: problems(parsed.error).join(" ") };
  const people = parsed.data;

  // The date the server believes it is, never one the client offered. This is
  // what decides which window applies, and therefore what everything costs.
  const date = today();
  const window = activeWindow(settings.registrationWindows, date);

  /*
   * A rep is held to exactly what a registrant would be. Not more — nagging a
   * club secretary for thirty addresses this event stopped collecting is the
   * fastest way to have them typed in wrong — and not less, because a roster
   * entered by a club and one entered by a person have to produce the same
   * record.
   */
  const collect = collectionPolicy(settings);
  for (const person of people) {
    const missing = collectionProblems(person, collect);
    if (missing.length) {
      const who = `${person.firstName} ${person.lastName}`.trim() || "one of these entries";
      return { ok: false, error: `${who}: ${missing.join(" ").toLowerCase()}` };
    }
  }

  const structural = batchProblems({
    mode: settings.registrationMode,
    waiverMode: settings.dojoEntryWaiver,
    windowOpen: Boolean(window),
    count: people.length,
  });
  if (structural.length) return { ok: false, error: structural.join(" ") };

  const waiverMode = dojoEntryWaiver(settings.dojoEntryWaiver);
  const wantsPaper = waiverMode === "paper";
  const carriesPaper = people.filter((p) => p.paperWaiver);

  if (!wantsPaper && carriesPaper.length) {
    return {
      ok: false,
      error:
        "This event has everybody sign for themselves, so a paper waiver cannot be recorded here. Submit without one and each person will be emailed a link to sign.",
    };
  }
  if (wantsPaper && carriesPaper.length !== people.length) {
    return {
      ok: false,
      error:
        "This event collects signed paper waivers. Every person needs the name as written on their form before the batch can be submitted.",
    };
  }

  const snap = await tournamentRef(year).collection("dojos").doc(dojoId).get();
  if (!snap.exists) return { ok: false, error: "That dojo is no longer on file." };
  const dojo = { id: snap.id, ...snap.data() } as Dojo;

  const root = tournamentRef(year);
  const cartRef = root.collection("carts").doc();
  const now = new Date().toISOString();
  const registrations: Registration[] = [];

  for (const person of people) {
    const where = `${person.firstName} ${person.lastName}`.trim() || "this participant";

    /**
     * A paper waiver, transcribed — the index to a piece of paper.
     *
     * Identical in every field to what the door desk writes, and deliberately
     * so: it is the same act. `consentToElectronicRecords` is false and there
     * is no IP or user agent, because none of those things happened. What
     * differs is only `recordedBy`, which names the rep rather than an
     * organizer, so a signature transcribed by a club is never mistaken for one
     * an organizer took in hand.
     */
    let waiver: WaiverRecord | undefined;
    if (person.paperWaiver) {
      const age = resolveAge(settings, person.ageOptionId);
      if (age && isMinorFor(age) && !person.paperWaiver.signedByGuardian) {
        return {
          ok: false,
          error: `${where} is under 18, so a parent or guardian has to have signed the form.`,
        };
      }
      waiver = {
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
        signedDate: date,
        signedAt: now,
        recordedBy: actorLabel(contactName, email),
      };
    }

    const built = buildRegistration(
      {
        ...omitUncollected(person, collect),
        // Stamped from the session. The rep chose the people; they do not get
        // to choose whose club those people are entered under.
        dojoId,
      },
      {
        year,
        settings,
        pricing,
        divisions,
        date,
        now,
        cartId: cartRef.id,
        registrationId: root.collection("registrations").doc().id,
        // Records the club and matches no signed-in user by design — see
        // `dojoEntryUid`. The person it is about claims it by signing in.
        registrantUid: dojoEntryUid(dojoId),
        ...(waiver
          ? { waiver }
          : { waiverRequest: { requestedAt: now, requestedBy: email } }),
      }
    );

    if (!built.ok) return { ok: false, error: built.problems.join(" ") };
    registrations.push(built.registration);
  }

  const totalCents = registrations.reduce((sum, r) => sum + r.subtotalCents, 0);

  /**
   * A batch that costs nothing is already settled — the same rule the public
   * form applies, and for the same reason: PayPal's Orders v2 rejects a zero
   * amount, so sending a club of waived sensei to a payment page would look to
   * them like a broken registration rather than a courtesy.
   */
  const free = totalCents === 0;

  const cart: Cart = {
    id: cartRef.id,
    year,
    registrantUid: dojoEntryUid(dojoId),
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
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: actorLabel(contactName, email),
    actorKind: "dojo",
    action: free ? "registration.dojo-entered.comped" : "registration.dojo-entered",
    target: `carts/${cartRef.id}`,
    note: `${dojo.name}: ${registrations.length} registration(s), ${totalCents} cents, ${
      wantsPaper ? "paper waivers transcribed" : "waivers requested from each person"
    }.`,
  });

  /**
   * Ask each person to sign, or send the receipt for a batch that is settled.
   *
   * After the commit and never inside it. An email cannot be unsent, and a
   * failed send must not roll back entries that were written successfully —
   * the roster shows who is still unsigned whether or not the mail landed.
   */
  let waiverRequestsSent = 0;
  if (!wantsPaper) {
    const result = await sendWaiverRequests(
      year,
      registrations,
      dojo.name,
      actorLabel(contactName, email)
    );
    waiverRequestsSent = result.sent;
  }
  if (free) await sendCartConfirmation(year, cartRef.id);

  return {
    ok: true,
    value: {
      cartId: cartRef.id,
      totalCents,
      registrationIds: registrations.map((r) => r.id),
      unsignedCount: wantsPaper ? 0 : registrations.length,
      waiverRequestsSent,
    },
  };
}
