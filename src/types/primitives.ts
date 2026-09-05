/**
 * Dates, money, courts and addresses — the vocabulary everything else is built from.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */

/** A calendar date, `"YYYY-MM-DD"`. Never pass this through `new Date()`. */
export type DateString = string;

/** A true instant, ISO 8601 with timezone. Fine to pass through `new Date()`. */
export type IsoTimestamp = string;

/** Integer cents. `5000` is $50.00. */
export type Cents = number;

/**
 * Six courts is the ceiling, four the floor.
 *
 * A full event runs on four. E and F exist because a bigger hall is the one thing that
 * changes the shape of the day, and adding a court has to be a chip somebody
 * taps rather than a deploy. Each one needs a colour token in `globals.css`
 * (both themes) and a row in `verify:contrast` — a court nobody can read on the
 * board is worse than one court fewer.
 */
export type CourtId = "A" | "B" | "C" | "D" | "E" | "F";

/**
 * Declared as a `const` tuple rather than `readonly CourtId[]` so the literal
 * union survives: `z.enum(COURT_IDS)` in `lib/schemas.ts` needs the members,
 * not just "some strings".
 */
export const COURT_IDS = ["A", "B", "C", "D", "E", "F"] as const satisfies readonly CourtId[];

/** Below this a tournament cannot be run on a full timetable. */
export const MIN_COURTS = 4;

/**
 * One suggestion from the address lookup.
 *
 * Lives here rather than in `lib/geocode.ts` because the client components that
 * render suggestions must not import a `server-only` module even for a type —
 * `import type` erases correctly today, and one careless edit turns it into a
 * runtime import that fails the build with a confusing message.
 */
export interface AddressCandidate {
  /** The whole thing on one line, which is what venues and hotels store. */
  formatted: string;
  street?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  lat?: number;
  lon?: number;
}

export interface Address {
  street1: string;
  street2?: string;
  city: string;
  state: string;
  postalCode: string;
  country?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Roles and sessions
//
// Three audiences that must not share one rank ladder. Staff are ranked;
// registrants and dojo reps are orthogonal and get their own session type.
// Access for those two is a predicate, never a rank comparison — that earlier app
// app learned this when `student` ranked below `SM` yet needed the run-books.
// ─────────────────────────────────────────────────────────────────────────────
