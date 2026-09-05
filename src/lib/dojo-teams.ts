import { isYouthDivision, teamCap, youthTeamBand, type AgeBounded } from "@/lib/divisions";
import { normalizeTeamName } from "@/lib/team-name";
import type { Division } from "@/types";

/**
 * Which teams a dojo rep may build, and what they may call them.
 *
 * **Pure**, like `dojo-access.ts` and for the same reason: these are the rules
 * that decide what a rep can do to a team, so they have to be checkable without
 * a browser or a database (`scripts/verify-dojo-teams.mjs`). The Firestore half
 * is `dojo-portal-writes.ts`; keep this file free of it.
 *
 * **A rep can make a team, not only fill one.** Before that, a rep could put
 * somebody on a team an organizer had already made but could not *make* one,
 * so a club whose teams nobody had drawn yet had a dropdown with nothing in
 * it.
 *
 * Three rules land differently here than a first reading of them suggests, and
 * each is a decision rather than an omission:
 *
 *   - **No drag-and-drop, and therefore no "fallback".** That document's own
 *     reasoning is that HTML5 drag events do not fire on touch screens, so
 *     dragging is the fast path and never the only one. The portal is read on
 *     phones almost exclusively, `/admin/teams` reached the same conclusion in
 * a fast path nobody on this surface can use is a second way
 *     for the two boards to disagree. The dropdown *is* the control.
 *   - **No swap on an occupied slot**, because there are no slots. A team here
 *     is a membership and not a fighting order — `TeamMember.position` is
 *     optional and nothing in this app sets it, since the order is decided on
 *     the day. There is nothing to swap into.
 *   - **Explicit parking already exists** as `"looking-for-open-team"`, which is
 * what the rep's dropdown has offered since Nobody is ever parked
 *     as a side effect of coming off a team.
 */

/** What deciding ownership needs from a team document. */
export interface OwnableTeam {
  /** Derived from membership by `lib/teams.ts` — never asked for. */
  dojoIds?: readonly string[];
  /** Who made it, for the case membership cannot answer. See `repOwnsTeam`. */
  ownerDojoId?: string;
}

/**
 * May this rep rename, delete or fill this team?
 *
 * Membership answers it whenever there is any: a team is a rep's iff every club
 * on it is theirs. That is the same question `setTeamChoice` has asked since
 * the answer has to stay the same one — a composite team is
 * assembled by an organizer out of the pooled open-team list across every dojo,
 * and a rep can see only their own half of it.
 *
 * **An empty team is the case membership cannot answer**, and it is not
 * hypothetical: creating one is the first thing this feature does. `dojoIds` is
 * `[]` for a team an organizer just added on `/admin/teams` and for one a rep
 * just added here, and treating "no clubs on it" as "belongs to whoever is
 * asking" would hand every rep a delete button on the organizers' empty teams.
 * So a rep-made team records `ownerDojoId` at creation, and that is what carries
 * it until somebody stands on it.
 */
export function repOwnsTeam(team: OwnableTeam, dojoId: string): boolean {
  if (!dojoId) return false;
  const dojoIds = team.dojoIds ?? [];
  if (dojoIds.length) return dojoIds.every((id) => id === dojoId);
  return team.ownerDojoId === dojoId;
}

/** A name longer than this is not a team name, it is a note in the wrong box. */
export const MAX_TEAM_NAME = 60;

/**
 * Why this team cannot be called that, or null when it can.
 *
 * `existing` is every other name in the same division — including other clubs'.
 * Uniqueness is per division rather than per dojo because the bracket sheet is
 * per division: two `Mixed A`s from two clubs are indistinguishable at a court
 * table, and the reason `suggestTeamName` takes the same list.
 */
