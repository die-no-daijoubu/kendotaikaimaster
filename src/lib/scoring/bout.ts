/**
 * One bout: ippon symbols, what counts, and whether it is settled.
 *
 * Split out of `scoring.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import type { BoutScore, Division, IpponSymbol, MarkSymbol, ScoreEvent, SideId } from "@/types";


import { boutKeys } from "./stages";

/**
 * Who won.
 *
 * Pure, and checked by `npm run verify:scoring`. Paper stays the source of
 * truth for the 24th — an organizer can always override a result and the
 * override is recorded — but the arithmetic underneath still has to be right,
 * because it is what fills in the next round of the bracket and what the
 * results screen proposes.
 *
 * Three rules that are easy to get wrong and were written from the FIK
 * regulations and a printed program's own scoring note:
 *
 *   1. **Two hansoku give the opponent an ippon.** Not a point in some separate
 *      column — an actual ippon, which can win the match. Counting them
 *      separately is the classic bug: the scoreboard says 1–1 and the shinpan
 *      has already raised the flag.
 *   2. **A team match is decided on bouts won, then on ippons.** Not on total
 *      ippons first. A team that wins three bouts 1–0 beats a team that wins
 *      two bouts 2–0, and reading the totals row first inverts that.
 *   3. **The short-team handicap subtracts from the *result*, not the bouts.**
 *      The rule: an undersized team's spare fights twice and the team is
 *      docked 2. The shinpan call and the scoreboard stay honest; the table
 *      does the subtraction, exactly as the program says.
 */

export const IPPON_SYMBOLS: readonly IpponSymbol[] = ["M", "K", "D", "T"] as const;

export const IPPON_LABEL: Record<IpponSymbol, string> = {
  M: "Men",
  K: "Kote",
  D: "Do",
  T: "Tsuki",
};

/**
 * What gets printed on the sheet, which is more than a shinpan can call.
 *
 * `IpponSymbol` is the four strikes and nothing else, and the four buttons are
 * the only thing that writes one. The three below are **folded, never stored**:
 * an `I` out of the opponent's penalties, an `O` or an `H` out of `decision` and
 * `winner`. Writing them into `events` would make the marks and the decision two
 * records of one fact, and changing a forfeit from red to white would leave the
 * `O`s on the wrong side until something re-synced them.
 */
export const MARK_LABEL: Record<MarkSymbol, string> = {
  ...IPPON_LABEL,
  I: "Ippon on hansoku",
  O: "Fusensho",
  H: "Hantei",
};

/**
 * A fusensho is 2-0, and a hantei is worth one point to the side the flags went
 * to. Both feed `creditedIppons`, so both reach the ippon totals a team match is
 * decided on after bouts won — which is the whole point of recording them as
 * marks rather than as a bare winner.
 */
export const FORFEIT_IPPONS = 2;
export const HANTEI_IPPONS = 1;

export function emptyBout(): BoutScore {
  return { events: [], winner: null, completed: false };
}

/** The maximum points either side can hold at once. Two ippons end a bout. */
export const MAX_STANDING_IPPONS = 2;

/** Hansoku are cumulative, but a bout with six penalties has other problems. */
export const MAX_HANSOKU = 6;

/**
 * A bout as the folds below require it, whatever shape it was stored in.
 *
 * `BoutScore` used to be two parallel arrays of symbols and two penalty counts.
 * A handful of documents in that shape exist — they were written while the app
 * was being tested — and a pure function that throws on one takes down the
 * whole score sheet for a court table that has done nothing wrong. So the old
 * shape is folded forward here rather than defended against everywhere.
 *
 * Red's points come before white's, because the old shape genuinely does not
 * record which came first. Inventing an interleaving would be worse than
 * admitting the order is unknown for those few rows.
 */
