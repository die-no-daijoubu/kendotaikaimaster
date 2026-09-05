"use client";

/**
 * The court clocks and the filter tabs above the list.
 *
 * Split out of `matches-board.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import type { BoardClock } from "@/lib/board-clock";
import { courtClass } from "@/lib/courts";
import { clockTime, formatDuration } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import type { CourtId } from "@/types";

/**
 * When each court finishes, and how far behind it is.
 *
 * The question an organizer walking between courts actually asks, and the one
 * this board could not answer at first: `12 of 31 fought` says nothing about
 * whether the finals will start at 5:30.
 *
 * **Read-only, and the whole card is a filter rather than an editor.** Court
 * assignment is the grid's and stays there; the only thing clicking here does is
 * narrow the board to that court, which is what somebody who has just read "40
 * minutes late" wants next.
 *
 * `basis` is shown rather than hidden. A projection built from five matches a
 * court has actually run deserves more trust than one built from `shiai.minutes`
 * plus a turnaround nobody has tuned, and an organizer deciding whether to move
 * a division is entitled to know which of the two they are looking at.
 */
export function CourtClocks({
  clock,
  picked,
  onPick,
}: {
  clock: BoardClock;
  picked: CourtId | "all";
  onPick: (court: CourtId | "all") => void;
}) {
  if (clock.courts.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
        {/* Honest rather than blank: the projection reads *blocks*, so a year
            whose grid has not been laid out has no times to give — and saying
            "09:00" for every court would be an invention. */}
        No times yet — the projection reads the schedule grid, and nothing is laid out on it for
        this year. Set the day up on <strong>Schedule</strong> and the courts will report here.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {clock.courts.map((court) => (
        <button
          key={court.court}
          type="button"
          aria-pressed={picked === court.court}
          onClick={() => onPick(picked === court.court ? "all" : court.court)}
          className={cn(
            "rounded-lg border px-3 py-2 text-left text-xs transition-colors hover:bg-accent",
            picked === court.court && "ring-1 ring-primary/40",
            court.lateBy != null && "border-warn/50 bg-warn/5"
          )}
        >
          <span className={cn("rounded px-1.5 py-0.5 font-medium", courtClass(court.court))}>
            Court {court.court}
          </span>
          <span className="mt-1 block tabular-nums">
            {court.projected ? (
              <>
                ends {clockTime(court.end)}
                {court.lateBy != null && (
                  <span className="ml-1 font-medium text-warn">
                    · {formatDuration(court.lateBy)} late
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">not on the grid</span>
            )}
          </span>
          <span className="mt-0.5 block text-muted-foreground">
            {court.perMatchMinutes}′ a match ·{" "}
            {court.basis === "observed" ? "measured today" : "estimated"}
          </span>
        </button>
      ))}

      {clock.unscheduled > 0 && (
        <p className="flex items-center rounded-lg border border-warn/50 bg-warn/5 px-3 py-2 text-xs">
          {/* The mistake the schedule screen exists to catch, surfaced where the
              matches are: a division drawn on a court the grid does not run it
              on. A moved match is not one of these — it is projected. */}
          {clock.unscheduled} match{clock.unscheduled === 1 ? "" : "es"} on a court their division
          is not on the grid for — no projected time
        </p>
      )}
    </div>
  );
}

export function Tabs({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={cn(
            "rounded-full border px-2.5 py-1 text-xs transition-colors",
            "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
            value === option.value
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
