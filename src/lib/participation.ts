import { RANK_VALUE } from "@/types";
import { SHINPAN_FLOOR_RANK_VALUE } from "@/lib/shinpan";
import type { EventDay, ParticipationType, Rank, RegistrationStatus } from "@/types";

/**
 * Registered and present, but not competing.
 *
 * Pure, and the single home of one model decision with consequences on three
 * other screens. Read the long note on `ParticipationType` in `types/index.ts`
 * first — it states the decision; this states the arithmetic.
 *
 * The rule that matters most is that **`derivesShinpan` is the only place the
 * question "is this person a referee?" is answered.** The shinpan board, the
 * schedule's referee-availability check and the coverage count all have to give
 * the same answer, and before this they each re-implemented "rank at or above
 * the bar" — which was the same answer only for as long as the bar was the whole
 * story.
 */

export const PARTICIPATION_LABEL: Record<ParticipationType, string> = {
  competing: "Competing",
  "shinpan-only": "Shinpan only — not competing",
  "volunteer-only": "Volunteer only — not competing",
};

/** For the desk's picker, in the order an organizer reads them. */
export const PARTICIPATION_OPTIONS: readonly { value: ParticipationType; label: string }[] = [
  { value: "competing", label: PARTICIPATION_LABEL.competing },
  { value: "shinpan-only", label: PARTICIPATION_LABEL["shinpan-only"] },
  { value: "volunteer-only", label: PARTICIPATION_LABEL["volunteer-only"] },
];

/** Absent means competing. All 204 imported registrations are absent. */
export function participationOf(r: { participation?: ParticipationType }): ParticipationType {
  return r.participation ?? "competing";
}

export function isCompeting(r: { participation?: ParticipationType }): boolean {
  return participationOf(r) === "competing";
}

/**
 * The divisions this registration actually counts towards.
 *
 * Empty for anyone not competing. The ids are cleared when the desk writes a
 * non-competing participation, so this is belt-and-braces for a reader — but it
 * is the cheap kind: a division count that includes a referee is wrong on the
 * one screen used to decide whether the division runs at all.
 */
export function competingDivisionIds(r: {
  participation?: ParticipationType;
  individualDivisionId?: string;
  teamDivisionId?: string;
}): string[] {
  if (!isCompeting(r)) return [];
  return [r.individualDivisionId, r.teamDivisionId].filter((id): id is string => Boolean(id));
}

/** Their individual division, or nothing when they are not competing in one. */
export function competingIndividualDivisionId(r: {
  participation?: ParticipationType;
  individualDivisionId?: string;
}): string | undefined {
  return isCompeting(r) ? r.individualDivisionId : undefined;
}

/** Their team division, on the same terms. */
export function competingTeamDivisionId(r: {
  participation?: ParticipationType;
  teamDivisionId?: string;
}): string | undefined {
  return isCompeting(r) ? r.teamDivisionId : undefined;
}

/**
 * A registration is only "in" a division if it is still live.
 *
 * Cancelled and withdrawn entries keep their division id — the record of what
 * somebody signed up for is not rewritten when they drop out — but counting them
 * would overstate a division on the one screen used to decide whether it runs
 * at all.
 *
 * Defined here rather than in `lib/tournament.ts`, which re-exports it, because
 * that file is server-only and this list is needed by the pure predicates below
 * and by `npm run verify`.
 */
export const LIVE_REGISTRATION_STATUSES: readonly RegistrationStatus[] = [
  "draft",
  "awaiting-payment",
  "confirmed",
] as const;

export function isLive(status: RegistrationStatus | undefined): boolean {
  return LIVE_REGISTRATION_STATUSES.includes(status as RegistrationStatus);
}

export function rankValueOf(rank: Rank | undefined): number | null {
  if (!rank) return null;
  const value = RANK_VALUE[rank.grade];
  return typeof value === "number" ? value : null;
}

