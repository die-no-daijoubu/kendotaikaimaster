/**
 * What a court table is looking at right now.
 *
 * an organizer's own scope for it: *"scorekeeper only needs to
 * see current match, on deck, and the following match at a time."* A court's
 * whole day is thirty-odd matches; the person holding the tablet is standing at
 * the court watching one of them, and every row that is not one of the next
 * three is a row they scroll past to find the one they are on.
 *
 * Pure — no React, no Firestore. Checked by `npm run verify:scoring`.
 *
 * Two things it is careful about:
 *
 *   - **Fought is not gone.** A scorekeeper who realises at match 6 that match 3
 *     was entered wrong has to be able to reach it, or every correction at a
 *     court becomes an organizer's declared result. They come back as `fought`,
 *     behind one line, rather than being dropped.
 *   - **A change of division is announced**, because the *rules* change with it:
 *     bout length, whether encho or hantei may be called, individual against
 *     team, the short-team handicap. Today the division is a line of small grey
 *     text that reads identically whether the next match is the eighth of the
 *     same division or the first of a new one.
 */

/** The little a queue needs to know about a match. */
export interface QueueMatch {
  id: string;
  divisionId: string;
  state: "upcoming" | "active" | "completed";
  /**
   * Both competitors known. Absent is treated as ready, so a caller that has
   * not worked it out keeps the behaviour it had.
   */
  ready?: boolean;
}

/**
 * Can this match be fought at all — are both sides actual people?
 *
 * **Structural, not a label comparison.** `emptySide` builds `kind: "tbd"` with
 * an em dash for its label, and testing against that string means every caller
 * has to know the dash. `kind` is the fact.
 *
 * Single-sourced 2026-08-26, when it turned out three places needed this answer
 * and only one had it: the court board printed it, the auto-advance ignored it
 * and called an unfightable match on anyway, and the server accepted that
 * without comment.
 */
export function bothSidesNamed(match: {
  red: { kind: string };
  white: { kind: string };
}): boolean {
  return match.red.kind !== "tbd" && match.white.kind !== "tbd";
}

export interface QueueEntry<T> {
  match: T;
  /**
   * This match begins a different division from the one before it on this
   * court. False for the very first match of the day — there is nothing to
   * have changed from, and announcing a change into the first division of the
   * morning would be noise.
   */
  startsDivision: boolean;
}

export interface CourtQueue<T> {
  /** On now, or the next one that can be fought. */
  onNow?: QueueEntry<T>;
  onDeck?: QueueEntry<T>;
  /** The one after that. Three is the whole of what a court table is shown. */
  after?: QueueEntry<T>;
  /** Already fought, in playing order. Collapsed behind one line, never dropped. */
  fought: T[];
  /**
   * Everything past the third. Not rendered as matches — the count is what the
   * screen says, because "and 24 more today" is the useful sentence and a list
   * of them is what this function exists to stop drawing.
   */
  remaining: number;
}

/**
 * Split one court's running order into what to show.
 *
 * `matches` must already be in the order the court runs them — that is
 * `byCourtOrder` on the board, which is block order and then sequence, and is
 * why a match moved in from another court sits at the end rather than taking an
 * arbitrary position in this court's numbering.
 *
 * "On now" is the active match if there is one, and otherwise the first that has
 * not been fought. Note that it is **not** required to be `ready`: a court whose
 * next match is still waiting on an earlier result should be told that, not
 * shown the match after it as though it were next. Whether it can be opened is
 * the screen's business and `ready` already says so.
 *
 * **But an *active* match only jumps the queue while it can actually be
 * fought.** That rule exists for a court that called a match on out of order
 * and is standing in front of it; a match with a dash on one side is not being
 * fought by anybody, and letting it hold the top slot hides whatever the court
 * should be doing instead. Found on the live card 2026-08-26: Junior Youth's
 * Group A finished level, so `JYSF1` was auto-called-on with a blank red side
 * the moment the last pool match was recorded — and it then sat above the
 * tiebreaker added at the correct position to settle it.
 */
