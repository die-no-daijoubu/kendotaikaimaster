import { z } from "zod";

import type { PriceItem } from "@/types";
import type { SeedDojo } from "@/lib/seed/dojos";
import {
  PRESETS,
  generateDivisions,
  presetById,
  ruleProblems,
  type SeedDivision,
} from "@/lib/setup/presets";

/** Named in the error when a config asks for a preset that does not exist. */
const PRESET_IDS = PRESETS.map((p) => p.id);

/**
 * `taikai.config.json` — the one file an organizer edits instead of TypeScript.
 *
 * Pure. `npm run verify:config` exercises every rule below without a server or
 * a Firebase project, which is the point: the failure this prevents is a
 * tournament seeded with a price pointing at a day that does not exist, found
 * in February by somebody who cannot read a stack trace.
 *
 * **It is an overlay, not a replacement.** Every section is optional and
 * anything omitted keeps the sample value from `src/lib/seed/`. That is what
 * lets the file start as four lines — a name and some dates — and grow only if
 * the organizer needs it to.
 *
 * **Arrays replace wholesale; they are never merged by id.** Giving `venues`
 * means giving *all* your venues. Merging by id reads as a convenience and
 * behaves as a trap: the sample venue you forgot to mention stays in your
 * tournament, and the first sign is a competitor driving to it.
 *
 * **Divisions are rules here, never hand-written division objects.** A division
 * carries match formats, shiai timing, eligibility bands and per-division
 * special rules, and a half-specified one writes data the app then has to cope
 * with. Rules cannot be half-specified — they either generate a division or
 * they do not — so the config carries the rules and
 * `src/lib/setup/presets.ts` generates from them. Omit the block entirely and
 * the sample set in `src/lib/seed/divisions.ts` is kept. Fine tuning after
 * generation is `/admin/divisions`, which validates as you go.
 */

const DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A date must look like "2026-04-19"');
const TIME = z.string().regex(/^\d{2}:\d{2}$/, 'A time must look like "08:30"');
const ID = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "An id must be lowercase letters, digits and hyphens");
/**
 * Whether the platform recognises this as a time zone.
 *
 * `Intl` is the only list that is actually right, and it is already here.
 * A pattern would accept "America/Springfield", which is well-formed and not a
 * place.
 */
function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const HEX = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'A colour must look like "#2E3766"');
const CENTS = z
  .number()
  .int("Money is whole cents — 2500, not 25.00")
  .nonnegative();

/**
 * An optional answer, where a blank one means "not answered".
 *
 * Every optional text field in the setup wizard is a text input, and a text
 * input that has been typed into and cleared holds `""`, not nothing. Without
 * this, `""` reaches `.url()` or `.email()` as a *present* value and fails —
 * so leaving the logo field blank made the last step of the wizard refuse to
 * write anything, with zod's bare "Invalid URL" and no field named. The wizard
 * was unusable and the message pointed at nothing.
 *
 * Applied at the schema rather than at each `onChange` on purpose: a
 * hand-written `taikai.config.json` with `"logoUrl": ""` means the same thing
 * as one that omits the line, and there is no reading of a blank string where
 * refusing the whole document is the helpful answer.
 */
const blankIsAbsent = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema);

/**
 * One competitive band, matching `Band` in `src/lib/setup/presets.ts`.
 *
 * Declared here as well as there for the same reason `schemas.ts` restates
 * `types/index.ts`: the type says what the code expects, the schema says what a
 * file on disk is allowed to contain, and only one of those can reject a
 * hand-edited JSON document.
 */
const bandSchema = z.object({
  id: ID,
  label: z.string().min(1).max(60),
  ageMin: z.number().int().nonnegative().optional(),
  ageMax: z.number().int().nonnegative().optional(),
  rankMin: z.number().int().optional(),
  rankMax: z.number().int().optional(),
  note: z.string().max(200).optional(),
  gender: z.enum(["open", "split", "women", "men"]),
});

const divisionRulesSchema = z.object({
  youth: z.array(bandSchema),
  adult: z.array(bandSchema),
  senior: z.array(bandSchema),
  teams: z.object({
    enabled: z.boolean(),
    youth: z.boolean(),
    adult: z.boolean(),
    // `Division.teamSize` is `3 | 5`; lineup, ordering and scoring all assume
    // one of the two named kendo formats. A four-person team is not a small five.
    //
    // One size per age group, because youth teams of three alongside adult
    // teams of five is ordinary and a single number could not say it.
    adultSize: z.union([z.literal(3), z.literal(5)]),
    youthSize: z.union([z.literal(3), z.literal(5)]),
  }),
});

