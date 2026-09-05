/**
 * Checks the pricing engine, including against real receipts.
 *
 *   npm run verify:pricing
 *
 * Money is the part of this app where a quiet mistake is expensive and
 * invisible: nobody notices being undercharged, and being overcharged surfaces
 * as an angry email weeks later. Several cases below reconstruct actual carts
 * from a real season's 201 submissions and assert the total the
 * registrant really paid.
 */
import assert from "node:assert/strict";

import {
  dayItemsFor,
  defaultDayItem,
  estimatePaymentFee,
  feeWaiverReason,
  formatCents,
  isFeeWaived,
  priceCart,
  resolvedDayChoices,
  takings,
  unitPrice,
} from "@/lib/pricing";
import { overpricedBundles } from "@/lib/pricing-examples";
import { publicPriceList } from "@/lib/price-list";
import {
  allocateMeals,
  bandsAvailable,
  candidatesFor,
  orderedPortions,
} from "@/lib/meal-allocation";
import { SEED_PRICE_ITEMS, SEED_FEE_WAIVER, SEED_SETTINGS } from "@/lib/seed/event";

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

const PRICING = { year: "2026", currency: "USD", items: SEED_PRICE_ITEMS, feeWaiver: SEED_FEE_WAIVER };
const WINDOWS = SEED_SETTINGS.registrationWindows;
const REGULAR = "2026-02-26";
const LATE = "2026-04-09";
const DOOR = "2026-04-18";

const age = (id) => {
  const o = SEED_SETTINGS.ageOptions.find((a) => a.id === id);
  return { optionId: o.id, label: o.label, minYears: o.minYears, maxYears: o.maxYears };
};
const rank = (grade, title) => (title ? { grade, title } : { grade });

const cart = (over = {}) =>
  priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: REGULAR,
    dayIds: [],
    meals: [],
    ...over,
  });

// ── Carts against the sample price list ─────────────────────────────────────
//
// These reconstructed real receipts until the sample figures were revised
// upward — a seed is read as a suggestion whether or not
// it is offered as one, and one club's prices in a donated hall are a bad
// suggestion. The *carts* are still the real ones: the commonest weekend, the
// half day, the full weekend with every meal. Only the arithmetic moved, and
// the real figure is noted beside each so the shape can still be checked
// against the season they came from.
//
// The sample now reads: Friday $40, Saturday $75 (afternoon $45), Sunday $85
// (youth $60), the seminar-and-tournament bundle $140 (youth $115), lunches
// $20 and dinners $50.

check("Sunday only, adult, with a bento — $105.00", () => {
  // The single most common cart: 117 Sunday tournament entries and 130
  // Sunday lunches. It came to $68 at those figures.
  const r = cart({
    dayIds: ["sun"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "salmon", quantity: 1 }],
    age: age("30"),
    rank: rank("3-dan"),
  });
  assert.equal(r.subtotalCents, 10_500, formatCents(r.subtotalCents));
});

check("a youth Sunday entry is $60, not $85", () => {
  const r = cart({ dayIds: ["sun"], age: age("13"), rank: rank("1-kyu") });
  assert.equal(r.subtotalCents, 6_000);
});

check("the bundle covers the seminar and the tournament, and not Friday", () => {
  /*
   * **The bundle is no longer "all three days".**
   *
   * A weekend-wide bundle prices an examination day into a package with the
   * seminar and the tournament, and sells that day to the great majority who
   * are not sitting an exam — see the note on `seminar-and-tournament` in
   * `lib/seed/event.ts`. The bundle is now Saturday and Sunday; Friday is
   * bought separately if at all, and the examination is priced entirely on its
   * own.
   */
  const r = cart({ dayIds: ["sat", "sun"], age: age("30"), rank: rank("2-dan") });
  assert.equal(r.subtotalCents, 14_000, formatCents(r.subtotalCents));
  assert.equal(r.lineItems.length, 1);
  assert.equal(r.lineItems[0].priceItemId, "seminar-and-tournament");
});

check("adding Friday adds a day pass and does not lose the bundle", () => {
  // $140 + $40. The bundle still applies to the two days it names; the third
  // day is another line beside it.
  const r = cart({ dayIds: ["fri", "sat", "sun"], age: age("30"), rank: rank("2-dan") });
  assert.equal(r.subtotalCents, 18_000, formatCents(r.subtotalCents));
  assert.deepEqual(r.lineItems.map((l) => l.priceItemId).sort(), [
    "day-fri",
    "seminar-and-tournament",
  ]);
});

check("a youth taking the bundle pays $115, which really is a saving", () => {
  // Saturday has no youth rate — the organizer's rule, 2026-08-13 — so the
  // parts come to $75 + $60 = $135 against a $115 bundle. A bundle costing more
  // than its parts is the anomaly `overpricedBundles` exists to find; this is
  // the check that this one is not.
  const r = cart({ dayIds: ["sat", "sun"], age: age("14"), rank: rank("1-kyu") });
  assert.equal(r.subtotalCents, 11_500, formatCents(r.subtotalCents));
  assert.equal(r.lineItems.length, 1);
  assert.equal(r.lineItems[0].priceItemId, "seminar-and-tournament");
});

check("no seminar has a youth rate, and the tournament and the bundle do", () => {
  // The rule itself, asserted against the price list rather than against a
  // cart, so re-introducing a seminar youth rate fails here first.
  const youthRated = SEED_PRICE_ITEMS.filter((i) => i.youthAmountCents != null).map((i) => i.id);
  assert.deepEqual(youthRated.sort(), ["day-sun", "seminar-and-tournament"]);
  const sat = SEED_PRICE_ITEMS.find((i) => i.id === "day-sat");
  const satHalf = SEED_PRICE_ITEMS.find((i) => i.id === "day-sat-half");
  assert.equal(unitPrice(sat, age("14")), 7_500, "a youth pays the full Saturday price");
  assert.equal(unitPrice(satHalf, age("14")), 4_500, "and the flat half-day price");
});

check("the bundle IS used when it genuinely saves money", () => {
  // $140 against $75 + $85 of day passes.
  const r = cart({ dayIds: ["sat", "sun"], age: age("30"), rank: rank("2-dan") });
  assert.equal(r.subtotalCents, 14_000);
  assert.equal(r.lineItems[0].priceItemId, "seminar-and-tournament");
});

check("a bundle nobody has bought all of does not apply", () => {
  // Saturday alone is $75. The bundle names two days and this cart has one of
  // them, so it is not offered however much cheaper it looks per day.
  const r = cart({ dayIds: ["sat"], age: age("30"), rank: rank("2-dan") });
  assert.equal(r.subtotalCents, 7_500);
  assert.equal(r.lineItems.length, 1);
  assert.equal(r.lineItems[0].priceItemId, "day-sat");
});

