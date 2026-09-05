/**
 * Checks what the admin screens are allowed to write.
 *
 *   npm run verify:schemas
 *
 * These schemas are the real security and integrity boundary for every
 * editable page: a Server Function is a public POST endpoint, so once an admin
 * session is established, this is the only thing standing between a form and
 * Firestore. Every check below is a mistake somebody can make by typing.
 *
 * The seeded configuration is run through the schemas too. It is the shape the
 * app ships with, and a seed the editors would refuse to save is a seed that
 * cannot be edited.
 */
import assert from "node:assert/strict";

import { emptyBout } from "@/lib/scoring";
import {
  ageOptionSchema,
  boutScoreSchema,
  bracketFormatSchema,
  divisionSchema,
  eligibilitySchema,
  feeWaiverSchema,
  officialSchema,
  priceItemsSchema,
  priceItemSchema,
  priceItemsReferenceRealDays,
  priceItemsReferenceRealVenues,
  problems,
  reassignmentSchema,
  registrationWindowsSchema,
  settingsSchema,
  shiaiRulesSchema,
  windowsReferenceRealDays,
} from "@/lib/schemas";
import { SEED_DIVISIONS } from "@/lib/seed/divisions";
import { SEED_SETTINGS, SEED_PRICE_ITEMS, SEED_FEE_WAIVER } from "@/lib/seed/event";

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

/** Assert a payload is rejected, and that the message says something useful. */
function rejects(schema, value, pattern) {
  const result = schema.safeParse(value);
  assert.equal(result.success, false, "expected this to be rejected");
  const messages = problems(result.error).join(" | ");
  if (pattern) assert.match(messages, pattern, `unhelpful message: ${messages}`);
}

function accepts(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    assert.fail(`expected this to be accepted: ${problems(result.error).join(" | ")}`);
  }
  return result.data;
}

// ── The seed round-trips ────────────────────────────────────────────────────

check("the seeded price list is savable", () => {
  accepts(priceItemsSchema, SEED_PRICE_ITEMS);
});

check("the seeded fee waiver is savable", () => {
  accepts(feeWaiverSchema, SEED_FEE_WAIVER);
});

check("the seeded registration windows are savable", () => {
  accepts(registrationWindowsSchema, SEED_SETTINGS.registrationWindows);
});

check("the seeded event settings are savable", () => {
  const { registrationWindows, year, ...rest } = SEED_SETTINGS;
  void registrationWindows;
  void year;
  accepts(settingsSchema, rest);
});

check("every seeded division is savable", () => {
  for (const division of SEED_DIVISIONS) {
    const result = divisionSchema.safeParse(division);
    assert.ok(result.success, `${division.name}: ${result.success ? "" : problems(result.error)}`);
  }
});

// ── Money ───────────────────────────────────────────────────────────────────

const item = (patch) => ({
  id: "day-sun",
  label: "Sunday tournament",
  kind: "event-day",
  amountCents: 5000,
  dayIds: ["sun"],
  active: true,
  order: 10,
  ...patch,
});

check("a price with fractional cents is refused", () => {
  // $50.005 is what a spreadsheet paste produces, and it would total to a
  // different number every time it was added up.
  rejects(priceItemSchema, item({ amountCents: 5000.5 }), /whole cents/i);
});

check("a negative price is refused", () => {
  rejects(priceItemSchema, item({ amountCents: -100 }), /negative/i);
});

check("a youth price above the adult price is refused", () => {
  // A youth three-day bundle really did cost more than its parts.
  rejects(
    priceItemSchema,
    item({ youthAmountCents: 6000, youthMaxAge: 15 }),
    /youth price is higher/i
  );
});

check("a youth price with no age cutoff is refused", () => {
  // Nobody would ever qualify for it, and nothing downstream would complain.
  rejects(priceItemSchema, item({ youthAmountCents: 2500 }), /age cutoff/i);
});

