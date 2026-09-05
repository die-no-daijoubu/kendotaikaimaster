"use client";

import * as React from "react";
import { ChevronDown, ChevronRight, Plus, Search, Target, Trash2, Users, Wand2, X } from "lucide-react";
import { toast } from "sonner";

import { Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { proposeTeams, spareGroups, topUpCandidates } from "@/lib/team-fill";
import { suggestTeamName } from "@/lib/team-name";
import type { BoardDivision, BoardEntrant } from "@/lib/teams";

import { saveTeamsAction } from "./actions";

/**
 * Assembling teams.
 *
 * Membership only — there is no fighting order here, deliberately. Order is
 * decided on the day, and a board that asks for it in February produces a
 * printed sheet that is wrong by April.
 *
 * **The gesture this screen is built around is topping a short club up.** The
 * A full adult team division is thirty-two teams, six of which are a
 * club's three or four people filled out from elsewhere, plus one `Mixed A`
 * pooled from what was left. An earlier version of this board could only make
 * *complete* single-club teams, so those seven were entirely hand-assembled
 * from a dropdown per person — and the spare-players panel reported exactly the
 * information needed to make them while offering no way to act on it.
 *
 * So the panel has verbs now. A club's spare people become a team in one press;
 * that team is then the **target**, and every spare name in the panel is a
 * single click away from joining it. Naming follows the membership by itself
 * (`lib/team-name.ts`) until somebody types their own name, at which point it
 * stops for good.
 *
 * Clicking a name only ever adds to the chosen target, and there is no
 * drag-and-drop: on the dojo portal the dropdown fallback is the one reps
 * actually use, and an admin at a desk gets more from
 * click-target-then-click-people than from either.
 */

interface DraftTeam {
  /** Absent until saved. */
  id?: string;
  key: string;
  divisionId: string;
  name: string;
  memberIds: string[];
  /**
   * Named by the board, and still following its own membership.
   *
   * Four CLK people are `CLK A`; add one from FRK and the same team is
   * `CLK Mixed`, which is what an organizer called it. Renaming as the membership
   * changes is the only way that stays true without an organizer re-reading
   * every card. It is switched off permanently the moment somebody types in the
   * name box — `Eastern Combined` is knowledge the board does not have, and having
   * overwritten it once would be enough to stop anyone trusting the field.
   */
  auto: boolean;
}

/**
 * A key for a team that does not exist server-side yet.
 *
 * Not a module-level counter: mutating one from a component is a side effect
 * whose result depends on when React happens to re-render, and two boards open
 * in two tabs would mint the same keys.
 */
const newKey = () => `new-${crypto.randomUUID()}`;

export function TeamsBoard({ divisions }: { divisions: BoardDivision[] }) {
  const initial = React.useMemo(
    () =>
      divisions.flatMap((division) =>
        division.teams.map<DraftTeam>((team) => ({
          id: team.id,
          key: team.id,
          divisionId: division.id,
          name: team.name,
          memberIds: [...team.memberIds],
          // A saved name is settled — somebody looked at it and pressed Save.
          auto: false,
        }))
      ),
    [divisions]
  );

  const entrantById = React.useMemo(
    () => new Map(divisions.flatMap((d) => d.entrants).map((e) => [e.registrationId, e])),
    [divisions]
  );

  const draft = useDraft<DraftTeam[]>(
    initial,
    async (value) =>
      saveTeamsAction({
        teams: value.map((t) => ({
          ...(t.id ? { id: t.id } : {}),
          divisionId: t.divisionId,
          name: t.name.trim(),
          members: t.memberIds.map((registrationId) => ({ registrationId })),
        })),
        // What the board was showing when this page rendered. Read from the
        // props rather than from the draft, because the draft is what *we*
        // changed and this has to describe what everyone else had not.
        openedWith: divisions.flatMap((d) =>
          d.teams.map((t) => ({ id: t.id, updatedAt: t.updatedAt }))
        ),
      }),
    { successMessage: "Teams saved" }
  );

  /** The team spare players are being added to, if any. */
  const [targetKey, setTargetKey] = React.useState<string | null>(null);

  /**
   * Which team cards are open. Empty by default — adult team
   * letters do not matter, so the only reason to open one is to move people
   * into a mixed team, which `setTarget` below does automatically.
   */
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const toggleExpanded = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  /** Targeting a team is what you open it for, so do both in one click. */
  const setTarget = (key: string | null) => {
    setTargetKey(key);
    if (key) setExpanded((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
  };

  const divisionById = React.useMemo(() => new Map(divisions.map((d) => [d.id, d])), [divisions]);

  const placed = new Map<string, DraftTeam>();
  for (const team of draft.value) {
    for (const id of team.memberIds) placed.set(id, team);
  }

  /** Re-derive an auto-named team's name from who is on it now. */
  const relabel = React.useCallback(
    (rows: DraftTeam[], key: string): DraftTeam[] => {
      const team = rows.find((t) => t.key === key);
      if (!team?.auto) return rows;
      const name = suggestTeamName(
        team.memberIds.map((id) => entrantById.get(id)?.dojoAbbrev ?? ""),
        rows.filter((t) => t.divisionId === team.divisionId && t.key !== key).map((t) => t.name)
      );
      return name === team.name ? rows : rows.map((t) => (t.key === key ? { ...t, name } : t));
    },
    [entrantById]
  );

  const move = (registrationId: string, toKey: string | null) => {
    // The one place a member is ever added to a team, so it is the one place
    // the cap has to be checked — a click in the spare panel or
    // the empty-slot dropdown both end up here.
    if (toKey) {
      const to = draft.value.find((t) => t.key === toKey);
      const cap = to ? divisionById.get(to.divisionId)?.teamSize : undefined;
      if (to && cap != null && !to.memberIds.includes(registrationId) && to.memberIds.length >= cap) {
        toast.error(`${teamLabel(to)} is full — ${cap} is the limit.`);
        return;
      }
    }
    draft.set((current) => {
      const from = current.find((t) => t.memberIds.includes(registrationId));
      const moved = current.map((team) => {
        const without = team.memberIds.filter((id) => id !== registrationId);
        if (team.key !== toKey) return { ...team, memberIds: without };
        return { ...team, memberIds: [...without, registrationId] };
      });
      // Both ends of the move can change name: a team that loses its only
      // visiting player is its club's team again.
      let next = toKey ? relabel(moved, toKey) : moved;
      if (from && from.key !== toKey) next = relabel(next, from.key);
      return next;
    });
  };

  /**
   * Start a team, make it the target, and let the naming rule name it.
   *
   * Prepended rather than appended: the top-up panel that fills
   * a new team lives at the top of the section, and a card added at the
   * bottom meant a scroll down to see it and a scroll back up to fill it.
   */
  const startTeam = (divisionId: string, memberIds: string[]) => {
    const key = newKey();
    draft.set((current) =>
      relabel(
        [
          { key, divisionId, name: "", memberIds, auto: true },
          ...current.map((team) => ({
            ...team,
            memberIds: team.memberIds.filter((id) => !memberIds.includes(id)),
          })),
        ],
        key
      )
    );
    setTarget(key);
  };

  /**
   * Draw this division in one go.
   *
   * Appends rather than replaces: `proposeTeams` only ever looks at people
   * nobody has placed, so clicking it twice adds the teams the first click
   * could not make, and clicking it on a board somebody has already arranged
   * leaves that arrangement alone.
   */
  const fill = (division: BoardDivision) => {
    const current = draft.value.filter((t) => t.divisionId === division.id);
    const { teams } = proposeTeams({
      id: division.id,
      teamSize: division.teamSize,
      // The *draft* board, not the saved one — otherwise a team added a moment
      // ago is invisible and its members get drawn into a second team.
      teams: current.map((t) => ({ name: t.name, memberIds: t.memberIds })),
      entrants: division.entrants,
    });

    if (!teams.length) return;
    draft.set((rows) => [
      ...rows,
      ...teams.map<DraftTeam>((t) => ({
        key: newKey(),
        divisionId: t.divisionId,
        name: t.name,
        memberIds: t.memberIds,
        auto: true,
      })),
    ]);
  };

  return (
    <div className="space-y-8">
      <Problems problems={draft.problems} />

      {divisions.map((division) => (
        <DivisionBoard
          key={division.id}
          division={division}
          teams={draft.value.filter((t) => t.divisionId === division.id)}
          placed={placed}
          entrantById={entrantById}
          targetKey={targetKey}
          onTarget={setTarget}
          expanded={expanded}
          onToggleExpanded={toggleExpanded}
          onFill={() => fill(division)}
          onStartTeam={(memberIds) => startTeam(division.id, memberIds)}
          onMove={move}
          onRename={(key, name) =>
            draft.set((current) =>
              current.map((t) => (t.key === key ? { ...t, name, auto: false } : t))
            )
          }
          onDelete={(key) => {
            draft.set((current) => current.filter((t) => t.key !== key));
            setTargetKey((k) => (k === key ? null : k));
          }}
        />
      ))}

      <div className="sticky bottom-0 border-t bg-background/95 py-3 backdrop-blur">
        <SaveBar draft={draft} label="Save teams" />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function DivisionBoard({
  division,
  teams,
  placed,
  entrantById,
  targetKey,
  onTarget,
  expanded,
  onToggleExpanded,
  onFill,
  onStartTeam,
  onMove,
  onRename,
  onDelete,
}: {
  division: BoardDivision;
  teams: DraftTeam[];
  placed: Map<string, DraftTeam>;
  entrantById: Map<string, BoardEntrant>;
  targetKey: string | null;
  onTarget: (key: string | null) => void;
  expanded: Set<string>;
  onToggleExpanded: (key: string) => void;
  onFill: () => void;
  onStartTeam: (memberIds: string[]) => void;
  onMove: (registrationId: string, toKey: string | null) => void;
  onRename: (key: string, name: string) => void;
  onDelete: (key: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [askingOnly, setAskingOnly] = React.useState(false);

  const spare = spareGroups(division.entrants, new Set(placed.keys()));
  const unplaced = spare.reduce((n, g) => n + g.entrants.length, 0);
  const waiting = spare.reduce((n, g) => n + g.entrants.filter((e) => e.lookingForTeam).length, 0);

  const target = teams.find((t) => t.key === targetKey) ?? null;

  /**
   * Best top-up candidates first when a team is being filled, biggest club
   * first otherwise. The order *is* the recommendation — an organizer scanning
   * left to right should be reading the choices in the order they would make
   * them.
   */
  const ordered = target
    ? topUpCandidates(spare, {
        dojoAbbrevs: dojosOf(target, entrantById),
        need: division.teamSize - target.memberIds.length,
      })
    : spare;

  const needle = query.trim().toLowerCase();
  const visible = ordered
    .map((group) => ({
      group,
      entrants: group.entrants.filter(
        (e) =>
          (!askingOnly || e.lookingForTeam) &&
          (!needle ||
            e.name.toLowerCase().includes(needle) ||
            e.dojoAbbrev.toLowerCase().includes(needle))
      ),
    }))
    .filter((row) => row.entrants.length > 0);

  const canFieldAlone = spare.filter((g) => g.entrants.length >= division.teamSize).length;
  // The cap, not a soft limit. A full target stays selected
  // rather than snapping back to none, so pressing Done is still one click.
  const targetFull = target ? target.memberIds.length >= division.teamSize : false;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-semibold tracking-tight">{division.name}</h2>
          <p className="text-xs text-muted-foreground">
            Teams of {division.teamSize} · {division.entrants.length} entered ·{" "}
            {teams.length} team{teams.length === 1 ? "" : "s"} · {unplaced} unplaced
            {waiting > 0 && (
              <span className="text-foreground"> ({waiting} asking to be placed)</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={unplaced === 0}
            onClick={onFill}
            title="Every club's own full teams, then the short clubs topped up, then whatever is left pooled"
          >
            <Wand2 className="size-3.5" />
            Fill teams
          </Button>
          <Button variant="outline" size="sm" onClick={() => onStartTeam([])}>
            <Plus className="size-3.5" />
            Add a team
          </Button>
        </div>
      </div>

      {unplaced > 0 && (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto flex items-center gap-1.5 text-xs font-medium">
              <Users className="size-3.5" />
              {unplaced} spare, across {spare.length} dojo{spare.length === 1 ? "" : "s"}
              <span className="font-normal text-muted-foreground">
                {canFieldAlone === 0
                  ? `— nobody can field ${division.teamSize} alone, so these are the mixed teams`
                  : `— ${canFieldAlone} can still field ${division.teamSize} alone`}
              </span>
            </p>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={askingOnly}
                onChange={(e) => setAskingOnly(e.target.checked)}
              />
              Asking only
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name or dojo"
                aria-label={`Filter spare players in ${division.name}`}
                className="h-7 w-40 pl-7 text-xs"
              />
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            {target ? (
              <>
                {targetFull ? (
                  <>
                    <span className="font-medium text-foreground">{teamLabel(target)}</span> is
                    full ({target.memberIds.length}/{division.teamSize}).
                  </>
                ) : (
                  <>
                    Adding to <span className="font-medium text-foreground">{teamLabel(target)}</span>{" "}
                    ({target.memberIds.length}/{division.teamSize}) — click a name.
                  </>
                )}{" "}
                <button
                  type="button"
                  onClick={() => onTarget(null)}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Done
                </button>
              </>
            ) : (
              <>Press “New team” on a club’s row, or “Top up” on a team, to start placing people.</>
            )}
          </p>

          <ul className="space-y-1.5">
            {visible.map(({ group, entrants }) => (
              <li key={group.dojoAbbrev} className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 font-mono text-xs",
                    group.entrants.length >= division.teamSize
                      ? "bg-success/15 text-success"
                      : "bg-background text-muted-foreground"
                  )}
                >
                  {group.dojoAbbrev} {group.entrants.length}
                </span>

                {entrants.map((entrant) =>
                  target && !targetFull ? (
                    <button
                      key={entrant.registrationId}
                      type="button"
                      onClick={() => onMove(entrant.registrationId, target.key)}
                      className={cn(
                        "rounded border px-1.5 py-0.5 text-xs transition-colors",
                        "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                        "hover:bg-primary hover:text-primary-foreground",
                        entrant.lookingForTeam ? "border-accent bg-accent/30" : "border-input bg-background"
                      )}
                      title={
                        entrant.lookingForTeam
                          ? `${entrant.rank} · asked to be placed`
                          : entrant.rank
                      }
                    >
                      {entrant.name}
                    </button>
                  ) : (
                    <span
                      key={entrant.registrationId}
                      className={cn(
                        "rounded border border-transparent px-1.5 py-0.5 text-xs",
                        entrant.lookingForTeam ? "bg-accent/30" : "text-muted-foreground"
                      )}
                      title={
                        entrant.lookingForTeam
                          ? `${entrant.rank} · asked to be placed`
                          : entrant.rank
                      }
                    >
                      {entrant.name}
                    </span>
                  )
                )}

                {entrants.length >= 2 && (
                  <Button
                    variant="outline"
                    size="xs"
                    className="ml-auto"
                    onClick={() =>
                      onStartTeam(
                        entrants.slice(0, division.teamSize).map((e) => e.registrationId)
                      )
                    }
                  >
                    New team
                  </Button>
                )}
              </li>
            ))}
            {visible.length === 0 && (
              <li className="text-xs text-muted-foreground">Nobody matches that filter.</li>
            )}
          </ul>
        </div>
      )}

      {teams.length === 0 && unplaced === 0 && (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          Nobody has entered this division yet.
        </p>
      )}

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {teams.map((team) => (
          <TeamCard
            key={team.key}
            team={team}
            size={division.teamSize}
            members={
              team.memberIds.map((id) => entrantById.get(id)).filter(Boolean) as BoardEntrant[]
            }
            isTarget={team.key === targetKey}
            hasSpare={unplaced > 0}
            expanded={expanded.has(team.key)}
            onToggleExpanded={() => onToggleExpanded(team.key)}
            onTarget={() => onTarget(team.key === targetKey ? null : team.key)}
            onRename={(name) => onRename(team.key, name)}
            onRemoveMember={(id) => onMove(id, null)}
            onDelete={() => onDelete(team.key)}
          />
        ))}
      </div>
    </section>
  );
}

function TeamCard({
  team,
  size,
  members,
  isTarget,
  hasSpare,
  expanded,
  onToggleExpanded,
  onTarget,
  onRename,
  onRemoveMember,
  onDelete,
}: {
  team: DraftTeam;
  size: number;
  members: BoardEntrant[];
  isTarget: boolean;
  hasSpare: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onTarget: () => void;
  onRename: (name: string) => void;
  onRemoveMember: (registrationId: string) => void;
  onDelete: () => void;
}) {
  const dojos = [...new Set(members.map((m) => m.dojoAbbrev))];
  const short = members.length < size;
  const atCap = members.length >= size;

  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-2.5",
        // Colour the gap, not the good news — a full board of thirty-three
        // reads at a glance for the teams that still need people.
        short && "border-warn/50 bg-warn/5",
        isTarget && "border-primary bg-accent/20"
      )}
    >
      <div className="flex items-center gap-1.5">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={expanded ? "Collapse team" : "Expand team"}
          aria-expanded={expanded}
          onClick={onToggleExpanded}
        >
          {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </Button>
        <Input
          value={team.name}
          onChange={(e) => onRename(e.target.value)}
          placeholder="Team name"
          aria-label="Team name"
          className="h-7 text-sm"
          title={team.auto ? "Named from who is on it — type to set your own" : undefined}
        />
        <Button
          variant={isTarget ? "default" : "outline"}
          size="xs"
          onClick={onTarget}
          aria-pressed={isTarget}
          disabled={!hasSpare || (!isTarget && atCap)}
          title={
            atCap
              ? `${team.name.trim() || "This team"} is full — ${size} is the limit.`
              : hasSpare
                ? "Add spare players to this team"
                : "Nobody is spare in this division"
          }
        >
          <Target className="size-3" />
          {short ? "Top up" : "Add"}
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Delete team" onClick={onDelete}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        <span className={cn(short && "font-medium text-warn")}>
          {members.length}/{size}
        </span>
        {dojos.length > 1 && ` · ${dojos.join("/")}`}
        {/* Named rather than treated as an error. Undersized youth teams run
            teams under the short-team handicap, which is a per-division special
            rule an organizer switches on. */}
        {short && members.length > 0 && (
          <span className="text-warn"> · undersized, which the handicap rule allows</span>
        )}
        {members.length > size && <span className="text-destructive"> · over full</span>}
      </p>

      {expanded &&
        (members.length === 0 ? (
          <p className="rounded border border-dashed px-2 py-1.5 text-xs text-muted-foreground">
            Empty — press Top up, then click names above.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-1">
            {members.map((member) => (
              <li
                key={member.registrationId}
                className="flex items-center gap-1 rounded bg-muted/60 py-0.5 pr-0.5 pl-1.5 text-xs"
              >
                <span className="font-mono text-muted-foreground">{member.dojoAbbrev}</span>
                <span>{member.name}</span>
                <button
                  type="button"
                  onClick={() => onRemoveMember(member.registrationId)}
                  aria-label={`Remove ${member.name}`}
                  className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function dojosOf(team: DraftTeam, entrantById: Map<string, BoardEntrant>): string[] {
  return [
    ...new Set(
      team.memberIds.map((id) => entrantById.get(id)?.dojoAbbrev).filter(Boolean) as string[]
    ),
  ];
}

function teamLabel(team: DraftTeam): string {
  return team.name.trim() || "(unnamed)";
}
