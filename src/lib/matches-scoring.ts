import "server-only";

import { recordAudit } from "@/lib/audit";
import { getMatches } from "@/lib/brackets-admin";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import {
  applyAssignment,
  assignmentProblem,
  positionsFor,
  type LineupFighter,
} from "@/lib/lineups";
import {
  clearEditing,
  fail,
  loadMatch,
  matchTimestamps,
  teamRosters,
  type MutationResult,
} from "@/lib/matches-core";
import { fillPlaceholders } from "@/lib/placeholders";
import { hasRole } from "@/lib/roles-client";
import { requireAdmin, requireStaff } from "@/lib/roles";
import {
  matchOverrideSchema,
  matchScoreSubmissionSchema,
  problems,
  teamLineupSchema,
} from "@/lib/schemas";
import {
  decisionProblems,
  effectiveWinner,
  scoreSaveProblems,
  STAGE_PHRASE,
  stageOutcomeRules,
  tallyMatch,
  tiebreakProblems,
} from "@/lib/scoring";
import type { Division, IsoTimestamp, Match, MatchScore, Team, TeamPosition } from "@/types";

/**
 * Every write that changes what a match scored.
 *
 * Two rules hold across all of it. The server draws the conclusions: a
 * scorekeeper posts marks and never a winner. And paper is the source of truth
 * for the 24th, so an organizer can always declare a result — recorded as a
 * declaration, never written into the score.
 *
 * Each of these re-derives its division's placeholders afterwards, because
 * "winner of a-r1m2" becoming a name is downstream of exactly these writes.
 */

/**
 * The two rosters for one match, as registration ids.
 *
 * Returns `{}` rather than empty lists when the teams cannot be read, because
 * the two mean different things to `tiebreakProblems`: an empty roster would
 * reject every representative, and a missing one means "not checkable here".
 */
async function rostersFor(
  year: string,
  match: Match
): Promise<{ rosters?: { red: string[]; white: string[] } }> {
  if (!match.red.teamId || !match.white.teamId) return {};
  const rosters = await teamRosters(year, [match]);
  const red = rosters.get(match.red.teamId);
  const white = rosters.get(match.white.teamId);
  if (!red || !white) return {};
  return {
    rosters: {
      red: red.map((f) => f.registrationId),
      white: white.map((f) => f.registrationId),
    },
  };
}

/**
 * Record what happened on the floor.
 *
 * Staff, not admin: the people keeping score at a court table are not
 * organizers, and requiring an admin account here would mean four people
 * sharing one login on the day.
 *
 * The submission carries marks, never a winner — see `matchScoreSubmissionSchema`.
 * `tallyMatch` decides, so a scoreboard that has drifted cannot post a result
 * that contradicts its own ippons.
 */
