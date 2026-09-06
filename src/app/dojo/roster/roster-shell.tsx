"use client";

import * as React from "react";

import type { PastRosterYear, PortalView } from "@/lib/dojo-portal";
import { unseenChangeCount } from "@/lib/dojo-changes";

import { ChangesView } from "./changes-view";
import { EntryView, type EntryViewConfig } from "./entry-view";
import { LunchSection } from "./lunch-section";
import { PastRosters } from "./past-rosters";
import { RosterAccess } from "./roster-access";
import { RosterTabs, type RosterTab } from "./roster-tabs";
import { RosterView } from "./roster-view";
import { TeamPlannerView } from "./team-planner-view";
import { useRosterState } from "./roster-state";

/**
 * Which of the five things a rep is looking at.
 *
 * The tab state lives here rather than in `page.tsx` because that is a Server
 * Component, and here rather than in `RosterTabs` because the roster's own
 * state has to outlive a trip to the Lunch tab: a rep who marks three people as
 * needing a team, checks the lunch list and comes back must not find their
 * three changes reverted to what the server last sent.
 *
 * That is also why `useRosterState` is hoisted to this component. It was
 * inside `RosterView`, which was correct while the roster was the whole page
 * and is not now.
 */
export function RosterShell({
  view,
  pastYears,
  entry,
}: {
  view: PortalView;
  pastYears: PastRosterYear[];
  /**
   * Everything the Enter tab needs, or absent because this event does not offer
   * it. Absent rather than a flag beside a config nobody will read: the tab and
   * the props it needs are one fact, and splitting them is how a tab appears
   * with nothing behind it.
   */
  entry?: {
    config: EntryViewConfig;
    method: React.ComponentProps<typeof EntryView>["method"];
    eventName: string;
    waiverMode: React.ComponentProps<typeof EntryView>["waiverMode"];
    windowLabel: string | null;
    maxPerBatch: number;
    problems: string[];
  };
}) {
  const [tab, setTab] = React.useState<RosterTab>("roster");

  /**
   * Back to the top when the tab changes.
   *
   * The three secondary links sit *below* the page, so pressing one from the
   * bottom of a thirty-four-row roster swapped the content above and left the
   * reader looking at the footer of something they had not asked for. The
   * organizer: *"clicking on them should bring them up to the top of the page
   * again, otherwise it's weird to have to scroll back up."*
   *
   * `auto`, not `smooth`: a scroll animation on a page that just replaced its
   * content reads as the page having moved rather than switched.
   */
  const choose = React.useCallback((next: RosterTab) => {
    setTab(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "auto" });
  }, []);
  const state = useRosterState(view.entrants, view.teams);

  return (
    <RosterTabs
      tab={tab}
      onTab={choose}
      changeCount={unseenChangeCount(view.changes)}
      canEnter={Boolean(entry)}
    >
      {tab === "roster" && (
        <RosterView
          entrants={view.entrants}
          teamPlans={view.teamPlans}
          state={state}
          startedNotPaid={view.startedNotPaid}
          changeCount={unseenChangeCount(view.changes)}
          onSeeChanges={() => choose("changes")}
          {...(view.confirmedAt ? { confirmedAt: view.confirmedAt } : {})}
          {...(view.confirmedByName ? { confirmedByName: view.confirmedByName } : {})}
        />
      )}

      {tab === "lunch" && (
        <LunchSection mealSummary={view.mealSummary} entrants={view.entrants} />
      )}

      {tab === "enter" && entry && (
        <EntryView
          config={entry.config}
          method={entry.method}
          eventName={entry.eventName}
          waiverMode={entry.waiverMode}
          windowLabel={entry.windowLabel}
          maxPerBatch={entry.maxPerBatch}
          problems={entry.problems}
        />
      )}

      {tab === "changes" && (
        <ChangesView
          changes={view.changes}
          {...(view.confirmedAt ? { confirmedAt: view.confirmedAt } : {})}
        />
      )}

      {tab === "planner" && (
        <TeamPlannerView
          entrants={view.entrants}
          divisions={view.teamDivisions}
          state={state}
        />
      )}

      {tab === "past" && <PastRosters years={pastYears} />}

      {/*
        Who may open this roster stays under every tab rather than living on one
        of them. It answers "who else can see this", which is a question a rep
        has while looking at anything here — and it is the shortest summary of
        what changed.
      */}
      <RosterAccess contacts={view.contacts} me={view.contact} />
    </RosterTabs>
  );
}
