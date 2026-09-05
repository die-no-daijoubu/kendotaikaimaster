/**
 * Projecting a running order onto the clock.
 *
 * Split out of `schedule.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { matchesPerCourt } from "@/lib/schedule-plan";
import type { CourtId, Division, IsoTimestamp, Match, ScheduleBlock, TournamentSchedule } from "@/types";


import { OBSERVED_AFTER, SCHEDULE_DEFAULTS, byCourtOrder, median, minutesOfDay, nominalMinutes, observedMinutes, parseClock, type DivisionRules, type ScheduleMatch } from "./clock";

// ─────────────────────────────────────────────────────────────────────────────
// The projection
// ─────────────────────────────────────────────────────────────────────────────

export interface ProjectedMatch {
  matchId: string;
  /**
   * The block it is being run in. **Absent for a match moved onto this
   * court** — it belongs to no block here, which is precisely what the move
   * means.
   */
  blockId?: string;
  /** The court it was drawn on, when it is being fought somewhere else. */
  movedFrom?: CourtId;
  /** Minutes since midnight. `clockTime()` renders it. */
  start: number;
  minutes: number;
  /** True when this is a recorded fact rather than a projection. */
  actual: boolean;
  state: Match["state"];
}

export interface ProjectedBlock {
  blockId: string;
  court: CourtId;
  order: number;
  kind: ScheduleBlock["kind"];
  /** Set for a division block, so callers need not match on the label. */
  divisionId?: string;
  label: string;
  start: number;
  end: number;
  matchCount: number;
  /**
   * How many matches this block is expected to run in total, drawn or not.
   *
   * The same as `matchCount` once the draw matches the grid. Before that it is
   * the count the estimate is built from — and it is what says whether a
   * division paused for lunch stops on a round boundary or halfway through one.
   */
  expectedMatches: number;
  /**
   * Minutes added for matches this block will run but nobody has drawn yet.
   * Zero once the draw matches the grid.
   */
  estimatedMinutes?: number;
  completedCount: number;
  /** Everything in it has been fought. */
  done: boolean;
  /** Something in it is on now. */
  live: boolean;
  /**
   * Minutes past its pinned start. Only ever set on a pinned block, and the
   * single most useful number on the screen: "the finals are 40 minutes late"
   * is a decision to make at 3pm, not at 5:30.
   */
  lateBy?: number;
}

export interface ProjectedCourt {
  court: CourtId;
  blocks: ProjectedBlock[];
  /** Everything this court runs, blocks and guests alike, in calling order. */
  matches: ProjectedMatch[];
  /** What this court's matches are taking, and where that came from. */
  perMatchMinutes: number;
  basis: "observed" | "nominal";
  end: number;
}

/** One match being fought somewhere its division was not drawn. */
export interface MovedMatch {
  matchId: string;
  divisionId: string;
  /** Where it is being fought now. */
  court: CourtId;
  /** Where its division is drawn, and where it left. */
  from: CourtId;
  /** Minutes since midnight, on its new court's clock. */
  start: number;
  state: Match["state"];
}

export interface Projection {
  courts: ProjectedCourt[];
  /**
   * Matches on a court with no block for their division **and no record of
   * having been moved there**.
   *
   * A mistake, and the one this screen exists to catch: a division drawn
   * somewhere the grid does not put it. A match an organizer moved on the day
   * is not one of these — it is in `moved`, and it is projected.
   */
  unscheduled: ScheduleMatch[];
  /** Matches an organizer moved to another court on the day. Not a mistake. */
  moved: MovedMatch[];
  /** The latest any court is projected to finish. */
  end: number;
}

/** Courts a division occupies, so an undrawn block is sized as its share. */
function courtCount(blocks: ScheduleBlock[], divisionId: string): number {
  return new Set(
    blocks.filter((b) => b.kind === "division" && b.divisionId === divisionId).map((b) => b.court)
  ).size;
}

export interface ProjectInput {
  schedule: Pick<
    TournamentSchedule,
    "blocks" | "startsAt" | "turnaroundMinutes"
  >;
  matches: ScheduleMatch[];
  divisions: DivisionRules[];
  /** Now, for deciding whether a live match is already overrunning. */
  now?: IsoTimestamp;
  observedAfter?: number;
}

