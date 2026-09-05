"use client";

import * as React from "react";
import { Loader2, TriangleAlert, Users } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import {
  nearlyATeam,
  teamCountOptions,
  teamProblemSentence,
  type TeamPlan,
} from "@/lib/dojo-teams";
import type { PortalEntrant } from "@/lib/dojo-portal";

import { setTeamCountAction } from "./actions";

/**
 * Teams, as much as a dojo has to say about them.
 *
 * This replaces filter chips, and the organizer's condition on
 * removing them is the whole design of it:
 *
 * > as long as it easy to say WHO needs a team
 *
 * So it never reports a number where it could name people. *"2 need a team"* is
 * a statistic and *"Tanaka and Watanabe need a team"* is a sentence somebody can
 * act on — and it is shorter than a chip that filters a table you then have to
 * read. A chip was two taps from an answer; this is the answer.
 *
 * **Nothing here is a filter.** Everybody stays on the roster; this says what is
 * true about them. That matters for the audience: a list that hides rows when
 * you touch it is a list you have to learn.
 */
export function TeamPlanPanel({
  plans,
  entrants,
  preferences,
}: {
  plans: TeamPlan[];
  entrants: PortalEntrant[];
  /** Live from `useRosterState`, so a change on a row moves this immediately. */
  preferences: Record<string, string>;
}) {
  if (!plans.length) return null;

  return (
    <div className="space-y-3">
      {plans.map((plan) => (
        <DivisionPlan
          key={plan.divisionId}
          plan={plan}
          entrants={entrants}
          preferences={preferences}
        />
      ))}
    </div>
  );
}

function DivisionPlan({
  plan,
  entrants,
  preferences,
}: {
  plan: TeamPlan;
  entrants: PortalEntrant[];
  preferences: Record<string, string>;
}) {
  const [saving, setSaving] = React.useState<number | null>(null);

  const mine = entrants.filter((e) => e.teamDivisionId === plan.divisionId);
  const looking = mine.filter(
    (e) => preferences[e.registrationId] === "looking-for-open-team"
  );
  const nearly = nearlyATeam(plan);

  async function declare(count: number) {
    setSaving(count);
    try {
      const result = await setTeamCountAction(plan.divisionId, count);
      if (result.ok) {
        toast.success(
          `${plan.divisionName}: entering ${count} ${count === 1 ? "team" : "teams"}.`
        );
      } else {
        toast.error(result.error);
      }
    } finally {
      setSaving(null);
    }
  }

  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-3",
        plan.resolved ? "bg-muted/30" : "border-destructive/40 bg-destructive/5"
      )}
    >
      <div className="flex items-start gap-2">
        {plan.resolved ? (
          <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        ) : (
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
        )}
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{plan.divisionName}</p>

          {plan.resolved ? (
            <p className="text-sm text-muted-foreground">
              {plan.teams === 0
                ? "You are not entering a team here."
                : `You are entering ${plan.teams} ${plan.teams === 1 ? "team" : "teams"}, from ${
                    plan.onDojoTeams
                  } ${plan.onDojoTeams === 1 ? "person" : "people"}.`}{" "}
              {/*
                Said out loud on every settled division, not buried in help text.
                It is the answer to the question a rep would otherwise ask the
                organizers, and the reason they are not being asked for a lineup.
              */}
              <span className="text-xs">
                Who fights on which team is yours to decide on the day.
              </span>
            </p>
          ) : (
            <p className="text-sm">{teamProblemSentence(plan)}</p>
          )}

          {/*
            Why some of this dojo's people are not in the count above.
            
            Without this line the numbers do not add up on the page: a club with
            eight entered and three on composites reads "5 people" with no
            explanation of the other three, which reads as the app having lost
            them.
          */}
          {(plan.onSharedTeam ?? 0) > 0 && (
            <p className="text-sm text-muted-foreground">
              {plan.onSharedTeam}{" "}
              {plan.onSharedTeam === 1 ? "of your people is" : "of your people are"} on a team the
              organizers built with another club, so {plan.onSharedTeam === 1 ? "they are" : "they are"}{" "}
              already placed.
            </p>
          )}

          {/* The names, which is the point. */}
          {looking.length > 0 && (
            <p className="text-sm">
              <span className="text-muted-foreground">Needs a team: </span>
              {looking.map((e) => e.name).join(", ")}
            </p>
          )}

          {nearly && (
            <p className="rounded-md bg-background/60 p-2 text-sm">
              {/*
                The organizer's reframe. Three or four from one club is nearly a
                team, and the near miss is only visible to the person who can
                confirm it was meant. Never a problem, so it never blocks.
              */}
              That is nearly a team. Would you like the organizers to find{" "}
              {nearly.short} more from another club so they can fight together?{" "}
              <span className="text-muted-foreground">
                They will — this is just so you know it is what will happen.
              </span>
            </p>
          )}
        </div>
      </div>

      {/*
        The way out, on the panel that states the problem. A block a rep cannot
        clear is worse than the ambiguity it was protecting against, so an
        unresolved division always carries its own buttons — except when there
        are too few people, where no number of teams is the answer and the fix is
        on the rows above.
      */}
      {!plan.resolved && plan.problem?.kind !== "too-few" && (
        <div className="flex flex-wrap items-center gap-2 pl-6">
          {teamCountOptions(plan).map((count) => (
            <button
              key={count}
              type="button"
              disabled={saving != null}
              onClick={() => void declare(count)}
              className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-60"
            >
              {saving === count && <Loader2 className="size-3.5 animate-spin" />}
              {count} {count === 1 ? "team" : "teams"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
