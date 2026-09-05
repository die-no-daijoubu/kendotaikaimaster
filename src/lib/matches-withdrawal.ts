import "server-only";

import { recordAudit } from "@/lib/audit";
import { getBracket, getMatches } from "@/lib/brackets-admin";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { fail, type MutationResult } from "@/lib/matches-core";
import { fillPlaceholders } from "@/lib/placeholders";
import { requireAdmin } from "@/lib/roles";
import { entrantWithdrawalSchema, problems } from "@/lib/schemas";
import { getAllDivisions } from "@/lib/tournament";
import type { Bracket, BracketEntrant, Division, IsoTimestamp, Match, SideId } from "@/types";

/**
 * The morning's dropouts, and taking the mark back off.
 *
 * One act reached from two places — the bracket screen, entrant by entrant, and
 * the registration desk, cascading over every division a cancelled entry sat
 * in. Both settle matches and both re-derive placeholders, which is why they
 * are here together rather than beside the two screens that call them.
 */

/**
 * Somebody who was drawn and did not turn up.
 *
 * **Here rather than in `brackets-admin.ts`**, even though the mark lands on a
 * bracket entrant, because what this mostly does is settle matches — and every
 * write that settles a match lives in one of the `matches-*` modules, next
 * to the placeholder derivation it has to re-run. Putting it with the draw
 * would also have made
 * `brackets-admin` and `placeholders` import each other.
 *
 * The rule this exists to keep is the one in `generateBracket`: a division with
 * a scored match is never silently regenerated, because by then the draw is the
 * record of who beat whom. A withdrawal at 8am is exactly the event that would
 * otherwise tempt somebody to redraw, so it has to be expressible *on* the
 * existing draw. Nothing here touches a seat, a seed or a match pairing.
 *
 * Recording the walkovers is a named consequence rather than a silent one: the
 * caller says whether to, and the screen says how many first. Only matches
 * where **the opponent is already known** can be settled — a bye'd entrant
 * whose second-round opponent is still "winner of 3" leaves that match alone,
 * because a walkover against a placeholder would advance a dash.
 */
export interface WithdrawalResult {
  entrantLabel: string;
  /** Matches settled as walkovers for the opponent. */
  walkovers: number;
  /** Unfought matches left alone because the opponent is not known yet. */
  pending: number;
  /** Matches they had already fought. Untouched — those results stand. */
  fought: number;
}

export async function withdrawEntrant(
  input: unknown
): Promise<MutationResult<WithdrawalResult>> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = entrantWithdrawalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const divisionSnap = await root.collection("divisions").doc(parsed.data.divisionId).get();
  if (!divisionSnap.exists) return fail("That division no longer exists.");
  const division = { id: divisionSnap.id, ...divisionSnap.data() } as Division;

  const bracket = await getBracket(year, parsed.data.divisionId);
  if (!bracket) return fail("That division has not been drawn yet.");

  const entrant = bracket.entrants.find((e) => e.id === parsed.data.entrantId);
  if (!entrant) return fail("That entrant is not in this bracket.");
  if (entrant.withdrawn) return fail(`${entrant.label} is already marked as withdrawn.`);

  const matches = await getMatches(year, division.id);
  const { walkovers, pending, fought } = classifyForWithdrawal(matches, entrant.id);

  const now = new Date().toISOString();
  const withdrawal = { reason: parsed.data.reason, byEmail: guard.session.email, at: now };

  try {
    const batch = root.firestore.batch();

    batch.set(
      root.collection("brackets").doc(division.id),
      { entrants: markWithdrawn(bracket, entrant.id, withdrawal) },
      { merge: true }
    );

    if (parsed.data.recordWalkovers) {
      for (const { match, side } of walkovers) {
        batch.set(
          root.collection("matches").doc(match.id),
          {
            forfeit: {
              side,
              reason: `Withdrawn — ${parsed.data.reason}`,
              byEmail: guard.session.email,
              at: now,
            },
            state: "completed",
            updatedAt: now,
            ...(match.startedAt ? {} : { startedAt: now }),
            ...(match.completedAt ? {} : { completedAt: now }),
          },
          { merge: true }
        );
      }
    }

    await batch.commit();

    // Whether or not walkovers were recorded: re-deriving is cheap and a draw
    // that just gained three results has a next round waiting on them.
    await fillPlaceholders(year, division, await getMatches(year, division.id));
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.entrant.withdrawn",
    target: `brackets/${division.id}`,
    note:
      `${division.name}: ${entrant.label} withdrawn — ${parsed.data.reason}. ` +
      (parsed.data.recordWalkovers
        ? `${walkovers.length} walkover(s) recorded`
        : "no walkovers recorded") +
      (pending ? `, ${pending} waiting on an opponent` : "") +
      (fought ? `, ${fought} already fought` : ""),
  });

  return {
    ok: true,
    value: {
      entrantLabel: entrant.label,
      walkovers: parsed.data.recordWalkovers ? walkovers.length : 0,
      pending: pending + (parsed.data.recordWalkovers ? 0 : walkovers.length),
      fought,
    },
  };
}

