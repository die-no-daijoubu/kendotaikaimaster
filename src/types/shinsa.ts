/**
 * The promotion examination: what an event examines, and what a candidate
 * answers.
 *
 * The rules that *use* these are in `lib/shinsa.ts`, which is where the
 * waiting-period arithmetic, the grace period and the shipped sample table
 * live. Only the vocabulary is here, for the reason everything in `types/` is
 * here: the settings document and the registration document both carry one of
 * these shapes, and a type they share cannot live inside either.
 *
 * The whole design is `docs/DESIGN-SHINSA.md`, including the two things it
 * deliberately leaves out — pass/fail, and the menjo certificate fee. The app
 * collects candidates, prints the panel's list and takes the fee. The
 * federation keeps the grading record.
 */

import type { DateString } from "./primitives";
import type { RankGrade } from "./ranks";

/** What one grade asks of a candidate before they may test for it. */
export interface ShinsaGradeRule {
  /** The grade being tested *for*. */
  grade: RankGrade;
  /**
   * Calendar months since the current grade was granted.
   *
   * Months, because that is how every published table states it — "3 months
   * after 1 Kyu", "2 years after 2 Dan". Ninety days is a different rule and a
   * wrong one: it makes a grade awarded in December wait longer than one
   * awarded in July. `lib/dates.ts`'s `addMonths` measures it as written.
   */
  waitMonths: number;
  /** Minimum age on the day of the exam. Absent where the table sets none. */
  minAge?: number;
}

/**
 * One event's examination rules.
 *
 * **Configuration, not law.** Federations publish different tables and revise
 * them, and the grades above 4 Dan are normally examined by the national body
 * rather than at a local event — so no table is complete and none is
 * universal. The seed ships the common shape as a starting point.
 */
export interface ShinsaRules {
  /** The grades this event examines. A grade absent from it is not offered. */
  grades: ShinsaGradeRule[];
  /**
   * Days short of a waiting period that are accepted without comment.
   *
   * Absent reads as fourteen. The reason is transcription rather than
   * leniency: a rank date is copied off a certificate by whoever fills the
   * form in, and off-by-a-fortnight is what that produces. A candidate inside
   * this is **not** an exception, and nothing about them is recorded as one.
   */
  graceDays?: number;
}

/**
 * A departure from the rules, and who is answerable for it.
 *
 * `grantedBy` is a name and is required, which is the whole point of the field
 * existing. An exception with nobody attached is not an exception; it is
 * somebody bypassing a rule and leaving no trace, and the trace is what makes
 * the rule enforceable at all.
 */
export interface ShinsaException {
  grantedBy: string;
  /**
   * The federation that sensei grades under, or a dojo's name.
   *
   * A name on its own is not a trace anybody can follow: kendo has more than
   * one Tanaka Sensei and an organizer checking a claim needs to know which
   * body to ask. Required of a candidate declaring one, optional for an
   * organizer recording their own decision, who already knows who they meant.
   */
  federation?: string;
  note?: string;
  /**
   * **The candidate said so; nobody has checked.**
   *
   * Set on an exception typed into the public registration form, and never on
   * one an organizer recorded at the desk. The two look alike in the data and
   * are completely different facts: one is a decision somebody made, the other
   * is a claim about a decision somebody else made.
   *
   * Collapsing them would put an organizer's name against an approval they
   * never gave, on a list they print and hand to the examiners. So the panel's
   * list, the desk and the audit entry all say which kind it is.
   */
  selfDeclared?: boolean;
}

/**
 * A candidate's answers, as stored on their registration.
 *
 * **Short on purpose.** `sex`, `dateOfBirth` and the rank held now are already
 * on the registration — `gender`, `dateOfBirth`, `rank` — and a second copy of
 * a fact is a copy that can disagree with the first. Only what is genuinely
 * new to the exam is here.
 */
export interface ShinsaEntry {
  /**
   * Their number with the governing body — an AUSKF ID here; see
   * `LABELS.federationId` for why the name in the code is the general one.
   *
   * **Required**, and it did not start that way. It was optional because a
   * candidate might not know it, which turned out to be the wrong
   * way round: the federation records the grading against this number, so a
   * candidate without one is a candidate whose pass cannot be filed. Asking
   * for it at registration is a minute; chasing it afterwards is a week.
   *
   * Entries written before that date may not carry one, so anything reading a
   * stored registration still has to cope with its absence.
   */
  federationId: string;
  /**
   * When the grade they hold now was granted, off the certificate.
   *
   * **Optional, because a beginner has no such date.** Somebody sitting their
   * first kyu grading holds no grade, so there is no certificate, nowhere it
   * was granted and no waiting period measured from it — asking produced a
   * required field with no truthful answer. The rule that needs it still
   * insists: `checkShinsaEligibility` refuses a candidate with no rank date
   * whenever the grade they are testing for has a waiting period, which is
   * every dan grade and no kyu grade.
   */
  rankDate?: DateString;
  /** Where it was granted. Free text — "Spring Shinsa, Chicago". */
  rankLocation?: string;
  /** The grade being examined for. */
  testingFor: RankGrade;
  /** A retest of the kata half only, the rest having been passed already. */
  kataOnly: boolean;
  /** A member of the hosting federation. Decides the non-member surcharge. */
  federationMember: boolean;
  /**
   * Only ever present on a candidate the rules would otherwise refuse.
   *
   * Not recorded for a candidate inside the grace period — they have not
   * departed from anything — and never written for one who simply satisfies
   * the rule, which would put a name against a decision nobody made.
   */
  exception?: ShinsaException;
}
