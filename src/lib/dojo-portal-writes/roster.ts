/**
 * Confirming a roster, and how many teams a dojo is entering.
 *
 * Split out of `dojo-portal-writes.ts`, which had grown past the point where
 * it could be read or edited cheaply. `index.ts` next door is a barrel, so
 * every importer is unchanged.
 */


import { recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { actorLabel } from "@/lib/dojo-access";
import { getPortalView } from "@/lib/dojo-portal";
import { requireDojoWrite, type PortalResult } from "@/lib/dojo-portal-guard";
import { describeTeamProblem, reconcileTeamCount, repOwnsTeam, teamCountOptions, unresolvedTeamDivisions, type TeamPlan } from "@/lib/dojo-teams";
import { applyAssignment, assignmentProblem, positionsFor, type LineupFighter } from "@/lib/lineups";
import { suggestTeamName } from "@/lib/team-name";
import type { Division, Dojo, Team } from "@/types";

/**
 * The things a dojo rep may change.
 *
 * Deliberately narrow. They confirm the roster, raise a flag, place their own
 * people on their own dojo's teams, and give a co-lead access. They cannot edit
 * somebody's registration, change a division, or withdraw anyone — those affect
 * money and eligibility, and they belong to the registrant or an organizer. Nor
 * can they touch a team the organizers built across clubs.
 *
 * **Every write is recorded against the person who made it**, which is the
 * reason the access model changed at all. Both guards come from
 * `dojo-portal-guard.ts`; nothing here takes a dojo id from its caller.
 */

export async function confirmRoster(
  note: unknown
): Promise<PortalResult<{ confirmedAt: string; confirmedBy: string; confirmedByName: string }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;
  const now = new Date().toISOString();

  /**
   * The gate, and an organizer chose it over a warning knowing the cost:
   * *"do not allow them to confirm without having stated what they want to do."*
   *
   * Asked here rather than trusted from the screen, for the reason every write
   * in this file re-derives its dojo: a Server Function is a public POST
   * endpoint, so a button that hides itself is a suggestion and not a rule.
   * `getPortalView` computes the same plans through the same `planTeamDivision`,
   * so what a rep reads and what this refuses cannot drift apart.
   */
  const view = await getPortalView();
  if (!view.ok) return view;
  const unresolved = unresolvedTeamDivisions(view.value.teamPlans);
  if (unresolved.length) {
    return {
      ok: false,
      // Names the division and what is wrong with it. A refusal that says only
      // "something does not add up" is a rep emailing the organizers, which is
      // the outcome this gate exists to prevent rather than to cause.
      error: unresolved.map(describeTeamProblem).join(" "),
    };
  }

  try {
    await tournamentRef(year).collection("dojos").doc(dojoId).set(
      {
        rosterConfirmedAt: now,
        // A name and an address, because the app knows both. This said "dojo
        // rep" while the credential was a link several people shared: the
        // access model changed what could be known, not merely what was
        // written down.
        rosterConfirmedBy: email,
        rosterConfirmedByName: contactName,
        updatedAt: now,
      },
      { merge: true }
    );
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  /**
   * Turn the declared counts into teams the draw can actually find.
   *
   * Added 2026-08-24, and it closes a gap rather than adding a feature: the gate
   * had been collecting "how many teams" and nothing created one, so a dojo
   * could answer, confirm, and leave the bracket with nothing to draw. Bracket
   * generation reads the `teams` collection, never `Dojo.teamCounts`.
   *
   * **After the confirmation is written, and never blocking it.** A rep pressing
   * Confirm is telling the organizers their roster is right; a team document
   * that could not be created is the organizers' problem to fix and must not
   * throw that away. Failures are swallowed and reported in the audit note.
   */
  const created = await makeDeclaredTeams(year, dojoId, view.value.teamPlans);

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "roster.confirmed",
    target: `dojos/${dojoId}`,
    note: [
      `${actorLabel(contactName, email)} confirmed the roster.`,
      created,
      typeof note === "string" && note.trim() ? note.trim().slice(0, 400) : "",
    ]
      .filter(Boolean)
      .join(" "),
  });

  return { ok: true, value: { confirmedAt: now, confirmedBy: email, confirmedByName: contactName } };
}
/**
 * "We are entering 2 teams in Men's Teams."
 *
 * The only thing a dojo tells the organizers about its own teams. A count,
 * never a membership, and the names (`AKC A`, `AKC B`) are derived from it.
 *
 * Refuses a count the arithmetic does not allow, rather than storing it and
 * letting the plan come back `stale` on the next read. The screen only offers
 * the legal numbers, so reaching this is either a stale tab or a forged POST —
 * both of which want the same answer.
 */
