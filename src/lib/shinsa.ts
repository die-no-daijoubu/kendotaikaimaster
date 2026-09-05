import { LABELS } from "@/lib/branding";
import { addMonths, daysBetween } from "@/lib/dates";
import {
  RANK_LABEL,
  RANK_VALUE,
  type DateString,
  type RankGrade,
  type ShinsaEntry,
  type ShinsaException,
  type ShinsaGradeRule,
  type ShinsaRules,
} from "@/types";

/**
 * Who may sit the promotion exam, and what it costs them to be a fortnight
 * short.
 *
 * The whole of decision 2 in `docs/DESIGN-SHINSA.md`, and the part of shinsa
 * that must not be wrong: it decides whether somebody's entry is taken. Pure —
 * no React, no Firestore, no `Date` — and checked by `npm run verify:shinsa`.
 *
 * **The table is configuration, not law.** Federations publish different
 * waiting periods, they revise them, and the grades above 4 Dan are normally
 * examined by AUSKF rather than at a local event, so no table covers them.
 * `SAMPLE_WAITING_PERIODS` below is the *sample* the seed ships; every function
 * here takes the rules as an argument and has no opinion about their contents.
 * Compiling one federation's numbers in would make the app wrong everywhere
 * else and unfixable without a deploy.
 *
 * What is deliberately **not** here: pass, fail and menjo. The app collects
 * candidates, prints the panel's list and takes the fee. A grading record is a
 * different kind of document — it is the basis of somebody's rank, it is
 * corrected by examiners rather than by an organizer, and the federation
 * already runs that system.
 */

/** Fourteen days. See `ShinsaRules.graceDays` for why it is not zero. */
export const SHINSA_GRACE_DAYS = 14;

/**
 * A published federation table, as the shipped sample.
 *
 * The common shape across US regional federations: no wait and no age floor for the kyu
 * grades, three months and 13 years old for 1 Dan, then one, two and three
 * years for 2, 3 and 4 Dan. 5 Dan and above are absent because a local event
 * examine them — AUSKF does — and a table that invented a number for them would
 * be a claim nobody published.
 *
 * Every deployment edits this on the event's own settings. It is
 * a starting point, not the rule.
 */
export const SAMPLE_WAITING_PERIODS: ShinsaGradeRule[] = [
  { grade: "6-kyu", waitMonths: 0 },
  { grade: "5-kyu", waitMonths: 0 },
  { grade: "4-kyu", waitMonths: 0 },
  { grade: "3-kyu", waitMonths: 0 },
  { grade: "2-kyu", waitMonths: 0 },
  { grade: "1-kyu", waitMonths: 0 },
  { grade: "1-dan", waitMonths: 3, minAge: 13 },
  { grade: "2-dan", waitMonths: 12 },
  { grade: "3-dan", waitMonths: 24 },
  { grade: "4-dan", waitMonths: 36 },
];

/** The shipped sample, whole. What `npm run seed` writes for a new event. */
export const SHINSA_RULES_SAMPLE: ShinsaRules = {
  grades: SAMPLE_WAITING_PERIODS,
  graceDays: SHINSA_GRACE_DAYS,
};

/**
 * The grades this event examines, in the order a form should offer them.
 *
 * Read off the rules rather than off `RankGrade`, which is the whole point of
 * the table being configuration: an event that does not examine 4 Dan does not
 * offer it, and one that does examine 5 Dan offers it the moment somebody adds
 * the row. Sorted by the ordinal scale so kyu grades come before dan ones and
 * the list reads the way a person climbs it.
 */
export function testableGrades(rules: ShinsaRules): RankGrade[] {
  return [...rules.grades]
    .map((rule) => rule.grade)
    .sort((a, b) => RANK_VALUE[a] - RANK_VALUE[b]);
}