/**
 * Take the mark off — somebody turned up after all.
 *
 * **Recorded walkovers are deliberately left standing.** They are results, and
 * a result that quietly disappears because a flag was cleared is the thing
 * this whole model exists to prevent. The screen reports how many stand and
 * each one is undone individually with `clearMatchForfeit`, which is the same
 * shape as clearing an override and puts the correction in the log.
 */
export async function reinstateEntrant(
  divisionId: unknown,
  entrantId: unknown
): Promise<MutationResult<{ entrantLabel: string; walkoversStanding: number }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);
  if (typeof divisionId !== "string" || !divisionId.trim()) return fail("Missing division");
  if (typeof entrantId !== "string" || !entrantId.trim()) return fail("Missing entrant");

  const year = await getTournamentYear();
  const root = tournamentRef(year);

  const bracket = await getBracket(year, divisionId);
  if (!bracket) return fail("That division has not been drawn yet.");
  const entrant = bracket.entrants.find((e) => e.id === entrantId);
  if (!entrant) return fail("That entrant is not in this bracket.");
  if (!entrant.withdrawn) return fail(`${entrant.label} is not marked as withdrawn.`);

  const matches = await getMatches(year, divisionId);
  const standing = matches.filter(
    (m) =>
      m.forfeit &&
      (m.forfeit.side === "red" ? m.red.entrantId : m.white.entrantId) === entrantId
  ).length;

  try {
    await root
      .collection("brackets")
      .doc(divisionId)
      .set({ entrants: markWithdrawn(bracket, entrantId, undefined) }, { merge: true });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "bracket.entrant.reinstated",
    target: `brackets/${divisionId}`,
    note:
      `${entrant.label} reinstated` +
      (standing ? `, ${standing} recorded walkover(s) left standing` : ""),
  });

  return { ok: true, value: { entrantLabel: entrant.label, walkoversStanding: standing } };
}

// ─────────────────────────────────────────────────────────────────────────────
// The same act, reached from the registration desk
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What the desk's cascade did to one drawn division.
 *
 * Reported rather than assumed: the desk names the consequence before the
 * button is pressed and repeats it afterwards, which is the difference between
 * a cascade and a surprise.
 */
export interface CascadedSeat {
  divisionId: string;
  divisionName: string;
  entrantId: string;
  entrantLabel: string;
  /** Unfought matches settled for the opponent. */
  walkovers: number;
  /** Unfought matches left alone because the opponent is still a placeholder. */
  pending: number;
  /** Matches already fought. Untouched — those results stand. */
  fought: number;
}

