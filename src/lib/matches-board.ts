import "server-only";

import { recordAudit } from "@/lib/audit";
import { getMatches } from "@/lib/brackets-admin";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { bothSidesNamed } from "@/lib/court-queue";
import { codesFor } from "@/lib/divisions";
import {
  clearEditing,
  DEFAULT_COURTS,
  fail,
  loadMatch,
  matchTimestamps,
  teamRosters,
  type MutationResult,
} from "@/lib/matches-core";
import { requireAdmin, requireStaff } from "@/lib/roles";
import { matchMoveSchema, problems } from "@/lib/schemas";
import { courtOrder, matchMoveProblems } from "@/lib/schedule";
import type { TeamFighter } from "@/lib/score-sheet";
import { isDecided } from "@/lib/scoring";
import { getAllDivisions, getSchedule, getSettings } from "@/lib/tournament";
import type { CourtId, Match } from "@/types";

/**
 * What the boards read, and the writes that move a match through the day.
 *
 * Where a match *is* and what state it is in — never what it scored, which is
 * `matches-scoring.ts`. That line is why three of the writes here must not touch
 * `updatedAt`: it is the score sheet's concurrency token, and calling a match on
 * is not a mark on the sheet. `verify:scoring` reads this file to check it.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Reads
// ─────────────────────────────────────────────────────────────────────────────

export interface BoardMatch extends Match {
  divisionName: string;
  /** Bout keys this division fights, so the score sheet knows its shape. */
  teamSize?: 3 | 5;
  kind: "individual" | "team";
  /** Each side's roster, for a team match. Empty for an individual one. */
  rosters?: { red: TeamFighter[]; white: TeamFighter[] };
}

export interface CourtBoard {
  court: CourtId;
  matches: BoardMatch[];
}

export async function getMatchBoard(year: string): Promise<CourtBoard[]> {
  const [divisions, matches, schedule] = await Promise.all([
    getAllDivisions(year),
    getMatches(year),
    getSchedule(year),
  ]);
  const byId = new Map(divisions.map((d) => [d.id, d]));
  const rosters = await teamRosters(year, matches);

  const courts = new Map<CourtId, BoardMatch[]>();
  for (const match of matches) {
    const division = byId.get(match.divisionId);
    const list = courts.get(match.court) ?? [];
    const red = match.red.teamId ? rosters.get(match.red.teamId) : undefined;
    const white = match.white.teamId ? rosters.get(match.white.teamId) : undefined;
    list.push({
      ...match,
      divisionName: division?.name ?? match.divisionId,
      kind: division?.kind ?? "individual",
      ...(division?.teamSize ? { teamSize: division.teamSize } : {}),
      ...(red || white ? { rosters: { red: red ?? [], white: white ?? [] } } : {}),
    });
    courts.set(match.court, list);
  }

  return [...courts.entries()]
    .map(([court, list]) => ({
      court,
      // Not `sequence` alone. It restarts per division on a court, so sorting
      // on it deals the divisions out round by round — every division's first
      // match, then every division's second — and it puts a match moved here
      // from another court at an arbitrary position. The grid's block order
      // decides, then the number on the sheet. See `courtOrder`.
      matches: list.sort(courtOrder(schedule, court)),
    }))
    .sort((a, b) => a.court.localeCompare(b.court));
}

// ─────────────────────────────────────────────────────────────────────────────
// Calling matches on, and handing them back
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Hand a match an organizer scored back to its court table.
 *
 * The "unless" in *"volunteers can't undo what admins write unless admins say
 * ok"*. Admin-only, and audited, because it is the one control that gives a
 * result back to somebody who could not otherwise change it.
 */
