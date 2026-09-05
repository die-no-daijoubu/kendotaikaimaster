/**
 * drawDivision: the draw itself.
 *
 * Split out of `brackets.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import type {
  Bracket,
  BracketEntrant,
  BracketFormat,
  CourtId,
  Division,
  MatchSide,
  RoundRobinGroup,
} from "@/types";


import { refToSide } from "./diagram";
import { Sequencer, TBD, bySeedStrength, eliminationTree, roundRobinOrder, separateDojos, sideFor, snakeSplit, spreadDojosAcrossSplits, type DrawEntrant, type DrawMatch, type DrawResult, type MatchDraft } from "./seeding";

// ─────────────────────────────────────────────────────────────────────────────
// The draw
// ─────────────────────────────────────────────────────────────────────────────

export interface DrawInput {
  year: string;
  division: Division;
  entrants: DrawEntrant[];
  /**
   * A draw read off a page instead of decided by the rules.
   *
   * Split label to the lines of that sheet, top to bottom: an entrant's label,
   * or `null` where the page prints nothing. Given, it replaces the whole
   * placement pass — `snakeSplit`, `spreadDojosAcrossSplits`, `separateDojos`
   * and `lineAssignment` — and nothing else. The tree, the slot names, the
   * stages, the cross-court semifinals and red-is-the-line-above are the same
   * code, so a transcribed draw and a generated one differ only in where the
   * people stand.
   *
   * Only single elimination honours it; a round-robin has no lines to place.
   * Names that match no entrant, and entrants no line names, are reported in
   * `problems` rather than guessed at — see `scripts/data/printed-sample.mjs`.
   */
  placement?: Record<string, (string | null)[]>;
}

/**
 * Produce a complete draft: the bracket, and every match it implies.
 *
 * Never throws and never refuses. A division with one entrant, a format with
 * three splits, a round-robin group of one — all of them produce something an
 * organizer can look at, plus a line in `problems` saying what is odd about it.
 * The alternative is an error message on the Saturday before the tournament,
 * which tells the organizer nothing they can act on.
 */
export function drawDivision({ year, division, entrants, placement }: DrawInput): DrawResult {
  const problems: string[] = [];
  const format = division.format;

  if (!format) {
    return {
      bracket: emptyBracket(year, division),
      matches: [],
      problems: ["This division has no format set, so there is nothing to draw."],
    };
  }

  if (!entrants.length) {
    return {
      bracket: { ...emptyBracket(year, division), format },
      matches: [],
      problems: ["Nobody has entered this division."],
    };
  }

  switch (format.type) {
    case "single-elim":
      return singleElimination(year, division, format, entrants, problems, placement);
    case "round-robin":
      return roundRobin(year, division, format, entrants, problems);
    case "seeded":
      return seeded(year, division, format, entrants, problems);
    case "double-elim":
      return doubleElimination(year, division, format, entrants, problems);
  }
}

function emptyBracket(year: string, division: Division): Bracket {
  return {
    id: division.id,
    year,
    divisionId: division.id,
    format: division.format ?? { type: "single-elim", splits: [], finalStage: "inline", thirdPlace: false },
    status: "draft",
    entrants: [],
    manualEdits: 0,
  };
}

function toBracketEntrant(
  entrant: DrawEntrant,
  index: number,
  extra: { seed?: number; splitLabel?: string; groupLabel?: string }
): BracketEntrant {
  return {
    id: `e${index + 1}`,
    kind: entrant.kind,
    ...(entrant.registrationId ? { registrationId: entrant.registrationId } : {}),
    ...(entrant.teamId ? { teamId: entrant.teamId } : {}),
    label: entrant.label,
    dojoAbbrev: entrant.dojoAbbrev,
    rankValue: entrant.rankValue,
    // Carried onto the stored bracket so the screen can show *why* somebody is
    // seeded where they are without re-reading last year's archive.
    ...(entrant.priorPlace ? { priorPlace: entrant.priorPlace } : {}),
    ...(extra.splitLabel ? { splitLabel: extra.splitLabel } : {}),
    ...(extra.groupLabel ? { groupLabel: extra.groupLabel } : {}),
    ...(extra.seed != null ? { seed: extra.seed } : {}),
  };
}