/**
 * How many pieces this court runs a division in, and which one this is.
 *
 * **Counted, never stored.** A division paused for lunch is two blocks sharing
 * a court, a division and a split label; the total is how many of them there
 * are. Storing it would be a second opinion about something the grid states,
 * and the two would disagree the first time somebody deleted one.
 */
export function partsOf(
  blocks: ScheduleBlock[],
  block: ScheduleBlock
): { index: number; total: number } {
  if (block.kind !== "division" || !block.divisionId) return { index: 0, total: 1 };
  const siblings = blocks.filter(
    (b) =>
      b.kind === "division" &&
      b.court === block.court &&
      b.divisionId === block.divisionId &&
      (b.splitLabel ?? "") === (block.splitLabel ?? "")
  );
  if (siblings.length < 2) return { index: 0, total: 1 };
  return { index: (block.part ?? 1) - 1, total: siblings.length };
}

/**
 * Everything on this court for this division and split, in fighting order.
 *
 * **A moved match is never claimed by a block**, even one that would otherwise
 * fit it. The move is an exception to the grid, recorded against one match, and
 * a grid that silently reabsorbed it would stop reporting the exception the
 * moment the arithmetic happened to line up.
 */
function matchesForBlock(block: ScheduleBlock, matches: ScheduleMatch[]): ScheduleMatch[] {
  if (block.kind !== "division" || !block.divisionId) return [];
  return matches
    .filter(
      (match) =>
        !match.movedFrom &&
        match.court === block.court &&
        match.divisionId === block.divisionId &&
        (!block.splitLabel || match.splitLabel === block.splitLabel)
    )
    .sort((a, b) => a.sequence - b.sequence);
}

/** Matches this block was drawn to run that an organizer sent elsewhere. */
function movedAwayFrom(block: ScheduleBlock, matches: ScheduleMatch[]): number {
  if (block.kind !== "division" || !block.divisionId) return 0;
  return matches.filter(
    (match) =>
      match.movedFrom?.court === block.court &&
      match.divisionId === block.divisionId &&
      (!block.splitLabel || match.splitLabel === block.splitLabel)
  ).length;
}

/** What identifies one court's run of a division, across its pieces. */
function partKey(block: ScheduleBlock): string {
  return `${block.court}/${block.divisionId}/${block.splitLabel ?? ""}`;
}

/**
 * How many matches the first piece of a paused division runs.
 *
 * **As many as fit before the break**, which is what the hall does: the court
 * keeps calling matches until it runs out of morning, and the rest waits until
 * after lunch. An even split is tidier arithmetic and the wrong answer — it
 * stops a court at 11:40 to eat at 12:15.
 *
 * `until` is when the break is called. That is knowable without circularity
 * because pausing a division across a break *holds* the break: the moment you
 * say "run what you can before lunch", lunch is at a time. Where there is no
 * time to fill to, the pieces fall back to an even split, which is the only
 * thing left to mean.
 *
 * The first piece always runs at least one match — a court that pauses before
 * it has started has not started — but it is **not** capped to leave work for
 * the pieces after it. If the whole division fits before the break then the
 * pause was not needed, and a grid that says so by leaving the second piece
 * empty is more use than one that manufactures a single match for it after
 * lunch.
 */
function fitsBefore(
  from: number,
  until: number | undefined,
  perMatch: number,
  remaining: number,
  piecesLeft: number
): number {
  if (until == null || perMatch <= 0) {
    // Nothing to fill to, so an even split is the only thing left to mean —
    // and there each piece keeps one, or the last is handed an empty division.
    return Math.min(Math.ceil(remaining / piecesLeft), Math.max(1, remaining - (piecesLeft - 1)));
  }
  return Math.min(remaining, Math.max(1, Math.floor((until - from) / perMatch)));
}

