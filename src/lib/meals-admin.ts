import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import {
  senseiSeat,
  sitsAtSenseiTable,
  aggregateMeals,
  type MealAggregationRegistration,
  type MealSummary,
} from "@/lib/meals";
import { isLive, rankValueOf } from "@/lib/participation";
import { requireAdmin } from "@/lib/roles";
import { rankLabel } from "@/lib/shinpan";
import { getPricing, getSettings } from "@/lib/tournament";
import type {
  AgeAnswer,
  LineItem,
  MealSelection,
  Rank,
  Registration,
  RegistrationStatus,
} from "@/types";

/**
 * The catering summary, read from Firestore.
 *
 * A thin wrapper. Everything that decides what counts and what does not is in
 * the pure `lib/meals.ts`, which is what `npm run verify:meals` checks — this
 * file's only job is turning stored documents into the narrow shape that
 * function needs, the same split `shinpan.ts`/`shinpan-admin.ts` uses.
 *
 * `.select()` on the registrations read, because a registration carries an
 * address, a waiver and a guardian and this screen has no business pulling any
 * of them to add up a meal count. The seven fields below are exactly what the
 * aggregation and the expanded per-person rows need: who they are, what they
 * ordered, what it cost, and enough of a grade to seat them.
 *
 * **`atSenseiTable` is resolved here, not in the aggregator.** The rule is
 * `sitsAtSenseiTable` — 7 Dan and above, with a per-registration override in
 * either direction — and it lives in the pure file so it can be checked
 * without a Firestore. What happens here is only the lookup.
 */
export async function getMealSummary(year: string): Promise<MealSummary | null> {
  try {
    const [settings, pricing, dojos] = await Promise.all([
      getSettings(year),
      getPricing(year),
      getDojos(year),
    ]);
    if (!settings || !pricing) return null;

    const snap = await tournamentRef(year)
      .collection("registrations")
      .select(
        "dojoId",
        "status",
        "meals",
        "lineItems",
        "firstName",
        "lastName",
        "rank",
        "age",
        "atSenseiTable",
        "senseiOrder"
      )
      .get();

    const registrations: MealAggregationRegistration[] = snap.docs.map((doc) => {
      const d = doc.data() as Partial<Registration>;
      const rank = d.rank as Rank | undefined;
      const name = `${d.firstName ?? ""} ${d.lastName ?? ""}`.trim();
      return {
        id: doc.id,
        dojoId: d.dojoId ?? "",
        status: (d.status ?? "confirmed") as RegistrationStatus,
        meals: (d.meals ?? []) as MealSelection[],
        lineItems: (d.lineItems ?? []) as LineItem[],
        atSenseiTable: sitsAtSenseiTable({ rank, atSenseiTable: d.atSenseiTable }),
        ...(typeof d.atSenseiTable === "boolean" ? { seatOverride: d.atSenseiTable } : {}),
        ...(typeof d.senseiOrder === "number" ? { senseiOrder: d.senseiOrder } : {}),
        ...(name ? { name } : {}),
        // "No rank" is deliberately not a label. Twenty-five of 201 entries
        // hold no grade, and a line saying so against each of them is noise on
        // a list somebody scans — the same call `lib/check-in.ts` makes.
        ...(rank && rank.grade !== "none"
          ? { rankLabel: rankLabel(rank), rankValue: rankValueOf(rank) ?? 0 }
          : {}),
        ...(d.age ? { age: d.age as AgeAnswer } : {}),
      };
    });

    return aggregateMeals({
      registrations,
      // Only active meal items — an inactive one is never sold and has
      // nothing to catch up on that a caterer needs a number for.
      mealItems: pricing.items.filter((i) => i.kind === "meal" && i.active),
      days: settings.days.map((d) => ({ id: d.id, label: d.label })),
      dojoLabel: new Map(dojos.map((d) => [d.id, d.abbrev || d.name])),
    });
  } catch {
    return null;
  }
}