export async function setTeamCount(
  divisionId: unknown,
  count: unknown
): Promise<PortalResult<{ divisionId: string; count: number }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;

  if (typeof divisionId !== "string" || !divisionId.trim()) {
    return { ok: false, error: "That is not a division." };
  }
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > 50) {
    return { ok: false, error: "That is not a number of teams." };
  }

  const view = await getPortalView();
  if (!view.ok) return view;

  const plan = view.value.teamPlans.find((p) => p.divisionId === divisionId);
  if (!plan) {
    return { ok: false, error: "Nobody from your dojo entered that team division." };
  }

  const allowed = teamCountOptions(plan);
  if (!allowed.includes(count)) {
    return {
      ok: false,
      error: allowed.length
        ? `${plan.divisionName} can be ${allowed.join(" or ")} teams, not ${count}.`
        : describeTeamProblem(plan),
    };
  }

  const now = new Date().toISOString();
  try {
    // A dotted path, so one division's answer never rewrites another's. The
    // whole-map write that `mail-pause` used had exactly the opposite bug and it
    // is the same class: a merge write and a nested map do not mean what they
    // look like they mean.
    await tournamentRef(year)
      .collection("dojos")
      .doc(dojoId)
      .set({ teamCounts: { [divisionId]: count }, updatedAt: now }, { merge: true });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "roster.team-count",
    target: `dojos/${dojoId}`,
    note: `${actorLabel(contactName, email)} is entering ${count} ${
      count === 1 ? "team" : "teams"
    } in ${plan.divisionName}.`,
  });

  return { ok: true, value: { divisionId, count } };
}

/**
 * A rep sets their own team's fighting order.
 *
 * **The same field the court table writes**, `TeamMember.position`, through the
 * same pure rules in `lib/lineups.ts`. Two actors, one record, and last write
 * wins — which is the intended arrangement rather than a race: the rep fills it
 * in beforehand if they want to, and the court table corrects it off the paper
 * on the day. The planner is a head start, never an authority.
 *
 * This existed as a promise before it existed as a control. The planner page
 * told reps that filling it in *"means less to write out at lunch"* while the
 * panel could only build team membership, so the sentence was not true. Found
 * 2026-08-24 by checking the plan's own cross-reference against the code.
 *
 * `repOwnsTeam` still decides. A composite team the organizers assembled across
 * clubs is not a rep's to order, for the same reason they cannot change who is
 * on it — they can see only their own half of it.
 */
