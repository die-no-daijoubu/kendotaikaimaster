import { titleValue } from "@/lib/ranks";
import {
  RANK_LABEL,
  RANK_VALUE,
  type CourtId,
  type Rank,
  type RankValue,
  type Shinpan,
  type ShinpanRole,
} from "@/types";

/**
 * Referees, and the two things that go wrong with them.
 *
 * Pure — the conflict and coverage checks are the whole reason this screen
 * exists, and `npm run verify:shinpan` runs them without a server.
 *
 * **Conflicts.** A shinpan should not judge a court where their own dojo is
 * competing. Not because anyone is dishonest — because the competitor who lost
 * has to believe they lost, and "the shushin was her sensei" is the one thing
 * that makes that impossible. It is reported, never enforced: a small
 * tournament sometimes has no alternative, and the shinpan-cho makes that call
 * knowingly.
 *
 * **Coverage.** A court needs three: one shushin and two fukushin. A court with
 * two is a court that cannot start, and it is discovered at 8:50 on the Sunday
 * unless something says so in March.
 */

/** A court cannot run a match with fewer than this. Shushin plus two fukushin. */
export const SHINPAN_PER_COURT = 3;

/**
 * Nobody below this may referee, whatever the configured bar says.
 *
 * 2 Dan and below is not a judging grade — the organizers' rule, and a floor
 * rather than a default: `shinpanMinRankValue` chooses where above this the
 * line falls, and cannot be set beneath it.
 */
export const SHINPAN_FLOOR_RANK_VALUE = 3;

export const SHINPAN_ROLE_LABEL: Record<ShinpanRole, string> = {
  "shinpan-cho": "Shinpan-cho",
  "shinpan-shunin": "Shinpan-shunin",
  shinpan: "Shinpan",
};

export function shinpanName(s: Pick<Shinpan, "firstName" | "lastName">): string {
  return `${s.firstName} ${s.lastName}`.trim() || "(unnamed)";
}

/** "Kyoshi 7 Dan", or "7 Dan" for somebody with no title. */
export function rankLabel(rank: Rank | undefined): string {
  if (!rank) return "";
  const grade = RANK_LABEL[rank.grade] ?? "";
  return rank.title ? `${rank.title} ${grade}` : grade;
}

/**
 * Highest grade first, then the shogo title, then by surname.
 *
 * The order the program prints and the order an organizer reads a court in: the
 * senior people are the ones being placed deliberately, and they belong at the
 * top of the column where a glance finds them. Sorting by a stored `order`
 * instead — which is what this did — put the list in whatever sequence the last
 * save happened to write, which is no order at all to review by.
 *
 * **The title breaks the tie, corrected by the organizer 2026-08-14.** This
 * used to say shogo lifts nobody — that a Kyoshi 7 Dan and a plain 7 Dan are
 * the same grade — and the list read wrong for it: a Renshi 6 Dan comes before
 * a 6 Dan. Grade still decides first, so a 7 Dan is above a Renshi 6 Dan;
 * `titleValue` only orders people the grade cannot separate.
 */