function materialise(
  year: string,
  division: Division,
  drafts: MatchDraft[]
): DrawMatch[] {
  const sequencer = new Sequencer();
  return drafts.map((draft) => ({
    id: `${division.id}__${draft.slot}`,
    year,
    divisionId: division.id,
    bracketId: division.id,
    court: draft.court,
    sequence: sequencer.take(draft.court),
    stage: draft.stage,
    ...(draft.groupLabel ? { groupLabel: draft.groupLabel } : {}),
    ...(draft.splitLabel ? { splitLabel: draft.splitLabel } : {}),
    red: draft.red,
    white: draft.white,
    state: "upcoming" as const,
  }));
}

// ── Single elimination ───────────────────────────────────────────────────────

/** One split of a transcribed sheet: who stands where, and how tall it is. */
interface PlacedSplit {
  /** In line order, top of the sheet first. */
  seats: DrawEntrant[];
  /** The line each of those seats stands on. */
  lines: number[];
  /** Lines on the sheet, byes included. A power of two. */
  size: number;
}

/**
 * Read a transcribed sheet against the people who actually entered.
 *
 * Matched on the label, exactly — never fuzzily, for the same reason a comped
 * guest is matched exactly: putting the wrong K. Oda on a line is worse than
 * saying a name could not be found. Everything that does not line up is a
 * `problems` entry naming it, and the draw goes ahead without them, because a
 * sheet an organizer can see and correct beats an error message.
 */
function readPlacement(
  placement: Record<string, (string | null)[]>,
  splits: readonly { label: string; court: CourtId }[],
  entrants: DrawEntrant[],
  problems: string[]
): Map<string, PlacedSplit> {
  const byLabel = new Map<string, DrawEntrant>();
  for (const entrant of entrants) {
    if (byLabel.has(entrant.label)) {
      problems.push(
        `Two entrants are both called "${entrant.label}", so a transcribed sheet cannot tell them apart.`
      );
    }
    byLabel.set(entrant.label, entrant);
  }

  const placed = new Map<string, PlacedSplit>();
  const seen = new Set<string>();

  for (const split of splits) {
    const sheet = placement[split.label];
    if (!sheet) {
      problems.push(`The transcribed draw has no lines for split ${split.label}.`);
      continue;
    }
    if (!Number.isInteger(Math.log2(sheet.length))) {
      problems.push(
        `Split ${split.label}'s sheet is ${sheet.length} lines, which is not a power of two.`
      );
    }

    const seats: DrawEntrant[] = [];
    const lines: number[] = [];
    sheet.forEach((label, line) => {
      if (!label) return;
      const entrant = byLabel.get(label);
      if (!entrant) {
        problems.push(`"${label}" is on the printed sheet but did not enter this division.`);
        return;
      }
      if (seen.has(label)) {
        problems.push(`"${label}" is on the printed sheet more than once.`);
        return;
      }
      seen.add(label);
      seats.push(entrant);
      lines.push(line);
    });

    placed.set(split.label, { seats, lines, size: sheet.length });
  }

  for (const entrant of entrants) {
    if (!seen.has(entrant.label)) {
      problems.push(`${entrant.label} entered but is on no line of the printed sheet.`);
    }
  }

  return placed;
}

