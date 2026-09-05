/**
 * Checks `taikai.config.json`'s overlay and its cross-reference rules.
 *
 *   npm run verify:config
 *
 * Pure — no server, no Firestore, no config file on disk. This is the layer an
 * organizer edits by hand, so it is the layer most likely to be wrong, and the
 * mistakes it makes are not syntax errors: valid JSON that seeds a tournament
 * selling entry to a day that was deleted, or a host dojo that is not in the
 * roster. Every check below is a real way to break a live event.
 */
import assert from "node:assert/strict";

import { applyConfig, configProblems, taikaiConfigSchema } from "@/lib/seed/config";
import { SEED_SETTINGS } from "@/lib/seed/event";
import { presetById } from "@/lib/setup/presets";
import { formatOklch, hexToOklch, oklchToHex } from "@/lib/color";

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

const DEFAULTS = {
  year: "2026",
  settings: {
    year: "2026",
    tournamentNumber: 24,
    seminarNumber: 27,
    contactEmail: "organiser@example.org",
    venues: [{ id: "hall-a", name: "Riverside Sports Hall", address: "100 Example Rd" }],
    days: [
      { id: "sat", label: "Saturday", date: "2026-04-18", kind: "seminar", venueId: "hall-a" },
      { id: "sun", label: "Sunday", date: "2026-04-19", kind: "tournament", venueId: "hall-a" },
    ],
    ageCutoffDate: "2026-04-05",
    courts: ["A", "B"],
    hostDojoIds: ["STK"],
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
    phase: "setup",
    published: { participants: false },
  },
  prices: [
    { id: "day-sun", label: "Sunday", kind: "event-day", amountCents: 5000, dayIds: ["sun"], active: true, order: 10 },
  ],
  feeWaiver: { enabled: true, includesMeals: true, minRankValue: 7, note: "Guests." },
  dojos: [{ abbrev: "STK", name: "Stonebridge Kendo Association", host: true }],
  divisions: [
    { name: "Men's Kyu", kind: "individual", order: 10, status: "active", eligibility: {}, shiai: { minutes: 3, encho: {}, hantei: false }, specialRules: [] },
  ],
};

const clone = () => JSON.parse(JSON.stringify(DEFAULTS));

// ── The overlay ─────────────────────────────────────────────────────────────

check("an empty config changes nothing", () => {
  const out = applyConfig(clone(), {});
  assert.deepEqual(out, DEFAULTS);
});

check("event fields land on settings, not on a nested object", () => {
  const out = applyConfig(clone(), { event: { tournamentNumber: 30, contactEmail: "a@b.org" } });
  assert.equal(out.settings.tournamentNumber, 30);
  assert.equal(out.settings.contactEmail, "a@b.org");
  // Untouched neighbours survive.
  assert.equal(out.settings.seminarNumber, 27);
});

check("year propagates into settings.year", () => {
  // Two places disagreeing about which tournament this is stays invisible
  // until a registration lands in the wrong year.
  const out = applyConfig(clone(), { year: "2027" });
  assert.equal(out.year, "2027");
  assert.equal(out.settings.year, "2027");
});

check("year does NOT silently rewrite any date", () => {
  const out = applyConfig(clone(), { year: "2027" });
  assert.equal(out.settings.days[0].date, "2026-04-18", "a date is a fact, not a derived value");
});

check("arrays replace wholesale rather than merging by id", () => {
  // Merging by id would leave the sample venue in a real tournament, and the
  // first sign of it is a competitor driving to the wrong building.
  const out = applyConfig(clone(), {
    venues: [{ id: "gym", name: "Only Gym", address: "1 Road" }],
  });
  assert.equal(out.settings.venues.length, 1);
  assert.equal(out.settings.venues[0].id, "gym");
});

check("fields the config has no opinion about pass straight through", () => {
  const out = applyConfig(clone(), { event: { name: "Anything" } });
  assert.equal(out.settings.phase, "setup");
  assert.deepEqual(out.settings.published, { participants: false });
});

check("prices, dojos and feeWaiver each fall back independently", () => {
  const out = applyConfig(clone(), { dojos: [{ abbrev: "NEW", name: "New Club" }] });
  assert.equal(out.dojos.length, 1);
  assert.equal(out.dojos[0].abbrev, "NEW");
  assert.equal(out.prices.length, 1, "prices untouched");
  assert.equal(out.feeWaiver.enabled, true, "feeWaiver untouched");
});

// ── The schema ──────────────────────────────────────────────────────────────

check("the sample defaults are themselves a valid config", () => {
  const parsed = taikaiConfigSchema.safeParse({
    year: "2026",
    event: { name: "Taikai", contactEmail: "organiser@example.org" },
    venues: DEFAULTS.settings.venues,
    days: DEFAULTS.settings.days,
    courts: ["A", "B"],
  });
  assert.equal(parsed.success, true, parsed.error?.message);
});