check("a full weekend with every meal — $320.00", () => {
  const r = cart({
    dayIds: ["fri", "sat", "sun"],
    meals: [
      { priceItemId: "meal-fri-dinner", quantity: 1 },
      { priceItemId: "meal-sat-lunch", optionId: "chicken", quantity: 1 },
      { priceItemId: "meal-sat-dinner", quantity: 1 },
      { priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 },
    ],
    age: age("30"),
    rank: rank("4-dan"),
  });
  // 140 bundle + 40 Friday + 50 + 20 + 50 + 20. It came to $186.
  assert.equal(r.subtotalCents, 32_000, formatCents(r.subtotalCents));
});

// ── The fee waiver ──────────────────────────────────────────────────────────

check("the waiver is 7 Dan and above, grade by grade", () => {
  assert.equal(isFeeWaived(SEED_FEE_WAIVER, rank("7-dan")), true);
  assert.equal(isFeeWaived(SEED_FEE_WAIVER, rank("7-dan", "Kyoshi")), true);
  assert.equal(isFeeWaived(SEED_FEE_WAIVER, rank("8-dan", "Hanshi")), true);
  // Changed for 2026: a shogo title no longer moves the line down to 6 Dan.
  assert.equal(isFeeWaived(SEED_FEE_WAIVER, rank("6-dan", "Renshi")), false, "Renshi 6 Dan pays");
  assert.equal(isFeeWaived(SEED_FEE_WAIVER, rank("6-dan")), false, "a plain 6 Dan pays");
  assert.equal(isFeeWaived(SEED_FEE_WAIVER, rank("5-dan", "Renshi")), false);
  assert.equal(isFeeWaived(SEED_FEE_WAIVER, undefined), false);
});

check("the titled threshold still works when a year opts into it", () => {
  // The 2026 rule is the absence of this setting, not the absence of the
  // mechanism. Reinstating the old rule has to stay a one-line config change.
  const legacyRule = { ...SEED_FEE_WAIVER, titledMinRankValue: 6 };
  assert.equal(isFeeWaived(legacyRule, rank("6-dan", "Renshi")), true);
  assert.equal(isFeeWaived(legacyRule, rank("6-dan")), false);
});

// ── Guests comped by name ───────────────────────────────────────────────────
//
// A threshold cannot say "we invited her to teach and she is 5 Dan". These
// checks are about the two ways that goes wrong: comping the wrong person who
// happens to share a name, and failing to comp the guest at all.

const withGuests = (guests) => ({ ...SEED_FEE_WAIVER, guests });

check("a named guest is comped whatever their grade", () => {
  const rule = withGuests([{ id: "g1", name: "Aiko Tanaka", email: "aiko@example.org" }]);
  const who = { email: "aiko@example.org", firstName: "Aiko", lastName: "Tanaka" };
  assert.equal(isFeeWaived(rule, rank("5-dan"), who), true);
  assert.equal(isFeeWaived(rule, rank("1-kyu"), who), true, "grade is irrelevant to a named guest");
  assert.equal(isFeeWaived(rule, undefined, who), true, "so is having no grade on file");
});

check("an entry carrying an email matches on the email and only the email", () => {
  // The whole point of recording an address is to be unambiguous. Falling back
  // to the name here would let a namesake be comped by the very entry that was
  // written to prevent it.
  const rule = withGuests([{ id: "g1", name: "Kei Oda", email: "kei@example.org" }]);
  assert.equal(
    isFeeWaived(rule, rank("2-dan"), { email: "kei@example.org", firstName: "K", lastName: "O" }),
    true
  );
  assert.equal(
    isFeeWaived(rule, rank("2-dan"), {
      email: "someone.else@example.org",
      firstName: "Kei",
      lastName: "Oda",
    }),
    false,
    "a different Kei Oda must not be comped"
  );
});

check("an entry with no email falls back to the exact full name", () => {
  const rule = withGuests([{ id: "g1", name: "Kei Oda" }]);
  assert.equal(isFeeWaived(rule, rank("2-dan"), { firstName: "Kei", lastName: "Oda" }), true);
  assert.equal(
    isFeeWaived(rule, rank("2-dan"), { firstName: "K", lastName: "Oda" }),
    false,
    "an initial is not a match"
  );
  assert.equal(
    isFeeWaived(rule, rank("2-dan"), { firstName: "Kenji", lastName: "Oda" }),
    false,
    "a shared surname is not a match"
  );
});

check("name matching ignores case, accents and punctuation but nothing else", () => {
  const rule = withGuests([{ id: "g1", name: "Yūko O'Brien-Ōta" }]);
  assert.equal(
    isFeeWaived(rule, rank("1-dan"), { firstName: "yuko", lastName: "obrien ota" }),
    true
  );
  assert.equal(
    isFeeWaived(rule, rank("1-dan"), { firstName: "Yuko", lastName: "Ota" }),
    false,
    "dropping half a double-barrelled surname is a different person"
  );
});

check("nobody is comped by an empty name or a blank identity", () => {
  // A guest row that has been added but not filled in must not comp everyone
  // whose name also fails to parse.
  const rule = withGuests([{ id: "g1", name: "  " }]);
  assert.equal(isFeeWaived(rule, rank("3-dan"), { firstName: "", lastName: "" }), false);
  assert.equal(isFeeWaived(rule, rank("3-dan"), {}), false);
});

check("the waiver says why, and grade outranks the guest list", () => {
  // An 8 Dan who is also on the guest list is waived because of the grade:
  // deleting the guest entry next year changes nothing about their fee, and
  // the reported reason should survive that.
  const rule = withGuests([{ id: "g1", name: "Hana Sato", email: "hana@example.org" }]);
  const who = { email: "hana@example.org", firstName: "Hana", lastName: "Sato" };

  assert.deepEqual(feeWaiverReason(rule, rank("8-dan"), who), { waived: true, because: "rank" });

  const named = feeWaiverReason(rule, rank("3-dan"), who);
  assert.equal(named.waived, true);
  assert.equal(named.because, "named");
  assert.equal(named.matchedBy, "email");
  assert.equal(named.guest.name, "Hana Sato");

  assert.deepEqual(feeWaiverReason(rule, rank("3-dan"), { email: "nobody@example.org" }), {
    waived: false,
  });
});

check("a named guest is comped for food too", () => {
  const rule = withGuests([{ id: "g1", name: "Aiko Tanaka", email: "aiko@example.org" }]);
  const r = priceCart({
    pricing: { ...PRICING, feeWaiver: rule },
    windows: WINDOWS,
    date: REGULAR,
    dayIds: ["sun"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 }],
    age: age("30"),
    rank: rank("4-dan"),
    identity: { email: "aiko@example.org", firstName: "Aiko", lastName: "Tanaka" },
  });
  assert.equal(r.feeWaived, true);
  assert.equal(r.waiver.because, "named");
  assert.equal(r.subtotalCents, 0, "an invited guest is not handed a lunch bill");
});

check("the guest list is inert when the waiver is switched off", () => {
  const rule = { ...withGuests([{ id: "g1", name: "Aiko Tanaka" }]), enabled: false };
  assert.equal(isFeeWaived(rule, rank("8-dan"), { firstName: "Aiko", lastName: "Tanaka" }), false);
});