export interface MealPriceNote {
  id: string;
  label: string;
}

/**
 * Meal items on the price list that nobody can buy.
 *
 * Counting an item switched off would be inventing a number, so it is named
 * instead — and if one is ever listed here it is a question for whoever runs
 * Prices, not something this screen can resolve.
 *
 * **This used to also list meals with no child rate**, on the reasoning that a
 * missing adult/child split looked like a bug. The organizer settled it on
 * 2026-08-09: *"only Sat dinner has a child option"*. So a single price is the
 * intended state for the other three, and a note pointing at it was inventing
 * a gap. `MealItemTotal.byAge` still splits any item that has a child rate —
 * the mechanism is general, the prompt was not.
 */
export async function getUnsoldMealItems(year: string): Promise<MealPriceNote[]> {
  try {
    const pricing = await getPricing(year);
    return (pricing?.items ?? [])
      .filter((i) => i.kind === "meal" && !i.active)
      .sort((a, b) => a.order - b.order)
      .map((i) => ({ id: i.id, label: i.label }));
  } catch {
    return [];
  }
}

export interface OrganizerDinner {
  yes: number;
  maybe: number;
  no: number;
  /** How many people were asked at all — see below. */
  asked: number;
}

/**
 * The Sunday dinner head count, which is an RSVP and not a catering order.
 *
 * The organizer asked for "how many for Sunday dinner" and this screen said
 * there was no such item to count. That was half right and the wrong half was
 * the important one: *"Sun dinner has no price and is only available for
 * certain dojos (who help organize)"* (2026-08-09). It is the organizers'
 * dinner, and the app has always modelled it — `VolunteerAnswers.organizerDinner`
 * is a yes/no/maybe, and the registration form asks it **only of host-dojo
 * members** (`settings.hostDojoIds`, a paper form's "condition rule 4"). So
 * the count exists; nothing had ever read it.
 *
 * `asked` is the denominator and it matters: a nought here means the question
 * reached nobody, which is a different fact from everybody declining. The 204
 * imported registrations carry no `volunteer` block at all — a spreadsheet
 * has nowhere to put one — so an imported year reads 0 of 0 rather than 0 of
 * 47, and the screen says which.
 *
 * Deliberately **not** part of `aggregateMeals`. Nobody is buying anything and
 * no money moves; folding an RSVP into the catering totals would put it in the
 * grand total the caterer orders against, and into the sensei split, neither of
 * which it belongs in.
 */
export async function getOrganizerDinner(year: string): Promise<OrganizerDinner> {
  const empty = { yes: 0, maybe: 0, no: 0, asked: 0 };
  try {
    const snap = await tournamentRef(year)
      .collection("registrations")
      .select("status", "volunteer")
      .get();

    const out = { ...empty };
    for (const doc of snap.docs) {
      const d = doc.data() as Partial<Registration>;
      if (!isLive(d.status)) continue;
      if (!d.volunteer) continue;
      out.asked += 1;
      const answer = d.volunteer.organizerDinner;
      if (answer === "yes") out.yes += 1;
      else if (answer === "maybe") out.maybe += 1;
      else out.no += 1;
    }
    return out;
  } catch {
    return empty;
  }
}

export type MealsResult = { ok: true } | { ok: false; problems: string[] };

/**
 * Move one person between the sensei table and their dojo's block.
 *
 * Three states, not two, and the third is the reason this is not a checkbox
 * bound straight to a boolean. `"default"` **deletes** the field so the person
 * follows the grade rule again — which matters because an organizer who moved
 * somebody by mistake would otherwise leave a `false` pinned to an 8 Dan for
 * the rest of the year, and nothing on any screen would ever say why they
 * stopped appearing at the top table.
 *
 * It writes nothing but this field. Moving a bento is not an edit to a
 * registration: no price changes, no cart is reopened, no eligibility moves,
 * and deliberately no `updatedAt` bump either — that field is read as "when
 * did this person's entry last change" by the desk and by the invoice path,
 * and a seating decision is not one of those. The audit entry is the record.
 */
