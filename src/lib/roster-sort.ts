/**
 * The order a dojo's roster is read in.
 *
 * **Pure**, like `dojo-teams.ts` and for the same reason: an ordering is a
 * decision with a wrong answer, and this one has three wrong answers that all
 * look plausible on screen. `scripts/verify-roster.mjs` checks it without a
 * browser.
 *
 * The three traps, each of which the app had or would have had:
 *
 *   1. **Sorting by `name` sorts by given name.** `getPortalView` composes
 *      `"${firstName} ${lastName}"`, and the roster sorted on that string until
 *      2026-08-23 — so a rep looking for Watanabe scanned for W and found him
 *      filed under K. The organizer's report was simply *"for name, sort by last
 *      name"*. Surname is a stored field; it is never parsed back out of the
 *      composed string, which would guess wrong on exactly the names this
 *      tournament is full of.
 *   2. **Sorting rank as text puts 3 Kyu above 3 Dan**, and "Renshi 6 Dan"
 *      under R. `PortalEntrant.rank` is a display string; `rankValue` carries
 *      `RANK_VALUE` and is what this compares.
 *   3. **An unstable tie is a list that reshuffles itself.** Sorting by rank
 *      with eleven people at 3 Dan must not reorder them on every render, so
 *      every comparison falls through to surname and then to the registration
 *      id, which is unique.
 */

export type RosterSortKey = "name" | "rank" | "division" | "team";
export type SortDirection = "asc" | "desc";

export interface RosterSort {
  key: RosterSortKey;
  direction: SortDirection;
}

/**
 * Just enough of an entrant to order one.
 *
 * `compareByName` deliberately takes less than this — a past year's roster is
 * a list of names with no registration behind it, and surname order is the same
 * question there.
 */
export interface Sortable {
  registrationId: string;
  name: string;
  lastName?: string;
  firstName?: string;
  /** `RANK_VALUE`: 8 Dan is 8, 1 Kyu is -1, no rank is -8. */
  rankValue?: number;
  individualDivision?: string;
  /** Absent when they did not enter a team division — sorts last either way. */
  teamDivisionId?: string;
  teamPreference?: string;
}

/**
 * What each column means by "sorted", the first time it is clicked.
 *
 * Names read A→Z because that is what a list of names is for. **Rank opens
 * senior-first**, because a rep scanning ranks is looking for the sensei and
 * the high dan grades, not for the beginners — and a column that opens on "no
 * rank" looks broken even though it is sorted. Division is alphabetical; there
 * is no seniority among divisions to honour.
 */
export const DEFAULT_DIRECTION: Record<RosterSortKey, SortDirection> = {
  name: "asc",
  rank: "desc",
  // Teams open on the answer a rep has work to do about. "Needs a team" first,
  // then their own teams, then the people not in teams at all — reading down
  // from most to least actionable rather than alphabetically, which would put
  // "Needs a team" in the middle and hide the point of sorting by it.
  team: "asc",
  division: "asc",
};

/**
 * The order the Team column sorts in — most actionable first.
 *
 * A person not in a team division at all sits under everybody, the same way an
 * absent rank and an absent division do: they are not in the sequence.
 */
const TEAM_ORDER: Record<string, number> = {
  "looking-for-open-team": 0,
  "own-dojo": 1,
  none: 2,
};

/**
 * Compare two names the way a person reading a list would.
 *
 * `sensitivity: "base"` so that Ōta and Ota land together rather than in
 * different halves of the alphabet. Romanised Japanese names are written both
 * ways by the people who own them — sometimes on the same form in different
 * years — and a roster that files them apart is a rep concluding somebody did
 * not register.
 */
function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
}

/**
 * Surname, then given name.
 *
 * Falls back to the composed `name` when `lastName` is missing rather than
 * guessing where to split — an entry with no surname is a data fault, and the
 * fault should sort somewhere sensible instead of throwing.
 */
export function compareByName(
  a: Pick<Sortable, "name" | "lastName" | "firstName">,
  b: Pick<Sortable, "name" | "lastName" | "firstName">
): number {
  const surnameA = a.lastName?.trim() || a.name;
  const surnameB = b.lastName?.trim() || b.name;
  return (
    compareText(surnameA, surnameB) ||
    compareText(a.firstName?.trim() || "", b.firstName?.trim() || "")
  );
}

/**
 * One comparison, direction applied, ties broken so the order never wanders.
 *
 * The tiebreak is deliberately *not* reversed along with the sort. Reversing a
 * rank sort should turn the ranks over, not scramble the names inside each
 * grade — so `desc` negates the chosen key and leaves surname ascending
 * underneath it, which is how every list of people anybody has ever read works.
 */
export function compareEntrants(a: Sortable, b: Sortable, sort: RosterSort): number {
  const flip = sort.direction === "desc" ? -1 : 1;
  let primary = 0;

  switch (sort.key) {
    case "name":
      primary = compareByName(a, b);
      break;
    case "rank": {
      const known = present(a.rankValue != null, b.rankValue != null);
      if (known !== 0) return known;
      primary = (a.rankValue ?? 0) - (b.rankValue ?? 0);
      break;
    }
    case "division": {
      const known = present(Boolean(a.individualDivision), Boolean(b.individualDivision));
      if (known !== 0) return known;
      primary = compareText(a.individualDivision ?? "", b.individualDivision ?? "");
      break;
    }
    case "team": {
      const known = present(Boolean(a.teamDivisionId), Boolean(b.teamDivisionId));
      if (known !== 0) return known;
      primary =
        (TEAM_ORDER[a.teamPreference ?? "none"] ?? 2) -
        (TEAM_ORDER[b.teamPreference ?? "none"] ?? 2);
      break;
    }
  }

  if (primary !== 0) return primary * flip;
  return compareByName(a, b) || compareText(a.registrationId, b.registrationId);
}

/**
 * Missing sorts last **in both directions** — returned before the flip, never
 * multiplied by it.
 *
 * This was wrong first time and `verify:roster` caught it. Giving "no rank" a
 * value below every real one (`-Infinity`) puts it last ascending and **first
 * descending** — so clicking Rank to bring the sensei to the top instead brought
 * everybody whose grade is unknown, which reads as the sort being broken.
 *
 * "Unknown" is not a seniority and a team-only entrant is not "before A". They
 * are not in the sequence at all, so they sit under it whichever way it runs.
 */
function present(a: boolean, b: boolean): number {
  if (a === b) return 0;
  return a ? -1 : 1;
}

/** The whole roster in one order. Never mutates what it was handed. */
export function sortEntrants<T extends Sortable>(entrants: readonly T[], sort: RosterSort): T[] {
  return [...entrants].sort((a, b) => compareEntrants(a, b, sort));
}

/**
 * Clicking a heading: the same column reverses, a new column starts at its own
 * default rather than inheriting the last one's direction.
 *
 * Inheriting is the small wrong behaviour that makes a table feel broken —
 * sorting rank senior-first and then clicking Name should give A→Z, not Z→A.
 */
export function nextSort(current: RosterSort, key: RosterSortKey): RosterSort {
  if (current.key !== key) return { key, direction: DEFAULT_DIRECTION[key] };
  return { key, direction: current.direction === "asc" ? "desc" : "asc" };
}