check("an unknown key is rejected rather than ignored", () => {
  // A typo that is silently dropped is a setting the organizer believes they
  // changed. `.strict()` is what turns that into a message.
  const parsed = taikaiConfigSchema.safeParse({ contactEmail: "a@b.org" });
  assert.equal(parsed.success, false, "contactEmail belongs under event, and the typo must say so");
});

check("money must be whole cents", () => {
  const parsed = taikaiConfigSchema.safeParse({
    prices: [{ id: "x", label: "X", kind: "event-day", amountCents: 25.5, active: true, order: 1 }],
  });
  assert.equal(parsed.success, false, "25.50 dollars is not a cents value");
});

check("a date must be YYYY-MM-DD", () => {
  const parsed = taikaiConfigSchema.safeParse({ ageCutoffDate: "1 April 2026" });
  assert.equal(parsed.success, false);
});

check("the age question can be set from the config, and defaults to the seed's", () => {
  /*
   * The symptom this exists for: a deployment seeded before the age question
   * became one option per year kept the old bands — "18–45 years old", "45+",
   * "50+" — and there was no supported way to correct it, because `copyYear`
   * carries `ageOptions` forward verbatim and `taikai.config.json` could not
   * name them.
   */
  const bands = [
    { id: "18-45", label: "18–45 years old", minYears: 18, maxYears: 45, order: 10 },
    { id: "45plus", label: "45+ years old", minYears: 45, order: 20 },
  ];
  assert.equal(
    taikaiConfigSchema.safeParse({ ageOptions: bands }).success,
    true,
    "bands are still supported configuration"
  );
  assert.equal(
    taikaiConfigSchema.safeParse({ ageOptions: [] }).success,
    false,
    "an empty question is not a question"
  );

  // Absent leaves whatever the seed brought rather than blanking it.
  const base = clone();
  base.settings.ageOptions = [{ id: "30", label: "30", minYears: 30, maxYears: 30, order: 10 }];
  assert.deepEqual(applyConfig(base, {}).settings.ageOptions, [
    { id: "30", label: "30", minYears: 30, maxYears: 30, order: 10 },
  ]);

  const overridden = applyConfig(clone(), taikaiConfigSchema.parse({ ageOptions: bands }));
  assert.deepEqual(overridden.settings.ageOptions, bands);
});

check("the shipped age question is one exact age per year, never a band", () => {
  // A band makes `checkEligibility` uncertain, so an adult is flagged against
  // every division whose floor falls inside it — a 30-year-old queried against
  // Women's Senior because "18–45" touches 45. Asserted on the seed itself, so
  // re-introducing bands fails here rather than as a confusing division list.
  const options = SEED_SETTINGS.ageOptions;
  assert.ok(options.length > 50, `only ${options.length} ages offered`);
  for (const o of options) {
    assert.equal(o.minYears, o.maxYears, `${o.label} is a range, not an age`);
    assert.equal(o.label, String(o.minYears), "the label is the number and nothing else");
  }
});

check("a court is a single capital letter", () => {
  assert.equal(taikaiConfigSchema.safeParse({ courts: ["A", "B"] }).success, true);
  assert.equal(taikaiConfigSchema.safeParse({ courts: ["Court 1"] }).success, false);
});

check("a brand colour must be a six-digit hex", () => {
  assert.equal(taikaiConfigSchema.safeParse({ brand: { primary: "#2E3766" } }).success, true);
  assert.equal(taikaiConfigSchema.safeParse({ brand: { primary: "indigo" } }).success, false);
});

// ── Cross-references, checked on the MERGED result ──────────────────────────

check("a clean config has no problems", () => {
  assert.deepEqual(configProblems(applyConfig(clone(), {})), []);
});

check("a day pointing at a venue that does not exist is caught", () => {
  const out = applyConfig(clone(), {
    venues: [{ id: "gym", name: "Gym", address: "1 Road" }],
  });
  const problems = configProblems(out);
  assert.ok(
    problems.some((p) => p.includes('venueId "hall-a" is not in venues')),
    problems.join(" | ")
  );
});

check("overriding days but not prices is caught", () => {
  // The reason problems are computed on the merge and not on the file.
  const out = applyConfig(clone(), {
    days: [{ id: "monday", label: "Monday", date: "2026-11-16", kind: "tournament" }],
  });
  const problems = configProblems(out);
  assert.ok(
    problems.some((p) => p.includes('prices."day-sun": dayIds names "sun"')),
    problems.join(" | ")
  );
});

