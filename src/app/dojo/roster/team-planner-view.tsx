"use client";

import type { PortalEntrant, PortalTeamDivision } from "@/lib/dojo-portal";

import { TeamsPanel } from "./teams-panel";
import type { RosterState } from "./roster-state";

/**
 * The optional team planner.
 *
 * The team-planning work was not deleted; it moved here, off the roster and
 * behind a link, and the framing changed with them. The organizer's words:
 *
 * > it's meant as an OPTIONAL tool the dojo lead can use to build their team if
 * > their dojo is large … this is new so I'm trying to keep change management
 * > light
 *
 * **The sentence at the top has now been wrong twice, and the second time was
 * worse.** The first draft said "the organizers do not look at this", which was
 * untrue because the planner writes `TeamMember.position`. It was replaced with
 * "it has no bearing on the draw … nothing in bracket generation reads
 * `members`" — asserted as checkable, and never checked. It is false:
 * `getDrawEntrants` in `lib/brackets-admin.ts` seeds each team on its
 * **strongest member's grade**, and `lib/brackets.ts` sorts and pairs seats by
 * that value. Who is on a team changes where it lands in the draw.
 *
 * So the honest split, which is what it says now: **the fighting order is
 * genuinely draw-neutral** — no bracket code reads `TeamMember.position`, and
 * that one *is* checkable — while **membership is not**. Saying so costs
 * nothing and is the only version that survives somebody looking.
 *
 * This matters more than ordinary copy. The reason the planner exists in this
 * shape at all is the organizer not wanting to be accused of rigging draws, and
 * a reassurance that turns out to be false is worse for that than no
 * reassurance at all.
 */
export function TeamPlannerView({
  entrants,
  divisions,
  state,
}: {
  entrants: PortalEntrant[];
  divisions: PortalTeamDivision[];
  state: RosterState;
}) {
  if (!divisions.length) {
    return (
      <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
        Nobody from your dojo entered a team division, so there is nothing to plan here.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border bg-muted/30 p-4">
        <h2 className="text-sm font-medium">Planning your teams? This is yours.</h2>
        <p className="text-sm text-muted-foreground">
          {/*
            Both halves are now true and both are checked by `verify:lineups`.
            The claim on this page has been wrong twice — once saying the
            organizers do not hold the data, once saying nothing in the draw
            reads membership while a team was seeded on its strongest member's
            grade. Since 2026-08-24 a team's seed is its club's prior placing
            and then its letter, so neither who is on it nor who fights which
            position reaches the bracket.

            What is deliberately *not* said: that a club's A team seeds above its
            B. That is true, and the organizer chose not to instruct reps about
            it — "if they use the tool and they make their C team strongest we'll
            follow that". Silence is not the same as the false reassurance this
            page carried before; nothing here now claims more than it does.
          */}
          <span className="font-medium text-foreground">Who you put on each team does not affect
          the draw</span>, and neither does the order you set — nothing that builds a bracket looks
          at either. You can change all of it on the day; filling it in advance just means less work
          for courtside staff day of.
        </p>
        <p className="text-sm text-muted-foreground">
          You do not have to use it. Nothing on this page is required, and a dojo that ignores it
          entirely loses nothing.
        </p>
      </div>

      <TeamsPanel entrants={entrants} divisions={divisions} state={state} />
    </div>
  );
}