export async function saveMatchScore(
  input: unknown,
  /**
   * The court board this save came from, or nothing for the desk.
   *
   * **A live match belongs to its court** — The two call
   * sites already differed exactly along this line, so the rule costs no new
   * field: `/score/[court]` knows which court it is and the Match Board does not.
   */
  from?: string
): Promise<MutationResult<{ winner: string | null; updatedAt: IsoTimestamp }>> {
  const guard = await requireStaff();
  if (!guard.ok) return fail(guard.error);

  const parsed = matchScoreSubmissionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const loaded = await loadMatch(year, parsed.data.matchId);
  if (!loaded) return fail("That match could not be found.");
  const { match, division } = loaded;

  if (match.override) {
    return fail(
      "An organizer has declared this result directly. Clear the override before scoring it."
    );
  }
  if (match.forfeit) {
    return fail(
      "This match is recorded as a walkover — one side did not fight. Clear the forfeit before scoring it."
    );
  }

  /**
   * Who may write to this sheet — both locks, decided in pure `lib/scoring.ts`
   * so they are checked by `verify:scoring` rather than only by clicking.
   *
   * The role comes from the **session**, never from the request body: a browser
   * can choose which court it claims to be, and cannot choose what it is.
   */
  const actorRole = guard.session.staff?.role;
  const refusals = scoreSaveProblems({ match, actorRole, ...(from ? { fromCourt: from } : {}) });
  if (refusals.length) return { ok: false, problems: refusals };

  /**
   * An organizer's entry **at the desk** locks the sheet to organizers.
   *
   * *"volunteers can't undo what admins write unless admins say ok."*
   * `releaseMatchToCourt` is the "unless".
   *
   * `&& !from` is the part worth arguing about. The two screens are the two
   * roles: `/admin/matches` is `requireAdmin` and is where somebody with the
   * paper corrects a result, and `/score/[court]` is `requireStaff` and is a
   * court table. An organizer who picks up a court's tablet is doing the court's
   * job, and stamping that save would lock the match against the person standing
   * at it — which is the failure the bout-level design was rejected for. A
   * correction made at the desk is the one that means "this is now settled".
   */
  const byOrganizer = hasRole(actorRole, "admin") && !from;

  // Optimistic concurrency, and the reason the field is required.
  //
  // Two people can have the same match open — a court table and an organizer
  // with the paper, most likely — and the second save would otherwise silently
  // replace the first with whatever was on a screen opened ten minutes ago.
  // Refusing here makes the collision visible at the only moment it matters,
  // and unlike the soft lock it cannot be defeated by a flat battery or a lost
  // signal.
  if (match.updatedAt && match.updatedAt !== parsed.data.expectedUpdatedAt) {
    const winner = effectiveWinner(match);
    const standing = match.score
      ? `They have it ${match.score.redPoints}–${match.score.whitePoints}` +
        (winner === "red"
          ? ` to ${match.red.label}.`
          : winner === "white"
            ? ` to ${match.white.label}.`
            : ".")
      : "Their version has no score on it yet.";
    return fail(
      `Somebody else scored this match while you had it open. ${standing} ` +
        "Reopen the match to see what they put, then re-enter anything of yours that is missing."
    );
  }

  const now = new Date().toISOString();

  // The client sends what happened, not when. Anything arriving without a time
  // gets this save's clock — near enough for the schedule projection, and one
  // less thing for a court table to get wrong.
  const stamped = Object.fromEntries(
    Object.entries(parsed.data.bouts).map(([key, bout]) => [
      key,
      { ...bout, events: bout.events.map((event) => ({ ...event, at: event.at ?? now })) },
    ])
  );

  // What this stage is allowed to end in. The score sheet does not draw the
  // buttons for endings the rules forbid; this is the half that cannot be
  // defeated by posting to the Server Function directly.
  const rules = stageOutcomeRules(division, match.stage);
  const disallowed = decisionProblems(stamped, rules);
  if (disallowed.length) return { ok: false, problems: disallowed };

  // Sudden death: the captains name the representatives and the server checks
  // them against the two rosters. A tiebreak that does not attach to two
  // registrations appears in nobody's record.
  const tiebreakIssues = tiebreakProblems({
    division,
    rules,
    bouts: stamped,
    ...(parsed.data.tiebreak ? { tiebreak: parsed.data.tiebreak } : {}),
    ...(await rostersFor(year, match)),
  });
  if (tiebreakIssues.length) return { ok: false, problems: tiebreakIssues };

  const score = tallyMatch({
    division,
    bouts: stamped,
    ...(parsed.data.shortTeam ? { shortTeam: parsed.data.shortTeam } : {}),
    ...(parsed.data.tiebreak ? { tiebreak: parsed.data.tiebreak } : {}),
  });

  // A completed match must have a winner. A draw that stands is a real outcome
  // in pool play but never in a knockout, where somebody has to advance.
  if (parsed.data.state === "completed" && rules.mustDecide && score.winner === "draw") {
    return fail(
      rules.unresolvable
        ? "This match cannot end level, and its rules allow neither encho nor hantei. An organizer has to declare the result."
        : `${STAGE_PHRASE[match.stage][0].toUpperCase()}${STAGE_PHRASE[match.stage].slice(1)} cannot end level. Record ${
            rules.encho && rules.hantei
              ? "an encho or a hantei"
              : rules.encho
                ? "an encho"
                : "a hantei"
          }, or have an organizer declare it.`
    );
  }

  const root = tournamentRef(year);

  /**
   * Who fought each position, frozen into the result.
   *
   * Read from the teams *now* and stored on the score, rather than looked up
   * from `Team.members` whenever somebody reads the match later. A team's
   * working lineup stays editable all day on purpose — the paper handed in at
   * lunch is the lock, not the app — so reading it back would report whoever
   * stands in Chuken at five o'clock as having fought a bout at eleven.
   *
   * Absent when nobody typed a lineup, which is the ordinary outcome and not a
   * fault. Nothing downstream requires it; every reader falls back to bare
   * positions, which is what the sheets printed before any of this existed.
   */
  const lineups = await lineupSnapshot(year, match);

  try {
    await root
      .collection("matches")
      .doc(match.id)
      .set(
        {
          score: lineups ? { ...score, lineups } : score,
          state: parsed.data.state,
          updatedAt: now,
          ...(byOrganizer ? { organizerScored: { byEmail: guard.session.email, at: now } } : {}),
          ...(await matchTimestamps(match, parsed.data.state, now)),
          ...(parsed.data.state === "completed" ? await clearEditing() : {}),
        },
        { merge: true }
      );

    const matches = await getMatches(year, division.id);
    await fillPlaceholders(year, division, matches);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "match.scored",
    target: `matches/${match.id}`,
    note:
      `${division.name} #${match.sequence} on court ${match.court}: ` +
      `${match.red.label} ${score.redPoints}–${score.whitePoints} ${match.white.label}` +
      (score.winner ? ` (${score.winner})` : " (unfinished)"),
    /**
     * The sheet autosaves every mark, so this fires per tap.
     *
     * Without folding, one bout of four points is four changelog rows and a
     * day of scoring buries everything else in the log. That is
     * exactly — the schedule editor's autosave wrote 116 of a real log's 221
     * entries, and `coalesce` is the option that was added for it.
     *
     * **Recording the result is deliberately not folded into the progress
     * saves**, because it is the entry anybody actually looks for. The window
     * is per actor, action and target, and a completed save is minutes after
     * the last mark in the common case — where it does fold, the entry holds
     * the final score, which is the state anybody asks the log about.
     */
    coalesce: parsed.data.state !== "completed",
  });

  return { ok: true, value: { winner: score.winner, updatedAt: now } };
}