export async function releaseMatchToCourt(matchId: unknown): Promise<MutationResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof matchId !== "string" || !matchId.trim()) return fail("Missing match");

  const year = await getTournamentYear();
  const loaded = await loadMatch(year, matchId);
  if (!loaded) return fail("That match could not be found.");
  if (!loaded.match.organizerScored) return fail("That match is not locked to organizers.");

  const { FieldValue } = await import("firebase-admin/firestore");
  await tournamentRef(year)
    .collection("matches")
    .doc(loaded.match.id)
    // No `updatedAt`, for the reason on `setMatchState`: handing a match back is
    // not a change to its score, and it must not refuse the save of whoever is
    // holding the sheet when it happens.
    .set({ organizerScored: FieldValue.delete() }, { merge: true });

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "match.released",
    target: `matches/${loaded.match.id}`,
    note: `Court ${loaded.match.court} may score this again`,
  });

  return { ok: true, value: undefined };
}

/**
 * Say that you have this match's sheet open, or that you no longer do.
 *
 * A courtesy so two people do not unknowingly enter the same bout, not a lock:
 * anybody may take a match over and they are told whose it was. A hard lock
 * would strand a match the moment somebody's phone died mid-bout, and the day
 * cannot wait out a timeout with two people standing on the floor.
 *
 * **Never writes `updatedAt`.** That field is the concurrency check, and a
 * heartbeat that bumped it would invalidate the sheet of the very person
 * holding it. Nor does it revalidate any path: a claim refreshed every thirty
 * seconds must not re-render somebody's board mid-entry, so the other screens
 * pick it up on their next natural load.
 */
export async function holdMatch(matchId: unknown, release = false): Promise<MutationResult> {
  const guard = await requireStaff();
  if (!guard.ok) return fail(guard.error);
  if (typeof matchId !== "string" || !matchId.trim()) return fail("Missing match");

  const year = await getTournamentYear();
  const root = tournamentRef(year);
  const ref = root.collection("matches").doc(matchId);

  if (release) {
    // Only ever release your own claim. Clearing somebody else's would take the
    // warning off their screen without telling them.
    const snap = await ref.get();
    const editing = (snap.data() as Match | undefined)?.editing;
    if (!editing || editing.byEmail !== guard.session.email) return { ok: true, value: undefined };
    await ref.set(await clearEditing(), { merge: true });
    return { ok: true, value: undefined };
  }

  await ref.set(
    { editing: { byEmail: guard.session.email, at: new Date().toISOString() } },
    { merge: true }
  );
  return { ok: true, value: undefined };
}

/** Mark a match live, or send it back to upcoming. */
export async function setMatchState(
  matchId: unknown,
  state: unknown
): Promise<MutationResult> {
  const guard = await requireStaff();
  if (!guard.ok) return fail(guard.error);
  if (typeof matchId !== "string" || !matchId.trim()) return fail("Missing match");
  if (state !== "upcoming" && state !== "active" && state !== "completed") {
    return fail("That is not a match state.");
  }

  const year = await getTournamentYear();
  const loaded = await loadMatch(year, matchId);
  if (!loaded) return fail("That match could not be found.");
  const { match } = loaded;

  if (state === "completed" && !isDecided(match)) {
    return fail("That match has no result yet.");
  }

  /**
   * **A match with a dash on one side cannot be called on.**
   *
   * The server's half of the pause. Every route here — the auto-advance after a
   * result, *Call on* on either board — could put a court on a match nobody
   * could fight, and the boards then read as though it were happening. The only
   * honest state for a slot still waiting on somebody is `upcoming`.
   *
   * Standing one down stays allowed, which is what unsticks the matches that
   * reached `active` this way before the guard existed.
   */
  if (state === "active" && !bothSidesNamed(match)) {
    return fail(
      "That match is still waiting on somebody — settle the group it comes from, then call it on."
    );
  }

  const now = new Date().toISOString();
  const root = tournamentRef(year);
  /**
   * **Never writes `updatedAt`** — the same rule `holdMatch` states, and for a
   * sharper reason.
   *
   * That field is the score sheet's concurrency check. Calling a match on
   * changes `state` and `startedAt`, neither of which is a mark on the sheet, so
   * bumping it invalidated the sheet of the person who had just pressed the
   * button: their first autosave came back *"Somebody else scored this match
   * while you had it open"*, naming nobody, and the only way through was to
   * close the match and open it again.
   *
   * It was a race before recording a result called the next match on, and
   * deterministic afterwards — every match, all day. Found on the deployed build
   * 2026-08-20 by the organizer, on a real court. Nothing here needs to move the
   * version: `revalidatePath` in the action re-renders the boards, and
   * `updatedAt` exists only to answer "has the *score* changed under me".
   */
  await root
    .collection("matches")
    .doc(match.id)
    .set({ state, ...(await matchTimestamps(match, state, now)) }, { merge: true });

  if (state === "active") {
    // The live board reads this, and two matches showing as live on one court
    // is worse than none.
    await root
      .collection("courts")
      .doc(match.court)
      .set(
        {
          court: match.court,
          year,
          currentMatchId: match.id,
          currentDivisionId: match.divisionId,
          updatedAt: now,
        },
        { merge: true }
      );
  }

  return { ok: true, value: undefined };
}

