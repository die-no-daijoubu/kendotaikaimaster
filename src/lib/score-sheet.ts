import { bothSidesNamed } from "@/lib/court-queue";
import { firstPointOfMatch, IPPON_LABEL, type StageOutcomeRules, stageOutcomeRules } from "@/lib/scoring";
import type {
  CourtId,
  Division,
  IsoTimestamp,
  Match,
  MatchForfeit,
  MatchMove,
  MatchOverride,
  MatchScore,
  MatchStage,
  TeamPosition,
} from "@/types";

/** Somebody who could be named to fight a tiebreak, or a position. */
export interface TeamFighter {
  registrationId: string;
  name: string;
  /**
   * Which position they fight, when a court table has said.
   *
   * Optional and usually absent. Every reader falls back to the bare position
   * label, which is what the sheets printed before lineups existed and what
   * they print whenever a court is too busy to transcribe one.
   */
  position?: TeamPosition;
}

/**
 * One match, as the score sheet needs it.
 *
 * Built here rather than on each screen because there are two screens. The
 * organizer's board at `/admin/matches` and the court table's at `/score/[court]`
 * enter the same match into the same component, and every field below was
 * previously derived twice — the handicap lookup, whether the stage must
 * produce a winner, the result line. Two derivations of "can this end level?"
 * is two answers to it, and the one that matters is whichever screen the person
 * with the tablet happened to open.
 *
 * Pure, so `npm run verify:scoring` can exercise it without a server.
 */
export interface ScoreSheetMatch {
  id: string;
  /**
   * Which division, as an id.
   *
   * Both boards need it and both used to add it themselves — the organizer's
   * for its filter dropdown, and the court's (as of) to notice that
   * the next match crosses into another division, which changes the rules the
   * sheet offers. One row builder, so it is built once.
   */
  divisionId: string;
  divisionName: string;
  kind: "individual" | "team";
  teamSize?: 3 | 5;
  /** Whether the division has the short-team handicap switched on. */
  handicapEnabled: boolean;
  handicapPenalty: number;
  /** Where it is being fought — the destination, for a moved match. */
  court: CourtId;
  /** Set when it is being fought on a court it was not drawn on. */
  movedFrom?: MatchMove;
  sequence: number;
  stage: MatchStage;
  redLabel: string;
  whiteLabel: string;
  /**
   * The two team documents, when this is a team match — the lineup editor
   * needs something to write to. Absent for an individual match and for a team
   * match whose sides are still placeholders.
   */
  redTeamId?: string;
  whiteTeamId?: string;
  state: Match["state"];
  score?: MatchScore;
  override?: MatchOverride;
  /** Set when one side did not fight the match at all. */
  forfeit?: MatchForfeit;
  /** An organizer entered this score, so staff may not overwrite it. */
  organizerScored?: { byEmail: string; at: IsoTimestamp };
  /** What this stage may end in — encho, hantei, a draw. */
  rules: StageOutcomeRules;
  /**
   * The version the sheet was opened at, sent back on save so the server can
   * refuse a write that would silently replace somebody else's.
   */
  updatedAt: IsoTimestamp;
  /** Who else has this open, if anybody. Advisory — see `Match.editing`. */
  editing?: { byEmail: string; at: IsoTimestamp };
  /** Each side's team members, for naming a sudden-death representative. */
  rosters?: { red: TeamFighter[]; white: TeamFighter[] };
  /** "3–1 to Clearwater A", "hikiwake", "declared for Clearwater A", "walkover to Clearwater A". */
  resultLabel?: string;
  /**
   * "First point: Men to Kei Watanabe" — who opened the scoring.
   *
   * Derived here so both boards say it the same way, and absent when nobody
   * has scored yet. See `firstPoint` for why the event list can answer this
   * and two parallel arrays could not.
   */
  firstPointLabel?: string;
  /** The winning side's name, where there is one. */
  winnerLabel?: string;
  /** Both competitors known. A slot still reading "—" waits on another match. */
  ready: boolean;
}

/**
 * The winner as the app should treat it, without importing the whole of
 * `scoring` into this file's callers: an override beats a forfeit beats the
 * arithmetic. Same order as `effectiveWinner`, and the reason for it is there.
 */
function winnerOf(match: Pick<Match, "score" | "override" | "forfeit">): MatchScore["winner"] {
  if (match.override) return match.override.winner;
  if (match.forfeit) return match.forfeit.side === "red" ? "white" : "red";
  return match.score?.winner ?? null;
}

/**
 * "3–1 to Clearwater A", "hikiwake", "walkover to Clearwater A", "declared for Clearwater A".
 *
 * Extracted from `toScoreSheetMatch` so the **public** scores page can say a
 * result in the same words the two organizer boards do. One
 * derivation of "what does 2–1 mean" is the whole point; a second would be a
 * second answer, and the one a competitor reads would be the one nobody
 * checked.
 *
 * **Labels are passed in, never read off the match.** The public page puts
 * every competitor's name through `NameIndex.short` first, and a function that
 * reached into `match.red.label` itself would quietly undo that.
 *
 * A walkover is reported as a walkover and **never as a score**: `Match.forfeit`
 * writes no marks, so "2–0" against somebody who was not in the building is a
 * result the app invented. Checked before the score, because a forfeit recorded
 * over a part-entered sheet has to read as the forfeit it is.
 */