/**
 * Every grade somebody can be examined *for*, lowest first.
 *
 * `none` and `below-1-kyu` are absent, and neither is an oversight. They are
 * grades a person **holds**, not grades anybody sits an exam to reach — "No
 * rank" is where you start and `below-1-kyu` is an import artefact that
 * means "some kyu, we do not know which". Offering either as a target would be
 * offering a demotion.
 */
const EXAMINABLE_GRADES: RankGrade[] = (
  Object.keys(RANK_VALUE) as RankGrade[]
)
  .filter((g) => g !== "none" && g !== "below-1-kyu")
  .sort((a, b) => RANK_VALUE[a] - RANK_VALUE[b]);

/**
 * As high as anyone may test from the kyu grades, however low they start.
 *
 * 2 Kyu, and this is the federation's rule rather than a convenience: a
 * beginner with no rank at all may sit for any kyu grade up to 2 Kyu at one
 * exam, and 1 Kyu is reachable only from 2 Kyu. Above it every promotion is
 * exactly one grade at a time.
 */
export const KYU_CEILING: RankGrade = "2-kyu";

/**
 * The grades a holder of `currentRank` may test for, lowest first.
 *
 * **Two rules, and the join between them is the whole thing.**
 *
 *   - **At or below 2 Kyu**, a candidate may reach for any kyu grade above
 *     what they hold, up to and including 2 Kyu. Somebody with no rank may sit
 *     for 6 Kyu or for 2 Kyu; a 5 Kyu may sit for 4, 3 or 2. The kyu grades are
 *     a dojo's own business and a candidate who has been training two years
 *     without ever being formally graded should not have to sit four exams to
 *     catch up.
 *   - **From 2 Kyu upward** it is exactly the next grade and nothing else. 2
 *     Kyu tests for 1 Kyu, 1 Kyu for 1 Dan, 1 Dan for 2 Dan, and so on. Dan
 *     grades are not skipped.
 *
 * Pure, and the **only** definition of the ladder. `checkShinsaEligibility`
 * enforces it and the registration form draws its picker from it, so the list
 * somebody is offered and the list the server accepts cannot drift apart.
 *
 * An 8 Dan gets an empty list, which is the right answer: there is nothing
 * above it.
 */
export function candidateGrades(currentRank: RankGrade): RankGrade[] {
  const held = RANK_VALUE[currentRank] ?? RANK_VALUE.none;
  const above = EXAMINABLE_GRADES.filter((g) => RANK_VALUE[g] > held);

  return held < RANK_VALUE[KYU_CEILING]
    ? above.filter((g) => RANK_VALUE[g] <= RANK_VALUE[KYU_CEILING])
    : above.slice(0, 1);
}

/**
 * What this candidate may actually pick: the ladder, narrowed to the grades
 * this event examines.
 *
 * Both halves matter and they fail in different directions. The ladder alone
 * would offer 3 Dan at an event that stops at 2 Dan; the event's table alone
 * offers a 1 Kyu the 4 Dan exam. Empty means this event has nothing for them,
 * which is a sentence worth saying rather than an empty picker.
 */
export function offerableGrades(rules: ShinsaRules, currentRank: RankGrade): RankGrade[] {
  const examined = new Set(testableGrades(rules));
  return candidateGrades(currentRank).filter((g) => examined.has(g));
}

/** The rule for one grade, or `undefined` where this event does not examine it. */
export function ruleFor(rules: ShinsaRules, grade: RankGrade): ShinsaGradeRule | undefined {
  return rules.grades.find((rule) => rule.grade === grade);
}

export interface ShinsaCandidate {
  /** The grade held now. */
  currentRank: RankGrade;
  /** When it was granted, off the certificate. */
  rankDate?: DateString;
  /** The grade being tested for. */
  testingFor: RankGrade;
  /** Needed only where the grade has an age floor. */
  dateOfBirth?: DateString;
  /**
   * Who granted the exception, when one has been recorded.
   *
   * A name, never a boolean. An exception with nobody attached is not an
   * exception; it is somebody bypassing a rule and leaving no trace, and the
   * whole reason this is enforced rather than advisory is so that the trace
   * exists.
   */
  exceptionGrantedBy?: string;
}