// ─────────────────────────────────────────────────────────────────────────────
// Lineups
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Both sides' positions as registration ids, or undefined when nobody is named.
 *
 * Swallows its own failures. A lineup is decoration on a result that is correct
 * without it, and a team document that cannot be read must not stop a court
 * table recording a score somebody is standing there waiting for.
 */
async function lineupSnapshot(
  year: string,
  match: Match
): Promise<MatchScore["lineups"] | undefined> {
  if (!match.red.teamId || !match.white.teamId) return undefined;
  try {
    const root = tournamentRef(year);
    const [redSnap, whiteSnap] = await Promise.all([
      root.collection("teams").doc(match.red.teamId).get(),
      root.collection("teams").doc(match.white.teamId).get(),
    ]);

    const sideOf = (snap: FirebaseFirestore.DocumentSnapshot) => {
      const team = snap.data() as Team | undefined;
      const out: Partial<Record<TeamPosition, string>> = {};
      for (const member of team?.members ?? []) {
        if (member.position) out[member.position] = member.registrationId;
      }
      return out;
    };

    const red = sideOf(redSnap);
    const white = sideOf(whiteSnap);
    // Nothing to record is recorded as nothing, rather than as two empty maps
    // that would make an unnamed match look deliberately blank.
    if (!Object.keys(red).length && !Object.keys(white).length) return undefined;
    return { red, white };
  } catch {
    return undefined;
  }
}

/**
 * Name the people fighting each position for one team.
 *
 * **Staff, not admin** — the same latitude as entering a score, and for the same
 * reason: the people at a court table are not organizers, and the transcription
 * happens beside the sheet they are already holding.
 *
 * Optional by construction. An empty assignment is a valid save that clears the
 * lineup, and no screen requires one.
 */
export async function setTeamLineup(
  input: unknown
): Promise<MutationResult<{ teamId: string; named: number }>> {
  const guard = await requireStaff();
  if (!guard.ok) return fail(guard.error);

  const parsed = teamLineupSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const [teamSnap, divisionSnap] = await Promise.all([
    root.collection("teams").doc(parsed.data.teamId).get(),
    root.collection("divisions").doc(parsed.data.divisionId).get(),
  ]);
  if (!teamSnap.exists) return fail("That team no longer exists.");
  if (!divisionSnap.exists) return fail("That division no longer exists.");

  const team = { id: teamSnap.id, ...teamSnap.data() } as Team;
  const division = { id: divisionSnap.id, ...divisionSnap.data() } as Division;
  if (team.divisionId !== division.id) {
    return fail(`${team.name} does not fight in ${division.name}.`);
  }

  const roster = await lineupRoster(year, team);
  const problem = assignmentProblem({
    division,
    roster,
    assignments: parsed.data.assignments,
  });
  if (problem) return fail(problem);

  const now = new Date().toISOString();
  try {
    await root
      .collection("teams")
      .doc(team.id)
      .set(
        { members: applyAssignment(roster, parsed.data.assignments), updatedAt: now },
        { merge: true }
      );
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  const named = Object.values(parsed.data.assignments).filter(Boolean).length;
  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "team.lineup",
    target: `teams/${team.id}`,
    note: named
      ? `Named ${named} of ${positionsFor(division).length} positions for ${team.name}.`
      : `Cleared the lineup for ${team.name}.`,
  });

  return { ok: true, value: { teamId: team.id, named } };
}

