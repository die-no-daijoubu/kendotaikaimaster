/**
 * The event: venues, hotels, days, officials, courts, settings and the schedule.
 *
 * Split out of `schemas.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { SHINPAN_FLOOR_RANK_VALUE } from "@/lib/shinpan";
import { MIN_COURTS, SPLIT_LABELS } from "@/types";
import { z } from "zod";


import { bracketFormatSchema, shiaiRulesSchema } from "./divisions";
import { COURT } from "./pricing";
import { DATE, GRADE, ID, RANK, TIME, nonEmpty } from "./shared";

// ─────────────────────────────────────────────────────────────────────────────
// Event configuration
// ─────────────────────────────────────────────────────────────────────────────

export const venueSchema = z.object({
  id: ID,
  name: nonEmpty(120, "A venue name"),
  address: z.string().trim().max(200),
});

export const hotelSchema = z.object({
  id: ID,
  name: nonEmpty(120, "A hotel name"),
  address: z.string().trim().max(200),
  // `z.url()` rather than a loose string: this goes on the public site as a
  // link, and "book here" pointing at nothing is worse than no link.
  //
  // **`z.url()` alone was not enough, and the 2026 hotel is the proof.** Its
  // link was pasted out of a mail-security wrapper as
  // `…XXXXXXXX? u=https://hotels.example.com/…` — one space
  // before the `u=`. The WHATWG parser accepts that and percent-encodes the
  // space, so the query parameter is named `" u"` rather than `u`, the
  // redirector never fires, and the link went on the public page pointing
  // nowhere. It parses, so no amount of "refuse a URL that does not parse"
  // would have caught it. No real web address contains a raw space; one that
  // does is always a paste artefact, so refuse it and say where to look.
  url: z
    .url("That is not a web address")
    .max(500)
    .refine((u) => !/\s/.test(u), "A web address cannot contain a space — check where it was copied from")
    .optional(),
  rate: z.string().trim().max(80).optional(),
  rateCode: z.string().trim().max(60).optional(),
  bookByDate: DATE.optional(),
  note: z.string().trim().max(300).optional(),
});

export const eventDaySchema = z
  .object({
    id: ID,
    label: nonEmpty(120, "A day label"),
    date: DATE,
    kind: z.enum(["seminar", "tournament", "shinsa"]),
    // A promotion exam alongside whatever else the day is. Omitted rather than
    // written false — Firestore rejects `undefined` and a stored `false` is
    // noise on every day that never had one.
    hasShinsa: z.boolean().optional(),
    // Absent means the venue is not confirmed yet — every reader omits it
    // rather than saying "TBA". Still checked against the real venue list below
    // when it *is* set: a day pointing at a venue that does not exist is still
    // an error.
    venueId: ID.optional(),
    doorsOpen: TIME.optional(),
    // The advertised hours. Both optional; a day with neither says nothing
    // about when it runs rather than guessing from the doors.
    startsAt: TIME.optional(),
    endsAt: TIME.optional(),
    note: z.string().max(300).optional(),
  })
  // An end with no beginning is always a half-finished edit, and it would
  // print as a bare "8:45 PM" that reads like a start time.
  .refine((d) => d.endsAt == null || d.startsAt != null, {
    message: "A finishing time needs a starting time",
    path: ["endsAt"],
  })
  // String comparison is exact for zero-padded `HH:MM`, which is what TIME
  // enforces. No day here runs past midnight — the Friday gym is vacated at
  // 9:30 — so an end at or before the start is the 08:45-for-20:45 typo.
  .refine((d) => d.startsAt == null || d.endsAt == null || d.endsAt > d.startsAt, {
    message: "The day finishes before it starts",
    path: ["endsAt"],
  });

export const ageOptionSchema = z
  .object({
    id: ID,
    label: nonEmpty(60, "An age label"),
    minYears: z.int().min(0).max(120),
    maxYears: z.int().min(0).max(120).optional(),
    order: z.int(),
  })
  .refine((a) => a.maxYears == null || a.minYears <= a.maxYears, {
    message: "The minimum age is above the maximum",
    path: ["maxYears"],
  });

export const officialSchema = z.object({
  id: ID,
  name: nonEmpty(120, "A name"),
  // Present only for the groups whose editor asks for the parts. `name` stays
  // the field every reader uses, and is composed from these on save.
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  role: z.string().trim().max(120),
  detail: z.string().trim().max(120).optional(),
  court: COURT.optional(),
  group: z.enum([
    "guest-sensei",
    "leadership",
    "committee",
    "organizers",
    "court-managers",
    "media",
    "consulate",
  ]),
  order: z.int(),
});

/**
 * 2 Dan and below is not a judging grade. A floor rather than a default — the
 * setting chooses where above it the line falls.
 *
 * Exported on its own: it moved from Configuration to `/admin/shinpan`, which
 * needs to validate just this one field rather than a whole event settings
 * document it does not otherwise touch.
 */
export const shinpanMinRankValueSchema = RANK.refine(
  (v) => v >= SHINPAN_FLOOR_RANK_VALUE,
  "Shinpan start at 3 Dan — 2 Dan and below cannot referee"
).optional();

