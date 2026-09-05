"use client";

import * as React from "react";
import { Loader2, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { positionsFor, type LineupFighter } from "@/lib/lineups";
import { cn } from "@/lib/utils";
import type { Division, SideId } from "@/types";

import { setTeamLineupAction } from "@/app/score/actions";

/**
 * Typing a team's fighting order off a paper sheet.
 *
 * **Optional, and it says so.** The organizer asked for this and in the same
 * breath said not to require it: *"don't make it required tho bc we might be
 * too busy to do it so going by rows and no names is also acceptable."* So it
 * starts closed, opens on a tap, and the sheet behind it is complete without it.
 *
 * A `<select>` per position rather than drag-and-drop, for the same reason
 * `/admin/teams` and the dojo portal both reached: HTML5 drag events do not
 * fire on touch screens, and this is used on a tablet at a court table. The
 * dropdown *is* the control.
 *
 * There is no lock and no "confirm". Lineups are written on paper at lunch and
 * handed in; that hand-in fixes them, off-screen. What is typed here rides into
 * `MatchScore.lineups` when the bout is scored, and stops being editable then —
 * the same moment every other scored fact does.
 */
export function LineupEditor({
  court,
  division,
  teamId,
  teamName,
  side,
  roster,
}: {
  court: string;
  division: Pick<Division, "id" | "kind" | "teamSize" | "name">;
  teamId: string;
  teamName: string;
  side: SideId;
  roster: LineupFighter[];
}) {
  const positions = positionsFor(division);
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [assignments, setAssignments] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(
      roster.filter((f) => f.position).map((f) => [f.position as string, f.registrationId])
    )
  );

  if (!positions.length || !roster.length) return null;

  const named = Object.values(assignments).filter(Boolean).length;

  async function save() {
    setSaving(true);
    try {
      const result = await setTeamLineupAction(court, {
        teamId,
        divisionId: division.id,
        assignments,
      });
      if (result.ok) {
        toast.success(
          result.value.named
            ? `${teamName}: ${result.value.named} of ${positions.length} named.`
            : `${teamName}: lineup cleared.`
        );
        setOpen(false);
      } else {
        // `problems` is a list because a submission can fail several ways at
        // once; one toast per problem is what the rest of this screen does.
        for (const p of result.problems) toast.error(p);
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
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <Users className="size-3.5" aria-hidden />
        {named
          ? `${teamName}: ${named} of ${positions.length} named`
          : `Name ${teamName}'s order`}
        <span className="text-muted-foreground/70">· optional</span>
      </button>
    );
  }

  return (
    <div className={cn("space-y-2 rounded-lg border p-3", side === "red" ? "bg-destructive/5" : "bg-muted/40")}>
      <p className="text-xs font-medium">
        {teamName}
        <span className="ml-1.5 font-normal text-muted-foreground">
          — off the paper sheet. Leave any of these blank.
        </span>
      </p>

      {positions.map((position) => (
        <div key={position} className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-xs text-muted-foreground">{position}</span>
          <select
            value={assignments[position] ?? ""}
            onChange={(e) =>
              setAssignments((current) => ({ ...current, [position]: e.target.value }))
            }
            aria-label={`${position} for ${teamName}`}
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">—</option>
            {roster.map((fighter) => (
              <option key={fighter.registrationId} value={fighter.registrationId}>
                {fighter.name}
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
        {/*
          Clearing is a real action rather than an absence of one: a lineup typed
          against the wrong team has to be removable, and saving five blanks is
          how. `assignmentProblem` accepts an empty assignment for this reason.
        */}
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
    </div>
  );
}
