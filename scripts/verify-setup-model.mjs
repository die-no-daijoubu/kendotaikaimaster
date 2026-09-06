/**
 * Checks the setup wizard's step model and its division reconciliation.
 *
 *   npm run verify:setup-model
 *
 * Pure — no server, no Firestore, no browser. A wizard's logic is otherwise
 * only ever tested by clicking through it, which finds the path somebody
 * happened to take and none of the others.
 *
 * Split from `verify-setup.mjs`, which covers the division generator. Two
 * files because they fail for different reasons: the generator is about what a
 * division *is*, this is about when a step may be left and what writing it
 * changes.
 */
import assert from "node:assert/strict";

import { generateDivisions, presetById } from "@/lib/setup/presets";
import {
  SETUP_STEPS,
  blockingSteps,
  divisionId,
  isDayPrice,
  draftDivisions,
  planDivisions,
  offerSetupWizard,
  planSampleDojos,
  stepState,
} from "@/lib/setup/model";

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

const fullDraft = () => ({
  year: "2026",
  event: {
    name: "Taikai",
    longName: "Taikai Kendo Seminar and Tournament",
    organiser: "Taikai Kendo Federation",
    contactEmail: "organiser@example.org",
    timeZone: "America/New_York",
  },
  brand: { primary: "#1b2a5e", accent: "#dbc184" },
  venues: [{ id: "hall-a", name: "Hall A", address: "1 Road" }],
  days: [
    { id: "sat", label: "Saturday", date: "2026-04-18", kind: "seminar", venueId: "hall-a" },
    { id: "sun", label: "Sunday", date: "2026-04-19", kind: "tournament", venueId: "hall-a" },
  ],
  courts: ["A", "B"],
  divisions: { preset: "standard" },
  registrationMode: "individual",
  registrationWindows: [
    {
      id: "regular",
      label: "Regular",
      opensAt: "2026-02-03",
      closesAt: "2026-04-04",
      lateFeePerEvent: 0,
      mealsEnabled: true,
      allowedDayIds: ["sat", "sun"],
    },
  ],
  prices: [
    {
      id: "day-sun",
      label: "Sunday",
      kind: "event-day",
      amountCents: 5000,
      dayIds: ["sun"],
      active: true,
      order: 10,
    },
  ],
});

// ── Steps ───────────────────────────────────────────────────────────────────

check("an event with no time zone does not get past the first step", () => {
  /*
   * Every printed time is rendered in this zone, and a wrong one is wrong on
   * paper in a hall with nothing on the day to make it obvious — the times
   * still look like times. It was not asked for at all until this check, which
   * meant every event that did not read `.env.example` line by line ran on US
   * Eastern without being told.
   */
  const draft = fullDraft();
  delete draft.event.timeZone;
  assert.ok(
    stepState("event", draft).problems.some((p) => p.includes("time zone")),
    "a draft with no time zone has to say so"
  );
});

// ── Which screen owns which price ───────────────────────────────────────────

const price = (over = {}) => ({
  id: "p1",
  label: "A thing",
  kind: "event-day",
  amountCents: 5_000,
  dayIds: ["sun"],
  active: true,
  order: 10,
  ...over,
});

check("a price naming exactly one day belongs to that day", () => {
  assert.equal(isDayPrice(price()), true);
  assert.equal(isDayPrice(price(), "sun"), true);
  assert.equal(isDayPrice(price(), "sat"), false, "the right day, not any day");
});

check("a price naming two days is a bundle, whatever it calls itself", () => {
  /*
   * The wizard wrote `event-day` on everything before the day price moved to
   * the weekend step, so a draft made then can hold a multi-day row with that
   * kind. It has to stay on the money step: there is no single day beside
   * which it could be edited.
   */
  assert.equal(isDayPrice(price({ dayIds: ["sat", "sun"] })), false);
  assert.equal(isDayPrice(price({ kind: "bundle", dayIds: ["sat", "sun"] })), false);
});

check("a meal is never a day's price, even for one day", () => {
  assert.equal(isDayPrice(price({ kind: "meal" })), false);
  assert.equal(isDayPrice(price({ kind: "other" })), false);
  assert.equal(isDayPrice(price({ dayIds: [] })), false, "and neither is a row naming no day");
});

