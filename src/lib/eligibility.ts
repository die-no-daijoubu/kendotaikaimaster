import { ageOn } from "@/lib/shinsa";
import { RANK_VALUE } from "@/types";
import type { AgeAnswer, Division, DivisionKind, Gender, Rank } from "@/types";

/**
 * Which divisions a participant may enter.
 *
 * Pure. The registration form, the admin's manual-entry screen and any later
 * validation all call this, so a competitor cannot be offered a division that
 * an organizer's screen would refuse.
 *
 * The governing principle is that **hiding a division someone is entitled to
 * enter is worse than showing one they will discuss with an organizer.** The
 * A paper form lists all thirteen and relies on the reader; filtering is an
 * improvement only if it never over-filters. So every rule below fails open:
 * missing information admits, ambiguity admits, and only a definite conflict
 * excludes.
 */

export interface EligibilityResult {
  division: Division;
  eligible: boolean;
  /** Why not, in words a competitor can act on. Empty when eligible. */
  reasons: string[];
  /**
   * True when the answer depends on something we did not ask. Such divisions
   * are still offered — an organizer sorts it out at check-in.
   */
  uncertain: boolean;
}

export interface Participant {
  age?: AgeAnswer;
  rank?: Rank;
  gender?: Gender;
}

function rankValue(rank?: Rank): number | null {
  if (!rank) return null;
  const value = RANK_VALUE[rank.grade];
  return typeof value === "number" ? value : null;
}

/**
 * Do two inclusive ranges overlap? Used rather than containment because an
 * adult who answered "45+ years old" has an open-ended range that no bounded
 * division would ever contain, yet Women's Senior is exactly who they are.
 */
function rangesOverlap(
  aMin: number,
  aMax: number | undefined,
  bMin: number | undefined,
  bMax: number | undefined
): boolean {
  const lowA = aMin;
  const highA = aMax ?? Number.POSITIVE_INFINITY;
  const lowB = bMin ?? Number.NEGATIVE_INFINITY;
  const highB = bMax ?? Number.POSITIVE_INFINITY;
  return lowA <= highB && lowB <= highA;
}

export function checkEligibility(division: Division, p: Participant): EligibilityResult {
  const reasons: string[] = [];
  let uncertain = false;
  const e = division.eligibility;

  // ── Age ───────────────────────────────────────────────────────────────────
  if (e.ageMin != null || e.ageMax != null) {
    if (!p.age) {
      uncertain = true;
    } else if (!rangesOverlap(p.age.minYears, p.age.maxYears, e.ageMin, e.ageMax)) {
      const band =
        e.ageMin != null && e.ageMax != null
          ? `${e.ageMin}–${e.ageMax}`
          : e.ageMin != null
            ? `${e.ageMin} and over`
            : `${e.ageMax} and under`;
      reasons.push(`This division is for ages ${band}.`);
    } else if (p.age.maxYears == null || p.age.minYears !== p.age.maxYears) {
      // The participant gave a band that only partly overlaps — say, "18–45"
      // against a division for 13–15. Overlap is enough to offer it, but not
      // enough to be sure.
      const fullyInside =
        (e.ageMin == null || p.age.minYears >= e.ageMin) &&
        (e.ageMax == null || (p.age.maxYears != null && p.age.maxYears <= e.ageMax));
      if (!fullyInside) uncertain = true;
    }
  }

  // ── Rank ──────────────────────────────────────────────────────────────────
  if (e.rankMin != null || e.rankMax != null) {
    const value = rankValue(p.rank);
    if (value == null) {
      uncertain = true;
    } else {
      if (e.rankMin != null && value < e.rankMin) {
        reasons.push("Your rank is below this division.");
      }
      if (e.rankMax != null && value > e.rankMax) {
        reasons.push("Your rank is above this division.");
      }
    }
  }

  // ── Gender ────────────────────────────────────────────────────────────────
  //
  // Never a hard exclusion for anyone who did not answer "man" or "woman".
  // The form offers nonbinary, prefer-not-to-say and other, and across 201
  // submissions not
  // one of 201 people answered the question at all. Filtering a gendered
  // division away from those participants would silently remove the only
  // divisions they can enter.
  if (e.gender?.length && !e.gender.includes("open")) {
    const wants = new Set(e.gender);
    if (p.gender === "man" && !wants.has("M")) {
      reasons.push("This division is for women.");
    } else if (p.gender === "woman" && !wants.has("W")) {
      reasons.push("This division is for men.");
    } else if (p.gender !== "man" && p.gender !== "woman") {
      uncertain = true;
    }
  }

  return { division, eligible: reasons.length === 0, reasons, uncertain };
}

