/**
 * Checks the organizer's desk.
 *
 *   npm run verify:desk
 *
 * Everything here is a rule that only bites in March or April, which is
 * precisely why it is checked in August. Four groups:
 *
 *   - **What may still be added**, once the window that sold it has closed. This
 *     is the rule an organizer overrides, so it has to be exactly right about
 *     what it is refusing: a removal must never look like a purchase.
 *   - **Cancelled against dropped**, which is a date deciding whether a refund
 *     is owed, and the recorded exception when an organizer decides otherwise.
 *   - **The refund arithmetic.** Nothing in this app moves money, but it writes
 *     the request a human acts on, and a request for more than ever came in is
 *     the one mistake no reason makes acceptable.
 *   - **Participation**, the model decision this session made: who the hall's
 *     referees are, which reaches the shinpan board and the schedule's
 *     referee-availability check.
 */
import assert from "node:assert/strict";

import {
  additionProblems,
  cartMoney,
  deskLatitude,
  isWaivableGate,
  planRefund,
  pricingDate,
  pricingWindow,
  proposedRefundCents,
  refundableCents,
  sharedUnpaidCartIds,
  voidableCartIds,
  WAIVABLE_GATES,
  withdrawalExceptions,
  withdrawalPolicy,
} from "@/lib/registration-changes";
import {
  competingDivisionIds,
  competingIndividualDivisionId,
  competitionDayIds,
  derivesShinpan,
  divisionHold,
  isCompeting,
  LIVE_REGISTRATION_STATUSES,
  participationOf,
  participationProblems,
  participationWarnings,
} from "@/lib/participation";
import { deskProblems, deskDraftFrom, toDeskInput } from "@/lib/desk-form";
import { manualPaymentFee, takings } from "@/lib/pricing";
import {
  cartMovesWith,
  claimableBy,
  doorTakenBy,
  isDoorEntry,
  selectClaimable,
} from "@/lib/registration-claim";
import {
  duplicateRefusal,
  duplicatesNeedingAcknowledgement,
  findDuplicates,
} from "@/lib/registration-duplicates";
import {
  doorQuoteSchema,
  doorRegistrationSchema,
  editOverrideSchema,
  registrationDeskSchema,
  reinstateSchema,
  teamAssignmentSchema,
  withdrawalSchema,
} from "@/lib/schemas";
import { SEED_PRICE_ITEMS, SEED_SETTINGS } from "@/lib/seed/event";
import { SHINPAN_FLOOR_RANK_VALUE } from "@/lib/shinpan";
import { RANK_VALUE } from "@/types";

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split("\n")[0]}`);
  }
}

const DAYS = SEED_SETTINGS.days;
const ITEMS = SEED_PRICE_ITEMS;
const WINDOWS = SEED_SETTINGS.registrationWindows;
const REGULAR = WINDOWS.find((w) => w.id === "regular");
const LATE = WINDOWS.find((w) => w.id === "late");
const DOOR = WINDOWS.find((w) => w.id === "day-of");

const meal = (priceItemId, quantity = 1, optionId) => ({
  priceItemId,
  ...(optionId ? { optionId } : {}),
  quantity,
});

const additions = (before, after, current) =>
  additionProblems({ before, after, current, items: ITEMS, days: DAYS });

// ── What may still be added ─────────────────────────────────────────────────

check("a day the current window sells can be added", () => {
  const found = additions({ dayIds: ["sun"], meals: [] }, { dayIds: ["sun", "sat"], meals: [] }, REGULAR);
  assert.deepEqual(found, []);
});

check("a day the current window does not sell cannot", () => {
  // At the door sells the seminar only — the Sunday roster, brackets and
  // shinpan assignments are fixed by then.
  const found = additions({ dayIds: ["sat"], meals: [] }, { dayIds: ["sat", "sun"], meals: [] }, DOOR);
  assert.equal(found.length, 1);
  assert.match(found[0], /Sunday/);
  assert.match(found[0], /at the door/i);
});

check("keeping a day that is no longer on sale is not an addition", () => {
  // The case that would otherwise cost somebody a day they paid for: they
  // bought Sunday in February and an organizer corrects their phone number in
  // April.
  const found = additions(
    { dayIds: ["sat", "sun"], meals: [] },
    { dayIds: ["sat", "sun"], meals: [] },
    DOOR
  );
  assert.deepEqual(found, []);
});

check("removing a day is always free, whatever is open", () => {
  for (const current of [REGULAR, LATE, DOOR, null]) {
    const found = additions(
      { dayIds: ["fri", "sat", "sun"], meals: [] },
      { dayIds: ["sat"], meals: [] },
      current
    );
    assert.deepEqual(found, [], `refused a removal against ${current?.id ?? "no window"}`);
  }
});

check("with no window open, every addition is refused and says why", () => {
  const found = additions(
    { dayIds: ["sat"], meals: [] },
    { dayIds: ["sat", "sun"], meals: [meal("meal-sun-lunch")] },
    null
  );
  assert.equal(found.length, 2);
  assert.ok(
    found.every((f) => /registration has closed/.test(f)),
    found.join(" | ")
  );
});

check("a meal cannot be added once catering is closed", () => {
  const found = additions({ dayIds: ["sun"], meals: [] }, { dayIds: ["sun"], meals: [meal("meal-sun-lunch")] }, LATE);
  assert.equal(found.length, 1);
  assert.match(found[0], /Sunday lunch/);
  assert.match(found[0], /deadline/);
});

check("a meal can be added while the regular window is open", () => {
  const found = additions({ dayIds: ["sun"], meals: [] }, { dayIds: ["sun"], meals: [meal("meal-sun-lunch")] }, REGULAR);
  assert.deepEqual(found, []);
});

check("dropping one of two dinners is a removal, not a purchase", () => {
  const found = additions(
    { dayIds: ["sat"], meals: [meal("meal-sat-dinner", 2)] },
    { dayIds: ["sat"], meals: [meal("meal-sat-dinner", 1)] },
    LATE
  );
  assert.deepEqual(found, []);
});

check("going from one dinner to two is a purchase", () => {
  const found = additions(
    { dayIds: ["sat"], meals: [meal("meal-sat-dinner", 1)] },
    { dayIds: ["sat"], meals: [meal("meal-sat-dinner", 2)] },
    LATE
  );
  assert.equal(found.length, 1);
});

check("changing a bento's option is an addition, because it is a different order", () => {
  // Chicken to beef is one fewer chicken and one more beef to the caterer, and
  // the caterer has already ordered. Keyed on item *and* option for exactly
  // this reason.
  const found = additions(
    { dayIds: ["sun"], meals: [meal("meal-sun-lunch", 1, "chicken")] },
    { dayIds: ["sun"], meals: [meal("meal-sun-lunch", 1, "beef")] },
    LATE
  );
  assert.equal(found.length, 1);
});

// ── Who may waive what ──────────────────────────────────────────────────────
//
// The refusal the organizer hit was a bypass that asked for
// a reason and said no anyway, and the fix is a stated policy rather than a
// role check per rule. `deskLatitude` is the whole of it.

check("staff get no latitude over the window this entry is priced at", () => {
  // The table draws a line, and that it is drawn *somewhere* is what these
  // two checks are about.
  assert.deepEqual(deskLatitude("staff"), {});
  assert.deepEqual(deskLatitude("viewer"), {});
  assert.deepEqual(deskLatitude(undefined), {}, "no role is not a wildcard");
  assert.deepEqual(deskLatitude("registrant"), {}, "not a staff role at all");
  assert.deepEqual(deskLatitude("superadmin"), {}, "a role that no longer exists grants nothing");
});

check("an admin gets all three availability gates and nothing else", () => {
  assert.deepEqual(deskLatitude("admin"), {
    daysOffSale: true,
    mealsAfterCatering: true,
    mealsWithoutTheDay: true,
  });
  // Every gate the widest latitude opens is one the table says is waivable, and
  // vice versa. Two lists that can drift are how a rule quietly stops applying.
  assert.deepEqual(
    Object.keys(deskLatitude("admin")).length,
    WAIVABLE_GATES.length
  );
});

check("having a price is not a rule anybody waives", () => {
  assert.equal(isWaivableGate("no-price"), false);
  assert.equal(isWaivableGate("no-window"), false);
  for (const gate of WAIVABLE_GATES) assert.equal(isWaivableGate(gate), true);
});

// ── Cancelled, or dropped ───────────────────────────────────────────────────

check("cancelling before the final deadline owes a refund", () => {
  const policy = withdrawalPolicy(WINDOWS, "2026-03-02");
  assert.equal(policy.kind, "cancelled");
  assert.equal(policy.deadline, "2026-04-19");
  assert.match(policy.because, /April 19, 2026/);
});

check("dropping after every window has closed owes nothing", () => {
  const policy = withdrawalPolicy(WINDOWS, "2026-04-20");
  assert.equal(policy.kind, "withdrawn");
  assert.match(policy.because, /spent/);
});

check("the last day of the last window is still a cancellation", () => {
  assert.equal(withdrawalPolicy(WINDOWS, "2026-04-19").kind, "cancelled");
  assert.equal(withdrawalPolicy(WINDOWS, "2026-04-20").kind, "withdrawn");
});

check("a gap between two windows is still a cancellation", () => {
  /**
   * The case that rules out the tempting definition — "cancellable while a
   * window is open". With the regular window shut and late registration not yet
   * begun, nothing is on sale, and somebody pulling out in that gap has plainly
   * not had their fee spent yet. The deadline is the *last* close, so the answer
   * never goes backwards.
   */
  const gapped = [
    { ...REGULAR, closesAt: "2026-04-04" },
    { ...LATE, opensAt: "2026-04-02", closesAt: "2026-04-16" },
  ];
  assert.equal(withdrawalPolicy(gapped, "2026-03-30").kind, "cancelled");
});

check("before registration opens at all, it is a cancellation", () => {
  assert.equal(withdrawalPolicy(WINDOWS, "2026-01-01").kind, "cancelled");
});

check("with no windows configured, nothing says the money is spent", () => {
  const policy = withdrawalPolicy([], "2026-04-17");
  assert.equal(policy.kind, "cancelled");
  assert.equal(policy.deadline, null);
});

check("taking the default records no exception", () => {
  const policy = withdrawalPolicy(WINDOWS, "2026-03-02");
  assert.deepEqual(withdrawalExceptions(policy, { kind: "cancelled", refundCents: 5_000 }), []);
});

check("dropping somebody while registration is open is an exception", () => {
  const policy = withdrawalPolicy(WINDOWS, "2026-03-02");
  const found = withdrawalExceptions(policy, { kind: "withdrawn", refundCents: 0 });
  assert.equal(found.length, 1);
  assert.match(found[0], /still open/);
});

check("refunding a drop is an exception, and both together are two", () => {
  const closed = withdrawalPolicy(WINDOWS, "2026-04-24");
  assert.deepEqual(withdrawalExceptions(closed, { kind: "withdrawn", refundCents: 0 }), []);

  const refundedDrop = withdrawalExceptions(closed, { kind: "withdrawn", refundCents: 5_000 });
  assert.equal(refundedDrop.length, 1);
  assert.match(refundedDrop[0], /normally owes nothing/);

  const open = withdrawalPolicy(WINDOWS, "2026-03-02");
  assert.equal(withdrawalExceptions(open, { kind: "withdrawn", refundCents: 5_000 }).length, 2);
});

// ── The refund arithmetic ───────────────────────────────────────────────────

const cart = (over = {}) =>
  cartMoney({
    id: "c1",
    year: "2026",
    registrantUid: "u1",
    registrationIds: ["r1"],
    totalCents: 6_800,
    status: "paid",
    payment: { provider: "paypal", amountCents: 6_800, currency: "USD", refunds: [] },
    createdAt: "2026-09-10T00:00:00.000Z",
    updatedAt: "2026-09-10T00:00:00.000Z",
    ...over,
  });

check("an unpaid cart can refund nothing", () => {
  const carts = [cart({ status: "awaiting-payment", payment: undefined })];
  assert.equal(refundableCents("r1", carts), 0);
  assert.equal(planRefund("r1", 100, carts).unallocatedCents, 100);
});

check("a paid cart can refund what it took", () => {
  assert.equal(refundableCents("r1", [cart()]), 6_800);
});

check("a refund already requested reduces what is left", () => {
  const carts = [
    cart({
      payment: {
        provider: "paypal",
        amountCents: 6_800,
        currency: "USD",
        refunds: [{ amountCents: 1_800, reason: "dropped the bento", requestedBy: "a@b.c", requestedAt: "x" }],
      },
    }),
  ];
  assert.equal(refundableCents("r1", carts), 5_000);
});

check("a requested-but-not-sent refund still counts as spoken for", () => {
  // `completedAt` absent means an organizer has not made it yet. Treating only
  // completed refunds as spent would let the same money be promised twice.
  const carts = [
    cart({
      payment: {
        provider: "paypal",
        amountCents: 6_800,
        currency: "USD",
        refunds: [{ amountCents: 6_800, reason: "cancelled", requestedBy: "a@b.c", requestedAt: "x" }],
      },
    }),
  ];
  assert.equal(refundableCents("r1", carts), 0);
});

check("the proposal is the entry's own cost, not the whole cart", () => {
  // A family cart: three siblings at $68 each. Cancelling one proposes $68, not
  // the $204 that would take the other two's entries with it.
  const family = [
    cart({
      registrationIds: ["r1", "r2", "r3"],
      totalCents: 20_400,
      payment: { provider: "paypal", amountCents: 20_400, currency: "USD", refunds: [] },
    }),
  ];
  assert.equal(proposedRefundCents({ id: "r1", subtotalCents: 6_800 }, family), 6_800);
});

check("the proposal is capped by what actually came in", () => {
  // A waived sensei's cart never reached PayPal. Their entry "costs" nothing and
  // there is nothing to send back either way.
  const free = [
    cart({
      totalCents: 0,
      payment: { provider: "manual", amountCents: 0, currency: "USD", manualMethod: "comped", refunds: [] },
    }),
  ];
  assert.equal(proposedRefundCents({ id: "r1", subtotalCents: 0 }, free), 0);

  // And an entry whose cost has since grown beyond what was paid.
  assert.equal(proposedRefundCents({ id: "r1", subtotalCents: 30_000 }, [cart()]), 6_800);
});

check("a refund spanning a payment and its top-up is allocated oldest first", () => {
  const original = cart({ id: "c1", createdAt: "2026-09-10T00:00:00.000Z" });
  const topUp = cart({
    id: "c2",
    totalCents: 1_800,
    parentCartId: "c1",
    payment: { provider: "paypal", amountCents: 1_800, currency: "USD", refunds: [] },
    createdAt: "2026-10-01T00:00:00.000Z",
  });

  const plan = planRefund("r1", 8_600, [topUp, original]);
  assert.equal(plan.unallocatedCents, 0);
  assert.deepEqual(plan.allocations, [
    { cartId: "c1", amountCents: 6_800 },
    { cartId: "c2", amountCents: 1_800 },
  ]);
});

check("asking for more than came in leaves it unallocated rather than over-allocating", () => {
  const plan = planRefund("r1", 10_000, [cart()]);
  assert.equal(plan.allocations.length, 1);
  assert.equal(plan.allocations[0].amountCents, 6_800, "never more than the payment held");
  assert.equal(plan.unallocatedCents, 3_200);
});

check("no allocation ever exceeds its cart's headroom", () => {
  for (const asked of [1, 6_799, 6_800, 6_801, 99_999]) {
    const plan = planRefund("r1", asked, [cart()]);
    for (const a of plan.allocations) assert.ok(a.amountCents <= 6_800, `asked ${asked}`);
    assert.equal(
      plan.allocations.reduce((s, a) => s + a.amountCents, 0) + plan.unallocatedCents,
      asked,
      `asked ${asked} did not add up`
    );
  }
});

check("carts belonging to somebody else are never touched", () => {
  const someoneElse = [cart({ registrationIds: ["r9"] })];
  assert.equal(refundableCents("r1", someoneElse), 0);
  assert.deepEqual(planRefund("r1", 1_000, someoneElse).allocations, []);
});

check("an unpaid cart covering only this entry is voided", () => {
  const carts = [cart({ status: "awaiting-payment", payment: undefined })];
  assert.deepEqual(voidableCartIds("r1", carts), ["c1"]);
});

check("an unpaid cart shared with a sibling is left alone", () => {
  // Voiding it would remove the thing that pays for their entry too.
  const carts = [
    cart({ id: "shared", registrationIds: ["r1", "r2"], status: "awaiting-payment", payment: undefined }),
  ];
  assert.deepEqual(voidableCartIds("r1", carts), []);
  assert.deepEqual(sharedUnpaidCartIds("r1", carts), ["shared"]);
});

check("a paid cart is never voided", () => {
  assert.deepEqual(voidableCartIds("r1", [cart()]), []);
  assert.deepEqual(voidableCartIds("r1", [cart({ status: "void" })]), []);
});

// ── Which window an edit is priced at ───────────────────────────────────────

check("an edit inside its own window is priced today", () => {
  assert.equal(pricingDate(REGULAR, "2026-03-15"), "2026-03-15");
});

check("an edit after its window closed is priced at that close", () => {
  // Rule 1: fixing a typo in December must not apply a late fee to a February
  // entry. This is the whole mechanism.
  assert.equal(pricingDate(REGULAR, "2026-12-20"), REGULAR.closesAt);
  assert.equal(pricingDate(REGULAR, "2026-01-01"), REGULAR.closesAt);
});

check("a registration keeps its own window even when a later one is open", () => {
  const found = pricingWindow(WINDOWS, "regular", "2026-04-09");
  assert.equal(found.id, "regular", "a late-window edit must not re-price a regular entry");
});

check("an unknown window falls back to what is open, then to the last one", () => {
  assert.equal(pricingWindow(WINDOWS, "gone", "2026-04-09").id, "late");
  // December: nothing open. Falling back to the last window is what lets an
  // organizer fix a name after the tournament instead of being told the entry
  // cannot be re-priced.
  assert.equal(pricingWindow(WINDOWS, "gone", "2026-12-20").id, "day-of");
  assert.equal(pricingWindow([], "gone", "2026-12-20"), null);
});

// ── Participation ───────────────────────────────────────────────────────────

const person = (over = {}) => ({
  status: "confirmed",
  rank: { grade: "4-dan" },
  ...over,
});

check("absent participation means competing", () => {
  assert.equal(participationOf({}), "competing");
  assert.equal(isCompeting({}), true);
  assert.equal(isCompeting({ participation: "shinpan-only" }), false);
});

check("the bar decides for an ordinary competitor", () => {
  const bar = RANK_VALUE["5-dan"];
  assert.equal(derivesShinpan(person({ rank: { grade: "5-dan" } }), bar), true);
  assert.equal(derivesShinpan(person({ rank: { grade: "4-dan" } }), bar), false);
});

check("shinpan-only beats the bar, which is the point of marking it", () => {
  // A named exception beating a bulk rule, the same shape as the fee waiver's
  // guest list beating its grade threshold.
  const bar = RANK_VALUE["6-dan"];
  assert.equal(
    derivesShinpan(person({ rank: { grade: "4-dan" }, participation: "shinpan-only" }), bar),
    true
  );
});

check("volunteer-only is not refereeing however senior", () => {
  // The correction this session made: a 7 Dan running the desk all day used to
  // be counted as an available panel member by both the coverage check and the
  // schedule.
  const bar = RANK_VALUE["4-dan"];
  assert.equal(
    derivesShinpan(person({ rank: { grade: "7-dan" }, participation: "volunteer-only" }), bar),
    false
  );
});

check("the judging floor binds whatever anybody marks", () => {
  assert.equal(SHINPAN_FLOOR_RANK_VALUE, RANK_VALUE["3-dan"]);
  for (const grade of ["none", "1-kyu", "1-dan", "2-dan"]) {
    assert.equal(
      derivesShinpan(person({ rank: { grade }, participation: "shinpan-only" }), RANK_VALUE["3-dan"]),
      false,
      `${grade} must never referee`
    );
  }
  assert.equal(
    derivesShinpan(person({ rank: { grade: "3-dan" }, participation: "shinpan-only" }), RANK_VALUE["3-dan"]),
    true
  );
});

check("a cancelled entry is nobody's referee", () => {
  for (const status of ["cancelled", "withdrawn"]) {
    assert.equal(
      derivesShinpan(person({ status, rank: { grade: "8-dan" }, participation: "shinpan-only" }), 3),
      false,
      status
    );
  }
});

check("with no bar set, only an explicit mark makes a referee", () => {
  // Silently defaulting to 4 Dan would fill the shinpan screen with people
  // nobody has asked to referee. See `getShinpan`.
  assert.equal(derivesShinpan(person({ rank: { grade: "7-dan" } }), null), false);
  assert.equal(
    derivesShinpan(person({ rank: { grade: "7-dan" }, participation: "shinpan-only" }), null),
    true
  );
});

check("a rank the scale does not know never referees", () => {
  assert.equal(derivesShinpan(person({ rank: undefined }), 3), false);
  assert.equal(derivesShinpan(person({ rank: { grade: "not-a-grade" } }), 3), false);
});

check("shinpan-only is refused below the floor, and names the alternative", () => {
  const found = participationProblems("shinpan-only", { grade: "1-dan" });
  assert.equal(found.length, 1);
  assert.match(found[0], /volunteer-only/);

  assert.deepEqual(participationProblems("shinpan-only", { grade: "3-dan" }), []);
  assert.deepEqual(participationProblems("volunteer-only", { grade: "1-kyu" }), []);
  assert.deepEqual(participationProblems("competing", { grade: "none" }), []);
});

check("somebody not competing counts towards no division", () => {
  const entered = { individualDivisionId: "mens-4-dan", teamDivisionId: "mens-team" };
  assert.deepEqual(competingDivisionIds(entered), ["mens-4-dan", "mens-team"]);
  assert.deepEqual(competingDivisionIds({ ...entered, participation: "shinpan-only" }), []);
  assert.deepEqual(competingDivisionIds({ ...entered, participation: "volunteer-only" }), []);
  assert.equal(competingIndividualDivisionId({ ...entered, participation: "shinpan-only" }), undefined);
});

check("a referee is therefore free all day, which is what the schedule reads", () => {
  /**
   * The consequence that reaches `shinpanProblems` subtracts a
   * division's shinpan entrants from the hall's available referees while that
   * division runs. Somebody refereeing and not competing has no division to be
   * subtracted against, so they stay available — which is only true because
   * `competingDivisionIds` is empty for them.
   */
  const referee = { participation: "shinpan-only", individualDivisionId: "mens-4-dan" };
  assert.equal(derivesShinpan(person(referee), RANK_VALUE["4-dan"]), true, "counted as available");
  assert.deepEqual(competingDivisionIds(referee), [], "counted against no division");
});

check("cancelled and withdrawn are the only non-live statuses", () => {
  assert.deepEqual([...LIVE_REGISTRATION_STATUSES], ["draft", "awaiting-payment", "confirmed"]);
});

check("a drawn division says what the save will do to the seat", () => {
  const found = participationWarnings("shinpan-only", {
    drawnDivisionNames: ["Men's 4 Dan+"],
    onTeamNamed: "AKC A",
  });
  assert.equal(found.length, 2);
  // Was "does not redraw — do that on Brackets", which is the sentence the
  // organizer raised: the app knew and made the organizer do it.
  assert.match(found[0], /marked withdrawn/);
  assert.match(found[0], /walkovers/);
  assert.match(found[1], /AKC A/);
  assert.deepEqual(participationWarnings("competing", { drawnDivisionNames: ["x"] }), []);
});

check("somebody still competing on the day is warned about nothing", () => {
  assert.deepEqual(
    participationWarnings("competing", { drawnDivisionNames: ["x"], leavingBecause: null }),
    []
  );
});

check("leaving the tournament day warns even though they are still competing", () => {
  const found = participationWarnings("competing", {
    drawnDivisionNames: ["Women's Senior"],
    leavingBecause: "They are not attending Sunday, which is when the divisions run.",
  });
  assert.equal(found.length, 2);
  assert.match(found[0], /not attending Sunday/);
  assert.match(found[0], /come out of their divisions/);
  assert.match(found[1], /Women's Senior/);
});

// ── Being in the hall on the day the divisions run ──────────────────────────
//
// Reported against a real person: Fern Ellsworth was taken off
// Sunday and stayed enrolled in Women's Senior and the team division, counted
// in both and sitting in two drawn brackets.

check("Sunday is the day the divisions run, and it is read not assumed", () => {
  assert.deepEqual(competitionDayIds(DAYS), ["sun"]);
  assert.deepEqual(competitionDayIds([]), []);
});

const hold = (over = {}) =>
  divisionHold({ participation: "competing", dayIds: ["sun"], days: DAYS, ...over });

check("a competitor on the tournament day keeps their divisions", () => {
  const h = hold();
  assert.equal(h.keepsDivisions, true);
  assert.equal(h.keepsTeam, true);
  assert.equal(h.because, null, "nothing to explain when nothing happens");
});

check("taking the tournament day away takes the divisions with it", () => {
  const h = hold({ dayIds: ["fri", "sat"] });
  assert.equal(h.keepsDivisions, false);
  assert.equal(h.keepsTeam, false, "a team of five that quietly has four");
  assert.match(h.because, /Sunday/);
  assert.match(h.because, /when the divisions run/);
});

check("attending nothing at all is the same answer", () => {
  assert.equal(hold({ dayIds: [] }).keepsDivisions, false);
});

check("not competing still clears, and says so in its own words", () => {
  for (const participation of ["shinpan-only", "volunteer-only"]) {
    const h = hold({ participation });
    assert.equal(h.keepsDivisions, false);
    assert.match(h.because, /not competing/);
  }
});

check("participation is checked before the day, so a referee reads as a referee", () => {
  // Both facts are true of a shinpan-only who is also off Sunday. The sentence
  // that reaches the audit and the email should be the one an organizer chose.
  const h = hold({ participation: "shinpan-only", dayIds: ["fri"] });
  assert.match(h.because, /not competing/);
});

check("a year with no tournament day fails open", () => {
  // A mis-set `kind` must not silently empty every division in the year. The
  // one place in this file where the safe answer is to do nothing.
  const seminarsOnly = DAYS.map((d) => ({ ...d, kind: "seminar" }));
  const h = divisionHold({ participation: "competing", dayIds: ["fri"], days: seminarsOnly });
  assert.equal(h.keepsDivisions, true);
  assert.equal(h.because, null);
});

// ── The draft the desk posts ────────────────────────────────────────────────

const registration = {
  id: "r1",
  year: "2026",
  cartId: "c1",
  registrantUid: "u1",
  firstName: "Kenji",
  lastName: "Oda",
  email: "kenji@example.com",
  phone: "555-0100",
  address: { street1: "1 Example Road", city: "Springfield", state: "Example State", postalCode: "00001" },
  age: { optionId: "18-45", label: "18–45 years old", minYears: 18, maxYears: 45 },
  rank: { grade: "3-dan" },
  dojoId: "bayside-kenyukai",
  isMinor: false,
  dayIds: ["sun"],
  meals: [meal("meal-sun-lunch", 1, "beef")],
  individualDivisionId: "mens-3-dan",
  teamPreference: "own-dojo",
  waiver: {},
  lineItems: [],
  subtotalCents: 6_800,
  feeWaived: false,
  windowId: "regular",
  status: "confirmed",
  flags: [],
  createdAt: "2026-09-10T00:00:00.000Z",
  updatedAt: "2026-09-10T00:00:00.000Z",
};

const OPTIONS = { ageOptions: SEED_SETTINGS.ageOptions, isHostDojo: false };

check("a registration round-trips through the draft unchanged", () => {
  const draft = deskDraftFrom(registration);
  const input = toDeskInput(draft, OPTIONS);
  assert.equal(input.firstName, "Kenji");
  assert.equal(input.dojoId, "bayside-kenyukai");
  assert.equal(input.participation, "competing");
  assert.deepEqual(input.dayIds, ["sun"]);
  assert.deepEqual(input.meals, [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 }]);
  assert.equal(registrationDeskSchema.safeParse(input).success, true);
});

check("the day product round-trips, and a stale one is dropped rather than sent", () => {
  // The draft holds choices by day id and the schema wants a list, so this is a
  // boundary crossed twice — and `dayChoicesRule` refuses a choice for a day
  // nobody is attending, which an organizer who has just unticked Saturday
  // should never have to read about.
  const withHalf = {
    ...registration,
    dayIds: ["sat", "sun"],
    dayChoices: [{ dayId: "sat", priceItemId: "day-sat-half" }],
  };
  const draft = deskDraftFrom(withHalf);
  assert.deepEqual(draft.dayChoices, { sat: "day-sat-half" });

  const input = toDeskInput(draft, OPTIONS);
  assert.deepEqual(input.dayChoices, [{ dayId: "sat", priceItemId: "day-sat-half" }]);
  assert.equal(registrationDeskSchema.safeParse(input).success, true);

  // Saturday taken away: the choice goes with it, and what is left still validates.
  const dropped = toDeskInput({ ...draft, dayIds: ["sun"] }, OPTIONS);
  assert.deepEqual(dropped.dayChoices, []);
  assert.equal(registrationDeskSchema.safeParse(dropped).success, true);
});

check("a choice for a day nobody is attending is refused by the schema", () => {
  // The guard the drop above exists to stay on the right side of.
  const input = {
    ...toDeskInput(deskDraftFrom(registration), OPTIONS),
    dayChoices: [{ dayId: "sat", priceItemId: "day-sat-half" }],
  };
  assert.equal(registrationDeskSchema.safeParse(input).success, false);

  const twice = {
    ...toDeskInput(deskDraftFrom(registration), OPTIONS),
    dayChoices: [
      { dayId: "sun", priceItemId: "day-sun" },
      { dayId: "sun", priceItemId: "day-sun" },
    ],
  };
  assert.equal(registrationDeskSchema.safeParse(twice).success, false, "one choice per day");
});

check("an unanswered field is omitted, never sent as an empty string", () => {
  // Firestore rejects `undefined` and every optional field is `.optional()`
  // rather than `.nullable()`, so `gender: ""` would read as an answer nobody
  // gave. `toDeskInput` is the only place that conversion happens.
  const input = toDeskInput(deskDraftFrom(registration), OPTIONS);
  assert.ok(!("gender" in input));
  assert.ok(!("dateOfBirth" in input));
  assert.ok(!("teamDivisionId" in input));
  assert.ok(!("notes" in input));
  assert.ok(!("guardian" in input));
  assert.ok(!("volunteer" in input), "volunteer questions are host-dojo only");
  assert.deepEqual(input.dayChoices, [], "a day selling one thing needs no choice");
});

check("a minor's guardian is included, and only for a minor", () => {
  const child = {
    ...registration,
    age: { optionId: "13", label: "13", minYears: 13, maxYears: 13 },
    guardian: { firstName: "Aiko", lastName: "Oda", email: "aiko@example.com", phone: "555-0101" },
  };
  const input = toDeskInput(deskDraftFrom(child), OPTIONS);
  assert.equal(input.guardian.firstName, "Aiko");
  assert.equal(registrationDeskSchema.safeParse(input).success, true);
});

check("meal quantities are clamped to what a caterer would believe", () => {
  const draft = deskDraftFrom(registration);
  for (const [typed, expected] of [
    [0, 1],
    [-4, 1],
    [1.6, 2],
    [40, 10],
  ]) {
    const input = toDeskInput(
      { ...draft, meals: { "meal-sun-lunch": { optionId: "beef", quantity: typed } } },
      OPTIONS
    );
    assert.equal(input.meals[0].quantity, expected, `typed ${typed}`);
  }
});

check("an entry with no days is a withdrawal, and says so", () => {
  const draft = { ...deskDraftFrom(registration), dayIds: [] };
  const found = deskProblems(draft, OPTIONS);
  assert.equal(found.length, 1);
  assert.match(found[0], /withdraw them instead/);
});

check("a team division with no team preference is caught before the server", () => {
  const draft = { ...deskDraftFrom(registration), teamDivisionId: "mens-team", teamPreference: "none" };
  assert.ok(deskProblems(draft, OPTIONS).some((p) => /have a team/.test(p)));

  // …and not asked of somebody who is not competing, since the server clears
  // the division anyway.
  assert.deepEqual(
    deskProblems({ ...draft, participation: "shinpan-only" }, OPTIONS).filter((p) =>
      /have a team/.test(p)
    ),
    []
  );
});

// ── The schemas the actions are the boundary of ─────────────────────────────

check("the desk schema takes a dojo and a participation, and no waiver", () => {
  const input = toDeskInput(deskDraftFrom(registration), OPTIONS);
  const parsed = registrationDeskSchema.parse({ ...input, waiver: { signedName: "forged" } });
  assert.ok(!("waiver" in parsed), "a waiver sent to the desk is dropped, never stored");
  assert.equal(parsed.dojoId, "bayside-kenyukai");
});

check("the desk schema refuses a participation it does not know", () => {
  const input = toDeskInput(deskDraftFrom(registration), OPTIONS);
  assert.equal(registrationDeskSchema.safeParse({ ...input, participation: "spectator" }).success, false);
  assert.equal(registrationDeskSchema.safeParse({ ...input, dojoId: "" }).success, false);
});

check("a withdrawal needs whole cents and a reason", () => {
  const good = { kind: "cancelled", refundCents: 6_800, reason: "she cannot travel" };
  assert.equal(withdrawalSchema.safeParse(good).success, true);
  assert.equal(withdrawalSchema.safeParse({ ...good, refundCents: 68.5 }).success, false);
  assert.equal(withdrawalSchema.safeParse({ ...good, refundCents: -1 }).success, false);
  assert.equal(withdrawalSchema.safeParse({ ...good, reason: "  " }).success, false);
  assert.equal(withdrawalSchema.safeParse({ ...good, kind: "deleted" }).success, false);
});

check("an override and a reinstatement both demand a reason", () => {
  assert.equal(editOverrideSchema.safeParse({ reason: "rang the caterer" }).success, true);
  assert.equal(editOverrideSchema.safeParse({ reason: "" }).success, false);
  assert.equal(reinstateSchema.safeParse({ reason: "" }).success, false);
});

check("a team assignment accepts an id or an empty string for none", () => {
  assert.equal(teamAssignmentSchema.safeParse({ teamId: "team-abc" }).success, true);
  assert.equal(teamAssignmentSchema.safeParse({ teamId: "" }).success, true);
});

// ── At the door ─────────────────────────────────────────────────────────────

const doorInput = (over = {}) => ({
  ...toDeskInput(deskDraftFrom(registration), OPTIONS),
  windowId: "day-of",
  paperWaiver: { collected: true, signedName: "K. Oda", signedByGuardian: false },
  payment: { method: "cash" },
  ...over,
});

check("a door entry takes a window, a paper waiver and a payment method", () => {
  const parsed = doorRegistrationSchema.parse(doorInput());
  assert.equal(parsed.windowId, "day-of");
  assert.equal(parsed.payment.method, "cash");
  assert.equal(parsed.paperWaiver.signedName, "K. Oda");
});

check("there is no path through the door that stores no waiver", () => {
  // `collected` is a literal true, not a boolean: an organizer cannot record an
  // entry by saying they did not collect one.
  assert.equal(
    doorRegistrationSchema.safeParse(
      doorInput({ paperWaiver: { collected: false, signedName: "K. Oda", signedByGuardian: false } })
    ).success,
    false
  );
  const { paperWaiver, ...without } = doorInput();
  void paperWaiver;
  assert.equal(doorRegistrationSchema.safeParse(without).success, false);
});

check("a paper waiver needs the name as signed", () => {
  assert.equal(
    doorRegistrationSchema.safeParse(
      doorInput({ paperWaiver: { collected: true, signedName: "  ", signedByGuardian: false } })
    ).success,
    false
  );
});

check("a guardian signing has to give their own name", () => {
  const guardianOnly = {
    collected: true,
    signedName: "Kenji Oda",
    signedByGuardian: true,
  };
  assert.equal(doorRegistrationSchema.safeParse(doorInput({ paperWaiver: guardianOnly })).success, false);
  assert.equal(
    doorRegistrationSchema.safeParse(
      doorInput({ paperWaiver: { ...guardianOnly, guardianName: "Aiko Oda" } })
    ).success,
    true
  );
});

check("the door never accepts an electronic waiver in place of the paper one", () => {
  /**
   * The model decision behind A walk-up signs with a pen, so the
   * record must not claim consent to transact electronically — see the note on
   * `WaiverRecord`. Sending the public form's waiver shape here is dropped, never
   * honoured.
   */
  const parsed = doorRegistrationSchema.parse(
    doorInput({
      waiver: {
        consentToElectronicRecords: true,
        intentToSign: true,
        signedName: "Kenji Oda",
        signedByGuardian: false,
      },
    })
  );
  assert.ok(!("waiver" in parsed), "an electronic waiver posted to the door is discarded");
  assert.equal(parsed.paperWaiver.collected, true);
});

check("the door takes cash, a cheque, PayPal or a comp, and nothing else", () => {
  for (const method of ["cash", "check", "paypal", "comped"]) {
    assert.equal(doorRegistrationSchema.safeParse(doorInput({ payment: { method } })).success, true, method);
  }
  assert.equal(
    doorRegistrationSchema.safeParse(doorInput({ payment: { method: "card" } })).success,
    false,
    "there is no card reader at a kendo tournament"
  );
});

check("PayPal joins the comp rather than replacing it", () => {
  // A comp is a decision not to charge, not a way of paying. Dropping it to
  // make room for PayPal would leave an organizer choosing between charging an
  // invited sensei and recording cash that never existed.
  assert.equal(
    doorRegistrationSchema.safeParse(doorInput({ payment: { method: "comped" } })).success,
    true
  );
});

check("only PayPal carries a processor fee, and only when a rate is configured", () => {
  const rate = { percentBps: 349, fixedCents: 49 };
  for (const method of ["cash", "check", "comped"]) {
    assert.deepEqual(
      manualPaymentFee(method, 6_800, rate),
      { feeCents: 0, feeEstimated: false },
      `${method} — stated zero, because takings() falls back to the rate for an absent fee`
    );
  }
  assert.deepEqual(manualPaymentFee("paypal", 6_800, rate), {
    feeCents: Math.round((6_800 * 349) / 10_000) + 49,
    feeEstimated: true,
  });
  // Unknown, not zero: filling the rate in on Prices later prices this payment
  // through takings()' own fallback, which a confident zero would prevent.
  assert.deepEqual(manualPaymentFee("paypal", 6_800, undefined), {});
});

check("a cash box and a PayPal transfer reckon differently in the takings", () => {
  const rate = { percentBps: 349, fixedCents: 49 };
  const cash = manualPaymentFee("cash", 6_800, rate);
  const paypal = manualPaymentFee("paypal", 6_800, rate);
  const total = takings(
    [
      { amountCents: 6_800, ...cash },
      { amountCents: 6_800, ...paypal },
    ],
    rate
  );
  assert.equal(total.grossCents, 13_600);
  assert.equal(total.feeCents, paypal.feeCents, "the cash half costs nothing to accept");
  assert.equal(total.estimated, true, "the PayPal half is a rate, not a reported figure");
});

check("the door payment carries no amount, only a method", () => {
  // A typed amount would be a way to record having taken $60 for a $68 entry,
  // which is a discrepancy rather than a payment. The server prices it.
  const parsed = doorRegistrationSchema.parse(
    doorInput({ payment: { method: "cash", amountCents: 1_000 } })
  );
  assert.ok(!("amountCents" in parsed.payment));
});

check("a door entry needs a window and a dojo", () => {
  assert.equal(doorRegistrationSchema.safeParse(doorInput({ windowId: "" })).success, false);
  assert.equal(doorRegistrationSchema.safeParse(doorInput({ dojoId: "" })).success, false);
});

check("the door quote asks only for what a price depends on", () => {
  const quote = {
    windowId: "day-of",
    ageOptionId: "30",
    rank: { grade: "3-dan" },
    dayIds: ["sat"],
    meals: [],
    firstName: "Kenji",
    lastName: "Oda",
    email: "kenji@example.com",
  };
  assert.equal(doorQuoteSchema.safeParse(quote).success, true);
  // Lenient about identity, like `quoteParticipantSchema`: a half-typed email
  // simply fails to match the guest list rather than refusing to price anything.
  assert.equal(doorQuoteSchema.safeParse({ ...quote, email: "kenji@" }).success, true);
  assert.equal(doorQuoteSchema.safeParse({ ...quote, windowId: "" }).success, false);
});

check("the door's participation is the same field the desk sets", () => {
  assert.equal(
    doorRegistrationSchema.safeParse(doorInput({ participation: "shinpan-only" })).success,
    true,
    "somebody turning up to referee is what this is for"
  );
  assert.equal(
    doorRegistrationSchema.safeParse(doorInput({ participation: "spectator" })).success,
    false
  );
});

check("a door entry may say it knows about the duplicate, and nothing more", () => {
  // A claim about what the organizer saw, not a permission — the server looks
  // the duplicate up again either way.
  assert.equal(
    doorRegistrationSchema.parse(doorInput({ acknowledgedDuplicate: true })).acknowledgedDuplicate,
    true
  );
  assert.equal(doorRegistrationSchema.parse(doorInput()).acknowledgedDuplicate, undefined);
});

// ── What the door may offer at all ──────────────────────────────────────────
//
// The day-of window is seminar-only, and the form used to list
// Sunday, the tournament divisions and teams anyway — then have its own pricing
// refuse the save. These are the two rules that make the offer and the refusal
// agree.

check("the day-of window sells no day the tournament runs on", () => {
  const competition = competitionDayIds(DAYS);
  assert.deepEqual(competition, ["sun"]);
  assert.equal(
    competition.some((id) => DOOR.allowedDayIds.includes(id)),
    false,
    "so a form offering Sunday at the door is offering what priceCart will refuse"
  );
});

check("a door entry for the days the door sells is in no division", () => {
  // The same pure rule the desk applies, read here so the door
  // cannot create the state the desk exists to clean up: an entrant in a
  // division whose bracket was drawn a week ago.
  const hold = divisionHold({
    participation: "competing",
    dayIds: DOOR.allowedDayIds,
    days: DAYS,
  });
  assert.equal(hold.keepsDivisions, false);
  assert.equal(hold.keepsTeam, false);
  assert.match(hold.because, /Sunday/);
});

// ── Is this person already registered? ──────────────────────────────────────
//
// Nothing in this app asked before: neither creation path looked
// for an existing entry, so the same name and address could be entered any
// number of times and only a person reading the list would notice.

const onFile = [
  { id: "r1", firstName: "Kenji", lastName: "Oda", email: "kenji@taikai.invalid", status: "confirmed" },
  { id: "r2", firstName: "Aiko", lastName: "Oda", email: "kenji@taikai.invalid", status: "confirmed" },
  { id: "r3", firstName: "Kenji", lastName: "Oda", email: "other@taikai.invalid", status: "confirmed" },
  { id: "r4", firstName: "Mei", lastName: "Sato", email: "mei@taikai.invalid", status: "cancelled" },
];

check("the same name at the same address is the one match that stops anybody", () => {
  const found = findDuplicates(
    { firstName: "Kenji", lastName: "Oda", email: "kenji@taikai.invalid" },
    onFile
  );
  assert.equal(found[0].strength, "same-person", "strongest first");
  assert.equal(found[0].registrationId, "r1");
  assert.deepEqual(
    duplicatesNeedingAcknowledgement(found).map((m) => m.registrationId),
    ["r1"]
  );
  assert.match(duplicateRefusal(found), /Kenji Oda/);
  assert.match(duplicateRefusal(found), /tick the box/);
});

check("a guardian's second child is reported and demands nothing", () => {
  // The normal case, not the edge: one mailbox, two entries. A warning that has
  // to be dismissed for something usually correct is a warning nobody reads.
  const found = findDuplicates(
    { firstName: "Haru", lastName: "Oda", email: "kenji@taikai.invalid" },
    onFile
  );
  assert.equal(found.length, 2);
  assert.ok(found.every((m) => m.strength === "same-email"));
  assert.deepEqual(duplicatesNeedingAcknowledgement(found), []);
  assert.match(found[0].sentence, /family sharing a mailbox/);
});

check("the same name at another address is a warning, never a block", () => {
  // A father and a son with one name is real, and so is a second Kenji Oda
  // from another club.
  const found = findDuplicates(
    { firstName: "Kenji", lastName: "Oda", email: "new@taikai.invalid" },
    onFile
  );
  assert.ok(found.length > 0);
  assert.ok(found.every((m) => m.strength === "same-name"));
  assert.deepEqual(
    found.map((m) => m.registrationId).sort(),
    ["r1", "r3"],
    "both Kenji Odas already on file, whatever address each carries"
  );
  assert.deepEqual(duplicatesNeedingAcknowledgement(found), []);
  assert.match(found[0].sentence, /already registered, under/);
});

check("an entry that was cancelled matches but never demands anything", () => {
  // Somebody who cancelled in March and turns up on the day is registering
  // again on purpose.
  const found = findDuplicates(
    { firstName: "Mei", lastName: "Sato", email: "mei@taikai.invalid" },
    onFile
  );
  assert.equal(found[0].strength, "same-person");
  assert.equal(found[0].live, false);
  assert.deepEqual(duplicatesNeedingAcknowledgement(found), []);
  assert.match(found[0].sentence, /cancelled/);
});

check("duplicates are matched on the keys the guest list uses", () => {
  // "Ōta" and "Ota" are one person here exactly as they are in the fee waiver,
  // and an address is not case-sensitive. No initials and no edit distance —
  // see the note on lib/names.ts.
  const found = findDuplicates(
    { firstName: "Kenji", lastName: "Ōda", email: "KENJI@taikai.invalid" },
    onFile
  );
  assert.equal(found[0].strength, "same-person");
  assert.deepEqual(
    findDuplicates({ firstName: "K.", lastName: "Oda", email: "new@taikai.invalid" }, onFile),
    [],
    "an initial is not a name"
  );
});

check("a half-typed form is not a duplicate of everybody", () => {
  assert.deepEqual(findDuplicates({ firstName: "", lastName: "", email: "" }, onFile), []);
  assert.deepEqual(
    findDuplicates({ firstName: "", lastName: "", email: "nobody@taikai.invalid" }, onFile),
    []
  );
});

// ── Claiming a door entry ───────────────────────────────────────────────────
//
// A door entry carries `door:<organizer email>`, which matches no
// signed-in user by design — and so the walk-up could never manage it either.

const doorEntry = {
  id: "d1",
  registrantUid: "door:organiser@example.org",
  email: "kenji@taikai.invalid",
  cartId: "c1",
};

check("an unclaimed door entry is claimable by the address on it", () => {
  assert.equal(isDoorEntry(doorEntry.registrantUid), true);
  assert.equal(doorTakenBy(doorEntry.registrantUid), "organiser@example.org");
  assert.equal(claimableBy("KENJI@taikai.invalid", doorEntry), true, "addresses are not case-sensitive");
  assert.equal(claimableBy("someone@taikai.invalid", doorEntry), false);
  assert.equal(claimableBy("", doorEntry), false, "a blank address claims nothing");
});

check("claiming is idempotent because a claimed entry stops matching", () => {
  const claimed = { ...doorEntry, registrantUid: "firebaseuid123" };
  assert.equal(isDoorEntry(claimed.registrantUid), false);
  assert.equal(claimableBy("kenji@taikai.invalid", claimed), false);
  assert.equal(doorTakenBy(claimed.registrantUid), null);
});

check("nothing claims an entry that already belongs to an account", () => {
  // Including one claimed a minute ago by somebody else at the same address.
  const online = { id: "d2", registrantUid: "someoneelse", email: "kenji@taikai.invalid" };
  assert.deepEqual(selectClaimable("kenji@taikai.invalid", [online]), []);
});

check("a guardian claims both children at one address", () => {
  // The normal case. Both entries carry the guardian's address underneath the
  // child's, and `/register/manage` already lists per registration.
  const children = [
    {
      id: "k1",
      registrantUid: "door:organiser@example.org",
      email: "haru@taikai.invalid",
      guardianEmail: "aiko@taikai.invalid",
      cartId: "c2",
    },
    {
      id: "k2",
      registrantUid: "door:organiser@example.org",
      email: "yuki@taikai.invalid",
      guardianEmail: "aiko@taikai.invalid",
      cartId: "c3",
    },
  ];
  assert.deepEqual(
    selectClaimable("aiko@taikai.invalid", children).map((c) => c.id),
    ["k1", "k2"]
  );
  assert.deepEqual(
    selectClaimable("haru@taikai.invalid", children).map((c) => c.id),
    ["k1"],
    "and a child with their own address claims only their own"
  );
});

check("the cart follows only when every entry on it is being claimed", () => {
  // Otherwise somebody would own a registration they can edit and a receipt
  // that refuses to open — or worse, another person's payment record.
  const cart = { registrantUid: "door:organiser@example.org", registrationIds: ["d1"] };
  assert.equal(cartMovesWith(cart, ["d1"]), true);
  assert.equal(cartMovesWith({ ...cart, registrationIds: ["d1", "d9"] }, ["d1"]), false);
  assert.equal(cartMovesWith({ ...cart, registrantUid: "firebaseuid123" }, ["d1"]), false);
  assert.equal(cartMovesWith({ ...cart, registrationIds: [] }, ["d1"]), false);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-desk: ${passed} checks passed`);
