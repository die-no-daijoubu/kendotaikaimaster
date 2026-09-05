/**
 * Who is on which team, and drawing them up.
 *
 * Split out of `dojo-portal-writes.ts`, which had grown past the point where
 * it could be read or edited cheaply. `index.ts` next door is a barrel, so
 * every importer is unchanged.
 */


import { recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { teamCap } from "@/lib/divisions";
import { actorLabel, parseTeamChoice } from "@/lib/dojo-access";
import { ownedRegistration, requireDojoWrite, type PortalResult } from "@/lib/dojo-portal-guard";
import { fullTeamMessage, newTeamProblem, repOwnsTeam, teamNameProblem } from "@/lib/dojo-teams";
import { autoFillDojoTeams } from "@/lib/team-fill";
import { suggestTeamName } from "@/lib/team-name";
import { derivedTeamFields, removeFromTeamInBatch, type BoardEntrant } from "@/lib/teams";
import { LIVE_REGISTRATION_STATUSES, getAllDivisions } from "@/lib/tournament";
import type { Division, Dojo, Registration, Team, TeamMember, TeamPreference } from "@/types";
import { FieldValue } from "firebase-admin/firestore";

/**
 * Put one of the dojo's own people on one of the dojo's own teams — or on none,
 * or on the list for an open team.
 *
 * One control, because to a rep it is one question. *"for team
 * options, it should give me that dojo teams or no teams or open team → for
 * dojo teams, each is capped at 5ppl for adults and 3 ppl for kids."*
 *
 * Why a rep may do this at all: it is the fact they know better than anybody.
 * Somebody who ticked "my dojo is entering a team" in February may be the only
 * entrant from that dojo in that division by March, and only their rep can
 * see it. It costs nothing, moves no money and changes no division — which is
 * the line. Anything that does stays with the registrant or an organizer.
 *
 * Three refusals, each protecting something a rep cannot see:
 *
 *   - **A full team.** The cap comes from `lib/divisions.ts`, the same function
 *     `/admin/teams` asks, so the two screens cannot disagree about whether a
 *     sixth person fits.
 *   - **A team with another club on it.** Composite teams are how an organizer places
 *     everyone who could not field five, and they are assembled by an organizer
 *     from the pooled open-team list across every dojo. A rep pulling somebody
 *     out of one would break a team whose other half they cannot even see.
 *   - **A division they did not enter.** The same check `saveTeams` makes: it
 *     would put them in the wrong bracket, and the mistake is invisible
 *     afterwards.
 *
 * Creating, naming and drawing teams is below. Until 2026-08-11
 * this function was the whole feature, and a club whose teams nobody had drawn
 * yet had a dropdown with three preferences in it and no teams at all.
 */
export async function setTeamChoice(
  registrationId: unknown,
  choice: unknown
): Promise<PortalResult<{ preference: TeamPreference; teamId?: string; teamName?: string }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;

  const parsed = parseTeamChoice(choice);
  if (!parsed) return { ok: false, error: "That is not a team option." };

  const owned = await ownedRegistration(year, dojoId, registrationId);
  if (!owned.ok) return owned;

  const registration = owned.value;
  if (!registration.teamDivisionId) {
    return { ok: false, error: `${registration.firstName} did not enter a team division.` };
  }

  const root = tournamentRef(year);
  const now = new Date().toISOString();

  // Where they are now. A rep may not take somebody off a composite team even
  // to do nothing else — that is a change to a team they are not on both sides
  // of.
  let currentTeam: Team | undefined;
  if (registration.teamId) {
    const snap = await root.collection("teams").doc(registration.teamId).get();
    if (snap.exists) currentTeam = { id: snap.id, ...snap.data() } as Team;
  }
  if (currentTeam && !repOwnsTeam(currentTeam, dojoId)) {
    return {
      ok: false,
      error: `${registration.firstName} is on ${currentTeam.name}, which the organizers built with another dojo. Ask them to move ${registration.firstName}.`,
    };
  }

  let target: Team | undefined;
  if (parsed.kind === "team") {
    if (parsed.teamId === registration.teamId) {
      return { ok: false, error: "They are already on that team." };
    }

    const snap = await root.collection("teams").doc(parsed.teamId).get();
    if (!snap.exists) return { ok: false, error: "That team no longer exists." };
    target = { id: snap.id, ...snap.data() } as Team;

    if (target.divisionId !== registration.teamDivisionId) {
      return {
        ok: false,
        error: `${target.name} is in a division ${registration.firstName} did not enter.`,
      };
    }
    if (!repOwnsTeam(target, dojoId)) {
      // Covers "somebody else's team", "a mixed team" and "an empty team
      // somebody else made". The wording does not distinguish them, for the same
      // reason `ownedRegistration` does not: the difference is only useful to
      // somebody guessing at ids.
      return { ok: false, error: "That team is not one of yours." };
    }

    const divisions = await getAllDivisions(year);
    const division = divisions.find((d) => d.id === target!.divisionId);
    if (division && (target.members ?? []).length >= teamCap(division)) {
      return { ok: false, error: fullTeamMessage(target.name, division) };
    }
  }

  const preference: TeamPreference =
    parsed.kind === "team" ? "own-dojo" : parsed.preference;

  try {
    const batch = root.firestore.batch();

    if (target) {
      const members: TeamMember[] = [
        ...(target.members ?? []).filter((m) => m.registrationId !== registration.id),
        { registrationId: registration.id },
      ];
      batch.update(root.collection("teams").doc(target.id), {
        members,
        // `dojoIds` and `isOpenTeam` are derived from membership, never asked
        // for, so both are recomputed on either side of a move — and the
        // preference this same batch is about to write has to be fed in, or
        // the team is stamped "open" from a state that is being undone.
        ...(await derivedTeamFields(root, members, {
          registrationId: registration.id,
          teamPreference: preference,
        })),
        updatedAt: now,
      });
    }

    if (currentTeam && currentTeam.id !== target?.id) {
      await removeFromTeamInBatch(root, currentTeam.id, registration.id, now, batch);
    }

    batch.update(root.collection("registrations").doc(registration.id), {
      teamPreference: preference,
      // Deleted rather than nulled — absent is what being on no team means, and
      // it is what every reader already expects. See `saveTeams`.
      teamId: target ? target.id : FieldValue.delete(),
      updatedAt: now,
    });

    await batch.commit();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: target ? "registration.team-assigned" : "registration.team-preference",
    target: `registrations/${registration.id}`,
    changes: [
      ...(registration.teamPreference !== preference
        ? [{ field: "teamPreference", from: registration.teamPreference, to: preference }]
        : []),
      ...(registration.teamId !== target?.id
        ? [{ field: "Team", from: currentTeam?.name ?? "none", to: target?.name ?? "none" }]
        : []),
    ],
    note: `${actorLabel(contactName, email)} — ${registration.firstName} ${registration.lastName}.`,
  });

  return {
    ok: true,
    value: {
      preference,
      ...(target ? { teamId: target.id, teamName: target.name } : {}),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Building the teams
//
// A rep could put somebody on a team and could not make one, so
// the dropdown was empty until an organizer had drawn that club's teams by hand.
// These four close that: start a team, name it, draw them all, throw one away.
//
// **Nothing here is a second team builder.** The naming rule is
// `lib/team-name.ts`, the cap is `teamCap`, the draw is's
// `autoFillDojoTeams`, and ownership is one predicate in `lib/dojo-teams.ts` that
// the read side draws its buttons from. A rep and an organizer disagreeing about
// what a valid team is would be the worst outcome available here, so every
// question either of them asks is answered by the same function.
//
// The second writer is handled by the same mechanism as before rather than a new
// one: every write below stamps `updatedAt` and a created team is a new document,
// which is exactly what `boardDrift` reads. An organizer with `/admin/teams` open
// while a rep does any of this gets refusal — "somebody else changed
// the teams while you had this board open" — instead of silently deleting the
// rep's work when they press Save. `verify:dojo-teams` asserts that.
// ─────────────────────────────────────────────────────────────────────────────

/** What every write below needs: the division, this dojo's people in it, its teams. */
interface DivisionContext {
  division: Division;
  /** This dojo's live entrants in it. */
  entrants: Registration[];
  /** Every team in the division, whoever owns them — names have to be unique. */
  teams: Team[];
}

/**
 * Load the division a rep is working in, or say why they may not.
 *
 * The division has to be one **their own people entered**, which is the same
 * check `setTeamChoice` and `saveTeams` make on a placement and is here for the
 * same reason: a team in a division nobody from the club entered can never be
 * filled, and the mistake is invisible once written.
 */
async function divisionContext(
  root: ReturnType<typeof tournamentRef>,
  year: string,
  dojoId: string,
  divisionId: unknown
): Promise<PortalResult<DivisionContext>> {
  if (typeof divisionId !== "string" || !divisionId) {
    return { ok: false, error: "Missing division" };
  }

  const divisions = await getAllDivisions(year);
  const division = divisions.find((d) => d.id === divisionId);
  if (!division || division.kind !== "team" || division.status !== "active") {
    return { ok: false, error: "That is not a team division." };
  }

  const [registrationSnap, teamSnap] = await Promise.all([
    root.collection("registrations").where("dojoId", "==", dojoId).get(),
    root.collection("teams").where("divisionId", "==", divisionId).get(),
  ]);

  const entrants = registrationSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as Registration)
    .filter((r) => r.teamDivisionId === divisionId && LIVE_REGISTRATION_STATUSES.includes(r.status));

  if (!entrants.length) {
    return { ok: false, error: `Nobody from your dojo entered ${division.name}.` };
  }

  return {
    ok: true,
    value: {
      division,
      entrants,
      teams: teamSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Team),
    },
  };
}