check("a waived sensei attending everything owes nothing", () => {
  // Eight of the 201 submissions totalled 0.00.
  const r = cart({
    dayIds: ["fri", "sat", "sun"],
    age: age("55"),
    rank: rank("7-dan", "Kyoshi"),
  });
  assert.equal(r.feeWaived, true);
  assert.equal(r.subtotalCents, 0);
});

check("a waiver covers food as well as fees", () => {
  // This asserted the opposite until an organizer corrected it. The old
  // reasoning cited waived registrations all totalling 0.00 as evidence
  // that meals were charged — but those sensei had ordered no food, so the
  // figure was silent on the question rather than answering it.
  const r = cart({
    dayIds: ["sun"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "chicken", quantity: 1 }],
    age: age("55"),
    rank: rank("8-dan", "Hanshi"),
  });
  assert.equal(r.feeWaived, true);
  assert.equal(r.subtotalCents, 0, "the bento is covered too");
});

check("a waiver stops at the entry fee when includesMeals is off", () => {
  const r = priceCart({
    pricing: { ...PRICING, feeWaiver: { ...SEED_FEE_WAIVER, includesMeals: false } },
    windows: WINDOWS,
    date: REGULAR,
    dayIds: ["sun"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "chicken", quantity: 1 }],
    age: age("55"),
    rank: rank("8-dan", "Hanshi"),
  });
  assert.equal(r.feeWaived, true);
  assert.equal(r.subtotalCents, 2_000, "the 85.00 entry goes, the 20.00 bento stays");
});

check("a waiver with no includesMeals set covers meals", () => {
  // Absent means yes. Every waiver stored before the flag existed has no value
  // at all, and must not start charging guests for lunch.
  const { includesMeals, ...legacy } = SEED_FEE_WAIVER;
  void includesMeals;
  const r = priceCart({
    pricing: { ...PRICING, feeWaiver: legacy },
    windows: WINDOWS,
    date: REGULAR,
    dayIds: ["sun"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "chicken", quantity: 1 }],
    age: age("55"),
    rank: rank("8-dan", "Hanshi"),
  });
  assert.equal(r.subtotalCents, 0);
});

// ── Half a day ──────────────────────────────────────────
//
// The failure mode this whole section exists for is arithmetic and silent: a
// Saturday billed full *and* half comes to $120, which is not obviously wrong
// on a screen. Everything below is stated as a total, because a total is what
// somebody actually pays.

check("a day selling two things charges for one of them, not both", () => {
  // The literal request-95 bug. Before this, `chooseDayItems` took every active
  // event-day item touching a selected day, so a half-day Saturday cost $120.
  const r = cart({ dayIds: ["sat"], age: age("30"), rank: rank("2-dan") });
  assert.equal(r.subtotalCents, 7_500, formatCents(r.subtotalCents));
  assert.equal(r.lineItems.length, 1, "one Saturday, not two");
  assert.equal(r.lineItems[0].priceItemId, "day-sat");
});

check("the afternoon is charged when it is the one chosen", () => {
  const r = cart({
    dayIds: ["sat"],
    dayChoices: [{ dayId: "sat", priceItemId: "day-sat-half" }],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(r.subtotalCents, 4_500, formatCents(r.subtotalCents));
  assert.equal(r.lineItems.length, 1);
  assert.equal(r.lineItems[0].priceItemId, "day-sat-half");
});

check("the half-day cart — afternoon, Sunday and a bento — is $150.00", () => {
  // Eleven people bought this shape, and the import charged them $118
  // against a real $93. $45 + $85 + $20 at the sample's own figures.
  const r = cart({
    dayIds: ["sat", "sun"],
    dayChoices: [{ dayId: "sat", priceItemId: "day-sat-half" }],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "chicken", quantity: 1 }],
    age: age("30"),
    rank: rank("3-dan"),
  });
  assert.equal(r.subtotalCents, 15_000, formatCents(r.subtotalCents));
});

check("no choice means the day's default, which is the lowest order", () => {
  assert.equal(defaultDayItem(SEED_PRICE_ITEMS, "sat").id, "day-sat");
  assert.deepEqual(
    dayItemsFor(SEED_PRICE_ITEMS, "sat").map((i) => i.id),
    ["day-sat", "day-sat-half"]
  );
});

check("every day's items have distinct orders, so the default is never a coin toss", () => {
  for (const day of SEED_SETTINGS.days) {
    const orders = dayItemsFor(SEED_PRICE_ITEMS, day.id).map((i) => i.order);
    assert.equal(new Set(orders).size, orders.length, `${day.id} has two items at one order`);
  }
});

check("a choice the price list will not sell is refused, not quietly defaulted", () => {
  // Defaulting would produce a plausible total for a cart nobody asked for:
  // somebody who chose the afternoon billed the full day, on a normal receipt.
  for (const priceItemId of ["day-sat-nonexistent", "meal-sat-lunch", "day-sun"]) {
    const r = cart({
      dayIds: ["sat"],
      dayChoices: [{ dayId: "sat", priceItemId }],
      age: age("30"),
      rank: rank("2-dan"),
    });
    assert.equal(r.subtotalCents, 0, priceItemId);
    assert.equal(r.rejected.length, 1, priceItemId);
    assert.equal(r.rejected[0].gate, "day-choice-unknown", priceItemId);
    assert.equal(r.lineItems.length, 0, priceItemId);
  }
});

check("the bundle is full days, and is not offered against a variant", () => {
  const r = cart({
    dayIds: ["fri", "sat", "sun"],
    dayChoices: [{ dayId: "sat", priceItemId: "day-sat-half" }],
    age: age("30"),
    rank: rank("2-dan"),
  });
  // $40 + $45 + $85, and no bundle line to be seen: somebody buying half a
  // Saturday has not bought the Saturday the bundle names.
  assert.equal(r.subtotalCents, 17_000, formatCents(r.subtotalCents));
  assert.ok(r.lineItems.every((l) => l.priceItemId !== "seminar-and-tournament"));
});

check("overpricedBundles measures a bundle against one item per day", () => {
  // Summing every item touching a bundle's days would put Saturday in twice, at
  // $120, and the guard would stop firing on a bundle that really is
  // overpriced. Nothing on the seeded list is overpriced — see the youth-bundle
  // check above for why it never was.
  assert.deepEqual(overpricedBundles(PRICING), []);

  const dear = {
    ...PRICING,
    items: PRICING.items.map((i) =>
      i.id === "seminar-and-tournament" ? { ...i, amountCents: 20_000 } : i
    ),
  };
  const rows = overpricedBundles(dear);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].partsCents, 16_000, "$75 + $85, with the half day left out");
});

check("the resolved day product is recorded even when it is the default", () => {
  // F3, found walking the form end to end. It shows the default already selected and
  // sends nothing when it is accepted, so a record that took the full Saturday
  // stored no choice and was priced from `defaultDayItem` for ever after —
  // reorder the price list and it silently re-prices to the afternoon.
  const r = cart({ dayIds: ["sat"], age: age("30"), rank: rank("2-dan") });
  assert.deepEqual(resolvedDayChoices(r.lineItems, SEED_PRICE_ITEMS, ["sat"]), [
    { dayId: "sat", priceItemId: "day-sat" },
  ]);
});

