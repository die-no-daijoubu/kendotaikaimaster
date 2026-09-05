/**
 * Checks who may sit the promotion exam.
 *
 *   npm run verify:shinsa
 *
 * Pure — no server, no Firestore. This is the suite `docs/DESIGN-SHINSA.md`
 * asks for by name, because the rule decides whether somebody's entry is taken
 * and it is the one part of shinsa that must not be wrong.
 *
 * The assertions worth having are about the *middle* two answers. Anybody can
 * write "eligible or not"; what the organizer decided is that a candidate a
 * fortnight short is accepted silently — a rank date is transcribed off a
 * certificate and off-by-a-fortnight is what that produces — and that a
 * candidate further short is refused unless somebody **named** says otherwise.
 * An exception with no name attached is not an exception.
 *
 * The calendar arithmetic is checked here too, and it is not decoration: a
 * waiting period measured in ninety-day blocks comes out differently depending
 * on which months it crosses, and "31 January plus one month" rolled forward
 * gives every candidate whose certificate is dated the 31st three extra days.
 */
import assert from "node:assert/strict";

import { addMonths, daysBetween } from "@/lib/dates";
import { priceCart, shinsaFeeFor } from "@/lib/pricing";
import {
  priceItemSchema,
  participantSchema,
  quoteParticipantSchema,
  registrationDeskSchema,
} from "@/lib/schemas";
import {
  SAMPLE_WAITING_PERIODS,
  SHINSA_GRACE_DAYS,
  SHINSA_RULES_SAMPLE,
  admitToShinsa,
  ageOn,
  checkShinsaEligibility,
  describeWait,
  candidateGrades,
  offerableGrades,
  ruleFor,
  shinsaDayFor,
  shinsaOffer,
  testableGrades,
} from "@/lib/shinsa";
import { RANK_VALUE } from "@/types";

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

const RULES = SHINSA_RULES_SAMPLE;
/** A Sunday in December, which is the shape the demo weekend takes. */
const EXAM = "2026-12-13";

const candidate = (overrides = {}) => ({
  currentRank: "2-dan",
  rankDate: "2024-01-01",
  testingFor: "3-dan",
  ...overrides,
});

// ── Calendar months ─────────────────────────────────────────────────────────

check("months are calendar months, not thirty-day blocks", () => {
  // The published tables say "3 months after 1 Kyu". Granted on the 15th,
  // satisfied on the 15th — whatever those three months happen to contain.
  assert.equal(addMonths("2026-01-15", 3), "2026-04-15");
  assert.equal(addMonths("2026-04-19", 3), "2026-07-19");
  assert.equal(addMonths("2026-01-01", 12), "2027-01-01");
  assert.equal(addMonths("2026-01-01", 36), "2029-01-01");
});

check("a month past the 31st clamps to the end rather than rolling over", () => {
  // Rolled forward, 31 January plus a month is 3 March, and every candidate
  // whose certificate is dated the 31st waits three days longer than the table
  // says. Clamped, it is the last day of the month it lands in.
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29", "and the leap year is a real February 29");
  assert.equal(addMonths("2026-03-31", 1), "2026-04-30");
  assert.equal(addMonths("2026-05-31", 1), "2026-06-30");
});

check("months go backwards too, by the same rule", () => {
  assert.equal(addMonths("2026-03-31", -1), "2026-02-28");
  assert.equal(addMonths("2026-01-15", -1), "2025-12-15");
});

check("something that is not a date is not a date", () => {
  assert.equal(addMonths("not-a-date", 1), null);
  assert.equal(addMonths("2026-13-01", 1), null);
});

check("an age is whole years, and December birthdays are not off by one", () => {
  assert.equal(ageOn("2013-12-14", "2026-12-13"), 12, "the day before the birthday");
  assert.equal(ageOn("2013-12-13", "2026-12-13"), 13, "the birthday itself");
  assert.equal(ageOn("2013-12-12", "2026-12-13"), 13);
  assert.equal(ageOn(undefined, "2026-12-13"), null, "no date of birth is not an age of zero");
});

// ── The shipped table ───────────────────────────────────────────────────────

check("the sample table has the published shape, and stops at 4 Dan", () => {
  /*
   * **The shape, not one federation's numbers.**
   *
   * This asserted the table *was* a named federation's published one, which
   * made the suite a standing claim about a third party's policy — true when
   * written, quietly falser every time they revise it, and nobody watching.
   * The name is gone from the table; the assertion has to stop making the
   * claim too, or it has only relocated it.
   *
   * What is worth pinning is what a *wrong* table breaks: waits that climb with
   * the grade, an age floor on 1 Dan alone, kyu grades that wait for nothing,
   * and nothing above 4 Dan — a local event does not examine those, the
   * national body does, and a row for them would be a number nobody publishes.
   * The months stay because the seed ships them and a silent change to a
   * shipped default deserves a failing test; they are simply no longer
   * described as anybody's.
   */
  assert.equal(ruleFor(RULES, "1-dan").waitMonths, 3);
  assert.equal(ruleFor(RULES, "1-dan").minAge, 13);
  assert.equal(ruleFor(RULES, "2-dan").waitMonths, 12);
  assert.equal(ruleFor(RULES, "3-dan").waitMonths, 24);
  assert.equal(ruleFor(RULES, "4-dan").waitMonths, 36);
  assert.equal(ruleFor(RULES, "5-dan"), undefined, "5 Dan is examined by the federation");
  assert.equal(ruleFor(RULES, "1-kyu").waitMonths, 0, "the kyu grades wait for nothing");
  assert.ok(
    SAMPLE_WAITING_PERIODS.every((r) => r.grade === "1-dan" || r.minAge == null),
    "and only 1 Dan carries an age floor"
  );

  // Monotonic. A table where 3 Dan waits less than 2 Dan is a typo, and this is
  // the part that still means something after a fork types its own numbers in.
  const dans = SAMPLE_WAITING_PERIODS.filter((r) => r.grade.endsWith("-dan"));
  for (let i = 1; i < dans.length; i += 1) {
    assert.ok(
      dans[i].waitMonths > dans[i - 1].waitMonths,
      `${dans[i].grade} must wait longer than ${dans[i - 1].grade}`
    );
  }
});