/**
 * Four is the floor because a full timetable does not fit on three: the
 * divisions that share a court already run back to back all day. Six is the
 * ceiling because that is how many colour tokens exist — see `CourtId`.
 *
 * Exported on its own for the same reason as the shinpan bar above: it moved
 * to `/admin/schedule`, the one place court assignment is decided.
 */
export const courtsSchema = z
  .array(COURT)
  .min(MIN_COURTS, `A tournament needs at least ${MIN_COURTS} courts`)
  .max(6, "Six courts is the most the app is set up for");

/**
 * What this event examines, and how forgiving it is about a transcribed date.
 *
 * Exported on its own as well as inside the settings document, for the same
 * reason the shinpan bar and the court list are: it is edited on one screen
 * that has no business posting a whole event configuration back.
 *
 * A grade may appear once. Two rows for 2 Dan is a half-finished edit, and
 * whichever one `ruleFor` happened to find first would silently be the rule.
 */
export const shinsaRulesSchema = z
  .object({
    grades: z
      .array(
        z.object({
          grade: GRADE,
          // Twelve years is longer than any published table and short of
          // absurd. Zero is a real answer — the kyu grades wait for nothing.
          waitMonths: z.int().min(0).max(144),
          minAge: z.int().min(3).max(99).optional(),
        })
      )
      .max(16),
    // Ninety days stops being a transcription allowance and starts being a
    // different waiting period. Zero is a real answer: enforce the table
    // exactly and let every short candidate be an exception with a name.
    graceDays: z.int().min(0).max(90).optional(),
  })
  .refine((r) => new Set(r.grades.map((g) => g.grade)).size === r.grades.length, {
    message: "Two rules name the same grade",
    path: ["grades"],
  });

export const settingsSchema = z
  .object({
    tournamentNumber: z.int().min(1).max(200),
    seminarNumber: z.int().min(1).max(200),
    venues: z.array(venueSchema).min(1, "At least one venue").max(8),
    hotels: z.array(hotelSchema).max(8).optional(),
    days: z.array(eventDaySchema).min(1, "At least one event day").max(7),
    ageCutoffDate: DATE,
    /*
     * 120, raised from 40 when the sample moved to one option per year.
     *
     * Forty was a sane ceiling for bands and is a floor-level mistake for
     * ages: a list running from 5 to 99 is ninety-five of them. The cap is
     * still there to catch a runaway generator rather than to express a
     * preference about how an event asks the question.
     */
    ageOptions: z.array(ageOptionSchema).min(1).max(120),
    hostDojoIds: z.array(z.string().trim().max(8)).max(20),
    shinpanMinRankValue: shinpanMinRankValueSchema,
    // Absent means this event runs no exam and no shinsa surface exists.
    // Deliberately different from an empty `grades` list, which is an event
    // that runs one and examines nothing — reported, not silently treated as
    // "off".
    shinsa: shinsaRulesSchema.optional(),
    courts: courtsSchema,
    activeDayId: ID.nullable(),
    phase: z.enum([
      "setup",
      "registration-open",
      "registration-closed",
      "in-progress",
      "complete",
    ]),
    published: z.object({
      participants: z.boolean(),
      shinpan: z.boolean(),
      schedule: z.boolean(),
      brackets: z.boolean(),
      /** Defaulted, not required — a document written has no key. */
      scores: z.boolean().default(false),
      results: z.boolean(),
    }),
    contactEmail: z.email("That is not an email address"),
    /*
     * Who enters, and how a dojo-entered person's waiver is captured.
     *
     * Both optional, and both absences mean something specific rather than
     * "unset" — `lib/dojo-entry.ts` holds the two defaults and the argument for
     * each. Optional rather than defaulted here because a settings document
     * written before dojo entry existed has neither key, and defaulting them in
     * the schema would make `saveSettings` write an answer nobody gave.
     */
    registrationMode: z.enum(["individual", "dojo", "both"]).optional(),
    dojoEntryWaiver: z.enum(["electronic", "paper"]).optional(),
    // The flyer's rules and instructions, in an organizer's own words.
    // Every one is optional and none is seeded — absent means the section
    // does not render, not "TBA". `EventDay.note` stays the place for
    // anything true of one day rather than the whole event.
    bringNote: z.string().trim().max(1000).optional(),
    entryRules: z.array(nonEmpty(200, "An entry rule")).max(20).optional(),
    teamRulesNote: z.string().trim().max(1500).optional(),
    changesNote: z.string().trim().max(500).optional(),
    dojoReviewNote: z.string().trim().max(2000).optional(),
  })
  .refine((s) => new Set(s.days.map((d) => d.id)).size === s.days.length, {
    message: "Two days share an id",
    path: ["days"],
  })
  .refine((s) => new Set(s.venues.map((v) => v.id)).size === s.venues.length, {
    message: "Two venues share an id",
    path: ["venues"],
  })
  .refine(
    (s) => {
      const ids = (s.hotels ?? []).map((h) => h.id);
      return new Set(ids).size === ids.length;
    },
    { message: "Two hotels share an id", path: ["hotels"] }
  )
  .refine(
    (s) => {
      const venues = new Set(s.venues.map((v) => v.id));
      // A day with no venueId at all is valid — the venue is simply not
      // confirmed yet. Only a day that *names* one has to name a real one.
      return s.days.every((d) => d.venueId == null || venues.has(d.venueId));
    },
    { message: "A day points at a venue that does not exist", path: ["days"] }
  )
  .refine((s) => s.activeDayId == null || s.days.some((d) => d.id === s.activeDayId), {
    message: "The active day is not one of the event days",
    path: ["activeDayId"],
  })
  .refine((s) => s.ageCutoffDate <= [...s.days.map((d) => d.date)].sort()[0], {
    // Age is asked "as of" the cutoff. A cutoff after the event would ask
    // competitors to predict a birthday.
    message: "The age cutoff falls after the event starts",
    path: ["ageCutoffDate"],
  });