check("a youth price equal to the adult price is allowed", () => {
  accepts(priceItemSchema, item({ youthAmountCents: 5000, youthMaxAge: 15 }));
});

check("a bundle covering one day is refused", () => {
  rejects(
    priceItemSchema,
    item({ kind: "bundle", dayIds: ["sun"] }),
    /at least two days/i
  );
});

check("two items sharing an id are refused", () => {
  rejects(priceItemsSchema, [item({}), item({})], /share an id/i);
});

// ── Options ─────────────────────────────────────────────────────────────────

check("meal options are accepted and priced", () => {
  const parsed = accepts(
    priceItemSchema,
    item({
      kind: "meal",
      options: [
        { id: "chicken", label: "Chicken", surchargeCents: 0 },
        { id: "salmon", label: "Salmon", surchargeCents: 200 },
      ],
    })
  );
  assert.equal(parsed.options.length, 2);
});

check("an option id with spaces in it is refused", () => {
  // Ids end up in stored meal selections and in URLs.
  rejects(
    priceItemSchema,
    item({ kind: "meal", options: [{ id: "grilled chicken", label: "x", surchargeCents: 0 }] }),
    /lowercase letters/i
  );
});

// ── The fee waiver ──────────────────────────────────────────────────────────

check("a shogo threshold above the plain one is refused", () => {
  // It would admit nobody the plain threshold does not already admit, so it
  // would look like a rule and behave like nothing.
  rejects(
    feeWaiverSchema,
    { enabled: true, minRankValue: 7, titledMinRankValue: 8 },
    /lower than the plain one/i
  );
});

check("the 2026 waiver — 7 Dan and above, no shogo rule — is accepted", () => {
  const parsed = accepts(feeWaiverSchema, { enabled: true, minRankValue: 7 });
  assert.equal(parsed.titledMinRankValue, undefined);
});

check("a shogo-threshold waiver is still expressible", () => {
  accepts(feeWaiverSchema, { enabled: true, minRankValue: 7, titledMinRankValue: 6 });
});

check("a rank value that is not a real grade is refused", () => {
  rejects(feeWaiverSchema, { enabled: true, minRankValue: 6.5 });
});

check("guests comped by name are savable, with or without an email", () => {
  const parsed = accepts(feeWaiverSchema, {
    enabled: true,
    minRankValue: 7,
    guests: [
      { id: "g1", name: "Aiko Tanaka", email: "aiko@example.org", note: "Invited to teach" },
      { id: "g2", name: "Kei Oda" },
    ],
  });
  assert.equal(parsed.guests.length, 2);
  assert.equal(parsed.guests[1].email, undefined);
});

check("a guest entry with no name is refused", () => {
  // A blank row must not reach the matcher, where an empty name would be
  // compared against every registration whose name also fails to parse.
  rejects(
    feeWaiverSchema,
    { enabled: true, minRankValue: 7, guests: [{ id: "g1", name: "   " }] },
    /guest's name is required/i
  );
});

check("a guest email that is not an email is refused", () => {
  rejects(
    feeWaiverSchema,
    { enabled: true, minRankValue: 7, guests: [{ id: "g1", name: "A B", email: "aiko" }] },
    /email address/i
  );
});

check("the same guest listed twice is refused", () => {
  // Deleting the entry you can see would leave the other still comping them.
  rejects(
    feeWaiverSchema,
    {
      enabled: true,
      minRankValue: 7,
      guests: [
        { id: "g1", name: "Aiko Tanaka", email: "aiko@example.org" },
        { id: "g2", name: "A. Tanaka", email: "AIKO@example.org" },
      ],
    },
    /twice/i
  );
  rejects(
    feeWaiverSchema,
    {
      enabled: true,
      minRankValue: 7,
      guests: [
        { id: "g1", name: "Kei Oda" },
        { id: "g2", name: "kei oda" },
      ],
    },
    /twice/i
  );
});

