import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import { teamCap } from "@/lib/divisions";
import { fullTeamMessage } from "@/lib/dojo-teams";
import { requireAdmin } from "@/lib/roles";
import { problems, teamAssignmentSchema, teamsSaveSchema } from "@/lib/schemas";
import { boardDrift, driftMessage, hasDrifted } from "@/lib/team-version";
import { getAllDivisions, LIVE_REGISTRATION_STATUSES } from "@/lib/tournament";
import type { Division, Registration, RegistrationStatus, Team, TeamMember } from "@/types";

/**
 * The team board.
 *
 * Membership only — no fighting order. Order is decided on the day, which is
 * why `position` is optional on `TeamMember` and nothing here sets it.
 *
 * Cross-dojo teams are a first-class case rather than an exception: a full
 * bracket is full of AKC/BAY, ORC/CDK, GLK/MPL, Mixed A and Eastern Combined. A
 * dojo rep can only place their own people, so composite teams are assembled
 * *here*, by an admin, from the pooled "looking for an open team" list across
 * every dojo.
 *
 * Two derived fields are computed rather than asked for, because both can be
 * read off the membership and a form that asks for them is a form that can be
 * wrong:
 *
 *   - `dojoIds` — which clubs the team draws on.
 *   - `isOpenTeam` — true when anyone on it asked to be placed.
 */

export interface BoardEntrant {
  registrationId: string;
  name: string;
  dojoId: string;
  dojoAbbrev: string;
  rank: string;
  lookingForTeam: boolean;
  status: RegistrationStatus;
  /** The team they are currently on, if any. */
  teamId?: string;
}

export interface BoardTeam {
  id: string;
  name: string;
  divisionId: string;
  memberIds: string[];
  isOpenTeam: boolean;
  dojoIds: string[];
  /**
   * The stamp this team carried when the board loaded, sent back on save so a
   * second organizer's work cannot be silently overwritten. Empty for a team
   * written before the field existed — see `lib/team-version.ts`.
   */
  updatedAt: string;
}

export interface BoardDivision {
  id: string;
  name: string;
  teamSize: number;
  teams: BoardTeam[];
  /** Everyone who entered this division, assigned or not. */
  entrants: BoardEntrant[];
}

/**
 * Which divisions the board shows — and therefore the only ones a board save is
 * allowed to delete teams from.
 *
 * One predicate, used by the read and the write, because the write deletes
 * whatever it was not sent: if the two ever disagreed about which divisions are
 * on screen, saving would quietly wipe the teams of a division the organizer
 * could not even see.
 */
function isBoardDivision(division: Division): boolean {
  return division.kind === "team" && division.status === "active";
}

