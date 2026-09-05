"use client";

import * as React from "react";
import { Check, Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { clockTime, formatDuration, parseClock } from "@/lib/schedule";
import { planTheDay, type DivisionPlan } from "@/lib/schedule-plan";
import type { PaceInput } from "@/lib/match-time";
import { frozenColumn } from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";
import type { BracketFormat } from "@/types";
import type { ScheduleDivision } from "./schedule-editor";
import { saveDivisionRulesAction } from "./actions";

/**
 * Jobs 1 and 2, for every division at once.
 *
 * *"Determine format of division depending on how many ppl registered and time
 * constraints"*, then *"determine how many courts to split the division"*.
 * They are the first two decisions of the day and they were previously three
 * clicks deep, in a dialog reached by clicking a card that the division had to
 * already be on the grid to have. Sixteen divisions meant sixteen dialogs.
 *
 * This is the column of a spreadsheet somebody fills in before laying anything
 * out: one row per division, what it is now, what is suggested, what each
 * costs, and a button. **Every number is shown with the arithmetic behind it**,
 * because a number you can check is a number you can argue with — which is the
 * property that makes a dumb spreadsheet beat a clever proposer.
 *
 * The day's target length is an *input* here, not a readout. It decides whether
 * the long thresholds fit or the shorter set is needed, which is exactly what
 * "and time constraints" meant, and it is the loop a person runs by hand:
 * change a format, look at the bottom of the column, change another.
 */
export function FormatPanel({
  divisions,
  courts,
  schedule,
  endsBy,
  startsAt,
  onEndsByChange,
  onApplied,
}: {
  divisions: ScheduleDivision[];
  courts: number;
  schedule: PaceInput;
  endsBy: string | undefined;
  startsAt: string;
  onEndsByChange: (value: string | undefined) => void;
  onApplied: () => void;
}) {
  const [saving, setSaving] = React.useState<string | null>(null);

  const dayStart = parseClock(startsAt) ?? 540;
  const target = parseClock(endsBy);
  const minutesAvailable = target != null ? target - dayStart : undefined;

  const plan = React.useMemo(
    () =>
      planTheDay(
        divisions.map((d) => ({
          id: d.id,
          name: d.name,
          status: d.status,
          entrants: d.entrants,
          kind: d.kind,
          ...(d.format ? { format: d.format } : {}),
          ...(d.shiai ? { shiai: d.shiai } : {}),
        })),
        courts,
        schedule,
        minutesAvailable
      ),
    [divisions, courts, schedule, minutesAvailable]
  );

  const unsettled = plan.divisions.filter((d) => d.proposal && !d.settled);
  const finishes = dayStart + plan.perCourtMinutes;
  const overruns = target != null && finishes > target;

  async function apply(division: DivisionPlan, format: BracketFormat) {
    setSaving(division.id);
    try {
      const result = await saveDivisionRulesAction(division.id, { format });
      if (!result.ok) toast.error(result.problems[0] ?? "That could not be saved");
      else {
        toast.success(`${division.name} set`);
        onApplied();
      }
    } finally {
      setSaving(null);
    }
  }

  async function applyAll() {
    setSaving("all");
    try {
      for (const division of unsettled) {
        if (!division.proposal) continue;
        const result = await saveDivisionRulesAction(division.id, {
          format: division.proposal.format,
        });
        if (!result.ok) {
          toast.error(`${division.name}: ${result.problems[0] ?? "refused"}`);
          return;
        }
      }
      toast.success(`${unsettled.length} divisions set`);
      onApplied();
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-medium">Shape and courts</p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            The day should end by
            <Input
              type="time"
              value={endsBy ?? ""}
              onChange={(e) => onEndsByChange(e.target.value || undefined)}
              // `w-32`, not `w-24`. A `type="time"` input renders in the
              // viewer's locale: 24-hour shows "17:30" and fits, 12-hour shows
              // "05:30 PM" and does not — the meridiem is clipped off the end
              // and the day's finish reads as half past five in the *morning*.
              // Invisible to anybody on a 24-hour machine, which is why it
              // survived until somebody read the screen in August.
              className="h-7 w-32 text-xs"
              aria-label="The day should end by"
            />
          </label>
        </div>
        <p className="text-sm text-muted-foreground">
          What shape each division should be for the number who entered, and how many courts it is
          worth giving it. Applying one writes the division&rsquo;s bracket; the grid below decides{" "}
          <em>which</em> courts.
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        {/*
          The bottom of the column, at the top — because it is the number the
          thresholds are chosen against and the reason to change any row.
        */}
        <div
          className={cn(
            "flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-lg border p-3 text-xs",
            overruns ? "border-warn/40 bg-warn/5" : "bg-muted/30"
          )}
        >
          <span>
            <strong className="text-sm tabular-nums">{formatDuration(plan.courtMinutes)}</strong> of
            court time
          </span>
          <span className="text-muted-foreground">
            over {courts} court{courts === 1 ? "" : "s"} is{" "}
            <strong className="text-foreground tabular-nums">
              {formatDuration(plan.perCourtMinutes)}
            </strong>{" "}
            each — finishing about{" "}
            <strong className="text-foreground tabular-nums">{clockTime(finishes)}</strong>
          </span>
          <span className="text-muted-foreground">
            Using <strong className="text-foreground">{plan.thresholdsLabel}</strong> thresholds:
            matrix to {plan.thresholds.matrix}, two groups to {plan.thresholds.groups}, knockout
            above.
          </span>
          {overruns && (
            <span className="w-full text-warn">
              Still past {endsBy} even on the shorter thresholds. Splitting a big division across
              more courts is the lever that shortens a day; a shorter format only shortens the small
              ones.
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted-foreground">
              <tr className="border-b text-left">
                <th className={cn("py-1 pr-3 font-medium", frozenColumn)}>Division</th>
                <th className="py-1 pr-3 text-right font-medium">In</th>
                <th className="py-1 pr-3 font-medium">Now</th>
                <th className="py-1 pr-3 font-medium">Suggested</th>
                <th className="py-1 pr-3 text-right font-medium">Court time</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {plan.divisions.map((division) => (
                <tr key={division.id} className="border-b align-top last:border-0">
                  <td className={cn("py-1.5 pr-3 font-medium", frozenColumn)}>{division.name}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{division.entrants}</td>
                  <td className="py-1.5 pr-3 text-muted-foreground">
                    {describe(division.current)}
                  </td>
                  <td className="py-1.5 pr-3">
                    {division.proposal ? (
                      <>
                        <span className={cn(division.settled && "text-muted-foreground")}>
                          {describe(division.proposal.format)}
                        </span>
                        <span className="block text-muted-foreground">
                          {division.proposal.because}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        {division.entrants < 2 ? "nobody to draw yet" : "—"}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {formatDuration(division.currentMinutes)}
                    {division.proposal && !division.settled && (
                      <span className="block text-muted-foreground">
                        → {formatDuration(division.proposedMinutes)}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 text-right">
                    {division.settled ? (
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <Check className="size-3 text-success" />
                        set
                      </span>
                    ) : division.proposal ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 px-2"
                        disabled={saving != null}
                        onClick={() => apply(division, division.proposal!.format)}
                      >
                        {saving === division.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Wand2 className="size-3" />
                        )}
                        Use
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {unsettled.length > 0 && (
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={saving != null} onClick={applyAll}>
              {saving === "all" && <Loader2 className="size-3.5 animate-spin" />}
              Use all {unsettled.length}
            </Button>
            <span className="text-xs text-muted-foreground">
              Writes each division&rsquo;s bracket shape. It does not move anything on the grid.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** A format in four words, with its court count, which is job 2's answer. */
function describe(format: BracketFormat | undefined): string {
  if (!format) return "not set";
  switch (format.type) {
    case "single-elim":
      return format.splits.length > 1
        ? `Knockout, ${format.splits.length} courts`
        : "Knockout, 1 court";
    case "round-robin":
      return format.groups > 1 ? `${format.groups} groups, 1 court` : "Matrix, 1 court";
    case "seeded":
      return "Seeding then knockout, 1 court";
    case "seeded-pools":
      return `Pools of ${format.poolSize} then knockout, 1 court`;
    case "double-elim":
      return "Double elimination, 1 court";
  }
}
