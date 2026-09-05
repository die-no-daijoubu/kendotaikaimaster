import { RANK_VALUE, type Division } from "@/types";

/**
 * Division sets, as a preset you pick and then a set of rules you adjust.
 *
 * Pure. `npm run verify:setup` exercises every rule below without a server.
 *
 * **Why both halves.** Organizers do not think in cross-products. They think
 * "the usual, minus Women's Senior", so a preset has to be the starting point.
 * But every event differs slightly, and a fixed list leaves anyone whose event
 * is not one of three shapes with nothing to do — so the *rules* behind the
 * preset are exposed too, and changing one regenerates the set.
 *
 * **What this deliberately does not decide.** Court assignment, split brackets,
 * per-division shiai timing beyond a default, lineup composition and tiebreak
 * order. Those are `/admin/divisions` and `/admin/schedule`, they are edited
 * once somebody has seen a draw, and asking them cold — before an organizer has
 * run anything — produces guesses that then look like decisions.
 */

export type SeedDivision = Omit<Division, "id" | "year" | "createdAt" | "updatedAt">;

/** One competitive band, before the gender split is applied. */
export interface Band {
  /** Stable key, so removing a division survives a rule change. */
  id: string;
  /** What it is called, before any "Men's"/"Women's" prefix. */
  label: string;
  ageMin?: number;
  ageMax?: number;
  rankMin?: number;
  rankMax?: number;
  /** Free text for what the numbers cannot say. */
  note?: string;
  /**
   * How many divisions this band becomes, and for whom.
   *
   * This was a boolean — split, or open — which could not describe an event
   * running a Women's Kyu and no Men's Kyu, and there are events that do.
   */
  gender: BandGender;
}

/**
 * What a band expands into.
 *
 *   - `open`   one division, anybody
 *   - `split`  two, a Women's and a Men's
 *   - `women`  one, women only
 *   - `men`    one, men only
 */
export type BandGender = "open" | "split" | "women" | "men";

export interface DivisionRules {
  /** Age-banded, youngest first. */
  youth: Band[];
  /** Grade-banded adults. */
  adult: Band[];
  /** Age-banded, open rank. Empty if the event runs none. */
  senior: Band[];
  teams: {
    enabled: boolean;
    youth: boolean;
    adult: boolean;
    /**
     * People per team, per age group. **Three or five, not any number** —
     * `Division.teamSize` is typed `3 | 5`, and the lineup, ordering and
     * scoring code all assume one of the two named kendo formats.
     *
     * Two fields rather than one, because youth teams of three alongside
     * adult teams of five is an ordinary arrangement and a single size could
     * not describe it.
     */
    adultSize: 3 | 5;
    youthSize: 3 | 5;
  };
}

/**
 * The shiai every generated division starts with.
 *
 * Three minutes with encho is the ordinary kendo individual match. It is a
 * starting value and is meant to be corrected per division — which is exactly
 * why it is one constant here rather than a question in the wizard.
 */
const DEFAULT_SHIAI: SeedDivision["shiai"] = {
  minutes: 3,
  encho: {},
  hantei: false,
};

const YOUTH_SHIAI: SeedDivision["shiai"] = {
  minutes: 2,
  encho: false,
  hantei: true,
};

export interface Preset {
  id: string;
  label: string;
  description: string;
  rules: DivisionRules;
}

const STANDARD_YOUTH: Band[] = [
  { id: "youth-u9", label: "Freshman Youth", ageMax: 9, note: "9 years old and under", gender: "open" },
  { id: "youth-10-12", label: "Junior Youth", ageMin: 10, ageMax: 12, gender: "open" },
  { id: "youth-13-15", label: "Senior Youth", ageMin: 13, ageMax: 15, gender: "split" },
];

const STANDARD_ADULT: Band[] = [
  { id: "kyu", label: "Kyu", rankMax: RANK_VALUE["1-kyu"], note: "16 years old and over", gender: "split" },
  { id: "1-2-dan", label: "1–2 Dan", rankMin: RANK_VALUE["1-dan"], rankMax: RANK_VALUE["2-dan"], gender: "split" },
  { id: "3-dan", label: "3 Dan", rankMin: RANK_VALUE["3-dan"], rankMax: RANK_VALUE["3-dan"], gender: "open" },
  { id: "4-dan-up", label: "4 Dan and above", rankMin: RANK_VALUE["4-dan"], gender: "open" },
];

const STANDARD_SENIOR: Band[] = [
  { id: "senior", label: "Senior", ageMin: 45, note: "Around 45 years old and over, open rank", gender: "split" },
];

export const PRESETS: Preset[] = [
  {
    id: "standard",
    label: "A standard taikai",
    description:
      "Youth by age, adults by grade, a senior division, and five-person teams. The shape most kendo tournaments run.",
    rules: {
      youth: STANDARD_YOUTH,
      adult: STANDARD_ADULT,
      senior: STANDARD_SENIOR,
      teams: { enabled: true, youth: true, adult: true, adultSize: 5, youthSize: 5 },
    },
  },
  {
    id: "youth",
    label: "Youth only",
    description: "Age divisions and youth teams. No adult grades, no senior division.",
    rules: {
      youth: STANDARD_YOUTH,
      adult: [],
      senior: [],
      teams: { enabled: true, youth: true, adult: false, adultSize: 5, youthSize: 3 },
    },
  },
  {
    id: "teams",
    label: "Teams only",
    description: "No individual divisions at all — one team competition.",
    rules: {
      youth: [],
      adult: [],
      senior: [],
      teams: { enabled: true, youth: false, adult: true, adultSize: 5, youthSize: 3 },
    },
  },
];

