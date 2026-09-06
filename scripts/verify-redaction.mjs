/**
 * Checks what redaction takes and what it leaves.
 *
 *   npm run verify:redaction
 *
 * Every assertion here is a promise made to somebody who asked to be forgotten,
 * or to the organizer who still has to run the event afterwards. The two pull
 * in opposite directions and that is the whole difficulty: a redaction that
 * takes too little is not an answer, and one that takes too much deletes the
 * tournament.
 *
 * The last check in this file is the one most likely to fail years from now.
 * It reads `lib/registration-edit.ts` and asserts that every field label a
 * registration diff can write is either named as sensitive or deliberately
 * listed as safe — so that adding a field to the edit form cannot quietly
 * start writing an address into a log nothing can delete.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  REDACTED,
  SENSITIVE_AUDIT_FIELDS,
  broadTerms,
  isRedacted,
  planRegistrationRedaction,
  redactAuditEntry,
  redactedEmail,
  redactionIdentity,
  scrubText,
  targetsRegistration,
} from "@/lib/redaction";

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

const NOW = "2026-11-02T10:00:00.000Z";
const ACTOR = "organizer@example.org";

/** A full entry, so that what is *not* in the plan is as testable as what is. */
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
    meals: [{ priceItemId: "lunch", optionId: "bento", quantity: 1 }],
    individualDivisionId: "div-4dan",
    teamPreference: "yes",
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

// ─────────────────────────────────────────────────────────────────────────────
// What comes out
// ─────────────────────────────────────────────────────────────────────────────

check("the name is reduced to the form the program already prints", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  assert.equal(plan.set.firstName, "K.");
  // The surname is not in the plan at all, which is what leaves it standing.
  assert.ok(!("lastName" in plan.set));
  assert.ok(!plan.clear.includes("lastName"));
});

check("the email becomes an address that cannot route, and is unique", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  assert.equal(plan.set.email, "redacted+reg123@invalid");
  assert.notEqual(redactedEmail("reg123"), redactedEmail("reg124"));
  // RFC 2606 reserves `.invalid`. If this ever becomes a routable domain,
  // every redacted person starts receiving somebody's mail.
  assert.ok(String(plan.set.email).endsWith("@invalid"));
});

check("required contact fields are tombstoned, optional ones removed", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  assert.equal(plan.set.phone, REDACTED);
  assert.equal(plan.set["address.street1"], REDACTED);
  assert.equal(plan.set["address.city"], REDACTED);
  assert.equal(plan.set["address.state"], REDACTED);
  assert.equal(plan.set["address.postalCode"], REDACTED);
  // Optional on the type, so they can go entirely rather than carry a marker.
  assert.ok(plan.clear.includes("address.street2"));
  assert.ok(plan.clear.includes("address.country"));
});

check("a tombstone is never an empty string", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  for (const [field, value] of Object.entries(plan.set)) {
    if (typeof value === "string") {
      assert.notEqual(value, "", `${field} was emptied rather than tombstoned`);
    }
  }
});

check("date of birth, gender, guardian and notes are removed outright", () => {
  const plan = planRegistrationRedaction(
    registration({
      guardian: {
        firstName: "Aya",
        lastName: "Oda",
        email: "aya@example.com",
        phone: "555-0202",
      },
      notes: "Kenji Oda is allergic to shellfish",
    }),
    NOW,
    ACTOR
  );
  for (const field of ["dateOfBirth", "gender", "guardian", "notes"]) {
    assert.ok(plan.clear.includes(field), `${field} survived`);
  }
});

check("the sign-in link is severed", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  assert.equal(plan.set.registrantUid, REDACTED);
});

check("redaction records when and by whom", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  assert.equal(plan.set.redactedAt, NOW);
  assert.equal(plan.set.redactedBy, ACTOR);
  assert.ok(isRedacted({ redactedAt: NOW }));
  assert.ok(!isRedacted({}));
});

// ─────────────────────────────────────────────────────────────────────────────
// What stays — the half that makes this redaction and not deletion
// ─────────────────────────────────────────────────────────────────────────────

check("the event survives: status, dojo, rank, divisions, days, meals", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  const touched = new Set([...Object.keys(plan.set), ...plan.clear]);
  for (const field of [
    "status",
    "dojoId",
    "rank",
    "age",
    "dayIds",
    "meals",
    "individualDivisionId",
    "teamDivisionId",
    "teamPreference",
    "teamId",
    "isMinor",
  ]) {
    assert.ok(!touched.has(field), `${field} was touched`);
  }
});

