"use client";

import * as React from "react";
import { toast } from "sonner";

import type { PortalEntrant, PortalTeam } from "@/lib/dojo-portal";
import type { TeamPreference } from "@/types";

import { setTeamChoiceAction } from "./actions";

/**
 * Everything the roster screen holds in the browser, in one place.
 *
 * Two layouts render this — a table on a desktop and cards on a phone — and
 * the state is here rather than in either so they cannot drift into allowing
 * different things.
 *
 * **A team move changes more than the row it happened on**, which is the whole
 * reason this is not per-row state. Moving somebody onto `AKC A` changes that
 * team's 4/5, changes the "needs a team" count at the top, and changes whether
 * `AKC A` may be offered to the next person. The check-in board learned this
 * the hard way (see `docs/TRAPS.md`): a server component's numbers do not follow a
 * client component's writes, and the fix is to recompute everything derived
 * from a change rather than the one thing that was tapped.
 */

export interface EntrantChoice {
  preference: TeamPreference;
  teamId?: string;
  teamName?: string;
  /** Their team includes another club, so the choice is not theirs to make. */
  shared: boolean;
}

/** The `<select>` value for one entrant: a team, or a preference. */
export function choiceValue(choice: EntrantChoice): string {
  return choice.teamId ? `team:${choice.teamId}` : choice.preference;
}

export type Filter = "all" | "needs-team" | "flagged";

export interface RosterState {
  /**
   * The dojo's teams, held here rather than read from props.
   *
   * A rep can now make and delete them, and the row dropdowns have
   * to offer a team the moment it exists rather than after a reload — on venue
   * wifi a reload is the difference between the feature working and the feature
   * appearing not to have worked. The server returns what it wrote, so this is
   * the record rather than a hopeful copy of it.
   */
  teams: PortalTeam[];
  choices: Record<string, EntrantChoice>;
  /** Live member counts, so a full team stops being offered the moment it fills. */
  counts: Record<string, number>;
  busy: string | null;
  choose: (entrant: PortalEntrant, value: string) => Promise<void>;
  /** One of this dojo's entrants by id — what a control holding an id needs. */
  entrantById: (registrationId: string) => PortalEntrant | undefined;
  /**
   * This dojo's people on a team, read from `choices` rather than from the team.
   *
   * The team document's own `members` array is the authority server-side and is
   * deliberately not sent to the browser: everybody's `teamId` already says the
   * same thing, and one list that moves optimistically beats two that have to be
   * kept in step. Somebody on a composite team appears here too — their half of
   * it is theirs to see, the rest of it is not.
   */
  membersOf: (teamId: string) => PortalEntrant[];
  flagCounts: Record<string, number>;
  noteFlagRaised: (registrationId: string) => void;
  addTeams: (added: PortalTeam[]) => void;
  renameTeam: (teamId: string, name: string) => void;
  removeTeam: (teamId: string) => void;
  /** Fold a whole draw in: several people, two teams' counts, one gesture. */
  placeOnTeams: (placements: { registrationId: string; teamId: string; teamName: string }[]) => void;
}