export type ShinsaVerdict =
  /** Take the entry. Nothing to say. */
  | { ok: true; state: "clear" }
  /** Take it. Short, but inside the grace period, so it is not an exception. */
  | { ok: true; state: "within-grace"; shortByDays: number; note: string }
  /** Take it, because somebody named said so. */
  | { ok: true; state: "exception"; grantedBy: string; because: string }
  /** Refuse it. `because` is the sentence to show the candidate. */
  | { ok: false; state: "refused"; because: string; shortByDays?: number };

/**
 * Whether this candidate may sit for this grade at an exam on this date.
 *
 * Four answers, not two, and the middle two are the design:
 *
 *   - **Clear.** The waiting period has passed and any age floor is met.
 *   - **Within grace.** Short by `graceDays` or fewer. Accepted with no
 *     exception recorded and nothing for an organizer to do — see
 *     `ShinsaRules.graceDays`.
 *   - **Exception.** Short by more than that, and somebody named has said yes.
 *     The name is carried back out in the verdict so whatever records it
 *     records *who*.
 *   - **Refused**, with the sentence explaining it.
 *
 * An age floor is **never** waived by the grace period: a fortnight is a
 * transcription artefact on a certificate date, and a birthday is not. It can
 * still be excepted by a name, because that is a person deciding.
 *
 * Missing answers refuse rather than pass. A candidate with no rank date has
 * not answered the question the waiting period is measured from, and treating
 * silence as compliance is how a rule stops being one.
 */