check("the grades offered are read off the table, lowest first", () => {
  const grades = testableGrades(RULES);
  assert.deepEqual(grades, [...grades].sort((a, b) => RANK_VALUE[a] - RANK_VALUE[b]));
  assert.equal(grades[0], "6-kyu");
  assert.equal(grades.at(-1), "4-dan");

  // Configuration, not law: an event that examines 5 Dan offers it the moment
  // somebody adds the row, and one that examines nothing offers nothing.
  const withGodan = { ...RULES, grades: [...RULES.grades, { grade: "5-dan", waitMonths: 48 }] };
  assert.equal(testableGrades(withGodan).at(-1), "5-dan");
  assert.deepEqual(testableGrades({ grades: [] }), []);
});

// ── The ladder: what a given rank may test for ──────────────────────────────
//
// Added 2026-09-03. Until then the only rule was "higher than what you hold",
// so a 1 Kyu could be offered 4 Dan and the form would take it — three grades
// skipped, no waiting period to fail because the wait is measured from a rank
// date that has nothing to do with the grade being sought. Every check below
// fails against that behaviour.

check("from the kyu grades you may reach any kyu up to 2 Kyu", () => {
  // A beginner sits for whichever kyu their dojo has prepared them for. Four
  // exams to reach 2 Kyu would be four exams to reach the first grade anybody
  // outside the dojo records.
  assert.deepEqual(candidateGrades("none"), ["6-kyu", "5-kyu", "4-kyu", "3-kyu", "2-kyu"]);
  assert.deepEqual(candidateGrades("5-kyu"), ["4-kyu", "3-kyu", "2-kyu"]);
  assert.deepEqual(candidateGrades("3-kyu"), ["2-kyu"]);

  // An import's "some kyu, we do not know which" behaves like the low
  // kyu it is, rather than like an error.
  assert.deepEqual(
    candidateGrades("below-1-kyu"),
    ["6-kyu", "5-kyu", "4-kyu", "3-kyu", "2-kyu"],
    "a legacy grade is still somebody standing at the bottom of the ladder"
  );
});

check("2 Kyu is the ceiling on the kyu grades — 1 Kyu is not reachable from below it", () => {
  assert.ok(
    !candidateGrades("none").includes("1-kyu"),
    "no rank cannot reach 1 Kyu, however keen"
  );
  assert.ok(!candidateGrades("4-kyu").includes("1-kyu"));
  assert.deepEqual(candidateGrades("2-kyu"), ["1-kyu"], "and from 2 Kyu it is the only answer");
});

check("from 1 Kyu upward it is exactly the next grade", () => {
  assert.deepEqual(candidateGrades("1-kyu"), ["1-dan"]);
  assert.deepEqual(candidateGrades("1-dan"), ["2-dan"]);
  assert.deepEqual(candidateGrades("2-dan"), ["3-dan"]);
  assert.deepEqual(candidateGrades("7-dan"), ["8-dan"]);
  assert.deepEqual(candidateGrades("8-dan"), [], "there is nothing above the top");
});

check("nobody is ever offered a grade at or below what they hold", () => {
  for (const held of Object.keys(RANK_VALUE)) {
    for (const target of candidateGrades(held)) {
      assert.ok(
        RANK_VALUE[target] > RANK_VALUE[held],
        `${held} was offered ${target}, which is not a promotion`
      );
    }
  }
});

check("`none` and `below-1-kyu` are never a target, only ever a starting point", () => {
  // They are grades you hold, not grades you sit an exam to reach. Offering
  // either would be offering a demotion.
  for (const held of Object.keys(RANK_VALUE)) {
    const offered = candidateGrades(held);
    assert.ok(!offered.includes("none"));
    assert.ok(!offered.includes("below-1-kyu"));
  }
});

check("what is offered is the ladder narrowed by what the event examines", () => {
  // Both halves, and they fail in opposite directions: the ladder alone offers
  // a grade this event does not run, the table alone offers a 1 Kyu the 4 Dan
  // exam.
  assert.deepEqual(offerableGrades(RULES, "1-kyu"), ["1-dan"]);
  assert.deepEqual(
    offerableGrades(RULES, "4-dan"),
    [],
    "5 Dan is above this event's table, so a 4 Dan is offered nothing"
  );

  const kyuOnly = { ...RULES, grades: RULES.grades.filter((r) => RANK_VALUE[r.grade] < 0) };
  assert.deepEqual(
    offerableGrades(kyuOnly, "1-kyu"),
    [],
    "an event that examines no dan grade offers a 1 Kyu nothing"
  );
  assert.deepEqual(offerableGrades(kyuOnly, "5-kyu"), ["4-kyu", "3-kyu", "2-kyu"]);
});