check("the money survives — accounts have their own clock", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  const touched = new Set([...Object.keys(plan.set), ...plan.clear]);
  for (const field of ["cartId", "lineItems", "subtotalCents", "feeWaived", "windowId"]) {
    assert.ok(!touched.has(field), `${field} was touched`);
  }
});

check("a waiver is reduced, never dropped", () => {
  const plan = planRegistrationRedaction(
    registration({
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
    }),
    NOW,
    ACTOR
  );

  // The identifying half goes.
  assert.equal(plan.set["waiver.signedName"], REDACTED);
  assert.ok(plan.clear.includes("waiver.ipAddress"));
  assert.ok(plan.clear.includes("waiver.userAgent"));

  // The half with a legal life of years — for a minor, potentially a decade
  // past the event — stays exactly where it was.
  const touched = new Set([...Object.keys(plan.set), ...plan.clear]);
  for (const field of [
    "waiver.signedAt",
    "waiver.signedDate",
    "waiver.method",
    "waiver.consentToElectronicRecords",
    "waiver.version",
  ]) {
    assert.ok(!touched.has(field), `${field} was touched`);
  }
});

check("an entry with no waiver does not invent waiver paths", () => {
  const plan = planRegistrationRedaction(registration(), NOW, ACTOR);
  const touched = [...Object.keys(plan.set), ...plan.clear];
  assert.ok(!touched.some((f) => f.startsWith("waiver.")));
});

check("a federation id is tombstoned — it identifies in another system", () => {
  const plan = planRegistrationRedaction(
    registration({ shinsa: { federationId: "AUSKF-12345", targetGrade: "5dan" } }),
    NOW,
    ACTOR
  );
  assert.equal(plan.set["shinsa.federationId"], REDACTED);
});

check("flag messages are scrubbed and the rep who raised them is not", () => {
  const plan = planRegistrationRedaction(
    registration({
      flags: [
        {
          id: "f1",
          kind: "wrong-division",
          message: "Kenji Oda should be in the 4 Dan division",
          raisedBy: "rep@example.org",
          raisedAt: "2026-07-01T00:00:00.000Z",
        },
      ],
    }),
    NOW,
    ACTOR
  );
  const [flag] = plan.set.flags;
  assert.ok(!flag.message.includes("Kenji"));
  assert.ok(flag.message.includes("4 Dan division"));
  // The rep is not the subject of this redaction, and who raised a flag is the
  // accountability half of the record.
  assert.equal(flag.raisedBy, "rep@example.org");
  assert.equal(flag.kind, "wrong-division");
});

// ─────────────────────────────────────────────────────────────────────────────
// Free text
// ─────────────────────────────────────────────────────────────────────────────

check("scrubbing removes a full name, an email and a phone number", () => {
  const identity = redactionIdentity(registration());
  const out = scrubText(
    "Kenji Oda (kenji.oda@example.com, 555-0101) asked to move divisions",
    identity
  );
  assert.ok(!out.includes("Kenji"));
  assert.ok(!out.includes("kenji.oda@example.com"));
  assert.ok(!out.includes("555-0101"));
  assert.ok(out.includes("asked to move divisions"));
});

check("scrubbing is case-insensitive", () => {
  const identity = redactionIdentity(registration());
  assert.ok(!scrubText("KENJI ODA withdrew", identity).includes("KENJI"));
});

check("the longest term wins, so no bare surname is left behind", () => {
  const identity = redactionIdentity(registration());
  const out = scrubText("Kenji Oda", identity);
  assert.equal(out, REDACTED, `left "${out}"`);
});

check("a one-character given name is never scrubbed on", () => {
  // Otherwise every "A" in every sentence in the log becomes a tombstone.
  const identity = redactionIdentity(registration({ firstName: "A", lastName: "Tanaka" }));
  assert.ok(!identity.terms.includes("A"));
});

check("the wide pass only looks for things a coincidence cannot produce", () => {
  const identity = redactionIdentity(registration({ firstName: "Ken", lastName: "Ota" }));
  const wide = broadTerms(identity);
  // "Ota" is a substring of a dojo name somewhere. A wide scan that matched it
  // would silently rewrite somebody else's record.
  assert.ok(!wide.terms.includes("Ota"));
  assert.ok(wide.terms.includes("Ken Ota"));
  assert.ok(wide.terms.some((t) => t.includes("@")));
});

// ─────────────────────────────────────────────────────────────────────────────
// The audit log
// ─────────────────────────────────────────────────────────────────────────────