function singleElimination(
  year: string,
  division: Division,
  format: Extract<BracketFormat, { type: "single-elim" }>,
  entrants: DrawEntrant[],
  problems: string[],
  placement?: Record<string, (string | null)[]>
): DrawResult {
  const splits = format.splits.length ? format.splits : [{ label: "A" as const, court: "A" as CourtId }];
  if (!format.splits.length) {
    problems.push("No splits were configured, so the whole division was drawn on court A.");
  }
  if (splits.length === 3) {
    problems.push(
      "Three splits cannot feed an even final — A and B meet first and C waits. Two or four splits are fairer."
    );
  }
  if (entrants.length < splits.length) {
    problems.push(
      `${entrants.length} entered but the format splits into ${splits.length}. Some courts have nobody on them.`
    );
  }

  const ordered = [...entrants].sort(bySeedStrength);
  // Snaked for strength, then spread for clubs: `snakeSplit` balances the
  // courts and is blind to who trains where, and the printed sheets were not.
  const buckets = placement
    ? []
    : spreadDojosAcrossSplits(snakeSplit(ordered, splits.length));
  const placed = placement ? readPlacement(placement, splits, entrants, problems) : undefined;

  const bracketEntrants: BracketEntrant[] = [];
  const drafts: MatchDraft[] = [];
  const winners: { ref: string; label: string }[] = [];
  const extraRounds = splits.length <= 1 ? 0 : Math.ceil(Math.log2(splits.length));

  splits.forEach((split, splitIndex) => {
    const sheet = placed?.get(split.label);
    const seats = sheet ? sheet.seats : separateDojos(buckets[splitIndex] ?? []);
    if (!seats.length) return;

    const startIndex = bracketEntrants.length;
    const seated = seats.map((entrant, i) =>
      toBracketEntrant(entrant, startIndex + i, {
        seed: i + 1,
        ...(splits.length > 1 ? { splitLabel: split.label } : {}),
      })
    );
    bracketEntrants.push(...seated);

    const tree = eliminationTree(
      seats,
      seated,
      split.court,
      splits.length > 1 ? `${split.label.toLowerCase()}-` : "",
      extraRounds,
      splits.length > 1 ? split.label : undefined,
      sheet ? { lines: sheet.lines, size: sheet.size } : undefined
    );
    drafts.push(...tree.drafts);
    winners.push({ ref: tree.winnerRef, label: `winner of ${split.label}` });
  });

  // Where the finals are held. `end-of-tournament` is the real practice and the
  // reason this is not simply "wherever the division was": a program can run
  // every division's final on court A at 5:30 in front of the whole hall, not
  // scattered across four courts while people were packing up.
  const finalCourt: CourtId = format.finalStage === "end-of-tournament" ? "A" : (splits[0]?.court ?? "A");

  if (winners.length > 1) {
    const semiRefs: { ref: string; label: string }[] = [];

    if (winners.length >= 4) {
      for (let i = 0; i < winners.length; i += 2) {
        const a = winners[i];
        const b = winners[i + 1];
        if (!b) {
          semiRefs.push(a);
          continue;
        }
        const slot = `sf${semiRefs.length + 1}`;
        drafts.push({
          slot,
          court: finalCourt,
          stage: "semifinal",
          red: refToSide(a.ref, bracketEntrants, a.label),
          white: refToSide(b.ref, bracketEntrants, b.label),
        });
        semiRefs.push({ ref: `match:${slot}`, label: `winner of ${slot}` });
      }
    } else {
      semiRefs.push(...winners);
    }

    if (semiRefs.length === 2) {
      drafts.push({
        slot: "final",
        court: finalCourt,
        stage: "final",
        red: refToSide(semiRefs[0].ref, bracketEntrants, semiRefs[0].label),
        white: refToSide(semiRefs[1].ref, bracketEntrants, semiRefs[1].label),
      });

      if (format.thirdPlace && winners.length >= 4) {
        drafts.push({
          slot: "third",
          court: finalCourt,
          stage: "third-place",
          red: TBD("loser of sf1"),
          white: TBD("loser of sf2"),
        });
      }
    } else if (semiRefs.length === 3) {
      // The three-split case, already flagged above.
      drafts.push({
        slot: "sf1",
        court: finalCourt,
        stage: "semifinal",
        red: refToSide(semiRefs[0].ref, bracketEntrants, semiRefs[0].label),
        white: refToSide(semiRefs[1].ref, bracketEntrants, semiRefs[1].label),
      });
      drafts.push({
        slot: "final",
        court: finalCourt,
        stage: "final",
        red: TBD("winner of sf1"),
        white: refToSide(semiRefs[2].ref, bracketEntrants, semiRefs[2].label),
      });
    }
  } else if (format.thirdPlace && bracketEntrants.length >= 4) {
    drafts.push({
      slot: "third",
      court: finalCourt,
      stage: "third-place",
      red: TBD("loser of the first semifinal"),
      white: TBD("loser of the second semifinal"),
    });
  }

  return {
    bracket: {
      id: division.id,
      year,
      divisionId: division.id,
      format,
      status: "draft",
      entrants: bracketEntrants,
      manualEdits: 0,
    },
    matches: materialise(year, division, drafts),
    problems,
  };
}