/** Every division of a kind, annotated. Ineligible ones are kept, not dropped. */
export function evaluateDivisions(
  divisions: Division[],
  p: Participant,
  kind: DivisionKind
): EligibilityResult[] {
  return divisions
    .filter((d) => d.kind === kind && d.status === "active")
    .map((d) => checkEligibility(d, p));
}

/** Just the ones a participant may enter. */
export function eligibleDivisions(
  divisions: Division[],
  p: Participant,
  kind: DivisionKind
): Division[] {
  return evaluateDivisions(divisions, p, kind)
    .filter((r) => r.eligible)
    .map((r) => r.division);
}

/**
 * Youth pricing threshold. True only when we can be *sure* the participant is
 * at or under the cutoff — an open-ended or straddling band pays the adult
 * rate, because quietly undercharging is a reconciliation problem on the day
 * and overcharging by mistake is a refund an organizer can see.
 */
export function qualifiesForYouthPrice(age: AgeAnswer | undefined, youthMaxAge: number): boolean {
  if (!age) return false;
  return age.maxYears != null && age.maxYears <= youthMaxAge;
}

/** Under 18 on the cutoff date, as far as we can tell. Drives the guardian block. */
export function isMinor(age: AgeAnswer | undefined): boolean {
  if (!age) return false;
  return age.maxYears != null && age.maxYears < 18;
}

/**
 * Does a stated date of birth agree with the age that was answered?
 *
 * `null` when it does, or when there is nothing to compare — a competitor who
 * gave no date of birth is not contradicting anything, and neither is one whose
 * age question has not been answered yet. A sentence when it does not.
 *
 * **Both answers exist, so they can disagree, and the disagreement is always
 * somebody's mistake.** The age question drives divisions, youth pricing and
 * whether a guardian must sign; the date of birth goes on the examiners' list
 * and the certificate. A candidate who picks 34 from the age list and then
 * types a 1974 birthday has mistyped one of them, and every screen downstream
 * will quietly believe a different one. Refusing at the form is the only place
 * the two are in front of the same person.
 *
 * Measured on the event's own `ageCutoffDate`, which is what the age question
 * asks "as of" — comparing against today would refuse everybody with a birthday
 * between now and the event.
 *
 * Pure string arithmetic via `ageOn`, so there is one implementation of "have
 * they had their birthday yet" rather than two that differ for December.
 *
 * **The sentence is a noun phrase — what is needed, not what is wrong.** Four
 * callers put it in four frames ("still needs …", "Alice Smith needs …"), and a
 * phrase that completes all of them is the only one that does not read as a
 * translation in three of them.
 */
export function ageMismatch(
  age: AgeAnswer | undefined,
  dateOfBirth: string | undefined,
  cutoff: string
): string | null {
  if (!age || !dateOfBirth) return null;

  const years = ageOn(dateOfBirth, cutoff);
  // Not a date this can read. `DATE` in the schemas refuses that separately,
  // and a second complaint about it here would be noise.
  if (years == null) return null;

  if (years >= age.minYears && (age.maxYears == null || years <= age.maxYears)) return null;

  return (
    `a date of birth that matches the age answered — ${dateOfBirth} is ` +
    `${years} on ${cutoff}, not ${age.label}`
  );
}
