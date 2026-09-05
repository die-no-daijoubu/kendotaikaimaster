"use client";

import * as React from "react";
import { Loader2, Plus, Trash2, Users, Wand2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ADULT_TEAM_LETTER_NOTE } from "@/lib/divisions";
import type { PortalEntrant, PortalTeam, PortalTeamDivision } from "@/lib/dojo-portal";
import { positionsFor } from "@/lib/lineups";
import { cn } from "@/lib/utils";

import {
  createTeamAction,
  deleteTeamAction,
  drawTeamsAction,
  renameTeamAction,
  setDojoTeamOrderAction,
} from "./actions";
import { needsTeam, type RosterState } from "./roster-state";

/**
 * Where a rep builds their own dojo's teams.
 *
 * Until this existed a rep could say *who* needed placing and could put somebody
 * on a team an organizer had already made, but a club whose teams nobody had
 * drawn yet had a dropdown with nothing in it. This is the missing half: start a
 * team, name it, draw them all, throw one away.
 *
 * **It is one screen with the roster table, not a second one.** Both read the
 * same `useRosterState`, so a person placed here stops counting as needing a
 * team up there in the same tick, and a team made here is in the row dropdowns
 * before anything reloads. A separate team-builder page would have been a second
 * model of the same facts, and the two would have disagreed within a week.
 *
 * The controls are dropdowns and buttons, with **no drag-and-drop**. That is a
 * decision and `lib/dojo-teams.ts` carries the reasoning: this surface is read
 * on phones, HTML5 drag events do not fire on touch, and `/admin/teams` reached
 * the same conclusion.
 *
 * What a rep still cannot do here is the whole point of where the line sits:
 * they cannot touch a team with another club on it, cannot move somebody else's
 * entrant, and cannot pool across dojos. Composite teams stay the organizers' to
 * assemble out of the open-team list, which is what "Needs placing on an open
 * team" feeds.
 */