/** A team's members with their names, for checking and for storing back. */
async function lineupRoster(year: string, team: Team): Promise<LineupFighter[]> {
  const ids = (team.members ?? []).map((m) => m.registrationId);
  if (!ids.length) return [];
  const root = tournamentRef(year);
  const docs = await Promise.all(
    ids.map((id) => root.collection("registrations").doc(id).get())
  );
  return (team.members ?? []).map((member, i) => {
    const r = docs[i]?.data() as { firstName?: string; lastName?: string } | undefined;
    return {
      registrationId: member.registrationId,
      name: `${r?.firstName ?? ""} ${r?.lastName ?? ""}`.trim() || "(not registered)",
      ...(member.position ? { position: member.position } : {}),
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// What an organizer declares
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Declare a result directly.
 *
 * Paper is the source of truth for the 24th, so this is a routine action, not
 * an emergency one. It is *recorded* rather than written into the score, so a
 * match settled by an organizer can never later be mistaken for one where the
 * ippon record said so. `effectiveWinner` prefers the override everywhere.
 */
export async function overrideMatch(input: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = matchOverrideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const loaded = await loadMatch(year, parsed.data.matchId);
  if (!loaded) return fail("That match could not be found.");
  const { match, division } = loaded;

  const now = new Date().toISOString();
  const root = tournamentRef(year);

  try {
    await root.collection("matches").doc(match.id).set(
      {
        override: {
          winner: parsed.data.winner,
          reason: parsed.data.reason,
          byEmail: guard.session.email,
          at: now,
        },
        state: "completed",
        updatedAt: now,
        ...(await matchTimestamps(match, "completed", now)),
        // The match is settled; nobody has a sheet worth holding on it.
        ...(await clearEditing()),
      },
      { merge: true }
    );

    const matches = await getMatches(year, division.id);
    await fillPlaceholders(year, division, matches);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "match.override",
    target: `matches/${match.id}`,
    note: `${division.name} #${match.sequence}: declared ${parsed.data.winner ?? "no result"} — ${parsed.data.reason}`,
  });

  return { ok: true, value: undefined };
}

/**
 * Undo a walkover.
 *
 * **Nothing records one from a screen any more.** A no-show observed at a court
 * is a forfeit on the bout, and arrives through
 * `saveMatchScore` with every other mark. `match.forfeit` is still written by
 * the **withdrawal** path — somebody pulling out at the desk forfeits every
 * match they were entered in, in one batch — which is an administrative fact
 * about a person rather than something seen at a court. This is how one of those
 * is taken back, and it stays admin-only for the reason it always was: by the
 * time it is wrong, a later round has filled in from it.
 */
export async function clearMatchForfeit(matchId: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof matchId !== "string" || !matchId.trim()) return fail("Missing match");

  const year = await getTournamentYear();
  const loaded = await loadMatch(year, matchId);
  if (!loaded) return fail("That match could not be found.");
  const { match, division } = loaded;
  if (!match.forfeit) return fail("That match has no forfeit on it.");

  const { FieldValue } = await import("firebase-admin/firestore");
  const now = new Date().toISOString();
  const root = tournamentRef(year);

  try {
    await root
      .collection("matches")
      .doc(match.id)
      .set(
        {
          forfeit: FieldValue.delete(),
          state: "upcoming",
          updatedAt: now,
          ...(await matchTimestamps(match, "upcoming", now)),
        },
        { merge: true }
      );

    const matches = await getMatches(year, division.id);
    await fillPlaceholders(year, division, matches);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "match.forfeit.cleared",
    target: `matches/${match.id}`,
    note: `${division.name} #${match.sequence}`,
  });

  return { ok: true, value: undefined };
}

/**
 * Remove an override, putting the match back on its recorded score.
 *
 * Kept separate from setting one because it is the correction path: an override
 * applied to the wrong match is the mistake this has to be able to undo, and
 * "declare the other winner instead" would leave a record saying an organizer
 * decided it twice.
 */
export async function clearMatchOverride(matchId: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof matchId !== "string" || !matchId.trim()) return fail("Missing match");

  const year = await getTournamentYear();
  const loaded = await loadMatch(year, matchId);
  if (!loaded) return fail("That match could not be found.");
  const { match, division } = loaded;
  if (!match.override) return fail("That match has no override on it.");

  const { FieldValue } = await import("firebase-admin/firestore");
  const now = new Date().toISOString();
  const root = tournamentRef(year);

  try {
    await root.collection("matches").doc(match.id).set(
      {
        override: FieldValue.delete(),
        state: match.score?.winner ? "completed" : "active",
        updatedAt: now,
      },
      { merge: true }
    );

    const matches = await getMatches(year, division.id);
    await fillPlaceholders(year, division, matches);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "match.override.cleared",
    target: `matches/${match.id}`,
    note: `${division.name} #${match.sequence}`,
  });

  return { ok: true, value: undefined };
}
