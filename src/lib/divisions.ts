import {
  RANK_LABEL,
  RANK_VALUE,
  type BracketFormat,
  type CourtId,
  type Division,
  type DivisionEligibility,
  type RankValue,
  type MatchStage,
  type ShiaiRule,
  type ShiaiRules,
} from "@/types";

/**
 * Human-readable descriptions of a division's rules.
 *
 * Pure — no React, no Firestore. The admin tables, the public divisions page
 * and the printed program all render from these, so a division cannot describe
 * itself one way to an organizer and another way to a competitor.
 */

function gradeLabelFor(value: RankValue): string {
  const entry = Object.entries(RANK_VALUE).find(([, v]) => v === value);
  return entry ? RANK_LABEL[entry[0] as keyof typeof RANK_LABEL] : String(value);
}

/** "Women · 16 and over · up to 1 Kyu" */
/**
 * "Men's 4 Dan and above" -> "mens-4-dan-and-above".
 *
 * The one definition. `scripts/seed.mjs`, `lib/mutations.ts` and the setup
 * wizard all write divisions and must agree on the id, because a second
 * implementation that drifts does not error — it creates a duplicate division
 * beside the first, and both show on the public page.
 */
export function divisionId(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function formatEligibility(e: DivisionEligibility): string {
  const parts: string[] = [];

  if (e.gender?.length && !e.gender.includes("open")) {
    parts.push(e.gender.map((g) => (g === "M" ? "Men" : "Women")).join(" & "));
  }

  if (e.ageMin != null && e.ageMax != null) parts.push(`${e.ageMin}–${e.ageMax} years`);
  else if (e.ageMin != null) parts.push(`${e.ageMin} and over`);
  else if (e.ageMax != null) parts.push(`${e.ageMax} and under`);

  if (e.rankMin != null && e.rankMax != null) {
    parts.push(
      e.rankMin === e.rankMax
        ? gradeLabelFor(e.rankMin)
        : `${gradeLabelFor(e.rankMin)}–${gradeLabelFor(e.rankMax)}`
    );
  } else if (e.rankMin != null) parts.push(`${gradeLabelFor(e.rankMin)} and above`);
  else if (e.rankMax != null) parts.push(`up to ${gradeLabelFor(e.rankMax)}`);

  return parts.join(" · ") || "Open";
}

/**
 * What is still missing before this division can have a bracket built.
 *
 * Empty means ready. Registration never consults this — see the note on
 * `Division.format` — but the brackets screen refuses to generate without it,
 * and `/admin/divisions` shows it so the gap is visible in February rather
 * than discovered on the Saturday night before the tournament.
 */
export function missingForBrackets(division: Division): string[] {
  const missing: string[] = [];
  if (!division.format) missing.push("format");
  if (!division.shiai) missing.push("match times");
  if (division.kind === "team" && !division.teamSize) missing.push("team size");
  return missing;
}

export function bracketReady(division: Division): boolean {
  return missingForBrackets(division).length === 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Youth, and how many fit on a team
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What the eligibility rule needs to answer any of the questions below.
 *
 * Exported, because `dojo-teams.ts`'s `teamMin` takes the same shape
 * `teamCap` does, and the two must not drift into asking for different
 * things about a division.
 */
export type AgeBounded = { eligibility?: { ageMin?: number; ageMax?: number } };

/**
 * A youth division, from its own eligibility rather than its name.
 *
 * `ageMax` is the whole test: every adult division either has no upper bound or
 * is a seniors division with a floor. Named divisions drift year to year — the
 * A form can say "Sophomore Youth" where the program says "Freshman" — and the
 * eligibility rule does not.
 *
 * **This was three copies before it was one.** `schedule-plan.ts` and
 * `schedule-rules.ts` each declared it privately, and needed a
 * fourth for team caps. Three implementations of "is this a children's
 * division" is three chances to disagree about a thirteen-year-old.
 */
export function isYouthDivision(division: AgeBounded): boolean {
  return (division.eligibility?.ageMax ?? 99) <= 17;
}

/**
 * Team caps, per **five for adults, three for youth.**
 *
 * One statement of the rule, read by the dojo portal, `/admin/teams` and the
 * rep-side team builder. Anywhere that lets somebody put a person on a team has
 * to ask this and no other question, or the two screens refuse different things
 * and an organizer learns not to believe either.
 */
export const ADULT_TEAM_CAP = 5;
export const YOUTH_TEAM_CAP = 3;

/**
 * How many may stand on one team in this division.
 *
 * `teamSize` wins when it is set, because an organizer set it deliberately on
 * `/admin/divisions` and this is not the screen to overrule them. It is
 * optional on `Division` — a division can exist for months before anybody
 * decides its format — so the cap falls back to the rule rather than to a
 * number that would let a sixth person on while the field is blank.
 */
export function teamCap(division: Pick<Division, "teamSize"> & AgeBounded): number {
  return division.teamSize ?? (isYouthDivision(division) ? YOUTH_TEAM_CAP : ADULT_TEAM_CAP);
}

/**
 * "Junior" or "Senior" for a youth division, and nothing for an adult one.
 *
 * The organizer's rule for team options: *"for teams if kids note jr or sr;
 * adult leave as is"*. A club that brings both a Junior Youth team and a Senior
 * Youth team has two teams the naming rule would call `AKC A`, and a rep
 * choosing between them from a dropdown cannot tell which is which. Adult teams
 * need no such marker, and adding one would imply the letters mean something —
 * they do not. See `adultTeamLetterNote`.
 */
export function youthTeamBand(division: AgeBounded): "Junior" | "Senior" | null {
  if (!isYouthDivision(division)) return null;
  return (division.eligibility?.ageMax ?? 99) <= 12 ? "Junior" : "Senior";
}

/**
 * In one sentence, said everywhere a team letter appears.
 *
 * The organizer: *"make a note that adult team designations (A, B, C, etc) are
 * just for counting/sorting purposes and have no actual impact/value; team
 * designations happen during lunch on Sunday."* Without it somebody spends an
 * afternoon getting them "right" — which is exactly the afternoon this app
 * exists to give back.
 */
/**
 * What a team's letter means, said accurately.
 *
 * It used to end *"they carry no seeding and no order"*, which stopped being
 * true: the draw now assumes a club's A team is its strongest and seeds within
 * the club on that.
 *
 * **It does not tell a rep to letter by strength**, which was a deliberate
 * choice — the organizer: *"say nothing. if they use the tool and they make
 * their C team strongest we'll follow that."* The app follows the letters it is
 * given rather than asking anybody to think about them. What it must not do is
 * go on stating the opposite of what the draw does.
 */
export const ADULT_TEAM_LETTER_NOTE =
  "A, B, C are how the draw tells your teams apart. " +
  "The real team designations are decided at lunch on Sunday.";

/** The knockout stages this format actually produces, in playing order. */
function knockoutStages(format: BracketFormat | undefined): MatchStage[] {
  if (!format) return [];
  if (format.type === "round-robin") {
    if (format.knockout === "none") return [];
    if (format.knockout === "final") return ["final"];
    return ["semifinal", "final"];
  }
  if (format.type === "seeded") return ["semifinal", "final"];
  return ["elimination", "semifinal", "final"];
}

/**
 * Rules that would leave a knockout match with no way to end.
 *
 * A drawn pool match is a legal result; a drawn semifinal is not, and a stage
 * with neither encho nor hantei has nothing to break it with. That is a
 * decision to make in February, not something to discover at 4pm with two
 * people standing on the floor — so it is surfaced next to the division, where
 * `missingForBrackets` is shown, rather than blocking generation.
 */
export function shiaiWarnings(division: Division): string[] {
  if (!division.shiai) return [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const stage of knockoutStages(division.format)) {
    const rule = rulesForStage(division.shiai, stage);
    if (!rule || rule.encho || rule.hantei) continue;
    const label = stage === "elimination" ? "the knockout rounds" : `the ${stage}`;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(`${label}: no encho and no hantei, so a hikiwake could not be resolved`);
  }

  return out;
}

/**
 * People left in a division that is no longer running.
 *
 * Cancelling or merging a division is a decision about the *division*; where
 * its competitors go is a separate conversation, usually with a dojo rep, and
 * it happens days later. So the status change is never blocked — but until
 * somebody has actually been moved, they are entered in something that will
 * not take place, and nothing else in the app would ever say so. A competitor
 * who finds that out by not appearing on a bracket sheet finds it out too
 * late.
 */
export function isStranded(division: Division, entrants: number): boolean {
  return division.status !== "active" && entrants > 0;
}

/** Divisions somebody could be moved *into*. Same kind, still running. */
export function reassignmentTargets(divisions: Division[], from: Division): Division[] {
  return sortDivisions(
    divisions.filter((d) => d.id !== from.id && d.status === "active" && d.kind === from.kind)
  );
}

function formatOneShiai(r: ShiaiRule): string {
  const bits = [`${r.minutes}′`];
  if (r.encho) bits.push(r.encho.minutes ? `${r.encho.minutes}′ encho` : "encho");
  if (r.hantei) bits.push("hantei");
  if (!r.encho && !r.hantei) bits.push("no encho");
  return bits.join(", ");
}

/**
 * The rule that actually applies to one match.
 *
 * A later stage inherits the base rule and overrides parts of it — the same
 * merge `formatShiai` prints, so what a division *says* about its finals and
 * what a scorekeeper is *offered* in the final cannot disagree.
 *
 * The third-place match takes the semifinal's rule: it is fought by the two
 * people who just lost a semifinal, alongside it, under the same clock.
 */
export function rulesForStage(
  rules: ShiaiRules | undefined,
  stage: MatchStage
): ShiaiRule | undefined {
  if (!rules) return undefined;
  const { semifinal, final, ...base } = rules;
  if (stage === "final") return { ...base, ...final };
  if (stage === "semifinal" || stage === "third-place") return { ...base, ...semifinal };
  return base;
}

/**
 * "2′, no encho · final 3′, encho"
 *
 * Later stages inherit from the base rule and override it, which is how the
 * program's own table reads — "3′, hantei up to semifinals" is a base with a
 * semifinal override, not two unrelated rules.
 */
export function formatShiai(rules: ShiaiRules | undefined): string {
  if (!rules) return "Not set";
  const base = formatOneShiai(rules);
  const out = [base];

  const stage = (label: string, partial?: Partial<ShiaiRule>) => {
    if (!partial) return;
    const merged = { ...rules, ...partial } as ShiaiRule;
    const text = formatOneShiai(merged);
    if (text !== base) out.push(`${label} ${text}`);
  };

  stage("SF", rules.semifinal);
  stage("final", rules.final);
  return out.join(" · ");
}

/** Every court this division uses, in order. */
export function divisionCourts(format: BracketFormat | undefined): CourtId[] {
  if (!format) return [];
  if (format.type === "single-elim") {
    return [...new Set(format.splits.map((s) => s.court))];
  }
  return [format.court];
}

/** "Single elimination, split A/B across courts A, B" */
export function formatFormat(format: BracketFormat | undefined): string {
  if (!format) return "Not set";
  switch (format.type) {
    case "single-elim": {
      if (format.splits.length === 1) return "Single elimination";
      const labels = format.splits.map((s) => s.label).join("/");
      const courts = divisionCourts(format).join(", ");
      return `Single elimination, split ${labels} across court${
        divisionCourts(format).length > 1 ? "s" : ""
      } ${courts}`;
    }
    case "round-robin": {
      const groups = format.groups > 1 ? `${format.groups} groups` : "single group";
      const ko =
        format.knockout === "none"
          ? "no knockout"
          : format.knockout === "final"
            ? "top 2 to a final"
            : `top ${format.advancePerGroup} per group to semifinals`;
      return `Round-robin matrix, ${groups}, ${ko}`;
    }
    case "seeded":
      return `Seeding matches, then top ${format.seedCount} into a seeded knockout`;
    case "seeded-pools": {
      const through =
        format.advancePerPool === 1 ? "pool winners" : `top ${format.advancePerPool} per pool`;
      return `Pools of ${format.poolSize}, ${through} into a seeded knockout`;
    }
    case "double-elim":
      // The name organizers use, then what it actually does — because the name
      // promises a losers' bracket and this is not one. This is the long form,
      // printed where there is room for both; the dropdown is the name alone.
      return "Double elimination — everybody fights once, then winners cross against losers";
  }
}

/** True when the final is held together with the others at the end of the day. */
export function finalAtEnd(format: BracketFormat | undefined): boolean {
  return format?.finalStage === "end-of-tournament";
}

/**
 * A division's short code: "M4", "WK", "FY".
 *
 * `shortName` when somebody has set one, because they know what the program
 * calls it. Otherwise built from the initials of the significant words plus any
 * grade number — "Men's 4 Dan and above" is M4, "Women's Kyu" is WK, "Freshman
 * Youth" is FY.
 */
export function divisionCode(division: Pick<Division, "name" | "shortName">): string {
  /**
   * `shortName` is only used when it is actually a *code*.
   *
   * It is a display abbreviation for program headings, and the seeded ones are
   * things like "Freshman", "Men's 4 Dan+" and "Adult Teams" — short for a
   * heading, useless on a match number. Trusting it produced "FRESHMAND1".
   * Anything with a space, or longer than four characters, is prose and gets
   * derived from the name instead.
   */
  const given = division.shortName?.trim();
  if (given && given.length <= 4 && !/\s/.test(given)) return given.toUpperCase();

  const words = division.name
    .replace(/['’]/g, "")
    .split(/[\s,–—-]+/)
    .filter((w) => w && !/^(and|above|the|of|a|dan|kyu|years?|old|over|open|rank)$/i.test(w));

  const letters = words
    .map((w) => (/^\d+$/.test(w) ? w : w[0]))
    .join("")
    .toUpperCase();

  // Kyu and Dan carry the grade, so keep the marker that distinguishes
  // "Men's Kyu" from "Men's 4 Dan and above" once the numbers are stripped.
  const suffix = /kyu/i.test(division.name) && !/K$/.test(letters) ? "K" : "";
  return (letters + suffix).slice(0, 4) || "DIV";
}

/**
 * The number printed on a match: "M4B1" — division, court, and which match it
 * is **on that court**.
 *
 * Restarting the count per court is the whole point. A court manager runs one
 * court and calls matches off it in order; a number that counts across four
 * courts at once tells them nothing about what is next in front of them, and
 * "match 47" on a sheet where they have run six is actively confusing.
 *
 * Unique across the tournament because the division prefix is in it, which is
 * what makes it usable as a reference on paper, over a radio, and in the one
 * place it matters most — somebody reading a result back at the end of the day.
 */
export function matchCode(
  division: Pick<Division, "name" | "shortName">,
  court: string,
  numberOnCourt: number,
  stage?: MatchStage,
  /**
   * 1 for SF1, 2 for SF2. For a tiebreaker it is the number to print, and
   * **absent means print none** — a group with one daihyosen is `JYA-D`, a
   * three-way that got three is `JYA-D1`…`JYA-D3`. Ignored by every other stage.
   */
  stageIndex?: number,
  /** A tiebreaker is named after the group it settles, not the court. */
  groupLabel?: string
): string {
  const code = divisionCode(division);

  /**
   * The last matches are named, not numbered.
   *
   * "MSFinal" is what somebody calls out and writes on a results sheet; "MSA9"
   * is a number they then have to look up. The finals are also the matches
   * most likely to move court — finals often all run on court A at 5:30 — so a
   * code built from the court they were drawn on would be wrong by the time it
   * was used.
   */
  if (stage === "final") return `${code}Final`;
  if (stage === "third-place") return `${code}3rd`;
  if (stage === "semifinal") return `${code}SF${stageIndex ?? 1}`;

  /**
   * **A third code shape: division, group, `D` for daihyosen.**
   *
   * `JYA-D` is Junior Youth, Group A, the match that settles their dead heat.
   * Not `${code}${court}${number}` like a pool match, because the number would
   * say where it sits in the day and the useful thing to say is *which tie it
   * settles* — a court table calling "JYA-D" is calling the group's tiebreaker,
   * and a group is the only thing the match exists in reference to.
   *
   * The group letter is missing only if a caller failed to set `groupLabel`,
   * which would make the code ambiguous between two groups rather than wrong;
   * `generateTiebreak` always sets it.
   */
  if (stage === "tiebreak") return `${code}${groupLabel ?? ""}-D${stageIndex ?? ""}`;

  return `${code}${court}${numberOnCourt}`;
}


/**
 * Codes for a division's matches, keyed by match id.
 *
 * Semifinals and the final are named rather than numbered — see `matchCode` —
 * so the semifinal index is counted separately from the per-court numbering.
 *
 * **Numbered by the court a match was drawn on, never by where it is being
 * fought.** A match moved across the hall at two in the afternoon keeps the
 * code printed on the bracket sheet in everybody's hand and called over the
 * radio all day; renumbering it into the destination court's sequence would
 * silently rename a match under the people looking for it, and would renumber
 * that court's own matches around it. Where to stand is `Match.court`; what
 * this match is called is settled at the draw.
 *
 * **The number is `Match.sequence` itself**, not a fresh count of the matches
 * ahead of it. Those two agree wherever the named stages come last, which is
 * every ordinary draw — and they disagree exactly where a printed program does
 * something a generator would not. Men's Senior numbers its two half-finals 10
 * and 19 and carries on numbering past the first of them; counting non-named
 * matches instead would print 11 as MSB10 and shift every number after it, so
 * a competitor looking for match 14 on the paper in their hand would find MSB13
 * on the screen. One statement of what a match is called, in the field whose
 * documented meaning is "the number printed on the bracket sheet".
 */
export function codesFor(
  division: { name: string; shortName?: string },
  matches: {
    id: string;
    court: string;
    sequence: number;
    stage: MatchStage;
    movedFrom?: { court: string };
    /** Set on a tiebreaker: the group whose dead heat it settles. */
    groupLabel?: string;
  }[]
): Map<string, string> {
  let semifinals = 0;
  const codes = new Map<string, string>();

  /**
   * How many tiebreakers each group has, counted before anything is named.
   *
   * One is `JYA-D` and several are `JYA-D1`…, so a group's first tiebreaker
   * cannot be named until it is known whether a second exists — which is why
   * this is a pass of its own rather than a counter inside the loop.
   */
  const tiebreaksPerGroup = new Map<string, number>();
  for (const match of matches) {
    if (match.stage !== "tiebreak") continue;
    const key = match.groupLabel ?? "";
    tiebreaksPerGroup.set(key, (tiebreaksPerGroup.get(key) ?? 0) + 1);
  }
  const tiebreakSeen = new Map<string, number>();

  for (const match of [...matches].sort((a, b) => a.sequence - b.sequence)) {
    const drawnOn = match.movedFrom?.court ?? match.court;
    if (match.stage === "tiebreak") {
      const key = match.groupLabel ?? "";
      const seen = (tiebreakSeen.get(key) ?? 0) + 1;
      tiebreakSeen.set(key, seen);
      codes.set(
        match.id,
        matchCode(
          division,
          drawnOn,
          0,
          match.stage,
          (tiebreaksPerGroup.get(key) ?? 0) > 1 ? seen : undefined,
          match.groupLabel
        )
      );
      continue;
    }
    if (match.stage === "semifinal") {
      semifinals += 1;
      codes.set(match.id, matchCode(division, drawnOn, 0, match.stage, semifinals));
      continue;
    }
    if (match.stage === "final" || match.stage === "third-place") {
      codes.set(match.id, matchCode(division, drawnOn, 0, match.stage));
      continue;
    }
    codes.set(match.id, matchCode(division, drawnOn, match.sequence));
  }

  return codes;
}

export function sortDivisions(divisions: Division[]): Division[] {
  return [...divisions].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}
