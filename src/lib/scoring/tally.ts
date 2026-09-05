/**
 * Tallying a whole match, and who won it.
 *
 * Split out of `scoring.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { hasRole } from "@/lib/roles-client";
import type { BoutScore, Division, Match, MatchScore, SideId, StaffRole } from "@/types";


import { boutIn, creditedIppons, normalizeBout, resolveBout } from "./bout";
import { SUDDEN_DEATH_KEY, boutKeys, handicapFor, suddenDeathDecided } from "./stages";

export interface TallyInput {
  division: Pick<Division, "kind" | "teamSize" | "specialRules">;
  bouts: Record<string, BoutScore>;
  /** Which side, if either, is fielding fewer than a full team. */
  shortTeam?: { red: boolean; white: boolean };
  /** Who fought the sudden-death bout, if one was needed. */
  tiebreak?: { red: string; white: string };
}

/**
 * Total a match from its bouts.
 *
 * `winner` is null until every bout that will be fought has been. A half-scored
 * match with red ahead is not a red win, and treating it as one would advance
 * somebody into the next round mid-match.
 *
 * The sudden-death bout is deliberately *outside* the count. A team match that
 * finished 2–2 finished 2–2, and that is what goes on the sheet; the tiebreak
 * says who advances, not what the score was.
 */
export function tallyMatch({ division, bouts, shortTeam, tiebreak }: TallyInput): MatchScore {
  const keys = boutKeys(division);
  const scored = keys.map((key) => normalizeBout(bouts[key]));

  const redIpponTotal = scored.reduce((n, b) => n + creditedIppons(b, "red"), 0);
  const whiteIpponTotal = scored.reduce((n, b) => n + creditedIppons(b, "white"), 0);

  const handicap = shortTeam ? handicapFor(division.specialRules ?? [], shortTeam) : undefined;

  let redPoints: number;
  let whitePoints: number;

  if (division.kind === "team") {
    redPoints = scored.filter((b) => resolveBout(b) === "red").length;
    whitePoints = scored.filter((b) => resolveBout(b) === "white").length;

    /**
     * **A won daihyosen is a match won, and counts.**
     *
     * This used to be left out, on the grounds that "a team match that
     * finished 2–2 finished 2–2, and the tiebreak says who advances, not what
     * the score was." An organizer overturned it, looking at a 2–2 that had
     * been settled on the extra bout: *"organizer screen should say 2–3 as
     * well, since that is what the end result was of how many matches won."*
     *
     * Only the **bout count** moves. `redIpponTotal` and `whiteIpponTotal` stay
     * the ippons of the five positions, because those are what a pool table
     * sums and the daihyosen is not part of anybody's pool.
     */
    const tiebreak = bouts[SUDDEN_DEATH_KEY]
      ? resolveBout(normalizeBout(bouts[SUDDEN_DEATH_KEY]))
      : null;
    if (tiebreak === "red") redPoints += 1;
    if (tiebreak === "white") whitePoints += 1;
  } else {
    redPoints = redIpponTotal;
    whitePoints = whiteIpponTotal;
  }

  // The handicap is applied here, to the result, and never to a bout. The
  // shinpan called what they called.
  if (handicap) {
    if (handicap.side === "red") redPoints = Math.max(0, redPoints - handicap.penalty);
    else whitePoints = Math.max(0, whitePoints - handicap.penalty);
  }

  // `boutIn`, not `boutComplete`: a team bout with marks on it has been fought,
  // whether or not anybody ticked the box. See that function for why the same
  // is not true of an individual.
  const everyBoutIn = scored.every((b) => boutIn(b, division.kind));

  let winner: MatchScore["winner"] = null;
  if (everyBoutIn) {
    if (division.kind !== "team") {
      /**
       * An individual match *is* its one bout, so its ending is that bout's.
       *
       * Reading the ippon totals here instead was wrong in exactly the cases
       * where a bout is decided by a call rather than a count: a forfeit and a
       * hantei both have 0–0 on strikes behind them, so the totals said
       * "draw" over the top of a result somebody had recorded. In a knockout
       * that draw was then refused as unresolvable — a forfeit was offered by
       * `allowedDecisions`, entered, and could not be saved.
       *
       * `resolveBout` already prefers the decision and falls back to the
       * credited ippons, which is the same comparison this used to make.
       */
      winner = resolveBout(scored[0]);
    } else if (redPoints > whitePoints) winner = "red";
    else if (whitePoints > redPoints) winner = "white";
    else if (redIpponTotal > whiteIpponTotal) winner = "red";
    else if (whiteIpponTotal > redIpponTotal) winner = "white";
    else winner = "draw";
  }

  // Level after everything scheduled has been fought, and somebody fought the
  // extra bout. First point wins it and that is the whole of its effect: the
  // points above are left exactly as the five bouts left them.
  const suddenDeath = bouts[SUDDEN_DEATH_KEY] ? normalizeBout(bouts[SUDDEN_DEATH_KEY]) : undefined;
  // `suddenDeathDecided`, not `boutComplete`: one point ends a daihyosen, and
  // asking for two left a fought tiebreak unable to resolve the match.
  if (winner === "draw" && suddenDeath && suddenDeathDecided(suddenDeath)) {
    const decided = resolveBout(suddenDeath);
    if (decided === "red" || decided === "white") winner = decided;
  }

  return {
    bouts: {
      ...Object.fromEntries(keys.map((key, i) => [key, scored[i]])),
      ...(suddenDeath ? { [SUDDEN_DEATH_KEY]: suddenDeath } : {}),
    },
    redPoints,
    whitePoints,
    redIpponTotal,
    whiteIpponTotal,
    winner,
    ...(handicap ? { handicap } : {}),
    ...(tiebreak ? { tiebreak } : {}),
  };
}

