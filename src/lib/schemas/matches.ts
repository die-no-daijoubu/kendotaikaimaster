/**
 * Scoring a bout, overriding a result, and moving a match.
 *
 * Split out of `references.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { boutProblems } from "@/lib/scoring";

import { COURT } from "./pricing";
import { ID, nonEmpty } from "./shared";
import { z } from "zod";


import { ISO_TIMESTAMP, scoreEventSchema } from "./officials";

/**
 * The marks on one bout sheet, in order.
 *
 * No totals: they are folded out of `events` by `lib/scoring.ts`. The "max two
 * points" rule lives in `boutProblems` rather than in an array length, because
 * the limit is on points a side still *holds* — a cancelled point is a thing
 * that happened and stays on the record.
 */
export const boutScoreSchema = z
  .object({
    events: z.array(scoreEventSchema).max(60),
    // `ippon` and `encho` are no longer offered — see `BoutScore.decision` — but
    // are still accepted, because bouts already carry them.
    decision: z.enum(["ippon", "encho", "hantei", "forfeit", "draw"]).optional(),
    /** Went to overtime. Decides nothing; checked against the stage's rules. */
    encho: z.boolean().optional(),
    winner: z.union([z.enum(["red", "white", "draw"]), z.null()]),
    completed: z.boolean(),
  })
  .superRefine((bout, ctx) => {
    for (const problem of boutProblems(bout)) {
      ctx.addIssue({ code: "custom", message: problem });
    }
  });

export const matchScoreSubmissionSchema = z.object({
  matchId: z.string().trim().min(1).max(200),
  /** Keyed by `"single"`, by team position, or `"sudden-death"`. */
  bouts: z.record(z.string().max(20), boutScoreSchema),
  shortTeam: z.object({ red: z.boolean(), white: z.boolean() }).optional(),
  /**
   * Who fought the sudden-death bout, as registration ids. Checked against the
   * two team rosters on the server — a name typed into a box is not enough,
   * because the result has to attach to a person's record.
   */
  tiebreak: z
    .object({
      red: z.string().trim().min(1).max(200),
      white: z.string().trim().min(1).max(200),
    })
    .optional(),
  /**
   * The `updatedAt` the sheet was opened with.
   *
   * This is the whole of the concurrency control, and it is required rather
   * than optional on purpose: an optimistic check that can be skipped by
   * omitting a field is not a check. The soft lock elsewhere is a courtesy;
   * this is what actually stops two court tables overwriting each other.
   */
  expectedUpdatedAt: ISO_TIMESTAMP,
  state: z.enum(["upcoming", "active", "completed"]),
});

/**
 * Declaring a winner directly.
 *
 * A reason is required and is not decorative. Paper is the source of truth for
 * the 24th, so overrides will be used routinely — and an override with no
 * reason is indistinguishable, three weeks later, from a mis-tap. The recorded
 * reason is what lets the results screen show "declared by an organizer"
 * instead of quietly presenting it as the ippon record.
 */
export const matchOverrideSchema = z.object({
  matchId: z.string().trim().min(1).max(200),
  winner: z.union([z.enum(["red", "white", "draw"]), z.null()]),
  reason: nonEmpty(200, "A reason for the override"),
});


/**
 * Sending one match to another court on the day.
 *
 * One match, named explicitly — never a division and never a range. Court
 * assignment belongs to `/admin/schedule`, and a bulk control here would be a
 * second place to set it. A reason is required for the same purpose as the
 * override's: at the end of the day somebody asks why a match was fought on B.
 */
export const matchMoveSchema = z.object({
  matchId: z.string().trim().min(1).max(200),
  to: COURT,
  reason: nonEmpty(200, "A reason — “court C running long” is enough"),
});

/**
 * Marking somebody who was drawn and did not turn up.
 *
 * `recordWalkovers` is the consequence, made explicit rather than assumed: the
 * screen names how many matches it will settle before the button is pressed,
 * the same way redrawing names how many results it discards.
 */
export const entrantWithdrawalSchema = z.object({
  divisionId: ID,
  entrantId: z.string().trim().min(1).max(40),
  reason: nonEmpty(200, "A reason — “did not appear” is enough"),
  recordWalkovers: z.boolean(),
});

/**
 * Taking a division off the public pages, or putting it back.
 *
 * The note is optional and the standing "running on paper" sentence is not —
 * see `OFFLINE_NOTICE`. An organizer reaching for this has one hand free.
 */
export const divisionOfflineSchema = z.object({
  divisionId: ID,
  offline: z.boolean(),
  note: z.string().trim().max(200).optional(),
});

/**
 * The shunin's order for a group the record left level., step 3.
 *
 * **No reason field, deliberately.** The organizer was asked and said the
 * attribution is the whole of it: *"no reason needed beyond shunin-determined."*
 * Every other day-of mark on a bracket carries one — a withdrawal has to say
 * "did not appear" — but those record something that happened away from the
 * sheet, and this records a judgement the sheet itself provoked.
 *
 * `min(2)` because an order over one person is not an order. The rest of the
 * checking needs the live table and is in `lib/group-order.ts`.
 */
/**
 * One tiebreaker between two entrants a group's table could not separate.
 *
 * **A pairing, not a plan for the whole tie.** A three-way gets however many of
 * these the organizer wants — three, two, or none — which is what collapses the
 * four candidate designs into one mechanism used a variable number of times.
 * Whether the two are genuinely level is checked against the live standings in
 * `lib/tiebreak-admin.ts`; a schema cannot know it.
 */
export const tiebreakMatchSchema = z.object({
  divisionId: ID,
  groupLabel: z.string().trim().min(1).max(4),
  redEntrantId: z.string().trim().min(1).max(40),
  whiteEntrantId: z.string().trim().min(1).max(40),
});

export const statedGroupOrderSchema = z.object({
  divisionId: ID,
  groupLabel: z.string().trim().min(1).max(4),
  entrantIds: z.array(z.string().trim().min(1).max(40)).min(2).max(12),
});