check("and when it is not the default", () => {
  const r = cart({
    dayIds: ["sat"],
    dayChoices: [{ dayId: "sat", priceItemId: "day-sat-half" }],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.deepEqual(resolvedDayChoices(r.lineItems, SEED_PRICE_ITEMS, ["sat"]), [
    { dayId: "sat", priceItemId: "day-sat-half" },
  ]);
});

check("a day selling one thing records nothing — there is no choice to make", () => {
  const r = cart({ dayIds: ["fri", "sun"], age: age("30"), rank: rank("2-dan") });
  assert.deepEqual(resolvedDayChoices(r.lineItems, SEED_PRICE_ITEMS, ["fri", "sun"]), []);
});

check("a bundle records nothing, because it is all-or-nothing across its days", () => {
  const r = cart({ dayIds: ["sat", "sun"], age: age("30"), rank: rank("2-dan") });
  assert.equal(r.lineItems[0].priceItemId, "seminar-and-tournament");
  assert.deepEqual(resolvedDayChoices(r.lineItems, SEED_PRICE_ITEMS, ["sat", "sun"]), []);
});

check("a zeroed day still records what was bought", () => {
  // A non-competitor's tournament day is on the cart at zero, and Saturday is
  // still a real purchase that has to survive the next edit.
  const r = cart({
    participation: "volunteer-only",
    competitionDayIds: ["sun"],
    dayChoices: [{ dayId: "sat", priceItemId: "day-sat-half" }],
    dayIds: ["sat", "sun"],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.deepEqual(resolvedDayChoices(r.lineItems, SEED_PRICE_ITEMS, ["sat", "sun"]), [
    { dayId: "sat", priceItemId: "day-sat-half" },
  ]);
});

// ── Coming without competing ───────────────────────────────
//
// A seminar is attended and a tournament is entered. The half of this that is
// easy to over-apply is the seminar: a volunteer pays for Saturday.

const COMPETITION_DAYS = ["sun"];
const notCompeting = (participation, over = {}) =>
  cart({ participation, competitionDayIds: COMPETITION_DAYS, ...over });

check("a volunteer pays for the seminar and not for the tournament", () => {
  for (const participation of ["volunteer-only", "shinpan-only"]) {
    const r = notCompeting(participation, {
      dayIds: ["sat", "sun"],
      meals: [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 }],
      age: age("30"),
      rank: rank("4-dan"),
    });
    // $75 Saturday + $0 Sunday + $20 bento.
    assert.equal(r.subtotalCents, 9_500, `${participation}: ${formatCents(r.subtotalCents)}`);
  }
});

check("the zeroed tournament line is on the cart, not missing from it", () => {
  // A Sunday-only volunteer would otherwise be emailed a confirmation with no
  // line items on it, and `dayAttendance` would count them in Sunday's head
  // count and in none of its purchases.
  const r = notCompeting("volunteer-only", {
    dayIds: ["sun"],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(r.subtotalCents, 0);
  assert.equal(r.lineItems.length, 1);
  assert.equal(r.lineItems[0].priceItemId, "day-sun");
  assert.equal(r.lineItems[0].amountCents, 0);
  assert.equal(r.lineItems[0].zeroedBecause, "not-competing");
});

check("a competitor is charged for the tournament day exactly as before", () => {
  const r = cart({
    participation: "competing",
    competitionDayIds: COMPETITION_DAYS,
    dayIds: ["sun"],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(r.subtotalCents, 8_500);
  assert.equal(r.lineItems[0].zeroedBecause, undefined);
});

check("a non-competitor gets no bundle, because part of it cannot be zeroed", () => {
  // Scenario 15: a paid competitor marked volunteer-only re-prices from the
  // $140 bundle plus $40 Friday to $40 + $75 + $0, which is the $65 refund
  // request. The bundle cannot apply because half of it is now free, and a
  // bundle is all-or-nothing across the days it names.
  const before = cart({ dayIds: ["fri", "sat", "sun"], age: age("30"), rank: rank("3-dan") });
  const after = notCompeting("volunteer-only", {
    dayIds: ["fri", "sat", "sun"],
    age: age("30"),
    rank: rank("3-dan"),
  });
  assert.equal(before.subtotalCents, 18_000);
  assert.equal(after.subtotalCents, 11_500, formatCents(after.subtotalCents));
  assert.equal(after.subtotalCents - before.subtotalCents, -6_500, "a $65 refund request");
});

check("a volunteer who decides to compete owes exactly the entry fee", () => {
  // Scenario 16, the other direction: an $85 top-up.
  const before = notCompeting("volunteer-only", {
    dayIds: ["sun"],
    age: age("30"),
    rank: rank("2-dan"),
  });
  const after = cart({
    participation: "competing",
    competitionDayIds: COMPETITION_DAYS,
    dayIds: ["sun"],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(after.subtotalCents - before.subtotalCents, 8_500);
});

check("the late fee counts the days actually charged for", () => {
  // The ordering trap: the zeroing has to happen before the late fee is worked
  // out. Reversed, this volunteer pays $10 twice for one chargeable day.
  const r = priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: LATE,
    participation: "volunteer-only",
    competitionDayIds: COMPETITION_DAYS,
    dayIds: ["sat", "sun"],
    meals: [],
    age: age("30"),
    rank: rank("2-dan"),
  });
  // $75 Saturday + $0 Sunday + one $10 late fee.
  assert.equal(r.subtotalCents, 8_500, formatCents(r.subtotalCents));
  const late = r.lineItems.find((l) => l.isLateFee);
  assert.equal(late.quantity, 1, "one chargeable day, not two");
});

check("a waived sensei is untouched by any of it", () => {
  // Their lines are still at list price when the late fee is computed, and the
  // waiver zeroes that too — behaviour that already existed and must not move.
  const r = priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: LATE,
    participation: "shinpan-only",
    competitionDayIds: COMPETITION_DAYS,
    dayIds: ["sat", "sun"],
    meals: [],
    age: age("55"),
    rank: rank("8-dan", "Hanshi"),
  });
  assert.equal(r.feeWaived, true);
  assert.equal(r.subtotalCents, 0);
});

check("with no competition days configured, nobody is given a free entry", () => {
  // Fails towards charging. A mis-set `kind` must not silently stop billing the
  // tournament for everybody who ticked a box.
  const r = cart({
    participation: "volunteer-only",
    dayIds: ["sun"],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(r.subtotalCents, 8_500);
});

// ── Windows ─────────────────────────────────────────────────────────────────

check("the late window adds a fee for each day and refuses meals", () => {
  const r = priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: LATE,
    dayIds: ["sat", "sun"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 }],
    age: age("30"),
    rank: rank("2-dan"),
  });
  // The $140 bundle + two late fees of $10, one per chargeable day.
  assert.equal(r.subtotalCents, 16_000, formatCents(r.subtotalCents));
  assert.ok(r.lineItems.some((l) => l.isLateFee));
  assert.equal(r.rejected.length, 1);
  assert.match(r.rejected[0].reason, /deadline/i);
});

check("the tournament cannot be bought at the door", () => {
  const r = priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: DOOR,
    dayIds: ["sat", "sun"],
    meals: [],
    age: age("30"),
    rank: rank("2-dan"),
  });
  const refusal = r.rejected.find((x) => x.gate === "day-off-sale");
  assert.ok(refusal, "Sunday should be refused at the door");
  // Named as the price list names it, not as "sun". A refusal an organizer
  // reads has to say which day it is talking about.
  assert.equal(refusal.label, "Sunday tournament");
  // Saturday $75 plus one late fee.
  assert.equal(r.subtotalCents, 8_500);
  assert.equal(r.allowed.length, 0, "no latitude was given, so nothing was let through");
});

// ── Latitude: availability set aside, never a price ─────────────────────────
//
// Everything here is what an admin's `PricingLatitude`
// lets through on the desk, and the one thing it does not.

check("the spectator's lunch: a meal for a day they are not attending", () => {
  const without = cart({
    dayIds: ["sat"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 }],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(without.rejected.length, 1);
  assert.equal(without.rejected[0].gate, "meal-day-not-attended");
  assert.equal(without.subtotalCents, 7_500, "Saturday only");

  const with_ = cart({
    dayIds: ["sat"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 }],
    age: age("30"),
    rank: rank("2-dan"),
    latitude: { mealsWithoutTheDay: true },
  });
  assert.equal(with_.rejected.length, 0);
  // Charged at the list price, not comped: $75 Saturday + $20 bento.
  assert.equal(with_.subtotalCents, 9_500, formatCents(with_.subtotalCents));
  assert.equal(with_.allowed.length, 1);
  assert.equal(with_.allowed[0].gate, "meal-day-not-attended");
});

check("a meal after catering closed is charged, not comped", () => {
  const r = priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: LATE,
    dayIds: ["sun"],
    meals: [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 1 }],
    age: age("30"),
    rank: rank("2-dan"),
    latitude: { mealsAfterCatering: true },
  });
  assert.equal(r.rejected.length, 0);
  // $85 + $10 late fee + $20 bento.
  assert.equal(r.subtotalCents, 11_500, formatCents(r.subtotalCents));
  assert.equal(r.allowed[0].gate, "meals-after-catering");
});

