"use client";

/**
 * The draft shape and the values a day can take.
 *
 * Split out of `event-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { LABELS } from "@/lib/branding";
import type { TournamentPhase, TournamentSettings } from "@/types";

/**
 * Everything about the event that is not a price and not a division.
 *
 * The order of the sections is the order these things get decided: the venue
 * is booked, then the dates follow from it, then the age question is set
 * relative to those dates, then — much later — publishing is switched on.
 */

export const PHASES: { value: TournamentPhase; label: string; detail: string }[] = [
  { value: "setup", label: "Setup", detail: "Nothing is public and nobody can register." },
  {
    value: "registration-open",
    label: "Registration open",
    detail: "The form is live, subject to the registration windows.",
  },
  {
    value: "registration-closed",
    label: "Registration closed",
    detail: "The roster is fixed. Brackets can be generated.",
  },
  { value: "in-progress", label: "Tournament running", detail: "Court boards and scoring are live." },
  { value: "complete", label: "Complete", detail: "Results are final." },
];

export const DAY_KINDS = [
  { value: "seminar", label: "Seminar" },
  { value: "tournament", label: "Tournament" },
  // A day the exam has to itself, which is a day to sell. A shinsa running
  // alongside a seminar or a tournament is `hasShinsa` on that day instead —
  // see `EventDay.kind`.
  { value: "shinsa", label: `${LABELS.Shinsa} — promotion exam` },
] as const;

/** The editable half of the settings document. */
export type EventDraft = Pick<
  TournamentSettings,
  | "tournamentNumber"
  | "seminarNumber"
  | "venues"
  | "hotels"
  | "days"
  | "ageCutoffDate"
  | "ageOptions"
  | "hostDojoIds"
  | "shinpanMinRankValue"
  | "courts"
  | "activeDayId"
  | "phase"
  | "published"
  | "contactEmail"
  | "registrationMode"
  | "dojoEntryWaiver"
  | "dojoEntryMethod"
  | "bringNote"
  | "entryRules"
  | "teamRulesNote"
  | "changesNote"
  | "dojoReviewNote"
>;

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