export function projectSchedule(input: ProjectInput): Projection {
  const first = project(input, new Map());

  /**
   * A break that runs on every court starts on every court at once.
   *
   * Lunch is one announcement to the whole room. Left to themselves the courts
   * reach it at four different times — whichever block each happens to finish —
   * and the grid then draws four lunches on four different rows, which is not
   * what the hall does and not what either printed program shows.
   *
   * So the courts that get there early wait, and the empty floor above their
   * lunch is drawn. That is the honest picture: an idle twenty minutes before
   * lunch is something to fix by dragging something into it, not something to
   * hide by letting one court eat at half past eleven.
   *
   * Derived on every projection from the shared `groupId`, never stored — the
   * blocks themselves carry no time at all.
   */
  const groupStart = new Map<string, number>();
  for (const court of first.courts) {
    for (const block of court.blocks) {
      const groupId = input.schedule.blocks.find((b) => b.id === block.blockId)?.groupId;
      if (!groupId) continue;
      groupStart.set(groupId, Math.max(groupStart.get(groupId) ?? 0, block.start));
    }
  }
  if (!groupStart.size) return first;

  const pins = new Map<string, number>();
  for (const block of input.schedule.blocks) {
    const at = block.groupId ? groupStart.get(block.groupId) : undefined;
    if (at != null) pins.set(block.id, at);
  }
  return project(input, pins);
}