export function TeamsPanel({
  entrants,
  divisions,
  state,
}: {
  entrants: PortalEntrant[];
  divisions: PortalTeamDivision[];
  state: RosterState;
}) {
  if (!divisions.length) return null;

  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 font-semibold tracking-tight">
          <Users className="size-4" />
          Your teams
        </h2>
        <p className="text-sm text-muted-foreground">
          Build your own dojo&apos;s teams here. Mark anyone who{" "}
          <span className="font-medium">needs placing on an open team</span> and we will do our best
          to find them a team.
        </p>
        {/*, in the same words the table uses. Said where team names
            are chosen, which is now two places on one screen. */}
        <p className="text-xs text-muted-foreground">{ADULT_TEAM_LETTER_NOTE}</p>
      </div>

      {divisions.map((division) => (
        <DivisionTeams
          key={division.id}
          division={division}
          entrants={entrants.filter((e) => e.teamDivisionId === division.id)}
          state={state}
        />
      ))}
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function DivisionTeams({
  division,
  entrants,
  state,
}: {
  division: PortalTeamDivision;
  entrants: PortalEntrant[];
  state: RosterState;
}) {
  const [busy, setBusy] = React.useState<"create" | "draw" | null>(null);

  const teams = state.teams.filter((t) => t.divisionId === division.id);
  const unplaced = entrants.filter((e) => needsTeam(e, state.choices));

  /**
   * Whether another team can be started at all.
   *
   * A club with one youth left could press "Add a team" and get an empty team it
   * could never legally fill — the organizer: *"they shouldn't be able to create
   * a team when there's not enough ppl to create another team."* The floor is
   * the same `teamMin` the confirm gate uses, so the two cannot disagree about
   * what a team is.
   *
   * Said rather than merely disabled. A greyed-out button with no reason is the
   * failure this portal has already made twice today.
   */
  const min = division.min;
  const enoughForAnother = unplaced.length >= min;

  async function create() {
    setBusy("create");
    try {
      // No name is sent: `suggestTeamName` on the server produces "AKC A" and
      // then "AKC B" from every name already in the division, including other
      // clubs'. A rep who wants their own name types it into the card.
      const result = await createTeamAction(division.id, null);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      state.addTeams([
        {
          id: result.value.id,
          name: result.value.name,
          divisionId: division.id,
          divisionName: division.name,
          youthBand: division.youthBand,
          memberCount: 0,
          cap: division.cap,
          shared: false,
          editable: true,
        },
      ]);
      toast.success(`${result.value.name} started.`);
    } finally {
      setBusy(null);
    }
  }

  async function draw() {
    setBusy("draw");
    try {
      const result = await drawTeamsAction(division.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { created, placed, leftover } = result.value;
      const nameById = new Map(created.map((t) => [t.id, t.name]));
      state.addTeams(
        created.map<PortalTeam>((t) => ({
          id: t.id,
          name: t.name,
          divisionId: division.id,
          divisionName: division.name,
          youthBand: division.youthBand,
          memberCount: t.memberIds.length,
          cap: division.cap,
          shared: false,
          editable: true,
        }))
      );
      state.placeOnTeams(
        created.flatMap((t) =>
          t.memberIds.map((registrationId) => ({
            registrationId,
            teamId: t.id,
            teamName: nameById.get(t.id)!,
          }))
        )
      );
      toast.success(
        `${created.length} team${created.length === 1 ? "" : "s"} drawn, ${placed} placed${
          leftover > 0 ? ` — ${leftover} still need a team` : ""
        }.`
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">
            {division.name}
            {division.youthBand && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {division.youthBand} · teams of {division.cap}
              </span>
            )}
          </h3>
          <p className="text-xs text-muted-foreground">
            {division.entered} entered · {teams.length} team{teams.length === 1 ? "" : "s"} ·{" "}
            {unplaced.length} without one
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Only offered when it could actually produce a team. The refusal on
              the server says the same thing in words if it is pressed anyway. */}
          {unplaced.length >= division.cap && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={() => void draw()}
              title={`Make complete teams of ${division.cap} from the people who do not have one`}
            >
              {busy === "draw" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Wand2 className="size-3.5" />
              )}
              Draw teams
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null || !enoughForAnother}
            title={
              enoughForAnother
                ? undefined
                : `A team needs at least ${min}. You have ${unplaced.length} not on one yet.`
            }
            onClick={() => void create()}
          >
            {busy === "create" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Plus className="size-3.5" />
            )}
            Add a team
          </Button>
        </div>
      </div>

      {/*
        Everybody in this division who is not on a team — the pool.
        
        The organizer, after taking somebody off a team: *"iono where they went
        so I can't drag/drop them in, or be able to see who all I'm supposed to
        be adding in."* The dropdowns worked, but they are per-team and per-row:
        nothing on the page answered "who is left". A club of sixteen has that
        question constantly and the answer was only reachable by reading every
        dropdown.
        
        Named, and each name says its own grade — the thing a rep balances teams
        on, and the thing they cannot get from a list of names alone.
      */}
      {unplaced.length > 0 && (
        <div className="rounded-lg border border-dashed bg-muted/20 p-3">
          <p className="text-xs font-medium">
            Not on a team yet
            <span className="ml-1.5 font-normal text-muted-foreground">
              {unplaced.length} {unplaced.length === 1 ? "person" : "people"}
              {!enoughForAnother && teams.length > 0 && (
                <> · not enough for another team, which needs {min}</>
              )}
            </span>
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-1">
            {unplaced.map((person) => (
              <li
                key={person.registrationId}
                className="rounded bg-background px-1.5 py-0.5 text-xs"
              >
                {person.name}
                <span className="ml-1 text-muted-foreground">{person.rank}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {teams.length === 0 ? (
        <p className="rounded border border-dashed p-4 text-center text-xs text-muted-foreground">
          No teams yet.{" "}
          {unplaced.length >= division.cap
            ? `Press “Draw teams” to make teams of ${division.cap} from your ${unplaced.length} entrants, or add one and fill it yourself.`
            : `Press “Add a team” and put people on it. A team holds ${division.cap}.`}
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {teams.map((team) => (
            <TeamCard
              key={team.id}
              team={team}
              unplaced={unplaced}
              state={state}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function TeamCard({
  team,
  unplaced,
  state,
}: {
  team: PortalTeam;
  unplaced: PortalEntrant[];
  state: RosterState;
}) {
  /**
   * What is in the box, and the server name it was typed against — one piece of
   * state, not two.
   *
   * The obvious shape is `useState(team.name)` plus an effect resetting it when
   * the prop moves, and the lint refuses it for a good reason (see
   * `docs/TRAPS.md`:
   * the door form learned the same thing). Holding the basis alongside the value
   * means a rename that lands, or one made in another tab, simply wins — the box
   * follows the server without a render to say so.
   */
  const [edit, setEdit] = React.useState({ base: team.name, value: team.name });
  const name = edit.base === team.name ? edit.value : team.name;
  const setName = (value: string) => setEdit({ base: team.name, value });
  const [busy, setBusy] = React.useState(false);

  const count = state.counts[team.id] ?? team.memberCount;
  const members = state.membersOf(team.id);
  const full = count >= team.cap;

  async function rename() {
    const next = name.trim();
    if (!next || next === team.name) {
      setName(team.name);
      return;
    }
    setBusy(true);
    try {
      const result = await renameTeamAction(team.id, next);
      if (!result.ok) {
        setName(team.name);
        toast.error(result.error);
        return;
      }
      state.renameTeam(team.id, result.value.name);
      toast.success(`Renamed to ${result.value.name}.`);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const result = await deleteTeamAction(team.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      state.removeTeam(team.id);
      toast.success(`${team.name} deleted.`);
    } finally {
      setBusy(false);
    }
  }

  if (!team.editable) {
    // A composite team, shown so a rep can see where their person is rather than
    // find them missing. No controls at all — the other half of it is not
    // theirs, and is not even named here.
    return (
      <li className="space-y-1 rounded-lg border bg-muted/30 p-2.5">
        <p className="text-sm font-medium">
          {team.name}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {count}/{team.cap} · the organizers&apos;
          </span>
        </p>
        <MemberList members={members} state={state} disabled />
        <p className="text-xs text-muted-foreground">
          Built with another dojo. Ask the organizers to change who is on it.
        </p>
      </li>
    );
  }

  return (
    <li
      className={cn(
        "space-y-2 rounded-lg border p-2.5",
        // Under cap, coloured — a rep with four teams should see the gap without
        // counting. does the same on `/admin/teams`.
        !full && "border-accent/60 bg-accent/5"
      )}
    >
      <div className="flex items-center gap-1.5">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void rename()}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setName(team.name);
          }}
          aria-label={`Name of ${team.name}`}
          disabled={busy}
          className="h-8 text-sm"
        />
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => void remove()}
          // Deleting a team with people on it is refused by the server, so the
          // button says so before it is pressed rather than after.
          disabled={busy || count > 0}
          aria-label={`Delete ${team.name}`}
          title={count > 0 ? "Move everybody off this team first" : `Delete ${team.name}`}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        {count}/{team.cap}
        {team.youthBand && ` · ${team.youthBand}`}
        {/* Named rather than flagged as an error: undersized teams run
            under a per-division handicap rule. */}
        {!full && count > 0 && " · short, which the handicap rule allows"}
      </p>

      <MemberList members={members} state={state} disabled={busy} />

      {/* The head start a court table picks up at lunch. */}
      <TeamOrder team={team} members={members} />

      <AddSomeone team={team} unplaced={unplaced} state={state} full={full} />
    </li>
  );
}

/**
 * Who is on the team, each with a way off it.
 *
 * Coming off a team sets them back to "our dojo is entering a team", never to
 * parked — parking is always explicit, and here it matters more than it does
 * on the admin board: "needs an open team" is a request to the organizers, and
 * generating one as a side effect of tidying up would have them building a
 * team nobody asked for.
 */
/**
 * The fighting order for one of this dojo's own teams.
 *
 * **This is what makes the planner's promise true.** The page tells a rep that
 * filling it in means less to write out at lunch, and at first that was not
 * so: the panel could build a team but not order it, so a court table still
 * typed every name from scratch. It writes the same `TeamMember.position` the
 * court table writes, through the same rules — the planner is a head start,
 * never an authority, and whoever touches it last on the day wins.
 *
 * Closed by default and marked optional, exactly like the court-table editor.
 * Nothing about a lineup is required anywhere, and a dojo that ignores this
 * loses nothing but the head start.
 */
function TeamOrder({
  team,
  members,
}: {
  team: PortalTeam;
  members: PortalEntrant[];
}) {
  const positions = positionsFor({ kind: "team", teamSize: team.cap as 3 | 5 });
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [assignments, setAssignments] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(
      members.filter((m) => m.position).map((m) => [m.position as string, m.registrationId])
    )
  );

  if (!positions.length || !members.length) return null;
  const named = Object.values(assignments).filter(Boolean).length;

  async function save() {
    setSaving(true);
    try {
      const result = await setDojoTeamOrderAction(team.id, assignments);
      if (result.ok) {
        toast.success(
          result.value.named
            ? `${team.name}: ${result.value.named} of ${positions.length} in order.`
            : `${team.name}: order cleared.`
        );
        setOpen(false);
      } else {
        toast.error(result.error);
      }
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-xs text-muted-foreground underline-offset-4 hover:underline"
      >
        {named ? `Order set — ${named} of ${positions.length}` : "Set the fighting order"}
        <span className="ml-1 text-muted-foreground/70">· optional</span>
      </button>
    );
  }

  return (
    <div className="space-y-1.5 rounded-md border bg-background p-2">
      {positions.map((position) => (
        <div key={position} className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-xs text-muted-foreground">{position}</span>
          <select
            value={assignments[position] ?? ""}
            onChange={(e) =>
              setAssignments((current) => ({ ...current, [position]: e.target.value }))
            }
            aria-label={`${position} for ${team.name}`}
            className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">—</option>
            {members.map((member) => (
              <option key={member.registrationId} value={member.registrationId}>
                {member.name}
              </option>
            ))}
          </select>
        </div>
      ))}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="sm" onClick={save} disabled={saving}>
          {saving && <Loader2 className="size-3.5 animate-spin" />}
          Save order
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
          Cancel
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setAssignments({})}
          disabled={saving || !named}
          className="text-muted-foreground"
        >
          Clear
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        You can change this on the day up until team orders are submitted. We do not use these prior.
      </p>
    </div>
  );
}

function MemberList({
  members,
  state,
  disabled,
}: {
  members: PortalEntrant[];
  state: RosterState;
  disabled?: boolean;
}) {
  if (!members.length) {
    return <p className="text-xs text-muted-foreground">Nobody on it yet.</p>;
  }

  return (
    <ul className="flex flex-wrap gap-1">
      {members.map((member) => (
        <li
          key={member.registrationId}
          className="flex items-center gap-1 rounded bg-muted/60 py-0.5 pr-0.5 pl-1.5 text-xs"
        >
          <span>{member.name}</span>
          {!disabled && (
            <button
              type="button"
              onClick={() => void state.choose(member, "own-dojo")}
              aria-label={`Take ${member.name} off this team`}
              className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The dropdown on every target — the fallback, which on this surface is the
 * control itself.
 *
 * It offers only people who have no team yet. Moving somebody *between* two of
 * the club's own teams is the row dropdown's job in the table above, which
 * already lists every team; duplicating that here would be a second way to do
 * the same thing with different rules about what is offered.
 */
function AddSomeone({
  team,
  unplaced,
  state,
  full,
}: {
  team: PortalTeam;
  unplaced: PortalEntrant[];
  state: RosterState;
  full: boolean;
}) {
  if (full) {
    return <p className="text-xs text-muted-foreground">Full.</p>;
  }
  if (!unplaced.length) {
    return <p className="text-xs text-muted-foreground">Everybody in this division has a team.</p>;
  }

  return (
    <select
      value=""
      disabled={state.busy !== null}
      onChange={(e) => {
        const entrant = state.entrantById(e.target.value);
        if (entrant) void state.choose(entrant, `team:${team.id}`);
      }}
      aria-label={`Add somebody to ${team.name}`}
      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-60"
    >
      <option value="">Add somebody…</option>
      {unplaced.map((entrant) => (
        <option key={entrant.registrationId} value={entrant.registrationId}>
          {entrant.name} · {entrant.rank}
        </option>
      ))}
    </select>
  );
}