check("two different guests with the same name are allowed when emailed apart", () => {
  accepts(feeWaiverSchema, {
    enabled: true,
    minRankValue: 7,
    guests: [
      { id: "g1", name: "Kei Oda", email: "kei.oda@example.org" },
      { id: "g2", name: "Kei Oda", email: "k.oda@example.com" },
    ],
  });
});

// ── Registration windows ────────────────────────────────────────────────────

const window = (patch) => ({
  id: "regular",
  label: "Regular registration",
  opensAt: "2026-02-03",
  closesAt: "2026-04-04",
  lateFeePerEvent: 0,
  mealsEnabled: true,
  allowedDayIds: ["fri", "sat", "sun"],
  ...patch,
});

check("a window that closes before it opens is refused", () => {
  rejects(
    registrationWindowsSchema,
    [window({ closesAt: "2026-01-01" })],
    /closes before it opens/i
  );
});

check("overlapping windows are refused", () => {
  rejects(
    registrationWindowsSchema,
    [window({}), window({ id: "late", opensAt: "2026-03-15", closesAt: "2026-04-16" })],
    /overlap/i
  );
});

check("a window selling no days at all is allowed but empty", () => {
  // Deliberately not an error: closing a window by emptying it is a legitimate
  // thing to do in a hurry on the Friday night.
  const parsed = accepts(registrationWindowsSchema, [window({ allowedDayIds: [] })]);
  assert.deepEqual(parsed[0].allowedDayIds, []);
});

check("a malformed date is refused", () => {
  rejects(registrationWindowsSchema, [window({ opensAt: "2026-9-1" })], /YYYY-MM-DD/);
});

check("a date-shaped string that is not a date is refused", () => {
  rejects(registrationWindowsSchema, [window({ opensAt: "2026-13-01" })], /not a real date/i);
});

// ── Divisions ───────────────────────────────────────────────────────────────

const division = (patch) => ({
  name: "Men's 3 Dan",
  kind: "individual",
  order: 100,
  status: "active",
  eligibility: {},
  specialRules: [],
  ...patch,
});

check("a division with no format and no match times is savable", () => {
  // The whole point: a division is registerable months before anyone decides
  // how it will be run.
  const parsed = accepts(divisionSchema, division({}));
  assert.equal(parsed.format, undefined);
  assert.equal(parsed.shiai, undefined);
});

check("an age range the wrong way round is refused", () => {
  rejects(
    eligibilitySchema,
    { ageMin: 45, ageMax: 15 },
    /minimum age is above the maximum/i
  );
});

check("a rank range that admits nobody is refused", () => {
  rejects(eligibilitySchema, { rankMin: 5, rankMax: 3 }, /admits nobody/i);
});

check("an unbounded division is fine", () => {
  accepts(eligibilitySchema, {});
});

check("an individual division may not carry a team size", () => {
  rejects(divisionSchema, division({ teamSize: 5 }), /no team size/i);
});

check("a merged division must say what it merged into", () => {
  rejects(divisionSchema, division({ status: "merged" }), /merged into/i);
});

check("a team division of an odd size is refused", () => {
  // Kendo teams are 3 or 5. A 4 is a typo, and a bracket generator would
  // happily build it.
  rejects(divisionSchema, division({ kind: "team", teamSize: 4 }));
});

// ── Shiai rules ─────────────────────────────────────────────────────────────

check("encho reads as false, open-ended, or a fixed length", () => {
  accepts(shiaiRulesSchema, { minutes: 3, encho: false, hantei: true });
  accepts(shiaiRulesSchema, { minutes: 3, encho: {}, hantei: false });
  accepts(shiaiRulesSchema, { minutes: 3, encho: { minutes: 2 }, hantei: false });
});

check("a stage override may change one thing only", () => {
  const parsed = accepts(shiaiRulesSchema, {
    minutes: 3,
    encho: false,
    hantei: true,
    final: { encho: {} },
  });
  assert.equal(parsed.final.minutes, undefined, "an override is a partial, not a replacement");
});

