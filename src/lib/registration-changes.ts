import { formatLong } from "@/lib/dates";
import type { PricingGate, PricingLatitude } from "@/lib/pricing";
import { activeWindow, resolveRegistrationState } from "@/lib/registration-window";
import { hasRole } from "@/lib/roles-client";
import type {
  Cart,
  Cents,
  DateString,
  EventDay,
  MealSelection,
  PriceItem,
  RegistrationStatus,
  RegistrationWindow,
  StaffRole,
} from "@/types";

/**
 * The rules a change to an existing registration has to obey — pure, so
 * `npm run verify:desk` can check every one of them without a window being open
 * and without waiting for March.
 *
 * The money rules themselves live at the top of `lib/registration-edit.ts` and
 * are unchanged by anything here. What this file holds is the three questions
 * that used to be answerable only inside a server function, and that an
 * organizer's screen now has to ask as well:
 *
 *   1. **What is being added that cannot be sold any more?** Rule 2 of the edit
 *      path, moved out here so it can be checked and so an organizer can be told
 *      precisely what they are overriding.
 *   2. **Is ending this entry a cancellation or a drop?** The difference is a
 *      refund, and the answer is a date.
 *   3. **What can actually be refunded, and against which payment?** Financial
 *      records are append-only, so a refund is a *request* appended to a cart
 *      that really took money — never a rewrite, and never more than came in.
 *   4. **Which of those refusals may be waived, and by whom?** One table rather
 *      than a role check per rule, because a permission model spread across
 *      four call sites is a permission model nobody can state.
 */

// ─────────────────────────────────────────────────────────────────────────────
// 1. What may still be added
// ─────────────────────────────────────────────────────────────────────────────

function mealKey(meal: MealSelection): string {
  return `${meal.priceItemId}:${meal.optionId ?? ""}`;
}

export interface AdditionInput {
  before: { dayIds: string[]; meals: MealSelection[] };
  after: { dayIds: string[]; meals: MealSelection[] };
  /**
   * The window open **now**, or null when nothing is. Null is not an error on
   * the organizer's path — it is March, and it means nothing is for sale.
   */
  current: RegistrationWindow | null;
  items: PriceItem[];
  days: EventDay[];
}

/**
 * Things being *added* that the window open right now would not sell.
 *
 * Prices come from the past — an edit is priced at the window the registration
 * was made in — but availability comes from the present. Catering is ordered
 * from the head count at the regular deadline, so a meal added afterwards is a
 * meal nobody bought, and a day the current window does not sell is a day that
 * is no longer for sale.
 *
 * Removals are always allowed and never appear here. Neither does a quantity
 * going *down*: dropping one of two dinners is a removal, not a purchase.
 *
 * The returned sentences are the whole point of it returning sentences rather
 * than a boolean — on the organizer's path they are what gets recorded as the
 * exception that was granted, verbatim.
 */