export function normalizeBout(bout: BoutScore | LegacyBoutScore | undefined): BoutScore {
  if (!bout) return emptyBout();
  if (Array.isArray((bout as BoutScore).events)) {
    /**
     * Rebuilt rather than returned as-is, so the optional fields are **omitted
     * when unset instead of carrying an explicit `undefined`** — which Firestore
     * rejects outright. Clearing a decision on the sheet is a patch that sets
     * the key to `undefined`, and every one of those passes through here.
     */
    const already = bout as BoutScore;
    return {
      events: already.events,
      winner: already.winner ?? null,
      completed: already.completed ?? false,
      ...(already.decision ? { decision: already.decision } : {}),
      ...(already.encho ? { encho: true } : {}),
    };
  }

  const legacy = bout as LegacyBoutScore;
  const events: ScoreEvent[] = [
    ...(legacy.redIppons ?? []).map<ScoreEvent>((symbol) => ({ kind: "ippon", side: "red", symbol })),
    ...(legacy.whiteIppons ?? []).map<ScoreEvent>((symbol) => ({
      kind: "ippon",
      side: "white",
      symbol,
    })),
    ...Array.from<unknown, ScoreEvent>({ length: legacy.redHansoku ?? 0 }, () => ({
      kind: "hansoku",
      side: "red",
    })),
    ...Array.from<unknown, ScoreEvent>({ length: legacy.whiteHansoku ?? 0 }, () => ({
      kind: "hansoku",
      side: "white",
    })),
  ];

  return {
    events,
    ...(legacy.decision ? { decision: legacy.decision } : {}),
    winner: legacy.winner ?? null,
    completed: legacy.completed ?? false,
  };
}

/** The shape `BoutScore` had before the event list. Read, never written. */
interface LegacyBoutScore {
  redIppons?: IpponSymbol[];
  whiteIppons?: IpponSymbol[];
  redHansoku?: number;
  whiteHansoku?: number;
  decision?: BoutScore["decision"];
  winner?: BoutScore["winner"];
  completed?: boolean;
}

/** Every ippon a side was awarded, with where each one sits in `events`. */
export function ipponEntries(
  bout: BoutScore,
  side: SideId
): { symbol: IpponSymbol; index: number; cancelled: boolean }[] {
  const events = bout.events ?? [];
  const cancelled = new Set(events.filter((e) => e.kind === "torikeshi").map((e) => e.index));
  const out: { symbol: IpponSymbol; index: number; cancelled: boolean }[] = [];
  events.forEach((event, index) => {
    if (event.kind !== "ippon" || event.side !== side) return;
    out.push({ symbol: event.symbol, index, cancelled: cancelled.has(index) });
  });
  return out;
}

/**
 * The points a side still holds — every ippon they were awarded, less any that
 * were taken back.
 *
 * Returned as symbols and in order, because that is what the sheet prints.
 */
export function standingIppons(bout: BoutScore, side: SideId): IpponSymbol[] {
  return ipponEntries(bout, side)
    .filter((entry) => !entry.cancelled)
    .map((entry) => entry.symbol);
}

/** The points this side had taken back, for the struck-through line. */
export function cancelledIppons(bout: BoutScore, side: SideId): IpponSymbol[] {
  return ipponEntries(bout, side)
    .filter((entry) => entry.cancelled)
    .map((entry) => entry.symbol);
}

/** Penalties earned by a side. */
export function hansokuCount(bout: BoutScore, side: SideId): number {
  return (bout.events ?? []).filter((e) => e.kind === "hansoku" && e.side === side).length;
}

/** Who opened the scoring, and with what. */
export interface FirstPoint {
  side: SideId;
  /** The strike, or `"hansoku"` when the point came off the opponent's penalties. */
  from: IpponSymbol | "hansoku";
  /** Where it sits in `events`. */
  index: number;
}

/** One point in the run of play, in the order it was called. */
export interface PlayedPoint extends FirstPoint {
  /** A torikeshi took it back. It still happened, so it is still listed. */
  cancelled: boolean;
}

/**
 * The points of one bout, **in the order they were scored, across both sides**.
 *
 * This is the question `ScoreEvent[]` exists to answer. The list is interleaved
 * rather than kept in a column each precisely so the sequence survives — two
 * parallel arrays record that each side scored and lose the order between them.
 * It has been recorded since the event list landed and no screen ever drew it:
 * red holding M and K beside white holding D says nothing about whether the bout
 * went M, D, K or D, M, K.
 *
 * Three things it deliberately does:
 *
 *   - **A cancelled point stays in the run**, marked. It was called, the flags
 *     went up, and the sheet should say so — that is the whole reason a torikeshi
 *     is its own event rather than a deletion.
 *   - **A hansoku-derived point counts, and lands on the opponent.** Two
 *     penalties give the other side a real ippon at the moment the second is
 *     called. A fold that only looked at `kind: "ippon"` would show no points at
 *     all in a bout won on penalties.
 *   - **Only the even hansoku score.** A single one is a warning, and listing it
 *     as a point would put a mark on the sheet nobody was awarded.
 */