/**
 * Withdrawing somebody from the tournament, reaching the brackets they are in.
 *
 * ** was closed by saying these were two facts** — a registration
 * being cancelled and a person not being in the hall — and only half of that
 * was right. The half that holds is that they are different *records*: a seat
 * marked at the court table on the morning is not a cancelled entry, and must
 * not become one. The half that does not is the direction this function runs
 * in. Dropping somebody from the tournament day is not an ambiguous signal, and
 * making an organizer remember a second screen is how a withdrawn competitor
 * reaches a bracket sheet.
 *
 * Three things it deliberately does not do:
 *
 *   - **A team seat is never touched.** In a team division the entrant is the
 *     team, not the person; withdrawing one member is why they come off the
 *     team's roster and the team fights a member short. Seats are matched on
 *     `registrationId` alone, so a team's seat cannot be reached from here.
 *   - **A seat already marked by hand is left exactly as it is.** The organizer
 *     who wrote "did not appear" at 8am said something this does not know, and
 *     overwriting their reason would erase it. It is reported as untouched.
 *   - **Matches whose opponent is still "winner of 3" are left alone**, the
 *     same rule `withdrawEntrant` follows: a walkover against a placeholder
 *     advances a dash.
 *
 * `source: "desk"` is what makes it reversible. Reinstating lifts exactly the
 * marks this made and never one an organizer set at the court table.
 */
export async function withdrawSeatsFromDesk(
  year: string,
  registrationId: string,
  divisionIds: string[],
  withdrawal: { reason: string; byEmail: string; at: IsoTimestamp }
): Promise<CascadedSeat[]> {
  const seats: CascadedSeat[] = [];
  if (!divisionIds.length) return seats;

  const root = tournamentRef(year);
  const divisions = await getAllDivisions(year);

  for (const divisionId of [...new Set(divisionIds)]) {
    const division = divisions.find((d) => d.id === divisionId);
    if (!division) continue;

    const bracket = await getBracket(year, divisionId);
    const entrant = bracket?.entrants.find((e) => e.registrationId === registrationId);
    if (!bracket || !entrant || entrant.withdrawn) continue;

    const matches = await getMatches(year, divisionId);
    const { walkovers, pending, fought } = classifyForWithdrawal(matches, entrant.id);

    const batch = root.firestore.batch();
    batch.set(
      root.collection("brackets").doc(divisionId),
      {
        entrants: markWithdrawn(bracket, entrant.id, {
          reason: withdrawal.reason,
          byEmail: withdrawal.byEmail,
          at: withdrawal.at,
          source: "desk",
        }),
      },
      { merge: true }
    );

    for (const { match, side } of walkovers) {
      batch.set(
        root.collection("matches").doc(match.id),
        {
          forfeit: {
            side,
            reason: `Withdrawn — ${withdrawal.reason}`,
            byEmail: withdrawal.byEmail,
            at: withdrawal.at,
          },
          state: "completed",
          updatedAt: withdrawal.at,
          ...(match.startedAt ? {} : { startedAt: withdrawal.at }),
          ...(match.completedAt ? {} : { completedAt: withdrawal.at }),
        },
        { merge: true }
      );
    }

    await batch.commit();
    await fillPlaceholders(year, division, await getMatches(year, divisionId));

    seats.push({
      divisionId,
      divisionName: division.name,
      entrantId: entrant.id,
      entrantLabel: entrant.label,
      walkovers: walkovers.length,
      pending,
      fought,
    });
  }

  return seats;
}

/**
 * Putting the seat back, when the entry comes back.
 *
 * **Only marks this app made from the desk.** A seat an organizer marked at the
 * court table stays marked: reinstating a registration says something about
 * paperwork, and the person is still not in the hall.
 *
 * **Recorded walkovers stand**, exactly as they do on `reinstateEntrant`. They
 * are results, and a result that quietly disappears because a flag was cleared
 * is the thing this whole model exists to prevent — the count comes back so the
 * screen can say so and each one is undone individually on Matches.
 */