// ── Round robin ──────────────────────────────────────────────────────────────

const GROUP_LABELS = ["A", "B", "C", "D"] as const;

function roundRobin(
  year: string,
  division: Division,
  format: Extract<BracketFormat, { type: "round-robin" }>,
  entrants: DrawEntrant[],
  problems: string[]
): DrawResult {
  const groupCount = Math.max(1, Math.min(format.groups, GROUP_LABELS.length));
  const ordered = [...entrants].sort(bySeedStrength);
  const buckets = snakeSplit(ordered, groupCount);

  const bracketEntrants: BracketEntrant[] = [];
  const groups: RoundRobinGroup[] = [];
  const drafts: MatchDraft[] = [];

  // Numbered continuously across the groups on this court, which is how the
  // Junior Youth sheet reads: group A took 1–3 and group B carried on
  // from 4. The sequencer does the same thing by keying on the court.
  let printedNumber = 0;

  buckets.forEach((bucket, index) => {
    const label = GROUP_LABELS[index];
    if (bucket.length < 2) {
      problems.push(
        bucket.length === 0
          ? `Group ${label} is empty.`
          : `Group ${label} has one entrant, who has nobody to fight.`
      );
    }

    const startIndex = bracketEntrants.length;
    const seated = bucket.map((entrant, i) =>
      toBracketEntrant(entrant, startIndex + i, {
        seed: i + 1,
        ...(groupCount > 1 ? { groupLabel: label } : {}),
      })
    );
    bracketEntrants.push(...seated);

    const pairs = roundRobinOrder(seated.map((e) => e.id));
    const matchOrder = pairs.map(([red, white]) => {
      printedNumber += 1;
      return { matchNumber: printedNumber, redEntrantId: red, whiteEntrantId: white };
    });

    groups.push({ label, entrantIds: seated.map((e) => e.id), matchOrder });

    matchOrder.forEach((entry) => {
      const red = seated.find((e) => e.id === entry.redEntrantId)!;
      const white = seated.find((e) => e.id === entry.whiteEntrantId)!;
      drafts.push({
        slot: `${label.toLowerCase()}-${entry.matchNumber}`,
        court: format.court,
        stage: "pool",
        red: sideFor(red),
        white: sideFor(white),
        ...(groupCount > 1 ? { groupLabel: label } : {}),
      });
    });
  });

  const finalCourt: CourtId = format.finalStage === "end-of-tournament" ? "A" : format.court;

  // The knockout that hangs off the table. Sources are positions, not people —
  // "A1" is filled in when the matrix is totalled, which is exactly how the
  // printed sheet works.
  if (format.knockout === "semis-and-final") {
    if (groupCount < 2) {
      problems.push("Semifinals need two groups. With one group only a final can be drawn.");
    } else {
      drafts.push({
        slot: "sf1",
        court: finalCourt,
        stage: "semifinal",
        red: TBD("A1"),
        white: TBD("B2"),
      });
      drafts.push({
        slot: "sf2",
        court: finalCourt,
        stage: "semifinal",
        red: TBD("B1"),
        white: TBD("A2"),
      });
      drafts.push({
        slot: "final",
        court: finalCourt,
        stage: "final",
        red: TBD("winner of sf1"),
        white: TBD("winner of sf2"),
      });
    }
  } else if (format.knockout === "final") {
    drafts.push({
      slot: "final",
      court: finalCourt,
      stage: "final",
      red: TBD(groupCount > 1 ? "A1" : "1st in the table"),
      white: TBD(groupCount > 1 ? "B1" : "2nd in the table"),
    });
  }

  if (format.knockout !== "none" && format.advancePerGroup < 1) {
    problems.push("The format runs a knockout but nobody advances from the groups.");
  }

  return {
    bracket: {
      id: division.id,
      year,
      divisionId: division.id,
      format,
      status: "draft",
      entrants: bracketEntrants,
      groups,
      manualEdits: 0,
    },
    matches: materialise(year, division, drafts),
    problems,
  };
}