check("a zero-minute match is refused", () => {
  rejects(shiaiRulesSchema, { minutes: 0, encho: false, hantei: false }, /at least a minute/i);
});

// ── Bracket formats ─────────────────────────────────────────────────────────

check("all three formats round-trip", () => {
  accepts(bracketFormatSchema, {
    type: "single-elim",
    splits: [
      { label: "A", court: "A" },
      { label: "B", court: "B" },
    ],
    finalStage: "inline",
    thirdPlace: false,
  });
  accepts(bracketFormatSchema, {
    type: "round-robin",
    court: "D",
    groups: 2,
    advancePerGroup: 2,
    knockout: "semis-and-final",
    finalStage: "inline",
  });
  accepts(bracketFormatSchema, {
    type: "seeded",
    court: "C",
    seedingMatches: "round-robin",
    seedCount: 4,
    finalStage: "end-of-tournament",
  });
});

check("a court that does not exist is refused", () => {
  // "E" was the impossible court until courts went up to F. "G" is the first
  // one past the end now — and a division pointing at a court that is not in
  // `CourtId` renders with no colour and appears on no board.
  rejects(bracketFormatSchema, {
    type: "round-robin",
    court: "G",
    groups: 1,
    advancePerGroup: 2,
    knockout: "final",
    finalStage: "inline",
  });
});

check("a division can be split across every court, but no further", () => {
  // Six, because the hall can have six courts and a big division can use all
  // of them. The labels are positional and assigned by the schedule; whether a
  // given number of pieces can meet evenly is `assignmentProblems`, not this.
  const splits = (n) =>
    ["A", "B", "C", "D", "E", "F", "G"]
      .slice(0, n)
      .map((label, i) => ({ label, court: ["A", "B", "C", "D", "E", "F", "A"][i] }));

  accepts(bracketFormatSchema, {
    type: "single-elim",
    splits: splits(6),
    finalStage: "inline",
    thirdPlace: false,
  });
  rejects(bracketFormatSchema, {
    type: "single-elim",
    splits: splits(7),
    finalStage: "inline",
    thirdPlace: false,
  });
});

// ── Reassignment ────────────────────────────────────────────────────────────

check("a reassignment moves registrations, teams, or both", () => {
  accepts(reassignmentSchema, {
    registrations: [{ id: "reg-1", to: "mens-3-dan" }],
    teams: [],
  });
  accepts(reassignmentSchema, {
    registrations: [],
    teams: [{ id: "team-1", to: "teams" }],
  });
});

check("leaving somebody unassigned is a valid decision", () => {
  // Not a refusal to decide: a competitor whose division was cancelled may
  // simply not compete, and still be coming for the seminar.
  const parsed = accepts(reassignmentSchema, {
    registrations: [{ id: "reg-1", to: "none" }],
    teams: [],
  });
  assert.equal(parsed.registrations[0].to, "none");
});

check("an empty reassignment is refused", () => {
  rejects(reassignmentSchema, { registrations: [], teams: [] }, /nothing to move/i);
});

check("the same registration listed twice is refused", () => {
  // The second assignment would silently win, so the organizer's screen and
  // the stored result would disagree about where somebody went.
  rejects(
    reassignmentSchema,
    {
      registrations: [
        { id: "reg-1", to: "mens-3-dan" },
        { id: "reg-1", to: "mens-kyu" },
      ],
      teams: [],
    },
    /listed twice/i
  );
});

// ── Event settings ──────────────────────────────────────────────────────────

const baseSettings = () => {
  const { registrationWindows, year, ...rest } = SEED_SETTINGS;
  void registrationWindows;
  void year;
  return structuredClone(rest);
};

check("a day pointing at a venue that does not exist is refused", () => {
  const s = baseSettings();
  s.days[0].venueId = "nowhere";
  rejects(settingsSchema, s, /venue that does not exist/i);
});

