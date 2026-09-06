/**
 * Checks what closing a year out takes, and what it must never take.
 *
 *   npm run verify:year-reduction
 *
 * The dangerous direction here is the opposite of the one in
 * `verify-redaction.mjs`. There, the risk is taking too little and telling
 * somebody their data is gone when it is not. Here, the risk is taking too
 * much: this runs across an entire year in one pass, unattended by anyone
 * except whoever typed the command, and it cannot be undone. So most of what
 * follows asserts that things are still standing afterwards — above all the
 * waiver, and the name without which the waiver proves nothing.
 */
import assert from "node:assert/strict";

import { REDACTED } from "@/lib/redaction";
import {
  REDUCED_SUMMARY,
  RETAINED_SUMMARY,
  isReduced,
  planRegistrationReduction,
  tallyReduction,
} from "@/lib/year-reduction";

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

const NOW = "2027-01-15T10:00:00.000Z";

function registration(overrides = {}) {
  return {
    id: "reg123",
    year: "2026",
    cartId: "cart1",
    registrantUid: "uid-abc",
    firstName: "Kenji",
    lastName: "Oda",
    email: "kenji.oda@example.com",
    phone: "555-0101",
    address: {
      street1: "1 Sample Street",
      street2: "Apt 4",
      city: "Springfield",
      state: "MA",
      postalCode: "02134",
      country: "US",
    },
    gender: "man",
    age: { optionId: "adult", label: "18–34" },
    dateOfBirth: "1994-03-11",
    rank: { grade: "4dan" },
    dojoId: "dojo-akc",
    isMinor: false,
    dayIds: ["sat"],
    meals: [],
    individualDivisionId: "div-4dan",
    teamPreference: "yes",
    waiver: {
      version: "2026.1",
      textSnapshot: "I agree…",
      method: "electronic",
      consentToElectronicRecords: true,
      intentToSign: true,
      signedName: "Kenji Oda",
      signedByGuardian: false,
      signedDate: "2026-06-01",
      signedAt: "2026-06-01T12:00:00.000Z",
      ipAddress: "203.0.113.9",
      userAgent: "Mozilla/5.0",
    },
    notes: "Allergic to shellfish",
    lineItems: [{ label: "Entry", cents: 6000 }],
    subtotalCents: 6000,
    feeWaived: false,
    windowId: "early",
    status: "confirmed",
    flags: [],
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

const touchedBy = (plan) => new Set([...Object.keys(plan.set), ...plan.clear]);

// ─────────────────────────────────────────────────────────────────────────────
// The two rules that must never break
// ─────────────────────────────────────────────────────────────────────────────

check("the waiver is not touched at all — not one field", () => {
  const plan = planRegistrationReduction(registration(), NOW);
  const touched = [...touchedBy(plan)];
  assert.deepEqual(
    touched.filter((f) => f === "waiver" || f.startsWith("waiver.")),
    [],
    "reduction reached into the waiver"
  );
});

check("the name is not touched — a waiver without one proves nothing", () => {
  const plan = planRegistrationReduction(registration(), NOW);
  const touched = touchedBy(plan);
  assert.ok(!touched.has("firstName"));
  assert.ok(!touched.has("lastName"));
});

check("a guardian keeps their name and loses their contact details", () => {
  // Where a minor's waiver was signed by a guardian, the guardian's name is
  // part of the signature. Their phone number was for the day.
  const plan = planRegistrationReduction(
    registration({
      isMinor: true,
      guardian: {
        firstName: "Aya",
        lastName: "Oda",
        email: "aya@example.com",
        phone: "555-0202",
        relationship: "Parent",
      },
    }),
    NOW
  );
  assert.equal(plan.set["guardian.email"], REDACTED);
  assert.equal(plan.set["guardian.phone"], REDACTED);
  const touched = touchedBy(plan);
  assert.ok(!touched.has("guardian"), "the whole guardian object was removed");
  assert.ok(!touched.has("guardian.firstName"));
  assert.ok(!touched.has("guardian.lastName"));
});

check("an entry with no guardian does not invent guardian paths", () => {
  const plan = planRegistrationReduction(registration(), NOW);
  assert.ok(![...touchedBy(plan)].some((f) => f.startsWith("guardian")));
});

// ─────────────────────────────────────────────────────────────────────────────
// What it does take
// ─────────────────────────────────────────────────────────────────────────────

check("the identity-theft material goes", () => {
  const plan = planRegistrationReduction(registration(), NOW);
  assert.equal(plan.set.phone, REDACTED);
  assert.equal(plan.set["address.street1"], REDACTED);
  assert.equal(plan.set["address.city"], REDACTED);
  assert.equal(plan.set["address.state"], REDACTED);
  assert.equal(plan.set["address.postalCode"], REDACTED);
  for (const field of ["address.street2", "address.country", "dateOfBirth", "gender", "notes"]) {
    assert.ok(plan.clear.includes(field), `${field} survived`);
  }
});

check("it records that it happened", () => {
  const plan = planRegistrationReduction(registration(), NOW);
  assert.equal(plan.set.reducedAt, NOW);
  assert.ok(isReduced({ reducedAt: NOW }));
  assert.ok(!isReduced({}));
});

check("email survives — the only way left to answer a dispute", () => {
  const plan = planRegistrationReduction(registration(), NOW);
  assert.ok(!touchedBy(plan).has("email"));
});

check("the event and the money survive intact", () => {
  const plan = planRegistrationReduction(registration(), NOW);
  const touched = touchedBy(plan);
  for (const field of [
    "status",
    "dojoId",
    "rank",
    "age",
    "dayIds",
    "meals",
    "individualDivisionId",
    "teamDivisionId",
    "teamId",
    "cartId",
    "lineItems",
    "subtotalCents",
    "feeWaived",
    "flags",
    "isMinor",
  ]) {
    assert.ok(!touched.has(field), `${field} was touched`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Running it twice, and running it over a year that has both kinds of entry
// ─────────────────────────────────────────────────────────────────────────────

check("a second pass has nothing to take", () => {
  const plan = planRegistrationReduction(registration({ reducedAt: NOW }), NOW);
  assert.ok(plan.empty);
  assert.deepEqual(plan.set, {});
  assert.deepEqual(plan.clear, []);
});

check("a redacted entry is left alone — more was already taken from it", () => {
  const plan = planRegistrationReduction(
    registration({ redactedAt: "2026-12-01T00:00:00.000Z" }),
    NOW
  );
  assert.ok(plan.empty);
});

check("the tally counts the three kinds separately", () => {
  const tally = tallyReduction([
    registration({ id: "a" }),
    registration({ id: "b" }),
    registration({ id: "c", reducedAt: NOW }),
    registration({ id: "d", redactedAt: "2026-12-01T00:00:00.000Z" }),
  ]);
  assert.equal(tally.reducible, 2);
  assert.equal(tally.alreadyReduced, 1);
  assert.equal(tally.alreadyRedacted, 1);
});

check("a tombstone is not counted as something still held", () => {
  // Otherwise the dry run promises to remove an address that is already gone,
  // and an organizer approves a bigger operation than the one that happens.
  const tally = tallyReduction([
    registration({
      id: "a",
      phone: REDACTED,
      address: { street1: REDACTED, city: REDACTED, state: REDACTED, postalCode: REDACTED },
      dateOfBirth: undefined,
      notes: undefined,
    }),
  ]);
  assert.equal(tally.reducible, 1);
  assert.equal(tally.holding.addresses, 0);
  assert.equal(tally.holding.phones, 0);
  assert.equal(tally.holding.datesOfBirth, 0);
  assert.equal(tally.holding.notes, 0);
});

check("the tally counts what is genuinely there", () => {
  const tally = tallyReduction([
    registration({
      id: "a",
      guardian: { firstName: "Aya", lastName: "Oda", email: "aya@example.com", phone: "555-0202" },
    }),
  ]);
  assert.equal(tally.holding.addresses, 1);
  assert.equal(tally.holding.phones, 1);
  assert.equal(tally.holding.datesOfBirth, 1);
  assert.equal(tally.holding.guardians, 1);
  assert.equal(tally.holding.notes, 1);
});

// ─────────────────────────────────────────────────────────────────────────────
// What the script prints
// ─────────────────────────────────────────────────────────────────────────────

check("the summaries the script prints promise what the plan does", () => {
  // An organizer approving a dry run is approving these two lists, so they have
  // to describe the operation rather than an older version of it.
  const removed = REDUCED_SUMMARY.join(" ").toLowerCase();
  assert.ok(removed.includes("address"));
  assert.ok(removed.includes("phone"));
  assert.ok(removed.includes("date of birth"));
  assert.ok(removed.includes("notes"));

  const kept = RETAINED_SUMMARY.join(" ").toLowerCase();
  assert.ok(kept.includes("waiver"));
  assert.ok(kept.includes("name"));
  assert.ok(kept.includes("payment"));
});

check("nothing is promised as both removed and kept", () => {
  const removed = REDUCED_SUMMARY.join(" ").toLowerCase();
  // The waiver is the one thing most likely to end up on both lists by
  // accident, and the one where saying both would matter most.
  assert.ok(!removed.includes("waiver"));
  assert.ok(!removed.includes("signature"));
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-year-reduction: ${passed} checks passed`);