export function sortShinpan(list: Shinpan[]): Shinpan[] {
  return [...list].sort(
    (a, b) =>
      (RANK_VALUE[b.rank.grade] ?? 0) - (RANK_VALUE[a.rank.grade] ?? 0) ||
      titleValue(b.rank) - titleValue(a.rank) ||
      (a.lastName || "").localeCompare(b.lastName || "") ||
      (a.firstName || "").localeCompare(b.firstName || "")
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Conflicts
// ─────────────────────────────────────────────────────────────────────────────

/** Which dojos are competing on a court, and in what. Built server-side. */
export interface CourtDojo {
  dojoAbbrev: string;
  /** Division names, for a message an organizer can act on. */
  divisions: string[];
}

export interface ShinpanConflict {
  shinpanId: string;
  name: string;
  court: CourtId;
  dojoAbbrev: string;
  divisions: string[];
}

/**
 * Affiliation is matched on the abbreviation, normalised for case and spacing
 * and nothing else — the same discipline `lib/names.ts` applies to people. A
 * shinpan recorded as "akc" and a dojo recorded as "AKC" are the same club; a
 * shinpan recorded as "AKC/BAY" trains at both and conflicts with either.
 */
export function shinpanConflicts(
  shinpan: Shinpan[],
  courtDojos: Partial<Record<CourtId, CourtDojo[]>>
): ShinpanConflict[] {
  const conflicts: ShinpanConflict[] = [];

  for (const referee of shinpan) {
    if (!referee.court || !referee.dojoAffiliation) continue;

    const affiliations = new Set(
      referee.dojoAffiliation
        .split(/[/+,]/)
        .map((part) => part.trim().toUpperCase())
        .filter(Boolean)
    );
    if (!affiliations.size) continue;

    for (const entry of courtDojos[referee.court] ?? []) {
      if (!affiliations.has(entry.dojoAbbrev.trim().toUpperCase())) continue;
      conflicts.push({
        shinpanId: referee.id,
        name: shinpanName(referee),
        court: referee.court,
        dojoAbbrev: entry.dojoAbbrev,
        divisions: entry.divisions,
      });
    }
  }

  return conflicts;
}

// ─────────────────────────────────────────────────────────────────────────────
// Coverage
// ─────────────────────────────────────────────────────────────────────────────

export interface CourtCoverage {
  court: CourtId;
  assigned: number;
  short: number;
  /** Somebody has to be in charge of the court. */
  hasShunin: boolean;
}

export function courtCoverage(shinpan: Shinpan[], courts: readonly CourtId[]): CourtCoverage[] {
  return courts.map((court) => {
    const on = shinpan.filter((s) => s.court === court);
    return {
      court,
      assigned: on.length,
      short: Math.max(0, SHINPAN_PER_COURT - on.length),
      hasShunin: on.some((s) => s.role === "shinpan-shunin" || s.role === "shinpan-cho"),
    };
  });
}

/** Shinpan who have not been given a court at all. */
export function unassigned(shinpan: Shinpan[]): Shinpan[] {
  return sortShinpan(shinpan.filter((s) => !s.court));
}

// ─────────────────────────────────────────────────────────────────────────────
// Balance
//
// The question that actually matters here. Dojo conflicts do not: the
// tournament is small enough that a shinpan judging their own club is normal and
// expected, which is why `shinpanConflicts` above is no longer surfaced on the
// screen. What goes wrong instead is one court ending up with twelve referees
// and four 7 Dans while another has eight and nothing above 4 Dan — and nobody
// notices until the day, because it is invisible in a list of seventy-eight
// names.
// ─────────────────────────────────────────────────────────────────────────────

/** 6 Dan and above. The people a court is short of when it is short of anybody. */
export const SENIOR_RANK_VALUE = 6;

export interface CourtBalance {
  court: CourtId;
  count: number;
  short: number;
  hasShunin: boolean;
  /** 6 Dan and above on this court. */
  seniors: number;
  /** Mean grade, for comparing courts at a glance. 0 when empty. */
  meanRank: number;
  /** Highest grade standing on it. */
  topRank: RankValue;
}

export interface BalanceReport {
  courts: CourtBalance[];
  /** Imbalances worth a trade, in the order they are worth reading. */
  issues: string[];
}

export function courtBalance(
  shinpan: Shinpan[],
  courts: readonly CourtId[]
): BalanceReport {
  const active = shinpan.filter((s) => !s.excluded);

  const balances: CourtBalance[] = courts.map((court) => {
    const on = active.filter((s) => s.court === court);
    const values = on.map((s) => RANK_VALUE[s.rank.grade] ?? 0);
    return {
      court,
      count: on.length,
      short: Math.max(0, SHINPAN_PER_COURT - on.length),
      hasShunin: on.some((s) => s.role === "shinpan-shunin" || s.role === "shinpan-cho"),
      seniors: values.filter((v) => v >= SENIOR_RANK_VALUE).length,
      meanRank: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
      topRank: values.length ? Math.max(...values) : 0,
    };
  });

  const issues: string[] = [];
  if (!balances.length) return { courts: balances, issues };

  const counts = balances.map((b) => b.count);
  const spread = Math.max(...counts) - Math.min(...counts);
  /**
   * Two is the tolerance. One court having a single extra body is how any odd
   * number divides, and flagging that would make the warning permanent and
   * therefore ignored.
   */
  if (spread > 2) {
    const most = balances.reduce((a, b) => (b.count > a.count ? b : a));
    const least = balances.reduce((a, b) => (b.count < a.count ? b : a));
    issues.push(
      `Court ${most.court} has ${most.count} and court ${least.court} has ${least.count}.`
    );
  }

  const short = balances.filter((b) => b.short > 0);
  if (short.length) {
    issues.push(
      `${short.map((b) => `Court ${b.court}`).join(", ")} ` +
        `${short.length === 1 ? "cannot" : "cannot"} run a match yet — ${SHINPAN_PER_COURT} needed.`
    );
  }

  const withoutSenior = balances.filter((b) => b.count > 0 && b.seniors === 0);
  const withSpare = balances.filter((b) => b.seniors > 1);
  if (withoutSenior.length && withSpare.length) {
    issues.push(
      `${withoutSenior.map((b) => `Court ${b.court}`).join(", ")} ` +
        `${withoutSenior.length === 1 ? "has" : "have"} nobody at 6 Dan or above, ` +
        `while ${withSpare.map((b) => `${b.court} has ${b.seniors}`).join(" and ")}.`
    );
  }

  const noShunin = balances.filter((b) => b.count > 0 && !b.hasShunin);
  if (noShunin.length) {
    issues.push(
      `${noShunin.map((b) => `Court ${b.court}`).join(", ")} ` +
        `${noShunin.length === 1 ? "has" : "have"} no shunin.`
    );
  }

  return { courts: balances, issues };
}

// ─────────────────────────────────────────────────────────────────────────────
// Where the line falls
// ─────────────────────────────────────────────────────────────────────────────

export interface RankBand {
  /** The threshold, as a `RankValue`. */
  value: RankValue;
  /** "4 Dan and above". */
  label: string;
  /** Registered competitors at or above it. */
  count: number;
  /** Whether that is enough to run every court. */
  enough: boolean;
}

/**
 * How many referees each possible bar would produce.
 *
 * The bar is a judgement — high enough that the judging is trusted, low enough
 * that four courts can actually run — and it cannot be made without the
 * numbers. Setting it to 5 Dan and discovering in April that it yields
 * eleven people for four courts is the failure this exists to prevent.
 *
 * Counted from *everyone registered*, not from the current shinpan list: the
 * list is already filtered by the bar, so asking it how many a lower bar would
 * give is circular.
 */
export function rankBands(
  rankValues: RankValue[],
  courts: readonly CourtId[],
  floor: RankValue = SHINPAN_FLOOR_RANK_VALUE
): RankBand[] {
  const needed = courts.length * SHINPAN_PER_COURT;

  return (Object.keys(RANK_VALUE) as (keyof typeof RANK_VALUE)[])
    .map((grade) => RANK_VALUE[grade])
    .filter((value) => value >= floor)
    .sort((a, b) => a - b)
    .map((value) => {
      const count = rankValues.filter((r) => r >= value).length;
      return {
        value,
        label: `${gradeLabel(value)} and above`,
        count,
        enough: count >= needed,
      };
    });
}

function gradeLabel(value: RankValue): string {
  const entry = (Object.keys(RANK_VALUE) as (keyof typeof RANK_VALUE)[]).find(
    (grade) => RANK_VALUE[grade] === value
  );
  return entry ? RANK_LABEL[entry] : String(value);
}

// ─────────────────────────────────────────────────────────────────────────────
// First-pass court assignment
// ─────────────────────────────────────────────────────────────────────────────

/** The courts a referee is already going to be standing on, as a competitor. */
export type CompetingCourts = Record<string, CourtId[]>;

/**
 * How a referee's court relates to the court they compete on.
 *
 *   - `own` — they are refereeing where they are already fighting. The normal
 *     case, and what `autoAssignCourts` aims for: they are standing there
 *     anyway.
 *   - `away` — they are refereeing somewhere they have no other reason to be.
 *     Not wrong, and sometimes the only way to cover four courts, but it is a
 *     person who has to be found and walked across the hall, and it is the one
 *     the organizer asked to be able to see (2026-08-15).
 *   - `elsewhere` — they are not competing at all, so there is nothing to be
 *     near or away from.
 *   - `unplaced` — no court yet.
 *
 * Morning individuals only, deliberately. A team plays on whichever court its
 * division runs, which is rarely where its members fought their own division,
 * so folding the afternoon in would mark almost everybody as away and say
 * nothing. The afternoon is on the row as a tooltip and looks after itself —
 * whoever is in a team referees where their team plays.
 */
export type CourtFit = "own" | "away" | "elsewhere" | "unplaced";

export function courtFit(
  person: Pick<Shinpan, "id" | "court">,
  competing: CompetingCourts
): CourtFit {
  if (!person.court) return "unplaced";
  const theirs = competing[person.id] ?? [];
  if (!theirs.length) return "elsewhere";
  return theirs.includes(person.court) ? "own" : "away";
}

/**
 * Everybody refereeing a court they are not competing on.
 *
 * The count the board shows, and the filter behind it. Excluded people are not
 * refereeing at all, so they cannot be away from anything.
 */
export function awayFromTheirCourt(
  shinpan: Shinpan[],
  competing: CompetingCourts
): Shinpan[] {
  return sortShinpan(
    shinpan.filter((s) => !s.excluded && courtFit(s, competing) === "away")
  );
}

/**
 * Put everybody somewhere, preferring the court they are already competing on.
 *
 * A first pass, explicitly not an answer. Two things it deliberately does not
 * try to do, because an organizer does them better and does them last:
 * balancing experience across courts — the youth courts want the steadiest
 * people, not the spare ones — and choosing a shunin, which is a judgement
 * about who runs a court rather than who stands on it.
 *
 * What it *is* good at is the tedious part: a referee who is competing on court
 * B is standing next to court B all day, and walking the list of seventy-eight
 * people working that out by hand is an hour nobody has.
 *
 * Order of preference, per person:
 *
 *   1. A court they compete on that still needs bodies.
 *   2. **Any court that still needs bodies**, even one they have no reason to
 *      be near. A court that cannot start is a worse problem than a referee
 *      walking across the hall, so coverage outranks convenience.
 *   3. The emptiest court they compete on, once every court can run.
 *   4. The emptiest court, for people not competing at all.
 *
 * Dojo conflicts are **not** avoided here. Competing on a court means their own
 * dojo is on it almost by definition, so avoiding conflicts and following the
 * competitor around are the same instruction pulling opposite ways. The
 * conflict list on the screen is what surfaces the ones worth moving.
 *
 * Existing assignments are respected unless `reassign` is set — an organizer who
 * has already placed half the list should not lose that work by clicking this.
 */
export function autoAssignCourts(
  shinpan: Shinpan[],
  courts: readonly CourtId[],
  competing: CompetingCourts,
  options: { reassign?: boolean } = {}
): Shinpan[] {
  if (!courts.length) return shinpan;

  const load = new Map<CourtId, number>(courts.map((c) => [c, 0]));
  const eligible = shinpan.filter((s) => !s.excluded);

  if (!options.reassign) {
    for (const s of eligible) {
      if (s.court && load.has(s.court)) load.set(s.court, (load.get(s.court) ?? 0) + 1);
    }
  }

  const emptiest = () =>
    [...load.entries()].sort((a, b) => a[1] - b[1] || courts.indexOf(a[0]) - courts.indexOf(b[0]))[0][0];

  /**
   * Hardest to place first: somebody who competes on exactly one court has no
   * choice, and placing the flexible people first fills that court up before
   * the inflexible one arrives.
   */
  const queue = [...eligible]
    .filter((s) => options.reassign || !s.court)
    .sort((a, b) => (competing[a.id]?.length ?? 99) - (competing[b.id]?.length ?? 99));

  const assigned = new Map<string, CourtId>();
  for (const referee of queue) {
    const theirs = (competing[referee.id] ?? []).filter((c) => load.has(c));

    const byLoad = (a: CourtId, b: CourtId) => (load.get(a) ?? 0) - (load.get(b) ?? 0);
    const hasRoom = (c: CourtId) => (load.get(c) ?? 0) < SHINPAN_PER_COURT;

    const court =
      // Their own court, if it still needs people.
      theirs.filter(hasRoom).sort(byLoad)[0] ??
      // Otherwise any court that cannot yet run. Six people all competing on
      // court A must not all end up on court A while B has nobody.
      courts.filter(hasRoom).sort(byLoad)[0] ??
      // Every court can run; put them where they are anyway.
      theirs.sort(byLoad)[0] ??
      emptiest();

    assigned.set(referee.id, court);
    load.set(court, (load.get(court) ?? 0) + 1);
  }

  return shinpan.map((s) => {
    const court = assigned.get(s.id);
    return court ? { ...s, court } : s;
  });
}