export function teamNameProblem(value: unknown, existing: readonly string[]): string | null {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return "Give the team a name.";
  if (name.length > MAX_TEAM_NAME) return `Team names are ${MAX_TEAM_NAME} characters or fewer.`;

  const taken = new Set(existing.map(normalizeTeamName));
  if (taken.has(normalizeTeamName(name))) {
    return `${name} is already the name of another team in this division.`;
  }
  return null;
}

/**
 * What a full team says, in the same words wherever it is said.
 *
 * `setTeamChoice`, creating a team and drawing them all say this, so a rep who
 * meets the cap twice meets the same sentence. The number itself is never
 * written down here — it comes from `teamCap`, the one statement of the rule
 * that `/admin/teams` also reads.
 */
export function fullTeamMessage(teamName: string, division: Division): string {
  const cap = teamCap(division);
  return `${teamName} is full — ${cap} is the limit for ${
    youthTeamBand(division) ? "a youth team" : "an adult team"
  }.`;
}

/**
 * Why a rep may not start another team in this division, or null when they may.
 *
 * One empty team at a time. Not a policy about how many teams a club may field —
 * it may field as many as it has people for — but about the only way this screen
 * can be misused by accident: a button that mints a document every time it is
 * pressed, on a phone, on venue wifi, where a tap that seems not to have worked
 * gets tapped again. An empty team already on screen is the one to fill.
 */