/**
 * Whether this registration is one of the hall's referees.
 *
 * Four rules, in this order, and the order is the decision:
 *
 *  1. A cancelled or withdrawn entry is nobody's referee.
 *  2. **The floor binds absolutely.** 2 Dan and below is not a judging grade —
 *     the organizers' rule — so nothing below `SHINPAN_FLOOR_RANK_VALUE`
 *     referees, whatever anybody has marked or configured.
 *  3. `volunteer-only` is not refereeing, however senior. This is a correction:
 *     a 7 Dan running the desk all day used to be counted as an available
 *     panel member by both the coverage check and the schedule.
 *  4. `shinpan-only` **is** refereeing, whatever the bar says. A named
 *     exception beats a bulk rule, the same way the fee waiver's guest list
 *     beats its grade threshold. Otherwise the bar decides.
 *
 * Rule 4 is what makes the mark meaningful for a 4 Dan when the bar has been
 * set at 5 Dan. Identity is still read from the registration — nothing here
 * creates a second record of a person, which is the bug the derived list
 * replaced.
 */
export function derivesShinpan(
  r: {
    status?: RegistrationStatus;
    rank?: Rank;
    participation?: ParticipationType;
  },
  minRankValue: number | null | undefined
): boolean {
  if (!isLive(r.status)) return false;

  const value = rankValueOf(r.rank);
  if (value == null || value < SHINPAN_FLOOR_RANK_VALUE) return false;

  const participation = participationOf(r);
  if (participation === "volunteer-only") return false;
  if (participation === "shinpan-only") return true;

  // No bar set means nobody has decided who referees yet, and guessing 4 Dan
  // would fill the screen with people nobody has asked. See `getShinpan`.
  if (minRankValue == null) return false;
  return value >= minRankValue;
}

/**
 * Whether somebody may be marked `shinpan-only` at all.
 *
 * Refused rather than warned, and refused with the alternative named. The floor
 * is a hard organizer rule, so a 1 Dan marked "shinpan only" is a record that
 * says something untrue about the hall — and the thing they almost certainly
 * are is `volunteer-only`.
 *
 * This is the one place eligibility does *not* fail open, and the difference is
 * real: fail-open exists so nobody is silently denied a division they are
 * entitled to enter, whereas this would silently put an unqualified referee on a
 * court.
 */
export function participationProblems(
  participation: ParticipationType,
  rank: Rank | undefined
): string[] {
  if (participation !== "shinpan-only") return [];
  const value = rankValueOf(rank);
  if (value != null && value >= SHINPAN_FLOOR_RANK_VALUE) return [];
  return [
    `Shinpan-only needs ${SHINPAN_FLOOR_RANK_VALUE} Dan or above — that is the judging floor, ` +
      `whatever the rank bar is set to. Use volunteer-only for somebody who is here to help.`,
  ];
}

/**
 * What a change of participation does to the rest of the entry.
 *
 * Divisions, team preference and team membership are **cleared** rather than
 * refused. Marking somebody shinpan-only is an instruction to take them out of
 * the draw, and making an organizer empty three fields first is a way of
 * leaving one of them behind. The clearing is visible: it comes back through
 * `describeChanges` as "Individual division: Men's 4 Dan+ → none", so it lands
 * in the audit entry and in the email the same as any other change.
 */
export function clearedByParticipation(participation: ParticipationType): {
  keepsDivisions: boolean;
  keepsTeam: boolean;
} {
  const competing = participation === "competing";
  return { keepsDivisions: competing, keepsTeam: competing };
}

// ─────────────────────────────────────────────────────────────────────────────
// Being in the hall on the day the divisions run
// ─────────────────────────────────────────────────────────────────────────────

/** The days competition happens on. Usually one; nothing here assumes it. */
export function competitionDayIds(days: readonly Pick<EventDay, "id" | "kind">[]): string[] {
  return days.filter((d) => d.kind === "tournament").map((d) => d.id);
}

/**
 * Whether this person is charged for being here on a day of this kind.
 *
 * **A seminar is attended; a tournament is entered.** Sunday's fee is an entry
 * fee, and somebody who is not competing is not entering — so a shinpan-only or
 * volunteer-only registration is charged for the seminar days and not for the
 * tournament day. Friday and Saturday cost the same whether you are training or
 * watching from the side, which is why they are not conditioned on anything.
 *
 * An organizer settled it, and the two non-competing types are priced
 * identically — in practice this prices 3–6 Dan referees and volunteers of any
 * grade, because 7 Dan and above are already guests of the tournament.
 *
 * It lives here rather than in `lib/pricing.ts` for the same reason
 * `derivesShinpan` does: it is the *one* answer to a question three screens ask,
 * and it is derived from `EventDay.kind` — the same fact `divisionHold` reads to
 * decide whether somebody is in the hall when the divisions run. One fact
 * deciding two things, rather than a second fact that can disagree with it.
 */