/**
 * The winner as the app should treat it.
 *
 * Three sources, in this order:
 *
 *   1. **An override.** An organizer stating the result beats everything,
 *      including a forfeit — clearing a no-show entered against the wrong
 *      match has to be possible without unpicking anything else.
 *   2. **A match-level forfeit.** One side did not fight, so the other
 *      advances. There is no score under it to consult.
 *   3. **The arithmetic**, from the marks on the sheet.
 */
export function effectiveWinner(
  match: Pick<Match, "score" | "override" | "forfeit">
): MatchScore["winner"] {
  if (match.override) return match.override.winner;
  if (match.forfeit) return match.forfeit.side === "red" ? "white" : "red";
  return match.score?.winner ?? null;
}

export function isDecided(
  match: Pick<Match, "score" | "override" | "forfeit" | "state">
): boolean {
  const winner = effectiveWinner(match);
  return winner === "red" || winner === "white";
}

/**
 * Who may write to this match's sheet right now, in words, or nothing.
 *
 * Two locks, and neither of them is new state — both read fields the match
 * already carries. Pure, so `verify:scoring` can check them without a server;
 * `saveMatchScore` calls this and adds nothing of its own.
 *
 *   1. **A live match belongs to its court.** *"if a match is live on a court,
 *      no one else should edit it."* The unit is the match and the signal is
 *      whether it is being fought right now — an earlier design guarded
 *      individual marks by the rank of whoever wrote them, which took a bout
 *      away from the court table every time somebody at the desk helped.
 *
 *   2. **Staff may not overwrite what an organizer entered.** *"volunteers can't
 *      undo what admins write unless admins say ok."* The "unless" is
 *      `releaseMatchToCourt`. Checked whatever the match's state, so calling a
 *      stamped match back on does not get round it.
 *
 * The first is a **coordination** lock — the court comes from a URL and staff
 * determined to route around it can. The second is an **authority** lock and is
 * the one that has to hold: it is checked against the session's own role, which
 * a browser cannot choose for itself.
 */
export function scoreSaveProblems(input: {
  match: Pick<Match, "court" | "state" | "organizerScored">;
  /** The saver's role, from the session. Never from the client. */
  actorRole: StaffRole | undefined;
  /** The court board the save came from, or nothing for the desk. */
  fromCourt?: string;
}): string[] {
  const { match, actorRole, fromCourt } = input;
  const out: string[] = [];

  if (match.state === "active" && fromCourt !== match.court) {
    out.push(
      `Court ${match.court} has this match live. Stand it down first, or ask them to enter it.`
    );
  }

  if (match.organizerScored && !hasRole(actorRole, "admin")) {
    out.push(
      `${match.organizerScored.byEmail} entered this result. An organizer has to release it before it can be changed here.`
    );
  }

  return out;
}

/**
 * The bout a forfeit leaves behind: no marks, and the side that turned up wins.
 *
 * Here rather than in the component because a whole team not appearing is five
 * of these written at once, and what that tallies to is arithmetic the verifier
 * should be able to check without a browser.
 *
 * There is no whole-*match* forfeit to record any more. A no-show is a forfeit,
 * a forfeit is a mark on a bout, and `creditedIppons` makes it 2-0 — see
 *
 */
export function forfeitedBout(absent: SideId): Pick<BoutScore, "decision" | "winner" | "completed"> {
  return { decision: "forfeit", winner: absent === "red" ? "white" : "red", completed: true };
}

/** The entrant id on the winning side, when there is one. */
export function winningEntrantId(match: Match): string | undefined {
  const winner = effectiveWinner(match);
  if (winner === "red") return match.red.entrantId;
  if (winner === "white") return match.white.entrantId;
  return undefined;
}

export function losingEntrantId(match: Match): string | undefined {
  const winner = effectiveWinner(match);
  if (winner === "red") return match.white.entrantId;
  if (winner === "white") return match.red.entrantId;
  return undefined;
}
