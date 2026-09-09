/**
 * Checks the CSV exports and 33.
 *
 *   npm run verify:exports
 *
 * Pure checks only: CSV quoting, the shared filter predicate the screen and
 * the export route both call, and the export row builder against a
 * hand-built registration. Nothing here touches Firestore.
 */
import assert from "node:assert/strict";

import { csvField, toCsv } from "@/lib/csv";
import {
  filterRegistrationRows,
  matchesRegistrationFilter,
  parseRegistrationFilterParams,
  sortRegistrationRows,
} from "@/lib/registrations-filter";
import {
  EXPORT_HEADER,
  owedCentsFor,
  registrationExportRow,
  registrationFilterRow,
} from "@/lib/registrations-export";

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

// ── CSV quoting ─────────────────────────────────────────────────────────────

check("a plain field is not quoted", () => {
  assert.equal(csvField("Bayside Kenyukai"), "Bayside Kenyukai");
});

check("a comma forces quoting", () => {
  assert.equal(csvField("Oda, Kenji"), '"Oda, Kenji"');
});

check("an embedded quote is doubled and the field quoted", () => {
  assert.equal(csvField('say "hi"'), '"say ""hi"""');
});

check("undefined and null become an empty field, not the string", () => {
  assert.equal(csvField(undefined), "");
  assert.equal(csvField(null), "");
});

check("toCsv writes the header first and CRLF between rows", () => {
  const doc = toCsv(["A", "B"], [["1", "2"]]);
  assert.equal(doc, "A,B\r\n1,2\r\n");
});

// ── The shared filter ───────────────────────────────────────────────────────

const row = (over = {}) => ({
  name: "Kenji Oda",
  email: "kenji@example.com",
  dojoId: "bayside-kenyukai",
  dojoLabel: "BAY",
  divisionLabel: "Boys 12–13",
  divisionIds: ["div-boys-12-13"],
  dayIds: ["sat"],
  status: "confirmed",
  owedCents: 0,
  flagCount: 0,
  ...over,
});

check("no params matches everyone", () => {
  assert.equal(matchesRegistrationFilter(row(), parseRegistrationFilterParams(new URLSearchParams())), true);
});

check("dojo narrows by id, not by label", () => {
  const params = parseRegistrationFilterParams(new URLSearchParams({ dojo: "bayside-kenyukai" }));
  assert.equal(matchesRegistrationFilter(row(), params), true);
  assert.equal(matchesRegistrationFilter(row({ dojoId: "other" }), params), false);
});

check('status "owing" is about money, not confirmation state', () => {
  const params = parseRegistrationFilterParams(new URLSearchParams({ status: "owing" }));
  assert.equal(matchesRegistrationFilter(row({ status: "confirmed", owedCents: 0 }), params), false);
  assert.equal(matchesRegistrationFilter(row({ status: "confirmed", owedCents: 5000 }), params), true);
});

check("an unrecognized status value falls back to \"all\" rather than matching nothing", () => {
  const params = parseRegistrationFilterParams(new URLSearchParams({ status: "bogus" }));
  assert.equal(params.status, "all");
  assert.equal(matchesRegistrationFilter(row(), params), true);
});

check("search matches name, email, dojo or division, case-insensitively", () => {
  const params = parseRegistrationFilterParams(new URLSearchParams({ search: "KENJI" }));
  assert.equal(matchesRegistrationFilter(row(), params), true);
  assert.equal(
    matchesRegistrationFilter(row({ name: "Someone Else", email: "x@x.com" }), params),
    false
  );
});

check("filterRegistrationRows is matchesRegistrationFilter applied over an array", () => {
  const rows = [row(), row({ dojoId: "other", name: "Other Person" })];
  const params = parseRegistrationFilterParams(new URLSearchParams({ dojo: "bayside-kenyukai" }));
  assert.equal(filterRegistrationRows(rows, params).length, 1);
});

// ── The order the screen shows ──────────────────────────────────────────────

/** Only the three fields ordering reads. */
const person = (createdAt, lastName, first = "A") => ({
  createdAt,
  lastName,
  name: `${first} ${lastName}`,
});

check("newest first is the most recent submission at the top", () => {
  const rows = [
    person("2026-03-04T13:32:09.361Z", "Oda"),
    person("2026-03-07T02:54:22.441Z", "Tanaka"),
    person("2026-03-05T01:36:24.529Z", "Sato"),
  ];
  assert.deepEqual(
    sortRegistrationRows(rows, "newest").map((r) => r.lastName),
    ["Tanaka", "Sato", "Oda"]
  );
  assert.deepEqual(
    sortRegistrationRows(rows, "oldest").map((r) => r.lastName),
    ["Oda", "Sato", "Tanaka"]
  );
});

check("an edit does not move somebody — only createdAt is read", () => {
  // The row carries no `updatedAt` at all, which is the point: there is no
  // field here an edit could touch that ordering would notice.
  const rows = [person("2026-03-01T00:00:00.000Z", "Adams"), person("2026-03-02T00:00:00.000Z", "Watanabe")];
  assert.deepEqual(
    sortRegistrationRows(rows.map((r) => ({ ...r, updatedAt: "2026-09-01T00:00:00.000Z" })), "newest").map(
      (r) => r.lastName
    ),
    ["Watanabe", "Adams"]
  );
});

check("a family registered in one submission stays together and stays put", () => {
  // Three rows, one `createdAt` to the millisecond — which is what a family
  // cart produces. Without the surname tie-break their order is whatever
  // Firestore happened to return, and rows appear to move between reloads.
  const at = "2026-03-04T13:32:09.361Z";
  const family = [person(at, "Oda", "Kenji"), person(at, "Oda", "Aiko"), person(at, "Adams", "Yuki")];
  assert.deepEqual(sortRegistrationRows(family, "newest").map((r) => r.lastName), ["Adams", "Oda", "Oda"]);
  assert.deepEqual(
    sortRegistrationRows([...family].reverse(), "newest").map((r) => r.name),
    ["Yuki Adams", "Aiko Oda", "Kenji Oda"],
    "same answer whatever order they arrive in"
  );
});

