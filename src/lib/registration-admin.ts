import "server-only";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { sendMail, wasHeld } from "@/lib/mail";
import { invoiceDue, refundRecorded } from "@/lib/mail-templates";
import { formatCents } from "@/lib/pricing";
import { getCartWithRegistrations } from "@/lib/registration";
import { requireAdmin } from "@/lib/roles";
import { getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";
import type { Cart, InvoiceRecord, Registration, RegistrationFlag } from "@/types";

/**
 * The two organizer actions that close loops other surfaces open.
 *
 * A dojo rep can raise a flag but not resolve one; an edit can request a refund
 * but never issue one. Both deliberately leave a task for a human, and this is
 * where that human finishes it. Without these, both features quietly accumulate
 * items nobody can clear.
 */

export type AdminResult = { ok: true } | { ok: false; problems: string[] };

/**
 * Mark a dojo-raised flag as dealt with.
 *
 * The flag is *resolved*, never deleted. What a rep reported and when is part
 * of the record of the year — deleting it would leave an organizer who acted on
 * it with no evidence of why, and would make a recurring problem look like a
 * first occurrence every time.
 */
export async function resolveFlag(
  registrationId: unknown,
  flagId: unknown
): Promise<AdminResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  if (typeof registrationId !== "string" || typeof flagId !== "string") {
    return { ok: false, problems: ["Missing registration or flag"] };
  }

  const year = await getTournamentYear();
  const ref = tournamentRef(year).collection("registrations").doc(registrationId);

  try {
    const snap = await ref.get();
    if (!snap.exists) return { ok: false, problems: ["That registration could not be found."] };

    const registration = snap.data() as Registration;
    const flags = registration.flags ?? [];
    if (!flags.some((f) => f.id === flagId)) {
      return { ok: false, problems: ["That issue is no longer there."] };
    }

    const now = new Date().toISOString();
    const updated: RegistrationFlag[] = flags.map((flag) =>
      flag.id === flagId && !flag.resolvedAt
        ? { ...flag, resolvedAt: now, resolvedBy: guard.session.email }
        : flag
    );

    // Rewritten wholesale rather than with arrayRemove/arrayUnion: the entry is
    // being *changed*, and remove-then-add is two operations that can interleave
    // with another organizer resolving a different flag on the same person.
    await ref.update({ flags: updated, updatedAt: now });

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "registration.flag-resolved",
      target: `registrations/${registrationId}`,
      note: flags.find((f) => f.id === flagId)?.message,
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}

/**
 * Record a refund an organizer has already made in PayPal.
 *
 * Records, never issues. The app has no refund API call anywhere, deliberately:
 * money leaving the tournament's account should require a human who can see the
 * account, and an automated path would be a way to drain it with a bug. So this
 * marks a requested refund as completed and tells the registrant.
 *
 * Nothing here promises a date. The money moved when the organizer moved it,
 * and a confident "within 5 days" in an automated email is a promise the app
 * cannot keep.
 */
export async function recordRefund(
  cartId: unknown,
  index: unknown,
  note: unknown
): Promise<AdminResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  if (typeof cartId !== "string" || typeof index !== "number") {
    return { ok: false, problems: ["Missing cart or refund"] };
  }

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  try {
    const snap = await root.collection("carts").doc(cartId).get();
    if (!snap.exists) return { ok: false, problems: ["That cart could not be found."] };

    const cart = { id: snap.id, ...snap.data() } as Cart;
    const refunds = cart.payment?.refunds ?? [];
    const refund = refunds[index];
    if (!refund) return { ok: false, problems: ["That refund request is no longer there."] };
    if (refund.completedAt) return { ok: false, problems: ["That refund is already recorded."] };

    const now = new Date().toISOString();
    const updated = refunds.map((r, i) =>
      i === index
        ? {
            ...r,
            completedAt: now,
            completedBy: guard.session.email,
            ...(typeof note === "string" && note.trim() ? { note: note.trim().slice(0, 300) } : {}),
          }
        : r
    );

    await root.collection("carts").doc(cartId).update({
      "payment.refunds": updated,
      updatedAt: now,
    });

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "refund.recorded",
      target: `carts/${cartId}`,
      note: `${formatCents(refund.amountCents)} — ${refund.reason}`,
    });

    // Told to whoever the money is going back to. A refund the registrant does
    // not hear about is a support email a fortnight later.
    const registrations = await root.firestore.getAll(
      ...(cart.registrationIds ?? []).map((id) => root.collection("registrations").doc(id))
    );
    const first = registrations.find((r) => r.exists)?.data() as Registration | undefined;

    if (first?.email) {
      const settings = await getSettings(year);
      await sendMail({
        to: first.email,
        content: refundRecorded({
          year,
          participantName: `${first.firstName} ${first.lastName}`.trim(),
          amountCents: refund.amountCents,
          reason: refund.reason,
          contactEmail: settings?.contactEmail ?? "organiser@example.org",
        }),
        flow: "refund-recorded",
        relatedDoc: `carts/${cartId}`,
        ...(process.env.ADMIN_EMAIL ? { bcc: process.env.ADMIN_EMAIL } : {}),
        year,
      });
    }

    return { ok: true };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}