check("the two screens partition the price list — every row is on exactly one", () => {
  // The failure this rules out is silent both ways: a row neither screen shows
  // cannot be edited, and a row both show appears to change by itself.
  const list = [
    price({ id: "sat-day", dayIds: ["sat"] }),
    price({ id: "sun-day", dayIds: ["sun"] }),
    price({ id: "weekend", kind: "bundle", dayIds: ["sat", "sun"] }),
    price({ id: "lunch", kind: "meal", dayIds: ["sat"] }),
    price({ id: "tenugui", kind: "other", dayIds: [] }),
  ];
  const onDays = list.filter((p) => isDayPrice(p));
  const onMoney = list.filter((p) => !isDayPrice(p));

  assert.deepEqual(onDays.map((p) => p.id), ["sat-day", "sun-day"]);
  assert.deepEqual(onMoney.map((p) => p.id), ["weekend", "lunch", "tenugui"]);
  assert.equal(onDays.length + onMoney.length, list.length, "every row lands somewhere");
});

check("a complete draft blocks on nothing", () => {
  const blocking = blockingSteps(fullDraft());
  assert.deepEqual(blocking, [], JSON.stringify(blocking));
});

check("the step list is six, unique, and ends on review", () => {
  assert.equal(SETUP_STEPS.length, 6);
  assert.equal(SETUP_STEPS[SETUP_STEPS.length - 1].id, "review");
  assert.equal(new Set(SETUP_STEPS.map((s) => s.id)).size, 6);
});

check("a step reports only its own problems", () => {
  // Running the whole cross-reference check on step two would report that
  // prices name a day that does not exist yet — true, and useless, because the
  // organizer has not reached prices.
  const draft = fullDraft();
  draft.prices = [];
  assert.deepEqual(stepState("weekend", draft).problems, [], "weekend must not care about prices");
  assert.ok(stepState("money", draft).problems.length > 0, "money must");
});

check("event needs a name, an organiser and a contact address", () => {
  const draft = fullDraft();
  draft.event = {};
  const { problems } = stepState("event", draft);
  assert.ok(problems.some((p) => p.includes("short name")), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes("organises")), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes("contact address")), problems.join(" | "));
});

check("colours too close together warn but do not block", () => {
  const draft = fullDraft();
  draft.brand = { primary: "#dbc184", accent: "#d9c08a" };
  const { problems, warnings } = stepState("event", draft);
  assert.deepEqual(problems, [], "it is their event");
  assert.ok(warnings.some((w) => w.includes(":1")), "the ratio is shown, not just a refusal");
});

check("a day at a venue that is not in the list is caught", () => {
  const draft = fullDraft();
  draft.venues = [{ id: "other", name: "Other", address: "2 Road" }];
  const { problems } = stepState("weekend", draft);
  assert.ok(problems.some((p) => p.includes("venue that is not in the list")), problems.join(" | "));
});

check("a day outside the configured year is caught", () => {
  const draft = fullDraft();
  draft.days[0].date = "2027-01-01";
  assert.ok(stepState("weekend", draft).problems.some((p) => p.includes("not in 2026")));
});

check("a day that finishes before it starts is caught", () => {
  const draft = fullDraft();
  draft.days[0].startsAt = "18:00";
  draft.days[0].endsAt = "09:00";
  assert.ok(stepState("weekend", draft).problems.some((p) => p.includes("finishes before it starts")));
});

check("a weekend with no tournament day warns rather than blocks", () => {
  const draft = fullDraft();
  for (const d of draft.days) d.kind = "seminar";
  const { problems, warnings } = stepState("weekend", draft);
  assert.deepEqual(problems, [], "a seminar-only event is legitimate");
  assert.ok(warnings.some((w) => w.includes("nothing to draw brackets for")));
});

check("competition needs courts and a division set", () => {
  const draft = fullDraft();
  draft.courts = [];
  delete draft.divisions;
  const { problems } = stepState("competition", draft);
  assert.ok(problems.some((p) => p.includes("court")), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes("starting set")), problems.join(" | "));
});

check("excluding every division is caught", () => {
  const draft = fullDraft();
  const all = generateDivisions(presetById("standard").rules).map((d) => d.key);
  draft.divisions = { preset: "standard", exclude: all };
  assert.ok(stepState("competition", draft).problems.some((p) => p.includes("nobody could enter")));
});

check("entry needs a mode, and a window that sells days that exist", () => {
  const draft = fullDraft();
  delete draft.registrationMode;
  draft.registrationWindows[0].allowedDayIds = ["mon"];
  const { problems } = stepState("entry", draft);
  assert.ok(problems.some((p) => p.includes("who may enter")), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes("not in your weekend")), problems.join(" | "));
});

check("a window that closes before it opens is caught", () => {
  const draft = fullDraft();
  draft.registrationWindows[0].closesAt = "2026-01-01";
  assert.ok(stepState("entry", draft).problems.some((p) => p.includes("closes before it opens")));
});

check("every price switched off is caught", () => {
  const draft = fullDraft();
  draft.prices[0].active = false;
  assert.ok(stepState("money", draft).problems.some((p) => p.includes("nothing can be bought")));
});