check("sensitive change values are tombstoned and the field name kept", () => {
  const identity = redactionIdentity(registration());
  const out = redactAuditEntry(
    { changes: [{ field: "Address", from: "1 Sample Street, Springfield", to: "2 Example Road, Springfield" }] },
    identity
  );
  assert.deepEqual(out.changes, [{ field: "Address", from: REDACTED, to: REDACTED }]);
});

check("a name change is reduced rather than tombstoned", () => {
  // "K. Oda → K. Ota" still says a correction happened, which is the reason
  // anybody reads the log.
  const identity = redactionIdentity(registration());
  const out = redactAuditEntry(
    { changes: [{ field: "Name", from: "Kenji Oda", to: "Kenji Ota" }] },
    identity
  );
  assert.deepEqual(out.changes, [{ field: "Name", from: "K. Oda", to: "K. Ota" }]);
});

check("operational changes are left completely alone", () => {
  const identity = redactionIdentity(registration());
  const change = { field: "Individual division", from: "Men's 4 Dan+", to: "Mudansha" };
  const out = redactAuditEntry({ changes: [change] }, identity);
  assert.deepEqual(out.changes, [change]);
});

check("an entry is never dropped, only rewritten", () => {
  const identity = redactionIdentity(registration());
  const changes = [
    { field: "Email", from: "a@b.com", to: "x@b.com" },
    { field: "Status", from: "pending", to: "confirmed" },
    { field: "Total", from: "$60.00", to: "$70.00" },
  ];
  const out = redactAuditEntry({ changes }, identity);
  assert.equal(out.changes.length, 3);
});

check("a non-string value on a name field is tombstoned rather than guessed at", () => {
  const identity = redactionIdentity(registration());
  const out = redactAuditEntry({ changes: [{ field: "Name", from: ["a"], to: null }] }, identity);
  assert.deepEqual(out.changes, [{ field: "Name", from: REDACTED, to: REDACTED }]);
});

check("targets are matched exactly, not by prefix", () => {
  assert.ok(targetsRegistration("registrations/reg123", "reg123"));
  assert.ok(!targetsRegistration("registrations/reg1234", "reg123"));
  assert.ok(!targetsRegistration("carts/reg123", "reg123"));
  assert.ok(!targetsRegistration("", "reg123"));
});

// ─────────────────────────────────────────────────────────────────────────────
// The check that has to survive the next person editing the edit form
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Field labels a registration diff is capable of writing, read out of the
 * source rather than restated here — restating them is exactly how the two
 * lists drift apart.
 */
function editFormLabels() {
  const source = readFileSync(new URL("../src/lib/registration-edit.ts", import.meta.url), "utf8");
  return [...source.matchAll(/compare\(\s*"([^"]+)"/g)].map((m) => m[1]);
}

/**
 * Labels that carry no personal data, stated once and on purpose.
 *
 * A field is on this list because somebody decided it is safe to leave
 * readable in a log forever — not because nobody got round to classifying it.
 * That is why the check below fails on an unknown label instead of assuming.
 */
const KNOWN_SAFE_AUDIT_FIELDS = [
  "Age",
  "Rank",
  "Dojo",
  "Days",
  "Meals",
  "Taking part as",
  "Individual division",
  "Team division",
  "Team",
  "Total",
  "Status",
  "Name",
];

check("every field the edit form can log is classified as sensitive or safe", () => {
  const labels = editFormLabels();
  assert.ok(labels.length > 5, "found no compare() labels — has the edit form moved?");

  const classified = new Set([...SENSITIVE_AUDIT_FIELDS, ...KNOWN_SAFE_AUDIT_FIELDS]);
  const unknown = labels.filter((label) => !classified.has(label));
  assert.deepEqual(
    unknown,
    [],
    `unclassified field label(s): ${unknown.join(", ")}. Add each to ` +
      `SENSITIVE_AUDIT_FIELDS in lib/redaction.ts, or to KNOWN_SAFE_AUDIT_FIELDS ` +
      `here if it carries no personal data.`
  );
});

check("every field named sensitive is one the edit form actually writes", () => {
  // The other direction: a stale entry here is a rule protecting nothing, and
  // reads as coverage that does not exist.
  const labels = new Set(editFormLabels());
  const orphans = SENSITIVE_AUDIT_FIELDS.filter((f) => !labels.has(f));
  assert.deepEqual(orphans, [], `no longer written by the edit form: ${orphans.join(", ")}`);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-redaction: ${passed} checks passed`);