// ── Seeded ───────────────────────────────────────────────────────────────────

/**
 * The sample's Women's Kyu and Women's Senior.
 *
 * A listed set of seeding matches produces a Total Wins / Total Points table,
 * and the top `seedCount` go into a small knockout: SF1 is 1 v 4, SF2 is 3 v 2,
 * then the final. The crossing is the point — it keeps the top two seeds apart
 * until the final, which a straight 1v2, 3v4 would not.
 */
function seeded(
  year: string,
  division: Division,
  format: Extract<BracketFormat, { type: "seeded" }>,
  entrants: DrawEntrant[],
  problems: string[]
): DrawResult {
  const ordered = [...entrants].sort(bySeedStrength);
  const seated = ordered.map((entrant, i) => toBracketEntrant(entrant, i, { seed: i + 1 }));

  const drafts: MatchDraft[] = [];
  const groups: RoundRobinGroup[] = [];

  if (format.seedingMatches === "round-robin") {
    const pairs = roundRobinOrder(seated.map((e) => e.id));
    const matchOrder = pairs.map(([red, white], i) => ({
      matchNumber: i + 1,
      redEntrantId: red,
      whiteEntrantId: white,
    }));
    groups.push({ label: "A", entrantIds: seated.map((e) => e.id), matchOrder });

    matchOrder.forEach((entry) => {
      const red = seated.find((e) => e.id === entry.redEntrantId)!;
      const white = seated.find((e) => e.id === entry.whiteEntrantId)!;
      drafts.push({
        slot: `s-${entry.matchNumber}`,
        court: format.court,
        stage: "seeding",
        red: sideFor(red),
        white: sideFor(white),
      });
    });
  } else {
    problems.push(
      "The seeding matches are set to be listed by hand, so none were generated. Add them on the bracket screen."
    );
  }

  const seedCount = Math.min(format.seedCount, Math.max(seated.length, 2));
  if (format.seedCount > seated.length) {
    problems.push(
      `The format seeds ${format.seedCount} into the knockout but only ${seated.length} entered.`
    );
  }

  const finalCourt: CourtId = format.finalStage === "end-of-tournament" ? "A" : format.court;

  if (seedCount >= 4) {
    drafts.push({
      slot: "sf1",
      court: finalCourt,
      stage: "semifinal",
      red: TBD("seed 1"),
      white: TBD("seed 4"),
    });
    drafts.push({
      slot: "sf2",
      court: finalCourt,
      stage: "semifinal",
      red: TBD("seed 3"),
      white: TBD("seed 2"),
    });
    drafts.push({
      slot: "final",
      court: finalCourt,
      stage: "final",
      red: TBD("winner of sf1"),
      white: TBD("winner of sf2"),
    });
  } else if (seedCount >= 2) {
    drafts.push({
      slot: "final",
      court: finalCourt,
      stage: "final",
      red: TBD("seed 1"),
      white: TBD("seed 2"),
    });
  }

  return {
    bracket: {
      id: division.id,
      year,
      divisionId: division.id,
      format,
      status: "draft",
      entrants: seated,
      ...(groups.length ? { groups } : {}),
      manualEdits: 0,
    },
    matches: materialise(year, division, drafts),
    problems,
  };
}

// ── Double elimination ─────────────────────────────────────────────

/**
 * Everybody fights once, then winners are crossed against losers.
 *
 * **Not a losers' bracket.** `DoubleElimFormat` says why the name is kept
 * anyway. The shape is:
 *
 *   q1: A v B      q2: C v D
 *   r1: winner q1 v loser q2      r2: winner q2 v loser q1
 *   then a single elimination between the winners of r1, r2, …
 *
 * **The cross is what makes it worth doing.** Pairing each winner against the
 * loser of the *same* match would just be a rematch, and pairing winners
 * against winners would put the two strongest out of four into round two
 * together while both losers went home. Crossing means everybody gets a second
 * match against somebody they have not just fought.
 *
 * Seeded before pairing, so the strongest meet as late as the shape allows —
 * the same `bySeedStrength` every other format uses, and the same reason.
 */
