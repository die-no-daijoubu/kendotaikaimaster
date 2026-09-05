"use client";

import * as React from "react";
import { AlertTriangle, ArrowRight, Loader2, Users } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Choice, Problems } from "@/components/admin/editor";
import { checkEligibility } from "@/lib/eligibility";
import { formatEligibility, reassignmentTargets } from "@/lib/divisions";
import { RANK_LABEL } from "@/types";
import type { Division } from "@/types";
import type { RosterEntrant, RosterTeam } from "@/lib/tournament";
import { loadRosterAction, reassignEntrantsAction } from "./actions";

/**
 * Moving competitors out of a division that is no longer running.
 *
 * This is the other half of refusing to delete a division somebody has
 * entered. Cancelling and merging are allowed at any point — they are
 * decisions about the division — but until this dialog has been through, there
 * are people entered in something that will not take place, and the only way
 * they would find out is by not appearing on a bracket sheet.
 *
 * Every row defaults to a sensible destination and can be overridden, because
 * the honest answer is per-person: a merge usually means "everybody goes to
 * the division we merged into", and a cancellation usually means an
 * organizer talking to each dojo rep.
 */

type Target = string | "none";

const NONE_OPTION = { value: "none" as const, label: "Leave unassigned — flag for follow-up" };

export function ReassignDialog({
  division,
  siblings,
  entrants,
  teams,
  open,
  onOpenChange,
}: {
  division: Division;
  siblings: Division[];
  /** Counts from the page, used before the roster has loaded. */
  entrants: number;
  teams: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [roster, setRoster] = React.useState<{
    entrants: RosterEntrant[];
    teams: RosterTeam[];
  } | null>(null);
  /**
   * An explicit state machine rather than a `loading` boolean.
   *
   * The boolean version re-entered the effect the instant it cleared, found no
   * roster, and asked again — so a failed load (an expired session, say)
   * hammered the server forever behind a spinner that never stopped. "Tried
   * and failed" has to be a state you can be in.
   */
  const [phase, setPhase] = React.useState<"loading" | "loaded" | "error">("loading");
  /**
   * Whether the request has been fired for this opening. A ref rather than
   * state because it is a latch, not something the UI renders — and setting
   * state synchronously in the effect just to record "started" is the thing
   * that caused the loop in the first place.
   */
  const started = React.useRef(false);
  const [problems, setProblems] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [assignments, setAssignments] = React.useState<Record<string, Target>>({});

  const targets = reassignmentTargets(siblings, division);

  /**
   * The merge target is the obvious default: an organizer who has just said
   * "this folds into that" should not then have to say it once per competitor.
   * A cancellation has no such answer, so those rows start unassigned.
   */
  const defaultTarget: Target =
    division.status === "merged" && division.mergedIntoId ? division.mergedIntoId : "none";

  React.useEffect(() => {
    if (!open || started.current) return;
    started.current = true;
    loadRosterAction(division.id)
      .then((result) => {
        if (!result.ok) {
          setProblems(result.problems);
          setPhase("error");
          return;
        }
        setRoster({ entrants: result.entrants, teams: result.teams });
        setAssignments(
          Object.fromEntries([
            ...result.entrants.map((e) => [`r:${e.registrationId}`, defaultTarget]),
            ...result.teams.map((t) => [`t:${t.id}`, defaultTarget]),
          ])
        );
        setPhase("loaded");
      })
      .catch((err: unknown) => {
        setProblems([err instanceof Error ? err.message : String(err)]);
        setPhase("error");
      });
  }, [open, division.id, defaultTarget]);

  /** Closing resets, so reopening after a save shows what is actually there. */
  const setOpen = (next: boolean) => {
    if (!next) {
      started.current = false;
      setRoster(null);
      setPhase("loading");
      setProblems([]);
    }
    onOpenChange(next);
  };

  const options = [
    ...targets.map((t) => ({ value: t.id, label: t.name })),
    NONE_OPTION,
  ];

  const setAll = (to: Target) =>
    setAssignments((current) =>
      Object.fromEntries(Object.keys(current).map((key) => [key, to]))
    );

  const rows = roster?.entrants ?? [];
  const teamRows = roster?.teams ?? [];
  const unassigned = Object.values(assignments).filter((t) => t === "none").length;
  const total = rows.length + teamRows.length;

  const submit = async () => {
    setSaving(true);
    setProblems([]);
    const result = await reassignEntrantsAction(division.id, {
      registrations: rows.map((e) => ({
        id: e.registrationId,
        to: assignments[`r:${e.registrationId}`] ?? "none",
      })),
      teams: teamRows.map((t) => ({ id: t.id, to: assignments[`t:${t.id}`] ?? "none" })),
    });
    setSaving(false);

    if (result.ok) {
      toast.success(`Moved ${result.moved} out of ${division.name}`);
      setOpen(false);
    } else {
      setProblems(result.problems);
      toast.error(result.problems[0] ?? "Nobody was moved");
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Move entrants out of {division.name}</DialogTitle>
          <DialogDescription>
            {division.status === "merged"
              ? "This division has been merged. Everyone defaults to the division it merged into; change anyone who should go elsewhere."
              : "This division has been cancelled. Nobody has a destination yet — choose one for each person, or leave them unassigned and follow up."}
          </DialogDescription>
        </DialogHeader>

        {targets.length === 0 && (
          <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
            <p>
              There is no other active {division.kind} division to move anyone into. Everyone here
              can only be left unassigned until one exists.
            </p>
          </div>
        )}

        {phase === "loading" && (
          <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading {entrants + teams} {entrants + teams === 1 ? "entry" : "entries"}…
          </p>
        )}

        {phase === "loaded" && total > 0 && targets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b pb-3">
            <span className="text-xs text-muted-foreground">Move everyone to</span>
            {targets.slice(0, 4).map((t) => (
              <Button key={t.id} variant="outline" size="xs" onClick={() => setAll(t.id)}>
                {t.shortName ?? t.name}
              </Button>
            ))}
            <Button variant="ghost" size="xs" onClick={() => setAll("none")}>
              Clear all
            </Button>
          </div>
        )}

        {phase === "loaded" && total === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nobody is in this division any more.
          </p>
        )}

        <div className="space-y-2">
          {teamRows.map((team) => (
            <Row
              key={team.id}
              title={team.name}
              detail={`${team.memberCount} member${team.memberCount === 1 ? "" : "s"} · ${team.dojoIds.join(", ") || "no dojo"}`}
              badge="team"
              options={options}
              value={assignments[`t:${team.id}`] ?? "none"}
              onChange={(to) => setAssignments((c) => ({ ...c, [`t:${team.id}`]: to }))}
            />
          ))}

          {rows.map((entrant) => {
            const to = assignments[`r:${entrant.registrationId}`] ?? "none";
            const target = targets.find((t) => t.id === to);
            const verdict = target
              ? checkEligibility(target, {
                  age: entrant.age,
                  rank: entrant.rank,
                  gender: entrant.gender,
                })
              : null;

            return (
              <Row
                key={entrant.registrationId}
                title={entrant.name}
                detail={[entrant.dojoId, RANK_LABEL[entrant.rank.grade], entrant.age?.label]
                  .filter(Boolean)
                  .join(" · ")}
                options={options}
                value={to}
                onChange={(next) =>
                  setAssignments((c) => ({ ...c, [`r:${entrant.registrationId}`]: next }))
                }
                warning={
                  verdict && !verdict.eligible
                    ? `${target!.name} is ${formatEligibility(target!.eligibility)}. ${verdict.reasons.join(" ")}`
                    : undefined
                }
              />
            );
          })}
        </div>

        <Problems problems={problems} />

        {unassigned > 0 && total > 0 && (
          <p className="text-xs text-muted-foreground">
            {unassigned} of {total} will be left unassigned. Their registration stays as it is and
            gets a flag for the admin queue — nothing is withdrawn and nothing is refunded here.
          </p>
        )}

        <DialogFooter>
          <DialogClose render={<Button variant="ghost" size="sm" />}>Cancel</DialogClose>
          <Button size="sm" disabled={saving || total === 0} onClick={submit}>
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            Move {total} {total === 1 ? "entry" : "entries"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({
  title,
  detail,
  badge,
  options,
  value,
  onChange,
  warning,
}: {
  title: string;
  detail: string;
  badge?: string;
  options: readonly { value: string; label: string }[];
  value: Target;
  onChange: (to: Target) => void;
  /**
   * Shown, never enforced. Eligibility fails open everywhere else in this app,
   * and an organizer moving somebody into a division deliberately knows
   * something the age band does not.
   */
  warning?: string;
}) {
  return (
    <div className="rounded-lg border p-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-40 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium">{title}</span>
            {badge && (
              <Badge variant="outline" className="gap-1 font-normal">
                <Users className="size-3" />
                {badge}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{detail}</p>
        </div>
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
        <Choice
          value={value}
          options={options}
          onChange={(next) => onChange(next as Target)}
          className="w-60"
        />
      </div>
      {warning && (
        <p className="mt-2 flex gap-1.5 text-xs text-warn">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
          {warning}
        </p>
      )}
    </div>
  );
}