export function courtQueue<T extends QueueMatch>(matches: T[]): CourtQueue<T> {
  const fought = matches.filter((m) => m.state === "completed");
  const ahead = matches.filter((m) => m.state !== "completed");

  // The active one leads even if something earlier in the order is unfought —
  // a court that jumped a match to keep moving is still fighting the one it
  // called on, and that is the match the person holding the tablet is watching.
  const active = ahead.findIndex((m) => m.state === "active" && m.ready !== false);
  const ordered = active > 0 ? [ahead[active], ...ahead.filter((_, i) => i !== active)] : ahead;

  /**
   * What ran immediately before, in the court's own order.
   *
   * Read from `matches` rather than from `ordered`, because the division a
   * scorekeeper just finished is the one they are comparing against — not
   * whatever the reshuffle above put in front.
   */
  const previousDivision = (match: T): string | undefined => {
    const at = matches.indexOf(match);
    return at > 0 ? matches[at - 1].divisionId : undefined;
  };

  const entry = (match: T | undefined): QueueEntry<T> | undefined => {
    if (!match) return undefined;
    const before = previousDivision(match);
    return { match, startsDivision: before != null && before !== match.divisionId };
  };

  const [onNow, onDeck, after] = ordered;

  return {
    ...(entry(onNow) ? { onNow: entry(onNow)! } : {}),
    ...(entry(onDeck) ? { onDeck: entry(onDeck)! } : {}),
    ...(entry(after) ? { after: entry(after)! } : {}),
    fought,
    remaining: Math.max(0, ordered.length - 3),
  };
}

/**
 * The next match to open once one has been recorded.
 *
 * *"Have pushing that tee up the next match to score."* Recording a result is
 * the one act that stays a button (it advances the bracket, so it cannot be an
 * autosave), and this is what makes it worth keeping: the sheet closes and the
 * next one opens, which is the whole reason a court table would otherwise have
 * gone looking through a list.
 *
 * Returns nothing when the court is finished, which the screen says rather than
 * opening something arbitrary.
 */
export function nextToScore<T extends QueueMatch>(
  matches: T[],
  justRecorded: string
): T | undefined {
  const at = matches.findIndex((m) => m.id === justRecorded);
  if (at < 0) return undefined;
  return (
    matches.slice(at + 1).find((m) => m.state !== "completed") ??
    // Wrap: a court table that scored out of order has unfought matches behind
    // it, and sending them to "nothing left" would be wrong.
    matches.slice(0, at).find((m) => m.state !== "completed")
  );
}

/**
 * How far off a match is, counted two ways.
 *
 * the organizer's reason for it: *"if the division hasn't
 * started yet, also note how many divisions yet to play not just match
 * numbers"*. "33 matches ahead of you on this court" is precise and, to
 * somebody who has just arrived and whose division has not been called, close
 * to meaningless — 33 matches is a number you cannot picture. "Two divisions
 * before yours" is the same wait in the unit a competitor already thinks in,
 * because divisions are what the hall announces and what the programme lists.
 *
 * Both, not one instead of the other: the match count stays right when the
 * hall runs late, and the division count is what tells somebody whether to
 * stretch or to sit down.
 *
 * **Only while their own division has not begun on this court.** Once it has,
 * the divisions before it are finished or finishing and counting them says
 * nothing — the match number is the live answer from that point on. Scoped to
 * the court rather than the division as a whole, because a division split
 * across two courts starts on each of them at its own time and the reader is
 * standing at one of them.
 *
 * `order` must already be in the order the court runs — `courtOrder`'s, which
 * is block order and then sequence. Pure, and checked by `verify:scoring`.
 */
export function queuePosition<T extends QueueMatch>(
  order: T[],
  matchId: string,
  divisionId: string
): { ahead: number; divisionsAhead?: number } {
  const at = order.findIndex((m) => m.id === matchId);
  if (at < 0) return { ahead: 0 };

  const before = order.slice(0, at);
  const ahead = before.filter((m) => m.state !== "completed").length;

  const begun = order.some(
    (m) => m.divisionId === divisionId && (m.state === "completed" || m.state === "active")
  );
  if (begun) return { ahead };

  const divisionsAhead = new Set(
    before.filter((m) => m.divisionId !== divisionId && m.state !== "completed").map((m) => m.divisionId)
  ).size;

  // Nothing to say when the answer is none: "0 divisions before yours" beside
  // a match count is a sentence that costs a line and adds no information.
  return divisionsAhead > 0 ? { ahead, divisionsAhead } : { ahead };
}