check("a day with no venue at all is valid — it is simply not confirmed yet", () => {
  const s = baseSettings();
  delete s.days[0].venueId;
  accepts(settingsSchema, s);
});

check("a year where no day has a venue is valid", () => {
  const s = baseSettings();
  for (const day of s.days) delete day.venueId;
  accepts(settingsSchema, s);
});

check("an age cutoff after the event starts is refused", () => {
  const s = baseSettings();
  s.ageCutoffDate = "2026-12-01";
  rejects(settingsSchema, s, /after the event starts/i);
});

check("an active day that is not an event day is refused", () => {
  const s = baseSettings();
  s.activeDayId = "monday";
  rejects(settingsSchema, s, /not one of the event days/i);
});

check("two days sharing an id are refused", () => {
  const s = baseSettings();
  s.days[1].id = s.days[0].id;
  rejects(settingsSchema, s, /share an id/i);
});

check("a doors-open time that is not a time is refused", () => {
  const s = baseSettings();
  s.days[0].doorsOpen = "7am";
  rejects(settingsSchema, s, /24-hour/i);
});

check("a day's advertised hours are optional, and a broken pair is refused", () => {
  // The hours are what the flyer prints — "9:00 AM to 4:00 PM" — and they are
  // typed, not derived. A day with neither says nothing about when it runs.
  const s = baseSettings();
  delete s.days[0].startsAt;
  delete s.days[0].endsAt;
  accepts(settingsSchema, s);

  // A start on its own is the honest half of a range and prints as a plain
  // time. An end on its own is a half-finished edit that would print as a bare
  // "8:45 PM" and read as a start.
  const startOnly = baseSettings();
  startOnly.days[0].startsAt = "09:00";
  delete startOnly.days[0].endsAt;
  accepts(settingsSchema, startOnly);

  const endOnly = baseSettings();
  delete endOnly.days[0].startsAt;
  endOnly.days[0].endsAt = "16:00";
  rejects(settingsSchema, endOnly, /needs a starting time/i);
});

check("a day that finishes before it starts is refused", () => {
  // The real typo this catches: Friday runs 6:45 to 8:45 in the *evening*, and
  // typing 08:45 for the end is one keystroke away from 20:45.
  const s = baseSettings();
  s.days[0].startsAt = "18:45";
  s.days[0].endsAt = "08:45";
  rejects(settingsSchema, s, /finishes before it starts/i);

  const same = baseSettings();
  same.days[0].startsAt = "09:00";
  same.days[0].endsAt = "09:00";
  rejects(settingsSchema, same, /finishes before it starts/i);
});

check("a starting time that is not a time is refused", () => {
  const s = baseSettings();
  s.days[0].startsAt = "quarter to seven";
  rejects(settingsSchema, s, /24-hour/i);
});

check("a contact address that is not an email is refused", () => {
  const s = baseSettings();
  s.contactEmail = "not-an-email";
  rejects(settingsSchema, s, /email address/i);
});

check("fewer than four courts is refused, and up to six is allowed", () => {
  // Four is the floor because a full timetable does not fit on three — the
  // divisions sharing a court already run back to back all day.
  const s = baseSettings();
  s.courts = ["A", "B", "C"];
  rejects(settingsSchema, s, /at least 4 courts/i);

  accepts(settingsSchema, { ...baseSettings(), courts: ["A", "B", "C", "D"] });
  accepts(settingsSchema, { ...baseSettings(), courts: ["A", "B", "C", "D", "E", "F"] });
});

check("a seventh court is refused", () => {
  // There are only six colour tokens, and an uncoloured court on the board is
  // one nobody can find in a gym.
  const s = baseSettings();
  s.courts = ["A", "B", "C", "D", "E", "F", "G"];
  rejects(settingsSchema, s);
});

