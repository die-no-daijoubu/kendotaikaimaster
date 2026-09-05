import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { recordAudit } from "@/lib/audit";
import { getMatches } from "@/lib/brackets-admin";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { today } from "@/lib/dates";
import { sendMail } from "@/lib/mail";
import {
  describeCascade,
  reinstateSeatsFromDesk,
  withdrawSeatsFromDesk,
} from "@/lib/matches-admin";
import { registrationReinstated, registrationWithdrawn } from "@/lib/mail-templates";
import { competingDivisionIds } from "@/lib/participation";
import { formatCents } from "@/lib/pricing";
import {
  cartMoney,
  deskLatitude,
  planRefund,
  proposedRefundCents,
  refundableCents,
  sharedUnpaidCartIds,
  voidableCartIds,
  withdrawalExceptions,
  withdrawalPolicy,
  type CartMoney,
  type WithdrawalPolicy,
} from "@/lib/registration-changes";
import { applyRegistrationChange, type EditResult } from "@/lib/registration-edit";
import { requireAdmin } from "@/lib/roles";
import {
  editOverrideSchema,
  problems,
  registrationDeskSchema,
  reinstateSchema,
  withdrawalSchema,
} from "@/lib/schemas";
import { removeFromTeamInBatch } from "@/lib/teams";
import { getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";
import type {
  Bracket,
  Cart,
  ManualPaymentMethod,
  Registration,
  RegistrationWithdrawal,
  Team,
} from "@/types";

/**
 * The organizer's desk: one registration, and everything that can be done to it.
 *
 * **It is not the registrant's path with a different guard**, and the difference
 * is not one check. The registrant's form refuses when no window is open, offers
 * only what is on sale, cannot move somebody between dojos and has no notion of
 * ending an entry. An organizer edits in April because April is when the
 * changes arrive, moves people between dojos and divisions, cancels, drops and
 * reinstates. Merging the two would have given the organizer the registrant's
 * refusal — which is exactly the bug this session exists to fix, recorded as
 * Found against a real registration.
 *
 * What the two *do* share is the core: pricing, the top-up cart, the refund
 * request, the field-level audit entry and the email. That lives in
 * `lib/registration-edit.ts` and is called from here with a different policy,
 * because two copies of the append-only money rule is how they come to disagree.
 *
 * Everything here is `requireAdmin`-gated inside the function rather than
 * relying on the page that rendered the form. A Server Function is a public POST
 * routed to whatever path it was declared on.
 */

export type DeskResult = { ok: true; note?: string } | { ok: false; problems: string[] };

const fail = (...messages: string[]): DeskResult => ({ ok: false, problems: messages });

// ─────────────────────────────────────────────────────────────────────────────
// Reading
// ─────────────────────────────────────────────────────────────────────────────

/** One of this person's carts, as the desk's money panel shows it. */
export interface DeskCart {
  id: string;
  status: Cart["status"];
  totalCents: number;
  paidCents: number;
  refundedCents: number;
  createdAt: string;
  /** The difference an edit created, rather than the original registration. */
  isTopUp: boolean;
  /** Shared with somebody else — a family paying together. */
  sharedWith: number;
  invoiceCount: number;
  lastInvoicedAt?: string;
  manualMethod?: ManualPaymentMethod;
}

/** The money and consequences the desk shows beside one registration. */
export interface DeskContext {
  /** Every cart naming this registration, in the shape the refund rules take. */
  carts: CartMoney[];
  /** The same carts, with what the screen needs to show and invoice them. */
  cartRows: DeskCart[];
  /** Unpaid, non-void carts naming them — what is still owed. */
  owedCents: number;
  /** What could still be sent back across their paid carts. */
  refundableCents: number;
  /** What cancelling would propose refunding. */
  proposedRefundCents: number;
  policy: WithdrawalPolicy;
  /** Carts that would be voided by a withdrawal, and ones that would not. */
  voidableCartIds: string[];
  sharedUnpaidCartIds: string[];
  /** Teams in their team division, for the assignment picker. */
  teams: { id: string; name: string; memberCount: number; dojoIds: string[] }[];
  currentTeamName?: string;
  /** Their divisions that already have a bracket, and what a withdrawal costs. */
  drawnDivisions: DrawnDivision[];
}

/**
 * One of their divisions that has already been drawn.
 *
 * Carries what the cascade would do, because the desk names a consequence
 * before the button is pressed rather than reporting it afterwards. The counts
 * are the same three `classifyForWithdrawal` produces on `/admin/brackets` —
 * derived here from the same matches rather than stored, so they cannot go
 * stale against a draw that moved on.
 */
export interface DrawnDivision {
  id: string;
  status: string;
  /**
   * Their seat, when the draw names them by registration. Absent in a team
   * division, where the seat is the team — which is exactly why withdrawing one
   * member never scratches it.
   */
  entrantId?: string;
  /** Already marked, and by which screen. See `BracketWithdrawal.source`. */
  seatWithdrawn?: "desk" | "hand";
  /** Unfought matches a withdrawal would settle as walkovers. */
  walkovers: number;
  /** Unfought matches whose opponent is still a placeholder — left alone. */
  pending: number;
  /** Matches already fought. Those results stand whatever happens here. */
  fought: number;
}

export async function getDeskContext(
  year: string,
  registration: Registration
): Promise<DeskContext> {
  const root = tournamentRef(year);
  const settings = await getSettings(year);

  let carts: CartMoney[] = [];
  let cartRows: DeskCart[] = [];
  let teams: Team[] = [];
  const drawnDivisions: DrawnDivision[] = [];

  try {
    const divisionIds = [registration.individualDivisionId, registration.teamDivisionId].filter(
      (id): id is string => Boolean(id)
    );

    const [cartSnap, teamSnap, bracketSnaps] = await Promise.all([
      // Not a `where("registrationIds", "array-contains")`: that needs an index
      // this project does not have, and the year holds ~150 carts. The desk is
      // opened one person at a time.
      root.collection("carts").get(),
      registration.teamDivisionId
        ? root.collection("teams").where("divisionId", "==", registration.teamDivisionId).get()
        : null,
      divisionIds.length
        ? root.firestore.getAll(...divisionIds.map((id) => root.collection("brackets").doc(id)))
        : [],
    ]);

    const mine = cartSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Cart)
      .filter((c) => (c.registrationIds ?? []).includes(registration.id));

    carts = mine.map(cartMoney);
    cartRows = mine
      .map<DeskCart>((cart) => {
        const money = cartMoney(cart);
        const invoices = cart.invoices ?? [];
        return {
          id: cart.id,
          status: cart.status,
          totalCents: cart.totalCents,
          paidCents: money.paidCents,
          refundedCents: money.refundedCents,
          createdAt: cart.createdAt,
          isTopUp: Boolean(cart.parentCartId),
          sharedWith: Math.max(0, (cart.registrationIds ?? []).length - 1),
          invoiceCount: invoices.length,
          ...(invoices[0] ? { lastInvoicedAt: invoices[0].sentAt } : {}),
          ...(cart.payment?.manualMethod ? { manualMethod: cart.payment.manualMethod } : {}),
        };
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    teams = (teamSnap?.docs ?? []).map((d) => ({ id: d.id, ...d.data() }) as Team);

    for (const snap of bracketSnaps) {
      if (!snap.exists) continue;
      const bracket = { id: snap.id, ...snap.data() } as Bracket;
      const entrant = (bracket.entrants ?? []).find((e) => e.registrationId === registration.id);

      let walkovers = 0;
      let pending = 0;
      let fought = 0;
      if (entrant) {
        for (const match of await getMatches(year, bracket.id)) {
          const side =
            match.red.entrantId === entrant.id
              ? "red"
              : match.white.entrantId === entrant.id
                ? "white"
                : null;
          if (!side) continue;
          if (match.state === "completed" || match.override || match.forfeit) fought += 1;
          else if ((side === "red" ? match.white : match.red).entrantId) walkovers += 1;
          else pending += 1;
        }
      }

      drawnDivisions.push({
        id: bracket.id,
        status: bracket.status ?? "draft",
        ...(entrant ? { entrantId: entrant.id } : {}),
        ...(entrant?.withdrawn
          ? { seatWithdrawn: entrant.withdrawn.source === "desk" ? "desk" : "hand" }
          : {}),
        walkovers,
        pending,
        fought,
      });
    }
  } catch {
    // A desk that cannot reach Firestore still renders the registration it was
    // handed; the money panel simply says nothing rather than throwing.
    cartRows = [];
  }

  const owedCents = carts
    .filter((c) => c.status !== "paid" && c.status !== "void")
    .reduce((sum, c) => sum + c.totalCents, 0);

  const currentTeam = registration.teamId
    ? teams.find((t) => t.id === registration.teamId)
    : undefined;

  return {
    carts,
    cartRows,
    owedCents,
    refundableCents: refundableCents(registration.id, carts),
    proposedRefundCents: proposedRefundCents(registration, carts),
    policy: withdrawalPolicy(settings?.registrationWindows ?? [], today()),
    voidableCartIds: voidableCartIds(registration.id, carts),
    sharedUnpaidCartIds: sharedUnpaidCartIds(registration.id, carts),
    teams: teams
      .map((t) => ({
        id: t.id,
        name: t.name,
        memberCount: (t.members ?? []).length,
        dojoIds: t.dojoIds ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    ...(currentTeam ? { currentTeamName: currentTeam.name } : {}),
    drawnDivisions,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Editing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * An organizer changing somebody's registration.
 *
 * Three differences from the registrant's call, all stated in the policy rather
 * than inferred from the session:
 *
 *   - `requireOpenWindow: false`. Editing after the deadline is the job.
 *   - `override`, when the organizer has supplied a reason. It waives rule 2 —
 *     what the window open *now* would sell.
 *   - `latitude`, from `deskLatitude(role)`. It waives the *availability* half
 *     of rule 1 — what the window this entry is priced at would have sold — and
 *     is an admin's. Nothing waives the other half: a thing with no price
 *     is refused however senior the person asking.
 *
 * The role is read from the session and turned into a policy here, once, rather
 * than checked wherever a rule bites. `updateRegistrationAsOrganizer` is the
 * only place a role becomes latitude; `applyRegistrationChange` never learns
 * who called it, which is what keeps its rules readable from its own body.
 */
export async function updateRegistrationAsOrganizer(
  registrationId: unknown,
  input: unknown,
  override: unknown
): Promise<EditResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  if (typeof registrationId !== "string" || !registrationId) {
    return { ok: false, problems: ["Missing registration"] };
  }

  const parsed = registrationDeskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  let permission: { reason: string } | undefined;
  if (override != null) {
    const parsedOverride = editOverrideSchema.safeParse(override);
    if (!parsedOverride.success) return { ok: false, problems: problems(parsedOverride.error) };
    permission = { reason: parsedOverride.data.reason };
  }

  const latitude = deskLatitude(guard.session.staff?.role);

  return applyRegistrationChange(
    registrationId,
    parsed.data,
    { actorEmail: guard.session.email, actorKind: "staff" },
    {
      requireOpenWindow: false,
      ...(permission ? { override: permission } : {}),
      latitude,
    }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Ending an entry, and putting it back
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Cancel or drop a registration.
 *
 * Nothing about what they signed up for is rewritten — days, divisions, meals and
 * line items all stay. The record of what somebody entered is not the record of
 * whether they came, and blanking the first would leave an organizer looking at a
 * cancelled entry with no way to see what had been cancelled.
 *
 * The money, in the order it matters:
 *
 *   1. **A refund is a request appended to a cart that really took money.**
 *      `planRefund` spreads the amount across the paid carts oldest-first, up to
 *      each one's headroom, and refuses outright if more is asked for than ever
 *      came in. No reason makes that acceptable — it is not an exception, it is
 *      arithmetic.
 *   2. **Unpaid carts covering only this entry are voided.** Nobody owes them
 *      now, and leaving them would keep the outstanding total chasing somebody
 *      who has withdrawn. A cart shared with a sibling is left alone: voiding it
 *      would remove the thing that pays for their entry too.
 *   3. **Paid carts are never touched.** Append-only.
 *
 * They come off any team, because a team of five that quietly has four is
 * discovered at the court table.
 *
 * **And the draw follows.** Any division of theirs that has already been drawn
 * has their seat marked withdrawn, and unfought matches whose opponent is
 * already known are settled as walkovers — the same rules `/admin/brackets`
 * applies, because it is the same act reached from the other end.
 * an organizer who has just dropped somebody from Sunday should not have to
 * remember a second screen, and forgetting it is how a withdrawn competitor
 * reaches a bracket sheet.
 */
export async function withdrawRegistration(
  registrationId: unknown,
  input: unknown
): Promise<DeskResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  if (typeof registrationId !== "string" || !registrationId) return fail("Missing registration");

  const parsed = withdrawalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };
  const { kind, refundCents, reason } = parsed.data;

  const year = await getTournamentYear();
  const root = tournamentRef(year);
  const settings = await getSettings(year);

  try {
    const registrationRef = root.collection("registrations").doc(registrationId);
    const snap = await registrationRef.get();
    if (!snap.exists) return fail("That registration could not be found.");

    const registration = { id: snap.id, ...snap.data() } as Registration;
    if (registration.status === "cancelled" || registration.status === "withdrawn") {
      return fail("That registration has already been ended.");
    }

    const cartSnap = await root.collection("carts").get();
    const carts = cartSnap.docs
      .map((d) => cartMoney({ id: d.id, ...d.data() } as Cart))
      .filter((c) => c.registrationIds.includes(registrationId));

    const { allocations, unallocatedCents } = planRefund(registrationId, refundCents, carts);
    if (unallocatedCents > 0) {
      return fail(
        `Only ${formatCents(refundableCents(registrationId, carts))} can be refunded — that is what came in on this entry's payments, less what has already been refunded. Nothing here can send back money the tournament never received.`
      );
    }

    const policy = withdrawalPolicy(settings?.registrationWindows ?? [], today());
    const exceptions = withdrawalExceptions(policy, { kind, refundCents });
    const voidable = voidableCartIds(registrationId, carts);

    const stamp = new Date().toISOString();
    const withdrawal: RegistrationWithdrawal = {
      at: stamp,
      by: guard.session.email,
      reason,
      refundRequestedCents: refundCents,
      previousStatus: registration.status,
      ...(exceptions.length ? { exceptions } : {}),
      ...(voidable.length ? { voidedCartIds: voidable } : {}),
    };

    const batch = root.firestore.batch();

    batch.update(registrationRef, {
      status: kind,
      withdrawal,
      // Off any team, and the team's derived fields recomputed with them gone.
      ...(registration.teamId ? { teamId: FieldValue.delete() } : {}),
      updatedAt: stamp,
    });

    if (registration.teamId) {
      await removeFromTeamInBatch(root, registration.teamId, registrationId, stamp, batch);
    }

    for (const allocation of allocations) {
      const cartRef = root.collection("carts").doc(allocation.cartId);
      const cart = (await cartRef.get()).data() as Cart | undefined;
      if (!cart?.payment) continue;
      batch.update(cartRef, {
        "payment.refunds": [
          ...(cart.payment.refunds ?? []),
          {
            amountCents: allocation.amountCents,
            reason: `${kind === "cancelled" ? "Registration cancelled" : "Withdrawn"}: ${reason}`,
            requestedBy: guard.session.email,
            requestedAt: stamp,
          },
        ],
        updatedAt: stamp,
      });
    }

    for (const cartId of voidable) {
      batch.update(root.collection("carts").doc(cartId), { status: "void", updatedAt: stamp });
    }

    await batch.commit();

    // Their divisions as the registration still names them: cancelling does not
    // rewrite what somebody entered, so this is the list even now. Team
    // divisions are included and harmless — a team's seat carries no
    // `registrationId`, so the cascade cannot reach it.
    // Outside the batch and outside the failure path above: the withdrawal has
    // already committed and is right. A bracket that could not be reached is a
    // shortfall to record, not a reason to tell an organizer their cancellation
    // failed — `/admin/brackets` still shows the seat in the draw either way.
    let cascade: Awaited<ReturnType<typeof withdrawSeatsFromDesk>> = [];
    let cascadeFailure = "";
    try {
      cascade = await withdrawSeatsFromDesk(
        year,
        registrationId,
        competingDivisionIds(registration),
        { reason, byEmail: guard.session.email, at: stamp }
      );
    } catch (err) {
      cascadeFailure = `The bracket could not be updated: ${
        err instanceof Error ? err.message : String(err)
      } Mark the seat on Brackets.`;
    }

    const shared = sharedUnpaidCartIds(registrationId, carts);
    const note = [
      kind === "cancelled" ? "Cancelled." : "Dropped.",
      reason,
      refundCents > 0
        ? `Refund of ${formatCents(refundCents)} requested across ${allocations.length} payment(s).`
        : "No refund.",
      voidable.length ? `${voidable.length} unpaid cart(s) voided.` : "",
      shared.length
        ? `${shared.length} unpaid cart(s) left alone because they cover somebody else too.`
        : "",
      describeCascade(cascade),
      cascadeFailure,
      exceptions.length ? `Exception: ${exceptions.join(" ")}` : "",
    ]
      .filter(Boolean)
      .join(" ");

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: kind === "cancelled" ? "registration.cancelled" : "registration.withdrawn",
      target: `registrations/${registrationId}`,
      changes: [{ field: "Status", from: registration.status, to: kind }],
      note,
    });

    // The registrant is told. A silent cancellation is somebody turning up to a
    // hall where nobody is expecting them.
    await sendMail({
      to: registration.email,
      content: registrationWithdrawn({
        year,
        participantName: `${registration.firstName} ${registration.lastName}`.trim(),
        kind,
        ...(refundCents > 0 ? { refundDueCents: refundCents } : {}),
        contactEmail: settings?.contactEmail ?? "organiser@example.org",
      }),
      flow: kind === "cancelled" ? "registration-cancelled" : "registration-withdrawn",
      relatedDoc: `registrations/${registrationId}`,
      ...(process.env.ADMIN_EMAIL ? { bcc: process.env.ADMIN_EMAIL } : {}),
      year,
    });

    return { ok: true, note };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/**
 * Put a cancelled entry back.
 *
 * The status returns to `withdrawal.previousStatus` — stored at the time rather
 * than re-derived, because whether somebody was confirmed depends on carts that
 * may since have been voided, and guessing would quietly confirm an unpaid entry.
 *
 * A refund already requested or sent is **not** reversed, and a cart voided when
 * they dropped stays void. Both are financial records. What that leaves is an
 * entry that is live again and may be unpaid, which is the honest state — the
 * result says so, the email says so, and issuing the invoice is's.
 *
 * **The bracket seats this app marked are lifted; nothing else is.** A seat an
 * organizer marked at the court table stays marked — reinstating a registration
 * is a statement about paperwork, and the person is still not in the hall. Any
 * walkover already recorded stands too: it is a result, and each one is undone
 * individually on Matches. That is the half of reasoning that was
 * right, kept by making the cascade reversible rather than by refusing to have
 * one.
 */
export async function reinstateRegistration(
  registrationId: unknown,
  input: unknown
): Promise<DeskResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  if (typeof registrationId !== "string" || !registrationId) return fail("Missing registration");

  const parsed = reinstateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const root = tournamentRef(year);
  const settings = await getSettings(year);

  try {
    const registrationRef = root.collection("registrations").doc(registrationId);
    const snap = await registrationRef.get();
    if (!snap.exists) return fail("That registration could not be found.");

    const registration = { id: snap.id, ...snap.data() } as Registration;
    if (registration.status !== "cancelled" && registration.status !== "withdrawn") {
      return fail("That registration is already live.");
    }

    const previous = registration.withdrawal?.previousStatus ?? "awaiting-payment";
    const stamp = new Date().toISOString();

    await registrationRef.update({
      status: previous,
      withdrawal: FieldValue.delete(),
      updatedAt: stamp,
    });

    const cartSnap = await root.collection("carts").get();
    const carts = cartSnap.docs
      .map((d) => cartMoney({ id: d.id, ...d.data() } as Cart))
      .filter((c) => c.registrationIds.includes(registrationId));
    const owedCents = carts
      .filter((c) => c.status !== "paid" && c.status !== "void")
      .reduce((sum, c) => sum + c.totalCents, 0);
    const voided = registration.withdrawal?.voidedCartIds ?? [];

    let lifted: Awaited<ReturnType<typeof reinstateSeatsFromDesk>> = [];
    let cascadeFailure = "";
    try {
      lifted = await reinstateSeatsFromDesk(
        year,
        registrationId,
        competingDivisionIds(registration)
      );
    } catch (err) {
      cascadeFailure = `The bracket could not be updated: ${
        err instanceof Error ? err.message : String(err)
      } Their seat is still marked withdrawn — clear it on Brackets.`;
    }

    const note = [
      `Reinstated as ${previous}.`,
      parsed.data.reason,
      voided.length
        ? `${voided.length} cart(s) voided at the time stay void — re-issue what is owed.`
        : "",
      owedCents > 0 ? `${formatCents(owedCents)} outstanding.` : "",
      registration.withdrawal?.refundRequestedCents
        ? `A refund of ${formatCents(registration.withdrawal.refundRequestedCents)} was requested and is not reversed here.`
        : "",
      lifted
        .map(
          (l) =>
            `${l.divisionName}: back in the draw` +
            (l.walkoversStanding
              ? `, ${l.walkoversStanding} recorded walkover(s) still stand — clear each on Matches`
              : "") +
            "."
        )
        .join(" "),
      cascadeFailure,
    ]
      .filter(Boolean)
      .join(" ");

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "registration.reinstated",
      target: `registrations/${registrationId}`,
      changes: [{ field: "Status", from: registration.status, to: previous }],
      note,
    });

    await sendMail({
      to: registration.email,
      content: registrationReinstated({
        year,
        participantName: `${registration.firstName} ${registration.lastName}`.trim(),
        ...(owedCents > 0 ? { amountDueCents: owedCents } : {}),
        manageUrl: await absoluteUrl("/register/manage"),
        contactEmail: settings?.contactEmail ?? "organiser@example.org",
      }),
      flow: "registration-reinstated",
      relatedDoc: `registrations/${registrationId}`,
      ...(process.env.ADMIN_EMAIL ? { bcc: process.env.ADMIN_EMAIL } : {}),
      year,
    });

    return { ok: true, note };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}
