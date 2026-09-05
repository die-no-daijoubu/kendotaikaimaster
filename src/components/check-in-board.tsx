"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Loader2, RefreshCw, Search, TriangleAlert, X } from "lucide-react";

import { CheckInDojoCard } from "@/components/check-in-dojo-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  applyCheckIn,
  CHECK_IN_FILTER_LABEL,
  checkpointProgress,
  dojoSubjectKey,
  handoutTotals,
  matchesQuery,
  passesFilter,
  registrationSubjectKey,
  subjectState,
  tallyByDojo,
  type CheckInFilter,
  type ExpectedEntry,
  type SubjectState,
} from "@/lib/check-in";
import type { CheckInBoard as BoardData } from "@/lib/check-in-admin";
import { cn } from "@/lib/utils";
import type { CheckInRecord } from "@/types";

/**
 * The door, on a phone, standing up, in a hurry.
 *
 * One component for both modes rather than two screens and a branch, because
 * the mode is a property of the checkpoint and the volunteer should not have to
 * know which kind of screen they are looking at. What differs is the *unit* —
 * a person or a club — and that is one `if` around the list, not a second
 * implementation of pending states, retries and search.
 *
 * ## Nothing here is optimistic
 *
 * A row goes **pending** the moment it is tapped and only becomes a tick when
 * the server says it saved. If the write fails the row turns red, says so,
 * keeps the record it was trying to send, and offers to send it again — with
 * the *same id*, so a write that actually landed and lost its response cannot
 * become a second record. There is a running count of unsaved rows at the top
 * that does not go away on its own.
 *
 * That is a deliberate trade against the nicer-feeling version. Venue wifi
 * drops writes, and a tick that appears instantly and silently did not save is
 * discovered in April by somebody reconciling a number, not at the door
 * where it could still be fixed. A spinner is worse for a second and better
 * forever.
 *
 * ## And nothing revalidates
 *
 * A successful write is folded into the local state by `applyCheckIn`, the same
 * pure function the server uses. `revalidatePath` after every tick would send
 * the whole list back down two hundred times over twenty minutes on the worst
 * connection in the building. **Refresh** is a button, because two volunteers
 * working one door will drift and they should be able to say when they care.
 */

export type RecordResult =
  | { ok: true; record: CheckInRecord }
  | { ok: false; problems: string[] };

export type RecordAction = (input: unknown) => Promise<RecordResult>;

/** What we are trying to write, held so a retry re-sends it byte for byte. */
interface PendingWrite {
  record: Record<string, unknown>;
  status: "saving" | "failed";
  error?: string;
}

function newRecordId(): string {
  // 32 hex characters — inside `CHECK_IN_RECORD_ID`, and unguessable enough
  // that two phones cannot mint the same one.
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.padEnd(16, "0");
}

