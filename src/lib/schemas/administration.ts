/**
 * Year admin, publishing, staff accounts, check-in and door passes.
 *
 * Split out of `references.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { ID, nonEmpty } from "./shared";
import { z } from "zod";

import { eventIdProblem } from "@/lib/events";

/**
 * A four-digit year, and nothing else.
 *
 * This string becomes a Firestore document id under `tournaments/`. A loose
 * string here is a path-injection hazard and, more mundanely, a typo that
 * silently creates `tournaments/20255` — an empty year the whole app then
 * reports as unconfigured.
 */
export const YEAR = z
  .string()
  .trim()
  .regex(/^\d{4}$/, "A year is four digits")
  .refine((y) => Number(y) >= 2000 && Number(y) <= 2100, "That is not a plausible tournament year");

export const activeYearSchema = z.object({ year: YEAR });

/**
 * The document id an event's whole tree hangs off — `tournaments/{eventId}`.
 *
 * This replaces `YEAR` in that one job and has to be at least as strict, which
 * is the entire point of not just using `z.string()`. `YEAR` made a path
 * segment out of something that could not contain a separator, a dot or a
 * traversal; a slug is friendlier and gives all of that back unless it is
 * spelled out. `lib/events.ts` argues each rule.
 *
 * A four-digit year still satisfies it, so `tournaments/2026` keeps working and
 * no existing document has to move.
 */