check("a registration window naming a day that does not exist is caught", () => {
  const out = clone();
  out.settings.registrationWindows[0].allowedDayIds = ["sat", "friday"];
  assert.ok(configProblems(out).some((p) => p.includes('names "friday"')));
});

check("a host dojo that is not in the roster is caught", () => {
  // This exact mistake shipped once: the seed roster was replaced and
  // hostDojoIds still named an abbreviation from the old one.
  const out = applyConfig(clone(), { dojos: [{ abbrev: "BAY", name: "Bayside Kenyukai" }] });
  assert.ok(
    configProblems(out).some((p) => p.includes('hostDojoIds: "STK" is not one of your dojos')),
    "the roster changed and the host list did not"
  );
});

check("a date outside the configured year is caught", () => {
  const out = applyConfig(clone(), { year: "2027" });
  const problems = configProblems(out);
  assert.ok(problems.some((p) => p.includes("is not in 2027")), problems.join(" | "));
});

check("a window that closes before it opens is caught", () => {
  const out = clone();
  out.settings.registrationWindows[0].closesAt = "2026-01-01";
  assert.ok(configProblems(out).some((p) => p.includes("is before opensAt")));
});

check("a youth price above the adult price is caught", () => {
  const out = clone();
  out.prices[0].youthAmountCents = 6000;
  assert.ok(
    configProblems(out).some((p) => p.includes("is higher than the adult price")),
    "a transposition here overcharges a child"
  );
});

check("duplicate ids are caught in every list", () => {
  const out = clone();
  out.settings.days.push({ ...out.settings.days[0] });
  out.dojos.push({ ...out.dojos[0] });
  const problems = configProblems(out);
  assert.ok(problems.some((p) => p.startsWith('days: "sat" appears twice')), problems.join(" | "));
  assert.ok(problems.some((p) => p.startsWith('dojos: "STK" appears twice')), problems.join(" | "));
});

check("an empty day list or window list is caught", () => {
  const noDays = clone();
  noDays.settings.days = [];
  assert.ok(configProblems(noDays).some((p) => p.startsWith("days:")));

  const noWindows = clone();
  noWindows.settings.registrationWindows = [];
  assert.ok(
    configProblems(noWindows).some((p) => p.includes("nobody can enter")),
    "no window means a registration form nobody can use"
  );
});

// ── Colour, because apply-brand writes what this returns ────────────────────

check("hex round-trips through OKLCH to the same byte", () => {
  // apply-brand.mjs writes hexToOklch's output into globals.css, and
  // check-contrast then judges legibility from those same numbers. A
  // conversion that is quietly wrong passes its own test and fails in a
  // browser.
  for (const hex of ["#2e3766", "#d6bc8c", "#000000", "#ffffff", "#b03a2e", "#1a1a1a", "#7f7f7f"]) {
    assert.equal(oklchToHex(hexToOklch(hex)), hex, `round trip failed for ${hex}`);
  }
});

check("a rounded oklch() string still round-trips", () => {
  // The three-decimal formatting is what lands in the file, so the trip that
  // matters is hex -> format -> parse -> hex, not hex -> object -> hex.
  for (const hex of ["#2e3766", "#d6bc8c", "#4a6fa5"]) {
    const text = formatOklch(hexToOklch(hex));
    const m = /oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/.exec(text);
    assert.ok(m, `unparseable: ${text}`);
    assert.equal(oklchToHex({ L: +m[1], C: +m[2], h: +m[3] }), hex, `after formatting: ${text}`);
  }
});

check("grey has no hue to be wrong about", () => {
  const grey = hexToOklch("#808080");
  assert.ok(grey.C < 0.002, `expected near-zero chroma, got ${grey.C}`);
  assert.equal(grey.h, 0, "an undefined hue is reported as 0, not NaN");
});

check("black and white land on the ends of the lightness scale", () => {
  assert.ok(hexToOklch("#000000").L < 0.001);
  assert.ok(hexToOklch("#ffffff").L > 0.999);
});

check("a bad colour throws rather than guessing", () => {
  assert.throws(() => hexToOklch("indigo"));
  assert.throws(() => hexToOklch("#abc"));
});

// ── Divisions as rules ──────────────────────────────────────────────────────

check("omitting the divisions block keeps the sample set", () => {
  const out = applyConfig(clone(), {});
  assert.equal(out.divisions.length, 1);
  assert.equal(out.divisions[0].name, "Men's Kyu");
});

check("a preset generates a real division set", () => {
  const out = applyConfig(clone(), { divisions: { preset: "standard" } });
  assert.ok(out.divisions.length > 5, `got ${out.divisions.length}`);
  assert.ok(out.divisions.some((d) => d.kind === "team"), "standard runs teams");
});