export function checkShinsaEligibility(
  candidate: ShinsaCandidate,
  rules: ShinsaRules,
  examDate: DateString
): ShinsaVerdict {
  const exception = candidate.exceptionGrantedBy?.trim();
  const granted = (because: string): ShinsaVerdict =>
    exception
      ? { ok: true, state: "exception", grantedBy: exception, because }
      : { ok: false, state: "refused", because };

  const rule = ruleFor(rules, candidate.testingFor);
  if (!rule) {
    return granted(
      `This event does not examine ${RANK_LABEL[candidate.testingFor]}. Grades above the ones listed are normally examined by the federation rather than at an event.`
    );
  }

  // Testing for something at or below what is already held is not a promotion.
  // Checked before the dates, because "you already hold 3 Dan" is the useful
  // sentence and "your rank date is missing" is not.
  if (RANK_VALUE[candidate.testingFor] <= RANK_VALUE[candidate.currentRank]) {
    return granted(
      `${RANK_LABEL[candidate.currentRank]} is already held, so ${RANK_LABEL[candidate.testingFor]} is not a promotion.`
    );
  }

  /*
   * Above it, but further above it than one step.
   *
   * `candidateGrades` is the ladder and this is the only place it is enforced.
   * It is a separate refusal from the one above because the sentence is
   * different: "you already hold that" and "you cannot skip 1 Dan" are two
   * mistakes, and telling somebody the wrong one is how a form gets abandoned.
   * Still exceptable by a name, like everything else here — an examiner who
   * decides a candidate may double-grade is a person deciding.
   */
  const ladder = candidateGrades(candidate.currentRank);
  if (!ladder.includes(candidate.testingFor)) {
    const next = ladder[ladder.length - 1];
    return granted(
      next
        ? `From ${RANK_LABEL[candidate.currentRank]} the highest grade that may be tested for is ${RANK_LABEL[next]}, not ${RANK_LABEL[candidate.testingFor]}.`
        : `${RANK_LABEL[candidate.currentRank]} is the top grade — there is nothing above it to test for.`
    );
  }

  // The age floor. Before the waiting period, because it is the one the grace
  // period does not touch and the one a candidate can do nothing about.
  if (rule.minAge != null) {
    const age = ageOn(candidate.dateOfBirth, examDate);
    if (age == null) {
      return granted(
        `${RANK_LABEL[rule.grade]} has a minimum age of ${rule.minAge}, and no date of birth has been given.`
      );
    }
    if (age < rule.minAge) {
      return granted(
        `${RANK_LABEL[rule.grade]} is examined from age ${rule.minAge}, and this candidate is ${age} on the day.`
      );
    }
  }

  if (rule.waitMonths <= 0) return { ok: true, state: "clear" };

  if (!candidate.rankDate) {
    return granted(
      `${RANK_LABEL[rule.grade]} may be tested ${describeWait(rule.waitMonths)} after ${RANK_LABEL[candidate.currentRank]}, and no date has been given for the current grade.`
    );
  }

  const eligibleFrom = addMonths(candidate.rankDate, rule.waitMonths);
  if (!eligibleFrom) {
    return granted(`"${candidate.rankDate}" is not a date.`);
  }
  if (examDate >= eligibleFrom) return { ok: true, state: "clear" };

  const shortByDays = daysBetween(examDate, eligibleFrom) ?? 0;
  const grace = rules.graceDays ?? SHINSA_GRACE_DAYS;

  if (shortByDays <= grace) {
    return {
      ok: true,
      state: "within-grace",
      shortByDays,
      note: `${shortByDays} day${shortByDays === 1 ? "" : "s"} short of ${describeWait(rule.waitMonths)}, which is inside the ${grace}-day allowance for a transcribed certificate date.`,
    };
  }

  /*
   * An organizer's own wording. "Based on the entry date" rather
   * than "this candidate is eligible from", because the sentence is read by the
   * candidate on the registration form far more often than by an organizer at
   * the desk — and it should name the thing they can go and check.
   */
  const because = `${RANK_LABEL[rule.grade]} may only be tested ${describeWait(rule.waitMonths)} after ${RANK_LABEL[candidate.currentRank]}. Based on the entry date, eligibility for ${RANK_LABEL[rule.grade]} begins ${eligibleFrom}, which is ${shortByDays} days after the exam.`;
  return exception
    ? { ok: true, state: "exception", grantedBy: exception, because }
    : { ok: false, state: "refused", because, shortByDays };
}

/** "3 months", "1 year", "2 years". What the published tables say. */
export function describeWait(months: number): string {
  if (months <= 0) return "immediately";
  if (months % 12 === 0) {
    const years = months / 12;
    return `${years} year${years === 1 ? "" : "s"}`;
  }
  return `${months} month${months === 1 ? "" : "s"}`;
}

/**
 * Whole years old on a given date. Pure string arithmetic, no `Date`.
 *
 * Exported because the panel's list prints an age beside the date of birth and
 * a second implementation of "have they had their birthday yet" is exactly the
 * kind of thing that ends up off by one for everybody born in December.
 */
export function ageOn(dateOfBirth: DateString | undefined, on: DateString): number | null {
  if (!dateOfBirth) return null;
  const born = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth);
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(on);
  if (!born || !day) return null;

  let years = Number(day[1]) - Number(born[1]);
  // Not yet had this year's birthday: compare the month-day parts as strings,
  // which are zero-padded and therefore ordered.
  if (`${day[2]}-${day[3]}` < `${born[2]}-${born[3]}`) years -= 1;
  return years;
}

// ─────────────────────────────────────────────────────────────────────────────
// The day, and the one place an entry is admitted
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The day the exam runs on.
 *
 * Either a day that *is* the exam or one that carries it alongside — the two
 * are not alternatives, and both mean "the exam happens here". Where a weekend
 * somehow has both, the earliest wins, because that is the one the waiting
 * period is measured to and the earlier date is the stricter answer.
 *
 * `undefined` means this event runs no exam, whatever its rules say.
 */
