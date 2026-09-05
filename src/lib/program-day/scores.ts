/**
 * Live scores.
 *
 * Split out of `program-day.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { feederIdOf } from "@/lib/brackets";
import { getBrackets, getMatches } from "@/lib/brackets-admin";
import { codesFor } from "@/lib/divisions";
import { getNameIndex, type ProgramContext } from "@/lib/program";
import { forPublic, whereToStand, type NameIndex, type PublicNotice } from "@/lib/publication";
import { courtOrder, type ScheduleMatch } from "@/lib/schedule";
import { SUDDEN_DEATH_KEY, boutGrid, boutKeys, effectiveWinner, firstPoint, normalizeBout, resolveBout } from "@/lib/scoring";
import { getSchedule } from "@/lib/tournament";
import type { CourtId, Division, MarkSymbol, Match, MatchScore, ScoresDetail } from "@/types";


import { bracketStatusesOf } from "./draws";
import type { RunState } from "./schedule";

/**
 * One mark on the grid, in the order it was called.
 *
 * `"hansoku"` prints as △, the way a court table writes a penalty on paper even
 * though it scores nothing on its own.
 */
export interface PublicMark {
  symbol: MarkSymbol | "hansoku";
  /** A torikeshi took it back. Drawn with a slash through it. */
  cancelled: boolean;
  /** The first point of the whole match — circled, the way a sheet rings it. */
  first?: boolean;
}

/**
 * One bout of a match, at `marks` detail.
 *
 * `key` is `"single"` for an individual, a `TeamPosition` for a team, and
 * `"sudden-death"` for the extra bout a drawn knockout team match needs. The
 * tiebreak is deliberately outside the score — a team match that finished 2–2
 * finished 2–2 — so it prints as its own row rather than as a third point.
 */
export interface PublicBout {
  key: string;
  red: PublicMark[];
  white: PublicMark[];
  winner: "red" | "white" | "draw" | null;
  /** Hikiwake. The centre of the row carries a ✕ instead of the dividing rule. */
  drawn: boolean;
  /** It went to overtime. A data point and nothing else — it decides nothing. */
  encho?: boolean;
  /** The flags decided it. The winning side also carries an `H`. */
  hantei?: boolean;
}

/** One match on `/scores`. */
export interface PublicScoreLine {
  id: string;
  code: string;
  divisionId: string;
  divisionName: string;
  kind: "individual" | "team";
  red: string;
  white: string;
  court: CourtId;
  /** From `whereToStand`, and only when the sheet and the court disagree. */
  moveNotice?: string;
  state: RunState;
  winner: "red" | "white" | "draw" | null;
  walkover: boolean;
  /**
   * The one thing the marks and the bold name cannot say — "walkover",
   * "declared", "hikiwake" — and nothing else.
   *
   * **No scoreline.** "1–0 to Reese Fairbanks-Zabriskie" repeated a name that is
   * already in bold on the line above and a number the grid already draws; the
   * organizer called it unnecessary text and it is gone. What is left is the
   * handful of outcomes no mark expresses: a match nobody fought, one an
   * organizer declared, and a draw where there is no grid to carry the ✕.
   */
  outcome?: string;
  /** Something has actually been marked against it — see `scoreLinesFor`. */
  recorded?: boolean;
  /**
   * Bout wins for a team, ippons for an individual.
   *
   * A team match collapses to these two numbers — `4 | 0` — and opens to the
   * five positions behind them. An individual's marks are the whole story
   * already, so nothing draws these there.
   */
  points?: { red: number; white: number };
  /**
   * Marked, but not settled: a live match, or one entered without its bouts
   * being called fought. The number beside it can still move.
   */
  provisional?: boolean;
  /**
   * How an empty seat gets filled — "winner of 5", "A1".
   *
   * A knockout slot carries the label `"—"` until the match feeding it is
   * fought, and a row reading `— v —` tells a reader nothing. Saying what the
   * seat is waiting for is both true and more useful: it names the match to go
   * and watch. The same choice `/next` made for `opponentPending`.
   */
  redPending?: string;
  whitePending?: string;
  /** Only built at `marks` detail, and only where a score exists. */
  bouts?: PublicBout[];
}

export interface PublicScoreCourt {
  court: CourtId;
  lines: PublicScoreLine[];
}

export interface PublicScores {
  detail: ScoresDetail;
  courts: PublicScoreCourt[];
  /** Every division a visitor may filter to, in card order. */
  divisions: { id: string; name: string }[];
  /** The one they have filtered to, when the id resolves to a visible division. */
  selected?: { id: string; name: string };
  notices: PublicNotice[];
}

/**
 * Every match a visitor may read, grouped by the court it is being fought on.
 *
 * **Grouped by where it is, not where it was drawn.** A reader standing at court
 * B wants court B's afternoon, and a match moved there belongs in that list —
 * `whereToStand` decides, and the row carries the sentence saying it moved.
 *
 * **Ordered by `courtOrder`, not by `sequence`.** The number on the sheet
 * restarts per division, so sorting on it deals the divisions out round by
 * round — every division's first match, then every division's second. The
 * grid's block order decides and the sheet number breaks ties, which is the
 * same answer `/admin/matches` gives; the comment on `courtOrder` is the
 * argument and this does not restate it.
 *
 * **Gated as `scores`**, which `divisionVisibility` resolves into three
 * separate questions — the year's scores switch, the brackets switch it rides
 * on, and the division's own draw being published. A division running on paper
 * drops out with a notice, because a court on a clipboard is not entering the
 * numbers this page prints.
 */