export function presetById(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/**
 * A stable id for a band-and-gender pair.
 *
 * Stable is the whole point: `exclude` in the draft holds these, so an
 * organizer who removes Women's Senior and then changes an unrelated age band
 * does not get it back.
 */
export function divisionKey(band: Band, gender: "mens" | "womens" | "open"): string {
  return gender === "open" ? band.id : `${band.id}-${gender}`;
}

function titleFor(band: Band, gender: "mens" | "womens" | "open"): string {
  if (gender === "open") return band.label;
  return `${gender === "mens" ? "Men's" : "Women's"} ${band.label}`;
}

function eligibilityFor(band: Band, gender: "mens" | "womens" | "open"): SeedDivision["eligibility"] {
  const e: SeedDivision["eligibility"] = {};
  if (gender !== "open") e.gender = [gender === "mens" ? "M" : "W"];
  if (band.ageMin != null) e.ageMin = band.ageMin;
  if (band.ageMax != null) e.ageMax = band.ageMax;
  if (band.rankMin != null) e.rankMin = band.rankMin as never;
  if (band.rankMax != null) e.rankMax = band.rankMax as never;
  if (band.note) e.note = band.note;
  return e;
}

/**
 * Turn rules into divisions.
 *
 * Order is youth, then adults by grade, then senior, then teams — the order a
 * program prints them in, which is also the order a day runs. `order` is spaced
 * by ten so a division inserted later does not require renumbering everything.
 *
 * `exclude` is applied last, by key, so it survives a rule edit.
 */
export function generateDivisions(
  rules: DivisionRules,
  exclude: readonly string[] = []
): { key: string; division: SeedDivision }[] {
  const out: { key: string; division: SeedDivision }[] = [];
  const skip = new Set(exclude);
  let order = 10;

  const push = (band: Band, gender: "mens" | "womens" | "open", youth: boolean) => {
    const key = divisionKey(band, gender);
    if (skip.has(key)) return;
    out.push({
      key,
      division: {
        name: titleFor(band, gender),
        shortName: band.label,
        kind: "individual",
        order,
        status: "active",
        eligibility: eligibilityFor(band, gender),
        shiai: youth ? YOUTH_SHIAI : DEFAULT_SHIAI,
        specialRules: [],
      } as SeedDivision,
    });
    order += 10;
  };

  const expand = (bands: Band[], youth: boolean) => {
    for (const band of bands) {
      // Women's first in a split, which is the order a printed program uses.
      if (band.gender === "split") {
        push(band, "womens", youth);
        push(band, "mens", youth);
      } else if (band.gender === "women") {
        push(band, "womens", youth);
      } else if (band.gender === "men") {
        push(band, "mens", youth);
      } else {
        push(band, "open", youth);
      }
    }
  };

  expand(rules.youth, true);
  expand(rules.adult, false);
  expand(rules.senior, false);

  if (rules.teams.enabled) {
    const teamBands: { key: string; label: string }[] = [];
    if (rules.teams.youth) teamBands.push({ key: "teams-youth", label: "Youth Teams" });
    if (rules.teams.adult) teamBands.push({ key: "teams-adult", label: "Teams" });

    for (const t of teamBands) {
      if (skip.has(t.key)) continue;
      out.push({
        key: t.key,
        division: {
          name: t.label,
          shortName: t.label,
          kind: "team",
          order,
          status: "active",
          eligibility: t.key === "teams-youth" ? { ageMax: 15 } : {},
          shiai: DEFAULT_SHIAI,
          specialRules: [],
          teamSize: t.key === "teams-youth" ? rules.teams.youthSize : rules.teams.adultSize,
        } as SeedDivision,
      });
      order += 10;
    }
  }

  return out;
}

/** Problems with a rule set, in the order somebody would fix them. */
export function ruleProblems(rules: DivisionRules): string[] {
  const problems: string[] = [];
  const all = [...rules.youth, ...rules.adult, ...rules.senior];

  const seen = new Set<string>();
  for (const b of all) {
    if (seen.has(b.id)) problems.push(`Two bands share the id "${b.id}".`);
    seen.add(b.id);
    if (!b.label.trim()) problems.push(`A band has no name.`);
    if (b.ageMin != null && b.ageMax != null && b.ageMin > b.ageMax) {
      problems.push(`"${b.label}": minimum age ${b.ageMin} is above the maximum ${b.ageMax}.`);
    }
    if (b.rankMin != null && b.rankMax != null && b.rankMin > b.rankMax) {
      problems.push(`"${b.label}": the lowest grade is above the highest.`);
    }
  }

  if (rules.teams.enabled) {
    for (const [who, size] of [
      ["Adult", rules.teams.adultSize],
      ["Youth", rules.teams.youthSize],
    ] as const) {
      if (size !== 3 && size !== 5) {
        problems.push(
          `${who} teams are three or five people — the lineup and scoring code knows no other shape.`
        );
      }
    }
    if (!rules.teams.youth && !rules.teams.adult) {
      problems.push("Teams are on, but neither youth nor adult teams are selected.");
    }
  }

  if (!all.length && !rules.teams.enabled) {
    problems.push("This would create no divisions at all — nobody could enter.");
  }

  return problems;
}