function doubleElimination(
  year: string,
  division: Division,
  format: Extract<BracketFormat, { type: "double-elim" }>,
  entrants: DrawEntrant[],
  problems: string[]
): DrawResult {
  const ordered = [...entrants].sort(bySeedStrength);
  const seated = ordered.map((entrant, i) => toBracketEntrant(entrant, i, { seed: i + 1 }));

  if (seated.length < 4) {
    problems.push(
      `Double elimination needs four entrants to cross winners against losers; ${seated.length} entered. ` +
        "A single-elimination draw is the right shape for a division this size."
    );
    return { bracket: { ...emptyBracket(year, division), format, entrants: seated }, matches: [], problems };
  }

  const drafts: MatchDraft[] = [];
  const finalCourt: CourtId = format.finalStage === "end-of-tournament" ? "A" : format.court;

  /*
   * An odd entrant cannot be paired, so the top seed skips the qualifying round
   * and enters the elimination stage directly.
   *
   * Reported rather than absorbed: a bye past two matches is a real advantage,
   * and the organizer is the one who should decide whether to accept it or find
   * another entrant.
   */
  const bye = seated.length % 2 === 1 ? seated[0] : null;
  const paired = bye ? seated.slice(1) : seated;
  if (bye) {
    problems.push(
      `${bye.label} has a bye into the knockout — ${seated.length} entered and the qualifying round pairs everybody.`
    );
  }

  // Strongest against weakest, the way every seeded first round is drawn.
  const pairs: [BracketEntrant, BracketEntrant][] = [];
  for (let i = 0; i < paired.length / 2; i += 1) {
    pairs.push([paired[i], paired[paired.length - 1 - i]]);
  }

  pairs.forEach(([red, white], i) => {
    drafts.push({
      slot: `q${i + 1}`,
      court: format.court,
      stage: "seeding",
      red: sideFor(red),
      white: sideFor(white),
    });
  });

  // The cross: winner of one pair against the loser of the next, wrapping.
  pairs.forEach((_, i) => {
    const next = (i + 1) % pairs.length;
    drafts.push({
      slot: `r${i + 1}`,
      court: format.court,
      // The crossing round is an elimination like any other: losing it puts you
      // out. Only the qualifying round before it does not.
      stage: "elimination",
      red: TBD(`winner of q${i + 1}`),
      white: TBD(`loser of q${next + 1}`),
    });
  });

  /*
   * Then an ordinary knockout between whoever came through, plus the bye.
   *
   * Built round by round from `winner of` references rather than by reusing
   * `eliminationTree`, because the entrants here are not people yet — they are
   * slots that will not have names until the crossing round is fought.
   */
  let round = pairs.map((_, i) => `r${i + 1}`);
  if (bye) round = [`bye-${bye.id}`, ...round];

  let depth = 1;
  while (round.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < round.length; i += 2) {
      const left = round[i];
      const right = round[i + 1];

      // An odd survivor carries forward rather than fighting nobody.
      if (right === undefined) {
        next.push(left);
        continue;
      }

      const last = round.length === 2;
      const slot = last ? "final" : `b${depth}-${next.length + 1}`;
      drafts.push({
        slot,
        court: last ? finalCourt : format.court,
        stage: last ? "final" : "elimination",
        red: refFor(left, bye),
        white: refFor(right, bye),
      });
      next.push(slot);
    }
    round = next;
    depth += 1;
  }

  if (format.thirdPlace && pairs.length >= 2) {
    problems.push(
      "A third-place match is not generated for this format — add it on the bracket screen if it is being fought."
    );
  }

  return {
    bracket: { ...emptyBracket(year, division), format, entrants: seated },
    matches: materialise(year, division, drafts),
    problems,
  };
}

/** A slot name becomes either a standing entrant (the bye) or a reference. */
function refFor(slot: string, bye: BracketEntrant | null): MatchSide {
  return bye && slot === `bye-${bye.id}` ? sideFor(bye) : TBD(`winner of ${slot}`);
}
