"use client";

/**
 * The board: every match in the hall, filtered and polled.
 *
 * Split out of `matches-board.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, RotateCw, Search } from "lucide-react";
import { toast } from "sonner";
import { type ScoreSheetMatch } from "@/components/score-sheet";
import { Button } from "@/components/ui/button";
import { Choice } from "@/components/admin/editor";
import { Input } from "@/components/ui/input";
import type { BoardClock } from "@/lib/board-clock";
import type { CourtId, MatchStage } from "@/types";
import { refreshPlaceholdersAction } from "../actions";
import { MatchCard } from "./card";
import { CourtClocks, Tabs } from "./chrome";

/**
 * Every match on every court, in playing order.
 *
 * The organizer's view rather than the scorekeeper's: it exists to answer
 * "where is court C up to?" and to let somebody with authority declare a result
 * when the paper and the app disagree. The detailed entry screen a court table
 * uses is `/score`, and both drive the same `ScoreSheet`.
 */

export interface MatchRow extends ScoreSheetMatch {
  /** "M4B1" — division, court, and which match it is on that court. */
  code: string;
  overrideReason?: string;
  overrideBy?: string;
}

/** How often the board re-asks the server, when nobody has a card open. */
const POLL_MS = 30_000;

export const STAGE_LABEL: Record<MatchStage, string> = {
  pool: "Pool",
  seeding: "Seeding",
  tiebreak: "Tiebreak",
  elimination: "Round",
  quarterfinal: "QF",
  semifinal: "SF",
  "third-place": "3rd",
  final: "Final",
};

type Filter = "all" | "upcoming" | "active" | "completed";

