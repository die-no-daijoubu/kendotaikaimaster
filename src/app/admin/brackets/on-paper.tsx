"use client";

import * as React from "react";
import { Loader2, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { BracketRow } from "./board-types";
import { setDivisionOfflineAction } from "./actions";

/**
 * Take this division off the public pages while its court runs on paper.
 *
 * Next to Publish and Withdraw because it is the same subject — what the
 * outside world can see — and deliberately worded to say how it differs from
 * them. Withdrawing a bracket un-publishes a *draw* that turned out to be
 * wrong, before anybody fights it. This one leaves the draw exactly as it is
 * and says the division is not being run through the app at the moment, which
 * is the sentence somebody standing in a gym with a phone actually needs.
 *
 * Nothing in the organizer app changes. That is stated on the screen rather
 * than merely being true, because a switch that might stop a court scoring is
 * a switch nobody presses at 2pm.
 */
export function OnPaper({ row, effect }: { row: BracketRow; effect: string }) {
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function set(offline: boolean) {
    setBusy(true);
    try {
      const result = await setDivisionOfflineAction({
        divisionId: row.divisionId,
        offline,
        ...(offline && note.trim() ? { note: note.trim() } : {}),
      });
      if (!result.ok) toast.error(result.problems[0] ?? "That did not work");
      else {
        toast.success(offline ? "Taken off the public pages" : "Back on the public pages");
        setNote("");
      }
    } finally {
      setBusy(false);
    }
  }

  if (row.offline) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warn/50 bg-warn/5 p-3 text-xs">
        <WifiOff className="size-4 shrink-0 text-warn" />
        <p className="min-w-0 flex-1">
          <span className="font-medium">Running on paper.</span> Off the public schedule, brackets
          and results since {new Date(row.offline.at).toLocaleTimeString()}, by {row.offline.byEmail}
          {row.offline.note && ` — “${row.offline.note}”`}. Scoring here is unaffected.
        </p>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => set(false)}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Wifi className="size-3.5" />}
          Put it back
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
      <WifiOff className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">{effect}</p>
      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Optional — “back around 3pm”"
        className="h-8 w-52"
      />
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => set(true)}>
        {busy && <Loader2 className="size-3.5 animate-spin" />}
        Take it offline
      </Button>
    </div>
  );
}
