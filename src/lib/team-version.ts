/**
 * Two organizers on the teams board at once.
 *
 * `saveTeams` writes the whole board — every team in every division it covers —
 * and deletes any it was not sent, because `teams.members[]` and
 * `registrations.teamId` have to move in one batch and a partial board cannot
 * say who came *off* a team. That is the right shape for the write and a
 * disaster for the second writer: last save wins, silently, across the whole
 * collection.
 *
 * The rest of the app already answers this — a match carries the `updatedAt` it
 * was opened at and refuses a save when the stored one has moved. The same
 * idea, one level up: the board carries the stamp of every team it was showing,
 * and a save is refused when that no longer describes what is stored. It
 * catches all three ways somebody else can move underneath you — a team added,
 * a team changed, a team deleted — where a single "newest timestamp" would miss
 * the deletion.
 *
 * Refusing rather than merging is deliberate. A merge would have to guess
 * whether two organizers who both moved Yuki meant the same thing, and getting
 * it wrong puts somebody in the wrong bracket, which nobody notices until the
 * day. Losing five minutes of dragging is the cheaper mistake.
 */

/** One team as the board saw it when it loaded. */
export interface TeamStamp {
  id: string;
  updatedAt: string;
}

/** Team ids, not names — `saveTeams` holds the names. */
export interface BoardDrift {
  added: string[];
  changed: string[];
  removed: string[];
}

/**
 * What has moved since the board was opened.
 *
 * `live` is only ever the teams the board *covers*. A team in a division that
 * is not on the board — an inactive one, or an individual division that used to
 * be a team division — is neither drift nor something this save should touch.
 */
export function boardDrift(
  openedWith: readonly TeamStamp[],
  live: readonly TeamStamp[]
): BoardDrift {
  const before = new Map(openedWith.map((t) => [t.id, t.updatedAt]));
  const now = new Map(live.map((t) => [t.id, t.updatedAt]));

  return {
    added: live.filter((t) => !before.has(t.id)).map((t) => t.id),
    // A team with no stamp on either side is old data, not a change. Comparing
    // "" to "" says so; comparing it to a real stamp is a genuine edit.
    changed: live.filter((t) => before.has(t.id) && before.get(t.id) !== t.updatedAt).map((t) => t.id),
    removed: openedWith.filter((t) => !now.has(t.id)).map((t) => t.id),
  };
}

export function hasDrifted(drift: BoardDrift): boolean {
  return Boolean(drift.added.length || drift.changed.length || drift.removed.length);
}

/**
 * What to tell the organizer.
 *
 * Names the teams, because "somebody else saved" without saying what leaves
 * them reloading and hunting. Says nothing was written, because the first
 * question after a refused save is always whether half of it landed.
 */
export function driftMessage(drift: BoardDrift, nameOf: (id: string) => string): string {
  const parts: string[] = [];
  if (drift.added.length) parts.push(`${list(drift.added.map(nameOf))} added`);
  if (drift.changed.length) parts.push(`${list(drift.changed.map(nameOf))} changed`);
  if (drift.removed.length) parts.push(`${list(drift.removed.map(nameOf))} deleted`);

  return (
    `Somebody else changed the teams while you had this board open — ${list(parts)}. ` +
    "Nothing here has been saved. Reload the page to pick up their work, then make your changes again."
  );
}

function list(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
