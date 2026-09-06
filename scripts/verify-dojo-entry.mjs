/**
 * Checks a dojo entering its own members.
 *
 *   npm run verify:dojo-entry
 *
 * Pure checks only: the decisions in `lib/dojo-entry.ts`, the batch schema, the
 * shared answers-to-registration builder, and the source-level properties that
 * keep the whole thing safe — that the browser cannot choose a dojo, a price, a
 * window or a waiver policy. Nothing here touches Firestore.
 *
 * The three things worth a reader's attention, because each is a rule that
 * would fail silently if it broke:
 *
 *   1. **An unsigned entry is a real state**, and `needsWaiver` is the only
 *      thing that says so. Five screens read it.
 *   2. **A dojo's cart never follows a claim**, however small the batch. The
 *      rule is `isDoorEntry` inside `cartMovesWith` and not the
 *      every-registration test, so a batch of one behaves like a batch of ten.
 *   3. **The rep is not a signer.** The batch schema has no `waiver` field at
 *      all, and the electronic path leaves the record absent rather than
 *      fabricating one.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  batchProblems,
  DEFAULT_DOJO_ENTRY_WAIVER,
  DEFAULT_REGISTRATION_MODE,
  dojoEnteredBy,
  dojoEntryAllowed,
  dojoEntryUid,
  dojoEntryWaiver,
  isDojoEntry,
  MAX_DOJO_ENTRY_BATCH,
  mayWaiveFor,
  needsWaiver,
  registrationMode,
  selfRegistrationAllowed,
  waiverModeNote,
} from "@/lib/dojo-entry";
import { cartMovesWith, claimableBy, isUnclaimed } from "@/lib/registration-claim";
import { dojoEntryParticipantSchema, dojoEntrySchema } from "@/lib/schemas";
import { buildRegistration } from "@/lib/registration-build";
import { signatureNames } from "@/lib/waiver";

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

const code = (path) =>
  readFileSync(fileURLToPath(new URL(`../src/${path}`, import.meta.url)), "utf8");

// ── What an absent setting means ────────────────────────────────────────────

check("an event that has never answered runs self-registration", () => {
  // The safe direction: a document written before dojo entry existed must not
  // acquire a second registration path by being upgraded past.
  assert.equal(DEFAULT_REGISTRATION_MODE, "individual");
  assert.equal(registrationMode(undefined), "individual");
  assert.equal(dojoEntryAllowed(undefined), false);
  assert.equal(selfRegistrationAllowed(undefined), true);
});

check("an event that has never answered does not let anybody assert a signature", () => {
  // The whole reason the default is this way round. Reading an absence as
  // "paper" would authorise a rep to swear a waiver exists on an event whose
  // organizers were never asked the question.
  assert.equal(DEFAULT_DOJO_ENTRY_WAIVER, "electronic");
  assert.equal(dojoEntryWaiver(undefined), "electronic");
});

check("only dojo mode closes the public form", () => {
  assert.equal(selfRegistrationAllowed("individual"), true);
  assert.equal(selfRegistrationAllowed("both"), true);
  assert.equal(selfRegistrationAllowed("dojo"), false);
});

check("both modes that name a dojo let a club enter people", () => {
  assert.equal(dojoEntryAllowed("dojo"), true);
  assert.equal(dojoEntryAllowed("both"), true);
  assert.equal(dojoEntryAllowed("individual"), false);
});

// ── Whose entry it is ───────────────────────────────────────────────────────

check("a dojo uid is recognised and never looks like an account", () => {
  const uid = dojoEntryUid("AKC");
  assert.equal(uid, "dojo:AKC");
  assert.equal(isDojoEntry(uid), true);
  assert.equal(dojoEnteredBy(uid), "AKC");
  // A Firebase uid is alphanumeric and can never contain a colon, which is what
  // makes the prefix safe as a placeholder rather than merely conventional.
  assert.equal(isDojoEntry("aB3xY9zQ"), false);
  assert.equal(dojoEnteredBy("aB3xY9zQ"), null);
  assert.equal(isDojoEntry(undefined), false);
});

check("both placeholders count as unclaimed", () => {
  assert.equal(isUnclaimed("door:organiser@example.org"), true);
  assert.equal(isUnclaimed("dojo:AKC"), true);
  assert.equal(isUnclaimed("aB3xY9zQ"), false);
  assert.equal(isUnclaimed(undefined), false);
});

check("a dojo-entered person claims their own entry with a verified address", () => {
  const entry = {
    id: "r1",
    registrantUid: "dojo:AKC",
    email: "kenji@example.com",
    guardianEmail: "parent@example.com",
  };
  assert.equal(claimableBy("kenji@example.com", entry), true);
  // The guardian too — a minor's entry carries both, and the guardian is who
  // will actually be signing and changing things in October.
  assert.equal(claimableBy("parent@example.com", entry), true);
  assert.equal(claimableBy("somebody@example.com", entry), false);
});

check("a dojo's cart never follows a claim, even for a batch of one", () => {
  // The rule that keeps a club's receipt with the club that paid. If this were
  // `isUnclaimed`, a one-person batch would hand the cart away and a two-person
  // batch would not — a difference nobody would find until it happened.
  const cart = { registrantUid: "dojo:AKC", registrationIds: ["r1"] };
  assert.equal(cartMovesWith(cart, ["r1"]), false);
  // A door cart still does, unchanged.
  assert.equal(
    cartMovesWith({ registrantUid: "door:organiser@example.org", registrationIds: ["r1"] }, ["r1"]),
    true
  );
});

// ── The signature ───────────────────────────────────────────────────────────

check("an absent waiver is the one thing that means unsigned", () => {
  assert.equal(needsWaiver({}), true);
  assert.equal(needsWaiver({ waiver: { signedName: "Kenji Oda" } }), false);
  // Including a paper one. The point of `method: "paper"` is that it is a real
  // signature, so nothing about it is outstanding.
  assert.equal(needsWaiver({ waiver: { method: "paper", signedName: "K. Oda" } }), false);
});

check("somebody who has pulled out is not chased for a signature", () => {
  assert.equal(needsWaiver({ status: "cancelled" }), false);
  assert.equal(needsWaiver({ status: "withdrawn" }), false);
  assert.equal(needsWaiver({ status: "awaiting-payment" }), true);
  assert.equal(needsWaiver({ status: "confirmed" }), true);
});

check("only the person or their guardian may sign", () => {
  const entry = { email: "kenji@example.com", guardian: { email: "parent@example.com" } };
  assert.equal(mayWaiveFor("KENJI@Example.com", entry), true);
  assert.equal(mayWaiveFor("parent@example.com", entry), true);
  assert.equal(mayWaiveFor("rep@example.com", entry), false);
  assert.equal(mayWaiveFor("", entry), false);
});

check("a rep cannot come back and sign for the adults they entered", () => {
  // Two independent walls, and this is the second one — `mayWaiveFor` above is
  // the first. Even holding the mailbox, the typed name has to be that
  // person's, which is the same rule that stops "asdf" signing the public form.
  assert.equal(signatureNames("Kenji Oda", "Kenji", "Oda"), true);
  assert.equal(signatureNames("The AKC representative", "Kenji", "Oda"), false);
  assert.equal(signatureNames("Kenji", "Kenji", "Oda"), false);
});

check("what a rep is told matches which branch the server will take", () => {
  assert.match(waiverModeNote("paper"), /paper/i);
  assert.match(waiverModeNote("electronic"), /signs for themselves/i);
  // An absent setting reads as the electronic sentence, the same way the server
  // resolves it — otherwise the screen would promise one thing and do the other.
  assert.equal(waiverModeNote(undefined), waiverModeNote("electronic"));
});

// ── What a batch has to satisfy ─────────────────────────────────────────────

const openBatch = { mode: "dojo", waiverMode: "electronic", windowOpen: true, count: 3 };

check("a well-formed batch on an open dojo event has nothing structurally wrong", () => {
  assert.deepEqual(batchProblems(openBatch), []);
});

check("a self-registration event refuses a batch outright", () => {
  const problems = batchProblems({ ...openBatch, mode: "individual" });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /not opened dojo entry/i);
});

check("nothing can be entered while no window is open", () => {
  const problems = batchProblems({ ...openBatch, windowOpen: false });
  assert.match(problems.join(" "), /not open/i);
});

check("an organizer previewing a roster is refused, and told that is why", () => {
  // The same refusal `requireDojoWrite` makes. Stated here as well so the
  // screen can say it before the button is pressed rather than after.
  const problems = batchProblems({ ...openBatch, readOnly: true });
  assert.match(problems.join(" "), /previewing/i);
});

check("an empty batch and an oversized one are both refused", () => {
  assert.match(batchProblems({ ...openBatch, count: 0 }).join(" "), /at least one/i);
  const over = batchProblems({ ...openBatch, count: MAX_DOJO_ENTRY_BATCH + 1 });
  // Names the number and says what to do, because a rep with sixty people has
  // a second batch to make rather than a problem to report.
  assert.match(over.join(" "), new RegExp(String(MAX_DOJO_ENTRY_BATCH)));
  assert.match(over.join(" "), /second batch/i);
  assert.deepEqual(batchProblems({ ...openBatch, count: MAX_DOJO_ENTRY_BATCH }), []);
});

// ── The batch schema ────────────────────────────────────────────────────────

const person = {
  firstName: "Kenji",
  lastName: "Oda",
  email: "kenji@example.com",
  phone: "555-0100",
  address: { street1: "1 Main St", city: "Springfield", state: "MA", postalCode: "01000" },
  ageOptionId: "adult",
  rank: { grade: "3-dan" },
  dayIds: ["sat"],
  meals: [],
  teamPreference: "none",
};

check("the batch schema has no waiver field at all", () => {
  // Not "ignores one" — a rep consenting to sign electronically on another
  // adult's behalf is the thing that must be impossible to express. Zod strips
  // unknown keys, so an attempt to smuggle one simply does not arrive.
  const parsed = dojoEntryParticipantSchema.parse({
    ...person,
    waiver: {
      consentToElectronicRecords: true,
      intentToSign: true,
      signedName: "Kenji Oda",
      signedByGuardian: false,
    },
  });
  assert.equal("waiver" in parsed, false);
});

check("the batch schema takes no dojo from the browser", () => {
  // The rule the whole portal rests on. `createDojoEntry` stamps the dojo from
  // the session, so a `dojoId` on the wire would be one an attacker chooses.
  const parsed = dojoEntryParticipantSchema.parse({
    ...person,
    dojoId: "SOMEBODY-ELSE",
    dojoNameRaw: "Somebody else's club",
  });
  assert.equal("dojoId" in parsed, false);
  assert.equal("dojoNameRaw" in parsed, false);
});

check("a paper waiver may be transcribed, and a guardian must be named", () => {
  const ok = dojoEntryParticipantSchema.safeParse({
    ...person,
    paperWaiver: { collected: true, signedName: "K. Oda", signedByGuardian: false },
  });
  assert.equal(ok.success, true);
  assert.equal(ok.data.paperWaiver.signedName, "K. Oda");

  // `collected` is a literal(true): there is no way through this that stores a
  // registration with nothing behind it.
  assert.equal(
    dojoEntryParticipantSchema.safeParse({
      ...person,
      paperWaiver: { collected: false, signedName: "K. Oda", signedByGuardian: false },
    }).success,
    false
  );

  assert.equal(
    dojoEntryParticipantSchema.safeParse({
      ...person,
      paperWaiver: { collected: true, signedName: "K. Oda", signedByGuardian: true },
    }).success,
    false
  );
});

check("a batch is capped and cannot be empty", () => {
  assert.equal(dojoEntrySchema.safeParse([]).success, false);
  assert.equal(dojoEntrySchema.safeParse([person]).success, true);
  assert.equal(
    dojoEntrySchema.safeParse(Array.from({ length: MAX_DOJO_ENTRY_BATCH + 1 }, () => person))
      .success,
    false
  );
});

// ── The shared builder ──────────────────────────────────────────────────────

const settings = {
  year: "2026",
  days: [
    { id: "sat", date: "2026-04-18", kind: "seminar", label: "Saturday" },
    { id: "sun", date: "2026-04-19", kind: "tournament", label: "Sunday" },
  ],
  ageCutoffDate: "2026-04-19",
  ageOptions: [
    { id: "adult", label: "18–45", minYears: 18, maxYears: 45, order: 1 },
    { id: "youth-12", label: "12", minYears: 12, maxYears: 12, order: 2 },
  ],
  registrationWindows: [
    {
      id: "regular",
      label: "Regular registration",
      opensAt: "2026-01-01",
      closesAt: "2026-04-10",
      lateFeePerEvent: 0,
      mealsEnabled: true,
      allowedDayIds: ["sat", "sun"],
    },
  ],
  hostDojoIds: [],
  courts: ["A"],
  activeDayId: null,
  phase: "registration-open",
  published: { participants: false, shinpan: false, schedule: false, brackets: false, results: false },
  contactEmail: "organiser@example.org",
  tournamentNumber: 15,
  seminarNumber: 15,
  venues: [],
};

const pricing = {
  year: "2026",
  currency: "USD",
  items: [
    {
      id: "day-sat",
      kind: "event-day",
      label: "Saturday seminar",
      dayIds: ["sat"],
      amountCents: 5000,
      active: true,
      order: 10,
    },
  ],
  feeWaiver: { enabled: false, minRankValue: 7 },
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const context = {
  year: "2026",
  settings,
  pricing,
  divisions: [],
  date: "2026-02-01",
  now: "2026-02-01T12:00:00.000Z",
  cartId: "cart1",
  registrationId: "reg1",
  registrantUid: "dojo:AKC",
};

check("the builder produces an unsigned entry when no waiver is handed to it", () => {
  const built = buildRegistration({ ...person, dojoId: "AKC" }, context);
  assert.equal(built.ok, true);
  // Absent, not empty. A record with `signedName: ""` is a record claiming a
  // signature was taken, which is the thing this codebase does not do.
  assert.equal("waiver" in built.registration, false);
  assert.equal(needsWaiver(built.registration), true);
  assert.equal(built.registration.registrantUid, "dojo:AKC");
  assert.equal(built.registration.subtotalCents, 5000);
});

check("the request to sign is recorded alongside the absence", () => {
  const built = buildRegistration(
    { ...person, dojoId: "AKC" },
    { ...context, waiverRequest: { requestedAt: context.now, requestedBy: "rep@example.com" } }
  );
  assert.equal(built.ok, true);
  assert.equal(built.registration.waiverRequestedBy, "rep@example.com");
  assert.equal(built.registration.waiverRequestedAt, context.now);
});

check("a minor entered without a guardian is refused, whoever is entering them", () => {
  // The public form's rule, applied to the dojo path because it is the same
  // rule — the waiver is not enforceable against a minor's own signature.
  const built = buildRegistration(
    { ...person, dojoId: "AKC", ageOptionId: "youth-12" },
    context
  );
  assert.equal(built.ok, false);
  assert.match(built.problems.join(" "), /parent or guardian/i);
});

check("the builder refuses a day the event does not have", () => {
  const built = buildRegistration({ ...person, dojoId: "AKC", dayIds: ["mon"] }, context);
  assert.equal(built.ok, false);
  assert.match(built.problems.join(" "), /not one of the event days/i);
});

check("the builder refuses a cart priced outside every window", () => {
  // The gate that moved here from `createRegistrationCart` when dojo entry
  // became a second caller. `verify:rehearsal` pins that it lives here; this
  // pins that it still refuses.
  const built = buildRegistration({ ...person, dojoId: "AKC" }, { ...context, date: "2026-06-01" });
  assert.equal(built.ok, false);
  assert.match(built.problems.join(" "), /not open/i);
});

// ── Source-level properties ─────────────────────────────────────────────────

check("the write takes its dojo from the session and never from its input", () => {
  const src = code("lib/dojo-portal-writes/entries.ts");
  assert.ok(/requireDojoWrite\(\)/.test(src), "createDojoEntry is not write-guarded");
  /*
   * **No parameter in this file names a dojo**, which is the portal's whole
   * security model: every write here re-derives the club from the rep's
   * session, so a rep cannot enter another club's people by posting an id.
   *
   * The batch itself moved to `lib/dojo-batch.ts` when an organizer gained the
   * ability to enter a roster *for* a club. That function does take a dojo,
   * deliberately, behind `requireAdmin()`. It was moved rather than left here
   * precisely so this assertion keeps meaning what it says — the rule was not
   * widened to fit a new caller.
   */
  assert.ok(
    !/dojoId\s*[:?]\s*(unknown|string)/.test(src),
    "a function in the portal's write accepts a dojo id"
  );
  assert.ok(
    /enterDojoBatch\(\{\s*\.\.\.guard\.value/.test(src),
    "the portal's write does not hand the guard's own session to the batch"
  );
});