check("a youth price above the adult price is caught", () => {
  const draft = fullDraft();
  draft.prices[0].youthAmountCents = 9000;
  assert.ok(stepState("money", draft).problems.some((p) => p.includes("youth price is higher")));
});

check("a logo that is not a link is caught", () => {
  const draft = fullDraft();
  draft.event.logoUrl = "logo.png";
  assert.ok(stepState("event", draft).problems.some((p) => p.includes("http")));
});

// ── Reconciliation: why the wizard tracks what it owns ──────────────────────

const gen = (keys) => keys.map((k) => ({ key: k, division: { name: k.toUpperCase() } }));

check("a division the wizard wrote and no longer generates is removed", () => {
  // `npm run seed` is additive and left five orphans on a real project. The
  // wizard has to reconcile instead.
  const plan = planDivisions(gen(["a"]), [
    { id: "a", name: "A", setupKey: "a" },
    { id: "b", name: "B", setupKey: "b" },
  ]);
  assert.deepEqual(plan.remove, ["b"]);
  assert.deepEqual(plan.update.map((u) => u.setupKey), ["a"]);
});

check("a division somebody added by hand is never touched", () => {
  const plan = planDivisions(gen(["a"]), [
    { id: "a", name: "A", setupKey: "a" },
    { id: "handmade", name: "Handmade" },
  ]);
  assert.deepEqual(plan.remove, [], "no setupKey means the wizard did not write it");
  assert.deepEqual(plan.untouched, ["handmade"]);
});

check("matching is by setupKey, so a rename updates rather than orphans", () => {
  // Ids are slugs of the name. Matching on id would leave the old row behind
  // and create a second one under the new name.
  const plan = planDivisions(
    [{ key: "kyu-mens", division: { name: "Men Kyu Open" } }],
    [{ id: "mens-kyu", name: "Mens Kyu", setupKey: "kyu-mens" }]
  );
  assert.deepEqual(plan.remove, []);
  assert.equal(plan.create.length, 0);
  assert.equal(plan.update[0].id, "men-kyu-open", "written under the new slug");
});

check("everything is a create on a fresh install", () => {
  const plan = planDivisions(gen(["a", "b"]), []);
  assert.equal(plan.create.length, 2);
  assert.deepEqual(plan.remove, []);
});

check("divisionId matches the slug the seed already uses", () => {
  assert.equal(divisionId("Men's 4 Dan and above"), "mens-4-dan-and-above");
  assert.equal(divisionId("Women's 1–2 Dan"), "womens-1-2-dan");
});

check("draftDivisions distinguishes not-chosen from empty", () => {
  const draft = fullDraft();
  delete draft.divisions;
  assert.equal(draftDivisions(draft), null, "not chosen yet is a step not reached, not an empty event");
  assert.ok(draftDivisions(fullDraft()).length > 5);
});

// ── Sample dojos ────────────────────────────────────────────────────────────

check("the invented starting roster is cleared", () => {
  // Without this an organizer finishes setup with a registration form offering
  // twenty-one clubs that do not exist.
  const plan = planSampleDojos(
    [
      { id: "BAY", abbrev: "BAY", sample: true },
      { id: "CDK", abbrev: "CDK", sample: true },
    ],
    []
  );
  assert.deepEqual(plan.remove.sort(), ["BAY", "CDK"]);
  assert.deepEqual(plan.keep, []);
});

check("a club somebody entered themselves is never removed", () => {
  const plan = planSampleDojos(
    [
      { id: "BAY", abbrev: "BAY", sample: true },
      { id: "REAL", abbrev: "REAL" },
    ],
    []
  );
  assert.deepEqual(plan.remove, ["BAY"]);
  assert.deepEqual(plan.keep, ["REAL"], "no sample flag means somebody meant it");
});

check("hostDojoIds stops pointing at clubs that were removed", () => {
  // It defaults to sample abbreviations. Left behind, the volunteer page and
  // the organizer dinner point at clubs that no longer exist.
  const plan = planSampleDojos(
    [
      { id: "STK", abbrev: "STK", sample: true },
      { id: "REAL", abbrev: "REAL" },
    ],
    ["STK", "REAL"]
  );
  assert.deepEqual(plan.hostDojoIds, ["REAL"]);
});

check("a roster with nothing sample in it is left entirely alone", () => {
  const existing = [
    { id: "A", abbrev: "A" },
    { id: "B", abbrev: "B" },
  ];
  const plan = planSampleDojos(existing, ["A"]);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.keep, ["A", "B"]);
  assert.deepEqual(plan.hostDojoIds, ["A"], "hosts survive when their club does");
});

// ── Offering the interview ──────────────────────────────────────────────────

const fresh = [
  { id: "settings", state: "todo" },
  { id: "pricing", state: "todo" },
  { id: "divisions", state: "todo" },
  { id: "registrations", state: "todo" },
];