check("a grade further up the ladder than the next one is refused", () => {
  // The check that did not exist. `1-kyu` holding, testing for `4-dan`: higher
  // than what is held, so the old "is this a promotion" test passed it, and
  // the waiting period is measured off a 1 Kyu certificate that says nothing
  // about 4 Dan.
  const skipped = checkShinsaEligibility(
    { currentRank: "1-kyu", rankDate: "2020-01-01", testingFor: "4-dan", dateOfBirth: "1990-01-01" },
    RULES,
    EXAM
  );
  assert.equal(skipped.ok, false);
  assert.equal(skipped.state, "refused");
  assert.ok(skipped.because.includes("1 Dan"), "and names the grade they may actually sit for");

  // No rank reaching past the kyu ceiling, which is the other shape of the
  // same mistake.
  const past = checkShinsaEligibility({ currentRank: "none", testingFor: "1-kyu" }, RULES, EXAM);
  assert.equal(past.ok, false);
  assert.ok(past.because.includes("2 Kyu"), "and names the ceiling");
});

check("an examiner can still except a double grading, because a person decided", () => {
  // The ladder is a rule, and every rule here is exceptable by a name. What is
  // not allowed is skipping one silently.
  const excepted = checkShinsaEligibility(
    {
      currentRank: "1-kyu",
      rankDate: "2020-01-01",
      testingFor: "2-dan",
      dateOfBirth: "1990-01-01",
      exceptionGrantedBy: "K. Tanaka, Promotions",
    },
    RULES,
    EXAM
  );
  assert.equal(excepted.ok, true);
  assert.equal(excepted.state, "exception");
  assert.equal(excepted.grantedBy, "K. Tanaka, Promotions");
});

check("every ladder step the sample table examines is actually reachable", () => {
  // A ladder nobody can climb is worse than no ladder. For each grade the
  // event examines, somebody holding the grade below it is offered it.
  for (const grade of testableGrades(RULES)) {
    const below = Object.keys(RANK_VALUE)
      .filter((g) => RANK_VALUE[g] < RANK_VALUE[grade] && g !== "none" && g !== "below-1-kyu")
      .sort((a, b) => RANK_VALUE[b] - RANK_VALUE[a])[0];
    const from = below ?? "none";
    assert.ok(
      offerableGrades(RULES, from).includes(grade),
      `nobody can reach ${grade} — a ${from} is not offered it`
    );
  }
});

check("the wait reads the way the table writes it", () => {
  assert.equal(describeWait(3), "3 months");
  assert.equal(describeWait(12), "1 year");
  assert.equal(describeWait(24), "2 years");
  assert.equal(describeWait(0), "immediately");
});

// ── Clear ───────────────────────────────────────────────────────────────────

check("a candidate past the waiting period is clear, with nothing to say", () => {
  const verdict = checkShinsaEligibility(candidate({ rankDate: "2024-01-01" }), RULES, EXAM);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.state, "clear");
});

check("a kyu grade waits for nothing and needs no rank date", () => {
  const verdict = checkShinsaEligibility(
    { currentRank: "none", testingFor: "6-kyu" },
    RULES,
    EXAM
  );
  assert.equal(verdict.state, "clear", "a beginner's first grading asks for no history");
});

check("a dan candidate still cannot skip the date the waiting period needs", () => {
  // The other half, and the reason the schema was the wrong place for the
  // rule rather than the rule being wrong. Every dan grade has a waiting
  // period, so silence is still refused — by the code that has the table.
  const verdict = checkShinsaEligibility(
    { currentRank: "1-dan", testingFor: "2-dan", dateOfBirth: "1990-01-01" },
    RULES,
    EXAM
  );
  assert.equal(verdict.ok, false);
  assert.match(verdict.because, /no date has been given/);
});

check("the day the waiting period is satisfied is a day it is satisfied", () => {
  // Two years to 3 Dan, off a rank date of 2024-12-13, examined 2026-12-13.
  // The boundary is the case a wrong comparison gets wrong, and it goes to the
  // candidate.
  const on = checkShinsaEligibility(candidate({ rankDate: "2024-12-13" }), RULES, EXAM);
  assert.equal(on.state, "clear");

  const dayLate = checkShinsaEligibility(candidate({ rankDate: "2024-12-14" }), RULES, EXAM);
  assert.equal(dayLate.state, "within-grace", "one day short is not clear, but it is taken");
  assert.equal(dayLate.shortByDays, 1);
});

// ── The grace period ────────────────────────────────────────────────────────

check("a fortnight short is accepted, and is not an exception", () => {
  // The decision, verbatim in substance: rank dates are transcribed from
  // certificates and off-by-a-fortnight is a transcription artefact, not an
  // ineligible candidate.
  const verdict = checkShinsaEligibility(candidate({ rankDate: "2024-12-27" }), RULES, EXAM);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.state, "within-grace");
  assert.equal(verdict.shortByDays, SHINSA_GRACE_DAYS);
  assert.ok(verdict.note.includes(String(SHINSA_GRACE_DAYS)), "and the note says how much is allowed");
  assert.ok(!("grantedBy" in verdict), "nobody granted anything — there was nothing to grant");
});

check("a day past the grace period is refused", () => {
  const verdict = checkShinsaEligibility(candidate({ rankDate: "2024-12-28" }), RULES, EXAM);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.state, "refused");
  assert.equal(verdict.shortByDays, SHINSA_GRACE_DAYS + 1);
  assert.ok(verdict.because.includes("2 years"), "and says what the rule is");
});

check("a 3 Dan fourteen months short of 4 Dan is refused, and told by how much", () => {
  /*
   * Reported from a deployed site: a 3 Dan whose certificate was
   * dated three years short chose 4 Dan against a later exam and the form let
   * them walk the whole way to submission. Three years is the rule; they were
   * short by more than a year.
   *
   * The rule itself was never wrong — `checkShinsaEligibility` refused it all
   * along, at the end, after every other question had been answered. What was
   * missing was anybody *asking* it before then, which `ShinsaFields` and
   * `detailProblems` now both do with this exact function.
   */
  const verdict = checkShinsaEligibility(
    {
      currentRank: "3-dan",
      rankDate: "2026-02-04",
      testingFor: "4-dan",
      dateOfBirth: "1990-01-01",
    },
    RULES,
    EXAM
  );
  assert.equal(verdict.ok, false);
  assert.equal(verdict.state, "refused");
  assert.ok(verdict.because.includes("3 years"), "says what the rule asks");
  assert.ok(verdict.because.includes("2029-02-04"), "and the date they become eligible");
  assert.ok(verdict.shortByDays > 365, `short by ${verdict.shortByDays} days`);
});

