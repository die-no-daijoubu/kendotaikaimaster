/**
 * Checks the "everything we hold about you" report.
 *
 *   npm run verify:subject-access
 *
 * The failure mode this guards against is a report that *looks* complete. A
 * clean document listing eight fields and no third parties reads as a full
 * answer and is a misleading one, so most of what is asserted below is that the
 * awkward parts are present: the recipients, the limits, and the difference
 * between a field nobody filled in and a field somebody deleted.
 */
import assert from "node:assert/strict";

import {
  buildSubjectAccessReport,
  renderSubjectAccessReport,
} from "@/lib/subject-access";
import { REDACTED } from "@/lib/redaction";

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
    address: { street1: "1 Sample Street", city: "Springfield", state: "MA", postalCode: "02134" },
    age: { optionId: "adult", label: "18–34" },
    rank: { grade: "4dan" },
    dojoId: "dojo-akc",
    isMinor: false,
    dayIds: ["sat"],
    meals: [],
    teamPreference: "yes",
    lineItems: [],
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

function input(overrides = {}) {
  return {
    registration: registration(),
    carts: [],
    audit: [],
    mail: [],
    divisionNames: {},
    geocoder: "off",
    generatedAt: "2026-11-02T10:00:00.000Z",
    generatedBy: "organizer@example.org",
    ...overrides,
  };
}

const sectionTitles = (report) => report.sections.map((s) => s.title);
const rowsIn = (report, title) =>
  report.sections.find((s) => s.title === title)?.rows ?? [];
const valueOf = (report, title, label) =>
  rowsIn(report, title).find((r) => r.label === label)?.value;

check("an absent field is reported as absent rather than omitted", () => {
  // A report that silently drops empty fields cannot be distinguished from one
  // that forgot them.
  const report = buildSubjectAccessReport(input());
  assert.equal(valueOf(report, "Who this is about", "Date of birth"), "not held");
  assert.equal(rowsIn(report, "Guardian")[0].value, "not held");
});

check("a redacted record says so, and says what the tombstone means", () => {
  const report = buildSubjectAccessReport(
    input({
      registration: registration({
        redactedAt: "2026-10-01T00:00:00.000Z",
        redactedBy: "organizer@example.org",
        phone: REDACTED,
      }),
    })
  );
  assert.ok(report.redacted);
  assert.equal(sectionTitles(report)[0], "This record has been redacted");
  const note = report.sections[0].note;
  assert.ok(note.includes("2026-10-01"));
  // The distinction that makes the whole report readable.
  assert.ok(note.includes("not held"));
  assert.ok(note.includes("[redacted]"));
});

check("an unredacted record does not claim to be redacted", () => {
  const report = buildSubjectAccessReport(input());
  assert.ok(!report.redacted);
  assert.ok(!sectionTitles(report).includes("This record has been redacted"));
});

check("the mail provider is always a recipient", () => {
  // There is no configuration in which a registrant is not emailed.
  const report = buildSubjectAccessReport(input());
  assert.ok(report.recipients.some((r) => r.name.includes("mail provider")));
});

check("PayPal is named only when there is actually a cart", () => {
  const without = buildSubjectAccessReport(input());
  assert.ok(!without.recipients.some((r) => r.name === "PayPal"));

  const withCart = buildSubjectAccessReport(
    input({
      carts: [
        {
          id: "cart1",
          year: "2026",
          registrantUid: "uid-abc",
          registrationIds: ["reg123"],
          totalCents: 6000,
          status: "paid",
          createdAt: "2026-06-01T00:00:00.000Z",
          updatedAt: "2026-06-01T00:00:00.000Z",
        },
      ],
    })
  );
  assert.ok(withCart.recipients.some((r) => r.name === "PayPal"));
});

check("the geocoder is reported as configured, not as intended", () => {
  const off = buildSubjectAccessReport(input({ geocoder: "off" }));
  assert.equal(off.recipients.length, 1);

  const google = buildSubjectAccessReport(input({ geocoder: "google" }));
  assert.ok(google.recipients.some((r) => r.name === "Google Places"));

  const fallback = buildSubjectAccessReport(input({ geocoder: "fallback" }));
  assert.ok(fallback.recipients.some((r) => r.name.includes("Census")));
});

check("the report says what it cannot see", () => {
  const report = buildSubjectAccessReport(input());
  const text = report.limits.join(" ").toLowerCase();
  // Each of these is a real place the data is. A report without them looks
  // complete and is not.
  assert.ok(text.includes("backup"));
  assert.ok(text.includes("sign-in account"));
  assert.ok(text.includes("export"));
});

check("payments state plainly that no card data is held", () => {
  const report = buildSubjectAccessReport(input());
  const note = report.sections.find((s) => s.title === "Payments").note;
  assert.ok(note.includes("No card number"));
});

check("the waiver section explains why it outlives everything else", () => {
  const report = buildSubjectAccessReport(input());
  const note = report.sections.find((s) => s.title === "Waiver").note;
  assert.ok(note.toLowerCase().includes("18"));
});

check("the audit section says entries cannot be removed", () => {
  const report = buildSubjectAccessReport(input());
  const note = report.sections.find((s) => s.title === "Changes recorded about them").note;
  assert.ok(note.includes("append-only"));
});

check("emails are listed by subject and outcome, never by body", () => {
  const report = buildSubjectAccessReport(
    input({
      mail: [
        {
          id: "m1",
          to: "kenji.oda@example.com",
          subject: "Your registration",
          flow: "registration-confirmed",
          status: "sent",
          createdAt: "2026-06-01T00:01:00.000Z",
          body: { html: "<p>secret</p>", text: "secret" },
        },
      ],
    })
  );
  const rendered = renderSubjectAccessReport(report);
  assert.ok(rendered.includes("Your registration"));
  assert.ok(!rendered.includes("secret"));
});

check("the rendered document carries every section, recipient and limit", () => {
  const report = buildSubjectAccessReport(input({ geocoder: "google" }));
  const text = renderSubjectAccessReport(report);
  for (const title of sectionTitles(report)) {
    assert.ok(text.includes(title), `missing section: ${title}`);
  }
  for (const recipient of report.recipients) {
    assert.ok(text.includes(recipient.name), `missing recipient: ${recipient.name}`);
  }
  assert.ok(text.includes("What this report cannot see"));
});

check("the document names who prepared it and when", () => {
  const text = renderSubjectAccessReport(buildSubjectAccessReport(input()));
  assert.ok(text.includes("organizer@example.org"));
  assert.ok(text.includes("2026-11-02T10:00:00.000Z"));
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-subject-access: ${passed} checks passed`);