check("a fresh install offers the wizard to an admin", () => {
  // The whole point: somebody who has just deployed does not know the URL.
  assert.equal(offerSetupWizard(fresh, true), true);
});

check("it is never offered to anyone below admin", () => {
  assert.equal(offerSetupWizard(fresh, false), false);
});

check("it disappears once somebody has registered", () => {
  // The page itself refuses at that point; a link to a refusal is worse than
  // no link.
  const entered = fresh.map((c) => (c.id === "registrations" ? { ...c, state: "ok" } : c));
  assert.equal(offerSetupWizard(entered, true), false);
});

check("it survives everything being configured, while nobody has entered", () => {
  /*
   * This asserted the opposite once, on the argument that a wizard
   * with nothing left to offer should stop appearing.
   *
   * The case that argument does not cover is the one that matters: an organizer
   * who has worked down the whole checklist, looked at what they built, and
   * decided it is wrong. They have registered nobody, so nothing is at risk —
   * and re-running the interview is precisely the right tool — but the only
   * screen that offers it had just hidden the offer. `/admin/setup` is not in
   * the sidebar, so hiding the card is hiding the feature.
   */
  const done = fresh.map((c) => (c.id === "registrations" ? c : { ...c, state: "ok" }));
  assert.equal(offerSetupWizard(done, true), true, "starting over is still available");
});

check("one unconfigured thing is enough to keep offering it", () => {
  const partly = fresh.map((c) =>
    c.id === "divisions" || c.id === "registrations" ? c : { ...c, state: "ok" }
  );
  assert.equal(offerSetupWizard(partly, true), true);
});

check("registrations is the whole of the safety condition", () => {
  // Whatever else is true, one entrant closes it — the same line the page's own
  // guard draws, so the card and the screen can never disagree.
  for (const state of ["ok", "blocked"]) {
    const entered = fresh.map((c) => (c.id === "registrations" ? { ...c, state } : c));
    assert.equal(offerSetupWizard(entered, true), false, `registrations ${state} still closes it`);
  }
});

check("checks that could not be built offer nothing", () => {
  // Firestore unreachable: no `registrations` row at all. The card must not
  // link into a wizard that would write against a database nobody can read.
  assert.equal(offerSetupWizard([], true), false, "an empty checklist is not an invitation");
  assert.equal(
    offerSetupWizard([{ id: "firestore", state: "blocked" }], true),
    false,
    "a blocked database is not an invitation"
  );
});

// ── Report ──────────────────────────────────────────────────────────────────

check("the event step warns about an unfinished privacy notice, never blocks", () => {
  // An organizer setting up in July cannot have their insurer's answer that
  // afternoon, and a wizard that refuses to continue is one nobody finishes.
  // But `/privacy` publishes either way, so the question is already visible to
  // registrants — this only tells the organizer what their own site says.
  const draft = {
    event: {
      name: "Taikai",
      longName: "Taikai Kendo Seminar",
      organiser: "Springfield Kendo Club",
      contactEmail: "a@example.org",
    },
  };
  const state = stepState("event", draft);
  // Asserted against the *notice*, not against an empty problem list: the step
  // has other requirements, and a test that demanded no problems at all would
  // break the next time one is added and say nothing about privacy when it did.
  assert.deepEqual(
    state.problems.filter((p) => /privacy|notice|waiver|answerable/i.test(p)),
    [],
    "an unfinished notice must not block the step"
  );
  assert.ok(
    state.warnings.some((w) => w.toLowerCase().includes("privacy notice is unfinished")),
    "no warning about the unfinished notice"
  );
});

check("answering the privacy questions clears the warning", () => {
  const draft = {
    event: {
      name: "Taikai",
      longName: "Taikai Kendo Seminar",
      organiser: "Springfield Kendo Club",
      contactEmail: "a@example.org",
    },
    privacy: {
      entityName: "Springfield Kendo Club",
      waiverRetention: "Until the participant turns 25",
    },
  };
  const state = stepState("event", draft);
  assert.ok(!state.warnings.some((w) => w.toLowerCase().includes("privacy notice")));
});

check("an unreplaced example placeholder still warns", () => {
  const draft = {
    event: {
      name: "Taikai",
      longName: "Taikai Kendo Seminar",
      organiser: "Springfield Kendo Club",
      contactEmail: "a@example.org",
    },
    privacy: { entityName: "REPLACE ME — the organisation", waiverRetention: "REPLACE ME — ask" },
  };
  const state = stepState("event", draft);
  assert.equal(
    state.warnings.filter((w) => w.toLowerCase().includes("privacy notice")).length,
    2
  );
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify:setup-model — ${passed} checks passed`);