check("a day off sale is charged at that window's price, late fee and all", () => {
  const r = priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: DOOR,
    dayIds: ["sat", "sun"],
    meals: [],
    age: age("30"),
    rank: rank("2-dan"),
    latitude: { daysOffSale: true },
  });
  assert.equal(r.rejected.length, 0);
  // The $140 bundle and two $10 door fees — exactly what buying the pair on
  // time would have cost. Latitude moves availability and never a figure.
  assert.equal(r.subtotalCents, 16_000, formatCents(r.subtotalCents));
  assert.equal(r.allowed.length, 1);
  assert.equal(r.allowed[0].gate, "day-off-sale");
});

check("no latitude lets through a day with nothing to charge for it", () => {
  // The load-bearing half of rule 1, and the whole reason it was ever absolute:
  // a day the price list does not cover produces no line item, so allowing it
  // would add a free entry nobody decided to give away.
  const r = priceCart({
    pricing: { ...PRICING, items: SEED_PRICE_ITEMS.filter((i) => !i.dayIds.includes("sun")) },
    windows: WINDOWS,
    date: DOOR,
    dayIds: ["sun"],
    meals: [],
    age: age("30"),
    rank: rank("2-dan"),
    latitude: { daysOffSale: true, mealsAfterCatering: true, mealsWithoutTheDay: true },
  });
  assert.equal(r.subtotalCents, 0);
  assert.ok(
    r.rejected.some((x) => x.gate === "no-price"),
    "refused however wide the latitude"
  );
});

check("latitude changes nothing when there is nothing to waive", () => {
  const plain = cart({ dayIds: ["sun"], age: age("30"), rank: rank("2-dan") });
  const wide = cart({
    dayIds: ["sun"],
    age: age("30"),
    rank: rank("2-dan"),
    latitude: { daysOffSale: true, mealsAfterCatering: true, mealsWithoutTheDay: true },
  });
  assert.equal(wide.subtotalCents, plain.subtotalCents);
  assert.equal(wide.allowed.length, 0, "nothing was let through, so nothing is recorded");
});

check("nothing is priced when no window is open", () => {
  const r = priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: "2026-01-05",
    dayIds: ["sun"],
    meals: [],
  });
  assert.equal(r.subtotalCents, 0);
  assert.equal(r.windowId, null);
  assert.equal(r.lineItems.length, 0);
  assert.ok(r.rejected.length > 0, "silence would look like a free entry");
});

// ── Things that should not happen ───────────────────────────────────────────