/**
 * Ask for money that is owed.
 *
 * The one thing the organizer's side of the money was missing. A top-up cart is
 * created the moment an edit costs more, and until now nothing told the
 * registrant it existed unless they happened to be the one who made the edit —
 * an organizer adding somebody's Sunday lunch in March created a $18 cart that
 * sat unpaid and unmentioned.
 *
 * **Nothing here moves money.** It is an email with a payment link in it, and the
 * link goes to the same PayPal checkout the registrant would have used. Sending
 * it twice is allowed and recorded twice: "we asked her in March and again in
 * April" is a fact somebody needs on the day, and a boolean that only
 * remembers the last attempt cannot state it.
 *
 * Refuses a paid, void or zero cart rather than sending a bill for nothing.
 */
export async function sendInvoice(cartId: unknown): Promise<AdminResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };
  if (typeof cartId !== "string" || !cartId) return { ok: false, problems: ["Missing cart"] };

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  try {
    const loaded = await getCartWithRegistrations(year, cartId);
    if (!loaded) return { ok: false, problems: ["That cart could not be found."] };

    const { cart, registrations } = loaded;
    if (cart.status === "paid") return { ok: false, problems: ["That cart is already paid."] };
    if (cart.status === "void") return { ok: false, problems: ["That cart was voided."] };
    if (cart.totalCents <= 0) {
      return { ok: false, problems: ["There is nothing owed on that cart."] };
    }

    const to = registrations.find((r) => r.email)?.email;
    if (!to) {
      return {
        ok: false,
        problems: ["There is no email address on the registrations this cart covers."],
      };
    }

    /**
     * A top-up's line items describe the whole entry, most of it paid for weeks
     * ago, so itemizing them against a total of the difference would read as a
     * bill for the entire registration at the price of the change. Same
     * reasoning as `sendCartConfirmation`.
     */
    const isTopUp = Boolean(cart.parentCartId);
    const lineItems = isTopUp ? [] : registrations.flatMap((r) => r.lineItems);

    const previous = cart.invoices ?? [];
    const settings = await getSettings(year);
    const now = new Date().toISOString();

    const result = await sendMail({
      to,
      content: invoiceDue({
        year,
        participantNames: registrations.map((r) => `${r.firstName} ${r.lastName}`.trim()),
        amountCents: cart.totalCents,
        lineItems,
        payUrl: await absoluteUrl(`/register/checkout/${cartId}`),
        isTopUp,
        ...(previous.length ? { previouslySentOn: previous[0].sentAt.slice(0, 10) } : {}),
        contactEmail: settings?.contactEmail ?? "organiser@example.org",
      }),
      flow: "invoice",
      relatedDoc: `carts/${cartId}`,
      ...(process.env.ADMIN_EMAIL ? { bcc: process.env.ADMIN_EMAIL } : {}),
      year,
    });

    /**
     * Recorded whether or not Resend accepted it, because the record is of the
     * *asking*. `sendMail` never throws and always writes to `mailLog`, so a
     * failure is visible there with its reason; an invoice missing from the cart
     * because the send failed would leave an organizer unable to tell "we never
     * asked" from "we asked and it bounced".
     */
    const record: InvoiceRecord = {
      sentAt: now,
      sentBy: guard.session.email,
      toEmail: to,
      amountCents: cart.totalCents,
    };
    // Newest first, so `previous[0]` above is the most recent attempt.
    await root
      .collection("carts")
      .doc(cartId)
      .update({ invoices: [record, ...previous], updatedAt: now });

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "invoice.sent",
      target: `carts/${cartId}`,
      note:
        `${formatCents(cart.totalCents)} to ${to}` +
        (previous.length ? `, asked ${previous.length + 1} times now` : "") +
        (result.sent
          ? "."
          : wasHeld(result)
            ? " — held, mail is paused."
            : ` — the send failed: ${result.error}`),
    });

    // A held invoice is not a failed one. Reporting it as failed makes an
    // organizer chase a delivery problem that does not exist, and — because
    // this also writes the audit note above — records the lie permanently.
    if (result.sent || wasHeld(result)) return { ok: true };
    return {
      ok: false,
      problems: [`Recorded, but the email did not go out: ${result.error}. See the mail log.`],
    };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}

export interface OpenFlag {
  registrationId: string;
  name: string;
  dojoId: string;
  flag: RegistrationFlag;
}

export interface PendingRefund {
  cartId: string;
  index: number;
  amountCents: number;
  reason: string;
  requestedAt: string;
  requestedBy: string;
  participantNames: string[];
}

