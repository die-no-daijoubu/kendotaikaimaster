"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  Loader2,
  Search,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import type { PortalEntrant } from "@/lib/dojo-portal";
import { describeTeamProblem, unresolvedTeamDivisions, type TeamPlan } from "@/lib/dojo-teams";
import { frozenHead } from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";

import { confirmRosterAction } from "./actions";
import { EntrantCard, EntrantTableRow } from "./entrant-row";
import { nextSort, sortEntrants, type RosterSort, type RosterSortKey } from "@/lib/roster-sort";
import { matchesSearch, type RosterState } from "./roster-state";
import { TeamPlanPanel } from "./team-plan-panel";

/**
 * What a dojo rep sees.
 *
 * Built around the two jobs the intake described, in that order: check that the
 * entries are right, and say who needs placing on a team. Everything a rep
 * might also want — editing a division, withdrawing somebody, changing what
 * they owe — is deliberately absent, because those move money or eligibility
 * and the rep can see neither. So the verbs here are *report* and *say*, not
 * *edit*.
 *
 * **Table on desktop, cards on mobile, same data and the same actions either
 * way.** A wide table forced into a phone is either unreadably small or a
 * second axis of scrolling on top of the first, which is worse than the problem
 * it solves; `useIsMobile()` picks the layout and `useRosterState` holds
 * everything both must agree on.
 *
 * reordered it. The confirmation used to sit at the very bottom,
 * past thirty-four rows and the lunch list, so the one action the page exists
 * to collect was the last thing anybody saw — and "Roster: Not yet" as a
 * statistic said nothing about what "not yet" meant or who was supposed to fix
 * it. It is now the first thing on the screen and it says what it wants.
 */