/** One pass. `pins` holds starts worked out across courts, in minutes. */
function project(input: ProjectInput, pins: Map<string, number>): Projection {
  const { schedule, matches, divisions } = input;
  const divisionById = new Map(divisions.map((d) => [d.id, d]));
  const dayStart = parseClock(schedule.startsAt) ?? parseClock(SCHEDULE_DEFAULTS.startsAt)!;
  const nowMinutes = minutesOfDay(input.now);

  // Courts the grid uses, plus any court an organizer has moved a match onto.
  // A court with no blocks is not normally worth a column, but one that has
  // been handed somebody else's matches is running, and a projection that
  // skipped it would report those matches as a mistake.
  const courts = [
    ...new Set([
      ...schedule.blocks.map((b) => b.court),
      ...matches.filter((m) => m.movedFrom).map((m) => m.court),
    ]),
  ].sort();
  const claimed = new Set<string>();
  const out: ProjectedCourt[] = [];
  const moved: MovedMatch[] = [];

  for (const court of courts) {
    // `column`, not `blocks`: this used to shadow the whole grid, and
    // `courtCount` then counted the courts *this* court's blocks are on, which
    // is always one. A division split across four courts was sized as though it
    // were running all of its matches on each of them.
    const column = schedule.blocks
      .filter((b) => b.court === court)
      .sort((a, b) => a.order - b.order);

    const onCourt = matches.filter((m) => m.court === court);
    // What this court is actually managing, once it has run enough to say.
    const perMatchObserved = observedMinutes(
      onCourt.filter((m) => m.state === "completed"),
      schedule,
      input.observedAfter ?? OBSERVED_AFTER
    );

    const projectedBlocks: ProjectedBlock[] = [];
    const projectedMatches: ProjectedMatch[] = [];
    let cursor = dayStart;

    /**
     * Time one match onto this court's clock, and record it.
     *
     * The three sources in order — what happened, what is happening, what is
     * left. Shared by the blocks and by matches moved onto this court, which
     * are timed identically: a guest is ordinary work for whoever is running
     * it, and the only difference is that it belongs to no block.
     */
    const place = (
      match: ScheduleMatch,
      from: number,
      blockId?: string
    ): { start: number; next: number; completed: boolean; live: boolean } => {
      const expected =
        perMatchObserved ??
        nominalMinutes(divisionById.get(match.divisionId), match.stage, schedule);
      const started = minutesOfDay(match.startedAt);
      const finished = minutesOfDay(match.completedAt);
      const identity = {
        matchId: match.id,
        ...(blockId ? { blockId } : {}),
        ...(match.movedFrom ? { movedFrom: match.movedFrom.court } : {}),
        state: match.state,
      };

      if (match.state === "completed" && started != null && finished != null) {
        // What happened. Never projected over.
        projectedMatches.push({
          ...identity,
          start: started,
          minutes: Math.max(0, finished - started),
          actual: true,
        });
        return {
          start: started,
          next: finished + schedule.turnaroundMinutes,
          completed: true,
          live: false,
        };
      }

      if (match.state === "active" && started != null) {
        // What is happening. A match already past its estimate pushes the rest
        // of the court out rather than being wished forward.
        const elapsed = nowMinutes != null ? Math.max(0, nowMinutes - started) : 0;
        const minutes = Math.max(expected, elapsed);
        projectedMatches.push({ ...identity, start: started, minutes, actual: true });
        return { start: started, next: started + minutes, completed: false, live: true };
      }

      // What is left.
      projectedMatches.push({ ...identity, start: from, minutes: expected, actual: false });
      return { start: from, next: from + expected, completed: false, live: false };
    };

    /** How much of each paused division earlier pieces have already taken. */
    const takenMatches = new Map<string, number>();
    const takenShare = new Map<string, number>();

    /** When the next break on this court is called, if it is called at all. */
    const nextBreakAt = (index: number): number | undefined => {
      for (let i = index + 1; i < column.length; i += 1) {
        if (column[i].kind === "division") continue;
        const at = pins.get(column[i].id) ?? parseClock(column[i].pinnedStart);
        return at ?? undefined;
      }
      return undefined;
    };

    for (const [index, block] of column.entries()) {
      // A time somebody typed, or one worked out across the courts for a break
      // that runs on all of them.
      const pinned = pins.get(block.id) ?? parseClock(block.pinnedStart);
      // A pinned block holds its time when the court is early — the finals were
      // called at 5:30 whether or not court B has finished at 4:40.
      const start = pinned != null ? Math.max(pinned, cursor) : cursor;
      // Being pushed past the pin only *matters* where the time was called.
      // Lunch is "around 12:00": a court that gets there at 12:40 has a later
      // lunch, not a problem, and flagging every one of them red teaches an
      // organizer to ignore the colour that is supposed to mean something.
      const lateBy =
        pinned != null && block.pinnedRule === "fixed" && cursor > pinned
          ? cursor - pinned
          : undefined;

      const parts = partsOf(schedule.blocks, block);
      const divisionHere = block.divisionId ? divisionById.get(block.divisionId) : undefined;
      const perMatch =
        perMatchObserved ?? nominalMinutes(divisionHere, "pool", schedule);

      // A paused division takes as many matches as fit before the break; the
      // piece after it takes the rest.
      const all = matchesForBlock(block, onCourt);
      let blockMatches = all;
      if (parts.total > 1) {
        const key = partKey(block);
        const from = takenMatches.get(key) ?? 0;
        const rest = all.slice(from);
        const isLast = parts.index === parts.total - 1;
        const take = isLast
          ? rest.length
          : Math.min(
              rest.length,
              fitsBefore(start, nextBreakAt(index), perMatch, rest.length, parts.total - parts.index)
            );
        blockMatches = rest.slice(0, take);
        takenMatches.set(key, from + take);
      }
      for (const match of blockMatches) claimed.add(match.id);

      let inner = start;
      let completedCount = 0;
      let live = false;

      for (const match of blockMatches) {
        const placed = place(match, inner, block.id);
        inner = placed.next;
        if (placed.completed) completedCount += 1;
        if (placed.live) live = true;
      }

      // A break is as long as it is told to be.
      //
      // A division is sized by what it still has to fight, which is not the
      // same as what has been drawn. In February nothing is drawn at all and
      // the grid still has to describe the day; halfway through setup a
      // division may be drawn on the courts it used to be on and not on the
      // ones it has just been moved to. Both cases are the same arithmetic:
      // count what this court is expected to run, subtract what it already
      // has, and allow for the rest.
      const division = block.divisionId ? divisionById.get(block.divisionId) : undefined;
      let estimated = 0;
      let expectedMatches = blockMatches.length;
      if (block.kind === "division" && division) {
        // Less whatever an organizer has sent to another court. Without this a
        // court that gave three matches away keeps being allowed time for them
        // — the share is an estimate of what the *grid* puts here, and a move
        // is precisely the case where the grid is no longer the whole story.
        const share = Math.max(
          0,
          matchesPerCourt(
            division,
            division.entrants ?? 0,
            courtCount(schedule.blocks, block.divisionId!)
          ) - movedAwayFrom(block, matches)
        );

        // This court's share, then this *piece* of it — and a piece takes as
        // many as fit before the break, not half. An even split stops a court
        // at 11:40 to eat at 12:15.
        let expected = share;
        if (parts.total > 1) {
          const key = partKey(block);
          const claimedShare = takenShare.get(key) ?? 0;
          const rest = Math.max(0, share - claimedShare);
          expected =
            parts.index === parts.total - 1
              ? rest
              : fitsBefore(
                  inner,
                  nextBreakAt(index),
                  perMatch,
                  rest,
                  parts.total - parts.index
                );
          takenShare.set(key, claimedShare + expected);
        }

        expectedMatches = Math.max(expected, blockMatches.length);
        const outstanding = Math.max(0, expected - blockMatches.length);
        estimated = outstanding * perMatch;
      }
      const fixed = block.kind === "division" ? 0 : (block.minutes ?? 30);
      const end = Math.max(inner + estimated, start + fixed);

      projectedBlocks.push({
        blockId: block.id,
        court,
        order: block.order,
        kind: block.kind,
        ...(block.divisionId ? { divisionId: block.divisionId } : {}),
        label:
          block.label ??
          (block.divisionId ? (divisionById.get(block.divisionId)?.name ?? block.divisionId) : "—"),
        start,
        end,
        matchCount: blockMatches.length,
        expectedMatches,
        ...(estimated ? { estimatedMinutes: Math.round(estimated) } : {}),
        completedCount,
        done: blockMatches.length > 0 && completedCount === blockMatches.length,
        live,
        ...(lateBy ? { lateBy } : {}),
      });

      cursor = end;
    }

    /**
     * Matches moved onto this court on the day.
     *
     * After everything the grid gave it, and never before now: a match moved
     * across the hall at two in the afternoon is not going to be fought at
     * 11:40 because the destination court's column happens to be empty then.
     * Where there is no clock — the printed sheet passes none — the court's own
     * cursor is the only honest answer.
     */
    const guests = onCourt.filter((m) => m.movedFrom).sort(byCourtOrder);
    if (guests.length) cursor = Math.max(cursor, nowMinutes ?? cursor);
    for (const match of guests) {
      claimed.add(match.id);
      const placed = place(match, cursor);
      cursor = placed.next;
      moved.push({
        matchId: match.id,
        divisionId: match.divisionId,
        court,
        from: match.movedFrom!.court,
        start: placed.start,
        state: match.state,
      });
    }

    out.push({
      court,
      blocks: projectedBlocks,
      matches: projectedMatches,
      perMatchMinutes:
        perMatchObserved ??
        median(
          onCourt.map((m) =>
            nominalMinutes(divisionById.get(m.divisionId), m.stage, schedule)
          )
        ) ??
        3 + schedule.turnaroundMinutes,
      basis: perMatchObserved != null ? "observed" : "nominal",
      end: cursor,
    });
  }

  return {
    courts: out,
    // Matches on a court nobody gave a block to. Shown rather than dropped: a
    // division missing from the grid is the mistake this screen exists to make
    // visible, and silently omitting its matches hides it. A match an organizer
    // moved is claimed by its destination court above, so it is not one of
    // these — telling the two apart is the whole point of recording the move.
    unscheduled: matches.filter((m) => !claimed.has(m.id)),
    moved,
    end: out.reduce((latest, court) => Math.max(latest, court.end), dayStart),
  };
}

/**
 * What is wrong with a grid, in words.
 *
 * Warnings rather than refusals — a schedule is half-built for weeks and an
 * editor that will not save until it is complete is an editor nobody uses.
 */
export function scheduleProblems(
  schedule: Pick<TournamentSchedule, "blocks">,
  divisions: Pick<Division, "id" | "name" | "status" | "format">[]
): string[] {
  const out: string[] = [];
  const scheduled = new Set(
    schedule.blocks.filter((b) => b.kind === "division" && b.divisionId).map((b) => b.divisionId)
  );

  for (const division of divisions) {
    if (division.status !== "active") continue;
    if (!scheduled.has(division.id)) {
      out.push(`${division.name} is not on the grid.`);
    }
  }

  for (const block of schedule.blocks) {
    if (block.kind === "division" && !block.divisionId) {
      out.push("A block has no division on it.");
    }
    if (block.kind !== "division" && !block.label) {
      out.push("A break or ceremony needs a label.");
    }
    if (block.pinnedStart && parseClock(block.pinnedStart) == null) {
      out.push(`"${block.pinnedStart}" is not a time.`);
    }
  }

  return out;
}