export async function getPublicScores(
  context: ProgramContext,
  divisionId?: string
): Promise<PublicScores> {
  const { year, divisions, published, scoresDetail } = context;
  const [brackets, matches, schedule, index] = await Promise.all([
    getBrackets(year),
    getMatches(year),
    getSchedule(year),
    getNameIndex(context),
  ]);

  const { shown, notices } = forPublic({
    surface: "scores",
    published,
    divisions,
    bracketStatuses: bracketStatusesOf(brackets),
  });

  const visible = shown.filter((division) => matches.some((m) => m.divisionId === division.id));
  const selected = visible.find((d) => d.id === divisionId);
  const wanted = selected ? [selected] : visible;

  const byCourt = new Map<CourtId, { line: PublicScoreLine; sort: ScheduleMatch }[]>();

  for (const division of wanted) {
    const own = matches.filter((m) => m.divisionId === division.id);
    if (!own.length) continue;

    for (const line of scoreLinesFor(division, own, scoresDetail, index)) {
      const match = own.find((m) => m.id === line.id)!;
      const list = byCourt.get(line.court) ?? [];
      list.push({ line, sort: match });
      byCourt.set(line.court, list);
    }
  }

  const courts: PublicScoreCourt[] = [...byCourt.entries()]
    .map(([court, rows]) => ({
      court,
      lines: rows.sort((a, b) => courtOrder(schedule, court)(a.sort, b.sort)).map((r) => r.line),
    }))
    .sort((a, b) => a.court.localeCompare(b.court));

  return {
    detail: scoresDetail,
    courts,
    divisions: visible.map((d) => ({ id: d.id, name: d.name })),
    ...(selected ? { selected: { id: selected.id, name: selected.name } } : {}),
    notices,
  };
}

/**
 * One division's matches, as the public reads them back.
 *
 * **The one builder for a public match row**, shared by `/scores` and by the
 * modal on `/brackets/[divisionId]`. Two builders would
 * be two answers to "what does this match say", and the one a competitor opened
 * would be whichever page they happened to be on.
 *
 * `detail` carries the gate as well as the setting. **`"none"` is the scores
 * page being switched off**, and it is not the same as having nothing to say:
 * the row still names both competitors, their tasuki, the court and *who won* —
 * all of which the bracket sheet already shows — and withholds only the score
 * itself, the first point and the marks. Advancement is not a score, and the
 * modal must not contradict the sheet it opened from.
 */