check("rules win over preset, because a preset is only a starting point", () => {
  // Re-reading the preset once somebody has adjusted the rules would throw the
  // adjustment away.
  const rules = structuredClone(presetById("teams").rules);
  const out = applyConfig(clone(), { divisions: { preset: "standard", rules } });
  assert.ok(out.divisions.every((d) => d.kind === "team"), "rules should have won");
});

check("exclude removes a generated division", () => {
  const withAll = applyConfig(clone(), { divisions: { preset: "standard" } });
  const without = applyConfig(clone(), {
    divisions: { preset: "standard", exclude: ["senior-womens"] },
  });
  assert.equal(without.divisions.length, withAll.divisions.length - 1);
  assert.ok(!without.divisions.some((d) => d.name === "Women's Senior"));
});

check("a preset that does not exist is reported, not silently ignored", () => {
  // Falling back would hand somebody the sample divisions under a name they
  // chose deliberately.
  const config = { divisions: { preset: "nope" } };
  const problems = configProblems(applyConfig(clone(), config), config);
  assert.ok(
    problems.some((p) => p.includes('"nope" is not a preset')),
    problems.join(" | ")
  );
});

check("rule problems surface through the config", () => {
  const rules = structuredClone(presetById("standard").rules);
  rules.teams.adultSize = 4;
  const config = { divisions: { rules } };
  const problems = configProblems(applyConfig(clone(), config), config);
  assert.ok(
    problems.some((p) => p.startsWith("divisions:") && p.includes("three or five")),
    problems.join(" | ")
  );
});

check("two divisions with the same name are caught", () => {
  const out = clone();
  out.divisions.push({ ...out.divisions[0] });
  assert.ok(
    configProblems(out).some((p) => p.includes(`both called "Men's Kyu"`)),
    configProblems(out).join(" | ")
  );
});

check("a config that generates no divisions at all is caught", () => {
  const out = clone();
  out.divisions = [];
  assert.ok(configProblems(out).some((p) => p.includes("nobody could enter")));
});

// ── registrationMode ────────────────────────────────────────────────────────

check("registrationMode lands on settings", () => {
  const out = applyConfig(clone(), { registrationMode: "dojo" });
  assert.equal(out.settings.registrationMode, "dojo");
});

check("registrationMode only accepts the three known values", () => {
  assert.equal(taikaiConfigSchema.safeParse({ registrationMode: "both" }).success, true);
  assert.equal(taikaiConfigSchema.safeParse({ registrationMode: "anyone" }).success, false);
});

// ── Blank answers ────────────────────────────────────────────────
//
// Every one of these is a text input in the setup wizard. A text input that has
// been typed into and cleared holds `""`, and `""` reaching `.url()` as a
// present value is what made the last step of the wizard refuse to write
// anything, reporting only "Invalid URL" with no field named. The wizard was
// unusable, and every step before it said it was fine.

const BLANKABLE = [
  "name",
  "longName",
  "organiser",
  "contactEmail",
  "siteUrl",
  "logoUrl",
];

for (const field of BLANKABLE) {
  check(`event.${field} treats a blank answer as unanswered`, () => {
    const parsed = taikaiConfigSchema.safeParse({ event: { [field]: "" } });
    assert.ok(
      parsed.success,
      `blank ${field} was refused: ${parsed.error?.issues[0]?.message}`
    );
    assert.equal(parsed.data.event?.[field], undefined, `${field} should be absent, not ""`);
  });

  check(`event.${field} treats whitespace as unanswered too`, () => {
    // The wizard trims nothing on the way in; a space is what a stray keypress
    // leaves behind.
    assert.equal(taikaiConfigSchema.safeParse({ event: { [field]: "   " } }).success, true);
  });
}

check("a blank answer does not stop the whole document parsing", () => {
  // The shape the screenshot showed: a complete event, one empty optional.
  const parsed = taikaiConfigSchema.safeParse({
    year: "2027",
    event: { name: "Taikai", contactEmail: "organiser@example.org", logoUrl: "", siteUrl: "" },
  });
  assert.ok(parsed.success, parsed.error?.issues[0]?.message);
  assert.equal(parsed.data.event?.name, "Taikai");
});

check("a genuinely wrong address is still refused", () => {
  // The blank case must not be fixed by making the field accept anything.
  assert.equal(taikaiConfigSchema.safeParse({ event: { logoUrl: "mark.png" } }).success, false);
  assert.equal(taikaiConfigSchema.safeParse({ event: { contactEmail: "ahu" } }).success, false);
});

check("a real address still gets through unchanged", () => {
  const parsed = taikaiConfigSchema.safeParse({
    event: { logoUrl: "https://example.org/mark.png" },
  });
  assert.ok(parsed.success);
  assert.equal(parsed.data.event?.logoUrl, "https://example.org/mark.png");
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify:config — ${passed} checks passed`);