export const taikaiConfigSchema = z
  .object({
    /** Ignored at runtime; lets an editor offer completion. */
    $schema: z.string().optional(),

    year: z.string().regex(/^\d{4}$/, 'A year must look like "2026"').optional(),

    event: z
      .object({
        name: blankIsAbsent(z.string().min(1).max(60).optional()),
        longName: blankIsAbsent(z.string().min(1).max(160).optional()),
        organiser: blankIsAbsent(z.string().min(1).max(120).optional()),
        contactEmail: blankIsAbsent(z.string().email().optional()),
        siteUrl: blankIsAbsent(z.string().url().optional()),
        /**
         * A link to an image, not an upload.
         *
         * Firebase Storage would mean a new service, a new set of security
         * rules and an image-handling story, for a field most clubs can answer
         * with a link they already have. Self-hosters who would rather not
         * depend on somebody else's host can still drop a file in `public/` and
         * point at it.
         */
        logoUrl: blankIsAbsent(z.string().url().optional()),
        tournamentNumber: z.number().int().positive().optional(),
        seminarNumber: z.number().int().positive().optional(),
        /**
         * The hall's own time zone, as an IANA name.
         *
         * Every printed time on the schedule is rendered in it, and getting
         * it wrong is wrong on the paper somebody is holding with nothing to
         * warn you — the times still look like times. Validated against the
         * platform's own zone list rather than a pattern, because
         * "America/Springfield" has the right shape and does not exist.
         *
         * Not an offset: an offset is wrong for half the year.
         */
        timeZone: blankIsAbsent(
          z
            .string()
            .refine(isTimeZone, 'Not a time zone — use an IANA name like "Europe/London"')
            .optional()
        ),
      })
      .optional(),

    /**
     * Written into `globals.css` by `npm run apply` as the compiled default,
     * AND onto `settings.brand` by the seed so the running app can override it
     * without a rebuild. Both halves or neither — one colour cannot be
     * rendered as a pair.
     */
    brand: z.object({ primary: HEX.optional(), accent: HEX.optional() }).optional(),

    venues: z
      .array(z.object({ id: ID, name: z.string().min(1), address: z.string().min(1) }))
      .optional(),

    days: z
      .array(
        z.object({
          id: ID,
          label: z.string().min(1),
          date: DATE,
          kind: z.enum(["seminar", "tournament", "shinsa"]),
          // A promotion exam running alongside a seminar or tournament day.
          // Independent of `kind`, which is what the day *is*.
          hasShinsa: z.boolean().optional(),
          venueId: ID.optional(),
          doorsOpen: TIME.optional(),
          startsAt: TIME.optional(),
          endsAt: TIME.optional(),
          note: z.string().max(300).optional(),
        })
      )
      .optional(),

    ageCutoffDate: DATE.optional(),

    /**
     * How the age question is asked, if this deployment wants to change it.
     *
     * **Absent means the seed's own list**, which is one option per year from 5
     * to 99 — an exact age, because `checkEligibility` treats a range as
     * *uncertain* and flags it for an organizer against every division whose
     * floor falls inside it. A 30-year-old who answered "18–45" was queried
     * against Women's Senior for no reason anybody could see.
     *
     * It is configurable because bands are still supported and a federation
     * that genuinely asks that way should not have to patch the seed. It is
     * *here*, rather than only in `SEED_SETTINGS`, for a duller reason: an
     * event seeded before the seed changed, or copied forward from one, keeps
     * whatever it was written with — `copyYear` carries `ageOptions` across
     * verbatim, deliberately, because a re-skinned deployment's question is not
     * the sample's. Without this there was no supported way to correct such an
     * event short of editing Firestore by hand.
     */
    ageOptions: z
      .array(
        z.object({
          id: ID,
          label: z.string().min(1).max(60),
          minYears: z.int().min(0).max(120),
          // Absent is open-ended — "50+ years old" — and is the one shape a
          // per-year list never produces.
          maxYears: z.int().min(0).max(120).optional(),
          order: z.int(),
        })
      )
      .min(1)
      .max(120)
      .optional(),
    courts: z.array(z.string().regex(/^[A-Z]$/, "A court is a single capital letter")).optional(),
    hostDojoIds: z.array(z.string()).optional(),

    /**
     * Who may create a registration.
     *
     * Stored from the day it is asked, and honoured only where that is cheap.
     * Dojo-creates-registrations is a second registration path with its own
     * permission and payment story; recording the answer now means the app does
     * not have to guess later. See `docs/DESIGN-SETUP-WIZARD.md`.
     */
    /**
     * The organisation-specific half of the published privacy notice.
     *
     * Here rather than under `event` because it answers a different question.
     * `event.organiser` is who is *putting on* the tournament and goes on the
     * flyer; this is who is legally answerable for the personal data, which
     * outlives the tournament and may not be the same body — a club running an
     * event under a federation's insurance is the ordinary case.
     *
     * Every field optional, and an unanswered one is reported by `/privacy` on
     * the page rather than filled in with something plausible. See
     * `lib/privacy-notice.ts` for why that refusal is the point.
     */
    privacy: z
      .object({
        entityName: blankIsAbsent(z.string().min(1).max(160).optional()),
        entityAddress: blankIsAbsent(z.string().min(1).max(300).optional()),
        /**
         * Free text, never a number of months. The honest answer for a minor is
         * conditional on their age, and it is the answer most likely to have
         * come from a lawyer or an insurer — whose words should survive into
         * the page rather than being rounded to an integer.
         */
        waiverRetention: blankIsAbsent(z.string().min(1).max(300).optional()),
        generalRetention: blankIsAbsent(z.string().min(1).max(300).optional()),
        lastReviewed: blankIsAbsent(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      })
      .optional(),

    /**
     * Which questions the registration form asks — see `CollectionPolicy`.
     *
     * Omit the block, or omit a key, to keep asking: the default has to
     * reproduce what every event before this setting existed did.
     */
    collect: z
      .object({
        address: z.boolean().optional(),
        phone: z.boolean().optional(),
      })
      .optional(),

    registrationMode: z.enum(["individual", "dojo", "both"]).optional(),

    /**
     * How a dojo-entered person's signature is captured.
     *
     * Only means anything when `registrationMode` lets a club enter people, and
     * it is stored rather than inferred from that: an event that switches to
     * dojo entry in September should not silently acquire whichever waiver
     * policy the default happened to be. `lib/dojo-entry.ts` holds what an
     * absence means and why it is the electronic one.
     */
    dojoEntryWaiver: z.enum(["electronic", "paper"]).optional(),

    /**
     * How a club hands its members over — see `DojoEntryMethod`.
     *
     * Exclusive with itself by construction: an event is one or the other, so a
     * club cannot both type people in and send a file for the same people.
     */
    dojoEntryMethod: z.enum(["form", "spreadsheet"]).optional(),

    /**
     * Divisions as **rules**, never as hand-written division objects.
     *
     * A division carries match formats, shiai timing, eligibility bands and
     * special rules, and a half-specified one writes data the rest of the app
     * then has to cope with. Rules cannot be half-specified: they either
     * generate a division or they do not. `src/lib/setup/presets.ts` is the
     * generator, and it is the same one the setup wizard uses.
     */
    divisions: z
      .object({
        /** Starting point. Ignored when `rules` is given. */
        preset: z.string().optional(),
        rules: divisionRulesSchema.optional(),
        /** Keys from `divisionKey()`, removed after generation. */
        exclude: z.array(z.string()).optional(),
      })
      .optional(),

    registrationWindows: z
      .array(
        z.object({
          id: ID,
          label: z.string().min(1),
          opensAt: DATE,
          closesAt: DATE,
          lateFeePerEvent: CENTS,
          mealsEnabled: z.boolean(),
          allowedDayIds: z.array(ID),
        })
      )
      .optional(),

    feeWaiver: z
      .object({
        enabled: z.boolean(),
        includesMeals: z.boolean(),
        minRankValue: z.number().int(),
        note: z.string().max(400),
      })
      .optional(),

    prices: z
      .array(
        z.object({
          id: ID,
          label: z.string().min(1),
          kind: z.string().min(1),
          amountCents: CENTS,
          youthAmountCents: CENTS.optional(),
          youthMaxAge: z.number().int().positive().optional(),
          dayIds: z.array(ID).optional(),
          active: z.boolean(),
          order: z.number().int(),
        })
      )
      .optional(),

    dojos: z
      .array(
        z.object({
          abbrev: z.string().min(1).max(8),
          name: z.string().min(1),
          host: z.boolean().optional(),
          note: z.string().max(300).optional(),
        })
      )
      .optional(),
  })
  .strict();

export type TaikaiConfig = z.infer<typeof taikaiConfigSchema>;

/** What the seed actually writes, after the overlay is applied. */
export interface SeedInputs {
  year: string;
  // Kept loose on purpose: the settings object carries fields this file has no
  // opinion about (phase, published flags), and they pass straight through.
  settings: Record<string, unknown>;
  prices: PriceItem[];
  feeWaiver: Record<string, unknown>;
  dojos: SeedDojo[];
  divisions: SeedDivision[];
}

/**
 * Lay a config over the sample data.
 *
 * `year` propagates into `settings.year`, because two places disagreeing about
 * which tournament this is would be invisible until a registration landed in
 * the wrong one. It does **not** rewrite any date: a date is a fact about your
 * event, and a silently shifted one is worse than an obviously wrong one.
 * `configProblems` reports dates that do not sit in the year instead.
 */
export function applyConfig(defaults: SeedInputs, config: TaikaiConfig): SeedInputs {
  const year = config.year ?? defaults.year;
  const e = config.event ?? {};

  const settings: Record<string, unknown> = { ...defaults.settings, year };

  if (e.tournamentNumber != null) settings.tournamentNumber = e.tournamentNumber;
  if (e.seminarNumber != null) settings.seminarNumber = e.seminarNumber;
  if (e.contactEmail != null) settings.contactEmail = e.contactEmail;
  if (config.venues) settings.venues = config.venues;
  if (config.days) settings.days = config.days;
  if (config.ageCutoffDate) settings.ageCutoffDate = config.ageCutoffDate;
  if (config.ageOptions) settings.ageOptions = config.ageOptions;
  if (config.courts) settings.courts = config.courts;
  if (config.hostDojoIds) settings.hostDojoIds = config.hostDojoIds;
  if (config.registrationWindows) settings.registrationWindows = config.registrationWindows;
  // Only when something was actually answered. Writing an empty object would
  // make `settings.privacy` present and every field inside it undefined, which
  // Firestore rejects and which `/privacy` would read as "configured" anyway.
  if (config.privacy && Object.values(config.privacy).some((v) => v != null)) {
    settings.privacy = config.privacy;
  }
  if (config.collect) settings.collect = config.collect;
  if (config.registrationMode) settings.registrationMode = config.registrationMode;
  if (config.dojoEntryWaiver) settings.dojoEntryWaiver = config.dojoEntryWaiver;
  if (config.dojoEntryMethod) settings.dojoEntryMethod = config.dojoEntryMethod;
  // Both halves or neither: one colour without the other cannot be rendered as a
  // pair, and a half-applied palette is worse than the default one.
  if (config.brand?.primary && config.brand?.accent) {
    settings.brand = { primary: config.brand.primary, accent: config.brand.accent };
  }

  return {
    year,
    settings,
    prices: (config.prices as PriceItem[] | undefined) ?? defaults.prices,
    feeWaiver: config.feeWaiver ?? defaults.feeWaiver,
    dojos: config.dojos ?? defaults.dojos,
    divisions: divisionsFrom(config) ?? defaults.divisions,
  };
}

/**
 * The divisions a config asks for, or `null` to keep the sample set.
 *
 * `rules` wins over `preset`, because a preset is only ever a starting point —
 * once somebody has adjusted the rules, re-reading the preset would throw their
 * adjustment away. A `preset` naming nothing is left to `configProblems` to
 * report rather than silently falling back, which would hand somebody the
 * sample divisions under a name they chose deliberately.
 */
function divisionsFrom(config: TaikaiConfig): SeedDivision[] | null {
  const spec = config.divisions;
  if (!spec) return null;

  const rules = spec.rules ?? presetById(spec.preset ?? "")?.rules;
  if (!rules) return null;

  return generateDivisions(rules, spec.exclude ?? []).map((d) => d.division);
}

interface Ref {
  id: string;
}

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
  }
  return [...dupes];
}