check("the grace period is configuration, like the table it softens", () => {
  const strict = { ...RULES, graceDays: 0 };
  const oneDay = candidate({ rankDate: "2024-12-14" });
  assert.equal(checkShinsaEligibility(oneDay, RULES, EXAM).ok, true);
  assert.equal(checkShinsaEligibility(oneDay, strict, EXAM).ok, false);
});

// ── The exception ───────────────────────────────────────────────────────────

check("an exception needs a name, and carries it back out", () => {
  // An exception with nobody attached is not an exception; it is somebody
  // bypassing a rule and leaving no trace. The name is the whole point, so it
  // comes back in the verdict for whatever records it to record.
  const short = candidate({ rankDate: "2025-06-01" });
  assert.equal(checkShinsaEligibility(short, RULES, EXAM).ok, false);

  const excepted = checkShinsaEligibility(
    { ...short, exceptionGrantedBy: "K. Tanaka, Spring Promotions" },
    RULES,
    EXAM
  );
  assert.equal(excepted.ok, true);
  assert.equal(excepted.state, "exception");
  assert.equal(excepted.grantedBy, "K. Tanaka, Spring Promotions");
  assert.ok(excepted.because, "and still says what was excepted");
});

check("a blank name is no name", () => {
  const short = candidate({ rankDate: "2025-06-01", exceptionGrantedBy: "   " });
  assert.equal(checkShinsaEligibility(short, RULES, EXAM).ok, false, "whitespace grants nothing");
});

check("a clear candidate is not recorded as an exception for having a name on file", () => {
  // An exception is a departure from the rule. Somebody who satisfies the rule
  // has not departed from it, and recording them as excepted would put a
  // sensei's name against a decision they never made.
  const verdict = checkShinsaEligibility(
    candidate({ rankDate: "2024-01-01", exceptionGrantedBy: "K. Tanaka" }),
    RULES,
    EXAM
  );
  assert.equal(verdict.state, "clear");
});

// ── Refusals that are not about waiting ─────────────────────────────────────

check("an age floor is not softened by the grace period", () => {
  // A fortnight is a transcription artefact on a certificate date. A birthday
  // is not, and thirteen years old on the day means thirteen years old.
  const tooYoung = {
    currentRank: "1-kyu",
    rankDate: "2025-01-01",
    testingFor: "1-dan",
    dateOfBirth: "2013-12-14", // twelve on the day, by one day
  };
  const verdict = checkShinsaEligibility(tooYoung, RULES, EXAM);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.because.includes("13"), "and says what the floor is");
  assert.ok(!("shortByDays" in verdict), "it is not a waiting period, so there is no number of days");

  const onTime = checkShinsaEligibility({ ...tooYoung, dateOfBirth: "2013-12-13" }, RULES, EXAM);
  assert.equal(onTime.state, "clear", "the birthday itself is enough");
});

check("an age floor can still be excepted, because that is a person deciding", () => {
  const verdict = checkShinsaEligibility(
    {
      currentRank: "1-kyu",
      rankDate: "2025-01-01",
      testingFor: "1-dan",
      dateOfBirth: "2014-06-01",
      exceptionGrantedBy: "M. Okafor",
    },
    RULES,
    EXAM
  );
  assert.equal(verdict.state, "exception");
  assert.equal(verdict.grantedBy, "M. Okafor");
});

check("a missing answer refuses rather than passes", () => {
  // Treating silence as compliance is how a rule stops being one.
  const noDate = checkShinsaEligibility(candidate({ rankDate: undefined }), RULES, EXAM);
  assert.equal(noDate.ok, false);
  assert.ok(noDate.because.includes("no date"), noDate.because);

  const noBirthday = checkShinsaEligibility(
    { currentRank: "1-kyu", rankDate: "2025-01-01", testingFor: "1-dan" },
    RULES,
    EXAM
  );
  assert.equal(noBirthday.ok, false, "1 Dan has an age floor and nothing to measure it against");

  const nonsense = checkShinsaEligibility(candidate({ rankDate: "01/01/2024" }), RULES, EXAM);
  assert.equal(nonsense.ok, false, "and a date in somebody else's format is not a date");
});

check("a grade this event does not examine is refused, and says why", () => {
  const verdict = checkShinsaEligibility(
    { currentRank: "4-dan", rankDate: "2020-01-01", testingFor: "5-dan" },
    RULES,
    EXAM
  );
  assert.equal(verdict.ok, false);
  assert.ok(verdict.because.includes("federation"), verdict.because);
});

check("testing for something already held is not a promotion", () => {
  const same = checkShinsaEligibility(
    { currentRank: "3-dan", rankDate: "2020-01-01", testingFor: "3-dan" },
    RULES,
    EXAM
  );
  assert.equal(same.ok, false);
  assert.ok(same.because.includes("already held"), same.because);

  const backwards = checkShinsaEligibility(
    { currentRank: "3-dan", rankDate: "2020-01-01", testingFor: "1-dan" },
    RULES,
    EXAM
  );
  assert.equal(backwards.ok, false, "and neither is testing downwards");
});