/** The dojo's abbreviation, which is what a team is named after. */
async function dojoAbbrev(
  root: ReturnType<typeof tournamentRef>,
  dojoId: string
): Promise<string> {
  const snap = await root.collection("dojos").doc(dojoId).get();
  const dojo = snap.data() as Dojo | undefined;
  return dojo?.abbrev?.trim() || dojo?.name?.trim() || dojoId;
}

export interface CreatedTeam {
  id: string;
  name: string;
  divisionId: string;
  /**
   * Who was put on it, empty when the team was started empty.
   *
   * Returned because the screen folds the result in locally rather than
   * reloading — the same rule the check-in board is a cautionary tale for (see
   * `docs/TRAPS.md`): a client that writes has to recompute everything derived from
   * the write, and after a draw that is five people's team *and* the "needs a
   * team" count at the top of the page.
   */
  memberIds: string[];
}

/**
 * Start one of this dojo's own teams.
 *
 * The name is suggested rather than demanded — `suggestTeamName` with this
 * club's abbreviation and every name already in the division, which is what
 * makes the first press produce `AKC A` and the second `AKC B` without anybody
 * being asked a question they do not care about. A rep who types their own name
 * keeps it; a real sheet has an `Eastern Combined` in it and no rule can produce
 * that.
 *
 * It is created **empty**, on purpose. The alternative — create it around
 * whoever is selected — would make an empty team impossible and so make "start a
 * team, then fill it as people confirm" impossible, which is how a rep actually
 * works in February. `ownerDojoId` is what keeps an empty team theirs; see
 * `repOwnsTeam`.
 */
