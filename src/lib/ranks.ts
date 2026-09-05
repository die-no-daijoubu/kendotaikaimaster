import {
  RANK_LABEL,
  RANK_VALUE,
  type Rank,
  type RankGrade,
  type RankValue,
  type ShogoTitle,
} from "@/types";

/**
 * The rank list, in the order it is offered.
 *
 * Pure — no React, no Firestore — so `npm run verify` can check it.
 *
 * **This is a list of pairs, not two independent dropdowns.** Grade and shogo
 * title are orthogonal in the *data* (`Rank` carries both, and a 6 Dan may or
 * may not be Renshi), but they are not independently choosable: shogo is
 * awarded on top of a grade and the ZNKR rules bind each title to a floor.
 * Renshi starts at 6 Dan, Kyoshi at 7, Hanshi at 8. Two free dropdowns let
 * somebody enter a Hanshi 3 Dan, which does not exist, and nothing downstream
 * would catch it.
 *
 * So the twenty entries below are the whole of the answer space, and the order
 * is the order they are shown: no rank, then kyu counting down toward 1 Kyu,
 * then dan counting up, with each title slotted in immediately after the plain
 * grade it decorates.
 *
 * Deliberately absent: **Renshi 8 Dan** and **Hanshi 7 Dan**. An 8 Dan holding
 * shogo holds Kyoshi or Hanshi, never Renshi, and Hanshi requires 8 Dan.
 * Adding them because a form "should be flexible" is how the printed program
 * ends up claiming a title nobody holds.
 */

export interface RankOption {
  /** Stable key for the picker and for form state. */
  id: string;
  grade: RankGrade;
  title?: ShogoTitle;
  /** "Kyoshi 7 Dan" — exactly what gets printed. */
  label: string;
}

/** Grades a shogo title can sit on, lowest first. */
const TITLE_FLOOR: Record<ShogoTitle, RankGrade[]> = {
  Renshi: ["6-dan", "7-dan"],
  Kyoshi: ["7-dan", "8-dan"],
  Hanshi: ["8-dan"],
};

function option(grade: RankGrade, title?: ShogoTitle): RankOption {
  return {
    id: title ? `${grade}:${title.toLowerCase()}` : grade,
    grade,
    ...(title ? { title } : {}),
    label: title ? `${title} ${RANK_LABEL[grade]}` : RANK_LABEL[grade],
  };
}

/**
 * `below-1-kyu` is absent on purpose.
 *
 * It is a legacy grade carried by 25 imported registrations, whose form
 * offered nothing between "none" and "1 kyu". Those people keep it and it
 * displays correctly everywhere; nobody can newly choose it, because every
 * form since asks for the actual grade. `rankOptionFor` is what lets the picker
 * still show it when it is somebody's current value.
 */
const KYU: RankGrade[] = ["6-kyu", "5-kyu", "4-kyu", "3-kyu", "2-kyu", "1-kyu"];
const DAN: RankGrade[] = [
  "1-dan",
  "2-dan",
  "3-dan",
  "4-dan",
  "5-dan",
  "6-dan",
  "7-dan",
  "8-dan",
];

export const RANK_OPTIONS: RankOption[] = [
  option("none"),
  ...KYU.map((grade) => option(grade)),
  ...DAN.flatMap((grade) => [
    option(grade),
    // Titles follow the grade they decorate, in award order: Renshi, then
    // Kyoshi, then Hanshi.
    ...(["Renshi", "Kyoshi", "Hanshi"] as ShogoTitle[])
      .filter((title) => TITLE_FLOOR[title].includes(grade))
      .map((title) => option(grade, title)),
  ]),
];

const BY_ID = new Map(RANK_OPTIONS.map((o) => [o.id, o]));

export function rankOptionId(rank: Rank | undefined): string {
  if (!rank) return "none";
  return rank.title ? `${rank.grade}:${rank.title.toLowerCase()}` : rank.grade;
}

export function rankFromOptionId(id: string): Rank {
  const found = BY_ID.get(id);
  if (found) {
    return found.title ? { grade: found.grade, title: found.title } : { grade: found.grade };
  }
  // A grade that is real but not offered — `below-1-kyu` — still round-trips.
  // Only a genuinely unknown id falls back, and it falls back to "no rank"
  // because that is wrong in a way somebody notices; silently inventing a
  // grade is not.
  if (id in RANK_VALUE) return { grade: id as RankGrade };
  return { grade: "none" };
}

/**
 * The option representing a rank, inventing one for grades the list does not
 * offer.
 *
 * This is what stops opening an imported registration and saving it from quietly
 * turning a "Below 1 Kyu" competitor into an unranked one: the picker shows
 * their real grade, and leaving it alone leaves it alone.
 */
export function rankOptionFor(rank: Rank | undefined): RankOption {
  const id = rankOptionId(rank);
  const known = BY_ID.get(id);
  if (known) return known;
  return {
    id,
    grade: rank?.grade ?? "none",
    ...(rank?.title ? { title: rank.title } : {}),
    label: formatRank(rank),
  };
}