export function useRosterState(entrants: PortalEntrant[], initialTeams: PortalTeam[]): RosterState {
  const [teams, setTeams] = React.useState<PortalTeam[]>(initialTeams);

  const [choices, setChoices] = React.useState<Record<string, EntrantChoice>>(() =>
    Object.fromEntries(
      entrants.map((e) => [
        e.registrationId,
        {
          preference: e.teamPreference,
          ...(e.teamId ? { teamId: e.teamId } : {}),
          ...(e.teamName ? { teamName: e.teamName } : {}),
          shared: e.teamShared,
        } satisfies EntrantChoice,
      ])
    )
  );

  const [counts, setCounts] = React.useState<Record<string, number>>(() =>
    Object.fromEntries(initialTeams.map((t) => [t.id, t.memberCount]))
  );

  const [flagCounts, setFlagCounts] = React.useState<Record<string, number>>(() =>
    Object.fromEntries(entrants.map((e) => [e.registrationId, e.openFlags.length]))
  );

  const [busy, setBusy] = React.useState<string | null>(null);

  async function choose(entrant: PortalEntrant, value: string) {
    const id = entrant.registrationId;
    const previous = choices[id];

    // Optimistic, including both teams' counts — a move is a departure and an
    // arrival, and showing only one of them makes a team look overfull.
    const nextTeamId = value.startsWith("team:") ? value.slice("team:".length) : undefined;
    const nextTeam = nextTeamId ? teams.find((t) => t.id === nextTeamId) : undefined;

    setChoices((current) => ({
      ...current,
      [id]: {
        preference: nextTeamId ? "own-dojo" : (value as TeamPreference),
        ...(nextTeamId ? { teamId: nextTeamId } : {}),
        ...(nextTeam ? { teamName: nextTeam.name } : {}),
        shared: false,
      },
    }));
    setCounts((current) => adjust(current, previous?.teamId, nextTeamId));
    setBusy(id);

    try {
      const result = await setTeamChoiceAction(id, value);
      if (!result.ok) {
        setChoices((current) => ({ ...current, [id]: previous }));
        setCounts((current) => adjust(current, nextTeamId, previous?.teamId));
        toast.error(result.error);
        return;
      }
      toast.success(
        result.value.teamName
          ? `${entrant.name} → ${result.value.teamName}.`
          : result.value.preference === "looking-for-open-team"
            ? `${entrant.name} added to the open-team list.`
            : "Updated."
      );
    } finally {
      setBusy(null);
    }
  }

  return {
    teams,
    choices,
    counts,
    busy,
    choose,
    entrantById: (registrationId: string) =>
      entrants.find((e) => e.registrationId === registrationId),
    membersOf: (teamId: string) =>
      entrants.filter((e) => choices[e.registrationId]?.teamId === teamId),
    flagCounts,
    noteFlagRaised: (registrationId: string) =>
      setFlagCounts((current) => ({
        ...current,
        [registrationId]: (current[registrationId] ?? 0) + 1,
      })),
    addTeams: (added: PortalTeam[]) => {
      setTeams((current) => [...current, ...added].sort(byDivisionThenName));
      setCounts((current) => ({
        ...current,
        ...Object.fromEntries(added.map((t) => [t.id, t.memberCount])),
      }));
    },
    renameTeam: (teamId: string, name: string) => {
      setTeams((current) =>
        current.map((t) => (t.id === teamId ? { ...t, name } : t)).sort(byDivisionThenName)
      );
      // The name is printed on the row of everybody standing on it, too.
      setChoices((current) =>
        Object.fromEntries(
          Object.entries(current).map(([id, choice]) =>
            choice.teamId === teamId ? [id, { ...choice, teamName: name }] : [id, choice]
          )
        )
      );
    },
    removeTeam: (teamId: string) => setTeams((current) => current.filter((t) => t.id !== teamId)),
    placeOnTeams: (placements) => {
      setChoices((current) => {
        const next = { ...current };
        for (const p of placements) {
          next[p.registrationId] = {
            preference: "own-dojo",
            teamId: p.teamId,
            teamName: p.teamName,
            shared: false,
          };
        }
        return next;
      });
      // No count adjustment: a draw arrives as `addTeams` with the team already
      // carrying its `memberCount`, and adding again here would show `10/5`.
    },
  };
}

/** The order `getPortalView` returns them in, kept when one is added locally. */
function byDivisionThenName(a: PortalTeam, b: PortalTeam): number {
  return a.divisionName.localeCompare(b.divisionName) || a.name.localeCompare(b.name);
}

function adjust(
  counts: Record<string, number>,
  leaving: string | undefined,
  joining: string | undefined
): Record<string, number> {
  if (leaving === joining) return counts;
  const next = { ...counts };
  if (leaving && next[leaving] != null) next[leaving] = Math.max(0, next[leaving] - 1);
  if (joining && next[joining] != null) next[joining] += 1;
  return next;
}

/** In a team division and nobody has placed them yet — what the filter counts. */
export function needsTeam(entrant: PortalEntrant, choices: Record<string, EntrantChoice>): boolean {
  if (!entrant.teamDivisionId) return false;
  return !choices[entrant.registrationId]?.teamId;
}

/**
 * Search across everything printed in the row.
 *
 * Names, rank, divisions and the team, because a rep looking for "the two kids
 * in Junior Youth" and a rep looking for "Oda" are both searching this screen
 * and neither should have to know which column they mean. Bayside Kenyukai is
 * thirty-four people.
 */
export function matchesSearch(
  entrant: PortalEntrant,
  choice: EntrantChoice | undefined,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    entrant.name,
    entrant.rank,
    entrant.age,
    entrant.individualDivision,
    entrant.teamDivision,
    choice?.teamName,
    ...entrant.dayLabels,
  ]
    .filter(Boolean)
    .some((field) => String(field).toLowerCase().includes(q));
}