export function RosterView({
  entrants,
  teamPlans,
  state,
  confirmedAt,
  confirmedByName,
  startedNotPaid,
  changeCount,
  onSeeChanges,
}: {
  entrants: PortalEntrant[];
  teamPlans: TeamPlan[];
  /** Hoisted to `RosterShell` so it survives a trip to another tab. */
  state: RosterState;
  confirmedAt?: string;
  confirmedByName?: string;
  startedNotPaid: { registrationId: string; name: string }[];
  /** Unseen since the roster was confirmed — drives the banner below. */
  changeCount: number;
  onSeeChanges: () => void;
}) {
  const mobile = useIsMobile();
  const [query, setQuery] = React.useState("");
  // Surname, which is what `getPortalView` already returns them in — so the
  // first paint and the first click agree.
  const [sort, setSort] = React.useState<RosterSort>({ key: "name", direction: "asc" });

  if (entrants.length === 0) {
    return (
      <div className="space-y-6">
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          Nobody from your dojo has registered yet. This page will fill in as they do.
        </p>
        <StartedNotPaid people={startedNotPaid} />
      </div>
    );
  }


  const shown = sortEntrants(
    entrants
      .filter((entrant) => matchesSearch(entrant, state.choices[entrant.registrationId], query))
      // Sorted on the *live* answer, not the server's. A rep who marks three
      // people as needing a team and then sorts by Team must see those three
      // move; `state.choices` is a paint ahead of what `entrants` carries.
      .map((entrant) => ({
        ...entrant,
        teamPreference:
          state.choices[entrant.registrationId]?.preference ?? entrant.teamPreference,
      })),
    sort
  );

  /**
   * Each person's answer, live rather than from props.
   *
   * `TeamPlanPanel` names who needs a team, and a rep who has just changed a row
   * must see that list move — the panel and the row are two views of one answer.
   * `state.choices` is the optimistic record; `entrants` is what the server sent
   * and is a paint behind until the page revalidates.
   */
  const preferences = Object.fromEntries(
    entrants.map((e) => [
      e.registrationId,
      state.choices[e.registrationId]?.preference ?? e.teamPreference,
    ])
  );

  const hasTeamEntrants = entrants.some((e) => e.teamDivisionId);

  return (
    <div className="space-y-6">
      {/*
        A drop has to reach the roster itself: a rep who cannot find somebody
        will not think to open a page they have never opened, and the whole point
        of the Changes view is the person who vanished from *this* list.

        Above the confirm panel, because it is the thing to read *before*
        confirming again. It lived inside the empty-roster branch until
        2026-08-24, which meant it only ever rendered for a dojo that had nobody
        registered — the one case where there is nothing to report.
      */}
      {changeCount > 0 && (
        <button
          type="button"
          onClick={onSeeChanges}
          className="w-full rounded-lg border border-warn/40 bg-warn/10 p-3 text-left text-sm hover:bg-warn/20"
        >
          <span className="font-medium">
            {changeCount} {changeCount === 1 ? "thing has" : "things have"} changed since you
            confirmed this roster.
          </span>{" "}
          <span className="text-muted-foreground underline underline-offset-4">
            See what changed
          </span>
        </button>
      )}

      <ConfirmPanel
        confirmedAt={confirmedAt}
        confirmedByName={confirmedByName}
        total={entrants.length}
        unresolved={unresolvedTeamDivisions(teamPlans)}
        changeCount={changeCount}
        openIssues={Object.values(state.flagCounts).reduce((n, c) => n + c, 0)}
      />

      <StartedNotPaid people={startedNotPaid} />

      <UnsignedWaivers people={entrants.filter((e) => e.waiverOutstanding)} />

      <TeamPlanPanel plans={teamPlans} entrants={entrants} preferences={preferences} />

      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names, ranks, divisions or teams"
            aria-label="Search this roster"
            className="pl-9"
          />
        </div>
      </div>

      {/*
        How to report something, next to the thing it is done on.
        
        The chevron on each name opens that person's detail, and it was the only
        unlabelled control on the page — the organizer asked for this outright.
        Everything else here is a word; this was a shape you had to try.
      */}
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <ChevronRight className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          Something wrong with somebody&rsquo;s entry?{" "}
          <span className="font-medium text-foreground">Tap their name</span>, and note what needs
          to be changed.
        </span>
      </p>

      {shown.length === 0 ? (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          Nobody here matches that. <button
            type="button"
            onClick={() => setQuery("")}
            className="underline underline-offset-4"
          >
            Show everyone
          </button>
          .
        </p>
      ) : mobile ? (
        <ul className="space-y-3">
          {shown.map((entrant) => (
            <EntrantCard key={entrant.registrationId} entrant={entrant} state={state} />
          ))}
        </ul>
      ) : (
        /*
          No `overflow-x-auto`, and no `min-w`. Both were here until 2026-08-23
          and together they were the finding: *"it's not immediately clear that
          you can scroll (or should scroll) to the right for more info."* A
          sideways scroll on a table is invisible until you try it, so the
          columns it hides may as well not exist. Five columns fit; the answer
          was to carry less, not to signpost the scrolling better.
        */
        <div className="rounded-lg border">
          <table className="w-full table-fixed text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <SortableHead
                  className={cn("w-[34%]", frozenHead)}
                  sortKey="name"
                  sort={sort}
                  onSort={setSort}
                >
                  Name
                </SortableHead>
                <SortableHead className="w-[16%]" sortKey="rank" sort={sort} onSort={setSort}>
                  Rank
                </SortableHead>
                <th className="w-[15%] px-3 py-2 text-left font-medium">Days</th>
                <SortableHead className="w-[24%]" sortKey="division" sort={sort} onSort={setSort}>
                  Division
                </SortableHead>
                <SortableHead className="w-[14%]" sortKey="team" sort={sort} onSort={setSort}>
                  Team
                </SortableHead>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((entrant) => (
                <EntrantTableRow key={entrant.registrationId} entrant={entrant} state={state} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {shown.length !== entrants.length && (
        <p className="text-xs text-muted-foreground">
          Showing {shown.length} of {entrants.length}.
        </p>
      )}

      {hasTeamEntrants && (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          <p>
            {/* The rep knows this better than the registrant does: somebody who
                ticked "my dojo is entering a team" in February may be the only
                entrant from that dojo by March, and only the rep can see it. */}
            Put people on your own teams from the Team column, or mark them as needing an open team —
            the organizers build composite teams from everybody in that position across every dojo.
            Adult teams hold 5, youth teams 3. Make and name the teams themselves in{" "}
            <span className="font-medium">Your teams</span>, below.
          </p>
        </div>
      )}

      {/*
        The teams panel and the lunch list both left this component on
        2026-08-23. Lunch is a tab of its own, because
        the one screen somebody holds while handing out food should not be
        thirty-four rows down another page; the planner is a link, because it is
        the one piece of this portal nobody needs.
      */}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Somebody who started registering and never paid.
 *
 * They are not on the roster, and this is why. Registration is pay-upfront, so
 * an unpaid entry is an abandoned checkout rather than a person coming — but a
 * rep who knows Tanaka signed up and cannot find him would otherwise have no
 * way to learn what happened, and would ask the organizers.
 *
 * **Named, not counted.** "1 incomplete registration" is a statistic a rep can
 * do nothing with; a name is something they can mention at practice. And it
 * says out loud that nothing is expected of them, so the note does not become
 * the email it exists to prevent.
 */
function StartedNotPaid({ people }: { people: { registrationId: string; name: string }[] }) {
  if (!people.length) return null;
  return (
    <div className="rounded-lg border bg-muted/30 p-3 text-sm">
      <p>
        <span className="font-medium">
          {people.map((p) => p.name).join(", ")} started registering but{" "}
          {people.length === 1 ? "has" : "have"} not paid
        </span>
        <span className="text-muted-foreground">
          , so {people.length === 1 ? "they are" : "they are"} not on the roster.
        </span>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Nothing for you to do — this is between {people.length === 1 ? "them" : "them"} and the
        organizers.
      </p>
    </div>
  );
}

/**
 * Who the club entered and nobody has signed for yet.
 *
 * Named rather than counted, for exactly the reason `StartedNotPaid` above is:
 * a rep can do something with "Tanaka and Oda" and nothing with "2 outstanding".
 * These are people they see at practice, which is the whole reason this sits on
 * the rep's screen rather than only on the organizers'.
 *
 * The opposite of that note in one way, and the difference is stated out loud:
 * this **is** theirs to chase. A banner that said "nothing for you to do" would
 * be wrong here, and one that said nothing at all would leave a rep assuming it.
 *
 * Renders nothing on a paper-waiver event, because `waiverOutstanding` is never
 * true there — the signature exists at the moment the rep types the name.
 */
function UnsignedWaivers({ people }: { people: PortalEntrant[] }) {
  if (!people.length) return null;
  return (
    <div className="rounded-lg border border-warn/50 bg-warn/10 p-3 text-sm">
      <p>
        <span className="font-medium">
          {people.map((p) => p.name).join(", ")}{" "}
          {people.length === 1 ? "has" : "have"} not signed a waiver yet
        </span>
        <span className="text-muted-foreground">
          , and nobody can step on the floor without one.
        </span>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Each of them was emailed a link to read and sign it — a parent or guardian for anyone
        under 18. They sign in with the address you entered for them. A word at practice is
        usually faster than another email.
      </p>
    </div>
  );
}

/**
 * A column heading that sorts, and says which way.
 *
 * A whole `<button>` filling the cell rather than a click handler on the `<th>`:
 * a heading that reacts to a click but is not a control cannot be reached by
 * keyboard, says nothing to a screen reader, and gives no tap target on a
 * phone. `aria-sort` on the `<th>` is what actually announces the state — the
 * arrow is for people who can see it.
 *
 * The arrow shows **only on the sorted column**. An arrow on every heading
 * reads as decoration and stops meaning anything, which is the opposite of
 * useful on a screen being designed for people who use it twice a year.
 */
function SortableHead({
  sortKey,
  sort,
  onSort,
  className,
  children,
}: {
  sortKey: RosterSortKey;
  sort: RosterSort;
  onSort: (next: RosterSort) => void;
  className?: string;
  children: React.ReactNode;
}) {
  const active = sort.key === sortKey;
  const ascending = sort.direction === "asc";

  return (
    <th
      className={cn("px-0 py-0 text-left font-medium", className)}
      aria-sort={active ? (ascending ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(nextSort(sort, sortKey))}
        className={cn(
          "flex w-full items-center gap-1 px-3 py-2 text-left font-medium transition-colors hover:bg-muted/60",
          active && "text-foreground"
        )}
      >
        <span className="truncate">{children}</span>
        {active &&
          (ascending ? (
            <ArrowUp className="size-3 shrink-0" aria-hidden />
          ) : (
            <ArrowDown className="size-3 shrink-0" aria-hidden />
          ))}
      </button>
    </th>
  );
}

/**
 * The action the page exists to collect, at the top of it.
 *
 * "Not yet confirmed" is stated as what it means — nobody has told the
 * organizers this list is right — because the organizer's note on it
 * was that the old wording did not say what it was saying. Once confirmed it
 * carries **who** and **when**, which is the whole of made visible:
 * a dojo with three contacts can see which of them signed it off.
 */
function ConfirmPanel({
  confirmedAt,
  confirmedByName,
  total,
  unresolved,
  changeCount,
  openIssues,
}: {
  confirmedAt?: string;
  confirmedByName?: string;
  total: number;
  /** Unseen since the last confirmation — decides whether re-confirming is offered. */
  changeCount: number;
  /**
   * Issues this dojo has reported and the organizers have not resolved.
   *
   * **Recorded, never a block.** The team arithmetic blocks because only the rep
   * can clear it; an issue can only be cleared by the organizers, so blocking on
   * one leaves a rep waiting on somebody else with nothing they can press. It
   * would also invert the incentive the flag exists for: a rep who wants to be
   * finished would learn not to report anything.
   */
  openIssues: number;
  /** Team divisions that do not yet add up. Non-empty means Confirm refuses. */
  unresolved: TeamPlan[];
}) {
  const [confirming, setConfirming] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState(confirmedAt);
  const [by, setBy] = React.useState(confirmedByName);
  const [note, setNote] = React.useState("");

  async function confirm() {
    setConfirming(true);
    try {
      const result = await confirmRosterAction(note);
      if (result.ok) {
        setConfirmed(result.value.confirmedAt);
        setBy(result.value.confirmedByName);
        setNote("");
        toast.success("Thank you — the organizers have your confirmation.");
      } else {
        toast.error(result.error);
      }
    } finally {
      setConfirming(false);
    }
  }

  if (confirmed) {
    return (
      <div className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm">
        <div className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
          <p>
            <span className="font-medium">Roster confirmed</span> on {formatDay(confirmed)}
            {by ? ` by ${by}` : ""}.{" "}
            {/*
              The count is not repeated here. The banner immediately above says
              it and links to the page that names them; saying the same sentence
              twice in eighty pixels is how a screen starts to feel like nagging.
            */}
            {changeCount > 0
              ? "Confirm again once you have looked at what changed."
              : "If something changes after this, raise an issue on the person concerned."}
            {/*
              So a confirmed roster with an open issue is not mistaken for a
              clean one — by the rep or by an organizer reading it later.
            */}
            {openIssues > 0 && (
              <>
                {" "}
                <span className="font-medium">
                  {openIssues} {openIssues === 1 ? "issue is" : "issues are"} still with the
                  organizers.
                </span>
              </>
            )}
          </p>
        </div>
        {/*
          Re-confirming, but only when there is something to re-confirm.
          
          This panel used to end "you do not need to confirm again" while the
          Changes view told a rep to do exactly that — two screens of the same
          app contradicting each other, introduced when the changes tab was built and caught
          on 2026-08-24. The Changes view has the better of it: confirming again
          moves the anchor those changes are measured from, which is the whole
          mechanism, so the button has to exist for the advice to be followable.
        */}
        {changeCount > 0 && unresolved.length > 0 && (
          /*
            The reason, in the confirmed branch too. Without this a rep who
            re-opens a settled roster after somebody dropped meets a greyed-out
            "Confirm again" and no explanation — which is the exact failure the
            plan warned about for the unconfirmed case and then reproduced here
            by only explaining it on one of the two paths.
          */
          <p className="rounded-md border border-destructive/40 bg-background/60 p-2 text-sm">
            <span className="font-medium">Before you can confirm again: </span>
            {unresolved.map(describeTeamProblem).join(" ")}
          </p>
        )}
        {changeCount > 0 && (
          <div className="space-y-2">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Anything the organizers should know (optional)"
            />
            <Button onClick={confirm} disabled={confirming || unresolved.length > 0}>
              {confirming ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              Confirm again
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="space-y-1">
          <p className="text-sm font-medium">
            Nobody has confirmed this roster yet — the organizers are waiting on you
          </p>
          <p className="text-sm text-muted-foreground">
            Check that all {total} {total === 1 ? "entry is" : "entries are"} correct (divisions,
            team placement, rank, days). Then confirm below.
            {openIssues > 0 && (
              <>
                {" "}
                <span className="font-medium text-foreground">
                  You have reported {openIssues} {openIssues === 1 ? "issue" : "issues"} — you can
                  still confirm.
                </span>{" "}
                The organizers will pick {openIssues === 1 ? "it" : "them"} up; confirming says you
                have read the list, not that everything on it is already right.
              </>
            )}
          </p>
        </div>
      </div>
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder="Anything the organizers should know (optional)"
      />
      {/*
        Disabled, and *told why*. The organizer chose a hard block over a
        warning; the cost of that choice is a rep who cannot get past this screen
        and emails the organizers instead, which is a worse outcome than the
        ambiguity was. So the button never sits greyed out on its own: it names
        the division and the fix, and `TeamPlanPanel` above carries the buttons
        that clear it.

        The button being disabled is not the rule. `confirmRoster` asks the same
        `unresolvedTeamDivisions` on the server, because a hidden control is a
        suggestion and a Server Function is a public POST endpoint.
      */}
      {unresolved.length > 0 && (
        <p className="rounded-md border border-destructive/40 bg-background/60 p-2 text-sm">
          <span className="font-medium">Before you can confirm: </span>
          {unresolved.map(describeTeamProblem).join(" ")}
        </p>
      )}
      <Button onClick={confirm} disabled={confirming || unresolved.length > 0}>
        {confirming ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
        Confirm this roster
      </Button>
    </div>
  );
}

/** "3 February 2026" from a stored ISO timestamp. */
function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso.slice(0, 10)
    : date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}
