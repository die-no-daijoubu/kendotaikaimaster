/**
 * Cross-reference checks: a price or a window naming a day or venue that exists.
 *
 * Split out of `references.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { isValidRank } from "@/lib/ranks";

import { RANK_VALUE } from "@/types";
import { z } from "zod";

// ─────────────────────────────────────────────────────────────────────────────
// Cross-document checks
//
// Individually valid documents can still disagree with each other: a price
// item can name a day the settings no longer have. These run at save time
// against the *other* document as it currently stands.
// ─────────────────────────────────────────────────────────────────────────────

export function priceItemsReferenceRealDays(
  items: { id: string; dayIds: string[] }[],
  dayIds: string[]
): string[] {
  const known = new Set(dayIds);
  return items
    .filter((i) => i.dayIds.some((d) => !known.has(d)))
    .map((i) => `“${i.id}” is priced for a day that no longer exists`);
}

/**
 * A meal's own `venueId` — set only when it is served somewhere other than
 * its day's venue — has to name a real venue too. Nothing else checked this:
 * the settings refine above only walks `days`, so a dangling meal venue
 * (found live in 2026: `meal-fri-dinner` → `"w"`, `meal-sat-dinner` → `"g"`,
 * neither a real venue) fails silently instead — `venuesWithUses` simply
 * never finds it, and the restaurant just does not appear on the page.
 */
export function priceItemsReferenceRealVenues(
  items: { id: string; venueId?: string }[],
  venueIds: string[]
): string[] {
  const known = new Set(venueIds);
  return items
    .filter((i) => i.venueId != null && !known.has(i.venueId))
    .map((i) => `“${i.id}” names a venue that does not exist`);
}

export function windowsReferenceRealDays(
  windows: { id: string; allowedDayIds: string[] }[],
  dayIds: string[]
): string[] {
  const known = new Set(dayIds);
  return windows
    .filter((w) => w.allowedDayIds.some((d) => !known.has(d)))
    .map((w) => `The ${w.id} window sells a day that no longer exists`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Registration
//
// What a registrant may post. Everything a *price* depends on is recomputed
// server-side from these answers — the client never sends money, and the
// fields it does send are the answers to questions, not conclusions drawn
// from them.
// ─────────────────────────────────────────────────────────────────────────────

const RANK_GRADE = z.enum(
  Object.keys(RANK_VALUE) as [keyof typeof RANK_VALUE, ...(keyof typeof RANK_VALUE)[]]
);

/**
 * A person's rank, with the grade/title pairing checked.
 *
 * The picker cannot offer "Hanshi 3 Dan", but a Server Function is a public
 * POST endpoint routed to whatever path it was declared on and takes whatever
 * it is sent — so the rule lives here as well as in the UI. `isValidRank` is
 * the single definition of which pairings exist; see `lib/ranks.ts`.
 */
export const RANK_OBJECT = z
  .object({
    grade: RANK_GRADE,
    title: z.enum(["Renshi", "Kyoshi", "Hanshi"]).optional(),
  })
  .refine(isValidRank, {
    message: "That shogo title does not go with that grade",
    path: ["title"],
  });
