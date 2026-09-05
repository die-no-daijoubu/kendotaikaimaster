"use client";

import * as React from "react";
import { Check, Swords, Trash2, Undo2 } from "lucide-react";

import type { BoardGroupTie } from "./board-types";

/**
 * Settling one pool dead heat.
 *
 * *"If a 3 way tie, call it out and note it — then organizer can either choose
 * to add 3 matches, 2 matches, or no match (designate who advances) at that
 * time."* All three of those are here, and they are the same two controls used
 * a variable number of times: **add a tiebreaker between these two**, and
 * **place them by hand**.
 *
 * **One of these per dead heat, not per group.** A group of four can be level
 * at the top and level at the bottom as well; those are two decisions and the
 * entrants of one are never offered to the other.
 *
 * **Click the names in the order they place.** The same gesture as the swap on
 * the sheet above it and as the seeding list, on purpose: it works with a
 * keyboard, it works on a phone at a venue, and it cannot half-happen the way
 * a dropped drag can. No drag-and-drop, for the reason the teams board gives —
 * the people using this are holding a tablet in a hall.
 *
 * Deliberately **not** a free choice of who advances. It only ever offers the
 * entrants of one run the table itself could not separate, so neither control
 * can move somebody the record placed.
 */
export function TieSettler({
  tie,
  busy,
  onState,
  onClear,
  onAddTiebreak,
  onRemoveTiebreak,
}: {
  tie: BoardGroupTie;
  busy: boolean;
  onState: (entrantIds: string[]) => void;
  onClear: () => void;
  onAddTiebreak: (redEntrantId: string, whiteEntrantId: string) => void;
  onRemoveTiebreak: (matchId: string) => void;
}) {
  const [picked, setPicked] = React.useState<string[]>([]);

  // Over the whole group, not just this run: a stale order can outlive the tie
  // it was stated against, and still has to name people.
  const labelOf = (id: string) => tie.entrants.find((e) => e.id === id)?.label ?? id;
  const tied = tie.tiedIds.map((id) => ({ id, label: labelOf(id) }));
  const remaining = tied.filter((t) => !picked.includes(t.id));

  /**
   * Every pairing in this dead heat that has no daihyosen yet.
   *
   * A two-way has one, a three-way has three. Offering them by name is what
   * makes "add three matches, or two, or none" a series of ordinary choices
   * rather than a mode the app has to have a policy about.
   */
  const pairings: { red: { id: string; label: string }; white: { id: string; label: string } }[] =
    [];
  for (let i = 0; i < tied.length; i += 1) {
    for (let j = i + 1; j < tied.length; j += 1) {
      const has = tie.tiebreaks.some(
        (t) =>
          [t.redEntrantId, t.whiteEntrantId].includes(tied[i].id) &&
          [t.redEntrantId, t.whiteEntrantId].includes(tied[j].id)
      );
      if (!has) pairings.push({ red: tied[i], white: tied[j] });
    }
  }

  /** The daihyosen this run already has, fought or waiting. */
  const matches = tie.tiebreaks.length > 0 && (
    <ul className="space-y-1 text-xs">
      {tie.tiebreaks.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center gap-2">
          <span className="rounded border px-1.5 py-0.5 font-medium">{t.code}</span>
          <span className={t.winner === "red" ? "font-bold" : ""}>{t.redLabel}</span>
          <span className="text-muted-foreground">v</span>
          <span className={t.winner === "white" ? "font-bold" : ""}>{t.whiteLabel}</span>
          <span className="text-muted-foreground">
            {t.winner === "draw"
              ? "— hikiwake, so it settles nothing"
              : t.winner
                ? "— fought"
                : "— not fought yet"}
          </span>
          {/*
            Removable only while nothing has been written on it. The line
            `swapBracketEntrants` already draws: an unscored match is a plan and
            a scored one is a record.
          */}
          {!t.scored && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onRemoveTiebreak(t.id)}
              className="inline-flex items-center gap-1 text-xs underline underline-offset-4 disabled:opacity-50"
            >
              <Trash2 className="size-3" />
              remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );

  /** Add a daihyosen for a pairing that has none. */
  const adders = pairings.length > 0 && (
    <div className="flex flex-wrap items-center gap-1.5">
      {pairings.map((p) => (
        <button
          key={`${p.red.id}-${p.white.id}`}
          type="button"
          disabled={busy}
          onClick={() => onAddTiebreak(p.red.id, p.white.id)}
          className="inline-flex items-center gap-1.5 rounded-md border border-dashed px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
        >
          <Swords className="size-3.5" />
          {p.red.label} v {p.white.label}
        </button>
      ))}
    </div>
  );

  if (tie.state === "settled") {
    return (
      <div className="space-y-1.5 rounded-lg border p-3">
        <p className="text-sm">
          <span className="font-medium">Group {tie.label}</span> — shunin-determined order:{" "}
          <span className="font-medium">
            {tied.map((t, i) => `${i + 1}. ${t.label}`).join("   ")}
          </span>
        </p>
        <p className="text-xs text-muted-foreground">
          {tie.by ? `${tie.by.byEmail}, ${new Date(tie.by.at).toLocaleString()}. ` : ""}
          The pool table is unchanged — this decides which place each of them fills.
        </p>
        {matches}
        <button
          type="button"
          disabled={busy}
          onClick={onClear}
          className="inline-flex items-center gap-1.5 text-xs underline underline-offset-4 disabled:opacity-50"
        >
          <Undo2 className="size-3.5" />
          Remove it
        </button>
      </div>
    );
  }

  /**
   * Decided on the floor. The order is a fact now, so it is stated plainly and
   * there is no "record this order" button competing with it — but the panel
   * stays, because two things are still open: another pairing can be added, and
   * anybody sitting last **for not having fought** is there by default rather
   * than by result.
   */
  if (tie.state === "fought") {
    const absent = tied.filter(
      (t) =>
        !tie.tiebreaks.some(
          (m) =>
            (m.winner === "red" || m.winner === "white") &&
            [m.redEntrantId, m.whiteEntrantId].includes(t.id)
        )
    );
    return (
      <div className="space-y-2 rounded-lg border p-3">
        <p className="text-sm">
          <span className="font-medium">Group {tie.label}</span> — settled by the daihyosen:{" "}
          <span className="font-medium">
            {tied.map((t, i) => `${i + 1}. ${t.label}`).join("   ")}
          </span>
        </p>
        {matches}
        {absent.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {absent.map((t) => t.label).join(", ")} fought no tiebreaker, so{" "}
            {absent.length === 1 ? "is" : "are"} placed last. That is a default rather than a
            result — add another tiebreaker, or place them by hand below.
          </p>
        )}
        {pairings.length > 0 && (
          <>
            <p className="text-xs text-muted-foreground">Add another tiebreaker:</p>
            {adders}
          </>
        )}
        {absent.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {picked.map((id, index) => (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-1 text-xs font-medium"
                >
                  {index + 1}. {labelOf(id)}
                </span>
              ))}
              {remaining.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  disabled={busy}
                  onClick={() => setPicked((p) => [...p, t.id])}
                  className="rounded-md border border-dashed px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
                >
                  {picked.length + 1}. {t.label}?
                </button>
              ))}
            </div>
            <button
              type="button"
              // An order that contradicts a fought pairing is discarded by
              // `applyStatedOrder`, so this can only ever move a default.
              disabled={busy || picked.length !== tied.length}
              onClick={() => {
                onState(picked);
                setPicked([]);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              <Check className="size-3.5" />
              Record this order instead
            </button>
          </>
        )}
      </div>
    );
  }

  if (tie.state === "stale") {
    return (
      <div className="space-y-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
        <p className="text-sm font-medium">
          Group {tie.label} — the stated order no longer matches the pool result
        </p>
        <p className="text-xs text-muted-foreground">
          It placed {tied.map((t) => t.label).join(", ")}, and a score has been corrected since. The
          pool result is the source of truth, so the places it settled are blank again. Remove it,
          then give it again if it still stands.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={onClear}
          className="inline-flex items-center gap-1.5 text-xs underline underline-offset-4 disabled:opacity-50"
        >
          <Undo2 className="size-3.5" />
          Remove it
        </button>
      </div>
    );
  }

  // A tie with matches still to run is a table halfway through, not a tie.
  if (!tie.finished || tied.length < 2) return null;

  return (
    <div className="space-y-2 rounded-lg border border-warn/40 bg-warn/5 p-3">
      <p className="text-sm">
        <span className="font-medium">Group {tie.label}</span> is level between{" "}
        {tied.map((t) => t.label).join(", ")} — nothing in wins, points or losses separates them, so
        the places they qualify for are blank.
      </p>

      {matches}

      {pairings.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">
            {tie.tiebreaks.length > 0
              ? "Add another tiebreaker:"
              : "Fight it off with a tiebreaker — it is fought after every pool match, before the semifinals, and always has encho and hantei available:"}
          </p>
          {adders}
        </>
      )}

      <p className="text-xs text-muted-foreground">
        Or place them here. Click the names in the order they place; the pool table above is not
        changed either way, and a tiebreaker that gets fought decides it instead.
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        {picked.map((id, index) => (
          <span
            key={id}
            className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-1 text-xs font-medium"
          >
            {index + 1}. {labelOf(id)}
          </span>
        ))}
        {remaining.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={busy}
            onClick={() => setPicked((p) => [...p, t.id])}
            className="rounded-md border border-dashed px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
          >
            {picked.length + 1}. {t.label}?
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          // The whole dead heat, or nothing. A half-stated order is a second
          // undefined state to reason about, and the server refuses one too.
          disabled={busy || picked.length !== tied.length}
          onClick={() => {
            onState(picked);
            setPicked([]);
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          <Check className="size-3.5" />
          Record this order
        </button>
        {picked.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setPicked([])}
            className="text-xs underline underline-offset-4 disabled:opacity-50"
          >
            start over
          </button>
        )}
      </div>
    </div>
  );
}
