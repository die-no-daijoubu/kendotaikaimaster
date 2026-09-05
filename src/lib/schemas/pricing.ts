/**
 * Prices, the fee waiver, and the registration windows.
 *
 * Split out of `schemas.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { COURT_IDS } from "@/types";
import { z } from "zod";


import { CENTS, DATE, GRADE, ID, RANK, TIME, nonEmpty } from "./shared";

// ─────────────────────────────────────────────────────────────────────────────
// Pricing
// ─────────────────────────────────────────────────────────────────────────────

export const priceOptionSchema = z.object({
  id: ID,
  label: nonEmpty(60, "An option label"),
  surchargeCents: CENTS,
});

export const priceItemSchema = z
  .object({
    id: ID,
    label: nonEmpty(120, "An item name"),
    kind: z.enum(["event-day", "bundle", "meal", "other", "shinsa"]),
    amountCents: CENTS,
    dayIds: z.array(ID),
    venueId: ID.optional(),
    servedAt: TIME.optional(),
    options: z.array(priceOptionSchema).max(12).optional(),
    youthAmountCents: CENTS.optional(),
    youthMaxAge: z.int().min(1).max(25).optional(),
    shinsaGrade: GRADE.optional(),
    nonMemberSurchargeCents: CENTS.optional(),
    active: z.boolean(),
    order: z.int(),
  })
  .refine((i) => i.youthAmountCents == null || i.youthMaxAge != null, {
    message: "A youth price needs an age cutoff, or nobody will ever get it",
    path: ["youthMaxAge"],
  })
  .refine((i) => i.youthAmountCents == null || i.youthAmountCents <= i.amountCents, {
    // A youth three-day bundle cost more than its parts and exactly one
    // person bought it. Catch the next one at the point of typing.
    message: "The youth price is higher than the adult price",
    path: ["youthAmountCents"],
  })
  .refine((i) => i.kind !== "bundle" || i.dayIds.length >= 2, {
    message: "A bundle has to cover at least two days",
    path: ["dayIds"],
  })
  // A fee that does not say which grade it examines is a fee nothing can find.
  // `shinsaFeeFor` looks the item up *by* the grade, so an item without one is
  // charged to nobody however carefully it was priced.
  .refine((i) => i.kind !== "shinsa" || i.shinsaGrade != null, {
    message: "An exam fee has to say which grade it is for",
    path: ["shinsaGrade"],
  })
  // The other direction: a grade on an item that is not an exam fee is a
  // leftover from a kind somebody changed, and it would sit there looking
  // meaningful.
  .refine((i) => i.shinsaGrade == null || i.kind === "shinsa", {
    message: "Only an exam fee is for a grade",
    path: ["shinsaGrade"],
  })
  .refine((i) => i.nonMemberSurchargeCents == null || i.kind === "shinsa", {
    message: "Only an exam fee has a non-member surcharge",
    path: ["nonMemberSurchargeCents"],
  });

/**
 * What the processor is assumed to charge, for reckoning net takings.
 *
 * Only a fallback: a live PayPal capture reports its own fee and that wins.
 * Capped at 10% because anything above it is a typo — a rate entered as `349`
 * meaning 3.49% rather than `3.49` is the mistake this is shaped to prevent, so
 * the field is basis points and says so.
 */
export const paymentFeeRateSchema = z.object({
  percentBps: z
    .int("Use whole basis points — 349 is 3.49%")
    .min(0)
    .max(1000, "Over 10% is not a payment processor's rate"),
  fixedCents: CENTS.max(500, "A flat fee over $5.00 is not a payment processor's rate"),
  note: z.string().trim().max(200).optional(),
});

export const waivedGuestSchema = z.object({
  id: ID,
  name: nonEmpty(120, "A guest's name"),
  // Optional, because an organizer inviting someone usually has a name months
  // before they have an address. Empty string is rejected rather than stored,
  // so that "" can never match a registration with no email either.
  email: z.email("That is not an email address").optional(),
  note: z.string().max(200).optional(),
});

export const feeWaiverSchema = z
  .object({
    enabled: z.boolean(),
    includesMeals: z.boolean().optional(),
    minRankValue: RANK,
    titledMinRankValue: RANK.optional(),
    guests: z.array(waivedGuestSchema).max(60).optional(),
    note: z.string().max(400).optional(),
  })
  .refine((w) => w.titledMinRankValue == null || w.titledMinRankValue <= w.minRankValue, {
    // A shogo threshold above the plain one has no effect at all: anyone it
    // would admit is already admitted. Saving it would look like a rule and
    // behave like nothing.
    message: "The shogo threshold has to be lower than the plain one to mean anything",
    path: ["titledMinRankValue"],
  })
  .refine(
    (w) => {
      const named = (w.guests ?? []).map((g) => (g.email ?? g.name).trim().toLowerCase());
      return new Set(named).size === named.length;
    },
    {
      // Two entries for one person is how a guest list quietly becomes wrong:
      // deleting the one you can see leaves the other still comping them.
      message: "The same guest is on the list twice",
      path: ["guests"],
    }
  );

/**
 * The price list and the fee waiver live in one Firestore document but are
 * edited on two different screens — items on Prices, the waiver on
 * Configuration, next to the rest of the rules about who the tournament's
 * guests are. Two schemas so each screen writes only its own half; saving the
 * price list can never clobber a waiver someone changed an hour ago.
 */
export const priceItemsSchema = z
  .array(priceItemSchema)
  .max(60)
  .refine((items) => new Set(items.map((i) => i.id)).size === items.length, "Two items share an id");

export type PriceItemInputShape = z.infer<typeof priceItemSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Registration windows
// ─────────────────────────────────────────────────────────────────────────────

export const registrationWindowSchema = z
  .object({
    id: z.enum(["regular", "late", "day-of"]),
    label: nonEmpty(80, "A window name"),
    opensAt: DATE,
    closesAt: DATE,
    lateFeePerEvent: CENTS,
    mealsEnabled: z.boolean(),
    allowedDayIds: z.array(ID),
  })
  .refine((w) => w.opensAt <= w.closesAt, {
    message: "This window closes before it opens",
    path: ["closesAt"],
  });

export const registrationWindowsSchema = z
  .array(registrationWindowSchema)
  .max(3)
  .refine((ws) => new Set(ws.map((w) => w.id)).size === ws.length, "Two windows share an id")
  .refine(
    (ws) => {
      // Overlapping windows are not rejected outright — `resolveRegistrationState`
      // picks the earliest open one, so the cheaper price wins and nobody is
      // overcharged. But it is always a mistake, so it is worth naming.
      const sorted = [...ws].sort((a, b) => a.opensAt.localeCompare(b.opensAt));
      return sorted.every((w, i) => i === 0 || sorted[i - 1].closesAt < w.opensAt);
    },
    "Two windows overlap — the earlier one would swallow the later one"
  );

// ─────────────────────────────────────────────────────────────────────────────
// Divisions
// ─────────────────────────────────────────────────────────────────────────────

export const COURT = z.enum(COURT_IDS);