check("hotels are optional, and a bad booking link is refused", () => {
  accepts(settingsSchema, baseSettings());
  accepts(settingsSchema, { ...baseSettings(), hotels: [] });

  const withHotel = {
    ...baseSettings(),
    hotels: [
      {
        id: "riverside-grand",
        name: "Riverside Grand Hotel",
        address: "200 Example Avenue, Springfield",
        url: "https://example.com/event",
        rate: "$149/night + tax",
        rateCode: "SAMPLE1",
        bookByDate: "2026-10-15",
      },
    ],
  };
  accepts(settingsSchema, withHotel);

  // It goes on the public site as a link. "book here" pointing at nothing is
  // worse than no link at all.
  rejects(
    settingsSchema,
    { ...withHotel, hotels: [{ ...withHotel.hotels[0], url: "book here" }] },
    /web address/i
  );

  // **The value that got through.** The stored 2026 booking link was pasted
  // out of a mail-security wrapper with a space before its `u=`; the WHATWG
  // parser accepts it and encodes the space, so the parameter is named `" u"`,
  // the redirector never fires, and the Book button on the public page pointed
  // nowhere. It is a valid URL to every parser, which is why "refuse what does
  // not parse" was not enough on its own.
  rejects(
    settingsSchema,
    {
      ...withHotel,
      hotels: [
        {
          ...withHotel.hotels[0],
          url: "https://tracking.example.com/s/abc123/XXXXXXXX? u=https://hotels.example.com/reservations/groups/SAMPLE1",
        },
      ],
    },
    /cannot contain a space/i
  );
});

check("two hotels sharing an id are refused", () => {
  const hotel = { id: "same", name: "A hotel", address: "Somewhere" };
  rejects(settingsSchema, { ...baseSettings(), hotels: [hotel, { ...hotel }] }, /share an id/i);
});

check("an age band with no upper bound is allowed", () => {
  accepts(ageOptionSchema, { id: "50plus", label: "50+ years old", minYears: 50, order: 60 });
});

// ── Rules and instructions ──────────────────────────────────────────────────
//
// Every one of these is optional, none is seeded, and absent is a normal,
// accepted state — the section simply does not render. Only the length caps
// and the shape of `entryRules` are worth a schema at all.

check("none of the rules fields are required", () => {
  accepts(settingsSchema, baseSettings());
});

check("a rules field over its cap is refused", () => {
  rejects(settingsSchema, { ...baseSettings(), bringNote: "x".repeat(1001) });
  rejects(settingsSchema, { ...baseSettings(), teamRulesNote: "x".repeat(1501) });
  rejects(settingsSchema, { ...baseSettings(), changesNote: "x".repeat(501) });
  rejects(settingsSchema, { ...baseSettings(), dojoReviewNote: "x".repeat(2001) });
});

check("entry rules are an ordered list, capped at 20, and an empty one is refused", () => {
  accepts(settingsSchema, {
    ...baseSettings(),
    entryRules: ["One individual and one team division", "Each dojo brings its own tasuki"],
  });
  rejects(settingsSchema, { ...baseSettings(), entryRules: Array(21).fill("A rule") });
  rejects(settingsSchema, { ...baseSettings(), entryRules: [""] }, /required/i);
});

// ── Cross-document references ───────────────────────────────────────────────

check("a price for a day that no longer exists is reported", () => {
  const orphans = priceItemsReferenceRealDays(
    [{ id: "meal-sun-lunch", dayIds: ["sun"] }],
    ["fri", "sat"]
  );
  assert.equal(orphans.length, 1);
  assert.match(orphans[0], /meal-sun-lunch/);
});

check("a window selling a day that no longer exists is reported", () => {
  const orphans = windowsReferenceRealDays(
    [{ id: "regular", allowedDayIds: ["fri", "mon"] }],
    ["fri", "sat", "sun"]
  );
  assert.equal(orphans.length, 1);
  assert.match(orphans[0], /regular/);
});