/** An unpaid cart somebody should be asked about. */
export interface OwedCart {
  cartId: string;
  amountCents: number;
  /** True for the difference an edit created, rather than a first registration. */
  isTopUp: boolean;
  createdAt: string;
  participantNames: string[];
  /** The first registration on it, for linking to a desk. */
  registrationId?: string;
  /** How many times an invoice has gone out, and when the last one did. */
  invoiceCount: number;
  lastInvoicedAt?: string;
  /** Every entry on this cart is cancelled or withdrawn — chasing it is wrong. */
  allEnded: boolean;
}

export interface QueueMoney {
  /** Refunds an organizer has actually sent and recorded. */
  refundedCents: number;
  refundedCount: number;
  /** Requested and not yet sent — the same set as `refunds`. */
  refundPendingCents: number;
}

/** Everything waiting on an organizer, for the queue at the top of the table. */
export async function getAdminQueue(year: string): Promise<{
  flags: OpenFlag[];
  refunds: PendingRefund[];
  owed: OwedCart[];
  money: QueueMoney;
}> {
  try {
    const root = tournamentRef(year);
    const [registrationSnap, cartSnap] = await Promise.all([
      root.collection("registrations").get(),
      root.collection("carts").get(),
    ]);

    const registrations = registrationSnap.docs.map(
      (d) => ({ id: d.id, ...d.data() }) as Registration
    );
    const nameById = new Map(
      registrations.map((r) => [r.id, `${r.firstName} ${r.lastName}`.trim()])
    );
    const statusById = new Map(registrations.map((r) => [r.id, r.status]));

    const flags = registrations.flatMap((r) =>
      (r.flags ?? [])
        .filter((f) => !f.resolvedAt)
        .map<OpenFlag>((flag) => ({
          registrationId: r.id,
          name: nameById.get(r.id) ?? "(no name)",
          dojoId: r.dojoId,
          flag,
        }))
    );

    const carts = cartSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Cart);

    const refunds = carts.flatMap((cart) =>
      (cart.payment?.refunds ?? [])
        .map((refund, index) => ({ refund, index }))
        .filter(({ refund }) => !refund.completedAt)
        .map<PendingRefund>(({ refund, index }) => ({
          cartId: cart.id,
          index,
          amountCents: refund.amountCents,
          reason: refund.reason,
          requestedAt: refund.requestedAt,
          requestedBy: refund.requestedBy,
          participantNames: (cart.registrationIds ?? [])
            .map((id) => nameById.get(id))
            .filter((n): n is string => Boolean(n)),
        }))
    );

    /**
     * What is owed, cart by cart.
     *
     * Per cart rather than per person, because a cart is what gets paid: a family
     * of three is one payment link, and three rows saying "$68 owed" would be
     * three ways to ask for the same money.
     *
     * A cart whose every entry has been cancelled is listed but marked, rather
     * than hidden. Hidden, it becomes money the outstanding total counts and
     * nobody can see; marked, an organizer can see that the right action is to
     * void it rather than to chase it.
     */
    const owed = carts
      .filter((c) => c.status !== "paid" && c.status !== "void" && c.totalCents > 0)
      .map<OwedCart>((cart) => {
        const ids = cart.registrationIds ?? [];
        const invoices = cart.invoices ?? [];
        return {
          cartId: cart.id,
          amountCents: cart.totalCents,
          isTopUp: Boolean(cart.parentCartId),
          createdAt: cart.createdAt,
          participantNames: ids
            .map((id) => nameById.get(id))
            .filter((n): n is string => Boolean(n)),
          ...(ids[0] ? { registrationId: ids[0] } : {}),
          invoiceCount: invoices.length,
          ...(invoices[0] ? { lastInvoicedAt: invoices[0].sentAt } : {}),
          allEnded:
            ids.length > 0 &&
            ids.every((id) => {
              const status = statusById.get(id);
              return status === "cancelled" || status === "withdrawn";
            }),
        };
      })
      // Never invoiced first, then oldest — the ones nobody has asked about are
      // the ones this list exists for.
      .sort(
        (a, b) =>
          a.invoiceCount - b.invoiceCount || a.createdAt.localeCompare(b.createdAt)
      );

    const completed = carts.flatMap((c) =>
      (c.payment?.refunds ?? []).filter((r) => r.completedAt)
    );

    return {
      flags: flags.sort((a, b) => a.flag.raisedAt.localeCompare(b.flag.raisedAt)),
      refunds: refunds.sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)),
      owed,
      money: {
        refundedCents: completed.reduce((sum, r) => sum + r.amountCents, 0),
        refundedCount: completed.length,
        refundPendingCents: refunds.reduce((sum, r) => sum + r.amountCents, 0),
      },
    };
  } catch {
    return {
      flags: [],
      refunds: [],
      owed: [],
      money: { refundedCents: 0, refundedCount: 0, refundPendingCents: 0 },
    };
  }
}