check("a candidate is measured against the exam's date, not against today", () => {
  // The rule is "from `rankDate` to the date of the shinsa". A December exam
  // and a June one give different answers for the same person, and both are
  // knowable in February.
  const person = candidate({ rankDate: "2025-01-05" });
  assert.equal(checkShinsaEligibility(person, RULES, "2026-12-13").ok, false);
  assert.equal(checkShinsaEligibility(person, RULES, "2027-01-05").state, "clear");
});

check("the arithmetic behind a refusal is the arithmetic the sentence quotes", () => {
  // Not a tautology: this is the assertion that would catch the rule and the
  // message drifting apart, which is how somebody ends up told they are 40 days
  // short by a screen that refused them for being 4.
  const person = candidate({ rankDate: "2025-06-01" });
  const verdict = checkShinsaEligibility(person, RULES, EXAM);
  const eligibleFrom = addMonths(person.rankDate, ruleFor(RULES, person.testingFor).waitMonths);
  assert.equal(verdict.shortByDays, daysBetween(EXAM, eligibleFrom));
  assert.ok(verdict.because.includes(eligibleFrom), "and the date is in the sentence");
});

// ── The day the exam runs on ────────────────────────────────────────────────

const DAYS = [
  { id: "sat", label: "Saturday — Seminar", date: "2026-12-12", kind: "seminar" },
  { id: "sun", label: "Sunday — Shinsa", date: "2026-12-13", kind: "shinsa" },
  { id: "mon", label: "Monday — Tournament", date: "2026-12-14", kind: "tournament" },
];

check("a day of its own and a day carrying one both count as the exam's day", () => {
  // Not alternatives. `kind: "shinsa"` is a day the exam has to itself, which
  // sells a day pass; `hasShinsa` is one running alongside, which does not.
  assert.equal(shinsaDayFor(DAYS).id, "sun");
  assert.equal(
    shinsaDayFor([
      { id: "sat", label: "Saturday", date: "2026-12-12", kind: "seminar" },
      { id: "sun", label: "Sunday", date: "2026-12-13", kind: "tournament", hasShinsa: true },
    ]).id,
    "sun",
    "an exam that runs alongside the tournament day"
  );
  assert.equal(shinsaDayFor([DAYS[0], DAYS[2]]), undefined, "and a weekend with neither has none");
});

check("the earliest wins where a weekend somehow has two", () => {
  // The stricter answer, and the one the waiting period is measured to.
  const both = [
    { id: "mon", label: "Monday", date: "2026-12-14", kind: "shinsa" },
    { id: "sat", label: "Saturday", date: "2026-12-12", kind: "seminar", hasShinsa: true },
  ];
  assert.equal(shinsaDayFor(both).id, "sat");
});

check("the offer is the one answer to whether there is an exam at all", () => {
  const offer = shinsaOffer({ shinsa: RULES, days: DAYS });
  assert.equal(offer.day.id, "sun");
  assert.deepEqual(offer.grades, testableGrades(RULES));
  assert.ok(offer.requirements["1-dan"].includes("3 months"));
  assert.ok(offer.requirements["1-dan"].includes("13"), "and the age floor is in the same sentence");
  assert.equal(offer.requirements["1-kyu"], "No waiting period.", "which is an answer, not silence");

  assert.equal(shinsaOffer({ days: DAYS }), undefined, "no rules, no exam");
  assert.equal(
    shinsaOffer({ shinsa: RULES, days: [DAYS[0], DAYS[2]] }),
    undefined,
    "rules but no day is not an exam either"
  );
});

// ── The chokepoint ──────────────────────────────────────────────────────────

const ANSWERS = {
  // Required — see `ShinsaEntry.federationId`. A fixture
  // without one no longer parses, which is the point of it being here.
  federationId: "AUSKF-100001",
  rankDate: "2024-01-01",
  rankLocation: "Spring Shinsa, Chicago",
  testingFor: "3-dan",
  kataOnly: false,
  federationMember: true,
};

const admit = (overrides = {}) =>
  admitToShinsa({
    answers: ANSWERS,
    rules: RULES,
    days: DAYS,
    dayIds: ["sun"],
    currentRank: "2-dan",
    dateOfBirth: "1990-05-05",
    ...overrides,
  });

// A candidate short of the waiting period, which is what an exception is for.
const SHORT = { ...ANSWERS, rankDate: "2025-06-01" };
const CLAIM = { grantedBy: "K. Tanaka", federation: "Riverbend Kendo Federation" };

check("a candidate's own exception is taken, and stored as a claim", () => {
  const out = admit({ answers: { ...SHORT, exception: CLAIM } });
  assert.deepEqual(out.problems, [], "it is taken");
  assert.equal(out.entry.exception.grantedBy, "K. Tanaka");
  assert.equal(out.entry.exception.federation, "Riverbend Kendo Federation");
  assert.equal(out.entry.exception.selfDeclared, true, "stamped, so nothing reads it as approval");
  assert.match(out.note, /declared by the candidate/i);
  assert.match(out.note, /unverified/i);
});

check("an organizer's exception is stored as a decision, not a claim", () => {
  const out = admit({ answers: SHORT, exception: { grantedBy: "R. Ito", note: "Agreed" } });
  assert.equal(out.entry.exception.grantedBy, "R. Ito");
  assert.equal(out.entry.exception.selfDeclared, undefined, "never stamped on the desk's own");
  assert.match(out.note, /^Exception granted by R\. Ito/);
});

check("the organizer's wins where both are present", () => {
  // The decision that is actually somebody's beats the claim about somebody
  // else's — otherwise saving from the desk would leave the candidate's
  // version on the record.
  const out = admit({
    answers: { ...SHORT, exception: CLAIM },
    exception: { grantedBy: "R. Ito" },
  });
  assert.equal(out.entry.exception.grantedBy, "R. Ito");
  assert.equal(out.entry.exception.selfDeclared, undefined);
});

