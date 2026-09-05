/**
 * Shinpan and the officials list.
 *
 * Split out of `references.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { COURT } from "./pricing";
import { ID } from "./shared";
import { z } from "zod";

/**
 * A shinpan *assignment*.
 *
 * Only what an organizer decides. Name, rank and dojo are not here because they
 * are not stored: the list is derived from the registrations at or above
 * `shinpanMinRankValue`, and identity is re-read from the registration on every
 * load. Accepting a name here would let the shinpan screen write a second,
 * diverging copy of somebody who is already registered.
 *
 * `id` is the registration id, so it is a Firestore document id rather than the
 * lowercase slug `ID` enforces.
 */
export const shinpanSchema = z.object({
  id: z.string().trim().min(1).max(200),
  excluded: z.boolean().optional(),
  court: COURT.optional(),
  role: z.enum(["shinpan-cho", "shinpan-shunin", "shinpan"]),
  availableDayIds: z.array(ID).max(7),
  order: z.int(),
});

export const shinpanListSchema = z
  .array(shinpanSchema)
  .max(120)
  .refine((list) => new Set(list.map((s) => s.id)).size === list.length, "Two shinpan share an id")
  .refine(
    (list) => list.filter((s) => s.role === "shinpan-cho").length <= 1,
    // Two people in charge is nobody in charge, and the title goes in the
    // printed program.
    "Only one person can be the Shinpan-cho"
  );

export type ShinpanInput = z.infer<typeof shinpanSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Scoring
//
// What a scorekeeper's screen may post. Deliberately narrow: it sends the marks
// on the sheet — ippons, penalties, how it ended — and never a winner. The
// winner is computed by `lib/scoring.ts` on the server, so a scoreboard that
// has drifted out of step cannot write a result that contradicts its own marks.
// ─────────────────────────────────────────────────────────────────────────────

const IPPON = z.enum(["M", "K", "D", "T"]);
const SIDE = z.enum(["red", "white"]);
export const ISO_TIMESTAMP = z.iso.datetime();

/**
 * `at` is accepted but never trusted for anything that decides a result — the
 * server stamps any event that arrives without one. It feeds the schedule's
 * duration estimates, and a court table cannot change who won by lying about a
 * clock.
 */
export const scoreEventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ippon"), side: SIDE, symbol: IPPON, at: ISO_TIMESTAMP.optional() }),
  z.object({ kind: z.literal("hansoku"), side: SIDE, at: ISO_TIMESTAMP.optional() }),
  z.object({
    kind: z.literal("torikeshi"),
    side: SIDE,
    index: z.int().min(0).max(59),
    at: ISO_TIMESTAMP.optional(),
  }),
]);