export async function createDojoTeam(
  divisionId: unknown,
  name: unknown
): Promise<PortalResult<CreatedTeam>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const root = tournamentRef(year);

  const context = await divisionContext(root, year, dojoId, divisionId);
  if (!context.ok) return context;
  const { division, teams } = context.value;

  const ours = teams.filter((t) => repOwnsTeam(t, dojoId));
  const blocked = newTeamProblem(
    ours.map((t) => ({ name: t.name, memberCount: (t.members ?? []).length }))
  );
  if (blocked) return { ok: false, error: blocked };

  const existing = teams.map((t) => t.name);
  const typed = typeof name === "string" ? name.trim() : "";
  const chosen = typed || suggestTeamName([await dojoAbbrev(root, dojoId)], existing);

  const problem = teamNameProblem(chosen, existing);
  if (problem) return { ok: false, error: problem };

  const now = new Date().toISOString();
  const ref = root.collection("teams").doc();

  try {
    await ref.set({
      year,
      divisionId: division.id,
      name: chosen,
      // Both derived fields start at their empty-team values rather than being
      // omitted: every reader treats them as present, and `derivedTeamFields`
      // will recompute both the moment somebody is placed.
      dojoIds: [],
      members: [],
      isOpenTeam: false,
      ownerDojoId: dojoId,
      createdBy: "dojo-rep",
      createdAt: now,
      updatedAt: now,
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "team.created",
    target: `teams/${ref.id}`,
    note: `${actorLabel(contactName, email)} started ${chosen} in ${division.name}.`,
  });

  return { ok: true, value: { id: ref.id, name: chosen, divisionId: division.id, memberIds: [] } };
}

