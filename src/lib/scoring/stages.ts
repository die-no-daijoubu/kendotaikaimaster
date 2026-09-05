/**
 * What a stage allows — decisions, sudden death, and the tiebreak rules.
 *
 * Split out of `scoring.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { rulesForStage } from "@/lib/divisions";
import { TEAM_POSITIONS, type BoutScore, type Division, type MatchScore, type MatchStage, type SideId, type SpecialRule, type TeamPosition } from "@/types";


import { boutComplete, creditedIppons, resolveBout } from "./bout";

/**
 * A stage as it reads inside a sentence, article and all.
 *
 * Both screens and the server print "this cannot end level" at a court table,
 * and both were interpolating the raw stage id: *"This is a elimination"*,
 * *"A elimination match cannot end level"*. The article is part of the word
 * here, so it lives with it rather than being guessed at each call site.
 */
export const STAGE_PHRASE: Record<MatchStage, string> = {
  pool: "a pool match",
  seeding: "a seeding match",
  tiebreak: "a tiebreaker",
  elimination: "an elimination round",
  quarterfinal: "a quarterfinal",
  semifinal: "a semifinal",
  "third-place": "the third-place match",
  final: "the final",
};

/**
 * Must this match produce a winner?
 *
 * **Not the same question as `knockoutMatches`,** which asks whether a match is
 * drawn on the bracket tree. The two were written with identical bodies and
 * agreed for every match that existed, added a tiebreaker:
 * deciding is the whole purpose of one, so it must decide — and it has no line
 * into the finals block, so it must not be drawn. Splitting them is the point
 * of doing this in one place rather than adding an exclusion to whichever
 * function got edited first.
 */
export function isKnockoutStage(stage: MatchStage): boolean {
  return stage !== "pool" && stage !== "seeding";
}

/**
 * Everything the score sheet and the server need to know about one match's
 * ending, in one object.
 *
 * Derived once and passed around rather than re-derived per screen: the
 * organizer's board and the court table's screen offering different endings
 * for the same match is precisely the bug this replaces.
 */
export interface StageOutcomeRules {
  /** Bout length in minutes, where the division has said. */
  minutes?: number;
  /** Encho may be recorded — the division allows extra time at this stage. */
  encho: boolean;
  /** Hantei may be recorded — the flags may be called at this stage. */
  hantei: boolean;
  /** Somebody has to advance: this match cannot be left level. */
  mustDecide: boolean;
  /** A bout here may honestly end level. Team bouts may, even in a final. */
  allowDraw: boolean;
  /**
   * The rules give no way to break a tie at a stage that must produce a
   * winner. A configuration mistake, not a day-of one — but if it reaches the
   * day, the only honest exit is an organizer's declared result.
   */
  unresolvable: boolean;
}

export function stageOutcomeRules(
  division: Pick<Division, "kind" | "shiai">,
  stage: MatchStage
): StageOutcomeRules {
  const rule = rulesForStage(division.shiai, stage);
  const mustDecide = isKnockoutStage(stage);
  /**
   * **A tiebreaker always has both, whatever the division says.**
   *
   * The organizer's rule, 2026-08-26: *"assume ability to have encho and/or
   * hantei — if we're short on time, we will go to hantei, so always have both
   * enabled as options."*
   *
   * It is also the only thing that keeps a tiebreaker resolvable. `rulesForStage`
   * falls through to the **base** rule for any stage that is not a final,
   * semifinal or third-place, and a division that adds encho only for its
   * knockout — Junior Youth's base is two minutes with neither — would hand a
   * must-decide match no way to decide, which is `unresolvable` below. Minutes
   * are still inherited: length is the part a division has genuinely stated.
   */
  const isTiebreak = stage === "tiebreak";
  const encho = isTiebreak || Boolean(rule?.encho);
  const hantei = isTiebreak || Boolean(rule?.hantei);

  return {
    ...(rule?.minutes != null ? { minutes: rule.minutes } : {}),
    encho,
    hantei,
    mustDecide,
    // A team match is decided on bouts won, so a drawn bout inside a knockout
    // is ordinary — it is the *match* that cannot stand level.
    allowDraw: !mustDecide || division.kind === "team",
    unresolvable: mustDecide && !encho && !hantei,
  };
}

/** The endings a scorekeeper may record here, in the order they are offered. */
export function allowedDecisions(rules: StageOutcomeRules): NonNullable<BoutScore["decision"]>[] {
  const out: NonNullable<BoutScore["decision"]>[] = ["ippon"];
  if (rules.encho) out.push("encho");
  if (rules.hantei) out.push("hantei");
  out.push("forfeit");
  if (rules.allowDraw) out.push("draw");
  return out;
}

/**
 * Endings recorded on a sheet that this stage does not allow.
 *
 * The server's half of the rule the UI expresses by not drawing the button. A
 * hantei posted into a round-robin would be a result nobody on the floor called.
 */