export async function reinstateSeatsFromDesk(
  year: string,
  registrationId: string,
  divisionIds: string[]
): Promise<{ divisionName: string; entrantLabel: string; walkoversStanding: number }[]> {
  const lifted: { divisionName: string; entrantLabel: string; walkoversStanding: number }[] = [];
  if (!divisionIds.length) return lifted;

  const root = tournamentRef(year);
  const divisions = await getAllDivisions(year);

  for (const divisionId of [...new Set(divisionIds)]) {
    const division = divisions.find((d) => d.id === divisionId);
    if (!division) continue;

    const bracket = await getBracket(year, divisionId);
    const entrant = bracket?.entrants.find((e) => e.registrationId === registrationId);
    if (!bracket || !entrant?.withdrawn) continue;
    if (entrant.withdrawn.source !== "desk") continue;

    const matches = await getMatches(year, divisionId);
    const standing = matches.filter(
      (m) =>
        m.forfeit && (m.forfeit.side === "red" ? m.red.entrantId : m.white.entrantId) === entrant.id
    ).length;

    await root
      .collection("brackets")
      .doc(divisionId)
      .set({ entrants: markWithdrawn(bracket, entrant.id, undefined) }, { merge: true });

    lifted.push({
      divisionName: division.name,
      entrantLabel: entrant.label,
      walkoversStanding: standing,
    });
  }

  return lifted;
}

/** One line for an audit note or a toast, from what the cascade did. */
export function describeCascade(seats: CascadedSeat[]): string {
  if (!seats.length) return "";
  return seats
    .map(
      (s) =>
        `${s.divisionName}: seat marked withdrawn` +
        (s.walkovers ? `, ${s.walkovers} walkover(s) recorded` : "") +
        (s.pending ? `, ${s.pending} waiting on an opponent` : "") +
        (s.fought ? `, ${s.fought} already fought and left alone` : "") +
        "."
    )
    .join(" ");
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared by both routes in
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The entrant list with one seat's withdrawal set or removed.
 *
 * Rebuilt rather than patched in place because Firestore rejects `undefined`:
 * clearing the mark means writing the seat without the field, not writing the
 * field as nothing.
 */
function markWithdrawn(
  bracket: Bracket,
  entrantId: string,
  withdrawal: BracketEntrant["withdrawn"]
): BracketEntrant[] {
  return bracket.entrants.map((entrant) => {
    if (entrant.id !== entrantId) return entrant;
    const seat = Object.fromEntries(
      Object.entries(entrant).filter(([key]) => key !== "withdrawn")
    ) as BracketEntrant;
    return withdrawal ? { ...seat, withdrawn: withdrawal } : seat;
  });
}

/** Which of an entrant's matches can be settled, and which cannot. */
function classifyForWithdrawal(
  matches: Match[],
  entrantId: string
): { walkovers: { match: Match; side: SideId }[]; pending: number; fought: number } {
  const walkovers: { match: Match; side: SideId }[] = [];
  let pending = 0;
  let fought = 0;

  for (const match of matches) {
    const side: SideId | undefined =
      match.red.entrantId === entrantId
        ? "red"
        : match.white.entrantId === entrantId
          ? "white"
          : undefined;
    if (!side) continue;

    // A match they already fought is a record of something that happened. It
    // stands, whatever they did afterwards.
    if (match.state === "completed" || match.override || match.forfeit) {
      fought += 1;
      continue;
    }

    const opponent = side === "red" ? match.white : match.red;
    if (opponent.kind === "tbd" || !opponent.entrantId) {
      pending += 1;
      continue;
    }

    walkovers.push({ match, side });
  }

  return { walkovers, pending, fought };
}

// ─────────────────────────────────────────────────────────────────────────────
// Repair
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Re-derive every placeholder in the year.
 *
 * The manual repair button. Everything that changes a result already re-derives
 * its own division, so this should never be needed — but "should never be
 * needed" and a tournament running on four courts are not friends, and the cost
 * of having it is one screen and no state.
 */
export async function refreshPlaceholders(): Promise<MutationResult<{ updated: number }>> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const year = await getTournamentYear();
  const divisions = await getAllDivisions(year);

  let updated = 0;
  for (const division of divisions) {
    const matches = await getMatches(year, division.id);
    if (!matches.length) continue;
    updated += await fillPlaceholders(year, division, matches);
  }

  return { ok: true, value: { updated } };
}