export function runOfPlay(bout: BoutScore): PlayedPoint[] {
  const events = bout.events ?? [];
  const cancelled = new Set(events.filter((e) => e.kind === "torikeshi").map((e) => e.index));
  const hansoku: Record<SideId, number> = { red: 0, white: 0 };
  const out: PlayedPoint[] = [];

  events.forEach((event, index) => {
    if (event.kind === "ippon") {
      out.push({ side: event.side, from: event.symbol, index, cancelled: cancelled.has(index) });
      return;
    }
    if (event.kind === "hansoku") {
      hansoku[event.side] += 1;
      if (hansoku[event.side] % 2 === 0) {
        out.push({
          side: event.side === "red" ? "white" : "red",
          from: "hansoku",
          index,
          // A hansoku point cannot be taken back by a torikeshi: a torikeshi
          // names the position of an *ippon* event, and `boutProblems` refuses
          // one that points at anything else.
          cancelled: false,
        });
      }
    }
  });

  return out;
}

/**
 * Who put the first point on the board.
 *
 * The first point of the run that still stands — **a point taken back was never
 * first**, and the lead moves to whoever was next. Expressed over `runOfPlay`
 * rather than folded a second time, so the sheet's sequence and its "first
 * point" line cannot disagree about which mark came first.
 *
 * It decides nothing. See `groupStandings` for why the rules do not use
 * it to break a tie.
 */
export function firstPoint(bout: BoutScore): FirstPoint | undefined {
  const first = runOfPlay(bout).find((point) => !point.cancelled);
  return first ? { side: first.side, from: first.from, index: first.index } : undefined;
}

/** The first point of a whole match, and which bout it was scored in. */
export function firstPointOfMatch(
  division: Pick<Division, "kind" | "teamSize">,
  bouts: Record<string, BoutScore>
): (FirstPoint & { boutKey: string }) | undefined {
  // In bout order, not in event-timestamp order: a team match is fought Senpo
  // first and the sheet reads down the positions, so "first" means the first
  // point of the first bout that had one.
  for (const key of boutKeys(division)) {
    const found = bouts[key] ? firstPoint(normalizeBout(bouts[key])) : undefined;
    if (found) return { ...found, boutKey: key };
  }
  return undefined;
}

/**
 * Ippons actually credited to a side: their own standing points, plus one for
 * every two penalties against their opponent.
 *
 * Integer division, so a single hansoku is worth nothing — which is right. It
 * is a warning until it is repeated.
 */
export function creditedIppons(bout: BoutScore, side: SideId): number {
  // A forfeit is **absolute**: the bout was not fought, so there is nothing on
  // the sheet to add to and 2-0 is the whole of it. A hantei is **additive**:
  // the bout *was* fought, and the flags add a point to whatever the two of them
  // scored. The difference is what the two things are, not a special case.
  if (bout.decision === "forfeit") return bout.winner === side ? FORFEIT_IPPONS : 0;

  const own = standingIppons(bout, side).length;
  const opponentHansoku = hansokuCount(bout, side === "red" ? "white" : "red");
  const hantei = bout.decision === "hantei" && bout.winner === side ? HANTEI_IPPONS : 0;
  return own + Math.floor(opponentHansoku / 2) + hantei;
}

/** One mark as the sheet prints it. */
export interface PlayedMark {
  symbol: MarkSymbol;
  /** A torikeshi took it back. It still happened, so it is still listed. */
  cancelled: boolean;
  /**
   * Where this mark's `ippon` event sits in `events`, when it has one.
   *
   * **Absent for `I`, `O` and `H`**, which are folded rather than stored, and
   * that absence is load-bearing: a torikeshi names the position of an ippon,
   * so a mark with no position is one the sheet must not offer to take back.
   * Half a forfeit is not a thing; press the button again.
   */
  index?: number;
}

/**
 * The marks to print for one side, in the order they were made.
 *
 * Everything `runOfPlay` knows, plus the two that come off `decision`. A
 * cancelled point stays in the list, struck through, for the same reason a
 * torikeshi is an event rather than a deletion.
 */