export function CheckInBoard({
  board,
  onRecord,
  backHref,
  backLabel,
}: {
  board: BoardData;
  onRecord: RecordAction;
  backHref: string;
  backLabel: string;
}) {
  const router = useRouter();
  const { checkpoint } = board;

  const [states, setStates] = React.useState<Map<string, SubjectState>>(
    () => new Map(Object.entries(board.states))
  );
  const [pending, setPending] = React.useState<Record<string, PendingWrite>>({});
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<CheckInFilter>("all");
  const [refreshing, startRefresh] = React.useTransition();

  /**
   * The server is authoritative whenever it speaks.
   *
   * A refresh, or a navigation back to this door, replaces whatever the browser
   * had folded — otherwise a phone that had been ticking names for an hour
   * would keep showing its own view of a door two people are working.
   *
   * Adjusted **during render** rather than in an effect. `useEffect` here would
   * paint the stale list first and correct it a frame later, which at a door is
   * a volunteer reading a tick that is about to disappear; React re-runs the
   * render instead, and the lint that refuses the effect version is right.
   */
  const [seenFromServer, setSeenFromServer] = React.useState(board.states);
  if (seenFromServer !== board.states) {
    setSeenFromServer(board.states);
    setStates(new Map(Object.entries(board.states)));
  }

  /**
   * The counters are recomputed here, not read off the server's answer.
   *
   * `board.progress`, `board.tallies` and `board.issued` are what was true when
   * the page was rendered, and a volunteer's own tick has to move them — the
   * "30 / 51 in" at the top is the number they watch all morning, and a dojo
   * card that stays unticked after its own check-in saved is worse than no card.
   * These are the same pure functions the server called, run over the state the
   * browser is actually holding, which is why they live in `src/lib` with no
   * React or Firestore in them.
   */
  const dojoLabel = React.useMemo(() => new Map(Object.entries(board.dojoLabel)), [board.dojoLabel]);
  const tallies = React.useMemo(
    () => tallyByDojo(checkpoint, board.expected, states, dojoLabel),
    [checkpoint, board.expected, states, dojoLabel]
  );
  const progress = React.useMemo(
    () => checkpointProgress(checkpoint, board.expected, tallies, states),
    [checkpoint, board.expected, tallies, states]
  );
  const issued = React.useMemo(
    () => handoutTotals(checkpoint, board.handouts, states),
    [checkpoint, board.handouts, states]
  );

  const send = React.useCallback(
    async (key: string, record: Record<string, unknown>) => {
      setPending((p) => ({ ...p, [key]: { record, status: "saving" } }));
      const result = await onRecord(record);
      if (result.ok) {
        setStates((s) => applyCheckIn(s, result.record));
        setPending((p) => {
          const next = { ...p };
          delete next[key];
          return next;
        });
        return;
      }
      setPending((p) => ({
        ...p,
        [key]: { record, status: "failed", error: result.problems.join(" ") },
      }));
    },
    [onRecord]
  );

  const retry = React.useCallback(
    (key: string) => {
      const write = pending[key];
      if (write) void send(key, write.record);
    },
    [pending, send]
  );

  const unsaved = Object.entries(pending).filter(([, p]) => p.status === "failed");

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 p-4 pb-24">
      <header className="space-y-3">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          {backLabel}
        </Link>

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{checkpoint.label}</h1>
            <p className="text-sm text-muted-foreground">
              {checkpoint.dayLabel} · {checkpoint.mode === "dojo" ? "by dojo" : "one at a time"}
            </p>
          </div>
          <p className="text-2xl font-semibold tabular-nums">
            {progress.arrived}
            <span className="text-base font-normal text-muted-foreground">
              {" "}
              / {progress.expected} in
            </span>
          </p>
        </div>

        {issued.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {issued.map((h) => `${h.label}: ${h.issued}`).join(" · ")} handed out
          </p>
        )}
      </header>

      {unsaved.length > 0 && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <TriangleAlert className="size-4 shrink-0" />
            {unsaved.length} {unsaved.length === 1 ? "change has" : "changes have"} not saved
          </p>
          <p className="mt-1 text-muted-foreground">
            Nothing was recorded for {unsaved.length === 1 ? "it" : "them"}. Tap the red rows to
            send again — sending twice cannot double-count.
          </p>
        </div>
      )}

      {checkpoint.mode === "individual" ? (
        <IndividualList
          board={board}
          states={states}
          pending={pending}
          search={search}
          setSearch={setSearch}
          filter={filter}
          setFilter={setFilter}
          onToggle={(entry) => {
            const key = registrationSubjectKey(entry.registrationId);
            const checkedIn = subjectState(states, key).checkedIn;
            void send(key, {
              id: newRecordId(),
              checkpointId: checkpoint.id,
              action: checkedIn ? "undo" : "in",
              registrationId: entry.registrationId,
              dojoId: entry.dojoId || "unlisted",
            });
          }}
          onHandout={(entry, handoutId, quantity) => {
            const key = registrationSubjectKey(entry.registrationId);
            void send(key, {
              id: newRecordId(),
              checkpointId: checkpoint.id,
              // Handing somebody a tenugui is checking them in. Making a
              // volunteer do it in two taps is how one of them gets missed.
              action: "in",
              registrationId: entry.registrationId,
              dojoId: entry.dojoId || "unlisted",
              handouts: [{ id: handoutId, quantity }],
            });
          }}
          onRetry={retry}
        />
      ) : (
        <div className="space-y-3">
          {tallies.map((tally) => (
            <CheckInDojoCard
              key={tally.dojoId || "unlisted"}
              checkpoint={checkpoint}
              handouts={board.handouts}
              tally={tally}
              state={subjectState(states, dojoSubjectKey(tally.dojoId))}
              pending={pending[dojoSubjectKey(tally.dojoId)]}
              onSubmit={(fields) => {
                const key = dojoSubjectKey(tally.dojoId);
                void send(key, {
                  id: newRecordId(),
                  checkpointId: checkpoint.id,
                  dojoId: tally.dojoId || "unlisted",
                  ...fields,
                });
              }}
              onRetry={() => retry(dojoSubjectKey(tally.dojoId))}
            />
          ))}
          {tallies.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nobody is registered for this yet, so there is nothing to hand out.
            </p>
          )}
        </div>
      )}

      <div className="flex justify-center pt-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => startRefresh(() => router.refresh())}
          disabled={refreshing}
        >
          {refreshing ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          Refresh from the server
        </Button>
      </div>
    </main>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// One person at a time
// ─────────────────────────────────────────────────────────────────────────────

const FILTERS: CheckInFilter[] = ["all", "waiting", "in", "waived"];

function IndividualList({
  board,
  states,
  pending,
  search,
  setSearch,
  filter,
  setFilter,
  onToggle,
  onHandout,
  onRetry,
}: {
  board: BoardData;
  states: Map<string, SubjectState>;
  pending: Record<string, PendingWrite>;
  search: string;
  setSearch: (value: string) => void;
  filter: CheckInFilter;
  setFilter: (value: CheckInFilter) => void;
  onToggle: (entry: ExpectedEntry) => void;
  onHandout: (entry: ExpectedEntry, handoutId: string, quantity: number) => void;
  onRetry: (key: string) => void;
}) {
  const handouts = board.handouts.filter((h) => board.checkpoint.handoutIds.includes(h.id));

  // Filtered in the browser over the whole door — two hundred rows, so it is
  // instant, and a round trip per keystroke on venue wifi would not be.
  const visible = React.useMemo(
    () =>
      board.expected.filter((entry) => {
        const checkedIn = subjectState(states, registrationSubjectKey(entry.registrationId)).checkedIn;
        return passesFilter(entry, filter, checkedIn) && matchesQuery(entry, search);
      }),
    [board.expected, states, filter, search]
  );

  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-10 -mx-4 space-y-2 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name or dojo"
            // No autofocus: a keyboard that opens on its own hides half the
            // list on a phone before anybody has decided to type.
            className="h-11 pl-9 pr-9 text-base"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <div className="flex gap-1 overflow-x-auto">
          {FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={cn(
                // min-h-10 rather than the padding alone: these are tapped with
                // a thumb while standing, and a 29px chip is a miss.
                "flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm",
                filter === value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-muted-foreground"
              )}
            >
              {CHECK_IN_FILTER_LABEL[value]}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 && (
        <p className="px-1 py-6 text-center text-sm text-muted-foreground">
          {search ? `Nobody here matches “${search}”.` : "Nobody in this list."}
        </p>
      )}

      <ul className="space-y-2">
        {visible.map((entry) => {
          const key = registrationSubjectKey(entry.registrationId);
          const state = subjectState(states, key);
          const write = pending[key];
          return (
            <PersonRow
              key={entry.registrationId}
              entry={entry}
              dojoLabel={board.dojoLabel[entry.dojoId] ?? entry.dojoId ?? "No dojo"}
              state={state}
              write={write}
              handouts={handouts}
              onToggle={() => onToggle(entry)}
              onHandout={(id, quantity) => onHandout(entry, id, quantity)}
              onRetry={() => onRetry(key)}
            />
          );
        })}
      </ul>
    </div>
  );
}