export async function setDojoTeamOrder(
  teamId: unknown,
  assignments: unknown
): Promise<PortalResult<{ teamId: string; named: number }>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  const { dojoId, year, email, contactName } = guard.value;

  if (typeof teamId !== "string" || !teamId.trim()) {
    return { ok: false, error: "That is not a team." };
  }
  if (typeof assignments !== "object" || assignments === null || Array.isArray(assignments)) {
    return { ok: false, error: "That is not a lineup." };
  }
  const wanted = assignments as Record<string, string | undefined>;

  const root = tournamentRef(year);
  const [teamSnap, view] = await Promise.all([
    root.collection("teams").doc(teamId).get(),
    getPortalView(),
  ]);
  if (!teamSnap.exists) return { ok: false, error: "That team no longer exists." };
  if (!view.ok) return view;

  const team = { id: teamSnap.id, ...teamSnap.data() } as Team;
  if (!repOwnsTeam(team, dojoId)) {
    return {
      ok: false,
      error: `${team.name} was built with another dojo, so its order is the organizers' to set.`,
    };
  }

  const divisionSnap = await root.collection("divisions").doc(team.divisionId).get();
  if (!divisionSnap.exists) return { ok: false, error: "That division no longer exists." };
  const division = { id: divisionSnap.id, ...divisionSnap.data() } as Division;

  /**
   * Names come from this dojo's own entrants, never from a fresh read of every
   * registration. A rep may only ever see their own club's people, and a
   * lineup control is not the place to start making an exception.
   */
  const byId = new Map(view.value.entrants.map((e) => [e.registrationId, e]));
  const roster: LineupFighter[] = (team.members ?? []).map((member) => ({
    registrationId: member.registrationId,
    name: byId.get(member.registrationId)?.name ?? "(not on your roster)",
    ...(member.position ? { position: member.position } : {}),
  }));

  const problem = assignmentProblem({ division, roster, assignments: wanted });
  if (problem) return { ok: false, error: problem };

  const now = new Date().toISOString();
  try {
    await root
      .collection("teams")
      .doc(team.id)
      .set({ members: applyAssignment(roster, wanted), updatedAt: now }, { merge: true });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const named = Object.values(wanted).filter(Boolean).length;
  await recordAudit(year, {
    actor: email,
    actorKind: "dojo",
    action: "team.order",
    target: `teams/${team.id}`,
    note: named
      ? `${actorLabel(contactName, email)} set ${named} of ${positionsFor(division).length} positions for ${team.name}.`
      : `${actorLabel(contactName, email)} cleared the order for ${team.name}.`,
  });

  return { ok: true, value: { teamId: team.id, named } };
}

/**
 * Create, and tidy, one dojo's team documents to match what it declared.
 *
 * Returns a sentence for the audit note, or "" when nothing moved — which is the
 * common case on a re-confirmation and should not add a line to the log.
 *
 * Only this dojo's own teams are touched. `repOwnsTeam` decides, so a composite
 * team the organizers assembled across clubs is never counted against a dojo's
 * declaration and never deleted by one.
 */
async function makeDeclaredTeams(
  year: string,
  dojoId: string,
  plans: readonly TeamPlan[]
): Promise<string> {
  const root = tournamentRef(year);
  const said: string[] = [];

  try {
    const dojo = (await root.collection("dojos").doc(dojoId).get()).data() as Dojo | undefined;
    const abbrev = dojo?.abbrev || dojo?.name || dojoId;

    for (const plan of plans) {
      if (!plan.resolved || plan.teams == null) continue;

      const snap = await root
        .collection("teams")
        .where("divisionId", "==", plan.divisionId)
        .get();
      const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Team);
      const ours = all.filter((t) => repOwnsTeam(t, dojoId));

      const move = reconcileTeamCount({
        want: plan.teams,
        existing: ours.map((t) => ({ id: t.id, memberCount: (t.members ?? []).length })),
      });

      for (const id of move.deleteIds) {
        await root.collection("teams").doc(id).delete();
      }

      // Named against every team in the division, not just this dojo's, so two
      // clubs never end up with the same letter.
      const taken = all
        .filter((t) => !move.deleteIds.includes(t.id))
        .map((t) => t.name)
        .filter(Boolean);

      for (let i = 0; i < move.create; i += 1) {
        const name = suggestTeamName([abbrev], taken);
        taken.push(name);
        const now = new Date().toISOString();
        await root.collection("teams").add({
          year,
          divisionId: plan.divisionId,
          name,
          dojoIds: [],
          members: [],
          isOpenTeam: false,
          ownerDojoId: dojoId,
          // Told apart from a rep's own planner team on purpose: one was asked
          // for and one follows from a number.
          createdBy: "roster-confirmation",
          createdAt: now,
          updatedAt: now,
        });
      }

      const parts: string[] = [];
      if (move.create) parts.push(`created ${move.create}`);
      if (move.deleteIds.length) parts.push(`removed ${move.deleteIds.length} empty`);
      if (move.keptWithMembers.length) {
        // Reported rather than removed. An organizer seeing more teams than the
        // dojo declared should find out here why they are still there.
        parts.push(
          `${move.keptWithMembers.length} above the declared ${plan.teams} kept because people are on them`
        );
      }
      if (parts.length) said.push(`${plan.divisionName}: ${parts.join(", ")}.`);
    }
  } catch (err) {
    return `Teams could not be reconciled: ${err instanceof Error ? err.message : String(err)}`;
  }

  return said.join(" ");
}