/**
 * Everything wrong with the **merged** result, in the order a person would fix
 * it. Empty means it is safe to seed.
 *
 * Checking the merge rather than the file is the whole reason this is worth
 * having. Overriding `days` without touching `prices` is valid JSON, passes the
 * schema, and leaves a price selling entry to a day that no longer exists —
 * which surfaces as a registration form that takes money for nothing.
 */
export function configProblems(seed: SeedInputs, config?: TaikaiConfig): string[] {
  const problems: string[] = [];
  const s = seed.settings;

  // Spec-level checks, which need the config rather than the merged result: a
  // preset naming nothing would otherwise fall through to the sample divisions
  // under a name somebody chose deliberately.
  const spec = config?.divisions;
  if (spec) {
    if (spec.preset && !presetById(spec.preset) && !spec.rules) {
      const known = PRESET_IDS.join(", ");
      problems.push(`divisions.preset: "${spec.preset}" is not a preset. Known presets: ${known}.`);
    }
    const rules = spec.rules ?? presetById(spec.preset ?? "")?.rules;
    if (rules) {
      for (const p of ruleProblems(rules)) problems.push(`divisions: ${p}`);
    }
  }

  if (!seed.divisions.length) {
    problems.push("divisions: this would create no divisions at all — nobody could enter.");
  }
  for (const dupe of duplicates(seed.divisions.map((d) => d.name))) {
    problems.push(`divisions: two divisions are both called "${dupe}".`);
  }

  const venues = (s.venues as Ref[] | undefined) ?? [];
  const days = (s.days as (Ref & { date: string; venueId?: string })[] | undefined) ?? [];
  const windows =
    (s.registrationWindows as
      | (Ref & { opensAt: string; closesAt: string; allowedDayIds: string[] })[]
      | undefined) ?? [];
  const courts = (s.courts as string[] | undefined) ?? [];

  const venueIds = new Set(venues.map((v) => v.id));
  const dayIds = new Set(days.map((d) => d.id));
  const dojoAbbrevs = new Set(seed.dojos.map((d) => d.abbrev));

  if (!days.length) problems.push("days: at least one day is needed.");
  if (!windows.length)
    problems.push("registrationWindows: at least one window is needed, or nobody can enter.");
  if (!courts.length) problems.push("courts: at least one court is needed.");
  if (!seed.dojos.length) problems.push("dojos: at least one dojo is needed.");

  for (const [label, ids] of [
    ["venues", venues.map((v) => v.id)],
    ["days", days.map((d) => d.id)],
    ["registrationWindows", windows.map((w) => w.id)],
    ["prices", seed.prices.map((p) => p.id)],
    ["dojos", seed.dojos.map((d) => d.abbrev)],
  ] as const) {
    for (const dupe of duplicates([...ids])) {
      problems.push(`${label}: "${dupe}" appears twice. Ids must be unique.`);
    }
  }

  for (const d of days) {
    if (d.venueId && !venueIds.has(d.venueId)) {
      problems.push(`days."${d.id}": venueId "${d.venueId}" is not in venues.`);
    }
    if (!d.date.startsWith(`${seed.year}-`)) {
      problems.push(`days."${d.id}": date ${d.date} is not in ${seed.year}.`);
    }
  }

  for (const w of windows) {
    if (w.closesAt < w.opensAt) {
      problems.push(`registrationWindows."${w.id}": closesAt ${w.closesAt} is before opensAt ${w.opensAt}.`);
    }
    for (const id of w.allowedDayIds) {
      if (!dayIds.has(id)) {
        problems.push(`registrationWindows."${w.id}": allowedDayIds names "${id}", which is not a day.`);
      }
    }
  }

  for (const p of seed.prices) {
    for (const id of p.dayIds ?? []) {
      if (!dayIds.has(id)) {
        problems.push(`prices."${p.id}": dayIds names "${id}", which is not a day.`);
      }
    }
    // Youth cheaper than adult is the direction every real price list runs. The
    // reverse is a transposition, and it charges a twelve-year-old more.
    if (p.youthAmountCents != null && p.youthAmountCents > p.amountCents) {
      problems.push(
        `prices."${p.id}": youth price ${p.youthAmountCents} is higher than the adult price ${p.amountCents}.`
      );
    }
  }

  for (const id of (s.hostDojoIds as string[] | undefined) ?? []) {
    if (!dojoAbbrevs.has(id)) {
      problems.push(`hostDojoIds: "${id}" is not one of your dojos.`);
    }
  }

  return problems;
}