export async function getTeamBoard(year: string): Promise<BoardDivision[]> {
  const [divisions, dojos] = await Promise.all([getAllDivisions(year), getDojos(year)]);
  const teamDivisions = divisions.filter(isBoardDivision);
  if (!teamDivisions.length) return [];

  const abbrev = new Map(dojos.map((d) => [d.id, d.abbrev || d.name]));
  const root = tournamentRef(year);

  let registrations: Registration[] = [];
  let teams: Team[] = [];
  try {
    const [registrationSnap, teamSnap] = await Promise.all([
      root.collection("registrations").get(),
      root.collection("teams").get(),
    ]);
    registrations = registrationSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Registration);
    teams = teamSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Team);
  } catch {
    return [];
  }

  return teamDivisions.map((division) => {
    const entrants = registrations
      .filter(
        (r) =>
          r.teamDivisionId === division.id &&
          LIVE_REGISTRATION_STATUSES.includes(r.status)
      )
      .map<BoardEntrant>((r) => ({
        registrationId: r.id,
        name: `${r.firstName} ${r.lastName}`.trim() || "(no name)",
        dojoId: r.dojoId,
        dojoAbbrev: abbrev.get(r.dojoId) ?? r.dojoId,
        rank: r.rank.grade,
        lookingForTeam: r.teamPreference === "looking-for-open-team",
        status: r.status,
        ...(r.teamId ? { teamId: r.teamId } : {}),
      }))
      // Those asking to be placed first: they are the ones this screen exists
      // to deal with, and scrolling past forty settled entrants to find them
      // is how they get missed.
      .sort(
        (a, b) =>
          Number(b.lookingForTeam) - Number(a.lookingForTeam) ||
          a.dojoAbbrev.localeCompare(b.dojoAbbrev) ||
          a.name.localeCompare(b.name)
      );

    return {
      id: division.id,
      name: division.name,
      teamSize: teamCap(division),
      teams: teams
        .filter((t) => t.divisionId === division.id)
        .map<BoardTeam>((t) => ({
          id: t.id,
          name: t.name,
          divisionId: t.divisionId,
          memberIds: (t.members ?? []).map((m) => m.registrationId),
          isOpenTeam: t.isOpenTeam ?? false,
          dojoIds: t.dojoIds ?? [],
          updatedAt: t.updatedAt ?? "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      entrants,
    } satisfies BoardDivision;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// One person, one team
//
// The board below rewrites every team in the year, which is right for building
// teams in one sitting and wrong for "Yuki is on AKC B" typed at the
// registration desk while somebody else has the board open. These two are the
// narrow version: they touch the team being joined, the team being left, and the
// one registration, and nothing else.
//
// `dojoIds` and `isOpenTeam` are derived from the membership, so both have to be
// recomputed on either side of a move — a composite AKC/BAY team that loses its
// only BAY member is an AKC team afterwards, and a board that says otherwise
// prints the wrong name on a bracket sheet.
// ─────────────────────────────────────────────────────────────────────────────

type Root = ReturnType<typeof tournamentRef>;
type Batch = ReturnType<Root["firestore"]["batch"]>;

/**
 * The two fields nobody is asked for.
 *
 * Exported because the dojo portal moves people between teams too
 * and must recompute them the same way — a composite `AKC / BAY` team that
 * loses its only BAY member is an AKC team afterwards, and the portal's own
 * "is this team ours?" check reads `dojoIds` to decide what a rep may touch. A
 * second implementation would be a second answer to that question.
 */
export async function derivedTeamFields(
  root: Root,
  members: TeamMember[],
  /**
   * A change being made in the same batch, which Firestore cannot see yet.
   *
   * The portal sets a team **and** a preference in one commit, and this reads
   * the registrations before that commit lands — so without this the team is
   * stamped `isOpenTeam: true` from the "looking for an open team" the person
   * is in the act of ceasing to be. It looked right in Firestore and was
   * wrong: a single-club team labelled composite on `/admin/teams`.
   */
  pending?: { registrationId: string; teamPreference: Registration["teamPreference"] }
): Promise<{ dojoIds: string[]; isOpenTeam: boolean }> {
  const docs = members.length
    ? await root.firestore.getAll(
        ...members.map((m) => root.collection("registrations").doc(m.registrationId))
      )
    : [];
  const kept = docs
    .filter((d) => d.exists)
    .map((d) => ({
      id: d.id,
      ...(d.data() as Pick<Registration, "dojoId" | "teamPreference">),
    }));

  const preferenceOf = (r: (typeof kept)[number]) =>
    pending && r.id === pending.registrationId ? pending.teamPreference : r.teamPreference;

  return {
    dojoIds: [...new Set(kept.map((r) => r.dojoId).filter(Boolean))],
    isOpenTeam: kept.some((r) => preferenceOf(r) === "looking-for-open-team"),
  };
}

/**
 * Take one person off one team, inside somebody else's batch.
 *
 * Used by the edit path, where coming off a team is a consequence of another
 * change — moving out of the team division, or being marked shinpan-only — and
 * has to land in the same commit as the change that caused it. A team listing a
 * member whose registration says they are on no team is the exact
 * denormalization bug the mirror exists to avoid.
 */
export async function removeFromTeamInBatch(
  root: Root,
  teamId: string,
  registrationId: string,
  stamp: string,
  batch: Batch
): Promise<void> {
  const teamRef = root.collection("teams").doc(teamId);
  const teamSnap = await teamRef.get();
  if (!teamSnap.exists) return;

  const members = ((teamSnap.data() as Team).members ?? []).filter(
    (m) => m.registrationId !== registrationId
  );

  batch.update(teamRef, {
    members,
    ...(await derivedTeamFields(root, members)),
    updatedAt: stamp,
  });
}

export type AssignTeamResult = { ok: true; teamName: string } | { ok: false; problems: string[] };

/**
 * Put one competitor on one team, or take them off whichever they are on.
 *
 * Refuses a team in a division they did not enter — the same check `saveTeams`
 * makes, for the same reason: it would put them in the wrong bracket and the
 * mistake is invisible once written. It does **not** enforce a team size or a
 * single dojo. Composite teams are normal here (a bracket is full of
 * AKC/BAY and Mixed A) and a short team is a real state in March that an
 * organizer is working towards fixing, not an error to refuse.
 *
 * Creating teams stays on `/admin/teams`. This assigns to teams that exist,
 * because naming a team is a decision made across a whole division rather than
 * one person at a time.
 */
export async function assignRegistrationToTeam(
  registrationId: unknown,
  input: unknown
): Promise<AssignTeamResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  if (typeof registrationId !== "string" || !registrationId) {
    return { ok: false, problems: ["Missing registration"] };
  }
  const parsed = teamAssignmentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const root = tournamentRef(year);
  const nextTeamId = parsed.data.teamId;

  try {
    const registrationRef = root.collection("registrations").doc(registrationId);
    const snap = await registrationRef.get();
    if (!snap.exists) return { ok: false, problems: ["That registration could not be found."] };

    const registration = { id: snap.id, ...snap.data() } as Registration;
    if (!LIVE_REGISTRATION_STATUSES.includes(registration.status)) {
      return {
        ok: false,
        problems: ["This entry has been cancelled — reinstate it before placing them on a team."],
      };
    }
    if (registration.teamId === nextTeamId || (!registration.teamId && !nextTeamId)) {
      return { ok: false, problems: ["They are already where you are putting them."] };
    }

    let teamName = "no team";
    const stamp = new Date().toISOString();
    const batch = root.firestore.batch();

    if (nextTeamId) {
      const teamSnap = await root.collection("teams").doc(nextTeamId).get();
      if (!teamSnap.exists) return { ok: false, problems: ["That team no longer exists."] };
      const team = { id: teamSnap.id, ...teamSnap.data() } as Team;
      teamName = team.name;

      if (!registration.teamDivisionId || team.divisionId !== registration.teamDivisionId) {
        return {
          ok: false,
          problems: [
            `${team.name} is in a division ${registration.firstName} did not enter. Change their team division first.`,
          ],
        };
      }

      const divisions = await getAllDivisions(year);
      const division = divisions.find((d) => d.id === team.divisionId);
      if (division && (team.members ?? []).length >= teamCap(division)) {
        return { ok: false, problems: [fullTeamMessage(team.name, division)] };
      }

      const members: TeamMember[] = [
        ...(team.members ?? []).filter((m) => m.registrationId !== registrationId),
        { registrationId },
      ];
      batch.update(root.collection("teams").doc(nextTeamId), {
        members,
        ...(await derivedTeamFields(root, members)),
        updatedAt: stamp,
      });
    }

    if (registration.teamId && registration.teamId !== nextTeamId) {
      await removeFromTeamInBatch(root, registration.teamId, registrationId, stamp, batch);
    }

    batch.update(registrationRef, {
      // Deleted rather than nulled — absent is what being on no team means. See
      // the note in `saveTeams`.
      teamId: nextTeamId || FieldValue.delete(),
      updatedAt: stamp,
    });

    await batch.commit();

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "registration.team-assigned",
      target: `registrations/${registrationId}`,
      changes: [{ field: "Team", from: registration.teamId ?? "none", to: nextTeamId || "none" }],
      note: `${registration.firstName} ${registration.lastName} → ${teamName}.`,
    });

    return { ok: true, teamName };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}

export type SaveTeamsResult = { ok: true } | { ok: false; problems: string[] };

/**
 * Write the board back.
 *
 * `teams.members[]` is authoritative and `registrations.teamId` mirrors it.
 * The mirror exists because the roster, the dojo portal and the printed
 * participants page all ask "what team is this person on?" and none of them
 * should have to scan every team to find out. Both are written in **one batch**
 * — that is what keeps the denormalization honest, and it is the reason this
 * function rewrites the whole board rather than accepting individual moves.
 *
 * Rewriting the whole board is also why it refuses a stale one. The submission
 * carries the stamp of every team the board was showing; if any of them have
 * moved, somebody else is working on the same screen and this save would delete
 * or overwrite what they did. See `lib/team-version.ts` for why it refuses
 * rather than merges.
 */
export async function saveTeams(input: unknown): Promise<SaveTeamsResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const parsed = teamsSaveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  try {
    const [divisions, registrationSnap, existingSnap] = await Promise.all([
      getAllDivisions(year),
      root.collection("registrations").get(),
      root.collection("teams").get(),
    ]);

    const divisionById = new Map<string, Division>(divisions.map((d) => [d.id, d]));
    const registrations = new Map(
      registrationSnap.docs.map((d) => [d.id, { id: d.id, ...d.data() } as Registration])
    );

    // Only the teams the board could see. A team in a division that has been
    // switched off or turned into an individual one is not on screen, so it is
    // neither this save's business to delete nor evidence that somebody else
    // has been editing.
    const onBoard = new Set(divisions.filter(isBoardDivision).map((d) => d.id));
    const live = existingSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Team)
      .filter((t) => onBoard.has(t.divisionId));

    const drift = boardDrift(
      parsed.data.openedWith,
      live.map((t) => ({ id: t.id, updatedAt: t.updatedAt ?? "" }))
    );
    if (hasDrifted(drift)) {
      const names = new Map<string, string>([
        ...live.map((t) => [t.id, t.name] as const),
        // A team somebody else deleted is no longer in `live`, but the board
        // still holds the name it had.
        ...parsed.data.teams.flatMap((t) => (t.id ? [[t.id, t.name] as const] : [])),
      ]);
      return {
        ok: false,
        problems: [driftMessage(drift, (id) => names.get(id) ?? "A team")],
      };
    }

    // Validate against reality before writing anything: a member who entered a
    // different division would show up in the wrong bracket, and the error is
    // invisible once written.
    for (const team of parsed.data.teams) {
      const division = divisionById.get(team.divisionId);
      if (!division || division.kind !== "team") {
        return { ok: false, problems: [`“${team.name}” names a division that is not a team division.`] };
      }
      // An undersized team is a handicap decision an organizer makes on
      // purpose; only the top of the cap is refused.
      if (team.members.length > teamCap(division)) {
        return { ok: false, problems: [fullTeamMessage(team.name, division)] };
      }
      for (const member of team.members) {
        const registration = registrations.get(member.registrationId);
        if (!registration) {
          return { ok: false, problems: [`“${team.name}” includes somebody who is not registered.`] };
        }
        if (registration.teamDivisionId !== team.divisionId) {
          return {
            ok: false,
            problems: [
              `${registration.firstName} ${registration.lastName} did not enter ${division.name}.`,
            ],
          };
        }
      }
    }

    const now = new Date().toISOString();
    const batch = root.firestore.batch();

    const keptIds = new Set<string>();
    /** registrationId → the team it ends up on. Everyone else is cleared. */
    const assignment = new Map<string, string>();

    for (const team of parsed.data.teams) {
      const ref = team.id
        ? root.collection("teams").doc(team.id)
        : root.collection("teams").doc();
      keptIds.add(ref.id);

      const members = team.members.map((m) => ({
        registrationId: m.registrationId,
        ...(m.position ? { position: m.position } : {}),
      }));

      for (const member of members) assignment.set(member.registrationId, ref.id);

      const dojoIds = [
        ...new Set(
          members
            .map((m) => registrations.get(m.registrationId)?.dojoId)
            .filter((id): id is string => Boolean(id))
        ),
      ];

      const isOpenTeam = members.some(
        (m) => registrations.get(m.registrationId)?.teamPreference === "looking-for-open-team"
      );

      batch.set(
        ref,
        {
          year,
          divisionId: team.divisionId,
          name: team.name.trim(),
          dojoIds,
          members,
          isOpenTeam,
          updatedAt: now,
          // Provenance, so only written when this save is what created it. It
          // used to be set on every save — which, once a rep could create teams
          //, meant an organizer opening the board and pressing Save
          // silently restamped every `dojo-rep` team as `admin`. Nothing reads
          // `createdBy` to grant anything, but it is the only record of who
          // built a team and a merge is not the place to rewrite history.
          ...(team.id ? {} : { createdBy: "admin", createdAt: now }),
        },
        { merge: true }
      );
    }

    // Teams the board no longer contains were deleted on it. Scoped to what the
    // board covers: a team belonging to a division that is not on screen was
    // never the board's to delete.
    const liveIds = new Set(live.map((t) => t.id));
    for (const doc of existingSnap.docs) {
      if (liveIds.has(doc.id) && !keptIds.has(doc.id)) batch.delete(doc.ref);
    }

    // Mirror onto the registrations — including clearing anyone who came off a
    // team, which is the half that is easy to forget and leaves a competitor
    // pointing at a team that no longer lists them. Somebody on a team the
    // board does not cover is left exactly as they are, for the same reason the
    // team itself is.
    for (const registration of registrations.values()) {
      const next = assignment.get(registration.id);
      if (next === registration.teamId) continue;
      if (!next && registration.teamId && !liveIds.has(registration.teamId)) continue;
      batch.update(root.collection("registrations").doc(registration.id), {
        // Deleted rather than set to null when they come off a team. Firestore
        // rejects `undefined`, and a null would leave every reader with a third
        // case to handle alongside "absent" and "a team id" — while "absent" is
        // exactly what not being on a team means.
        teamId: next ?? FieldValue.delete(),
        updatedAt: now,
      });
    }

    await batch.commit();

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "teams.saved",
      target: "teams",
      note: `${parsed.data.teams.length} team(s), ${assignment.size} competitor(s) placed.`,
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}
