/**
 * Prices, the fee waiver, the processor rate and the windows.
 *
 * Split out of `mutations.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { diff, recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { feeWaiverSchema, paymentFeeRateSchema, priceItemsReferenceRealDays, priceItemsReferenceRealVenues, priceItemsSchema, registrationWindowsSchema, windowsReferenceRealDays } from "@/lib/schemas";
import { getPricing, getSettings } from "@/lib/tournament";
import { FieldValue } from "firebase-admin/firestore";


import { adminSave, fail, invalid, now, type SaveResult } from "./shared";

// ─────────────────────────────────────────────────────────────────────────────
// Pricing
// ─────────────────────────────────────────────────────────────────────────────

export async function savePriceItems(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = priceItemsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const settings = await getSettings(auth.year);
  if (settings) {
    // A price for a day that no longer exists is unreachable rather than
    // harmful — `chooseDayItems` only ever looks at selected days — but it is
    // always a leftover from renaming a day, and it will confuse whoever reads
    // the list next.
    const orphans = priceItemsReferenceRealDays(
      parsed.data,
      settings.days.map((d) => d.id)
    );
    if (orphans.length) return fail(...orphans);

    const danglingVenues = priceItemsReferenceRealVenues(
      parsed.data,
      settings.venues.map((v) => v.id)
    );
    if (danglingVenues.length) return fail(...danglingVenues);
  }

  const before = await getPricing(auth.year);

  await tournamentRef(auth.year)
    .collection("meta")
    .doc("pricing")
    .set(
      {
        year: auth.year,
        currency: "USD",
        items: parsed.data,
        // The waiver is edited in Configuration. Seed one only if the document
        // is being created here for the first time, so that a year with prices
        // but no waiver still charges everybody rather than throwing.
        ...(before ? {} : { feeWaiver: { enabled: false, minRankValue: 7 } }),
        updatedAt: now(),
      },
      { merge: true }
    );

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "pricing.items.update",
    target: "meta/pricing",
    changes: diff({ items: before?.items }, { items: parsed.data }),
  });

  return { ok: true, value: undefined };
}

export async function saveFeeWaiver(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = feeWaiverSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const before = await getPricing(auth.year);

  /**
   * `merge: true` merges *into* nested maps rather than replacing them, so
   * clearing the shogo threshold by omitting it would leave the old value in
   * place — the old rule would quietly survive being switched off. The
   * optional fields are deleted explicitly.
   */
  const waiver: Record<string, unknown> = {
    ...parsed.data,
    // Always an array, never absent: arrays *are* replaced wholesale by a
    // merge, so storing `[]` is what makes removing the last named guest
    // actually remove them.
    guests: parsed.data.guests ?? [],
    // Always written explicitly, never left absent. Absent *reads* as true, so
    // omitting it would work by accident for the common case and then quietly
    // undo the organizer who switched it off — a merge cannot distinguish
    // "unset" from "deliberately false" once the field is gone.
    includesMeals: parsed.data.includesMeals !== false,
  };
  if (parsed.data.titledMinRankValue == null) waiver.titledMinRankValue = FieldValue.delete();
  if (!parsed.data.note) waiver.note = FieldValue.delete();

  await tournamentRef(auth.year)
    .collection("meta")
    .doc("pricing")
    .set({ year: auth.year, currency: "USD", feeWaiver: waiver, updatedAt: now() }, { merge: true });

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "pricing.waiver.update",
    target: "meta/pricing",
    changes: diff({ feeWaiver: before?.feeWaiver }, { feeWaiver: parsed.data }),
  });

  return { ok: true, value: undefined };
}

/**
 * The processor's rate, used to estimate what a payment actually netted.
 *
 * Its own mutation rather than part of the price list, because it is not a
 * price — nobody is charged it, and saving a corrected lunch cost should not
 * touch the accounting assumption underneath it.
 */
export async function savePaymentFeeRate(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  // `null` clears it, which turns net reporting off rather than assuming zero.
  const parsed = paymentFeeRateSchema.nullable().safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const before = await getPricing(auth.year);

  await tournamentRef(auth.year)
    .collection("meta")
    .doc("pricing")
    .set(
      {
        year: auth.year,
        currency: "USD",
        paymentFeeEstimate: parsed.data ?? FieldValue.delete(),
        updatedAt: now(),
      },
      { merge: true }
    );

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "pricing.paymentFee.update",
    target: "meta/pricing",
    changes: diff(
      { paymentFeeEstimate: before?.paymentFeeEstimate },
      { paymentFeeEstimate: parsed.data ?? undefined }
    ),
  });

  return { ok: true, value: undefined };
}

// ─────────────────────────────────────────────────────────────────────────────
// Registration windows
//
// Stored on the settings document rather than with the prices, because that is
// where `priceCart` reads them from. Edited on the Prices screen, because that
// is where an organizer is when they think about the late fee.
// ─────────────────────────────────────────────────────────────────────────────

export async function saveRegistrationWindows(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = registrationWindowsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const settings = await getSettings(auth.year);
  if (!settings) return fail("No event settings for this year yet.");

  const orphans = windowsReferenceRealDays(
    parsed.data,
    settings.days.map((d) => d.id)
  );
  if (orphans.length) return fail(...orphans);

  await tournamentRef(auth.year)
    .collection("meta")
    .doc("settings")
    .set({ registrationWindows: parsed.data, updatedAt: now() }, { merge: true });

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "settings.windows.update",
    target: "meta/settings",
    changes: diff(
      { registrationWindows: settings.registrationWindows },
      { registrationWindows: parsed.data }
    ),
  });

  return { ok: true, value: undefined };
}

// ─────────────────────────────────────────────────────────────────────────────
// The day's running order
// ─────────────────────────────────────────────────────────────────────────────
