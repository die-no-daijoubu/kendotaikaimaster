import { participationOf } from "@/lib/participation";
import type { FilterableRegistrationRow } from "@/lib/registrations-filter";
import { rankLabel } from "@/lib/shinpan";
import type { Cart, Division, Dojo, EventDay, PriceItem, Registration } from "@/types";
import { needsWaiver } from "@/lib/dojo-entry";

/**
 * The CSV export's rows and columns — pure, so it can be checked without a
 * server. The screen's `RegistrationRow` (`registrations-table.tsx`) carries
 * only what filtering and the summary table need; this carries the request's
 * "everything on a registration", which is a different and larger set of
 * fields, including some `/print/participants` deliberately leaves off
 * (address, phone, guardian). See the note on `EXPORT_HEADER` for why that is
 * fine here but would not be there.
 */

export const EXPORT_HEADER = [
  "Registration ID",
  "Status",
  "First name",
  "Last name",
  "Email",
  "Phone",
  "Address line 1",
  "Address line 2",
  "City",
  "State",
  "Postal code",
  "Country",
  "Dojo",
  "Dojo abbreviation",
  "Gender",
  "Age",
  "Date of birth",
  "Rank",
  // Not derivable from the division columns: a blank division is usually
  // somebody who has not chosen yet, and this is an organizer stating that they
  // never will. See `ParticipationType`.
  "Taking part as",
  "Minor",
  "Guardian name",
  "Guardian email",
  "Guardian phone",
  "Days",
  "Individual division",
  "Team division",
  "Team preference",
  "Team ID",
  "Meals",
  "Subtotal",
  "Fee waived",
  "Amount owed",
  "Paid",
  // "signed", "paper" or "unsigned". Three states rather than yes/no, because
  // a transcribed paper signature is a different fact from one made in a
  // browser — the paper is the record and this is the index to it, so the
  // person reconciling a folder of forms needs to know which rows to expect.
  "Waiver",
  "Notes",
  "Open flags",
  "Registered",
  "Confirmed",
] as const;

export interface ExportLabels {
  dojos: Map<string, Dojo>;
  divisions: Map<string, Division>;
  days: Map<string, EventDay>;
  priceItems: Map<string, PriceItem>;
}

/** What a person still owes — every unpaid cart naming them, top-ups included. */
export function owedCentsFor(registration: Registration, carts: Map<string, Cart>): number {
  return [...carts.values()]
    .filter(
      (cart) =>
        cart.registrationIds?.includes(registration.id) &&
        cart.status !== "paid" &&
        cart.status !== "void"
    )
    .reduce((sum, cart) => sum + cart.totalCents, 0);
}

const dollars = (cents: number) => (cents / 100).toFixed(2);

function mealsLabel(registration: Registration, priceItems: Map<string, PriceItem>): string {
  return registration.meals
    .map((meal) => {
      const item = priceItems.get(meal.priceItemId);
      const label = item?.label ?? meal.priceItemId;
      const option = meal.optionId
        ? (item?.options?.find((o) => o.id === meal.optionId)?.label ?? meal.optionId)
        : undefined;
      const named = option ? `${label} (${option})` : label;
      return meal.quantity > 1 ? `${named} x${meal.quantity}` : named;
    })
    .join("; ");
}

/**
 * The same fields `matchesRegistrationFilter` needs, resolved from the same
 * labels the export row uses — so a `?dojo=` or `?division=` query narrows
 * the CSV exactly the way the on-screen filters narrow the table.
 */
export function registrationFilterRow(
  registration: Registration,
  carts: Map<string, Cart>,
  labels: ExportLabels
): FilterableRegistrationRow {
  const dojo = labels.dojos.get(registration.dojoId);
  const divisionIds = [registration.individualDivisionId, registration.teamDivisionId].filter(
    (id): id is string => Boolean(id)
  );

  return {
    name: `${registration.firstName} ${registration.lastName}`.trim() || "(no name)",
    email: registration.email,
    dojoId: registration.dojoId,
    dojoLabel: dojo?.abbrev || dojo?.name || registration.dojoNameRaw || registration.dojoId,
    divisionLabel: divisionIds.map((id) => labels.divisions.get(id)?.name ?? id).join(" · "),
    divisionIds,
    dayIds: registration.dayIds,
    status: registration.status,
    owedCents: owedCentsFor(registration, carts),
    flagCount: (registration.flags ?? []).filter((f) => !f.resolvedAt).length,
    waiverOutstanding: needsWaiver(registration),
  };
}

/** One row, in `EXPORT_HEADER` order. */
export function registrationExportRow(
  registration: Registration,
  carts: Map<string, Cart>,
  labels: ExportLabels
): (string | number)[] {
  const dojo = labels.dojos.get(registration.dojoId);
  const divisionLabel = (id?: string) =>
    id ? (labels.divisions.get(id)?.name ?? id) : "";
  const dayLabel = (id: string) => labels.days.get(id)?.label ?? id;

  const owedCents = owedCentsFor(registration, carts);
  const parentCart = carts.get(registration.cartId);
  const paid = parentCart?.status === "paid";

  return [
    registration.id,
    registration.status,
    registration.firstName,
    registration.lastName,
    registration.email,
    registration.phone ?? "",
    registration.address?.street1 ?? "",
    registration.address?.street2 ?? "",
    registration.address?.city ?? "",
    registration.address?.state ?? "",
    registration.address?.postalCode ?? "",
    registration.address?.country ?? "",
    dojo?.name ?? registration.dojoNameRaw ?? registration.dojoId,
    dojo?.abbrev ?? "",
    registration.gender ?? "",
    registration.age.label,
    registration.dateOfBirth ?? "",
    rankLabel(registration.rank),
    participationOf(registration),
    registration.isMinor ? "yes" : "no",
    registration.guardian ? `${registration.guardian.firstName} ${registration.guardian.lastName}`.trim() : "",
    registration.guardian?.email ?? "",
    registration.guardian?.phone ?? "",
    registration.dayIds.map(dayLabel).join("; "),
    divisionLabel(registration.individualDivisionId),
    divisionLabel(registration.teamDivisionId),
    registration.teamPreference,
    registration.teamId ?? "",
    mealsLabel(registration, labels.priceItems),
    dollars(registration.subtotalCents),
    registration.feeWaived ? "yes" : "no",
    dollars(owedCents),
    paid ? "yes" : "no",
    registration.waiver ? (registration.waiver.method === "paper" ? "paper" : "signed") : "unsigned",
    registration.notes ?? "",
    (registration.flags ?? []).filter((f) => !f.resolvedAt).length,
    registration.createdAt,
    registration.confirmedAt ?? "",
  ];
}