check("a claim is not stored against a candidate the rules take anyway", () => {
  /*
   * The same rule the organizer's exception has always followed, and it matters
   * more for a claim: somebody who types a sensei's name, then corrects a
   * mistyped certificate date, must not leave that sensei's name on a record
   * nothing was excepted for.
   */
  const out = admit({ answers: { ...ANSWERS, exception: CLAIM } });
  assert.deepEqual(out.problems, []);
  assert.equal(out.entry.exception, undefined, "eligible anyway, so nothing to except");
  assert.equal(out.note, undefined);
});

check("a claim with no name grants nothing", () => {
  // Whitespace is not a name — the same rule `checkShinsaEligibility` applies
  // to the organizer's field, checked here because a different path reaches it.
  const out = admit({ answers: { ...SHORT, exception: { grantedBy: "  ", federation: "Riverbend Kendo Federation" } } });
  assert.equal(out.problems.length, 1, "still refused");
  assert.equal(out.entry, undefined);
});

check("no answers is not a problem — it is nearly everybody", () => {
  const out = admitToShinsa({ rules: RULES, days: DAYS, dayIds: ["sun"], currentRank: "2-dan" });
  assert.deepEqual(out.problems, []);
  assert.equal(out.entry, undefined);
});

check("an eligible candidate is stored exactly as answered, and nothing more", () => {
  const out = admit();
  assert.deepEqual(out.problems, []);
  assert.deepEqual(out.entry, ANSWERS);
  assert.equal(out.note, undefined, "nothing happened worth writing down");
});

check("an event with no exam refuses the entry rather than dropping it", () => {
  // Dropping it silently is how somebody is charged for a day and finds out at
  // the venue that there was never an examination.
  assert.ok(admit({ rules: undefined }).problems[0].includes("no"), "no rules");
  assert.ok(admit({ days: [DAYS[0], DAYS[2]] }).problems.length, "no day");
  assert.ok(
    admit({ rules: { grades: [] } }).problems[0].includes("no grades"),
    "an empty table is a half-finished setup, not 'off'"
  );
});

check("a candidate who is not there on the day is refused, and told which day", () => {
  const out = admit({ dayIds: ["sat", "mon"] });
  assert.equal(out.entry, undefined);
  assert.ok(out.problems[0].includes("Sunday"), out.problems[0]);
});

check("a date of birth is required of a candidate and not of a competitor", () => {
  const out = admit({ dateOfBirth: undefined });
  assert.equal(out.entry, undefined);
  assert.ok(out.problems[0].includes("date of birth"), out.problems[0]);
});

check("the exception is stored only where the rules actually needed one", () => {
  // The field is a record of a decision. A name against a candidate who was
  // eligible anyway is a claim that somebody bent a rule for them.
  const eligible = admit({ exception: { grantedBy: "K. Tanaka" } });
  assert.deepEqual(eligible.entry, ANSWERS, "no exception written");

  const short = admit({
    answers: { ...ANSWERS, rankDate: "2025-06-01" },
    exception: { grantedBy: "K. Tanaka", note: "Panel agreed at the February meeting." },
  });
  assert.deepEqual(short.problems, []);
  assert.equal(short.entry.exception.grantedBy, "K. Tanaka");
  assert.ok(short.note.includes("K. Tanaka"), "and the audit line names them");

  const withoutName = admit({ answers: { ...ANSWERS, rankDate: "2025-06-01" } });
  assert.equal(withoutName.entry, undefined, "and without a name it is simply refused");
});

check("the grace period is noted but never recorded as an exception", () => {
  const out = admit({ answers: { ...ANSWERS, rankDate: "2024-12-27" } });
  assert.deepEqual(out.problems, []);
  assert.equal(out.entry.exception, undefined);
  assert.ok(out.note.includes("14"), out.note);
});

// ── The fee ─────────────────────────────────────────────────────────────────

const feeItem = (overrides = {}) => ({
  id: "shinsa-3-dan",
  label: "3 Dan examination",
  kind: "shinsa",
  amountCents: 7000,
  dayIds: ["sun"],
  shinsaGrade: "3-dan",
  active: true,
  order: 10,
  ...overrides,
});

const PRICING = {
  items: [
    {
      id: "sun-day",
      label: "Sunday",
      kind: "event-day",
      amountCents: 5000,
      dayIds: ["sun"],
      active: true,
      order: 1,
    },
    feeItem({ nonMemberSurchargeCents: 1500, youthAmountCents: 3000, youthMaxAge: 17 }),
  ],
};

const WINDOWS = [
  {
    id: "regular",
    label: "Regular",
    opensAt: "2026-01-01",
    closesAt: "2026-12-01",
    lateFeePerEvent: 0,
    mealsEnabled: true,
    allowedDayIds: ["sun"],
  },
];

const priceWith = (shinsa, age) =>
  priceCart({
    pricing: PRICING,
    windows: WINDOWS,
    date: "2026-02-26",
    dayIds: ["sun"],
    meals: [],
    ...(age ? { age } : {}),
    ...(shinsa ? { shinsa } : {}),
  });

check("the fee is found by the grade, never by the label", () => {
  assert.equal(shinsaFeeFor(PRICING.items, "3-dan").id, "shinsa-3-dan");
  assert.equal(shinsaFeeFor(PRICING.items, "2-dan"), undefined);
  assert.equal(
    shinsaFeeFor([feeItem({ active: false })], "3-dan"),
    undefined,
    "an item switched off is last year's menu"
  );
});