check("a meal for a day you are not attending is refused, not charged", () => {
  const r = cart({
    dayIds: ["sun"],
    meals: [{ priceItemId: "meal-sat-dinner", quantity: 1 }],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(r.subtotalCents, 8_500, "only the Sunday entry");
  assert.equal(r.rejected.length, 1);
});

check("an unknown or inactive item is ignored rather than crashing", () => {
  const r = cart({
    dayIds: ["sun"],
    meals: [{ priceItemId: "does-not-exist", quantity: 1 }],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(r.subtotalCents, 8_500);
});

check("quantities are floored at one and never negative", () => {
  for (const quantity of [0, -3, 1.7, Number.NaN]) {
    const r = cart({
      dayIds: ["sun"],
      meals: [{ priceItemId: "meal-sun-lunch", optionId: "beef", quantity }],
      age: age("30"),
      rank: rank("2-dan"),
    });
    assert.ok(r.subtotalCents >= 8_500 + 2_000, `quantity ${quantity} produced ${r.subtotalCents}`);
  }
});

check("every total is a whole number of cents", () => {
  for (const days of [["fri"], ["sat"], ["sun"], ["fri", "sat"], ["fri", "sat", "sun"]]) {
    for (const a of ["8", "13", "16", "30", "55"]) {
      const r = cart({ dayIds: days, age: age(a), rank: rank("2-dan") });
      assert.ok(
        Number.isInteger(r.subtotalCents),
        `${days.join("+")} / ${a} gave ${r.subtotalCents}`
      );
    }
  }
});

check("line items always sum to the subtotal", () => {
  const r = cart({
    dayIds: ["fri", "sat", "sun"],
    meals: [
      { priceItemId: "meal-sun-lunch", optionId: "beef", quantity: 2 },
      { priceItemId: "meal-sat-lunch", optionId: "chicken", quantity: 1 },
    ],
    age: age("30"),
    rank: rank("2-dan"),
  });
  assert.equal(
    r.lineItems.reduce((s, l) => s + l.amountCents, 0),
    r.subtotalCents
  );
  for (const l of r.lineItems) {
    assert.equal(l.amountCents, l.unitAmountCents * l.quantity, `${l.label} does not multiply out`);
  }
});

check("youth pricing needs a certain age, not an optimistic guess", () => {
  const sunday = SEED_PRICE_ITEMS.find((i) => i.id === "day-sun");
  assert.equal(unitPrice(sunday, age("13")), 6_000);
  assert.equal(unitPrice(sunday, age("16")), 8_500);
  assert.equal(unitPrice(sunday, age("55")), 8_500, "open-ended bands pay adult");
  assert.equal(unitPrice(sunday, undefined), 8_500, "unknown pays adult");
});

check("formatCents renders money the way a receipt does", () => {
  assert.equal(formatCents(0), "$0.00");
  assert.equal(formatCents(5_000), "$50.00");
  assert.equal(formatCents(1_800), "$18.00");
  assert.equal(formatCents(32_800), "$328.00"); // the largest single cart
  assert.equal(formatCents(1_759_500), "$17,595.00"); // a whole event's total
  assert.equal(formatCents(-2_500), "-$25.00");
});

// ── Report ──────────────────────────────────────────────────────────────────


// ── What the processor keeps ────────────────────────────────────────────────

const RATE = { percentBps: 349, fixedCents: 49 };

check("a fee is a percentage plus a flat charge", () => {
  // $50.00 at 3.49% is $1.745, rounded to $1.75, plus 49c.
  assert.equal(estimatePaymentFee(5_000, RATE), 224, formatCents(estimatePaymentFee(5_000, RATE)));
});

check("a cart that was never charged costs nothing", () => {
  // A waived sensei's cart never reaches PayPal, so charging it the flat 49c
  // would invent an expense the tournament never had.
  assert.equal(estimatePaymentFee(0, RATE), 0);
  assert.equal(estimatePaymentFee(-100, RATE), 0);
  assert.equal(estimatePaymentFee(5_000, undefined), 0);
});

check("the flat fee is per transaction, not per person", () => {
  // The whole reason `takings` works on carts. Two people on one cart pay one
  // flat fee; the same two on separate carts pay two.
  //
  // $60 and $40 rather than $50 twice, so the percentage lands on whole cents
  // either way and the difference is the flat fee alone. Splitting $100 evenly
  // rounds each half up and hides a penny in the answer.
  const together = takings([{ amountCents: 10_000 }], RATE);
  const apart = takings([{ amountCents: 6_000 }, { amountCents: 4_000 }], RATE);
  assert.equal(apart.feeCents - together.feeCents, RATE.fixedCents);
});

check("a reported fee is used instead of the estimate", () => {
  // PayPal's own figure is exact and must never be overwritten by a rate that
  // happens to be configured.
  const t = takings([{ amountCents: 5_000, feeCents: 199, feeEstimated: false }], RATE);
  assert.equal(t.feeCents, 199);
  assert.equal(t.estimated, false, "a reported fee is not an estimate");
});

check("a mix of reported and estimated fees is flagged as estimated", () => {
  const t = takings(
    [
      { amountCents: 5_000, feeCents: 199, feeEstimated: false },
      { amountCents: 5_000 },
    ],
    RATE
  );
  assert.equal(t.feeCents, 199 + estimatePaymentFee(5_000, RATE));
  assert.equal(t.estimated, true);
});

check("net never goes negative and zero carts are not transactions", () => {
  const t = takings([{ amountCents: 0 }, { amountCents: 10 }], RATE);
  assert.equal(t.transactions, 1);
  assert.ok(t.netCents >= 0, formatCents(t.netCents));
});

check("with no rate set, nothing is netted off", () => {
  const t = takings([{ amountCents: 5_000 }], undefined);
  assert.equal(t.feeCents, 0);
  assert.equal(t.netCents, 5_000);
  assert.equal(t.estimated, false);
});

// ── The public price list ────────────────────────────────────────────────────
//
// What the landing page is allowed to say about money. The failure mode is
// silent and public: an inactive item is last year's menu, a named guest is
// somebody's private arrangement, and either printed on the busiest page in
// the app is only visible to a reader who does not already know the answer.

const DAYS = SEED_SETTINGS.days;

check("only active items are on sale", () => {
  const items = [
    ...SEED_PRICE_ITEMS,
    { id: "gone", label: "Last year's dinner", kind: "meal", amountCents: 4_000, dayIds: ["sat"], active: false, order: 99 },
    { id: "gone-day", label: "Last year's Saturday", kind: "event-day", amountCents: 5_000, dayIds: ["sat"], active: false, order: 98 },
  ];
  const list = publicPriceList({ ...PRICING, items }, DAYS, WINDOWS);
  assert.ok(!list.meals.some((r) => r.item.id === "gone"));
  assert.ok(!list.tuition.some((r) => r.item.id === "gone-day"));
});

check("an item nothing can sell is not advertised", () => {
  // `priceCart` sells event-day, bundle and meal. An "other" item cannot be
  // bought, so offering one is offering something checkout will refuse.
  const items = [
    ...SEED_PRICE_ITEMS,
    { id: "tenugui", label: "Tenugui", kind: "other", amountCents: 1_500, dayIds: [], active: true, order: 90 },
  ];
  const list = publicPriceList({ ...PRICING, items }, DAYS, WINDOWS);
  assert.ok(![...list.tuition, ...list.meals].some((r) => r.item.id === "tenugui"));
});

check("rows follow the organizer's order, and bundles carry their days", () => {
  const list = publicPriceList(PRICING, DAYS, WINDOWS);
  const orders = list.tuition.map((r) => r.item.order);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b));
  const bundle = list.tuition.find((r) => r.item.kind === "bundle");
  assert.deepEqual(bundle.days.map((d) => d.id), ["sat", "sun"]);
});

check("a bundle's days come out in the weekend's order, not as stored", () => {
  const items = SEED_PRICE_ITEMS.map((i) =>
    i.id === "seminar-and-tournament" ? { ...i, dayIds: ["sun", "sat"] } : i
  );
  const list = publicPriceList({ ...PRICING, items }, DAYS, WINDOWS);
  const bundle = list.tuition.find((r) => r.item.id === "seminar-and-tournament");
  assert.deepEqual(bundle.days.map((d) => d.id), ["sat", "sun"]);
});

check("the late windows are named with their fee, earliest first", () => {
  const list = publicPriceList(PRICING, DAYS, WINDOWS);
  assert.deepEqual(list.lateFees.map((f) => f.window.id), ["late", "day-of"]);
  assert.ok(list.lateFees.every((f) => f.perEventCents > 0));
  // At-the-door is seminar only, and says so.
  const door = list.lateFees.find((f) => f.window.id === "day-of");
  assert.equal(door.partial, true);
  assert.deepEqual(door.days.map((d) => d.id), ["fri", "sat"]);
});

check("a year with no late fee says nothing about late fees", () => {
  const windows = WINDOWS.map((w) => ({ ...w, lateFeePerEvent: 0 }));
  assert.deepEqual(publicPriceList(PRICING, DAYS, windows).lateFees, []);
});

check("the meal deadline is only stated where meals actually stop", () => {
  const stops = publicPriceList(PRICING, DAYS, WINDOWS);
  const regular = WINDOWS.find((w) => w.id === "regular");
  assert.equal(stops.mealsCloseAfter, regular.closesAt);

  const always = WINDOWS.map((w) => ({ ...w, mealsEnabled: true }));
  assert.equal(publicPriceList(PRICING, DAYS, always).mealsCloseAfter, null);
});

check("with no meals on the list there is no meal deadline", () => {
  const items = SEED_PRICE_ITEMS.filter((i) => i.kind !== "meal");
  const list = publicPriceList({ ...PRICING, items }, DAYS, WINDOWS);
  assert.equal(list.mealsCloseAfter, null);
  assert.deepEqual(list.meals, []);
});

check("the waiver never carries a named guest into public", () => {
  const feeWaiver = {
    ...SEED_FEE_WAIVER,
    guests: [{ id: "g1", name: "Kenzo Ōta", email: "kato@example.com" }],
  };
  const list = publicPriceList({ ...PRICING, feeWaiver }, DAYS, WINDOWS);
  assert.equal(JSON.stringify(list.waiver).includes("Ōta"), false);
  assert.equal("guests" in list.waiver, false);
});

check("a waiver that is off, or absent, says nothing", () => {
  assert.equal(publicPriceList({ ...PRICING, feeWaiver: { ...SEED_FEE_WAIVER, enabled: false } }, DAYS, WINDOWS).waiver, null);
  assert.equal(publicPriceList({ ...PRICING, feeWaiver: undefined }, DAYS, WINDOWS).waiver, null);
  assert.equal(publicPriceList(null, DAYS, WINDOWS).waiver, null);
});

check("an absent includesMeals means the waiver covers meals", () => {
  const rest = { ...SEED_FEE_WAIVER };
  delete rest.includesMeals;
  assert.equal(publicPriceList({ ...PRICING, feeWaiver: rest }, DAYS, WINDOWS).waiver.includesMeals, true);
  assert.equal(
    publicPriceList({ ...PRICING, feeWaiver: { ...rest, includesMeals: false } }, DAYS, WINDOWS).waiver
      .includesMeals,
    false
  );
});

// ── The band trap: food ordered once for a whole party ──────────────────────
//
// food screen asks for meals *in total for the family*, which is
// what an organizer asks for and what a form did. The arithmetic
// underneath is unchanged and unforgiving: `unitPrice(item, age)` reads the
// youth rate off the person the meal hangs on, so where those portions land
// decides what a family is charged. These cases price real carts through
// `priceCart` rather than asserting on the allocation alone — the allocation is
// only interesting because of what it costs.
//
// A price list carrying `youthAmountCents: 2_500, youthMaxAge: 15`
// on Saturday dinner; `SEED_PRICE_ITEMS` does not, because it is a printed
// program transcribed and that event sold no youth dinner. The fixture below states
// those numbers literally so the case says what it is about.

const BANDED_ITEMS = SEED_PRICE_ITEMS.map((i) =>
  i.id === "meal-sat-dinner" ? { ...i, youthAmountCents: 2_500, youthMaxAge: 15 } : i
);
const BANDED = { ...PRICING, items: BANDED_ITEMS };
const SAT_DINNER = BANDED_ITEMS.find((i) => i.id === "meal-sat-dinner");

/** One party member, as the food screen knows them. */
const eater = (index, ageId, days = ["sat"], feeWaived = false) => ({
  index,
  age: age(ageId),
  dayIds: days,
  feeWaived,
});

/** Price a whole party and add it up, the way the review step does. */
const partyTotal = (people, allocated, ranks = []) =>
  people.reduce((sum, person, i) => {
    const priced = priceCart({
      pricing: BANDED,
      windows: WINDOWS,
      date: REGULAR,
      dayIds: [...person.dayIds],
      meals: allocated[i],
      age: person.age,
      rank: ranks[i] ?? rank("3-dan"),
    });
    return sum + priced.subtotalCents;
  }, 0);

check("three Saturday dinners for a parent and two children is $100, not $150", () => {
  // The registration flow's case, and its second walk. Hung on the
  // parent alone this is 3 × $50; asked as a quantity per band it is
  // $50 + 2 × $25.
  const people = [eater(0, "30"), eater(1, "13"), eater(2, "10")];
  const allocated = allocateMeals(
    [
      { priceItemId: "meal-sat-dinner", band: "adult", quantity: 1 },
      { priceItemId: "meal-sat-dinner", band: "youth", quantity: 2 },
    ],
    BANDED_ITEMS,
    people
  );
  // Three Saturdays at $75 sit under the dinners; $100 of the total is food.
  const food = partyTotal(people, allocated) - partyTotal(people, [[], [], []]);
  assert.equal(food, 10_000, formatCents(food));

  // The bug this exists to prevent, stated so the number is not a coincidence.
  const naive = priceCart({
    pricing: BANDED,
    windows: WINDOWS,
    date: REGULAR,
    dayIds: ["sat"],
    meals: [{ priceItemId: "meal-sat-dinner", quantity: 3 }],
    age: age("30"),
    rank: rank("3-dan"),
  });
  assert.equal(naive.subtotalCents - 7_500, 15_000);
});

check("a minor either side of the meal youth cutoff is charged either side of it", () => {
  // The youth rate is `maxYears <= youthMaxAge`, so at a cutoff of 15 a
  // 17-year-old is a minor for the guardian block and an adult for the dinner.
  const people = [eater(0, "14"), eater(1, "17")];
  const allocated = allocateMeals(
    [
      { priceItemId: "meal-sat-dinner", band: "youth", quantity: 1 },
      { priceItemId: "meal-sat-dinner", band: "adult", quantity: 1 },
    ],
    BANDED_ITEMS,
    people
  );
  assert.deepEqual(allocated[0], [{ priceItemId: "meal-sat-dinner", quantity: 1 }]);
  assert.deepEqual(allocated[1], [{ priceItemId: "meal-sat-dinner", quantity: 1 }]);
  const ranks = [rank("1-kyu"), rank("1-dan")];
  const food = partyTotal(people, allocated, ranks) - partyTotal(people, [[], []], ranks);
  assert.equal(food, 2_500 + 5_000, formatCents(food));
});

check("a portion is not parked on a waived sensei who would make it free", () => {
  // The same trap with the sign reversed, and the one the registration flow
  // did not name: a waiver zeroes meals as well as fees, so two dinners hung on
  // a 7 Dan cost nothing at all.
  const people = [eater(0, "47", ["sat"], true), eater(1, "47")];
  const allocated = allocateMeals(
    [{ priceItemId: "meal-sat-dinner", band: "adult", quantity: 2 }],
    BANDED_ITEMS,
    people
  );
  // One each, and the chargeable person is first in line.
  assert.deepEqual(allocated[0], [{ priceItemId: "meal-sat-dinner", quantity: 1 }]);
  assert.deepEqual(allocated[1], [{ priceItemId: "meal-sat-dinner", quantity: 1 }]);
  // The sensei's Saturday and dinner are both zero; the other adult pays $75 + $50.
  const total = partyTotal(people, allocated, [rank("7-dan"), rank("4-dan")]);
  assert.equal(total, 12_500, formatCents(total));
});

check("extras land on somebody who will actually be charged for them", () => {
  const people = [eater(0, "47", ["sat"], true), eater(1, "30")];
  const allocated = allocateMeals(
    [{ priceItemId: "meal-sat-dinner", band: "adult", quantity: 4 }],
    BANDED_ITEMS,
    people
  );
  assert.equal(
    allocated[0].reduce((n, m) => n + m.quantity, 0),
    1
  );
  assert.equal(
    allocated[1].reduce((n, m) => n + m.quantity, 0),
    3
  );
});

check("a meal never lands on somebody who is not attending that day", () => {
  // `priceCart` refuses a meal for a day they are not attending, so this is not
  // a mis-price but a dropped dinner and a caterer one plate short.
  const people = [eater(0, "30", ["sun"]), eater(1, "30", ["sat"])];
  const allocated = allocateMeals(
    [{ priceItemId: "meal-sat-dinner", band: "adult", quantity: 1 }],
    BANDED_ITEMS,
    people
  );
  assert.deepEqual(allocated[0], []);
  assert.equal(allocated[1].length, 1);
  assert.deepEqual(
    candidatesFor(SAT_DINNER, "adult", people).map((p) => p.index),
    [1]
  );
});

check("only bands somebody in the party occupies are offered", () => {
  // The organizer's decision, 2026-08-27: a portion in a band nobody occupies
  // has nowhere correct to hang, so the screen does not ask for it.
  assert.deepEqual(bandsAvailable(SAT_DINNER, [eater(0, "30")]), ["adult"]);
  assert.deepEqual(bandsAvailable(SAT_DINNER, [eater(0, "13")]), ["youth"]);
  assert.deepEqual(bandsAvailable(SAT_DINNER, [eater(0, "30"), eater(1, "13")]), [
    "adult",
    "youth",
  ]);
  // Nobody is on Saturday, so nothing is on sale for it.
  assert.deepEqual(bandsAvailable(SAT_DINNER, [eater(0, "30", ["sun"])]), []);
});

check("an item with no youth rate asks one quantity", () => {
  const lunch = SEED_PRICE_ITEMS.find((i) => i.id === "meal-sun-lunch");
  const people = [eater(0, "13", ["sun"]), eater(1, "30", ["sun"])];
  assert.deepEqual(bandsAvailable(lunch, people), ["all"]);
  const allocated = allocateMeals(
    [{ priceItemId: "meal-sun-lunch", optionId: "salmon", band: "all", quantity: 2 }],
    BANDED_ITEMS,
    people
  );
  // A youth pays the adult price for a bento, because the item carries no youth
  // rate — the apparent youth meal lines were the half day, misread.
  const ranks = [rank("1-kyu"), rank("3-dan")];
  const food = partyTotal(people, allocated, ranks) - partyTotal(people, [[], []], ranks);
  assert.equal(food, 4_000, formatCents(food));
});

check("a quantity with nowhere to go is dropped, not moved somewhere wrong", () => {
  const people = [eater(0, "30")];
  const allocated = allocateMeals(
    [{ priceItemId: "meal-sat-dinner", band: "youth", quantity: 2 }],
    BANDED_ITEMS,
    people
  );
  assert.deepEqual(allocated[0], []);
  assert.deepEqual(orderedPortions(allocated), []);
});

check("what was ordered is reported back, summed across the party", () => {
  const people = [eater(0, "30"), eater(1, "13")];
  const allocated = allocateMeals(
    [
      { priceItemId: "meal-sat-dinner", band: "adult", quantity: 2 },
      { priceItemId: "meal-sat-dinner", band: "youth", quantity: 1 },
    ],
    BANDED_ITEMS,
    people
  );
  assert.deepEqual(orderedPortions(allocated), [
    { priceItemId: "meal-sat-dinner", quantity: 3 },
  ]);
});

check("no portion is ever allocated at a quantity of zero", () => {
  // `mealSelectionSchema` refuses `quantity: 0`, so a zero is not a harmless
  // no-op — it fails the whole submission with a field path.
  const people = [eater(0, "30"), eater(1, "47"), eater(2, "55")];
  for (let q = 0; q <= 6; q += 1) {
    const allocated = allocateMeals(
      [{ priceItemId: "meal-sat-dinner", band: "adult", quantity: q }],
      BANDED_ITEMS,
      people
    );
    const flat = allocated.flat();
    assert.ok(flat.every((m) => m.quantity >= 1));
    assert.equal(
      flat.reduce((n, m) => n + m.quantity, 0),
      q
    );
  }
});

check("no price list at all renders no section", () => {
  assert.equal(publicPriceList(null, DAYS, WINDOWS).isEmpty, true);
  assert.equal(publicPriceList({ ...PRICING, items: [] }, DAYS, WINDOWS).isEmpty, true);
  assert.equal(publicPriceList(PRICING, DAYS, WINDOWS).isEmpty, false);
});

check("the Saturday yes/no can only be built where a day sells exactly two things", () => {
  /**
   * The form asks "Attending the full day?" and answers Yes with
   * `dayItemsFor(...)[0]` and No with `[1]` — so the *order* of that array is
   * load-bearing copy, not just a sort.
   *
   * Two things have to hold, and neither is obvious from the form: Saturday
   * sells exactly two event-day items, and the cheaper half is second. If a
   * third Saturday variant is ever added the form falls back to naming them,
   * which is why this asserts the count rather than assuming it.
   */
  const sat = dayItemsFor(SEED_PRICE_ITEMS, "sat");
  assert.equal(sat.length, 2, "Saturday sells a full day and an afternoon");
  assert.equal(sat[0].id, "day-sat", "Yes - full day is first");
  assert.equal(sat[1].id, "day-sat-half", "No - afternoon only is second");
  assert.equal(sat[0].id, defaultDayItem(SEED_PRICE_ITEMS, "sat").id, "and Yes is the default");
  assert.ok(sat[1].amountCents < sat[0].amountCents, "the afternoon costs less than the day");

  // Friday and Sunday sell one thing each, so no question is asked at all.
  assert.equal(dayItemsFor(SEED_PRICE_ITEMS, "fri").length, 1);
  assert.equal(dayItemsFor(SEED_PRICE_ITEMS, "sun").length, 1);
});

check("the price list it was handed is not mutated", () => {
  const before = JSON.stringify(PRICING);
  publicPriceList(PRICING, DAYS, WINDOWS);
  assert.equal(JSON.stringify(PRICING), before);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-pricing: ${passed} checks passed`);
