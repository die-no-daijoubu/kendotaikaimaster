/**
 * Divisions: eligibility, match rules, bracket format, and reassigning entrants.
 *
 * Split out of `schemas.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { SPLIT_LABELS } from "@/types";
import { z } from "zod";


import { COURT } from "./pricing";
import { ID, RANK, nonEmpty } from "./shared";

export const eligibilitySchema = z
  .object({
    gender: z.array(z.enum(["M", "W", "open"])).max(3).optional(),
    ageMin: z.int().min(0).max(120).optional(),
    ageMax: z.int().min(0).max(120).optional(),
    rankMin: RANK.optional(),
    rankMax: RANK.optional(),
    note: z.string().max(300).optional(),
  })
  .refine((e) => e.ageMin == null || e.ageMax == null || e.ageMin <= e.ageMax, {
    message: "The minimum age is above the maximum",
    path: ["ageMax"],
  })
  .refine((e) => e.rankMin == null || e.rankMax == null || e.rankMin <= e.rankMax, {
    // A division nobody can enter does not error anywhere downstream. It just
    // shows up empty on the day.
    message: "The rank range admits nobody",
    path: ["rankMax"],
  });

const shiaiRuleSchema = z.object({
  minutes: z.number().min(1, "A match is at least a minute").max(10),
  /** `false` = no encho. `{}` = encho with no fixed limit (sudden death). */
  encho: z.union([z.literal(false), z.object({ minutes: z.number().min(1).max(10).optional() })]),
  hantei: z.boolean(),
});

export const shiaiRulesSchema = shiaiRuleSchema.extend({
  semifinal: shiaiRuleSchema.partial().optional(),
  final: shiaiRuleSchema.partial().optional(),
});

export const bracketFormatSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("single-elim"),
    // Up to six, because a division can be spread across every court the hall
    // has. The labels are positional and assigned by the schedule, never typed.
    splits: z
      .array(z.object({ label: z.enum(SPLIT_LABELS), court: COURT }))
      .min(1)
      .max(6),
    finalStage: z.enum(["inline", "end-of-tournament"]),
    thirdPlace: z.boolean(),
  }),
  z.object({
    type: z.literal("round-robin"),
    court: COURT,
    groups: z.int().min(1).max(4),
    advancePerGroup: z.int().min(1).max(4),
    knockout: z.enum(["none", "final", "semis-and-final"]),
    finalStage: z.enum(["inline", "end-of-tournament"]),
  }),
  z.object({
    type: z.literal("seeded"),
    court: COURT,
    seedingMatches: z.enum(["round-robin", "manual"]),
    seedCount: z.int().min(2).max(8),
    finalStage: z.enum(["inline", "end-of-tournament"]),
  }),
  z.object({
    // Small pools feeding a single elimination draw. `poolSize` is a target
    // and the pool count is derived from it, so the organizer sets one number
    // rather than keeping a count in step with the entry list.
    type: z.literal("seeded-pools"),
    court: COURT,
    poolSize: z.literal([3, 4]),
    advancePerPool: z.literal([1, 2]),
    finalStage: z.enum(["inline", "end-of-tournament"]),
    thirdPlace: z.boolean(),
  }),
  z.object({
    // Everybody fights once, then winners cross against losers. See
    // `DoubleElimFormat` for why that is not a losers' bracket.
    type: z.literal("double-elim"),
    court: COURT,
    finalStage: z.enum(["inline", "end-of-tournament"]),
    thirdPlace: z.boolean(),
  }),
]);

export const specialRuleSchema = z.object({
  kind: z.literal("short-team-handicap"),
  playsTwicePosition: z.enum(["Senpo", "Jiho", "Chuken", "Fukusho", "Taisho"]),
  penalty: z.int().min(0).max(5),
  note: z.string().max(300).optional(),
});

/**
 * `format` and `shiai` are optional here for the same reason they are optional
 * on the type: a division is registerable long before anyone has decided how it
 * will be run. See the note on `Division.format`.
 */
export const divisionSchema = z
  .object({
    name: nonEmpty(80, "A division name"),
    shortName: z.string().trim().max(40).optional(),
    kind: z.enum(["individual", "team"]),
    order: z.int().min(0).max(10_000),
    status: z.enum(["active", "merged", "cancelled"]),
    mergedIntoId: ID.optional(),
    eligibility: eligibilitySchema,
    teamSize: z.literal([3, 5]).optional(),
    format: bracketFormatSchema.optional(),
    shiai: shiaiRulesSchema.optional(),
    specialRules: z.array(specialRuleSchema).max(4),
  })
  .refine((d) => d.kind === "team" || d.teamSize == null, {
    message: "An individual division has no team size",
    path: ["teamSize"],
  })
  .refine((d) => d.status !== "merged" || d.mergedIntoId != null, {
    message: "Say which division this was merged into",
    path: ["mergedIntoId"],
  });

export type DivisionInputShape = z.infer<typeof divisionSchema>;

/**
 * Moving entrants out of a cancelled or merged division.
 *
 * `"none"` is not a refusal to decide — it is a decision, and a legitimate
 * one: somebody entered a division that will not run may simply not compete,
 * and still be coming for the seminar. It clears their division and raises a
 * flag so an organizer follows it up, rather than silently withdrawing a
 * registration that has been paid for.
 */
export const reassignmentSchema = z
  .object({
    registrations: z
      .array(z.object({ id: z.string().min(1).max(200), to: z.union([ID, z.literal("none")]) }))
      .max(500),
    teams: z
      .array(z.object({ id: z.string().min(1).max(200), to: z.union([ID, z.literal("none")]) }))
      .max(200),
  })
  .refine((r) => r.registrations.length + r.teams.length > 0, "Nothing to move")
  .refine(
    (r) => new Set(r.registrations.map((x) => x.id)).size === r.registrations.length,
    "The same registration is listed twice"
  )
  .refine(
    (r) => new Set(r.teams.map((x) => x.id)).size === r.teams.length,
    "The same team is listed twice"
  );

export type ReassignmentInput = z.infer<typeof reassignmentSchema>;
