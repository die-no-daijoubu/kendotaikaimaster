/**
 * Dojos, their contacts, and team saves.
 *
 * Split out of `schemas.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { z } from "zod";


import { ID, nonEmpty } from "./shared";

// ─────────────────────────────────────────────────────────────────────────────
// Dojos
// ─────────────────────────────────────────────────────────────────────────────

export const dojoContactSchema = z.object({
  name: nonEmpty(120, "A contact name"),
  email: z.email("That is not an email address"),
  phone: z.string().trim().max(40).optional(),
  primary: z.boolean(),
});

/**
 * The abbreviation is the identity that appears in public.
 *
 * Three characters because that is what the bracket sheets and the program use,
 * and upper-case because mixing "AKC" and "akc" across two screens reads as two
 * dojos. It is *not* the document id — ids are frozen at creation, and a dojo
 * that entered under a provisional id keeps it even after an organizer corrects
 * the abbreviation.
 */
export const dojoEditSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    name: nonEmpty(120, "A dojo name"),
    abbrev: z
      .string()
      .trim()
      .min(2, "An abbreviation is at least two letters")
      .max(4, "Abbreviations are at most four letters")
      .regex(/^[A-Z0-9]+$/, "Abbreviations are upper-case letters and numbers"),
    contacts: z.array(dojoContactSchema).max(8, "That is more contacts than we need"),
    provisional: z.boolean(),
  })
  .refine((d) => d.contacts.filter((c) => c.primary).length <= 1, {
    // Two primaries is ambiguous rather than generous: the roster link names one
    // person in its greeting, and "whoever appears first" is not a rule anybody
    // could predict.
    message: "Only one contact can be the primary",
    path: ["contacts"],
  });

export const dojosEditSchema = z
  .array(dojoEditSchema)
  .max(120)
  .refine((ds) => new Set(ds.map((d) => d.id)).size === ds.length, "Two dojos share an id")
  .refine(
    (ds) => new Set(ds.map((d) => d.abbrev)).size === ds.length,
    // Two dojos with one abbreviation produces a bracket sheet nobody can read
    // and a participants page that appears to list the same club twice.
    "Two dojos share an abbreviation"
  );

export type DojoEditInput = z.infer<typeof dojoEditSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Teams
//
// Membership, not fighting order. Order is decided on the day, so `position`
// is optional and normally absent — see `TeamMember`.
// ─────────────────────────────────────────────────────────────────────────────

export const teamSaveSchema = z.object({
  /** Absent for a team being created. Present means update in place. */
  id: z.string().trim().min(1).max(200).optional(),
  divisionId: ID,
  name: nonEmpty(60, "A team name"),
  members: z
    .array(
      z.object({
        registrationId: z.string().trim().min(1).max(200),
        position: z.enum(["Senpo", "Jiho", "Chuken", "Fukusho", "Taisho"]).optional(),
      })
    )
    // Five is the largest team kendo runs. A longer list is a mistake, and an
    // undersized one is legitimate — the short-team handicap exists for it.
    .max(5, "A team has at most five members"),
});

const teamListSchema = z
  .array(teamSaveSchema)
  .max(200)
  .refine(
    (teams) => {
      const ids = teams.map((t) => t.id).filter(Boolean);
      return new Set(ids).size === ids.length;
    },
    "The same team appears twice"
  )
  .refine(
    (teams) => {
      // One person, one team. Somebody on two teams in the same division is
      // scheduled to fight themselves, and across divisions is a clash nobody
      // notices until the day.
      const assigned = teams.flatMap((t) => t.members.map((m) => m.registrationId));
      return new Set(assigned).size === assigned.length;
    },
    "Somebody has been put on two teams"
  )
  .refine(
    (teams) => teams.every((t) => new Set(t.name.trim().toLowerCase()).size > 0),
    "A team needs a name"
  );

export const teamsSaveSchema = z.object({
  teams: teamListSchema,
  /**
   * Every team the board was showing when it loaded, with the `updatedAt` it
   * carried then.
   *
   * Required, and not optional with a lenient fallback: an omitted field is not
   * a check, and this save deletes every team it was not sent. Two organizers
   * arranging one division on a Sunday afternoon is the ordinary case, not the
   * exotic one — see `lib/team-version.ts`.
   */
  openedWith: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(200),
        // Empty for a team written before this field existed. Compared, never
        // parsed, so it does not have to be a valid timestamp to be a valid
        // answer to "has this moved".
        updatedAt: z.string().trim().max(40),
      })
    )
    .max(200),
});

export type TeamSaveInput = z.infer<typeof teamSaveSchema>;
export type TeamsSaveInput = z.infer<typeof teamsSaveSchema>;
