import "server-only";

import { tournamentRef } from "@/lib/config";
import type { TeamFighter } from "@/lib/score-sheet";
import type { CourtId, Division, IsoTimestamp, Match, MatchState, Team } from "@/types";

/**
 * The pieces every match write shares.
 *
 * Split out of `matches-admin.ts` when it passed the file ceiling, and holding
 * only what more than one of `matches-board.ts`, `matches-scoring.ts` and
 * `matches-withdrawal.ts` needs. Those three import from here and never from
 * each other, which is what keeps the barrel free of a cycle.
 *
 * Request-bound, like everything it serves: `tournamentRef` reaches Firestore.
 */

export type MutationResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; problems: string[] };

export const fail = (...messages: string[]): MutationResult<never> => ({ ok: false, problems: messages });

export async function loadMatch(
  year: string,
  matchId: string
): Promise<{ match: Match; division: Division } | null> {
  const root = tournamentRef(year);
  const snap = await root.collection("matches").doc(matchId).get();
  if (!snap.exists) return null;
  const match = { id: snap.id, ...snap.data() } as Match;

  const divisionSnap = await root.collection("divisions").doc(match.divisionId).get();
  if (!divisionSnap.exists) return null;
  return { match, division: { id: divisionSnap.id, ...divisionSnap.data() } as Division };
}

/**
 * When a match went live and when it finished.
 *
 * Written here, on the state change, and never accepted from a client — these
 * two fields are what the schedule projection measures the day with, and a
 * court table's clock is not the tournament's.
 *
 * `startedAt` is set once and then left alone: a match saved three times while
 * it is being fought started when it started. Sending a match back to
 * `upcoming` clears both, because that is the correction path — it did not
 * happen after all, and a stale start would drag the court's median down.
 */
export async function matchTimestamps(
  match: Pick<Match, "startedAt" | "completedAt">,
  state: MatchState,
  now: IsoTimestamp
): Promise<Record<string, unknown>> {
  if (state === "upcoming") {
    const { FieldValue } = await import("firebase-admin/firestore");
    return { startedAt: FieldValue.delete(), completedAt: FieldValue.delete() };
  }

  const out: Record<string, unknown> = {};
  if (!match.startedAt) out.startedAt = now;
  if (state === "completed" && !match.completedAt) out.completedAt = now;
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// The edit hold
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How long a "somebody has this open" claim is worth anything.
 *
 * Ninety seconds, refreshed every thirty while a sheet is open, so a claim
 * survives a slow page and a moment's poor signal but not a phone going flat
 * between the third and fourth bout. Nothing is *blocked* when it expires — the
 * screen simply stops saying somebody else is on it.
 */
export const EDIT_HOLD_STALE_MS = 90_000;

/** `editing` removed. Its own function because three writes clear it. */
export async function clearEditing(): Promise<Record<string, unknown>> {
  const { FieldValue } = await import("firebase-admin/firestore");
  return { editing: FieldValue.delete() };
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared reads
// ─────────────────────────────────────────────────────────────────────────────

/** What `settings.courts` falls back to, matching every other screen. */
export const DEFAULT_COURTS: CourtId[] = ["A", "B", "C", "D"];

/**
 * Team rosters, by team id, with real names on them.
 *
 * Loaded only when the year actually has a team match on the board — three
 * quarters of the divisions are individual, and reading every registration to
 * render a bracket of individuals would be a page of work for nothing.
 *
 * The names come from the registrations rather than the team document because
 * `TeamMember` holds only a `registrationId`: the team is a list of people, and
 * a person's name lives in one place.
 */
export async function teamRosters(year: string, matches: Match[]): Promise<Map<string, TeamFighter[]>> {
  const teamIds = new Set<string>();
  for (const match of matches) {
    for (const side of [match.red, match.white]) if (side.teamId) teamIds.add(side.teamId);
  }
  if (!teamIds.size) return new Map();

  const root = tournamentRef(year);
  try {
    const [teamSnap, registrationSnap] = await Promise.all([
      root.collection("teams").get(),
      root.collection("registrations").get(),
    ]);

    const nameById = new Map(
      registrationSnap.docs.map((doc) => {
        const r = doc.data() as { firstName?: string; lastName?: string };
        return [doc.id, `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || "(no name)"];
      })
    );

    const out = new Map<string, TeamFighter[]>();
    for (const doc of teamSnap.docs) {
      if (!teamIds.has(doc.id)) continue;
      const team = doc.data() as Team;
      out.set(
        doc.id,
        (team.members ?? []).map((member) => ({
          registrationId: member.registrationId,
          name: nameById.get(member.registrationId) ?? "(not registered)",
          // Absent on almost every team, and every reader falls back to the
          // bare position label when it is.
          ...(member.position ? { position: member.position } : {}),
        }))
      );
    }
    return out;
  } catch {
    // A missing roster costs the tiebreak dropdowns, not the board. The server
    // check on save is what actually keeps a stranger off a team sheet.
    return new Map();
  }
}