export function shinsaDayFor<T extends { date: DateString; kind: string; hasShinsa?: boolean }>(
  days: readonly T[]
): T | undefined {
  return [...days]
    .filter((d) => d.kind === "shinsa" || d.hasShinsa)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}

/**
 * What this event offers, or `undefined` where it examines nothing.
 *
 * One answer to "is there an exam, on which day, for which grades, and what
 * does the rule say" — read by the registration form, by the desk and by the
 * printed list, so none of them re-derives it and they cannot disagree about
 * whether the exam exists.
 *
 * `requirements` is the rule **in words**, keyed by grade, so a form can print
 * it beside the field it is measured from. That is deliberately all a browser
 * gets: the rule itself is applied on the server, and a second implementation
 * in the client would be a second answer to the one question that decides
 * whether an entry is taken.
 */
export interface ShinsaOffer<Day> {
  day: Day;
  grades: RankGrade[];
  requirements: Record<string, string>;
  rules: ShinsaRules;
}

export function shinsaOffer<
  Day extends { id: string; date: DateString; kind: string; hasShinsa?: boolean; label: string },
>(settings: {
  shinsa?: ShinsaRules;
  days: readonly Day[];
}): ShinsaOffer<Day> | undefined {
  const day = shinsaDayFor(settings.days);
  if (!settings.shinsa || !day) return undefined;

  const requirements: Record<string, string> = {};
  for (const rule of settings.shinsa.grades) {
    const parts: string[] = [];
    if (rule.waitMonths > 0) parts.push(`${describeWait(rule.waitMonths)} at the current grade`);
    if (rule.minAge != null) parts.push(`from age ${rule.minAge}`);
    // A grade with neither is not silence — it is "nothing is asked", which is
    // a real answer and the one every kyu grade gives.
    requirements[rule.grade] = parts.length ? parts.join(", ") : "No waiting period.";
  }

  return { day, grades: testableGrades(settings.shinsa), requirements, rules: settings.shinsa };
}

/** What a candidate is asked, before an organizer's exception is added to it. */
export type ShinsaAnswers = Omit<ShinsaEntry, "exception">;

export interface ShinsaAdmission {
  /**
   * What to store, or absent where there is nothing to store.
   *
   * **The exception is on it only when the rules actually needed one.** A
   * candidate who satisfies the rules, and a candidate inside the grace
   * period, both come back without one — recording an exception for either
   * would put a name against a decision nobody made, and the whole reason the
   * field carries a name is so that it means something when it is there.
   */
  entry?: ShinsaEntry;
  /** Sentences to refuse the whole submission with. Empty means take it. */
  problems: string[];
  /**
   * What is worth writing down about an entry that was taken anyway — the
   * grace-period note, or the exception. For the audit entry and the
   * confirmation, never for a decision.
   */
  note?: string;
}

/**
 * Whether this entry is taken, and in exactly what form it is stored.
 *
 * **The chokepoint.** Every path that can create or change a registration goes
 * through here — the public form, the registrant's own edit, the organizer's
 * desk and the door — because the alternative is four screens each deciding
 * for themselves whether a candidate is eligible, and three of them being
 * right. The client sends answers; this draws the conclusion.
 *
 * Two things it refuses that `checkShinsaEligibility` knows nothing about:
 * an event that runs no exam, and a candidate who is not in the hall on the
 * day the exam runs. Both are about the event rather than about the rank, and
 * neither belongs in a rule that takes a table and a date.
 *
 * **Two ways an exception reaches this, and they are not the same fact.**
 * `input.exception` is an organizer recording a decision they made at the
 * desk. `answers.exception` is a candidate declaring one on the public form —
 * *"Sensei X of my federation said I could"* — which is a claim about somebody
 * else's decision and is stamped `selfDeclared` so nothing downstream can
 * mistake it for an approval. It replaced no check: before it the public form
 * simply had no field, so a candidate with genuine permission met a refusal
 * with nowhere to go and wrote to the organizers, who typed it in at the desk.
 * This records the claim at the point it is made.
 *
 * The organizer's wins where both are present. They are the one whose decision
 * it actually is.
 */