export function scoreLinesFor(
  division: Division,
  own: Match[],
  detail: ScoresDetail | "none",
  index: NameIndex
): PublicScoreLine[] {
  const codes = codesFor(division, own);
  // The same abbreviator the draw uses, passed in rather than rebuilt: a
  // scoreline and the bracket it opens from must name a person identically.
  const named = (label: string) => (division.kind === "team" ? label : index.short(label));

  /**
   * "winner of a-r2m1" → "winner of MKA5".
   *
   * `feederIdOf` turns a slot reference into the match it names, and `codesFor`
   * turns that into the number on the bracket — which is the whole reason that
   * function is exported. Left as-is when it names something other than a match
   * in this division ("Winner of A", "A1", "Seed 4"), which are already the
   * words the printed sheet uses. A raw `a-r2m1` is an internal slot id and must
   * never reach a reader.
   */
  const pending = (sourceRef: string): string => {
    const feeder = feederIdOf(division.id, sourceRef);
    const code = feeder ? codes.get(feeder) : undefined;
    return code ? `winner of ${code}` : sourceRef;
  };

  return own.map((match) => {
    const location = whereToStand(match);
    const red = named(match.red.label);
    const white = named(match.white.label);

    /**
     * Whether anything has actually been recorded against this match.
     *
     * **Read off the marks, not off `state`.** Two real cases pull in opposite
     * directions and only the events separate them:
     *
     *   - A scorekeeper opens a sheet to look at it and the one-second autosave
     *     leaves a score object with **no events in it**. `0–0` printed against
     *     a team semifinal nobody had fought.
     *   - An organizer enters a whole team match on the Match Board without
     *     marking its bouts fought. `state` stays `upcoming` and `winner` stays
     *     null — `tallyMatch` will not call a half-scored match — but there are
     *     four real points on it. Saying "not fought yet" about that is the
     *     same lie in the other direction, and it is what a Teams draw
     *     showed.
     *
     * So: an override, a forfeit, a stated winner, or **any event on any bout**.
     */
    const recorded =
      Boolean(match.override) ||
      Boolean(match.forfeit) ||
      Boolean(
        match.score &&
          (match.score.winner !== null ||
            Object.values(match.score.bouts ?? {}).some((b) => (b.events ?? []).length > 0))
      );

    /**
     * On a court right now, so the marks can still move.
     *
     * **Live only.** It briefly also covered a match with marks and no called
     * winner — true, but on a running day that is most of the card, and a
     * warning on every row is a warning nobody reads. The organizer narrowed
     * it: `state` is the court saying a match is on the floor, and that is the
     * only case where a reader needs telling that a number will change.
     */
    const provisional = match.state === "active";

    /**
     * The outcomes a mark cannot express, and nothing more.
     *
     * `resultLabelFor` is still the two organizer boards' sentence and is
     * deliberately **not** used here any more: "1–0 to Reese Fairbanks-Zabriskie"
     * repeated a name already in bold and a number the grid already draws.
     * These three are what is left — a match nobody fought, one an organizer
     * declared, and a draw, which at `results` detail has no grid to carry its ✕.
     */
    const outcome =
      detail === "none" || !recorded
        ? undefined
        : match.forfeit
          ? "walkover"
          : match.override
            ? "declared"
            : // A draw is said **once**. At `marks` the grid carries a ✕ down the
              // centre and the word at the end of its row, so repeating it here
              // printed "drawn ✕ drawn" on a Freshman Youth pool.
              match.score?.winner === "draw" && detail !== "marks"
              ? "hikiwake"
              : undefined;


    return {
      id: match.id,
      code: codes.get(match.id) ?? String(match.sequence),
      divisionId: division.id,
      divisionName: division.name,
      kind: division.kind,
      red,
      white,
      court: location.court,
      ...(location.notice ? { moveNotice: location.notice } : {}),
      state:
        match.state === "completed" ? "done" : match.state === "active" ? "live" : "upcoming",
      winner: effectiveWinner(match),
      // `Match.forfeit` writes no marks on purpose. A walkover prints as a
      // walkover here as it does everywhere else, never as an invented score.
      walkover: Boolean(match.forfeit),
      ...(outcome ? { outcome } : {}),
      ...(recorded ? { recorded: true } : {}),
      // Bout wins for a team, ippons for an individual. Drawn as "4 | 0" on a
      // collapsed team row — the thing a reader wants before the positions.
      // The stored tally already counts a won daihyosen — see `tallyMatch`.
      ...(recorded && match.score
        ? { points: { red: match.score.redPoints, white: match.score.whitePoints } }
        : {}),
      ...(provisional && detail !== "none" ? { provisional: true } : {}),
      ...(match.red.entrantId || !match.red.sourceRef
        ? {}
        : { redPending: pending(match.red.sourceRef) }),
      ...(match.white.entrantId || !match.white.sourceRef
        ? {}
        : { whitePending: pending(match.white.sourceRef) }),
      ...(detail === "marks" && recorded && match.score && !match.forfeit
        ? { bouts: publicBouts(division, match.score) }
        : {}),
    } satisfies PublicScoreLine;
  });
}

/**
 * The marks on one match, bout by bout — one row of the grid each.
 *
 * `boutGrid` does the work, so a cancelled point and a penalty appear here in
 * exactly the order `runOfPlay` recorded them. The sudden-death bout is
 * appended when one was fought, because a drawn knockout team match is not
 * readable without it.
 *
 * **Each bout's own first point is ringed**, not the match's. A team match is
 * five matches, fought by five different people, and the organizer asked for it
 * in those terms: *"you want the first point of each bout (match) to be
 * circled, not just the first point of the whole team match."* An individual
 * match has one bout, so nothing changes there.
 */
function publicBouts(division: Division, score: MatchScore): PublicBout[] {
  const keys = [...boutKeys(division)];
  if (score.bouts[SUDDEN_DEATH_KEY]) keys.push(SUDDEN_DEATH_KEY);

  return keys.flatMap((key) => {
    const stored = score.bouts[key];
    if (!stored) return [];
    // Normalised for the same reason `firstPointOfMatch` normalises: a bout
    // written before the event list existed has to fold the same way, or the
    // circle lands on a mark the grid does not have.
    const bout = normalizeBout(stored);

    // `firstPoint` names an event position and `boutGrid` carries the same
    // positions, so the ring lands without folding the events a second time.
    const opener = firstPoint(bout);
    const marks = (side: "red" | "white") =>
      boutGrid(bout, side).map((m) => ({
        symbol: m.symbol,
        cancelled: m.cancelled,
        ...(opener && opener.side === side && opener.index === m.index ? { first: true } : {}),
      }));

    return [
      {
        key,
        red: marks("red"),
        white: marks("white"),
        winner: bout.winner,
        // `resolveBout`, not the stored `winner`. A level bout does not always
        // carry `"draw"` on it — a scorekeeper who ticks Fought at 1–1 leaves
        // `winner` null — and a Freshman Youth pool has it both ways.
        // The fold is what every other reader uses, so the ✕ follows it.
        drawn: resolveBout(bout) === "draw",
        ...(bout.encho ? { encho: true } : {}),
        ...(bout.decision === "hantei" ? { hantei: true } : {}),
      },
    ];
  });
}
