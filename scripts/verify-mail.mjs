/**
 * Checks the text of every email the app sends.
 *
 *   npm run verify:mail
 *
 * An email is the only artefact of this system most registrants keep, and the
 * one thing that cannot be corrected after the fact. These assert the things
 * that go wrong silently: a total that disagrees with the line items, an
 * `undefined` in a subject line, an HTML-only message, and unescaped user text
 * in the markup.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  invoiceDue,
  registrationConfirmation,
  registrationEdited,
  registrationReinstated,
  registrationWithdrawn,
  refundRecorded,
  signInLink,
} from "@/lib/mail-templates";
import { heldByPause, describePause } from "@/lib/mail-policy";
import { REHEARSAL_YEAR } from "@/lib/rehearsal";
import { SEED_SETTINGS } from "@/lib/seed/event";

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

const BASE = {
  year: "2026",
  days: SEED_SETTINGS.days,
  venues: SEED_SETTINGS.venues,
  manageUrl: "https://example.org/register/manage",
  contactEmail: "organiser@example.org",
};

const participant = (over = {}) => ({
  name: "Kei Watanabe",
  detail: "Sunday tournament · Men's 3 Dan",
  lineItems: [
    { priceItemId: "day-sun", label: "Sunday tournament", quantity: 1, unitAmountCents: 5000, amountCents: 5000 },
    { priceItemId: "meal-sun-lunch", label: "Sunday lunch", quantity: 1, unitAmountCents: 1800, amountCents: 1800 },
  ],
  subtotalCents: 6800,
  feeWaived: false,
  ...over,
});

/** Every template, for the checks that must hold across all of them. */
const all = () => [
  registrationConfirmation({ ...BASE, participants: [participant()], totalCents: 6800 }),
  registrationEdited({
    ...BASE,
    participantName: "Kei Watanabe",
    changes: [{ field: "Division", from: "Men's 3 Dan", to: "Men's 4 Dan and above" }],
  }),
  refundRecorded({ ...BASE, participantName: "Kei Watanabe", amountCents: 1800, reason: "Dropped Sunday lunch." }),
  registrationWithdrawn({
    ...BASE,
    participantName: "Kei Watanabe",
    kind: "cancelled",
    refundDueCents: 6800,
  }),
  registrationWithdrawn({ ...BASE, participantName: "Kei Watanabe", kind: "withdrawn" }),
  registrationReinstated({ ...BASE, participantName: "Kei Watanabe", amountDueCents: 5000 }),
  invoiceDue({
    ...BASE,
    participantNames: ["Kei Watanabe"],
    amountCents: 6800,
    lineItems: participant().lineItems,
    payUrl: "https://example.org/register/checkout/cart-1",
    isTopUp: false,
  }),
  signInLink({ ...BASE, url: "https://example.org/register?token=abc" }),
];

// ── Things that must hold for every message ─────────────────────────────────

check("every message has a subject, HTML and plain text", () => {
  for (const mail of all()) {
    assert.ok(mail.subject.length > 0, "empty subject");
    assert.ok(mail.html.length > 0, "empty html");
    // A payment confirmation with no text part is the classic spam-folder
    // shape. Text is not politeness here.
    assert.ok(mail.text.length > 0, "empty text");
  }
});

check("no message leaks undefined, null or NaN", () => {
  // The usual cause is an optional field interpolated without a guard, and it
  // reaches the registrant looking exactly like a bug, because it is one.
  for (const mail of all()) {
    for (const part of [mail.subject, mail.html, mail.text]) {
      assert.doesNotMatch(part, /undefined|null|NaN|\[object Object\]/, part.slice(0, 120));
    }
  }
});

check("every message names the tournament and how to reply", () => {
  for (const mail of all()) {
    assert.match(mail.text, /organiser@example.org/i, "no contact address");
  }
});