check("surname A–Z orders by surname, not by the displayed given name", () => {
  const rows = [person("2026-03-01T00:00:00.000Z", "Adams", "Zoe"), person("2026-03-02T00:00:00.000Z", "Watanabe", "Aiko")];
  assert.deepEqual(
    sortRegistrationRows(rows, "name").map((r) => r.lastName),
    ["Adams", "Watanabe"]
  );
});

check("sorting returns a new array and leaves the caller's alone", () => {
  const rows = [person("2026-03-01T00:00:00.000Z", "Adams"), person("2026-03-02T00:00:00.000Z", "Watanabe")];
  const sorted = sortRegistrationRows(rows, "newest");
  assert.notEqual(sorted, rows);
  assert.equal(rows[0].lastName, "Adams", "the input is untouched");
});

// ── The export row builder ──────────────────────────────────────────────────

const registration = {
  id: "reg-1",
  firstName: "Kenji",
  lastName: "Oda",
  email: "kenji@example.com",
  phone: "555-0100",
  address: { street1: "1 Example Road", city: "Springfield", state: "Example State", postalCode: "00001" },
  dojoId: "bayside-kenyukai",
  dojoNameRaw: undefined,
  isMinor: false,
  dayIds: ["sat", "sun"],
  meals: [{ priceItemId: "sat-lunch", optionId: "beef", quantity: 1 }],
  individualDivisionId: "div-boys-12-13",
  teamPreference: "own-dojo",
  waiver: {},
  lineItems: [],
  subtotalCents: 6800,
  feeWaived: false,
  windowId: "regular",
  status: "confirmed",
  flags: [{ id: "f1", kind: "other", message: "note", raisedBy: "x", raisedAt: "2026-01-01", resolvedAt: "2026-01-02" }],
  createdAt: "2026-01-01T00:00:00.000Z",
  confirmedAt: "2026-01-02T00:00:00.000Z",
  cartId: "cart-1",
  age: { optionId: "adult", label: "Adult" },
  rank: { grade: "3-dan" },
  teamId: undefined,
  notes: undefined,
  guardian: undefined,
  gender: undefined,
  dateOfBirth: undefined,
};

const labels = {
  dojos: new Map([["bayside-kenyukai", { id: "bayside-kenyukai", name: "Bayside Kenyukai", abbrev: "BAY" }]]),
  divisions: new Map([["div-boys-12-13", { id: "div-boys-12-13", name: "Boys 12-13" }]]),
  days: new Map([
    ["sat", { id: "sat", label: "Saturday — Oct 11" }],
    ["sun", { id: "sun", label: "Sunday — Oct 12" }],
  ]),
  priceItems: new Map([
    ["sat-lunch", { id: "sat-lunch", label: "Saturday lunch", options: [{ id: "beef", label: "Grilled beef" }] }],
  ]),
};

check("owedCentsFor sums unpaid, non-void carts naming the registration", () => {
  const carts = new Map([
    ["cart-1", { registrationIds: ["reg-1"], status: "awaiting-payment", totalCents: 6800 }],
    ["cart-2", { registrationIds: ["reg-1"], status: "void", totalCents: 500 }],
    ["cart-3", { registrationIds: ["reg-1"], status: "paid", totalCents: 200 }],
  ]);
  assert.equal(owedCentsFor(registration, carts), 6800);
});

check("registrationFilterRow resolves labels the same way the export row does", () => {
  const carts = new Map();
  const filterRow = registrationFilterRow(registration, carts, labels);
  assert.equal(filterRow.dojoLabel, "BAY");
  assert.equal(filterRow.divisionLabel, "Boys 12-13");
  assert.equal(filterRow.flagCount, 0, "the one flag is resolved");
});

check("registrationExportRow has one field per EXPORT_HEADER column", () => {
  const carts = new Map();
  const exportRow = registrationExportRow(registration, carts, labels);
  assert.equal(exportRow.length, EXPORT_HEADER.length);
});

check("registrationExportRow carries what the print sheet deliberately omits", () => {
  const carts = new Map();
  const exportRow = registrationExportRow(registration, carts, labels);
  const byHeader = Object.fromEntries(EXPORT_HEADER.map((h, i) => [h, exportRow[i]]));
  assert.equal(byHeader["Email"], "kenji@example.com");
  assert.equal(byHeader["Phone"], "555-0100");
  assert.equal(byHeader["Address line 1"], "1 Example Road");
  assert.equal(byHeader["Meals"], "Saturday lunch (Grilled beef)");
  assert.equal(byHeader["Subtotal"], "68.00");
});

check("The Waiver column tells signed, paper and unsigned apart", () => {
  // Three states, not two. An organizer reconciling a folder of paper forms
  // needs to know which rows to expect one for, and a dojo-entered person with
  // no signature yet must never read as merely "no".
  const carts = new Map();
  const columnFor = (r) => {
    const row = registrationExportRow(r, carts, labels);
    return Object.fromEntries(EXPORT_HEADER.map((h, i) => [h, row[i]]))["Waiver"];
  };

  assert.equal(columnFor(registration), "signed");
  assert.equal(
    columnFor({ ...registration, waiver: { ...registration.waiver, method: "paper" } }),
    "paper"
  );
  const { waiver, ...unsigned } = registration;
  void waiver;
  assert.equal(columnFor(unsigned), "unsigned");
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-exports: ${passed} checks passed`);