export async function setSenseiTable(input: unknown): Promise<MealsResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const { registrationId, seating } = (input ?? {}) as {
    registrationId?: unknown;
    seating?: unknown;
  };
  if (typeof registrationId !== "string" || !registrationId) {
    return { ok: false, problems: ["Missing registration"] };
  }
  if (seating !== "sensei" && seating !== "dojo" && seating !== "default") {
    return { ok: false, problems: ["Unknown seating"] };
  }

  const year = await getTournamentYear();
  const ref = tournamentRef(year).collection("registrations").doc(registrationId);

  try {
    const snap = await ref.get();
    if (!snap.exists) return { ok: false, problems: ["That registration could not be found."] };
    const registration = snap.data() as Registration;

    const before = senseiSeat(registration);
    await ref.update({
      atSenseiTable:
        seating === "default" ? FieldValue.delete() : seating === "sensei" ? true : false,
    });
    const after = senseiSeat({
      rank: registration.rank,
      ...(seating === "default" ? {} : { atSenseiTable: seating === "sensei" }),
    });

    const who = `${registration.firstName ?? ""} ${registration.lastName ?? ""}`.trim();
    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "registration.sensei-table",
      target: `registrations/${registrationId}`,
      note:
        `${who || registrationId}: ${before.at ? "sensei table" : "dojo"} → ` +
        `${after.at ? "sensei table" : "dojo"}` +
        (seating === "default" ? " (back to whatever the grade says)" : ""),
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}

/**
 * Re-seat the sensei table, top seat first.
 *
 * Takes **the whole list** rather than "move this person to index 4", and that
 * is the decision worth defending. A move is expressible in one write and it
 * is the wrong write: two organizers dragging on two laptops each apply their
 * own move to a list the other has already changed, and the result is an order
 * neither of them arranged. Sending the arrangement instead makes the last
 * save win whole, which is a thing a person can look at and understand.
 *
 * It writes a **contiguous run from 0**, so the numbers never drift into
 * fractions or leave gaps that a later insert has to squeeze into. Anybody not
 * named keeps whatever they had — which is how somebody moved to their dojo
 * and back keeps their seat.
 *
 * Like `setSenseiTable` this touches one field and deliberately does not bump
 * `updatedAt`: the desk and the invoice path read that as "when did this
 * person's entry last change", and where they sit at dinner is not that. One
 * audit entry for the arrangement, not one per person — thirty rows saying
 * "moved from 4 to 5" is a log nobody reads.
 */
export async function setSenseiOrder(input: unknown): Promise<MealsResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const { registrationIds } = (input ?? {}) as { registrationIds?: unknown };
  if (!Array.isArray(registrationIds) || registrationIds.some((id) => typeof id !== "string")) {
    return { ok: false, problems: ["Missing the order to save"] };
  }
  const ids = registrationIds as string[];
  if (new Set(ids).size !== ids.length) {
    return { ok: false, problems: ["The same person appears twice in that order"] };
  }
  if (!ids.length) return { ok: true };
  // A sensei table is a dozen people. A four-figure list is a bug or a forged
  // POST, and either way it is not an arrangement somebody dragged.
  if (ids.length > 200) return { ok: false, problems: ["That is too many people to seat"] };

  const year = await getTournamentYear();
  const registrations = tournamentRef(year).collection("registrations");

  try {
    const batch = registrations.firestore.batch();
    ids.forEach((id, index) => batch.update(registrations.doc(id), { senseiOrder: index }));
    await batch.commit();

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "registration.sensei-order",
      target: `tournaments/${year}/registrations`,
      note: `Sensei table re-seated, ${ids.length} ${ids.length === 1 ? "seat" : "seats"}: ${ids.join(", ")}`,
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}
