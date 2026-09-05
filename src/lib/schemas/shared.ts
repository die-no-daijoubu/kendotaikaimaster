/**
 * The small pieces every schema below is built from — dates, times, cents, ids, grades.
 *
 * Split out of `schemas.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { RANK_VALUE, type RankGrade } from "@/types";
import { z } from "zod";

/**
 * What the admin screens are allowed to write.
 *
 * Every editable page posts through a Server Function, and a Server Function is
 * a public POST endpoint — Next routes it to whatever path it lives on, so
 * "only my form calls this" is never true. These schemas are the actual
 * boundary: an admin session gets you past `requireAdmin`, and then this
 * decides whether the payload is a tournament configuration or nonsense.
 *
 * Pure, deliberately. `npm run verify:schemas` exercises them without a server,
 * which is the only way the "youth price is higher than the adult price"
 * class of mistake gets caught before somebody is charged.
 *
 * Two conventions carried over from the data model:
 *
 *   - Money is integer cents. `.int()` here is doing real work; a float that
 *     reached Firestore would produce a total that is off by a penny for
 *     exactly one person and be impossible to reproduce.
 *   - Dates are `"YYYY-MM-DD"` strings and are never parsed. The regex checks
 *     the shape; `lib/dates.ts` owns the arithmetic.
 */

export const DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date")
  .refine((d) => {
    const month = Number(d.slice(5, 7));
    const day = Number(d.slice(8, 10));
    return month >= 1 && month <= 12 && day >= 1 && day <= 31;
  }, "Not a real date");

export const TIME = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour HH:MM time");

export const CENTS = z.int("Prices are whole cents").min(0, "A price cannot be negative");

/** Ids are ours, not user text: lowercase, hyphenated, no surprises in a URL. */
export const ID = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Ids are lowercase letters, numbers and hyphens");

const RANK_VALUES = Object.values(RANK_VALUE) as [number, ...number[]];
export const RANK = z.literal(RANK_VALUES);

/**
 * A grade by name rather than by ordinal.
 *
 * `RANK` next door is the *value* — what division eligibility stores, and what
 * a bound like `rankMax: -1` means. A shinsa rule names the grade it examines,
 * because "we examine 1 Dan" is what a federation publishes and an ordinal
 * would be a second encoding of the same list.
 */
export const GRADE = z.enum(Object.keys(RANK_VALUE) as [RankGrade, ...RankGrade[]]);

export const nonEmpty = (max: number, what: string) =>
  z.string().trim().min(1, `${what} is required`).max(max);