export function newTeamProblem(
  teams: readonly { name: string; memberCount: number }[]
): string | null {
  const empty = teams.find((t) => t.memberCount === 0);
  return empty
    ? `${empty.name} has nobody on it yet — put somebody on it, or rename it, before starting another.`
    : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// How many teams a dojo is entering
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The smallest team that may be entered.
 *
 * An organizer's own numbers: *"min is 2ppl for youth and 3 ppl for
 * adult"*. A cap has always existed (`teamCap`); a floor never did, so a dojo
 * with two adults in a team division could enter a team of two and nobody would
 * say anything until the day.
 *
 * This is about what a dojo may **enter**, and it is not the short-team
 * handicap. `SpecialRule.short-team-handicap` decides how an undersized team
 * *scores* once it is in — one year let an undersized youth team's spare fight
 * Chuken twice for a two-point penalty — and the two rules are independent.
 */
export const ADULT_TEAM_MIN = 3;
export const YOUTH_TEAM_MIN = 2;

export function teamMin(division: Pick<Division, "teamSize"> & AgeBounded): number {
  const floor = isYouthDivision(division) ? YOUTH_TEAM_MIN : ADULT_TEAM_MIN;
  // An organizer who sets `teamSize` to 2 on `/admin/divisions` has said what a
  // team is in that division, and a floor above the ceiling would refuse every
  // possible answer. The cap wins.
  return Math.min(floor, teamCap(division));
}

/**
 * How many teams `people` can be divided into, given a cap and a floor.
 *
 * The arithmetic a rep needs, and stating it as a *range* is what makes the
 * screen simple. Most of the time the range holds one number and there is
 * nothing to ask:
 *
 * | adults wanting a dojo team | teams | why |
 * |---|---|---|
 * | 4  | 1 | one short team, allowed at 4 ≥ 3 |
 * | 5  | 1 | full |
 * | 7  | 2 | 4+3 — a 5 and a 2 is not a team and a 2 |
 * | 2  | — | below the floor; nothing to enter |
 * | 9  | 2 or 3 | 5+4, or 3+3+3 — **the rep has to say** |
 * | 10 | 2 | an exact multiple of the cap; full teams |
 * | 30 | 6 | likewise, and nobody with thirty wants ten threes |
 *
 * So the question is only asked when it is a real question. A dojo of five
 * never sees it; Bayside Kenyukai with nine in one division does.
 */
export interface TeamRange {
  /** Fewest teams that could hold them: every team as full as the cap allows. */
  fewest: number;
  /** Most teams they could fill: every team as small as the floor allows. */
  most: number;
  /** False when they are below the floor and cannot field a team at all. */
  feasible: boolean;
  /** True when `fewest === most` — one answer, so nothing to ask. */
  determined: boolean;
}

export function teamRange(people: number, cap: number, min: number): TeamRange {
  if (people <= 0) {
    return { fewest: 0, most: 0, feasible: true, determined: true };
  }

  /**
   * An exact multiple of the cap is not a question — the organizer, 2026-08-23:
   *
   * > when teams are a multiple of 5 for adults or 3 for youth — no need to ask,
   * > just confirm the set number of teams (eg 30 ppl is 6 teams)
   *
   * Without this the arithmetic is technically right and practically absurd:
   * thirty adults spans six teams to ten, so a club that plainly wants six fives
   * was asked to choose between five answers, four of which nobody would pick.
   * Ten was asked "2 or 3"; fifteen, "3, 4 or 5".
   *
   * **It removes a choice as well as a question**, and that is the trade to be
   * aware of: a club with thirty who genuinely wanted 5,5,5,5,4,3,3 can no
   * longer say so here. Agreed knowing that — full teams are what a multiple of
   * the cap means — and the fix if it ever comes up is an organizer editing the
   * count, not a prompt every large club has to dismiss.
   */
  if (people % cap === 0) {
    const exact = people / cap;
    return { fewest: exact, most: exact, feasible: true, determined: true };
  }

  const fewest = Math.ceil(people / cap);
  const most = Math.floor(people / min);
  // `most < fewest` is the below-the-floor case: two adults need one team to
  // hold them and cannot fill one.
  const feasible = most >= fewest;
  return { fewest, most, feasible, determined: feasible && fewest === most };
}

/**
 * One team division, and whether this dojo has said enough about it.
 *
 * `resolved: false` is what blocks confirming — see `unresolvedTeamDivisions`.
 * The organizer chose a hard block over a warning knowing the cost: *"do not
 * allow them to confirm without having stated what they want to do."* An
 * ambiguous roster reaching the draw costs somebody an evening in March, and
 * the rep is the only person who can resolve it.
 *
 * Which makes the shape of `TeamPlan` load-bearing rather than cosmetic. Every
 * unresolved plan carries what is wrong **and the numbers to fix it**, so the
 * screen can always offer a way out. A block a rep cannot clear is worse than
 * the ambiguity it was protecting against.
 */
export interface TeamPlan {
  divisionId: string;
  divisionName: string;
  cap: number;
  min: number;
  /** Entered this team division, whatever they want to do about it. */
  entered: number;
  /** Of those, the ones marked as wanting one of this dojo's own teams. */
  onDojoTeams: number;
  /** Of those, the ones the organizers should place with other clubs. */
  lookingForOpen: number;
  /** Of those, already standing on a composite. Outside the arithmetic entirely. */
  onSharedTeam?: number;
  range: TeamRange;
  /** What the dojo said, when the range left a choice. */
  declared?: number;
  /** How many teams this actually comes to, once it is settled. */
  teams?: number;
  resolved: boolean;
  problem?: TeamPlanProblem;
}

export type TeamPlanProblem =
  /** Below the floor: they cannot make a team out of this many. */
  | { kind: "too-few"; people: number; min: number; short: number }
  /** The range holds more than one answer and nobody has picked one. */
  | { kind: "undecided"; fewest: number; most: number }
  /** They picked one, and then the numbers moved under it. */
  | { kind: "stale"; declared: number; fewest: number; most: number };

export function planTeamDivision(input: {
  divisionId: string;
  divisionName: string;
  cap: number;
  min: number;
  entered: number;
  onDojoTeams: number;
  lookingForOpen: number;
  onSharedTeam?: number;
  declared?: number;
}): TeamPlan {
  const { cap, min, onDojoTeams, declared } = input;
  const range = teamRange(onDojoTeams, cap, min);
  const base = { ...input, range };

  if (onDojoTeams === 0) {
    // Nobody wants a dojo team here. Settled, whether or not anybody is on the
    // open list — that is the organizers' problem and not a question for the rep.
    return { ...base, teams: 0, resolved: true };
  }

  if (!range.feasible) {
    return {
      ...base,
      resolved: false,
      problem: {
        kind: "too-few",
        people: onDojoTeams,
        min,
        short: min - onDojoTeams,
      },
    };
  }

  if (range.determined) {
    // One answer, so a stored one is redundant rather than authoritative —
    // deliberately ignored, so a `declared` left over from when the numbers
    // were different cannot contradict arithmetic that now has only one result.
    return { ...base, teams: range.fewest, resolved: true };
  }

  if (declared == null) {
    return {
      ...base,
      resolved: false,
      problem: { kind: "undecided", fewest: range.fewest, most: range.most },
    };
  }

  if (declared < range.fewest || declared > range.most) {
    // Somebody answered "3 teams" and then two people moved to the open list.
    // Told apart from never having answered because the sentence is different:
    // one asks, the other says the answer stopped working.
    return {
      ...base,
      resolved: false,
      problem: { kind: "stale", declared, fewest: range.fewest, most: range.most },
    };
  }

  return { ...base, teams: declared, resolved: true };
}

/** The ones standing between a rep and the Confirm button. */
export function unresolvedTeamDivisions(plans: readonly TeamPlan[]): TeamPlan[] {
  return plans.filter((p) => !p.resolved);
}

/**
 * Three or four people from one club on the open list are nearly a team.
 *
 * Request from the organizer, and it is presentation rather than a new record:
 *
 * > when there's 3 or 4 ppl from a dojo looking for an open team, reframe to ask
 * > would you like us to find people to join them so they can be a 5 person
 * > mixed team sort of vibe
 *
 * The organizers already pool `looking-for-open-team` across every dojo. This
 * only makes the near-miss visible to the one person who can confirm it is what
 * they meant — and it is *not* a problem, so it never blocks confirming.
 *
 * Below the floor it says nothing: one person on the open list is an ordinary
 * open-team entry and asking about them would be noise.
 */
export function nearlyATeam(plan: TeamPlan): { short: number } | null {
  const { lookingForOpen, min, cap } = plan;
  if (lookingForOpen < min || lookingForOpen >= cap) return null;
  return { short: cap - lookingForOpen };
}

/**
 * What is wrong with a division, in the words the rep reads.
 *
 * Single-sourced because two things say it: the panel on the roster, and
 * `confirmRoster`'s refusal if somebody posts past the disabled button. A
 * screen and a server describing the same fault differently is how a rep ends
 * up believing they fixed something.
 *
 * Written for somebody who uses this twice a year. It names the division, says
 * the number and the rule in the same breath, and ends with what to do — never
 * "invalid team configuration", which is true and useless.
 */
export function describeTeamProblem(plan: TeamPlan): string {
  const sentence = teamProblemSentence(plan);
  return sentence ? `${plan.divisionName}: ${sentence}` : "";
}

/**
 * The same fault **without** the division's name in front of it.
 *
 * Two callers and only one of them has a heading to sit under. The panel prints
 * the division as a heading and then the sentence, so `describeTeamProblem`
 * there reads "Teams: Teams: 9 people…" — which is how it read the first time
 * this was on screen. The confirm summary and the server's refusal have no
 * heading and need the name, so both shapes exist and neither is assembled at
 * the call site.
 */
export function teamProblemSentence(plan: TeamPlan): string {
  switch (plan.problem?.kind) {
    case "too-few": {
      const { people, min } = plan.problem;
      return (
        `You have ${people} ${people === 1 ? "person" : "people"} on your own ` +
        `${people === 1 ? "team" : "teams"}, and a team needs at least ${min}. Either put ` +
        `${people === 1 ? "them" : "them"} on the open-team list so the organizers can place ` +
        `${people === 1 ? "them" : "them"} with another club, or put ${min - people} more of ` +
        `your people on your team.`
      );
    }
    case "undecided": {
      const { fewest, most } = plan.problem;
      return (
        `${plan.onDojoTeams} people on your own teams could be ${listCounts(
          fewest,
          most
        )} teams. Tell us how many you are entering.`
      );
    }
    case "stale": {
      const { declared, fewest, most } = plan.problem;
      return (
        `You said ${declared} teams, but ${plan.onDojoTeams} people can only be ` +
        `${listCounts(fewest, most)}. Tell us how many you are entering.`
      );
    }
    default:
      return "";
  }
}

/** "2 or 3", "2, 3 or 4" — the answers a rep may choose between. */
function listCounts(fewest: number, most: number): string {
  const all = [];
  for (let n = fewest; n <= most; n += 1) all.push(n);
  if (all.length <= 1) return String(all[0] ?? 0);
  return `${all.slice(0, -1).join(", ")} or ${all[all.length - 1]}`;
}

/** The numbers a rep may pick between, for the buttons that resolve it. */
export function teamCountOptions(plan: TeamPlan): number[] {
  if (!plan.range.feasible) return [];
  const out = [];
  for (let n = plan.range.fewest; n <= plan.range.most; n += 1) out.push(n);
  return out;
}

/**
 * Bringing a dojo's team documents in line with the number it declared.
 *
 * Added 2026-08-24. The confirm gate had been collecting an answer and doing
 * nothing with it: a dojo said "3 teams", the number unlocked their Confirm
 * button, and no team document existed for the draw to find. The plan claimed
 * *"the bracket is drawn from these counts"*, which was never true — bracket
 * generation reads the `teams` collection, so teams have to exist.
 *
 * **On confirming, not on declaring.** An organizer's own correction, and it is
 * the better trigger: a count typed and retyped while a rep works out what they
 * want should not each time create and destroy records on the organizers' side.
 * Confirming is the moment the roster is settled.
 *
 * The rule is deliberately timid in one direction and not the other:
 *
 *   - **Short → create.** Empty teams, ready to be drawn and filled later.
 *   - **Over → delete only the empty ones.** A team somebody has been placed on
 *     is never removed by a confirmation. A rep who over-created and then moved
 *     people to the open list leaves a spare, and an organizer is told rather
 *     than having a roster silently deleted underneath them.
 *
 * Reconciling to a number rather than adding is what makes confirming twice
 * safe, which matters because re-confirming is exactly what the Changes view
 * tells a rep to do.
 */
export interface TeamReconcile {
  /** How many empty teams to add. */
  create: number;
  /** Empty teams to remove, because the dojo now enters fewer. */
  deleteIds: string[];
  /**
   * Teams above the declared count that were kept because somebody is on them.
   *
   * Not an error and not silent: it goes in the audit note, so an organizer
   * looking at a division with one more team than the dojo declared can see why.
   */
  keptWithMembers: string[];
}

export function reconcileTeamCount(input: {
  /** What the plan settled on — `TeamPlan.teams`. */
  want: number;
  /** This dojo's own teams in that division. Shared teams must not be passed. */
  existing: readonly { id: string; memberCount: number }[];
}): TeamReconcile {
  const { want, existing } = input;

  if (existing.length <= want) {
    return { create: want - existing.length, deleteIds: [], keptWithMembers: [] };
  }

  // Over. Empty ones go first, and only as far as the number requires.
  const empty = existing.filter((t) => t.memberCount === 0);
  const filled = existing.filter((t) => t.memberCount > 0);
  const surplus = existing.length - want;

  const deleteIds = empty.slice(0, surplus).map((t) => t.id);
  const stillOver = surplus - deleteIds.length;

  return {
    create: 0,
    deleteIds,
    // Whatever is still above the count after the empties went. Reported, never
    // removed: a confirmation is not a licence to delete somebody's team.
    keptWithMembers: stillOver > 0 ? filled.slice(0, stillOver).map((t) => t.id) : [],
  };
}