check("the seeded prices and windows agree with the seeded days", () => {
  const dayIds = SEED_SETTINGS.days.map((d) => d.id);
  assert.deepEqual(priceItemsReferenceRealDays(SEED_PRICE_ITEMS, dayIds), []);
  assert.deepEqual(windowsReferenceRealDays(SEED_SETTINGS.registrationWindows, dayIds), []);
});

check("a meal naming a venue that does not exist is reported", () => {
  // Live in 2026: meal-fri-dinner -> "w", meal-sat-dinner -> "g", neither a
  // real venue. Nothing used to check this — `venuesWithUses` just never
  // found them, so the restaurant silently failed to appear.
  const orphans = priceItemsReferenceRealVenues(
    [
      { id: "meal-fri-dinner", venueId: "w" },
      { id: "meal-sat-dinner", venueId: "g" },
      { id: "meal-sun-lunch" },
    ],
    ["hall-b", "hall-a"]
  );
  assert.equal(orphans.length, 2);
  assert.match(orphans[0], /meal-fri-dinner/);
  assert.match(orphans[1], /meal-sat-dinner/);
});

check("a meal that names a venue while its day has none is still checked against the real venue list", () => {
  // The day's own venue and the meal's venue are unrelated fields — a day
  // with no venue confirmed does not exempt a meal served elsewhere from
  // naming somewhere real.
  const orphans = priceItemsReferenceRealVenues(
    [{ id: "meal-sat-dinner", venueId: "gourmet" }],
    ["hall-b"]
  );
  assert.equal(orphans.length, 1);
  assert.match(orphans[0], /meal-sat-dinner/);

  assert.deepEqual(
    priceItemsReferenceRealVenues([{ id: "meal-sat-dinner", venueId: "hall-b" }], ["hall-b"]),
    []
  );
});

check("the seeded prices agree with the seeded venues", () => {
  const venueIds = SEED_SETTINGS.venues.map((v) => v.id);
  assert.deepEqual(priceItemsReferenceRealVenues(SEED_PRICE_ITEMS, venueIds), []);
});

// ── Officials ───────────────────────────────────────────────────────────────

check("an official needs a name but not a role", () => {
  accepts(officialSchema, { id: "o-1", name: "K. Oda", role: "", group: "guest-sensei", order: 10 });
  rejects(officialSchema, { id: "o-1", name: "  ", role: "", group: "guest-sensei", order: 10 });
});

check("an unknown official group is refused", () => {
  rejects(officialSchema, { id: "o-1", name: "x", role: "", group: "friends", order: 10 });
});

// ── Sudden death, as the score sheet assembles it ────────────────────

check("a bout patched onto an empty one is submittable; onto nothing it is not", () => {
  // F10, found 2026-08-13 testing team sudden death. `setBout` merges a patch
  // onto whatever is in state, and a sudden-death bout is seeded there only if
  // one was already stored — so the first mark of a tiebreak built `{ events }`
  // with no `winner`, and every save of a drawn team knockout was refused. The
  // two cases below are the before and after of that one-line fix, in the order
  // the sheet actually applies them: an ippon, then Fought.
  const ippon = { events: [{ kind: "ippon", side: "red", symbol: "M" }] };

  accepts(boutScoreSchema, { ...emptyBout(), ...ippon, completed: true });

  // Patching onto nothing, which is what it used to do.
  rejects(boutScoreSchema, { ...undefined, ...ippon, completed: true });
});

check("a tiebreak bout carries no winner until one is resolved", () => {
  // `winner` is patched only by picking Draw — which sudden death does not
  // offer — or a forfeit. So `null` has to be acceptable on the way through:
  // the server tallies the result, the sheet never states it.
  accepts(boutScoreSchema, { ...emptyBout(), completed: true });
  assert.equal(emptyBout().winner, null);
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-schemas: ${passed} checks passed`);