export function resultLabelFor(input: {
  score?: MatchScore;
  override?: MatchOverride;
  forfeit?: MatchForfeit;
  redLabel: string;
  whiteLabel: string;
}): string | undefined {
  const winner = winnerOf(input);
  const winnerLabel =
    winner === "red" ? input.redLabel : winner === "white" ? input.whiteLabel : undefined;

  if (input.forfeit) return winnerLabel ? `walkover to ${winnerLabel}` : "walkover";
  if (input.score) {
    // "hikiwake", not "drawn" — the organizer asked for the word the hall
    // uses, everywhere it appears. follow-up.
    if (winner === "draw") return "hikiwake";
    return winnerLabel
      ? `${input.score.redPoints}–${input.score.whitePoints} to ${winnerLabel}`
      : `${input.score.redPoints}–${input.score.whitePoints}`;
  }
  return winnerLabel ? `declared for ${winnerLabel}` : undefined;
}

/**
 * "First point: Men to Kei Watanabe" — who opened the scoring.
 *
 * Shared for the same reason as `resultLabelFor`, and it answers a question a
 * bracket cannot: in a pool that ends level, first point is what a competitor
 * is looking for. `firstPoint` explains why an event list can answer this and
 * two parallel arrays could not.
 */
export function firstPointLabelFor(input: {
  score?: MatchScore;
  kind: "individual" | "team";
  teamSize?: 3 | 5;
  redLabel: string;
  whiteLabel: string;
}): string | undefined {
  if (!input.score?.bouts) return undefined;
  const opener = firstPointOfMatch(
    { kind: input.kind, ...(input.teamSize ? { teamSize: input.teamSize } : {}) },
    input.score.bouts
  );
  if (!opener) return undefined;
  const who = opener.side === "red" ? input.redLabel : input.whiteLabel;
  const how = opener.from === "hansoku" ? "on hansoku" : IPPON_LABEL[opener.from];
  return `First point: ${how} to ${who}${input.kind === "team" ? ` at ${opener.boutKey}` : ""}`;
}

export function toScoreSheetMatch(
  match: Match & {
    divisionName?: string;
    rosters?: { red: TeamFighter[]; white: TeamFighter[] };
  },
  division: Division | undefined
): ScoreSheetMatch {
  const handicap = division?.specialRules?.find((r) => r.kind === "short-team-handicap");
  const kind = division?.kind ?? "individual";
  const winner = winnerOf(match);
  const winnerLabel =
    winner === "red" ? match.red.label : winner === "white" ? match.white.label : undefined;

  /**
   * A walkover is reported as a walkover.
   *
   * Never as a score — there are no marks behind it, and "2–0" against
   * somebody who was not in the building is a result the app invented. Checked
   * before the score, because a forfeit recorded over a part-entered sheet has
   * to read as the forfeit it is.
   */
  const resultLabel = resultLabelFor({
    ...(match.score ? { score: match.score } : {}),
    ...(match.override ? { override: match.override } : {}),
    ...(match.forfeit ? { forfeit: match.forfeit } : {}),
    redLabel: match.red.label,
    whiteLabel: match.white.label,
  });

  const firstPointLabel = firstPointLabelFor({
    ...(match.score ? { score: match.score } : {}),
    kind,
    ...(division?.teamSize ? { teamSize: division.teamSize } : {}),
    redLabel: match.red.label,
    whiteLabel: match.white.label,
  });

  return {
    id: match.id,
    divisionId: match.divisionId,
    ...(match.red.teamId ? { redTeamId: match.red.teamId } : {}),
    ...(match.white.teamId ? { whiteTeamId: match.white.teamId } : {}),
    divisionName: match.divisionName ?? division?.name ?? match.divisionId,
    kind,
    ...(division?.teamSize ? { teamSize: division.teamSize } : {}),
    handicapEnabled: Boolean(handicap),
    handicapPenalty: handicap?.penalty ?? 0,
    court: match.court,
    ...(match.movedFrom ? { movedFrom: match.movedFrom } : {}),
    sequence: match.sequence,
    stage: match.stage,
    redLabel: match.red.label,
    whiteLabel: match.white.label,
    state: match.state,
    ...(match.score ? { score: match.score } : {}),
    ...(match.override ? { override: match.override } : {}),
    ...(match.forfeit ? { forfeit: match.forfeit } : {}),
    rules: stageOutcomeRules({ kind, ...(division?.shiai ? { shiai: division.shiai } : {}) }, match.stage),
    updatedAt: match.updatedAt,
    ...(match.editing ? { editing: match.editing } : {}),
    ...(match.rosters ? { rosters: match.rosters } : {}),
    ...(match.organizerScored ? { organizerScored: match.organizerScored } : {}),
    ...(resultLabel ? { resultLabel } : {}),
    ...(firstPointLabel ? { firstPointLabel } : {}),
    ...(winnerLabel ? { winnerLabel } : {}),
    // `bothSidesNamed`, not a comparison against the em dash: the same
    // question the auto-advance and the server now ask, asked once.
    ready: bothSidesNamed(match),
  };
}
