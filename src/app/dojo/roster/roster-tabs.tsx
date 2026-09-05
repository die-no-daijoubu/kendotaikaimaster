"use client";

import * as React from "react";
import { UserPlus, UtensilsCrossed, Users } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Two tabs and three links.
 *
 * The shape is the organizer's, and so is the reason:
 *
 * > this year's roster and lunch are the things they have to look at
 *
 * So Roster and Lunch are the screen, and Changes, Team planner and Past years
 * are available without being in the way. Five equal tabs on a 375px phone wrap
 * to two rows and turn a decision anybody could make into a menu they have to
 * read — on a page being designed for people who open it twice a year.
 *
 * **A drop still finds the rep without them knowing the Changes page exists.**
 * The roster carries a banner when something has moved since they confirmed;
 * this row is how they get back to it afterwards. A link nobody clicks is not a
 * way of telling somebody something.
 */
export type RosterTab = "roster" | "lunch" | "enter" | "changes" | "planner" | "past";

export function RosterTabs({
  tab,
  onTab,
  changeCount,
  canEnter,
  children,
}: {
  tab: RosterTab;
  onTab: (tab: RosterTab) => void;
  /** Unseen since the roster was confirmed. Zero renders no marker at all. */
  changeCount: number;
  /**
   * Whether this event lets a club enter its own members.
   *
   * A third big tab appears when it does, and **nothing at all** when it does
   * not — not a disabled tab, and not one that explains itself. On an event
   * running self-registration a rep has no decision to make here, and a control
   * that exists only to refuse is a question they now have to ask somebody.
   */
  canEnter: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-4">
      {/*
        `grid-cols-2` rather than an inline row: two equal halves are a bigger
        tap target than two labels sized to their text, and they stay equal when
        one word is longer than the other.
      */}
      <div className={cn("grid gap-2", canEnter ? "grid-cols-3" : "grid-cols-2")}>
        <BigTab active={tab === "roster"} onClick={() => onTab("roster")} icon={Users}>
          Roster
        </BigTab>
        <BigTab active={tab === "lunch"} onClick={() => onTab("lunch")} icon={UtensilsCrossed}>
          Lunch
        </BigTab>
        {/*
          Third rather than first, and it is the organizer's ordering argument
          applied to a new tab: this year's roster and lunch are what a rep
          opens the page to look at. Entering people is the thing they come to
          do *once*, in the week the club decides who is going.
        */}
        {canEnter && (
          <BigTab active={tab === "enter"} onClick={() => onTab("enter")} icon={UserPlus}>
            Enter
          </BigTab>
        )}
      </div>

      {children}

      {/*
        Buttons, not underlined text — the organizer read these three as prose
        and did not take them for controls. They are the only way to reach three
        of the five things this page does, so looking pressable is not cosmetic.
      */}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
        <SmallLink active={tab === "changes"} onClick={() => onTab("changes")}>
          What changed
          {changeCount > 0 && (
            <span className="ml-1.5 rounded-full bg-warn px-1.5 text-xs font-medium text-warn-foreground">
              {changeCount}
            </span>
          )}
        </SmallLink>
        <SmallLink active={tab === "planner"} onClick={() => onTab("planner")}>
          Team planner
        </SmallLink>
        <SmallLink active={tab === "past"} onClick={() => onTab("past")}>
          Past years
        </SmallLink>
      </div>
    </div>
  );
}

function BigTab({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center justify-center gap-2 rounded-lg border px-4 py-3 text-base font-medium transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background hover:bg-muted"
      )}
    >
      <Icon className="size-4" />
      {children}
    </button>
  );
}

function SmallLink({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-md border px-3 py-1.5 transition-colors",
        active
          ? "border-primary bg-primary/10 font-medium text-foreground"
          : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}
