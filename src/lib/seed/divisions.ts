import { RANK_VALUE, type Division } from "@/types";

/**
 * A sample division set: what a fresh `npm run seed` writes, and nothing more.
 *
 * **Sixteen divisions rather than three, on purpose.** A skeleton would seed
 * faster and teach nothing. What a set this size demonstrates is the *shapes*
 * the app supports — round-robin with groups, seeded knockout, a final held
 * inline against one held to the end of the day, team divisions, and youth age
 * bands — so an organizer deciding whether this app can run their taikai can
 * see the answer instead of inferring it. Replace the whole array with your
 * own; nothing in the app depends on any particular entry.
 *
 * **Every division carries a `format`, and that is the difference between this
 * and what the setup wizard generates.** `generateDivisions` produces names,
 * eligibility and shiai but no format, because `proposeFormat` decides that
 * later from entrant counts — which is right for an interview and wrong for a
 * seed, since `missingForBrackets` counts a division without one as not ready
 * to draw. A clone should arrive with a tournament that can be drawn.
 *
 * The `court` on a format is a starting position, not a claim about a hall:
 * `fillEmptyCourts` rewrites it through `formatForCourts` the moment anybody
 * lays out the grid. It is required by `RoundRobinFormat` and `SeededFormat`
 * because `lib/brackets/draw.ts` places matches with it, so it cannot simply
 * be omitted.
 *
 * Three shape notes worth keeping:
 *
 *   - The men's dan divisions are 3 & 4 together and 5 and above, which is a
 *     smaller club's shape: splitting 3 from 4 needs enough of both to fill
 *     two draws, and most clubs do not have it.
 *   - The senior divisions record their age floor as a *note* rather than a
 *     hard `ageMin`, because "around 45 and over" is genuinely how a senior
 *     division tends to be administered and a hard floor would refuse a
 *     44-year-old the organizers meant to admit.
 *   - Two divisions carry exception formats, and both are opt-in rather than
 *     assumed — see `specialRules` and the seeded format in `/admin/info`.
 */

type SeedDivision = Omit<Division, "id" | "year" | "createdAt" | "updatedAt">;

/** 3 minutes, encho, no hantei — the most common adult pattern. */
const threeEncho = { minutes: 3, encho: {}, hantei: false } as const;