check("the shared batch takes a dojo only behind an explicit admin guard", () => {
  const src = code("lib/dojo-batch.ts");
  // It does take one — that is what it is for — so what matters is that the
  // organizer's entry point cannot be reached without `requireAdmin`, and that
  // the log records which kind of actor made the batch.
  assert.ok(/requireAdmin\(\)/.test(src), "the organizer's batch entry is not admin-guarded");
  assert.ok(
    /actorKind:\s*actor\.actorKind/.test(src),
    "the audit entry does not record which kind of actor made the batch"
  );
});

check("the write reads the waiver policy from settings and never from the wire", () => {
  const src = code("lib/dojo-batch.ts");
  assert.ok(
    /dojoEntryWaiver\(settings\.dojoEntryWaiver\)/.test(src),
    "the waiver mode is not read from the settings document"
  );
  // A batch carrying a paper waiver on an electronic event is refused rather
  // than ignored. Ignoring it would let a rep pick the mode by posting.
  assert.ok(/!wantsPaper && carriesPaper\.length/.test(src), "an unexpected paper waiver is not refused");
  assert.ok(/wantsPaper && carriesPaper\.length !== people\.length/.test(src), "a missing paper waiver is not refused");
});

check("the write prices against the server's own date, with no window argument", () => {
  const src = code("lib/dojo-batch.ts");
  assert.ok(/const date = today\(\);/.test(src), "the batch is not priced against today");
  assert.ok(!/asWindowId/.test(src), "createDojoEntry accepts a window");
});