export function additionProblems(input: AdditionInput): string[] {
  const { before, after, current, items, days } = input;
  const found: string[] = [];

  const dayLabel = (id: string) => days.find((d) => d.id === id)?.label.split("—")[0].trim() ?? id;
  const closed = "registration has closed";

  const had = new Set(before.dayIds);
  for (const dayId of after.dayIds) {
    if (had.has(dayId)) continue;
    if (!current) {
      found.push(`${dayLabel(dayId)} can no longer be added — ${closed}.`);
      continue;
    }
    if (!current.allowedDayIds.includes(dayId)) {
      found.push(
        `${dayLabel(dayId)} can no longer be added — ${current.label.toLowerCase()} does not sell it.`
      );
    }
  }

  if (!current?.mealsEnabled) {
    const hadMeals = new Map(before.meals.map((m) => [mealKey(m), m.quantity]));
    for (const meal of after.meals) {
      const previous = hadMeals.get(mealKey(meal)) ?? 0;
      if (meal.quantity <= previous) continue;
      const label = items.find((i) => i.id === meal.priceItemId)?.label ?? meal.priceItemId;
      found.push(
        current
          ? `${label} can no longer be added — catering was ordered from the numbers at the deadline.`
          : `${label} can no longer be added — ${closed} and catering is already ordered.`
      );
    }
  }

  return found;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1b. What an admin may do that staff may not
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The desk's latitude, by role — the whole of it, in one table.
 *
 * ## The two rules, and who bends which
 *
 * An edit obeys two rules (stated at the top of `lib/registration-edit.ts`).
 * **Rule 2** is availability *now*: what the currently open window would sell.
 * Any **admin** may waive it with a recorded reason, because editing after the
 * deadline is the job and March is when the changes arrive.
 *
 * **Rule 1** is the *original* window — the one this entry is priced at. Until
 * this table existed nobody could bend it, and that produced the refusal the
 * organizer hit: a bypass that asked for a reason and then said no anyway,
 * which teaches an organizer the app cannot be trusted at the moment they most
 * need it. An **admin** may now bend its three availability gates.
 *
 * The table draws a line — staff working the desk cannot bend rule 1 — and it
 * is drawn at admin, because there is no rung above admin to draw it at.
 *
 * ## What no role gets
 *
 * `"no-price"` and `"no-window"` are absent from every row on purpose. They are
 * not rules being enforced — they are the app having no figure to charge. Let
 * one of those through and the result is a free entry nobody decided to give
 * away, which is worse than a refusal. That is the load-bearing half of rule 1
 * and it is unchanged by any of this.
 *
 * ## Why a table and not a check at each site
 *
 * `ChangePolicy` already takes what the caller may do rather than inspecting
 * who the caller is. This is the same idea one level up: the difference between
 * staff and an admin is stated once, checkable by `verify:desk` without a
 * session, and readable by the screen so it can say *who* could allow something
 * instead of presenting a dead end.
 */
export function deskLatitude(role: StaffRole | undefined): PricingLatitude {
  if (!hasRole(role, "admin")) return {};
  return { daysOffSale: true, mealsAfterCatering: true, mealsWithoutTheDay: true };
}

/** The gates `deskLatitude` covers at its widest. Everything else is absolute. */
export const WAIVABLE_GATES: readonly PricingGate[] = [
  "day-off-sale",
  "meals-after-catering",
  "meal-day-not-attended",
] as const;

export function isWaivableGate(gate: PricingGate): boolean {
  return WAIVABLE_GATES.includes(gate);
}

/** One sentence for the desk, so the latitude is visible before it is used. */
export const ADMIN_LATITUDE_NOTE =
  "As an admin you can also add something the original window would not have sold — a day it " +
  "did not offer, a meal after its catering closed, or a meal for a day they are not attending. " +
  "It is charged at that window's list price; nothing is ever added free.";

// ─────────────────────────────────────────────────────────────────────────────
// 2. Cancelled, or dropped
// ─────────────────────────────────────────────────────────────────────────────

export type WithdrawalKind = Extract<RegistrationStatus, "cancelled" | "withdrawn">;

export const WITHDRAWAL_LABEL: Record<WithdrawalKind, string> = {
  cancelled: "Cancel — a refund is owed",
  withdrawn: "Drop — no refund",
};

export interface WithdrawalPolicy {
  /** What the date says this is. */
  kind: WithdrawalKind;
  /** The last day a cancellation still owes a refund, or null with no windows. */
  deadline: DateString | null;
  /** One sentence for the screen, saying which it is and why. */
  because: string;
}

/**
 * Cancelling before the deadline owes a refund; dropping after it does not.
 *
 * **The deadline is the close of the last registration window.** Not the
 * regular one, and not "while something is open": between the regular deadline
 * and the start of late registration nothing is on sale, and somebody pulling
 * out in that gap is plainly still a cancellation — the tournament has not spent
 * their fee. Once every window has shut, the catering is ordered, the program is
 * at the printer and the hall is booked from the head count that included them.
 *
 * A single monotone date, so the answer never goes backwards, and one an
 * organizer can state without opening the app: "refunds up to the final
 * registration deadline". It needs no configuration field of its own, which
 * matters — a separate refund-deadline setting is a field somebody forgets to
 * move when the dates change, and it would then disagree with the windows.
 *
 * This is a *proposal*. The organizer can choose the other, and then has to say
 * why; see `withdrawalExceptions`.
 */
export function withdrawalPolicy(
  windows: RegistrationWindow[],
  date: DateString
): WithdrawalPolicy {
  const state = resolveRegistrationState(windows, date);

  if (state.status === "unconfigured") {
    return {
      kind: "cancelled",
      deadline: null,
      because:
        "No registration windows are configured, so nothing says the money has been spent — this is treated as a cancellation.",
    };
  }

  const deadline = [...windows].map((w) => w.closesAt).sort().at(-1) ?? null;

  if (deadline && date > deadline) {
    return {
      kind: "withdrawn",
      deadline,
      because: `Registration closed on ${formatLong(deadline)}. After that the entry fee has been spent, so a drop owes nothing.`,
    };
  }

  return {
    kind: "cancelled",
    deadline,
    because: deadline
      ? `Registration is open until ${formatLong(deadline)}, so a cancellation owes a refund.`
      : "A cancellation owes a refund.",
  };
}

/**
 * How the organizer's choice departs from what the date proposed.
 *
 * Empty when it does not. Anything in here is a deliberate exception and is
 * recorded on the registration and in the audit entry — that is the whole
 * mechanism, and it is why the app never needs a switch that turns the rule off.
 */
export function withdrawalExceptions(
  policy: WithdrawalPolicy,
  chosen: { kind: WithdrawalKind; refundCents: Cents }
): string[] {
  const out: string[] = [];

  if (chosen.kind !== policy.kind) {
    out.push(
      chosen.kind === "cancelled"
        ? "Recorded as a cancellation although registration had closed."
        : "Recorded as a drop although registration was still open."
    );
  }
  if (chosen.kind === "withdrawn" && chosen.refundCents > 0) {
    out.push("A refund was requested on a drop, which normally owes nothing.");
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. What can be refunded, and against what
// ─────────────────────────────────────────────────────────────────────────────

/** As much of a cart as the refund arithmetic needs. */
export interface CartMoney {
  id: string;
  registrationIds: string[];
  status: Cart["status"];
  totalCents: Cents;
  /** What the payer was actually charged. Zero when nothing was taken. */
  paidCents: Cents;
  /** Already refunded or requested. Both count — a request is money spoken for. */
  refundedCents: Cents;
  createdAt: string;
}

export function cartMoney(cart: Cart): CartMoney {
  return {
    id: cart.id,
    registrationIds: cart.registrationIds ?? [],
    status: cart.status,
    totalCents: cart.totalCents,
    paidCents: cart.status === "paid" ? (cart.payment?.amountCents ?? 0) : 0,
    refundedCents: (cart.payment?.refunds ?? []).reduce((sum, r) => sum + r.amountCents, 0),
    createdAt: cart.createdAt,
  };
}

/** Paid carts naming this registration, oldest first — the original payment leads. */
function paidCartsFor(registrationId: string, carts: CartMoney[]): CartMoney[] {
  return carts
    .filter((c) => c.registrationIds.includes(registrationId) && c.paidCents > 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

const headroom = (cart: CartMoney) => Math.max(0, cart.paidCents - cart.refundedCents);

/** Every cent that could still be sent back on this entry's payments. */
export function refundableCents(registrationId: string, carts: CartMoney[]): Cents {
  return paidCartsFor(registrationId, carts).reduce((sum, c) => sum + headroom(c), 0);
}

/**
 * What to propose refunding when this entry is cancelled.
 *
 * `subtotalCents` is what the entry costs and therefore what cancelling it gives
 * back — capped by what actually came in, which is what stops a shared family
 * cart refunding one child's entry twice or refunding a waived sensei anything
 * at all. It is a proposal: the organizer sets the figure, because the honest
 * answer sometimes involves a conversation ("keep the lunch, we ordered it").
 */
export function proposedRefundCents(
  registration: { id: string; subtotalCents: Cents },
  carts: CartMoney[]
): Cents {
  return Math.min(registration.subtotalCents, refundableCents(registration.id, carts));
}

export interface RefundAllocation {
  cartId: string;
  amountCents: Cents;
}

/**
 * Spread a refund across the payments that can carry it.
 *
 * A refund request has to hang off a `PaymentRecord`, because that is the thing
 * an organizer opens in PayPal to send it. Somebody who registered and then
 * added a day has two paid carts, and a $60 refund may span both — so the amount
 * is allocated oldest-payment-first up to each one's headroom, deterministically.
 *
 * `unallocatedCents` is the part that has nowhere to go: more was asked for than
 * ever came in. It is returned rather than silently dropped or silently
 * over-allocated, and the caller refuses the whole withdrawal on it.
 */
export function planRefund(
  registrationId: string,
  amountCents: Cents,
  carts: CartMoney[]
): { allocations: RefundAllocation[]; unallocatedCents: Cents } {
  let left = Math.max(0, Math.floor(amountCents));
  const allocations: RefundAllocation[] = [];

  for (const cart of paidCartsFor(registrationId, carts)) {
    if (left <= 0) break;
    const take = Math.min(left, headroom(cart));
    if (take <= 0) continue;
    allocations.push({ cartId: cart.id, amountCents: take });
    left -= take;
  }

  return { allocations, unallocatedCents: left };
}

/**
 * Unpaid carts that die with this entry.
 *
 * Only ones covering *nobody else*. A cart naming three siblings is one payment
 * for three entries, and voiding it because one of them dropped out would cancel
 * the other two's registrations by removing the thing that pays for them. Those
 * are left alone and reported instead — the amount owed simply stops being
 * chased for the person who left, and the invoice for the rest is's.
 *
 * A paid cart is never touched. Money that arrived is a financial record, and
 * financial records are append-only.
 */
export function voidableCartIds(registrationId: string, carts: CartMoney[]): string[] {
  return carts
    .filter(
      (c) =>
        c.registrationIds.length === 1 &&
        c.registrationIds[0] === registrationId &&
        c.status !== "paid" &&
        c.status !== "void" &&
        c.paidCents === 0
    )
    .map((c) => c.id)
    .sort();
}

/** Unpaid carts that survive because somebody else is on them. */
export function sharedUnpaidCartIds(registrationId: string, carts: CartMoney[]): string[] {
  return carts
    .filter(
      (c) =>
        c.registrationIds.includes(registrationId) &&
        c.registrationIds.length > 1 &&
        c.status !== "paid" &&
        c.status !== "void"
    )
    .map((c) => c.id)
    .sort();
}

// ─────────────────────────────────────────────────────────────────────────────
// The window an edit is priced at
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A date that lands inside the window this registration was made in.
 *
 * `priceCart` resolves the window from a date rather than taking one, which is
 * what lets an organizer backdate an at-the-door entry — and is the same
 * mechanism that reproduces the original window's prices after every window has
 * closed. That is the half of the edit path that already worked in April; it
 * was only the refusal to open the form at all that did not.
 */
export function pricingDate(original: RegistrationWindow, now: DateString): DateString {
  if (now >= original.opensAt && now <= original.closesAt) return now;
  return original.closesAt;
}

/**
 * The window whose prices apply to this registration.
 *
 * Its own window if it still exists, otherwise whatever is open now, otherwise
 * the last one that ever was. The final fallback is what lets an organizer fix a
 * name in December; without it the answer is "this registration cannot be
 * re-priced", which is true of the arithmetic and useless to the person holding
 * the phone.
 */
export function pricingWindow(
  windows: RegistrationWindow[],
  windowId: string | undefined,
  now: DateString
): RegistrationWindow | null {
  const own = windows.find((w) => w.id === windowId);
  if (own) return own;
  const open = activeWindow(windows, now);
  if (open) return open;
  return [...windows].sort((a, b) => a.closesAt.localeCompare(b.closesAt)).at(-1) ?? null;
}