export function chargedForDay(
  participation: ParticipationType,
  dayKind: EventDay["kind"]
): boolean {
  return participation === "competing" || dayKind !== "tournament";
}

/**
 * Whether this entry still belongs in a division, and why not when it does not.
 *
 * **Two different facts, and the app used to run them together.** Somebody can
 * be *attending* without *competing* — a spectator who still eats lunch — and
 * that is what `participation` says. What this adds is the other direction:
 * somebody who is no longer in the hall on the day the divisions run is not in
 * a division either, however they are marked.
 *
 * That second rule is what the desk was missing. Dropping somebody from the
 * tournament day left them enrolled in their divisions, counted in the entrant
 * total, and — if the draw had happened — sitting in a bracket. It is not an
 * ambiguous signal and it should not have needed a second screen to finish.
 *
 * **It fails open when a year has no tournament day configured**, because the
 * alternative is a mis-set `kind` silently emptying every division in the year.
 * Both sample configurations mark Sunday `kind: "tournament"`.
 *
 * Clearing rather than refusing, for the same reason `clearedByParticipation`
 * clears: taking somebody off Sunday is an instruction to take them out of the
 * draw, and making an organizer empty three fields first is a way of leaving
 * one of them behind. The clearing comes back through `describeChanges` as
 * "Individual division: Women's Senior → none", so it lands in the audit entry
 * and in the email like any other change.
 */
export function divisionHold(input: {
  participation: ParticipationType;
  dayIds: readonly string[];
  days: readonly Pick<EventDay, "id" | "kind" | "label">[];
}): { keepsDivisions: boolean; keepsTeam: boolean; because: string | null } {
  const byParticipation = clearedByParticipation(input.participation);
  if (!byParticipation.keepsDivisions) {
    return {
      ...byParticipation,
      because: `${PARTICIPATION_LABEL[input.participation]} — not competing, so not in a division.`,
    };
  }

  const competitionDays = input.days.filter((d) => d.kind === "tournament");
  if (!competitionDays.length) return { ...byParticipation, because: null };

  const attending = new Set(input.dayIds);
  if (competitionDays.some((d) => attending.has(d.id))) {
    return { ...byParticipation, because: null };
  }

  const named = competitionDays.map((d) => d.label.split("—")[0].trim()).join(" or ");
  return {
    keepsDivisions: false,
    keepsTeam: false,
    because: `They are not attending ${named}, which is when the divisions run.`,
  };
}

/**
 * What an organizer should be told before they save this.
 *
 * Warnings, not refusals — they describe what the save is about to do
 * elsewhere, or what it cannot do and something else must. The two are
 * deliberately different sentences: "they come out of Women's Senior" is this
 * screen's own consequence, and "the bracket does not redraw" is not.
 */
export function participationWarnings(
  participation: ParticipationType,
  context: {
    drawnDivisionNames: string[];
    onTeamNamed?: string;
    /** From `divisionHold`, when something other than participation clears them. */
    leavingBecause?: string | null;
  }
): string[] {
  const leaving = participation !== "competing" || Boolean(context.leavingBecause);
  if (!leaving) return [];
  const out: string[] = [];

  if (context.leavingBecause && participation === "competing") {
    out.push(`${context.leavingBecause} They come out of their divisions when this is saved.`);
  }

  if (context.drawnDivisionNames.length) {
    out.push(
      `${context.drawnDivisionNames.join(" and ")} ${
        context.drawnDivisionNames.length === 1 ? "has" : "have"
      } already been drawn. Their seat is marked withdrawn there too, and unfought matches whose opponent is known are settled as walkovers.`
    );
  }
  if (context.onTeamNamed) {
    out.push(`They come off ${context.onTeamNamed}, which will be a member short.`);
  }

  return out;
}