// ── One kyu fee covers the kyu grades ───────────────────────────────────────
//
// Reported 2026-09-04 from the deployed demo: a candidate testing for 6 Kyu was
// told *"There is no fee listed for 6 Kyu yet — please write to the
// organizers"*, mid-registration, from a price list that was not missing
// anything. The shipped list prices `1-kyu` and labels it "Kyu grades
// examination", because that is how federations publish it — one price for the
// whole kyu ladder, one per dan grade. Only the lookup disagreed.

const KYU_FEE = {
  id: "shinsa-kyu",
  label: "Kyu grades examination",
  kind: "shinsa",
  amountCents: 5000,
  dayIds: ["sun"],
  shinsaGrade: "1-kyu",
  active: true,
  order: 200,
};

check("one kyu fee prices every kyu grade below it", () => {
  const items = [KYU_FEE];
  for (const grade of ["6-kyu", "5-kyu", "4-kyu", "3-kyu", "2-kyu", "1-kyu"]) {
    assert.equal(shinsaFeeFor(items, grade)?.id, "shinsa-kyu", `${grade} found no fee`);
  }
});

check("an exact fee beats the kyu fee that would otherwise cover it", () => {
  const cheapSixth = { ...KYU_FEE, id: "shinsa-6-kyu", shinsaGrade: "6-kyu", amountCents: 2000 };
  const items = [KYU_FEE, cheapSixth];
  assert.equal(shinsaFeeFor(items, "6-kyu").id, "shinsa-6-kyu", "the organizer priced it directly");
  assert.equal(shinsaFeeFor(items, "5-kyu").id, "shinsa-kyu", "and everyone else still falls upward");
});

check("a kyu grade falls to the nearest fee above it, not the cheapest", () => {
  // Fees at 3 Kyu and 1 Kyu: a 4 Kyu pays the 3 Kyu one, because that is the
  // band they are in. Picking the cheapest instead would undercharge on the
  // strength of a fee meant for a higher grade.
  const third = { ...KYU_FEE, id: "shinsa-3-kyu", shinsaGrade: "3-kyu", amountCents: 3000, order: 190 };
  const items = [KYU_FEE, third];
  assert.equal(shinsaFeeFor(items, "4-kyu").id, "shinsa-3-kyu");
  assert.equal(shinsaFeeFor(items, "2-kyu").id, "shinsa-kyu", "above the 3 Kyu fee, so it does not apply");
});

check("a dan grade never falls upward to a dearer fee", () => {
  // The asymmetry, and it is the point. Dan fees escalate per grade, so letting
  // a 2 Dan candidate reach the 4 Dan fee would overcharge them by fifty
  // dollars on the strength of a gap in the list. A missing dan fee stays a
  // missing dan fee, which `priceCart` reports rather than guessing at.
  const items = [KYU_FEE, feeItem({ shinsaGrade: "4-dan", amountCents: 13_000 })];
  assert.equal(shinsaFeeFor(items, "2-dan"), undefined);
  assert.equal(shinsaFeeFor(items, "1-dan"), undefined, "and a kyu fee never covers a dan grade");
});

check("the shipped price list prices every grade it examines", () => {
  // The check that would have caught the refusal: walk the sample's own rules
  // against the sample's own price list and assert nothing is unpriceable.
  const offer = shinsaOffer({ shinsa: SHINSA_RULES_SAMPLE, days: DAYS });
  const items = [
    KYU_FEE,
    ...["1-dan", "2-dan", "3-dan", "4-dan"].map((grade, i) => ({
      ...feeItem({ shinsaGrade: grade, amountCents: 7_500 + i * 2_000 }),
      id: `shinsa-${grade}`,
    })),
  ];
  for (const grade of offer.grades) {
    assert.ok(shinsaFeeFor(items, grade), `${grade} is examined but has no fee`);
  }
});

check("a candidate is charged their grade's fee on top of the day", () => {
  const priced = priceWith({ testingFor: "3-dan", federationMember: true });
  assert.equal(priced.subtotalCents, 5000 + 7000);
  assert.deepEqual(priced.rejected, []);
});

check("the review step's quote carries the exam, so it totals what checkout charges", () => {
  /*
   * The bug this exists for, reported 2026-09-04: `quoteParticipantSchema` had
   * no `shinsa` field, so the running total on the review step was the
   * examination *day* alone. A 3 Dan candidate read $50 and would have been
   * charged $120. `priceCart` was always right; the quote simply never told it
   * there was an exam.
   *
   * A total that under-states is the worst direction for one to be wrong in —
   * somebody agrees to a figure and is then billed a larger one.
   */
  const answered = { testingFor: "3-dan", federationMember: true };
  assert.equal(
    quoteParticipantSchema.safeParse({
      firstName: "A",
      lastName: "B",
      email: "a@b.org",
      ageOptionId: "30",
      rank: { grade: "2-dan" },
      dayIds: ["sun"],
      meals: [],
      shinsa: answered,
    }).success,
    true,
    "the quote schema refuses the two fields that move the total"
  );

  // And the figure itself: day plus fee, the same number the create path
  // produces from the same answers.
  assert.equal(priceWith(answered).subtotalCents, priceWith(undefined).subtotalCents + 7000);
});

check("the non-member surcharge is added, and says so on the line", () => {
  const priced = priceWith({ testingFor: "3-dan", federationMember: false });
  assert.equal(priced.subtotalCents, 5000 + 7000 + 1500);
  const line = priced.lineItems.find((l) => l.priceItemId === "shinsa-3-dan");
  assert.ok(line.label.includes("non-member"), line.label);
});

