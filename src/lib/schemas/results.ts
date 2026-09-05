/**
 * Placings, special awards and the results sheet.
 *
 * Split out of `references.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { ID, nonEmpty } from "./shared";
import { z } from "zod";

// ─────────────────────────────────────────────────────────────────────────────
// Results
// ─────────────────────────────────────────────────────────────────────────────

export const placementSchema = z.object({
  name: nonEmpty(120, "A name"),
  dojoAbbrev: z.string().trim().max(20),
  registrationId: z.string().trim().max(200).optional(),
  teamId: z.string().trim().max(200).optional(),
  personId: z.string().trim().max(200).optional(),
});

export const divisionResultSchema = z.object({
  divisionName: nonEmpty(120, "A division name"),
  divisionId: ID.optional(),
  first: placementSchema.optional(),
  second: placementSchema.optional(),
  /** Kendo awards two thirds, and a results sheet records two. */
  third: z.array(placementSchema).max(2),
  note: z.string().max(300).optional(),
});

export const specialAwardSchema = z.object({
  title: nonEmpty(120, "An award title"),
  recipients: z.array(placementSchema).max(12),
});

export const resultsSchema = z.object({
  divisionResults: z.array(divisionResultSchema).max(60),
  specialAwards: z.array(specialAwardSchema).max(20),
});

export type ResultsInput = z.infer<typeof resultsSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// System settings
// ─────────────────────────────────────────────────────────────────────────────
