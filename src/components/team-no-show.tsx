"use client";

import * as React from "react";
import { UserX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SideId } from "@/types";

/**
 * A whole team did not appear.
 *
 * An organizer's own words for what this is, and they are the whole design:
 *
 * > *"if one side did not appear, then it's a forfeit. if you're saying a whole
 * > team didn't appear, we can forfeit each team member"*
 *
 * So it is **a shortcut and not a concept** — one tap instead of five, writing
 * exactly the same per-bout forfeits a scorekeeper would enter one at a time. It
 * touches nothing else: no `match.forfeit`, no separate validation, no second
 * answer to "what is a forfeit worth". Every position ends `OO`–`—` and the
 * match tallies to 5–0 on bouts the ordinary way.
 *
 * There is no individual version, because there is nothing to shorten: an
 * individual match has one bout and *Forfeit* is already on it.
 *
 * It lives at the foot of the sheet with *Record result*, among the things that
 * end a match — not floating above the bouts as the old whole-match panel did,
 * where it read as a claim about the match in front of you rather than a button.
 */
export function TeamNoShow({
  redLabel,
  whiteLabel,
  disabled,
  onForfeitAll,
}: {
  redLabel: string;
  whiteLabel: string;
  disabled?: boolean;
  /** Forfeit every scheduled position to the other side. */
  onForfeitAll: (absent: SideId) => void;
}) {
  const [open, setOpen] = React.useState(false);

  if (!open) {
    return (
      <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
        <UserX className="size-3.5" />
        A whole team did not appear
      </Button>
    );
  }

  return (
    <div className="w-full space-y-2 rounded-lg border p-3">
      <p className="text-xs font-medium text-muted-foreground">
        Which team? Every position is forfeited to the other side — the same marks as entering
        a forfeit on each bout.
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { side: "red", label: redLabel },
            { side: "white", label: whiteLabel },
          ] as const
        ).map((option) => (
          <button
            key={option.side}
            type="button"
            onClick={() => {
              onForfeitAll(option.side);
              setOpen(false);
            }}
            className={cn(
              "rounded-full border px-3 py-1 text-xs transition-colors",
              "border-input text-muted-foreground hover:bg-accent"
            )}
          >
            {option.label} did not appear
          </button>
        ))}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