/**
 * Rename one of this dojo's own teams.
 *
 * Last write wins, deliberately: two co-leads disagreeing about whether a team
 * is `AKC A` or `AKC Youth` is a conversation, not a data-loss risk, and
 * refusing the second one would be the app taking a side. The audit records
 * both names either way. Membership is where refusing matters, and that is
 * `setTeamChoice`, which re-reads the team and refuses a full one.
 */
export async function renameDojoTeam(
  teamId: unknown,
  name: unknown
): Promise<PortalResult<{ id: string; name: string }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const root = tournamentRef(year);

  if (typeof teamId !== "string" || !teamId) return { ok: false, error: "Missing team" };

  const snap = await root.collection("teams").doc(teamId).get();
  if (!snap.exists) return { ok: false, error: "That team no longer exists." };
  const team = { id: snap.id, ...snap.data() } as Team;
  if (!repOwnsTeam(team, dojoId)) return { ok: false, error: "That team is not one of yours." };

  const siblings = await root
    .collection("teams")
    .where("divisionId", "==", team.divisionId)
    .get();
  const existing = siblings.docs
    .filter((d) => d.id !== team.id)
    .map((d) => (d.data() as Team).name);

  const problem = teamNameProblem(name, existing);
  if (problem) return { ok: false, error: problem };
  const next = String(name).trim();

  try {
    await root
      .collection("teams")
      .doc(team.id)
      .update({ name: next, updatedAt: new Date().toISOString() });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "team.renamed",
    target: `teams/${team.id}`,
    changes: [{ field: "Team name", from: team.name, to: next }],
    note: actorLabel(contactName, email),
  });

  return { ok: true, value: { id: team.id, name: next } };
}

/**
 * Throw away one of this dojo's own teams.
 *
 * **Only an empty one**, and the check is made inside a transaction rather than
 * from the copy the page loaded. That is the whole of the concurrency story
 * here: the dangerous case is two co-leads on two phones, one deleting the team
 * the other has just put somebody on, and a stamp taken at page load would
 * either refuse harmless deletions or miss that one depending on how stale it
 * was. A fresh read inside the transaction cannot be stale.
 *
 * Refusing rather than cascading is the same judgement `lib/team-version.ts`
 * records: taking four people off a team as a side effect of a button labelled
 * "delete" is a bigger action than the label promises.
 */
export async function deleteDojoTeam(teamId: unknown): Promise<PortalResult<{ id: string }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const root = tournamentRef(year);

  if (typeof teamId !== "string" || !teamId) return { ok: false, error: "Missing team" };
  const ref = root.collection("teams").doc(teamId);

  let deleted: string;
  try {
    deleted = await root.firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("That team no longer exists.");
      const team = { id: snap.id, ...snap.data() } as Team;

      if (!repOwnsTeam(team, dojoId)) throw new Error("That team is not one of yours.");
      if ((team.members ?? []).length) {
        throw new Error(
          `${team.name} still has ${(team.members ?? []).length} on it. Move them off first.`
        );
      }

      tx.delete(ref);
      return team.name;
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "team.deleted",
    target: `teams/${teamId}`,
    note: `${actorLabel(contactName, email)} deleted ${deleted}.`,
  });

  return { ok: true, value: { id: teamId } };
}

/**
 * Draw this dojo's own full teams in one press — `autoFillDojoTeams`,
 * pointed at one club instead of the hall.
 *
 * Reusing it rather than writing a rep-sized version is the point of the whole
 * session. It is the *first* of `proposeTeams`'s three passes, and it is the
 * only one a rep can be shown: the other two top a short club up and pool what
 * is left, both out of the spare people of *other* clubs, which a rep may not
 * see and could not consent for. So a rep gets complete teams of their own
 * people, and anybody left over goes on the open-team list for an organizer to
 * place — which is exactly the division of labour drew and this
 * feature was never meant to move.
 *
 * Three properties come from that function rather than from here, and all three
 * are why it is worth the import:
 *
 *   - **It never makes a short team.** Seven people in a five-person division
 *     get one team and two leftovers. An undersized team is a handicap decision
 *     an organizer makes on purpose (`lib/scoring.ts`), not a leftover.
 *   - **It never touches anybody already placed**, so pressing it on a board a
 *     rep has half-arranged adds to that work instead of replacing it.
 *   - **Names come from `suggestTeamName`** against every name already in the
 *     division, so it cannot mint a second `AKC A`.
 */