check("nothing renders a bare template placeholder", () => {
  for (const mail of all()) {
    assert.doesNotMatch(mail.html, /\$\{/, "unresolved interpolation");
  }
});

// ── The confirmation ────────────────────────────────────────────────────────

check("the confirmation totals the line items it prints", () => {
  const mail = registrationConfirmation({
    ...BASE,
    participants: [participant()],
    totalCents: 6800,
  });
  assert.match(mail.text, /\$50\.00/);
  assert.match(mail.text, /\$18\.00/);
  assert.match(mail.text, /Total paid\s+\$68\.00/);
});

check("a multi-person cart names everybody and totals the lot", () => {
  const mail = registrationConfirmation({
    ...BASE,
    participants: [
      participant(),
      participant({ name: "Aiko Watanabe", detail: "Sunday tournament · Junior Youth", subtotalCents: 3500, lineItems: [
        { priceItemId: "day-sun", label: "Sunday tournament", quantity: 1, unitAmountCents: 3500, amountCents: 3500 },
      ] }),
    ],
    totalCents: 10_300,
  });
  assert.match(mail.subject, /2 registrations/);
  assert.match(mail.text, /Kei Watanabe/);
  assert.match(mail.text, /Aiko Watanabe/);
  assert.match(mail.text, /Total paid\s+\$103\.00/);
});

check("one person gets the singular subject", () => {
  const mail = registrationConfirmation({ ...BASE, participants: [participant()], totalCents: 6800 });
  assert.match(mail.subject, /You're registered/);
  assert.doesNotMatch(mail.subject, /1 registrations/);
});

check("a waived registration still lists what was ordered", () => {
  /**
   * **The "guest of the tournament" line was removed**, at an organizer's
   * request, along with the same sentence on the landing page. The
   * waiver itself is unchanged and still applies — what went is the app saying
   * so in the confirmation.
   *
   * So this no longer looks for that sentence. What it still guards is the
   * thing the sentence was protecting against: a waived person whose meals are
   * charged must see those meals, not a bare total with nothing under it.
   */
  const mail = registrationConfirmation({
    ...BASE,
    participants: [participant({ feeWaived: true, subtotalCents: 1800 })],
    totalCents: 1800,
  });
  assert.match(mail.text, /Sunday lunch/);
  assert.match(mail.text, /\$18\.00/);
});

check("a quantity above one is shown", () => {
  // Two bentos on one registration is a real order, and a confirmation that
  // silently shows one is how the catering count comes out wrong.
  const mail = registrationConfirmation({
    ...BASE,
    participants: [
      participant({
        lineItems: [
          { priceItemId: "meal-sun-lunch", label: "Sunday lunch", quantity: 2, unitAmountCents: 1800, amountCents: 3600 },
        ],
        subtotalCents: 3600,
      }),
    ],
    totalCents: 3600,
  });
  assert.match(mail.text, /Sunday lunch x2/);
  assert.match(mail.html, /×2/);
});

check("the confirmation carries the schedule and the venue", () => {
  const mail = registrationConfirmation({ ...BASE, participants: [participant()], totalCents: 6800 });
  // People search this email in April for the doors-open time rather than
  // going back to the website.
  assert.match(mail.text, /April 19, 2026/);
  assert.match(mail.text, /Northgate Community Gym/);
  assert.match(mail.text, /doors 7:30 AM/i);
});

check("a payment reference appears only when there was a payment", () => {
  const paid = registrationConfirmation({
    ...BASE,
    participants: [participant()],
    totalCents: 6800,
    paymentReference: "8XY12345AB678901C",
  });
  assert.match(paid.text, /8XY12345AB678901C/);

  const free = registrationConfirmation({
    ...BASE,
    participants: [participant({ feeWaived: true, subtotalCents: 0, lineItems: [] })],
    totalCents: 0,
  });
  assert.doesNotMatch(free.text, /Payment reference/);
});

// ── Escaping ────────────────────────────────────────────────────────────────

check("a name containing HTML is escaped, not rendered", () => {
  // Names are user input and go straight into the markup. This is the one
  // injection surface an email template has.
  const mail = registrationConfirmation({
    ...BASE,
    participants: [participant({ name: '<script>alert("x")</script>' })],
    totalCents: 6800,
  });
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.html, /&lt;script&gt;/);
});

check("an ampersand in a dojo name survives", () => {
  const mail = registrationConfirmation({
    ...BASE,
    participants: [participant({ detail: "Glenlake Kendo & Iaido · Men's Kyu" })],
    totalCents: 6800,
  });
  assert.match(mail.html, /Glenlake Kendo &amp; Iaido/);
  assert.match(mail.text, /Glenlake Kendo & Iaido/);
});

// ── The edit notice ─────────────────────────────────────────────────────────

check("an edit shows what changed, both before and after", () => {
  const mail = registrationEdited({
    ...BASE,
    participantName: "Kei Watanabe",
    changes: [
      { field: "Division", from: "Men's 3 Dan", to: "Men's 4 Dan and above" },
      { field: "Saturday lunch", from: "Grilled chicken", to: "Grilled beef" },
    ],
  });
  assert.match(mail.text, /Division: Men's 3 Dan -> Men's 4 Dan and above/);
  assert.match(mail.text, /Saturday lunch: Grilled chicken -> Grilled beef/);
  assert.match(mail.subject, /Kei Watanabe/);
});

check("a top-up is stated with a way to pay it", () => {
  const mail = registrationEdited({
    ...BASE,
    participantName: "Kei Watanabe",
    changes: [{ field: "Days", from: "Sunday", to: "Saturday, Sunday" }],
    amountDueCents: 5000,
    payUrl: "https://example.org/register/pay/cart-2",
  });
  assert.match(mail.text, /adds \$50\.00/);
  assert.match(mail.text, /cart-2/);
});

check("a refund owed never promises a date", () => {
  // Refunds are made by hand in PayPal by an organizer. "Within 5 days" in an
  // automated email is a promise the app cannot keep.
  const mail = registrationEdited({
    ...BASE,
    participantName: "Kei Watanabe",
    changes: [{ field: "Days", from: "Saturday, Sunday", to: "Sunday" }],
    refundDueCents: 5000,
  });
  assert.match(mail.text, /reduces your total by \$50\.00/);
  assert.doesNotMatch(mail.text, /\d+\s*(business\s*)?days/i);
});

check("an edit notice invites a correction", () => {
  // The recipient may be finding out that somebody changed their division.
  const mail = registrationEdited({
    ...BASE,
    participantName: "Kei Watanabe",
    changes: [{ field: "Division", from: "A", to: "B" }],
  });
  assert.match(mail.text, /did not expect this/i);
});

// ── Sign-in and refunds ─────────────────────────────────────────────────────

check("the sign-in link says it can be ignored", () => {
  // It arrives before any relationship exists, so it looks like phishing
  // unless it says what it is.
  const mail = signInLink({ ...BASE, url: "https://example.org/register?t=abc" });
  assert.match(mail.text, /did not ask for this/i);
  assert.match(mail.text, /expires/i);
  assert.match(mail.text, /example.org\/register\?t=abc/);
});

check("the sign-in link is not bcc'd anywhere by shape", () => {
  // Nothing in the template should quote an organizer address as a recipient.
  const mail = signInLink({ ...BASE, url: "https://x.test/a" });
  assert.doesNotMatch(mail.html, /bcc/i);
});

check("a recorded refund states the amount and the reason", () => {
  const mail = refundRecorded({
    ...BASE,
    participantName: "Kei Watanabe",
    amountCents: 1800,
    reason: "Dropped Sunday lunch.",
  });
  assert.match(mail.subject, /\$18\.00/);
  assert.match(mail.text, /Dropped Sunday lunch/);
  assert.match(mail.text, /few days/i, "banks are slow and saying so avoids a follow-up");
});

// ── Ending an entry, and putting it back ────────────────────────────────────

check("a cancellation states the refund and never promises a date", () => {
  const mail = registrationWithdrawn({
    ...BASE,
    participantName: "Kei Watanabe",
    kind: "cancelled",
    refundDueCents: 6800,
  });
  assert.match(mail.subject, /cancelled/i);
  assert.match(mail.text, /\$68\.00/);
  // A human does it, and the message says so without naming a day. The
  // wording changed once ("Sensei will review") and this used to match the
  // old phrase "by hand" rather than the property it guards.
  assert.match(mail.text, /review|by hand/i);
  assert.doesNotMatch(mail.text, /\d+\s*(business\s*)?days/i);
});

check("a drop after the deadline promises no money either way", () => {
  /**
   * **This used to require the words "Nothing is owed".** An organizer took
   * them out with a reason worth keeping: the app should not
   * state somebody's financial position without a human having checked it.
   *
   * The half that mattered is still here and is the stricter half — a
   * withdrawal that has no refund attached must not mention one. Claiming a
   * refund that is not coming is the failure this check exists for; declining
   * to claim anything is the organizer's call.
   */
  const mail = registrationWithdrawn({ ...BASE, participantName: "Kei Watanabe", kind: "withdrawn" });
  assert.match(mail.subject, /Withdrawn/);
  assert.doesNotMatch(mail.text, /refund of/i);
  assert.doesNotMatch(mail.text, /\$\d/);
});

check("neither message quotes the organizer's internal reason", () => {
  /**
   * The reason is a working note about a person, written for the four people
   * running the tournament and recorded on the registration and in the audit
   * log. Mailing it back to its subject would turn every candid note into a
   * message the organizer has to phrase for them. The template takes no reason
   * at all, which is what makes that impossible rather than merely unlikely.
   */
  const mail = registrationWithdrawn({
    ...BASE,
    participantName: "Kei Watanabe",
    kind: "withdrawn",
    // Not a parameter — passed here to prove it cannot reach the output.
    reason: "dojo rep says she never turns up",
  });
  assert.doesNotMatch(mail.html, /never turns up/);
  assert.doesNotMatch(mail.text, /never turns up/);
});

check("either message invites a correction, because it may be a surprise", () => {
  for (const kind of ["cancelled", "withdrawn"]) {
    const mail = registrationWithdrawn({ ...BASE, participantName: "Kei Watanabe", kind });
    assert.match(mail.text, /not what you expected/i, kind);
  }
});

check("a reinstatement says what is still owed, and says nothing was lost", () => {
  const owing = registrationReinstated({
    ...BASE,
    participantName: "Kei Watanabe",
    amountDueCents: 5000,
  });
  assert.match(owing.text, /\$50\.00/);
  assert.match(owing.text, /as it was/);

  const settled = registrationReinstated({ ...BASE, participantName: "Kei Watanabe" });
  assert.doesNotMatch(settled.text, /still to pay/);
});

// ── The invoice ─────────────────────────────────────────────────────────────

const invoice = (over = {}) =>
  invoiceDue({
    ...BASE,
    participantNames: ["Kei Watanabe"],
    amountCents: 6800,
    lineItems: participant().lineItems,
    payUrl: "https://example.org/register/checkout/cart-1",
    isTopUp: false,
    ...over,
  });

check("an invoice states the amount, itemizes it and links to payment", () => {
  const mail = invoice();
  assert.match(mail.subject, /\$68\.00/);
  assert.match(mail.text, /Due now\s+\$68\.00/);
  assert.match(mail.text, /Sunday tournament/);
  assert.match(mail.text, /checkout\/cart-1/);
});

check("a top-up invoice does not itemize the whole entry", () => {
  /**
   * The same trap `sendCartConfirmation` documents: a top-up's line items
   * describe the whole registration, most of it paid for weeks ago, so listing
   * them against a total of the difference reads as a bill for everything at the
   * price of the change.
   */
  const mail = invoice({ isTopUp: true, amountCents: 1800, lineItems: [] });
  assert.match(mail.text, /difference of \$18\.00/);
  assert.doesNotMatch(mail.text, /Sunday tournament/);
  assert.match(mail.subject, /after a change/);
});

check("a second invoice says when the first went", () => {
  // The commonest reason for a chase is that the first one is in a spam folder,
  // and saying so is what makes somebody go and look.
  const mail = invoice({ previouslySentOn: "2026-10-02" });
  assert.match(mail.text, /October 2, 2026/);
  assert.match(mail.text, /spam/i);

  assert.doesNotMatch(invoice().text, /spam/i);
});

check("an invoice never threatens to cancel the entry", () => {
  /**
   * Whether an unpaid entry is cancelled is a decision an organizer makes on the
   * desk, with a refund position and a recorded reason. A threat an automated
   * email has no authority to make is a threat that gets tested.
   */
  for (const mail of [invoice(), invoice({ isTopUp: true }), invoice({ previouslySentOn: "2026-10-02" })]) {
    assert.doesNotMatch(mail.text, /cancel|forfeit|lose your place|removed/i);
  }
});

check("an invoice tells somebody who has already paid not to pay twice", () => {
  assert.match(invoice().text, /already paid/i);
});

check("an invoice with no name on it still reads as a sentence", () => {
  // Possible for a cart whose registrations carry no name, which is a data fault
  // rather than a normal case — but it must not render "  registration".
  const mail = invoice({ participantNames: [] });
  assert.match(mail.text, /Your registration/);
  assert.doesNotMatch(mail.text, /\s{2,}registration/);
});

// ── The pause, and the flows it does not cover ──────────────────────────────
//
// `sendMail` is `server-only`, so the branch that decides whether a message
// goes out cannot be reached from here — which is exactly why the decision was
// moved into `mail-policy.ts`. Getting it backwards mails people an organizer
// believed were being left alone, and nothing else in the app would say so.

const PAUSE = { at: "2026-08-13T17:38:42.908Z", by: "someone@example.com" };

check("no pause sends everything — for a real year", () => {
  assert.equal(heldByPause(null, "registrant-sign-in"), false);
  assert.equal(heldByPause(undefined, "invoice"), false);
  assert.equal(heldByPause(null, "invoice", "2026"), false);
});

check("a rehearsal holds its own mail when nothing is paused", () => {
  /*
   * **The assertion that would have caught it.**
   *
   * `heldByPause` returned false here, so an organizer walking a registration
   * in the rehearsal year on a deployment with no pause set — every fresh
   * clone, since nothing in `src/lib/seed/` writes one — mailed a real
   * confirmation through their own Resend key. The whole promise of a rehearsal
   * is that nothing in it is real, and mail was the one thing that was.
   *
   * Every flow, not one: the hole was the *default*, so it was open to all of
   * them.
   */
  for (const flow of ["registrant-sign-in", "invoice", "registration-confirmation"]) {
    assert.equal(
      heldByPause(null, flow, REHEARSAL_YEAR),
      true,
      `${flow} must not leave a rehearsal on an unpaused deployment`
    );
    assert.equal(heldByPause(undefined, flow, REHEARSAL_YEAR), true, flow);
  }
});

check("a rehearsal still sends what a pause has deliberately excepted", () => {
  /*
   * The mechanism the fix must not break. Proving *delivery* — the from-domain,
   * DKIM, the spam folder — is the one thing the held body in `mailLog` cannot
   * do, and it is worth one email. `exceptYear` bounds that by construction:
   * the rehearsal holds exactly the people the organizer typed into it.
   */
  const pause = { ...PAUSE, except: ["registration-confirmation"], exceptYear: REHEARSAL_YEAR };
  assert.equal(heldByPause(pause, "registration-confirmation", REHEARSAL_YEAR), false);
  // …and the same exception does not open the live year.
  assert.equal(heldByPause(pause, "registration-confirmation", "2026"), true);
  // …nor a second flow in the rehearsal.
  assert.equal(heldByPause(pause, "invoice", REHEARSAL_YEAR), true);
});

check("holding a rehearsal does not depend on knowing the year", () => {
  // A caller that did not say which year it is sending for must not be treated
  // as a rehearsal — the existing rule is that "I don't know" resolves to the
  // safe answer for a *pause*, and inverting it here would hold live mail.
  assert.equal(heldByPause(null, "invoice"), false);
});

check("a plain pause holds every flow", () => {
  assert.equal(heldByPause(PAUSE, "registrant-sign-in"), true);
  assert.equal(heldByPause(PAUSE, "invoice"), true);
  assert.equal(heldByPause(PAUSE, "registration-confirmation"), true);
});

check("an excepted flow goes out and its neighbours do not", () => {
  const pause = { ...PAUSE, except: ["registrant-sign-in"] };
  assert.equal(heldByPause(pause, "registrant-sign-in"), false);
  // The near miss that matters: the roster announcement is a different flow
  // and goes to every contact of every dojo at once.
  assert.equal(heldByPause(pause, "dojo-roster-link"), true);
  assert.equal(heldByPause(pause, "invoice"), true);
});

check("an empty exception list holds everything", () => {
  // A pause that lost its list must not become a pause that sends. This is the
  // one that would go wrong under a truthiness check on `except`.
  assert.equal(heldByPause({ ...PAUSE, except: [] }, "registrant-sign-in"), true);
});

check("two exceptions both go out", () => {
  const pause = { ...PAUSE, except: ["registrant-sign-in", "dojo-roster-link"] };
  assert.equal(heldByPause(pause, "registrant-sign-in"), false);
  assert.equal(heldByPause(pause, "dojo-roster-link"), false);
  assert.equal(heldByPause(pause, "registration-edited"), true);
});

// ── A year-scoped exception ───────────────────────────────────
//
// The narrowest door in the app: it lets one flow through the pause *for one
// year*, so a confirmation can be delivered for real out of the rehearsal while
// the same flow stays held for the live tournament. Getting it backwards in the
// permissive direction emails a real list; getting it backwards in the other
// makes the rehearsal untestable and is merely annoying. Both are checked.

check("an exception with no year is not narrowed, so nothing existing changes", () => {
  // Every pause written before this field has no `exceptYear`, and must go on
  // meaning exactly what it meant.
  const pause = { ...PAUSE, except: ["registration-confirmation"] };
  assert.equal(heldByPause(pause, "registration-confirmation", "2026"), false);
  assert.equal(heldByPause(pause, "registration-confirmation", "2099"), false);
  assert.equal(heldByPause(pause, "registration-confirmation", undefined), false);
});

check("a year-scoped exception sends for that year and holds for every other", () => {
  const pause = { ...PAUSE, except: ["registration-confirmation"], exceptYear: "2099" };
  assert.equal(heldByPause(pause, "registration-confirmation", "2099"), false);
  // The one that matters: the live tournament's registrants.
  assert.equal(heldByPause(pause, "registration-confirmation", "2026"), true);
  assert.equal(heldByPause(pause, "registration-confirmation", "2025"), true);
});

check("a caller that does not name a year gets the held answer", () => {
  // "I do not know which year this is for" must never resolve to "send". The
  // year is not optional in practice — every sendMail carries one — but the
  // signature allows it and the safe direction has to be the default.
  const pause = { ...PAUSE, except: ["registration-confirmation"], exceptYear: "2099" };
  assert.equal(heldByPause(pause, "registration-confirmation", undefined), true);
  assert.equal(heldByPause(pause, "registration-confirmation", ""), true);
});

check("a year scope cannot let through a flow that was never excepted", () => {
  // The scope narrows an exception; it never creates one.
  const pause = { ...PAUSE, except: ["registration-confirmation"], exceptYear: "2099" };
  assert.equal(heldByPause(pause, "deadline-reminder", "2099"), true);
  assert.equal(heldByPause(pause, "registrant-sign-in", "2099"), true);
  assert.equal(heldByPause({ ...PAUSE, except: [], exceptYear: "2099" }, "invoice", "2099"), true);
});

check("sendMail asks with the year it is sending for", () => {
  // `mail.ts` is server-only, so the call site is checked at source: a
  // `heldByPause(paused, flow)` here would silently un-narrow every exception.
  const src = readFileSync(new URL("../src/lib/mail.ts", import.meta.url), "utf8");
  assert.ok(/heldByPause\(paused, flow, year\)/.test(src), "sendMail drops the year");
});

check("the pause describes itself the same way everywhere", () => {
  assert.equal(describePause(null), "live");
  assert.equal(describePause(PAUSE), "paused");
  assert.equal(describePause({ ...PAUSE, except: [] }), "paused");
  assert.equal(
    describePause({ ...PAUSE, except: ["registrant-sign-in"] }),
    "paused except registrant-sign-in"
  );
  // The year belongs in the sentence: "paused except registration-confirmation"
  // over a pause that only lets it through for the rehearsal is the alarming
  // half of the truth and reads as "we are emailing registrants".
  assert.equal(
    describePause({ ...PAUSE, except: ["registration-confirmation"], exceptYear: "2099" }),
    "paused except registration-confirmation in 2099"
  );
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-mail: ${passed} checks passed`);