check("the youth/adult split falls out of the age already collected", () => {
  // The same question the Saturday dinner asks — a federation charges $30 for a youth
  // kyu and $40 for an adult one — so it needs no switch of its own.
  const youth = { optionId: "a14", label: "14", minYears: 14, maxYears: 14 };
  const priced = priceWith({ testingFor: "3-dan", federationMember: true }, youth);
  assert.equal(priced.lineItems.find((l) => l.priceItemId === "shinsa-3-dan").amountCents, 3000);
});

check("a grade nobody has priced is refused, not given away", () => {
  const priced = priceWith({ testingFor: "4-dan", federationMember: true });
  assert.ok(priced.rejected.some((r) => r.gate === "no-price"), JSON.stringify(priced.rejected));
  assert.equal(priced.subtotalCents, 5000, "and the entry is not silently charged nothing");
});

check("no exam, no line", () => {
  assert.equal(priceWith(null).subtotalCents, 5000);
});

// ── What each schema will accept ────────────────────────────────────────────

check("a fee has to name the grade it examines", () => {
  assert.equal(priceItemSchema.safeParse(feeItem()).success, true);
  const noGrade = { ...feeItem() };
  delete noGrade.shinsaGrade;
  assert.equal(priceItemSchema.safeParse(noGrade).success, false, "nothing could ever find it");
  assert.equal(
    priceItemSchema.safeParse(feeItem({ kind: "meal" })).success,
    false,
    "and a grade on a meal is a leftover from a kind somebody changed"
  );
});

const person = (extra = {}) => ({
  firstName: "Aiko",
  lastName: "Tanaka",
  email: "aiko@example.invalid",
  phone: "555-0100",
  address: { street1: "1 Example Road", city: "Springfield", state: "Example State", postalCode: "00001" },
  ageOptionId: "a36",
  rank: { grade: "2-dan" },
  dojoId: "riverside",
  dayIds: ["sun"],
  meals: [],
  teamPreference: "none",
  waiver: {
    consentToElectronicRecords: true,
    intentToSign: true,
    signedName: "Aiko Tanaka",
    signedByGuardian: false,
  },
  ...extra,
});

check("a beginner's entry parses without a certificate to copy", () => {
  /*
   * Reported 2026-09-04: the form asked "when was your current grade granted?"
   * of somebody who holds no grade, as a required field, and the schema refused
   * a blank. There is no certificate, no date on one and nowhere it was
   * granted — so both are optional now, and the rule that needs them is
   * `checkShinsaEligibility`, which knows which grades carry a waiting period.
   */
  const { rankDate, rankLocation, ...withoutCertificate } = ANSWERS;
  void rankDate;
  void rankLocation;

  const beginner = participantSchema.safeParse(
    person({
      rank: { grade: "none" },
      shinsa: { ...withoutCertificate, testingFor: "2-kyu" },
    })
  );
  assert.equal(
    beginner.success,
    true,
    beginner.success ? "" : JSON.stringify(beginner.error.issues[0])
  );
  assert.equal(beginner.data.shinsa.rankDate, undefined, "absent, never blank");
  assert.equal(beginner.data.shinsa.rankLocation, undefined);
});

// ── A claim is not a grant ──────────────────────────────────────────────────
//
// The public form has an exception box, and the boundary it
// used to hold structurally — *the schema has no such field* — now has to be
// held by what the field means instead. A candidate types "Sensei X of our federation
// said I could"; an organizer types a decision. The checks below are what stop
// those two collapsing into each other.

check("a registrant's exception needs a federation, not just a name", () => {
  // A name on its own is not a trace anybody can follow — there is more than
  // one Tanaka Sensei — so the public schema demands the pair. Refused rather
  // than dropped: silently discarding half of it would take the entry and lose
  // the reason it was taken.
  const halfNamed = participantSchema.safeParse(
    person({ shinsa: { ...ANSWERS, exception: { grantedBy: "K. Tanaka" } } })
  );
  assert.equal(halfNamed.success, false, "a name with no federation is refused");

  const named = participantSchema.safeParse(
    person({ shinsa: { ...ANSWERS, exception: { grantedBy: "K. Tanaka", federation: "Riverbend Kendo Federation" } } })
  );
  assert.equal(named.success, true, named.success ? "" : JSON.stringify(named.error.issues[0]));
  assert.equal(named.data.shinsa.exception.federation, "Riverbend Kendo Federation");
});

check("a registrant cannot smuggle an organizer's note in beside it", () => {
  // `note` is the desk's field — it is where the organizer's reasoning goes —
  // and a candidate writing their own would put words in an organizer's mouth
  // on the sheet handed to the panel.
  const posted = participantSchema.safeParse(
    person({
      shinsa: {
        ...ANSWERS,
        exception: { grantedBy: "K. Tanaka", federation: "Riverbend Kendo Federation", note: "Agreed by me" },
      },
    })
  );
  assert.equal(posted.success, true, "the rest of the entry is fine");
  assert.equal(posted.data.shinsa.exception.note, undefined, "the note never reaches the server");

  const desk = registrationDeskSchema.safeParse({
    ...person({
      shinsa: { ...ANSWERS, exception: { grantedBy: "K. Tanaka", note: "Agreed at the meeting" } },
    }),
    participation: "competing",
    waiver: undefined,
  });
  assert.equal(desk.success, true, desk.success ? "" : JSON.stringify(desk.error.issues[0]));
  assert.equal(desk.data.shinsa.exception.note, "Agreed at the meeting", "the desk keeps it");
});

check("an exception has to name somebody", () => {
  const desk = registrationDeskSchema.safeParse({
    ...person({ shinsa: { ...ANSWERS, exception: { grantedBy: "  " } } }),
    participation: "competing",
    waiver: undefined,
  });
  assert.equal(desk.success, false, "a blank name is not a record of a decision");
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed\n`);
  process.exit(1);
}
console.log(`verify-shinsa: ${passed} checks passed`);