export function admitToShinsa(input: {
  answers?: ShinsaAnswers & { exception?: ShinsaException };
  /** From an organizer path. Outranks anything the candidate declared. */
  exception?: ShinsaException;
  rules?: ShinsaRules;
  days: readonly { id: string; date: DateString; kind: string; hasShinsa?: boolean; label: string }[];
  /** The days this person is attending. */
  dayIds: readonly string[];
  /** The grade they hold now, off the registration. */
  currentRank: RankGrade;
  /** Off the registration, and required of a candidate rather than of a competitor. */
  dateOfBirth?: DateString;
}): ShinsaAdmission {
  const { answers } = input;
  if (!answers) return { problems: [] };

  const day = shinsaDayFor(input.days);
  if (!input.rules || !day) {
    return { problems: [`There is no ${LABELS.shinsa} at this event.`] };
  }
  if (!input.rules.grades.length) {
    // Not the same as "off": an event with an empty table runs an exam and
    // examines nothing, which is a half-finished edit somebody has to see.
    return { problems: [`This event's ${LABELS.shinsa} has no grades set up yet.`] };
  }
  if (!input.dayIds.includes(day.id)) {
    return {
      problems: [
        `The ${LABELS.shinsa} is on ${day.label.split("—")[0].trim()}, which is not one of the days chosen.`,
      ],
    };
  }
  if (!input.dateOfBirth) {
    // Asked of a candidate and not of a competitor: it goes on the panel's list
    // and on the certificate. See `docs/DESIGN-SHINSA.md` on why it is
    // collected here rather than from everybody.
    return { problems: [`A date of birth is needed to sit the ${LABELS.shinsa}.`] };
  }

  /*
   * Whose exception is in play. The organizer's if there is one, otherwise the
   * candidate's own claim — marked as such, once, here, so no caller has to
   * remember to.
   */
  const claimed = answers.exception;
  const granted: ShinsaException | undefined = input.exception?.grantedBy?.trim()
    ? input.exception
    : claimed?.grantedBy?.trim()
      ? { ...claimed, selfDeclared: true }
      : undefined;

  const verdict = checkShinsaEligibility(
    {
      currentRank: input.currentRank,
      rankDate: answers.rankDate,
      testingFor: answers.testingFor,
      dateOfBirth: input.dateOfBirth,
      ...(granted?.grantedBy ? { exceptionGrantedBy: granted.grantedBy } : {}),
    },
    input.rules,
    day.date
  );

  if (!verdict.ok) return { problems: [verdict.because] };

  /*
   * The answers, minus the exception, plus the resolved one.
   *
   * `answers` now carries an `exception` of its own from the public form, and
   * spreading it straight onto the entry would store a candidate's claim
   * unstamped and store it even where the rules never needed one. Stripped and
   * re-added deliberately.
   */
  const { exception: _claimed, ...rest } = answers;
  void _claimed;

  const entry: ShinsaEntry = {
    ...rest,
    // Only where the rules needed it. A named exception recorded against a
    // candidate who was eligible anyway is a claim that somebody bent a rule
    // for them.
    ...(verdict.state === "exception" && granted ? { exception: granted } : {}),
  };

  return {
    entry,
    problems: [],
    ...(verdict.state === "within-grace"
      ? { note: verdict.note }
      : verdict.state === "exception"
        ? {
            note: granted?.selfDeclared
              ? `Exception declared by the candidate — ${verdict.grantedBy}` +
                `${granted.federation ? ` (${granted.federation})` : ""}, unverified: ${verdict.because}`
              : `Exception granted by ${verdict.grantedBy}: ${verdict.because}`,
          }
        : {}),
  };
}