export async function drawDojoTeams(
  divisionId: unknown
): Promise<PortalResult<{ created: CreatedTeam[]; placed: number; leftover: number }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const root = tournamentRef(year);

  const context = await divisionContext(root, year, dojoId, divisionId);
  if (!context.ok) return context;
  const { division, entrants, teams } = context.value;

  const abbrev = await dojoAbbrev(root, dojoId);
  const spare = entrants.filter((r) => !r.teamId);

  const { teams: drawn, leftover } = autoFillDojoTeams({
    id: division.id,
    // The cap, not `division.teamSize` directly — `teamCap` is the one statement
    // of the rule and falls back to 5/3 when the format has not been set yet,
    // which in February it usually has not been.
    teamSize: teamCap(division),
    // Every team in the division, so a name cannot collide and nobody already
    // standing on one is drawn into a second.
    teams: teams.map((t) => ({
      name: t.name,
      memberIds: (t.members ?? []).map((m) => m.registrationId),
    })),
    entrants: spare.map<BoardEntrant>((r) => ({
      registrationId: r.id,
      name: `${r.firstName} ${r.lastName}`.trim() || "(no name)",
      dojoId: r.dojoId,
      dojoAbbrev: abbrev,
      rank: r.rank.grade,
      lookingForTeam: r.teamPreference === "looking-for-open-team",
      status: r.status,
    })),
  });

  if (!drawn.length) {
    const cap = teamCap(division);
    return {
      ok: false,
      error: `${spare.length} of your people in ${division.name} ${
        spare.length === 1 ? "is" : "are"
      } not on a team, and a team needs ${cap}. Start a team and place them by hand, or mark them as needing an open team.`,
    };
  }

  const now = new Date().toISOString();
  const created: CreatedTeam[] = [];

  try {
    const batch = root.firestore.batch();

    for (const team of drawn) {
      const ref = root.collection("teams").doc();
      batch.set(ref, {
        year,
        divisionId: division.id,
        name: team.name,
        // Everybody on it is this club's, and every one of them is being set to
        // `own-dojo` in this same batch — so both derived fields are known here
        // and `derivedTeamFields` would only re-read what we are writing.
        dojoIds: [dojoId],
        members: team.memberIds.map<TeamMember>((registrationId) => ({ registrationId })),
        isOpenTeam: false,
        ownerDojoId: dojoId,
        createdBy: "dojo-rep",
        createdAt: now,
        updatedAt: now,
      });

      for (const registrationId of team.memberIds) {
        batch.update(root.collection("registrations").doc(registrationId), {
          teamId: ref.id,
          // Being drawn onto their club's team *is* the answer to the question
          // `teamPreference` asks, and leaving it saying "looking for an open
          // team" would put them back in the organizers' pool while standing on
          // a team — which is what `isOpenTeam` is computed from.
          teamPreference: "own-dojo" satisfies TeamPreference,
          updatedAt: now,
        });
      }

      created.push({ id: ref.id, name: team.name, divisionId: division.id, memberIds: team.memberIds });
    }

    await batch.commit();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const placed = drawn.reduce((n, t) => n + t.memberIds.length, 0);
  const stillSpare = leftover.reduce((n, g) => n + g.entrants.length, 0);

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "teams.drawn",
    target: `divisions/${division.id}`,
    note: `${actorLabel(contactName, email)} drew ${created.length} team(s) in ${
      division.name
    } — ${created.map((t) => t.name).join(", ")}, ${placed} placed, ${stillSpare} still spare.`,
  });

  return { ok: true, value: { created, placed, leftover: stillSpare } };
}

// ─────────────────────────────────────────────────────────────────────────────
// Who else may open this roster
// ─────────────────────────────────────────────────────────────────────────────