export function decisionProblems(
  bouts: Record<string, BoutScore>,
  rules: StageOutcomeRules
): string[] {
  const allowed = new Set<string>(allowedDecisions(rules));
  const out: string[] = [];
  for (const [key, bout] of Object.entries(bouts)) {
    const where = key === "single" ? "This match" : key;
    /**
     * **Encho is deliberately not checked here.**
     *
     * It is not one of the endings — a bout goes to overtime *and then* ends on
     * a point or on the flags — and more to the point it decides nothing. A
     * stage whose rules say "no encho" that fought one anyway should be able to
     * record that it did; refusing the save would lose the fact and leave a
     * court table unable to enter its match. The rules gate what may be
     * *called*, and this gates what may be *stored*.
     */
    if (!bout.decision || allowed.has(bout.decision)) continue;
    out.push(
      bout.decision === "draw"
        ? `${where} cannot be left level — somebody has to advance.`
        : `${where}: these rules do not allow ${bout.decision} at this stage.`
    );
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Sudden death
// ─────────────────────────────────────────────────────────────────────────────

/** The extra bout's key in `MatchScore.bouts`. Never a team position. */
export const SUDDEN_DEATH_KEY = "sudden-death";

/**
 * The tiebreak's own rule, rather than the division's.
 *
 * Encho by nature: first point wins and there is no time limit, so there is
 * nothing for hantei to be called on and no way for it to end level. A division
 * that runs its bouts at 3′ with no encho still resolves its knockout ties this
 * way — that is what makes it a tiebreak rather than another bout.
 */
/**
 * Sudden death is over the moment **one** point lands.
 *
 * `boutIsSettled` asks for two, which is right for every bout that has a clock
 * — and wrong for this one. Daihyosen is first point wins, no time limit, which
 * is what the panel says on the screen and what the organizer found when a
 * recorded winning kote left *Record result* greyed out: the extra bout was
 * scored, the representatives were named, and nothing would accept it because
 * the sheet was waiting for a second ippon that by rule can never come.
 *
 * A call that names a winner still ends it too — a forfeit, or the flags where
 * a tournament allows them — for the same reason `boutIsSettled` accepts one.
 */
export function suddenDeathDecided(bout: BoutScore | undefined): boolean {
  if (!bout) return false;
  if (bout.completed) return true;
  if (bout.decision === "forfeit" || bout.decision === "hantei") return bout.winner != null;
  return creditedIppons(bout, "red") >= 1 || creditedIppons(bout, "white") >= 1;
}

export function suddenDeathRules(): StageOutcomeRules {
  return {
    encho: true,
    hantei: false,
    mustDecide: true,
    allowDraw: false,
    unresolvable: false,
  };
}

/**
 * Whether this match needs somebody to fight for it.
 *
 * Only a **knockout team match that is otherwise drawn** — equal bout wins and
 * equal ippons, after any short-team handicap. A drawn pool match stands: the
 * adult team rules were "3′, no encho", so draws are expected in the matrix and
 * only a knockout has to produce somebody to advance.
 */
export function needsSuddenDeath(
  division: Pick<Division, "kind" | "teamSize">,
  rules: Pick<StageOutcomeRules, "mustDecide">,
  score: Pick<MatchScore, "winner" | "bouts">
): boolean {
  if (division.kind !== "team" || !rules.mustDecide) return false;
  // Every scheduled bout has to have been fought first: a match that is level
  // at 1–1 with three still to run is not drawn, it is unfinished.
  if (!boutKeys(division).every((key) => boutComplete(score.bouts[key]))) return false;
  return score.winner === "draw" || Boolean(score.bouts[SUDDEN_DEATH_KEY]);
}

/**
 * What is wrong with a tiebreak, in words, or nothing.
 *
 * The rule that matters is the last one: the bout has to attach to two
 * registrations. A tiebreak recorded against "AKC A" appears in nobody's record
 * and cannot be checked against who was actually on the floor.
 */
export function tiebreakProblems(input: {
  division: Pick<Division, "kind" | "teamSize">;
  rules: Pick<StageOutcomeRules, "mustDecide">;
  bouts: Record<string, BoutScore>;
  tiebreak?: { red: string; white: string };
  /** Registration ids each side may field. Omitted where they are not known. */
  rosters?: { red: string[]; white: string[] };
}): string[] {
  const { division, rules, bouts, tiebreak, rosters } = input;
  const bout = bouts[SUDDEN_DEATH_KEY];
  const out: string[] = [];

  if (!bout && !tiebreak) return out;

  if (division.kind !== "team") {
    out.push("Only a team match goes to sudden death.");
    return out;
  }
  if (!rules.mustDecide) {
    out.push("A hikiwake at this stage stands — it does not go to sudden death.");
    return out;
  }

  if (!tiebreak?.red || !tiebreak?.white) {
    out.push("Name who fought the sudden-death bout for each team.");
  }
  if (suddenDeathDecided(bout) && resolveBout(bout) === "draw") {
    out.push("Sudden death is first point wins — it cannot be recorded as a hikiwake.");
  }

  for (const side of ["red", "white"] as SideId[]) {
    const who = tiebreak?.[side];
    const roster = rosters?.[side];
    if (!who || !roster) continue;
    if (!roster.includes(who)) {
      out.push(`The ${side} representative is not on that team.`);
    }
  }

  return out;
}

/** The bout keys a division uses: one for an individual, the positions for a team. */
export function boutKeys(division: Pick<Division, "kind" | "teamSize">): string[] {
  if (division.kind !== "team") return ["single"];
  // A three-person team fights Senpo, Chuken, Taisho — the middle three of the
  // five, which is what printed sheets print. Taking the first three would put
  // Jiho on the sheet and leave Taisho off, and Taisho is the anchor.
  if (division.teamSize === 3) return ["Senpo", "Chuken", "Taisho"] satisfies TeamPosition[];
  return [...TEAM_POSITIONS];
}

export function handicapFor(
  rules: SpecialRule[],
  short: { red: boolean; white: boolean }
): { side: SideId; penalty: number } | undefined {
  const rule = rules.find((r) => r.kind === "short-team-handicap");
  if (!rule) return undefined;
  if (short.red === short.white) return undefined;
  return { side: short.red ? "red" : "white", penalty: rule.penalty };
}