export function boutMarks(bout: BoutScore, side: SideId): PlayedMark[] {
  if (bout.decision === "forfeit") {
    return bout.winner === side
      ? Array.from({ length: FORFEIT_IPPONS }, () => ({ symbol: "O" as MarkSymbol, cancelled: false }))
      : [];
  }

  const out: PlayedMark[] = runOfPlay(bout)
    .filter((point) => point.side === side)
    .map((point) =>
      point.from === "hansoku"
        ? { symbol: "I" as MarkSymbol, cancelled: false }
        : { symbol: point.from as MarkSymbol, cancelled: point.cancelled, index: point.index }
    );

  // Last, because the flags come out at the end of a bout that stayed level.
  if (bout.decision === "hantei" && bout.winner === side) {
    out.push({ symbol: "H", cancelled: false });
  }
  return out;
}

/**
 * One cell of a bout grid: a mark, in the order it was called.
 *
 * `"hansoku"` is its own symbol here and is **not** a `MarkSymbol`. A penalty is
 * not a point — `MarkSymbol`'s three folded values (`I`, `O`, `H`) are all
 * things somebody was *awarded* — and mixing it in would put it in reach of
 * `MARK_LABEL` and of every sheet that prints a score.
 */
export interface GridMark {
  symbol: MarkSymbol | "hansoku";
  cancelled: boolean;
  /** Where its event sits, so a caller can point at one. */
  index: number;
}

/**
 * One side's marks with their **penalties shown in place** — the public grid.
 *
 * `boutMarks` is what a score *sheet* prints: the points, and nothing that is
 * not a point. This is what a paper bracket at a court table looks like, where
 * a single hansoku is written down as △ at the moment it is called even though
 * it scores nothing. follow-up asked for that.
 *
 * **A separate function rather than a flag on `boutMarks`**, because that one's
 * missing `index` on `I`, `O` and `H` is load-bearing — it is how the score
 * sheet knows which marks a torikeshi may point at — and widening its return
 * would put a penalty inside a list every scoring screen treats as points.
 *
 * Ordered by event position across both kinds, so `M △` reads in the order the
 * shinpan called them. A hansoku-derived point still lands on the *opponent*
 * at the index of the second penalty, exactly as `runOfPlay` folds it, so the
 * two sides' grids agree about when the point arrived.
 */
export function boutGrid(bout: BoutScore, side: SideId): GridMark[] {
  // A forfeit was not fought: two fusensho and nothing else, and no penalty can
  // have been called in a bout nobody stood up for.
  if (bout.decision === "forfeit") {
    return bout.winner === side
      ? Array.from({ length: FORFEIT_IPPONS }, (_, i) => ({
          symbol: "O" as MarkSymbol,
          cancelled: false,
          index: i,
        }))
      : [];
  }

  const events = bout.events ?? [];
  const marks: GridMark[] = runOfPlay(bout)
    .filter((point) => point.side === side)
    .map((point) => ({
      symbol: point.from === "hansoku" ? ("I" as MarkSymbol) : (point.from as MarkSymbol),
      cancelled: point.cancelled,
      index: point.index,
    }));

  events.forEach((event, index) => {
    if (event.kind === "hansoku" && event.side === side) {
      marks.push({ symbol: "hansoku", cancelled: false, index });
    }
  });

  marks.sort((a, b) => a.index - b.index);

  // Last, because the flags come out at the end of a bout that stayed level.
  if (bout.decision === "hantei" && bout.winner === side) {
    marks.push({ symbol: "H", cancelled: false, index: events.length });
  }
  return marks;
}

/**
 * Whether the sheet can already see that this bout is over.
 *
 * Two credited points ends it by rule, and so does any call that names a
 * winner. **This is what replaced most of the "Fought" checkbox**: the only
 * ending it cannot see is the clock running out at 0-0 or 1-0, which no mark
 * expresses and which is the one case a scorekeeper still has to state.
 */
export function boutIsSettled(bout: BoutScore): boolean {
  if (bout.decision === "forfeit" || bout.decision === "hantei" || bout.decision === "draw") {
    return bout.winner != null;
  }
  return (
    creditedIppons(bout, "red") >= MAX_STANDING_IPPONS ||
    creditedIppons(bout, "white") >= MAX_STANDING_IPPONS
  );
}

