"use client";

/**
 * The pickable values, and a blank division.
 *
 * Split out of `divisions-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { RANK_LABEL, RANK_VALUE } from "@/types";
import type { Division, DivisionGender, DivisionKind, DivisionStatus, RankGrade } from "@/types";

// ─────────────────────────────────────────────────────────────────────────────
// Option lists
// ─────────────────────────────────────────────────────────────────────────────

const GRADES = Object.keys(RANK_VALUE) as RankGrade[];

export const RANK_OPTIONS = [
  { value: "", label: "Any" },
  ...GRADES.map((g) => ({ value: String(RANK_VALUE[g]), label: RANK_LABEL[g] })),
];

export const GENDER_OPTIONS: { value: DivisionGender; label: string }[] = [
  { value: "M", label: "Men" },
  { value: "W", label: "Women" },
  { value: "open", label: "Open" },
];

export const KIND_OPTIONS: { value: DivisionKind; label: string }[] = [
  { value: "individual", label: "Individual" },
  { value: "team", label: "Team" },
];

export const STATUS_OPTIONS: { value: DivisionStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "merged", label: "Merged into another" },
  { value: "cancelled", label: "Cancelled" },
];

export const FORMAT_OPTIONS = [
  { value: "single-elim", label: "Single elimination" },
  { value: "round-robin", label: "Round robin (matrix)" },
  { value: "seeded", label: "Seeding matches, then knockout" },
  // Named for what it does. "Double elimination" is what the organizers
  // call it, and it is in the description, but the phrase promises a
  // losers' bracket and this is not one — see `DoubleElimFormat`.
  { value: "double-elim", label: "Everybody fights twice, then a knockout" },
] as const;

export const FINAL_STAGE_OPTIONS = [
  { value: "inline", label: "In place, when the bracket reaches it" },
  { value: "end-of-tournament", label: "Held back to the end of the day" },
] as const;

export const ENCHO_OPTIONS = [
  { value: "none", label: "No encho" },
  { value: "sudden-death", label: "Encho, no limit" },
  { value: "fixed", label: "Encho, fixed length" },
] as const;

export interface DivisionRow extends Division {
  entrants: number;
  teams: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// The list
// ─────────────────────────────────────────────────────────────────────────────

/** A blank division. Deliberately has no format and no match times. */
export function blankDivision(kind: DivisionKind, order: number): Division {
  return {
    id: "",
    year: "",
    name: "",
    kind,
    order,
    status: "active",
    eligibility: {},
    ...(kind === "team" ? { teamSize: 5 as const } : {}),
    specialRules: [],
    createdAt: "",
    updatedAt: "",
  };
}

let seq = 0;

/**
 * A key for a row that has not been saved yet.
 *
 * A function rather than an exported `let`: the counter used to be mutated
 * across module boundaries, which a bundler is entitled to refuse, and did once
 * this file was split from the editor that increments it.
 */
export function nextSeq(): number {
  return (seq += 1);
}
