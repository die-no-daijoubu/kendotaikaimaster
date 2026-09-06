/**
 * Checks which questions an event asks, and what happens to the answers.
 *
 *   npm run verify:collection-policy
 *
 * Two failures matter here and they fail in opposite directions.
 *
 * **Asking for less than the event wants** would let a registration through
 * with no address on an event that needs one, and nobody would notice until
 * somebody went looking for it months later.
 *
 * **Storing what the event stopped asking for** is the quieter one and the
 * reason `omitUncollected` exists at all: refusing to *require* a field
 * achieves nothing if a browser that still posts one has it written to the
 * database anyway. A setting that appears to work and does not is worse than no
 * setting, because it is believed.
 */
import assert from "node:assert/strict";

import {
  COLLECTABLE_FIELDS,
  DEFAULT_COLLECTION,
  collectionPolicy,
  collectionProblems,
  collectsAnythingOptional,
  omitUncollected,
} from "@/lib/collection-policy";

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

const ALL = { address: true, phone: true };
const NONE = { address: false, phone: false };
const full = () => ({
  phone: "555-0101",
  address: { street1: "1 Sample Street", city: "Springfield", state: "MA", postalCode: "02134" },
});

// ─────────────────────────────────────────────────────────────────────────────
// Absent means asked — the rule an existing deployment depends on
// ─────────────────────────────────────────────────────────────────────────────

check("an event with no setting asks for everything", () => {
  // A stored registration carries no record of which policy was in force when
  // it was made. Reading an absence as "not collected" would make every year
  // before this setting existed look as though it had never asked for an
  // address it plainly did ask for.
  assert.deepEqual(collectionPolicy(undefined), DEFAULT_COLLECTION);
  assert.deepEqual(collectionPolicy(null), DEFAULT_COLLECTION);
  assert.deepEqual(collectionPolicy({}), DEFAULT_COLLECTION);
  assert.deepEqual(collectionPolicy({ collect: {} }), DEFAULT_COLLECTION);
  assert.deepEqual(DEFAULT_COLLECTION, ALL);
});

check("a half-answered setting keeps asking for the rest", () => {
  assert.deepEqual(collectionPolicy({ collect: { address: false } }), {
    address: false,
    phone: true,
  });
});

check("false is honoured, not treated as absent", () => {
  // The bug this guards: `settings.collect.address ?? true` written as
  // `settings.collect.address || true`, which can never be off.
  assert.equal(collectionPolicy({ collect: { address: false } }).address, false);
  assert.equal(collectionPolicy({ collect: { phone: false } }).phone, false);
});

// ─────────────────────────────────────────────────────────────────────────────
// Refusing what the event does want
// ─────────────────────────────────────────────────────────────────────────────

check("a complete submission passes whatever the policy", () => {
  assert.deepEqual(collectionProblems(full(), ALL), []);
  assert.deepEqual(collectionProblems(full(), NONE), []);
});

check("a missing address is refused when the event asks for one", () => {
  assert.equal(collectionProblems({ phone: "555" }, ALL).length, 1);
  assert.match(collectionProblems({ phone: "555" }, ALL)[0], /address/i);
});

check("a missing phone is refused when the event asks for one", () => {
  const problems = collectionProblems({ address: { street1: "12 Maple" } }, ALL);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /phone/i);
});

check("whitespace is not an answer", () => {
  const problems = collectionProblems({ phone: "   ", address: { street1: "  " } }, ALL);
  assert.equal(problems.length, 2);
});

check("nothing is demanded that the event does not ask for", () => {
  assert.deepEqual(collectionProblems({}, NONE), []);
  assert.deepEqual(collectionProblems({}, { address: false, phone: true }).length, 1);
});

check("a field supplied anyway is never an error", () => {
  // A browser posting an address to an event that stopped asking is not an
  // attack. It is dropped on the way to storage, not refused at the door.
  assert.deepEqual(collectionProblems(full(), NONE), []);
});

// ─────────────────────────────────────────────────────────────────────────────
// Not storing what the event stopped asking for
// ─────────────────────────────────────────────────────────────────────────────

check("a switched-off field is removed, not emptied", () => {
  const out = omitUncollected(full(), NONE);
  // Absent, rather than present-and-empty: Firestore rejects `undefined`, and
  // an empty string is indistinguishable from an answer nobody gave.
  assert.ok(!("address" in out));
  assert.ok(!("phone" in out));
});

check("a collected field is left exactly as it was", () => {
  const input = full();
  const out = omitUncollected(input, ALL);
  assert.deepEqual(out.address, input.address);
  assert.equal(out.phone, input.phone);
});

check("the fields are dropped independently", () => {
  const out = omitUncollected(full(), { address: false, phone: true });
  assert.ok(!("address" in out));
  assert.equal(out.phone, "555-0101");
});

check("everything else on the submission survives untouched", () => {
  const input = { ...full(), firstName: "Kenji", dayIds: ["sat"], subtotalCents: 6000 };
  const out = omitUncollected(input, NONE);
  assert.equal(out.firstName, "Kenji");
  assert.deepEqual(out.dayIds, ["sat"]);
  assert.equal(out.subtotalCents, 6000);
});

check("the input is not mutated", () => {
  // Callers pass the parsed submission and then go on using it.
  const input = full();
  omitUncollected(input, NONE);
  assert.equal(input.phone, "555-0101");
  assert.ok(input.address);
});

// ─────────────────────────────────────────────────────────────────────────────
// The question the wizard asks and the rule the server enforces are one list
// ─────────────────────────────────────────────────────────────────────────────

check("every switch in the policy is a question somebody is asked", () => {
  // A field added to the policy and not to `COLLECTABLE_FIELDS` would be a rule
  // nobody was ever offered a choice about — enforced, and invisible.
  const asked = new Set(COLLECTABLE_FIELDS.map((f) => f.key));
  for (const key of Object.keys(DEFAULT_COLLECTION)) {
    assert.ok(asked.has(key), `"${key}" is enforced but never asked about`);
  }
});

check("every question maps to a real switch", () => {
  for (const field of COLLECTABLE_FIELDS) {
    assert.ok(field.key in DEFAULT_COLLECTION, `"${field.key}" is asked but never enforced`);
    assert.ok(field.label.trim().length > 2);
    assert.ok(field.hint.trim().length > 20, `thin hint for "${field.key}"`);
  }
});

check("the address hint says to turn it off unless it is used", () => {
  // The whole reason this setting exists. If the wording ever softens into
  // "optional", the question stops being asked in the only way that works.
  const address = COLLECTABLE_FIELDS.find((f) => f.key === "address");
  assert.match(address.hint, /turn this off/i);
});

check("an event can be asked whether it collects anything optional at all", () => {
  assert.equal(collectsAnythingOptional(ALL), true);
  assert.equal(collectsAnythingOptional({ address: false, phone: true }), true);
  assert.equal(collectsAnythingOptional(NONE), false);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-collection-policy: ${passed} checks passed`);