/**
 * Whether this bout has finished — settled by its marks, or said to be.
 *
 * Read everywhere `completed` used to be read directly, so a bout that is
 * plainly over counts as over whether or not anybody ticked a box. `completed`
 * stays stored because it is the only record of a bout that ended on time
 * without being settled.
 */
/**
 * Whether a bout counts toward the match result.
 *
 * `boutComplete` plus one rule that applies **only to a team match**: a bout
 * with marks on it has been fought. The organizer asked for it in those terms —
 * *"if scores etc are entered, they should automatically be considered fought.
 * I should not need to click a fought checkbox separately for team matches"* —
 * after entering all five positions of four Teams matches and finding nobody
 * had advanced out of any of them.
 *
 * **Why teams and not individuals.** For an individual, the bout *is* the
 * match, so one point on the board would make a match that is still being
 * fought look finished, and `fillPlaceholders` would advance somebody at 1–0
 * with two minutes left. That is the hazard `tallyMatch` was written to avoid
 * and it is not worth trading. For a team, `everyBoutIn` needs **all five**
 * positions to carry marks, and a team match with marks in all five positions
 * is over — the next pair cannot step up if the last one already fought.
 *
 * A bout the clock ran out on at 0–0 is still the case the checkbox exists for,
 * in both kinds: nothing was recorded, so nothing here can see it.
 */
export function boutIn(
  bout: BoutScore | undefined,
  kind: "individual" | "team"
): boolean {
  if (!bout) return false;
  if (boutComplete(bout)) return true;
  return kind === "team" && (bout.events ?? []).length > 0;
}

export function boutComplete(bout: BoutScore | undefined): boolean {
  if (!bout) return false;
  return bout.completed || boutIsSettled(bout);
}

/**
 * What is wrong with a bout, in words, or nothing.
 *
 * The rules the event list makes checkable and the old parallel arrays did not.
 * Enforced here and mirrored in `boutScoreSchema`, so a bad sheet is refused at
 * the edge and the folds above can trust what they are folding.
 */
export function boutProblems(bout: BoutScore): string[] {
  const out: string[] = [];

  for (const side of ["red", "white"] as SideId[]) {
    const standing = standingIppons(bout, side).length;
    if (standing > MAX_STANDING_IPPONS) {
      out.push(`${side} holds ${standing} points, and two wins a bout.`);
    }
    if (hansokuCount(bout, side) > MAX_HANSOKU) {
      out.push(`${side} has more than ${MAX_HANSOKU} hansoku.`);
    }
  }

  const cancelled = new Set<number>();
  (bout.events ?? []).forEach((event, position) => {
    if (event.kind !== "torikeshi") return;
    const target = bout.events?.[event.index];
    if (!target || target.kind !== "ippon") {
      out.push("A torikeshi cancels something that is not a point.");
      return;
    }
    if (target.side !== event.side) {
      out.push("A torikeshi cancels a point awarded to the other side.");
    }
    if (event.index >= position) {
      // A point cannot be taken back before it was called; that ordering is the
      // only thing making the list readable as a sequence.
      out.push("A torikeshi is recorded before the point it cancels.");
    }
    if (cancelled.has(event.index)) out.push("The same point is cancelled twice.");
    cancelled.add(event.index);
  });

  return out;
}

/**
 * The winner of one bout, from the marks on the sheet.
 *
 * `decision` wins where it is set — a forfeit or a hantei is a call, not a
 * count, and a hantei that disagreed with the ippon tally would be exactly the
 * case where the count must not be believed. Everything else is arithmetic.
 */
export function resolveBout(bout: BoutScore): SideId | "draw" | null {
  if (bout.decision === "forfeit") return bout.winner;
  if (bout.decision === "hantei" || bout.decision === "draw") return bout.winner;

  const red = creditedIppons(bout, "red");
  const white = creditedIppons(bout, "white");
  if (red === white) return boutComplete(bout) ? "draw" : null;
  return red > white ? "red" : "white";
}

// ─────────────────────────────────────────────────────────────────────────────
// What this stage is allowed to end in
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Whether a stage has to produce a winner.
 *
 * **Stage-dependent, not division-dependent** — the distinction a rules document
 * force: "2′, no encho or hantei in round robin" means a drawn pool match is a
 * legal, final result and the standings handle it. A knockout is the opposite:
 * somebody has to advance.
 */