export function MatchesBoard({
  courts,
  matches,
  clock,
  viewerEmail,
  renderedAt,
}: {
  /** The courts in use. Also the destinations a match may be moved to. */
  courts: CourtId[];
  matches: MatchRow[];
  /** When each court finishes and how far behind it is. Read-only. */
  clock: BoardClock;
  viewerEmail: string;
  /** When the server built this. The board says how old it is. */
  renderedAt: string;
}) {
  const router = useRouter();
  const [court, setCourt] = React.useState<CourtId | "all">("all");
  const [division, setDivision] = React.useState<string>("all");
  const [filter, setFilter] = React.useState<Filter>("all");
  const [search, setSearch] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  /**
   * How stale the screen is, in seconds.
   *
   * Read in an effect and bucketed, never during render: `Date.now()` on both
   * sides of a server render is a hydration mismatch, and the same
   * `useSyncExternalStore` shape is already how the score sheet decides whether
   * somebody's claim on a match has gone stale.
   */
  const tick = React.useSyncExternalStore(
    (onChange) => {
      const timer = setInterval(onChange, 5_000);
      return () => clearInterval(timer);
    },
    () => Math.floor(Date.now() / 5_000) * 5_000,
    () => null
  );
  const ageSeconds =
    tick == null ? null : Math.max(0, Math.round((tick - new Date(renderedAt).getTime()) / 1000));

  const refreshNow = React.useCallback(() => {
    setRefreshing(true);
    router.refresh();
    // The refresh resolves when the server component re-renders; there is no
    // promise to await, so this is a spinner with a floor rather than a lie.
    setTimeout(() => setRefreshing(false), 600);
  }, [router]);

  /**
   * The slow poll, and deliberately only here.
   *
   * Thirty seconds, on the organizer's all-courts view, because that is the
   * person who sets a tablet down and looks up two minutes later. **Paused while
   * a card is open**, which is the hard rule: re-rendering the board under
   * somebody entering a score would throw away what they had typed, and the
   * sheet autosaves on a one-second debounce so a poll landing mid-bout is not
   * hypothetical.
   *
   * `/score/[court]` has no poll at all. A court table is the only writer on
   * its own court, so its own saves already come back — polling there is battery
   * on a borrowed tablet for nothing.
   */
  React.useEffect(() => {
    if (openId !== null) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [openId, router]);

  const visible = React.useMemo(() => {
    const needle = search.trim().toLowerCase();
    return matches.filter((m) => {
      if (court !== "all" && m.court !== court) return false;
      if (division !== "all" && m.divisionId !== division) return false;
      if (filter !== "all" && m.state !== filter) return false;
      if (needle) {
        // The code is in the haystack because somebody transcribing a stack of
        // paper sheets is reading "MK C4" off the top of one, not a name — the
        // organizer's third person, and the only thing this screen owed them.
        const haystack =
          `${m.code} ${m.court}${m.code} ${m.divisionName} ${m.redLabel} ${m.whiteLabel}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [matches, court, division, filter, search]);

  /**
   * Divisions that actually have matches, in the order they appear on the
   * board. A dropdown listing every division in the year would offer sixteen
   * choices, twelve of which show nothing.
   */
  const divisionOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of matches) if (!seen.has(m.divisionId)) seen.set(m.divisionId, m.divisionName);
    return [
      { value: "all", label: "All divisions" },
      ...[...seen.entries()]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([value, label]) => ({ value, label })),
    ];
  }, [matches]);

  const counts = {
    all: matches.length,
    upcoming: matches.filter((m) => m.state === "upcoming").length,
    active: matches.filter((m) => m.state === "active").length,
    completed: matches.filter((m) => m.state === "completed").length,
  };

  const [filling, setFilling] = React.useState(false);

  async function refillBlanks() {
    setFilling(true);
    try {
      const result = await refreshPlaceholdersAction();
      if (!result.ok) toast.error(result.problems[0] ?? "Could not refresh");
      else
        toast.success(
          result.value.updated === 0
            ? "Everything was already up to date"
            : `${result.value.updated} match${result.value.updated === 1 ? "" : "es"} filled in`
        );
    } finally {
      setFilling(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Code, division or competitor"
            className="h-8 pl-8"
          />
        </div>

        {/*
          A dropdown rather than tabs: sixteen divisions is too many to sit in
          a row, and unlike courts the list changes with the year.
        */}
        <Choice
          value={division}
          options={divisionOptions}
          onChange={setDivision}
          triggerClassName="h-8"
          className="min-w-48"
        />

        <Tabs
          value={court}
          onChange={(v) => setCourt(v as CourtId | "all")}
          options={[
            { value: "all", label: "All courts" },
            ...courts.map((c) => ({ value: c, label: `Court ${c}` })),
          ]}
        />
        <Tabs
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          options={[
            { value: "all", label: `All ${counts.all}` },
            { value: "upcoming", label: `Upcoming ${counts.upcoming}` },
            { value: "active", label: `Live ${counts.active}` },
            { value: "completed", label: `Done ${counts.completed}` },
          ]}
        />

        <Button variant="ghost" size="sm" onClick={refillBlanks} disabled={filling}>
          {filling ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          Refill blanks
        </Button>
      </div>

      {/*
        How old this is, and the control that makes it current.

        The button matters more than the poll: it is what works when the venue
        wifi has been dropping, and it is what an organizer presses when they
        need to *trust* the screen rather than glance at it. The poll is a
        convenience on top, and it stops while a card is open.
      */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span aria-live="polite">
          {ageSeconds == null
            ? " "
            : ageSeconds < 10
              ? "Up to date"
              : ageSeconds < 90
                ? `As of ${ageSeconds} seconds ago`
                : `As of ${Math.round(ageSeconds / 60)} minutes ago`}
        </span>
        <Button variant="ghost" size="sm" className="h-6 px-2" onClick={refreshNow} disabled={refreshing}>
          {refreshing ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <RotateCw className="size-3" />
          )}
          Refresh
        </Button>
        {openId !== null && (
          <span>· paused while a match is open, so nothing is redrawn under you</span>
        )}
      </div>

      <CourtClocks clock={clock} onPick={(picked) => setCourt(picked)} picked={court} />

      {visible.length === 0 ? (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          {matches.length === 0
            ? "No matches yet — generate a bracket first."
            : "Nothing matches those filters."}
        </p>
      ) : (
        <div className="space-y-2">
          {visible.map((match) => (
            <MatchCard
              key={match.id}
              match={match}
              courts={courts}
              at={clock.startOf[match.id]}
              viewerEmail={viewerEmail}
              open={openId === match.id}
              onToggle={() => setOpenId(openId === match.id ? null : match.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