// ─────────────────────────────────────────────────────────────────────────────
// Moving a match to another court
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Send one match across the hall.
 *
 * **Admin, not staff**, and that is the one place this differs from recording a
 * no-show next door. A forfeit is an observation made at a court table about
 * what happened in front of it. This is a decision about the shape of the
 * afternoon: it changes where competitors have to stand, which court table is
 * responsible for a result, and how two courts' remaining work is balanced.
 * Court C's table is not the right person to decide that court B is free.
 *
 * `court` is **overwritten** and the old value recorded — see `MatchMove` for
 * why that, and not a second field. What it costs is exactly one thing:
 * `codesFor` has to number from the drawn court instead, so the code on the
 * printed sheet survives the move. Everything else already meant "where is this
 * being fought" and is right without changing.
 *
 * One match per call, deliberately. "Move the rest of court C" is a
 * court-assignment gesture, and court assignment lives on `/admin/schedule`; if
 * the exception wants to be permanent the answer is to change the grid and
 * redraw.
 */
export async function moveMatch(input: unknown): Promise<MutationResult<{ code: string }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = matchMoveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const loaded = await loadMatch(year, parsed.data.matchId);
  if (!loaded) return fail("That match could not be found.");
  const { match, division } = loaded;

  const settings = await getSettings(year);
  const courts = settings?.courts ?? DEFAULT_COURTS;

  const issues = matchMoveProblems({ match, to: parsed.data.to, courts });
  if (issues.length) return { ok: false, problems: issues };

  // The court it was *drawn* on, which is what a second move has to keep: a
  // match sent C → B → D came from C, not from B, and the code on the printed
  // sheet is C's. Moving it back to where it was drawn clears the exception
  // entirely rather than recording a move to its own home.
  const drawnOn = match.movedFrom?.court ?? match.court;
  const returning = parsed.data.to === drawnOn;

  const now = new Date().toISOString();
  const root = tournamentRef(year);
  const { FieldValue } = await import("firebase-admin/firestore");

  try {
    await root
      .collection("matches")
      .doc(match.id)
      .set(
        {
          court: parsed.data.to,
          movedFrom: returning
            ? FieldValue.delete()
            : { court: drawnOn, reason: parsed.data.reason, byEmail: guard.session.email, at: now },
          updatedAt: now,
        },
        { merge: true }
      );
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  const code = codesFor(division, await getMatches(year, division.id)).get(match.id) ?? "";

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: returning ? "match.moved.back" : "match.moved",
    target: `matches/${match.id}`,
    note: returning
      ? `${division.name} ${code}: back to court ${drawnOn} — ${parsed.data.reason}`
      : `${division.name} ${code}: court ${match.court} → ${parsed.data.to} — ${parsed.data.reason}`,
  });

  return { ok: true, value: { code } };
}