check("signing is the only way an absent waiver becomes a present one", () => {
  const src = code("lib/registration-waiver.ts");
  assert.ok(/requireRegistrant\(\)/.test(src), "signing does not demand a verified address");
  assert.ok(/mayWaiveFor\(/.test(src), "signing does not check whose entry it is");
  assert.ok(/needsWaiver\(registration\)/.test(src), "signing can overwrite an existing signature");
  assert.ok(/signatureNames\(/.test(src), "signing accepts any typed name");
  // It writes the signature and nothing else. A legal act that also moved a
  // division or a price would be a change nobody reads as one.
  assert.ok(/\.update\(\{ waiver, updatedAt: now \}\)/.test(src), "signing writes more than the waiver");
});

check("no screen decides for itself whether an entry is unsigned", () => {
  // One predicate, five readers. A bare `!r.waiver` in any of them is how a
  // later change — a second unsigned state, an event that waives the waiver —
  // lands in four places out of five.
  for (const path of [
    "lib/dojo-portal.ts",
    "lib/registrations-export.ts",
    "app/admin/registrations/page.tsx",
    "app/register/manage/page.tsx",
    "app/register/manage/[registrationId]/waiver/page.tsx",
  ]) {
    const src = code(path);
    assert.ok(/needsWaiver\(/.test(src), `${path} does not use needsWaiver`);
    assert.ok(!/!\s*\w+\.waiver\b/.test(src), `${path} tests for an absent waiver itself`);
  }
});

if (failures.length) {
  console.error(`verify:dojo-entry — ${failures.length} failed:\n`);
  for (const failure of failures) console.error(`  ✗ ${failure}\n`);
  process.exit(1);
}
console.log(`verify:dojo-entry — ${passed} checks passed`);
