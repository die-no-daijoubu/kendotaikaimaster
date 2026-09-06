/**
 * Checks the published privacy notice.
 *
 *   npm run verify:privacy-notice
 *
 * Two things are being guarded, and the second is the unusual one.
 *
 * The first is ordinary: the notice must describe the software truthfully, so
 * its list of recipients has to match the list the subject-access report hands
 * to somebody who asks. Two documents about the same system naming different
 * third parties would mean one of them is wrong, and there is no way to tell
 * which from inside either.
 *
 * The second is that the notice must **refuse to look finished**. A privacy
 * notice quietly stating a retention period nobody chose is a promise made on
 * the organisers' behalf, in public, that nothing in the building is keeping —
 * worse than no notice at all, because it reads as considered. So most of what
 * follows asserts that unanswered questions stay visible.
 */
import assert from "node:assert/strict";

import {
  COLLECTED_FIELDS,
  answered,
  buildPrivacyNotice,
  recipientsFor,
  retentionRows,
  unansweredQuestions,
} from "@/lib/privacy-notice";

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

const complete = {
  contactEmail: "privacy@example.org",
  privacy: {
    entityName: "Springfield Kendo Club",
    waiverRetention: "Until the participant turns 25, or seven years, whichever is later",
    lastReviewed: "2026-09-05",
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Refusing to look finished
// ─────────────────────────────────────────────────────────────────────────────

check("a notice with nothing configured is not complete", () => {
  const notice = buildPrivacyNotice({ settings: null, geocoderEnabled: false });
  assert.equal(notice.complete, false);
  assert.equal(notice.unanswered.length, 3);
});

check("a missing settings document still renders a notice", () => {
  // Every other public page may decline to draw when the event is not
  // configured. A privacy notice that vanishes on misconfiguration is the one
  // that is missing on the day somebody looks for it.
  const notice = buildPrivacyNotice({ settings: undefined, geocoderEnabled: false });
  assert.ok(notice.collected.length > 5);
  assert.ok(notice.retention.length > 3);
  assert.ok(notice.recipients.length > 0);
});

check("a fully answered notice is complete", () => {
  const notice = buildPrivacyNotice({ settings: complete, geocoderEnabled: false });
  assert.deepEqual(notice.unanswered, []);
  assert.equal(notice.complete, true);
});

check("each unanswered question is named individually", () => {
  assert.equal(unansweredQuestions({ entityName: "X", waiverRetention: "Y" }, "").length, 1);
  assert.equal(unansweredQuestions({ entityName: "X" }, "a@b.c").length, 1);
  assert.equal(unansweredQuestions(undefined, "a@b.c").length, 2);
});

check("the entity is asked for by name, not satisfied by the event", () => {
  const missing = unansweredQuestions({}, "a@b.c").join(" ");
  assert.ok(missing.includes("event"), "does not warn that the event name is not enough");
});

check("waiver retention is never given a default period", () => {
  // The one answer here most likely to come from a lawyer. Inventing it would
  // publish a commitment nobody made.
  const row = retentionRows(undefined).find((r) => r.what.includes("waiver"));
  assert.equal(row.unanswered, true);
  assert.equal(row.howLong, "");
});

check("waiver retention uses the organisers' own words when given", () => {
  const row = retentionRows(complete.privacy).find((r) => r.what.includes("waiver"));
  assert.equal(row.unanswered, false);
  assert.equal(row.howLong, complete.privacy.waiverRetention);
});

check("the waiver row explains why it outlives everything else", () => {
  const row = retentionRows(undefined).find((r) => r.what.includes("waiver"));
  assert.ok(row.why.includes("18"));
});

// ─────────────────────────────────────────────────────────────────────────────
// Describing the software truthfully
// ─────────────────────────────────────────────────────────────────────────────

check("the address lookup is named only when it is configured", () => {
  assert.equal(recipientsFor(false).length, 2);
  assert.equal(recipientsFor(true).length, 3);
  assert.ok(recipientsFor(true).some((r) => r.name.toLowerCase().includes("address")));
});

check("the mail provider and PayPal are always named", () => {
  const names = recipientsFor(false).map((r) => r.name.toLowerCase()).join(" ");
  assert.ok(names.includes("email"));
  assert.ok(names.includes("paypal"));
});

check("it says plainly that card numbers are never held", () => {
  const paypal = recipientsFor(false).find((r) => r.name === "PayPal");
  assert.ok(paypal.what.toLowerCase().includes("never see or store your card"));
});

check("every field the form asks for has a reason beside it", () => {
  for (const field of COLLECTED_FIELDS) {
    assert.ok(field.why.trim().length > 20, `thin reason for "${field.label}"`);
  }
});

check("a field nobody can justify is flagged rather than papered over", () => {
  // "If you cannot say why a field is needed, stop collecting it" is both the
  // cheapest privacy measure available and the plainest principle in this area.
  // The home address is the open question on this form, and the notice is where
  // it gets asked out loud rather than quietly given a plausible-sounding use.
  const unjustified = COLLECTED_FIELDS.filter((f) => f.unjustified);
  assert.equal(unjustified.length, 1);
  assert.equal(unjustified[0].label, "Home address");
  assert.ok(unjustified[0].why.includes("stop asking for it"));
});

check("the notes box warns people off putting medical details in it", () => {
  const notes = COLLECTED_FIELDS.find((f) => f.label.includes("notes"));
  assert.ok(notes.why.toLowerCase().includes("medical"));
});

check("children are covered, and the retention table is inline", () => {
  // The amended COPPA rule requires the retention policy to sit inside the
  // notice rather than behind a link. The rows being here is what satisfies it.
  const notice = buildPrivacyNotice({ settings: complete, geocoderEnabled: false });
  assert.ok(notice.retention.length >= 5);
  assert.ok(notice.collected.some((f) => f.label.toLowerCase().includes("guardian")));
});

// ─────────────────────────────────────────────────────────────────────────────
// Placeholders — the reason the example config can carry prompts safely
// ─────────────────────────────────────────────────────────────────────────────

check("an unreplaced placeholder counts as unanswered", () => {
  // `taikai.config.example.json` ships "REPLACE ME — …" in these fields so that
  // somebody copying it has a prompt rather than a blank. A prompt nobody acted
  // on must never be published *as the answer*, which would be worse than the
  // blank it replaced.
  assert.equal(answered("REPLACE ME — the organisation legally answerable"), false);
  assert.equal(answered("replace me"), false);
  assert.equal(answered(""), false);
  assert.equal(answered(undefined), false);
  assert.equal(answered("Springfield Kendo Club"), true);
});

check("a copied-but-unedited example is not a complete notice", () => {
  const notice = buildPrivacyNotice({
    settings: {
      contactEmail: "organiser@example.org",
      privacy: {
        entityName: "REPLACE ME — the organisation legally answerable for this data",
        waiverRetention: "REPLACE ME — ask a lawyer",
      },
    },
    geocoderEnabled: false,
  });
  assert.equal(notice.complete, false);
  assert.equal(notice.unanswered.length, 2);
});

check("a placeholder is never printed as though it were the answer", () => {
  const notice = buildPrivacyNotice({
    settings: {
      contactEmail: "organiser@example.org",
      privacy: { entityName: "REPLACE ME — something", waiverRetention: "REPLACE ME — ask" },
    },
    geocoderEnabled: false,
  });
  // The page renders a fallback when these are absent; leaving the placeholder
  // in would name "REPLACE ME" in bold as the responsible organisation while
  // the banner above said nobody had been named.
  assert.equal(notice.entityName, undefined);
  const row = notice.retention.find((r) => r.what.includes("waiver"));
  assert.equal(row.howLong, "");
  assert.equal(row.unanswered, true);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-privacy-notice: ${passed} checks passed`);
