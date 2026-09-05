/**
 * Kendo grades, their ordering, and how they are written.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */

export type RankGrade =
  | "none"
  /**
   * Legacy. A paper form offering no kyu grade below 1 Kyu leaves 25 of that
   * year's registrations answered "< 1 kyu" and mean nothing more precise than
   * that. It is **not offered** for new entries — see `RANK_OPTIONS` — but it
   * has to keep existing, or an import would either invent a grade for
   * those people or silently record them as unranked.
   */
  | "below-1-kyu"
  | "6-kyu"
  | "5-kyu"
  | "4-kyu"
  | "3-kyu"
  | "2-kyu"
  | "1-kyu"
  | "1-dan"
  | "2-dan"
  | "3-dan"
  | "4-dan"
  | "5-dan"
  | "6-dan"
  | "7-dan"
  | "8-dan";

export type ShogoTitle = "Renshi" | "Kyoshi" | "Hanshi";

export interface Rank {
  grade: RankGrade;
  title?: ShogoTitle;
}

/**
 * Ordinal value for eligibility comparisons. Dan grades map to their own
 * number; kyu grades are negative, counting *up* toward 1 Kyu the way kyu
 * grades themselves count down. The gap at 0 is deliberate — this is an ordinal
 * scale, not something to do arithmetic on.
 *
 * **`1-kyu` is pinned at -1 and must stay there.** Division eligibility stores
 * these as numbers, not as grade names: `mens-kyu` is `rankMax: -1` in
 * Firestore. Renumbering the scale so that -1 meant something else would
 * silently change who may enter a division, and nothing would report it.
 *
 * `below-1-kyu` sits at -7, below every named kyu grade. It is a legacy value
 * that 25 imported registrations carry and no new entry can choose — see the
 * grade itself. 6 Kyu through 2 Kyu occupy -6…-2, which is both more faithful
 * to what people hold and what the import needs. Checked against live data
 * before renumbering: every stored bound was -1 or positive.
 */
export type RankValue = number;

export const RANK_VALUE: Record<RankGrade, RankValue> = {
  none: -8,
  // Below every named kyu grade, because that is all it claims. Ordinally it
  // behaves like a low kyu, and every division bound that matters is at -1.
  "below-1-kyu": -7,
  "6-kyu": -6,
  "5-kyu": -5,
  "4-kyu": -4,
  "3-kyu": -3,
  "2-kyu": -2,
  "1-kyu": -1,
  "1-dan": 1,
  "2-dan": 2,
  "3-dan": 3,
  "4-dan": 4,
  "5-dan": 5,
  "6-dan": 6,
  "7-dan": 7,
  "8-dan": 8,
};

export const RANK_LABEL: Record<RankGrade, string> = {
  none: "No rank",
  "below-1-kyu": "Below 1 Kyu",
  "6-kyu": "6 Kyu",
  "5-kyu": "5 Kyu",
  "4-kyu": "4 Kyu",
  "3-kyu": "3 Kyu",
  "2-kyu": "2 Kyu",
  "1-kyu": "1 Kyu",
  "1-dan": "1 Dan",
  "2-dan": "2 Dan",
  "3-dan": "3 Dan",
  "4-dan": "4 Dan",
  "5-dan": "5 Dan",
  "6-dan": "6 Dan",
  "7-dan": "7 Dan",
  "8-dan": "8 Dan",
};

// ─────────────────────────────────────────────────────────────────────────────
// Gender
//
// A paper form offers five options. Divisions are gendered, so the
// eligibility matcher has to decide what to do with the other three. It does
// NOT silently hide gendered divisions from those participants — see
// `lib/eligibility.ts`. Hiding a division someone is entitled to enter is a
// worse failure than showing one they will discuss with an organizer.
// ─────────────────────────────────────────────────────────────────────────────