function PersonRow({
  entry,
  dojoLabel,
  state,
  write,
  handouts,
  onToggle,
  onHandout,
  onRetry,
}: {
  entry: ExpectedEntry;
  dojoLabel: string;
  state: SubjectState;
  write?: PendingWrite;
  handouts: { id: string; label: string }[];
  onToggle: () => void;
  onHandout: (handoutId: string, quantity: number) => void;
  onRetry: () => void;
}) {
  const failed = write?.status === "failed";
  const saving = write?.status === "saving";

  return (
    <li
      className={cn(
        "rounded-lg border",
        state.checkedIn && "border-primary/40 bg-primary/5",
        failed && "border-destructive bg-destructive/10"
      )}
    >
      <button
        type="button"
        onClick={failed ? onRetry : onToggle}
        disabled={saving}
        // 56px: a thumb, not a mouse pointer.
        className="flex min-h-14 w-full items-center gap-3 p-3 text-left disabled:opacity-70"
      >
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs",
            state.checkedIn && "border-primary bg-primary text-primary-foreground"
          )}
          aria-hidden
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : state.checkedIn ? "✓" : ""}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">
              {entry.lastName}, {entry.firstName}
            </span>
            {entry.feeWaived && (
              <Badge variant="secondary" className="text-[10px]">
                Guest
              </Badge>
            )}
            {entry.quantity > 1 && (
              <Badge variant="outline" className="tabular-nums text-[10px]">
                ×{entry.quantity}
              </Badge>
            )}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {[dojoLabel, entry.rankLabel].filter(Boolean).join(" · ")}
          </span>
          {entry.choices.length > 0 && (
            <span className="mt-0.5 block text-xs">
              {entry.choices
                .map((c) => `${c.optionLabel ?? "Ordered"}${c.quantity > 1 ? ` ×${c.quantity}` : ""}`)
                .join(" + ")}
            </span>
          )}
          {entry.alsoHere.length > 0 && (
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {entry.alsoHere.join(" · ")}
            </span>
          )}
          {failed && (
            <span className="mt-1 block text-xs font-medium text-destructive">
              Not saved — tap to send again. {write?.error}
            </span>
          )}
        </span>
      </button>

      {handouts.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t px-3 py-2">
          {handouts.map((handout) => {
            const given = (state.handouts[handout.id] ?? 0) > 0;
            return (
              <button
                key={handout.id}
                type="button"
                disabled={saving}
                onClick={() => onHandout(handout.id, given ? 0 : 1)}
                className={cn(
                  "flex min-h-10 items-center rounded-full border px-4 text-xs",
                  given ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground"
                )}
              >
                {given ? `${handout.label} ✓` : handout.label}
              </button>
            );
          })}
        </div>
      )}
    </li>
  );
}