export type SettingsInputShape = z.infer<typeof settingsSchema>;

/**
 * The day's running order.
 *
 * Deliberately holds no clock times except the two that are genuinely fixed —
 * when the day starts, and the handful of pinned blocks like the finals. Every
 * other time on the schedule screen is derived from what the courts have
 * actually done, by `lib/schedule.ts`.
 */
const scheduleBlockSchema = z.object({
  id: ID,
  court: COURT,
  order: z.int().min(0).max(999),
  kind: z.enum(["division", "break", "ceremony"]),
  divisionId: ID.optional(),
  splitLabel: z.enum(SPLIT_LABELS).optional(),
  // Six pieces is already absurd; the real case is two, either side of lunch.
  part: z.int().min(1).max(6).optional(),
  // Long enough for "Finals — " and five division names. Sixty was not, and
  // the whole schedule refused to save with an error about a field nobody had
  // typed into.
  label: z.string().trim().max(200).optional(),
  groupId: ID.optional(),
  minutes: z.int().min(0).max(240).optional(),
  pinnedStart: TIME.optional(),
  pinnedRule: z.enum(["not-before", "fixed"]).optional(),
});

export const scheduleSchema = z
  .object({
    blocks: z.array(scheduleBlockSchema).max(200),
    startsAt: TIME,
    // Not an integer: this absorbs the share of bouts that end early as well as
    // the bowing and the mat change, and "a three-minute match takes four and a
    // half" is a half. The ceiling is high because a court that turns matches
    // around in half an hour is a court with a problem, not a typo to reject.
    turnaroundMinutes: z.number().min(0).max(30),
    endsBy: TIME.optional(),
  })
  .refine((s) => new Set(s.blocks.map((b) => b.id)).size === s.blocks.length, {
    message: "Two blocks share an id",
    path: ["blocks"],
  })
  .refine((s) => s.blocks.every((b) => b.kind !== "division" || !b.pinnedStart), {
    // A division's time comes from what is above it on its court. A stored one
    // is a stale instruction from a layout that no longer exists — see the
    // comment on `ScheduleBlock.pinnedStart`.
    message: "A division block cannot carry a pinned time",
    path: ["blocks"],
  })
  .refine(
    (s) => {
      // One division twice on one court is a duplicate — unless the two are
      // numbered pieces of it, which is the pause-for-lunch case a printed
      // program describes. Two *unnumbered* copies, or two both claiming to be
      // the first piece, are still the mistake this catches.
      const seen = new Set<string>();
      for (const block of s.blocks) {
        if (block.kind !== "division" || !block.divisionId) continue;
        const key = `${block.court}/${block.divisionId}/${block.splitLabel ?? ""}/${block.part ?? 1}`;
        if (seen.has(key)) return false;
        seen.add(key);
      }
      return true;
    },
    { message: "A division is on the same court twice", path: ["blocks"] }
  )
  .refine(
    (s) => {
      // Pieces run 1, 2, 3 with nothing missing. A gap means one was deleted
      // and the rest were not renumbered, and the projection would then hand
      // the missing piece's matches to nobody.
      const pieces = new Map<string, number[]>();
      for (const block of s.blocks) {
        if (block.kind !== "division" || !block.divisionId || block.part == null) continue;
        const key = `${block.court}/${block.divisionId}/${block.splitLabel ?? ""}`;
        pieces.set(key, [...(pieces.get(key) ?? []), block.part]);
      }
      return [...pieces.values()].every((parts) =>
        parts.sort((a, b) => a - b).every((part, i) => part === i + 1)
      );
    },
    { message: "A division's pieces are not numbered 1, 2, 3", path: ["blocks"] }
  );

export type ScheduleInputShape = z.infer<typeof scheduleSchema>;

/**
 * The two things the schedule screen may change about a division.
 *
 * Narrow on purpose. The schedule needs to fix a division's shape and its match
 * times while looking at the day — that is where the consequences are visible —
 * but it has no business being able to write eligibility or a name, and a
 * payload that *could* would eventually be sent one by a stale form.
 */
export const divisionRulesSchema = z.object({
  format: bracketFormatSchema.optional(),
  shiai: shiaiRulesSchema.optional(),
});