export const SEED_DIVISIONS: SeedDivision[] = [
  // ── Youth individual (Court D) ────────────────────────────────────────────
  {
    name: "Freshman Youth",
    shortName: "Freshman",
    kind: "individual",
    order: 10,
    status: "active",
    eligibility: { ageMax: 9, note: "9 years old and under, boys and girls" },
    format: {
      type: "round-robin",
      court: "D",
      groups: 1,
      advancePerGroup: 2,
      knockout: "final",
      finalStage: "inline",
    },
    shiai: {
      minutes: 2,
      encho: false,
      hantei: false,
      final: { minutes: 3, encho: {} },
    },
    specialRules: [],
  },
  {
    name: "Junior Youth",
    kind: "individual",
    order: 20,
    status: "active",
    eligibility: { ageMin: 10, ageMax: 12, note: "10–12 years old, boys and girls" },
    format: {
      // Two groups feeding A1 v B2 / B1 v A2 — the shape a large youth entry takes.
      type: "round-robin",
      court: "D",
      groups: 2,
      advancePerGroup: 2,
      knockout: "semis-and-final",
      finalStage: "inline",
    },
    shiai: {
      minutes: 2,
      encho: false,
      hantei: false,
      semifinal: { minutes: 3, encho: {} },
      final: { minutes: 3, encho: {} },
    },
    specialRules: [],
  },
  {
    name: "Senior Youth, Girls",
    kind: "individual",
    order: 30,
    status: "active",
    eligibility: { gender: ["W"], ageMin: 13, ageMax: 15, note: "13–15 years old" },
    format: {
      type: "round-robin",
      court: "D",
      groups: 1,
      advancePerGroup: 2,
      knockout: "final",
      finalStage: "inline",
    },
    shiai: { minutes: 2, encho: false, hantei: false, final: { minutes: 3, encho: {} } },
    specialRules: [],
  },
  {
    name: "Senior Youth, Boys",
    kind: "individual",
    order: 40,
    status: "active",
    eligibility: { gender: ["M"], ageMin: 13, ageMax: 15, note: "13–15 years old" },
    format: {
      type: "round-robin",
      court: "D",
      groups: 1,
      advancePerGroup: 2,
      knockout: "final",
      finalStage: "inline",
    },
    shiai: { minutes: 2, encho: false, hantei: false, final: { minutes: 3, encho: {} } },
    specialRules: [],
  },

  // ── Women's individual (Court C) ──────────────────────────────────────────
  {
    name: "Women's Kyu",
    kind: "individual",
    order: 50,
    status: "active",
    eligibility: {
      gender: ["W"],
      ageMin: 16,
      rankMax: RANK_VALUE["1-kyu"],
      note: "16 years old and over",
    },
    format: {
      // Exception format. Seeding matches produce a Total Wins / Total Points
      // table, then seeds 1–4 into SF1 (1v4) and SF2 (3v2).
      type: "seeded",
      court: "C",
      seedingMatches: "round-robin",
      seedCount: 4,
      finalStage: "inline",
    },
    shiai: {
      minutes: 3,
      encho: false,
      hantei: true,
      semifinal: { minutes: 3, encho: {}, hantei: false },
      final: { minutes: 3, encho: {}, hantei: false },
    },
    specialRules: [],
  },
  {
    name: "Women's 1–2 Dan",
    kind: "individual",
    order: 60,
    status: "active",
    eligibility: {
      gender: ["W"],
      rankMin: RANK_VALUE["1-dan"],
      rankMax: RANK_VALUE["2-dan"],
    },
    format: {
      type: "single-elim",
      splits: [{ label: "A", court: "C" }],
      finalStage: "inline",
      thirdPlace: false,
    },
    shiai: {
      minutes: 3,
      encho: { minutes: 2 },
      hantei: true,
      semifinal: { minutes: 3, encho: {}, hantei: false },
      final: { minutes: 3, encho: {}, hantei: false },
    },
    specialRules: [],
  },
  {
    name: "Women's 3 Dan and above",
    shortName: "Women's 3 Dan+",
    kind: "individual",
    order: 70,
    status: "active",
    eligibility: { gender: ["W"], rankMin: RANK_VALUE["3-dan"] },
    format: {
      type: "single-elim",
      splits: [{ label: "A", court: "C" }],
      finalStage: "end-of-tournament",
      thirdPlace: false,
    },
    shiai: { ...threeEncho, final: { minutes: 4, encho: {} } },
    specialRules: [],
  },
  {
    name: "Women's Senior",
    kind: "individual",
    order: 80,
    status: "active",
    eligibility: {
      gender: ["W"],
      // 45, not "no limit". Omitting it entirely offered this division to
      // nine-year-olds. The "around" is preserved by the age bands rather than
      // by leaving the field blank: someone answering "18–45 years old"
      // overlaps at exactly 45 and is still offered it, flagged for an
      // organizer, while a child's band does not reach it at all.
      ageMin: 45,
      note: "Around 45 years old and over, open rank",
    },
    format: {
      type: "seeded",
      court: "C",
      seedingMatches: "round-robin",
      seedCount: 4,
      finalStage: "end-of-tournament",
    },
    shiai: {
      minutes: 3,
      encho: false,
      hantei: false,
      semifinal: { minutes: 3, encho: {} },
      final: { minutes: 4, encho: {} },
    },
    specialRules: [],
  },

  // ── Men's individual (Courts A and B) ─────────────────────────────────────
  {
    name: "Men's Kyu",
    kind: "individual",
    order: 90,
    status: "active",
    eligibility: {
      gender: ["M"],
      ageMin: 16,
      rankMax: RANK_VALUE["1-kyu"],
      note: "16 years old and over",
    },
    format: {
      // Split across two courts, the two halves meeting in a cross-court final.
      type: "single-elim",
      splits: [
        { label: "A", court: "A" },
        { label: "B", court: "B" },
      ],
      finalStage: "inline",
      thirdPlace: false,
    },
    shiai: {
      minutes: 3,
      encho: false,
      hantei: true,
      semifinal: { minutes: 3, encho: {}, hantei: false },
      final: { minutes: 3, encho: {}, hantei: false },
    },
    specialRules: [],
  },
  {
    name: "Men's 1–2 Dan",
    kind: "individual",
    order: 100,
    status: "active",
    eligibility: {
      gender: ["M"],
      rankMin: RANK_VALUE["1-dan"],
      rankMax: RANK_VALUE["2-dan"],
    },
    format: {
      type: "single-elim",
      splits: [
        { label: "A", court: "A" },
        { label: "B", court: "B" },
      ],
      finalStage: "inline",
      thirdPlace: false,
    },
    shiai: {
      minutes: 3,
      encho: { minutes: 2 },
      hantei: true,
      semifinal: { minutes: 3, encho: {}, hantei: false },
      final: { minutes: 3, encho: {}, hantei: false },
    },
    specialRules: [],
  },
  {
    name: "Men's 3 & 4 Dan",
    shortName: "Men's 3&4 Dan",
    kind: "individual",
    order: 110,
    status: "active",
    eligibility: {
      gender: ["M"],
      rankMin: RANK_VALUE["3-dan"],
      rankMax: RANK_VALUE["4-dan"],
    },
    format: {
      type: "single-elim",
      splits: [{ label: "A", court: "A" }],
      finalStage: "inline",
      thirdPlace: false,
    },
    shiai: threeEncho,
    specialRules: [],
  },
  {
    name: "Men's 5 Dan and above",
    shortName: "Men's 5 Dan+",
    kind: "individual",
    order: 120,
    status: "active",
    eligibility: { gender: ["M"], rankMin: RANK_VALUE["5-dan"] },
    format: {
      // Four quadrants, one per court, meeting at SF1 / SF2 / Final.
      type: "single-elim",
      splits: [
        { label: "A", court: "A" },
        { label: "B", court: "B" },
        { label: "C", court: "C" },
        { label: "D", court: "D" },
      ],
      finalStage: "end-of-tournament",
      thirdPlace: false,
    },
    shiai: { ...threeEncho, final: { minutes: 4, encho: {} } },
    specialRules: [],
  },
  {
    name: "Men's Senior",
    kind: "individual",
    order: 130,
    status: "active",
    eligibility: { gender: ["M"], ageMin: 50, note: "50 years old and over, open rank" },
    format: {
      type: "single-elim",
      splits: [
        { label: "A", court: "B" },
        { label: "B", court: "B" },
      ],
      finalStage: "end-of-tournament",
      thirdPlace: false,
    },
    shiai: { ...threeEncho, final: { minutes: 4, encho: {} } },
    specialRules: [],
  },

  // ── Teams ─────────────────────────────────────────────────────────────────
  {
    name: "Junior Youth Teams",
    kind: "team",
    order: 140,
    status: "active",
    teamSize: 3,
    eligibility: { ageMax: 12, note: "12 years old and under, boys and girls" },
    format: {
      type: "single-elim",
      splits: [{ label: "A", court: "D" }],
      finalStage: "inline",
      thirdPlace: false,
    },
    shiai: { minutes: 2, encho: false, hantei: false, final: { minutes: 3, encho: false } },
    // A two-person team may play one member twice at a −2 penalty.
    // Left OFF here: it is a decision for each year, made before brackets are
    // generated, not a standing rule. Turn it on in Divisions if it applies.
    specialRules: [],
  },
  {
    name: "Senior Youth Teams",
    kind: "team",
    order: 150,
    status: "active",
    teamSize: 3,
    eligibility: { ageMin: 13, ageMax: 15, note: "13–15 years old, boys and girls" },
    format: {
      type: "single-elim",
      splits: [{ label: "A", court: "D" }],
      finalStage: "inline",
      thirdPlace: false,
    },
    shiai: { minutes: 2, encho: false, hantei: false, final: { minutes: 3, encho: false } },
    specialRules: [],
  },
  {
    name: "Teams",
    shortName: "Adult Teams",
    kind: "team",
    order: 160,
    status: "active",
    teamSize: 5,
    eligibility: { note: "Mixed men and women, 5-person team" },
    format: {
      type: "single-elim",
      splits: [
        { label: "A", court: "A" },
        { label: "B", court: "B" },
        { label: "C", court: "C" },
        { label: "D", court: "D" },
      ],
      finalStage: "end-of-tournament",
      thirdPlace: false,
    },
    shiai: { minutes: 3, encho: false, hantei: false },
    specialRules: [],
  },
];