/** "Kyoshi 7 Dan". The one place a rank becomes text. */
export function formatRank(rank: Rank | undefined): string {
  if (!rank) return RANK_LABEL.none;
  const grade = RANK_LABEL[rank.grade] ?? rank.grade;
  return rank.title ? `${rank.title} ${grade}` : grade;
}

/**
 * Grades whose printed form is shorter than their spoken one.
 *
 * Only one so far: the program writes `< 1 Kyu` where the app says "Below 1
 * Kyu". The long form stays everywhere a person is *choosing* their grade —
 * "<" is a symbol to decode, and a registration form is the worst place to
 * make somebody decode one — and the short form is for a printed sheet, where
 * the column is narrow and the reader is scanning rather than answering.
 */
const PRINTED_GRADE: Partial<Record<RankGrade, string>> = {
  "below-1-kyu": "< 1 Kyu",
};

/**
 * A shogo title, as the program abbreviates it: `R 6 Dan`, `K 7 Dan`.
 *
 * The rank column on a printed sheet is one of three on a page split into
 * thirds, and "Kyoshi" spelled out is most of it. The initial is unambiguous —
 * there are three titles and they start with three different letters — and the
 * app's own screens still say the whole word.
 */
const PRINTED_TITLE: Record<ShogoTitle, string> = {
  Renshi: "R",
  Kyoshi: "K",
  Hanshi: "H",
};

/** "K 7 Dan", "< 1 Kyu". `formatRank` as the program prints it. */
export function printRankLabel(rank: Rank | undefined): string {
  if (!rank) return "";
  const grade = PRINTED_GRADE[rank.grade] ?? RANK_LABEL[rank.grade] ?? rank.grade;
  return rank.title ? `${PRINTED_TITLE[rank.title] ?? rank.title} ${grade}` : grade;
}

/**
 * "R 6", "K 7", "6" — a dan grade with the word dropped.
 *
 * For a column that is read down rather than across: the shinpan board puts
 * four courts side by side on one screen, and "Renshi 6 Dan" spelled out is
 * wider than the name it sits beside. Everybody on that board is 3 Dan or
 * above, so the unit carries no information — every number is a dan.
 *
 * A kyu grade keeps its unit, because there the number alone would read as a
 * dan and mean the opposite of what it says. Nobody below 1 Dan can referee
 * (`SHINPAN_FLOOR_RANK_VALUE`), so that branch is a guard rather than a case.
 */
export function tightRankLabel(rank: Rank | undefined): string {
  if (!rank) return "";
  const dan = /^(\d)-dan$/.exec(rank.grade);
  const grade = dan ? dan[1] : (PRINTED_GRADE[rank.grade] ?? RANK_LABEL[rank.grade] ?? rank.grade);
  return rank.title ? `${PRINTED_TITLE[rank.title] ?? rank.title} ${grade}` : grade;
}

/**
 * How a shogo title ranks against no title at the same grade.
 *
 * **Corrected by the organizer, 2026-08-14.** `sortShinpan` used to say that
 * shogo lifts nobody — that a Kyoshi 7 Dan and a plain 7 Dan are the same
 * grade — and that is not how the list is read: a Renshi 6 Dan comes before a
 * 6 Dan. Grade still decides first; the title breaks the tie.
 */
export const TITLE_VALUE: Record<string, number> = { Hanshi: 3, Kyoshi: 2, Renshi: 1 };

/** A rank's tie-breaker within its grade. 0 for somebody with no title. */
export function titleValue(rank: Rank | undefined): number {
  return rank?.title ? (TITLE_VALUE[rank.title] ?? 0) : 0;
}

/**
 * Whether a title is legal on a grade.
 *
 * Used by the schema rather than by the picker — the picker cannot offer an
 * illegal pair, but a Server Function is a public endpoint and takes whatever
 * it is sent.
 */
export function isValidRank(rank: Rank): boolean {
  if (!(rank.grade in RANK_VALUE)) return false;
  if (!rank.title) return true;
  return TITLE_FLOOR[rank.title]?.includes(rank.grade) ?? false;
}

/**
 * Grades only, for eligibility bounds.
 *
 * Division limits are expressed in `RankValue`, which has no room for a title —
 * and should not: "4 Dan and above" includes every Kyoshi and Hanshi in the
 * room. Offering shogo here would suggest a division could exclude them.
 */
export const GRADE_OPTIONS: { value: RankValue; label: string }[] = (
  ["none", ...KYU, ...DAN] as RankGrade[]
).map((grade) => ({ value: RANK_VALUE[grade], label: RANK_LABEL[grade] }));

/**
 * "4 Dan" from an ordinal. For anywhere a stored `RankValue` has to be shown —
 * a bracket entrant carries the number, not the grade name.
 */
export function gradeLabelFor(value: RankValue): string {
  const grade = (Object.keys(RANK_VALUE) as RankGrade[]).find((g) => RANK_VALUE[g] === value);
  return grade ? RANK_LABEL[grade] : "";
}

/** Every grade including the legacy one, for anything that has to display data. */
export const ALL_GRADES = Object.keys(RANK_VALUE) as RankGrade[];