export const EVENT_ID = z
  .string()
  .trim()
  .superRefine((id, ctx) => {
    // superRefine rather than refine so the message can name the actual
    // problem: "an event id cannot contain a slash" is fixable, and a generic
    // "invalid" on a field somebody is typing by hand is not.
    const problem = eventIdProblem(id);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const activeEventSchema = z.object({ eventId: EVENT_ID });

/**
 * What the "What is public" block sends.
 *
 * **Not the same shape as `settings.published`.** `scoresDetail` rides along
 * because the organizer sets it with one control in that block, and
 * `savePublishToggles` splits it back out to its own field on the settings
 * document — see the comment on `TournamentSettings["scoresDetail"]` for why it
 * must not live among the booleans.
 */
export const publishToggleSchema = z.object({
  participants: z.boolean(),
  shinpan: z.boolean(),
  schedule: z.boolean(),
  brackets: z.boolean(),
  /** Defaulted rather than required, so a pre-request-130 document still parses. */
  scores: z.boolean().default(false),
  results: z.boolean(),
  /**
   * Not a page. An assertion that team sheets carry the people who registered,
   * edited alongside the six by the organizer's choice — see the comment on
   * `TournamentSettings["published"]`. Defaulted rather than required so a
   * settings document written still parses.
   */
  teamRostersConfirmed: z.boolean().default(false),
  /**
   * Not a page. Whether `/divisions` prints each division's match times.
   * Defaulted so every settings document written parses,
   * and defaulted to **false** so a year that has not decided its times does
   * not publish last year's by inheriting them in a rollover.
   */
  divisionTimes: z.boolean().default(false),
  /** Not a switch and not a page — how much of a score `/scores` prints. */
  scoresDetail: z.enum(["results", "marks"]).default("results"),
});

export const createYearSchema = z.object({
  year: YEAR,
  /** Copy divisions, dojos, prices and the event shape from this year. */
  copyFrom: YEAR.optional(),
  tournamentNumber: z.int().min(1).max(200),
  seminarNumber: z.int().min(1).max(200),
});

export const archiveYearSchema = z.object({
  year: YEAR,
  note: z.string().max(500).optional(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Staff users
// ─────────────────────────────────────────────────────────────────────────────

export const staffUserSchema = z.object({
  email: z.email("That is not an email address"),
  name: z.string().trim().max(120).optional(),
  role: z.enum(["admin", "staff", "viewer"]),
  active: z.boolean(),
});

export const staffUsersSchema = z
  .array(staffUserSchema)
  .max(60)
  .refine(
    (users) => new Set(users.map((u) => u.email.toLowerCase())).size === users.length,
    "The same address is listed twice"
  )
  .refine(
    (users) => users.some((u) => u.role === "admin" && u.active),
    // Saving a list with no active admin locks everybody out of user
    // management permanently — there is no console for it and no other way
    // back in short of editing Firestore by hand. Admin is the top of the
    // ladder, so admin is where the line is drawn.
    "At least one active admin has to remain"
  );

/**
 * The same list, for a screen that does not have a deployment to lock itself
 * out of.
 *
 * One difference from `staffUsersSchema`: the list is not required to contain
 * an active admin. That requirement exists so a real deployment cannot lose
 * every account that can reach `/admin/users`; a throwaway list is a
 * demonstration inside a copy that expires, and there is nothing there to be
 * permanently locked out of.
 *
 * The roles it accepts are the same three, because there are only three — this
 * schema differed on that too until superadmin was removed.
 */
export const staffUsersWithoutOwnerSchema = z
  .array(staffUserSchema)
  .max(60)
  .refine(
    (users) => new Set(users.map((u) => u.email.toLowerCase())).size === users.length,
    "The same address is listed twice"
  );

export type StaffUserInput = z.infer<typeof staffUserSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Check-in
// ─────────────────────────────────────────────────────────────────────────────

/**
 * `day:sun`, `meal:meal-sun-lunch`. Two `ID`s with a colon between them, which
 * is why this cannot reuse `ID` itself.
 */
const CHECKPOINT_ID = z
  .string()
  .min(3)
  .max(80)
  .regex(/^(day|meal):[a-z0-9][a-z0-9-]*$/, "That is not a checkpoint");

const checkInHandoutSchema = z.object({
  id: ID,
  label: nonEmpty(40, "A handout needs a name"),
  order: z.int().min(0).max(999),
});

const checkInCheckpointSchema = z.object({
  id: CHECKPOINT_ID,
  mode: z.enum(["individual", "dojo"]),
  enabled: z.boolean(),
  handoutIds: z.array(ID).max(8),
});

export const checkInConfigSchema = z
  .object({
    // Eight is already more than anybody carries to a hall in a box.
    handouts: z.array(checkInHandoutSchema).max(8),
    checkpoints: z.array(checkInCheckpointSchema).max(40),
  })
  .refine((c) => new Set(c.handouts.map((h) => h.id)).size === c.handouts.length, {
    message: "Two handouts share an id",
    path: ["handouts"],
  })
  .refine((c) => new Set(c.checkpoints.map((p) => p.id)).size === c.checkpoints.length, {
    message: "Two checkpoints share an id",
    path: ["checkpoints"],
  })
  .refine(
    (c) => {
      const known = new Set(c.handouts.map((h) => h.id));
      return c.checkpoints.every((p) => p.handoutIds.every((id) => known.has(id)));
    },
    {
      // Otherwise deleting a handout leaves a door handing out something that
      // no longer has a name, and the count for it silently stops appearing.
      message: "A door hands out something that is not on the handout list",
      path: ["checkpoints"],
    }
  );

/**
 * One record at one door.
 *
 * `id` is **client-generated**, one per press of the button, and that is what
 * makes a retry over bad venue wifi idempotent — see `recordCheckIn`. It lands
 * in a Firestore document path, so it is checked rather than trusted: the
 * pattern here is the same one `CHECK_IN_RECORD_ID` in `lib/check-in.ts`
 * states, and the pure predicate re-checks it so `npm run verify` covers it.
 *
 * The three free-text fields are `.optional()` and never defaulted. Omitted
 * means "this record says nothing about that field, keep what the log already
 * has"; an empty string means "cleared". `foldCheckIns` depends on the
 * difference, and Firestore's refusal of `undefined` is what keeps the two
 * apart on the way in.
 */
export const checkInRecordSchema = z.object({
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/, "That is not a usable record id"),
  checkpointId: CHECKPOINT_ID,
  action: z.enum(["in", "undo"]),
  registrationId: z.string().trim().min(1).max(64).optional(),
  dojoId: z.string().trim().min(1).max(64),
  handouts: z
    .array(z.object({ id: ID, quantity: z.int().min(0).max(99) }))
    .max(8)
    .optional(),
  // A dojo that turns up with more than 999 people has a different problem.
  arrivedCount: z.int().min(0).max(999).optional(),
  fixesNeeded: z.string().trim().max(500).optional(),
  pointPerson: z.string().trim().max(80).optional(),
});

export const doorPassSchema = z.object({
  label: nonEmpty(60, "The pass needs a name — it is what shows against every tick"),
  checkpointIds: z.array(CHECKPOINT_ID).max(40),
  hours: z.int().min(1).max(24 * 5),
});

/** Flatten a ZodError into one line per problem, for a toast. */
export function problems(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.filter((p) => typeof p !== "number").join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}


/**
 * Naming who fights each position.
 *
 * `assignments` is position → registration id, and **an empty object is valid**:
 * clearing a lineup is a real action, and nothing about this is required. The
 * position names are not enumerated here — `assignmentProblem` checks them
 * against the division, which is the only thing that knows whether a team
 * fights three positions or five.
 */
export const teamLineupSchema = z.object({
  teamId: z.string().min(1, "Which team?"),
  divisionId: z.string().min(1, "Which division?"),
  assignments: z.record(z.string(), z.string().optional()).default({}),
});
