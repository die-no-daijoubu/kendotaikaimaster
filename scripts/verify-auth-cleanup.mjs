/**
 * Checks which sign-in accounts may be deleted.
 *
 *   npm run verify:auth-cleanup
 *
 * This guards the most dangerous operation in the repository. A wrongly deleted
 * Auth user cannot be restored, and it takes a person's access to their own
 * registration with it — so nearly every check below asserts that something is
 * *kept*, and the two that matter most are the ones proving an organizer and a
 * half-finished registrant both survive.
 */
import assert from "node:assert/strict";

import {
  DEFAULT_MIN_AGE_DAYS,
  ageInDays,
  classifyAuthUser,
  removable,
  summarize,
} from "@/lib/auth-cleanup";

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

const NOW = "2027-06-01T00:00:00.000Z";
const daysAgo = (n) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString();

const facts = (overrides = {}) => ({
  uid: "uid-1",
  email: "kenji@example.com",
  createdAt: daysAgo(400),
  isStaff: false,
  hasRegistration: false,
  ...overrides,
});

const verdictOf = (o = {}, opts = {}) =>
  classifyAuthUser(facts(o), { now: NOW, ...opts }).verdict;

// ─────────────────────────────────────────────────────────────────────────────
// The reasons to keep — checked first, because they are the whole design
// ─────────────────────────────────────────────────────────────────────────────

check("an organizer is never removed", () => {
  assert.equal(verdictOf({ isStaff: true }), "staff");
});

check("an organizer is kept even when everything else says orphan", () => {
  // Staff is checked first and never overridden. Deleting one locks a person
  // out of the admin app entirely.
  assert.equal(
    verdictOf({ isStaff: true, hasRegistration: false, createdAt: daysAgo(5000) }),
    "staff"
  );
});

check("somebody with a registration is kept", () => {
  assert.equal(verdictOf({ hasRegistration: true }), "registered");
});

check("a registration outranks age", () => {
  assert.equal(verdictOf({ hasRegistration: true, createdAt: daysAgo(5000) }), "registered");
});

check("somebody part-way through registering is kept", () => {
  // The real hazard: they followed a sign-in link ten minutes ago and have no
  // registration yet, because they are still filling the form in. To a naive
  // sweep that is indistinguishable from an account nobody has used since 2019.
  assert.equal(verdictOf({ createdAt: daysAgo(0) }), "too-recent");
  assert.equal(verdictOf({ createdAt: daysAgo(30) }), "too-recent");
});

check("an unreadable creation date is treated as new, not as old", () => {
  assert.equal(verdictOf({ createdAt: "" }), "too-recent");
  assert.equal(verdictOf({ createdAt: "not a date" }), "too-recent");
  assert.equal(verdictOf({ createdAt: undefined }), "too-recent");
});

check("an account dated in the future is treated as new", () => {
  // A clock that disagrees with itself is not evidence of age.
  assert.equal(verdictOf({ createdAt: daysAgo(-30) }), "too-recent");
});

// ─────────────────────────────────────────────────────────────────────────────
// The one reason to delete
// ─────────────────────────────────────────────────────────────────────────────

check("an old account with no registration and no role is an orphan", () => {
  assert.equal(verdictOf(), "orphan");
});

check("the age bar is exactly where it says it is", () => {
  assert.equal(verdictOf({ createdAt: daysAgo(DEFAULT_MIN_AGE_DAYS - 1) }), "too-recent");
  assert.equal(verdictOf({ createdAt: daysAgo(DEFAULT_MIN_AGE_DAYS + 1) }), "orphan");
});

check("the age bar can be raised but the other rules still hold", () => {
  assert.equal(verdictOf({ createdAt: daysAgo(200) }, { minAgeDays: 365 }), "too-recent");
  assert.equal(verdictOf({ createdAt: daysAgo(400) }, { minAgeDays: 365 }), "orphan");
  assert.equal(
    verdictOf({ createdAt: daysAgo(400), isStaff: true }, { minAgeDays: 365 }),
    "staff"
  );
});

check("only orphans are ever acted on", () => {
  const decisions = [
    classifyAuthUser(facts({ uid: "a", isStaff: true }), { now: NOW }),
    classifyAuthUser(facts({ uid: "b", hasRegistration: true }), { now: NOW }),
    classifyAuthUser(facts({ uid: "c", createdAt: daysAgo(1) }), { now: NOW }),
    classifyAuthUser(facts({ uid: "d" }), { now: NOW }),
  ];
  assert.deepEqual(
    removable(decisions).map((d) => d.uid),
    ["d"]
  );
  assert.deepEqual(summarize(decisions), {
    staff: 1,
    registered: 1,
    tooRecent: 1,
    orphans: 1,
  });
});

check("every decision explains itself", () => {
  // The dry run is what an operator approves, so a verdict with no reason
  // beside it is a row somebody has to take on trust.
  for (const o of [{ isStaff: true }, { hasRegistration: true }, { createdAt: daysAgo(1) }, {}]) {
    const decision = classifyAuthUser(facts(o), { now: NOW });
    assert.ok(decision.reason.length > 10, `thin reason: "${decision.reason}"`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// The date arithmetic underneath
// ─────────────────────────────────────────────────────────────────────────────

check("age is measured in whole days from the timestamps given", () => {
  assert.equal(ageInDays(daysAgo(10), NOW), 10);
  assert.equal(ageInDays(NOW, NOW), 0);
});

check("age is null rather than a guess when it cannot be told", () => {
  assert.equal(ageInDays(undefined, NOW), null);
  assert.equal(ageInDays("", NOW), null);
  assert.equal(ageInDays(daysAgo(-1), NOW), null);
  assert.equal(ageInDays(NOW, "nonsense"), null);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-auth-cleanup: ${passed} checks passed`);
