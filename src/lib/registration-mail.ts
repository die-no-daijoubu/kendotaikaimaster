import "server-only";

import { sendMail } from "@/lib/mail";
import {
  registrationConfirmation,
  waiverRequested,
  type ConfirmationParticipant,
} from "@/lib/mail-templates";
import { getCartWithRegistrations } from "@/lib/registration";
import { getDivisions, getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";
import type { Cart, Registration } from "@/types";

/**
 * The confirmation email, assembled from what was actually stored.
 *
 * Built by re-reading the cart rather than from whatever the caller happened to
 * have in hand, because three different paths end here — the inline capture,
 * the webhook that catches a browser closed mid-redirect, and a waived cart
 * that never touched PayPal at all — and a receipt that disagrees with the
 * record depending on which one fired would be worse than no receipt.
 *
 * Sends to the registrant, blind-copying the organizers. Never throws:
 * `sendMail` resolves whatever happens, so a bounced confirmation cannot undo a
 * payment that succeeded.
 */

/** "Friday, Sunday · Men's 3 Dan · AKC team" — the line under each name. */
function describe(
  registration: Registration,
  dayLabels: Map<string, string>,
  divisionNames: Map<string, string>
): string {
  const parts: string[] = [];

  const days = registration.dayIds.map((id) => dayLabels.get(id) ?? id).filter(Boolean);
  if (days.length) parts.push(days.join(", "));

  const individual = registration.individualDivisionId
    ? divisionNames.get(registration.individualDivisionId)
    : undefined;
  if (individual) parts.push(individual);

  const team = registration.teamDivisionId
    ? divisionNames.get(registration.teamDivisionId)
    : undefined;
  if (team) {
    parts.push(
      registration.teamPreference === "looking-for-open-team"
        ? `${team} (looking for a team)`
        : team
    );
  }

  return parts.join(" · ");
}

export interface ConfirmationResult {
  sent: boolean;
  reason?: string;
}

export async function sendCartConfirmation(
  year: string,
  cartId: string
): Promise<ConfirmationResult> {
  const loaded = await getCartWithRegistrations(year, cartId);
  if (!loaded) return { sent: false, reason: "Cart not found" };

  const { cart, registrations } = loaded;
  if (!registrations.length) return { sent: false, reason: "Cart has no registrations" };

  const [settings, divisions] = await Promise.all([getSettings(year), getDivisions(year)]);

  // Short labels rather than the full configured ones: "Sunday — Kendo
  // Tournament" reads badly in a comma-separated list under somebody's name.
  const dayLabels = new Map(
    (settings?.days ?? []).map((d) => [d.id, d.label.split("—")[0].trim() || d.label])
  );
  const divisionNames = new Map(divisions.map((d) => [d.id, d.name]));

  // Only the days this cart actually bought, so the schedule block is theirs
  // rather than the whole weekend's.
  const attending = new Set(registrations.flatMap((r) => r.dayIds));
  const days = (settings?.days ?? []).filter((d) => attending.has(d.id));

  /**
   * A top-up cart is the *difference* an edit created, and its registration's
   * line items still describe the whole entry — most of which was paid for
   * weeks ago. Itemizing them against a total of the difference would read as a
   * receipt for the entire registration at the price of the change.
   */
  const topUp = Boolean(cart.parentCartId);

  const participants: ConfirmationParticipant[] = registrations.map((r) => ({
    name: `${r.firstName} ${r.lastName}`.trim(),
    detail: describe(r, dayLabels, divisionNames),
    lineItems: topUp
      ? [
          {
            priceItemId: "top-up",
            label: "Additional amount due after a change",
            quantity: 1,
            unitAmountCents: cart.totalCents,
            amountCents: cart.totalCents,
          },
        ]
      : r.lineItems,
    subtotalCents: topUp ? cart.totalCents : r.subtotalCents,
    // A top-up is by definition an amount owed, so nothing about it is waived —
    // and claiming otherwise on a receipt for money just taken would be absurd.
    feeWaived: topUp ? false : r.feeWaived,
  }));

  // Every participant in a cart signs the same version, so one copy is the
  // record rather than N identical ones. Taken from the stored snapshot, not
  // from `WAIVER_TEXT` — the point of the snapshot is that this email quotes
  // what was signed even after the wording is edited.
  //
  // Not repeated on a top-up: nothing was signed, and re-sending a page of
  // legal text with a receipt for $10 suggests otherwise.
  const signed = topUp ? undefined : registrations[0].waiver;

  const to = recipientFor(cart, registrations);
  const content = registrationConfirmation({
    year,
    ...(participants[0]?.name ? { payerName: participants[0].name } : {}),
    participants,
    totalCents: cart.totalCents,
    ...(cart.payment?.captureId ? { paymentReference: cart.payment.captureId } : {}),
    days,
    venues: settings?.venues ?? [],
    manageUrl: await absoluteUrl("/register/manage"),
    contactEmail: settings?.contactEmail ?? "organiser@example.org",
    ...(signed ? { waiver: { version: signed.version, text: signed.textSnapshot } } : {}),
  });

  const result = await sendMail({
    to,
    content,
    flow: "registration-confirmation",
    relatedDoc: `carts/${cartId}`,
    ...(process.env.ADMIN_EMAIL ? { bcc: process.env.ADMIN_EMAIL } : {}),
    year,
  });

  return result.sent ? { sent: true } : { sent: false, reason: result.error };
}

/**
 * Who the receipt goes to.
 *
 * The first registration's email, which for a minor is the guardian's — the
 * form says so, and the registration schema treats it that way. Falls back to
 * the payer's PayPal address only if there is somehow no email on the
 * registrations at all, which should not happen and would be a data fault
 * rather than a normal case.
 */
function recipientFor(cart: Cart, registrations: Registration[]): string {
  return registrations.find((r) => r.email)?.email ?? cart.payment?.payerEmail ?? "";
}

/**
 * Ask each dojo-entered person to sign their own waiver.
 *
 * One message per entry, sent **to the person it is about** — or to their
 * guardian, for a minor, which is the same rule the receipt already follows and
 * for the same reason: the guardian is who signs. Never to the rep. A rep
 * receiving twenty of these would have twenty links to a page that will not
 * show them anybody's entry, and the whole point of the electronic mode is that
 * the signature is not theirs to make.
 *
 * Sent one at a time rather than in one batch, because `sendMail` records a
 * `mailLog` entry per recipient and "did she ever get asked?" is a question
 * answered per person. Never throws — a bounced request must not undo entries
 * that were written successfully, and the roster shows who is still unsigned
 * whether or not the mail landed.
 *
 * Returns how many were actually sent, which is what the rep is told. It is
 * routinely zero on a deployment with mail paused or unconfigured, and saying
 * "we emailed nobody" is better than implying twenty messages went out.
 */
export async function sendWaiverRequests(
  year: string,
  registrations: Registration[],
  dojoName: string,
  byName: string
): Promise<{ sent: number }> {
  const settings = await getSettings(year);
  const manageUrl = await absoluteUrl("/register/manage");
  const contactEmail = settings?.contactEmail ?? "";

  let sent = 0;
  for (const registration of registrations) {
    // The guardian's address for a minor, theirs otherwise. `guardian.email` is
    // where a child's parent actually reads mail; `email` on a minor's entry is
    // often a school address nobody checks.
    const to = registration.guardian?.email || registration.email;
    if (!to) continue;

    const result = await sendMail({
      to,
      content: waiverRequested({
        year,
        participantName: `${registration.firstName} ${registration.lastName}`.trim(),
        dojoName,
        byName,
        manageUrl,
        recipientEmail: to,
        contactEmail,
      }),
      flow: "waiver-requested",
      relatedDoc: `registrations/${registration.id}`,
      year,
    });
    if (result.sent) sent += 1;
  }

  return { sent };
}
