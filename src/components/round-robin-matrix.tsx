import * as React from "react";

import { SideSwatch } from "@/components/side-badge";
import { cn } from "@/lib/utils";
import type { RoundRobinGroup } from "@/types";

/**
 * A round-robin group as the program prints it: the matrix, then the order.
 *
 * Rows are players, the cell where two players cross holds the number of the
 * match they meet in, and Total Wins / Total Points are the last two columns.
 * Printed **blank**, because that is the point — this goes to the court table to
 * be filled in by hand, and the ranking is read off it afterwards.
 *
 * Shared by `/admin/brackets` and `/print/brackets`. The screen used to draw a
 * group as a column of match boxes, which is a shape the program has never used
 * and which answers a different question: a competitor looking at the matrix
 * finds their own row and reads across it to see everybody they have to fight.
 * A list of pairings makes them scan every line for their name.
 */
export function RoundRobinMatrix({
  group,
  entrants,
  showLabel,
  results,
  standings,
  statedOrder,
  matchHref,
  pickedId,
  onPick,
  disabled,
}: {
  group: RoundRobinGroup;
  entrants: Map<string, { label: string; dojoAbbrev: string; lineLabel?: string }>;
  /**
   * How each meeting went, keyed `"<redLabel>|<whiteLabel>"`.
   *
   * Keyed by the pair rather than by match number because a `SheetMatch`
   * carries labels and not entrant ids — the same assumption `BracketSheet`
   * already makes when it maps a slot to an entrant by label.
   *
   * Absent on paper. A printed table goes to the court table blank to be
   * filled in, exactly as the bracket beside it does.
   */
  results?: Map<string, { id: string; winner: "red" | "white" | "draw" }>;
  /**
   * Wins and ippons per entrant, for the two right-hand columns.
   *
   * Passed in from `groupStandings` rather than summed here, because the same
   * function decides who advances — see `PublicDraw.standings`.
   */
  standings?: Record<string, { wins: number; points: number; tied?: boolean }>;
  /**
   * The shunin's orders for this group — **a list, because a group can hold
   * more than one dead heat**, and each names the run it settles.
   *
   * **Decided by the caller, with `applyStatedOrder` — the same function that
   * fills `A1`.** Not re-derived here, for the reason `standings` is not summed
   * here: a second opinion about who came first, on the page a reader uses to
   * check who came first, is the worst bug this screen could have.
   *
   * Screen only. Absent on paper for the same reason `standings` is — a printed
   * sheet goes to the court table blank.
   */
  statedOrder?: {
    /** Runs a shunin's order decided, in the order it gave. */
    settled: string[][];
    /** Runs the daihyosen decided, with the codes of the matches that did it. */
    decided: { order: string[]; codes: string[] }[];
    /** Orders a corrected pool result has moved out from under. */
    stale: string[][];
  };
  /** Where tapping a fought cell goes. Screen only; paper has nowhere to tap. */
  matchHref?: (matchId: string) => string;
  /** Two groups on one sheet need naming; one does not. */
  showLabel?: boolean;
  /** Screen only: the entrant waiting to be swapped with the next one clicked. */
  pickedId?: string | null;
  /** Screen only. Absent — as it is in print — makes every name plain text. */
  onPick?: (entrantId: string) => void;
  disabled?: boolean;
}) {
  /**
   * `${row}|${column}` → the match number, and whether the *row* is red in it.
   *
   * Both cells of a pair carry the number, as the program prints it. Where the
   * number sits in the cell is what says which side that row fights on: high on
   * the left for red, low on the right for white. The number is in the box
   * twice and means something different in each — that is the convention the
   * printed sheet uses and the court table already reads.
   */
  /**
   * Who cannot be separated, and whether the group is even finished.
   *
   * `tied` is `groupStandings`' own flag, so this says exactly what the thing
   * that decides advancement thinks — it does not re-derive "level" from the
   * numbers on screen and risk a second opinion.
   */
  const tied = Object.keys(standings ?? {}).filter(
    (id) => group.entrantIds.includes(id) && standings?.[id]?.tied
  );
  const groupFinished =
    Boolean(results) && group.matchOrder.every((m) => results?.has(pairKey(m, entrants)));

  /** A column head and a match-order entry name the same person the same way. */
  const shortOf = (id: string) => {
    const entrant = entrants.get(id);
    return short(entrant?.label, entrant?.lineLabel);
  };

  const cell = new Map<string, { number: number; red: boolean }>();
  for (const match of group.matchOrder) {
    cell.set(`${match.redEntrantId}|${match.whiteEntrantId}`, {
      number: match.matchNumber,
      red: true,
    });
    cell.set(`${match.whiteEntrantId}|${match.redEntrantId}`, {
      number: match.matchNumber,
      red: false,
    });
  }

  return (
    <section className="print-keep mb-5">
      {showLabel && <h2 className="mb-1 text-sm font-bold italic">Group {group.label}</h2>}

      {/*
        A printed sheet carries this note at the top of the page, and without it
        the corner the number sits in reads as a typesetting accident.
      */}
      <p className="mb-1 text-[0.7rem] text-muted-foreground print:text-current">
        Each row is a player and each column their opponent. The match number sits{" "}
        <span className="font-medium">high on the left</span> when that row is red and{" "}
        <span className="font-medium">low on the right</span> when it is white.
      </p>

      <table className="w-full border-collapse border border-current text-xs">
        <thead>
          <tr>
            <th className="border border-current px-1 py-0.5" />
            <th className="border border-current px-1 py-0.5 text-left" />
            {group.entrantIds.map((id) => (
              <th key={id} className="border border-current px-1 py-0.5 text-center font-normal">
                {shortOf(id)}
              </th>
            ))}
            <th className="border-y border-r border-l-2 border-current px-1 py-0.5 text-center text-[10px] font-bold">
              Total Wins
            </th>
            <th className="border border-current px-1 py-0.5 text-center text-[10px] font-bold">
              Total Points
            </th>
          </tr>
        </thead>
        <tbody>
          {group.entrantIds.map((rowId, index) => {
            const swappable = Boolean(onPick) && !disabled;
            const name = (
              <>
                {entrants.get(rowId)?.label}{" "}
                <span className="ml-2 font-mono">{entrants.get(rowId)?.dojoAbbrev}</span>
              </>
            );

            return (
              <tr key={rowId}>
                <td className="border border-current px-1 py-1 text-center">
                  {String.fromCharCode(65 + index)}
                </td>
                <td
                  className={cn(
                    "border border-current px-1 py-1 whitespace-nowrap",
                    pickedId === rowId && "ring-2 ring-primary"
                  )}
                >
                  {swappable ? (
                    <button
                      type="button"
                      onClick={() => onPick!(rowId)}
                      className="w-full text-left hover:underline"
                    >
                      {name}
                    </button>
                  ) : (
                    name
                  )}
                </td>
                {group.entrantIds.map((columnId) => {
                  const meeting = rowId === columnId ? undefined : cell.get(`${rowId}|${columnId}`);

                  /**
                   * How this meeting went, from **this row's** side.
                   *
                   * The pair is written red-first, so the key is built in the
                   * order the match was drawn rather than the order the table
                   * happens to read — the same cell appears twice, once from
                   * each side, and both have to find the one result.
                   */
                  const rowLabel = entrants.get(rowId)?.label;
                  const columnLabel = entrants.get(columnId)?.label;
                  const outcome =
                    meeting && rowLabel && columnLabel
                      ? results?.get(
                          meeting.red
                            ? `${rowLabel}|${columnLabel}`
                            : `${columnLabel}|${rowLabel}`
                        )
                      : undefined;
                  const rowWon = outcome?.winner === (meeting?.red ? "red" : "white");
                  const mark = !outcome
                    ? ""
                    : outcome.winner === "draw"
                      ? "✕"
                      : rowWon
                        ? "W"
                        : "L";

                  return (
                    <td
                      key={columnId}
                      className={cn(
                        // `h-8` is what makes the corner readable: without a
                        // height to sit in, top and bottom are the same place.
                        "border border-current text-[0.9em] tabular-nums",
                        results ? "h-11 p-0" : "h-8 px-1 py-0.5",
                        meeting?.red === false
                          ? "text-right align-bottom"
                          : "text-left align-top",
                        // The diagonal: nobody fights themselves. A tint rather
                        // than a fill, so a copier still shows it.
                        rowId === columnId && "bg-current/10",
                        // Won in bold, lost dimmed. No new symbol for either:
                        // the pair reads as a pair, and it survives a copier
                        // where a colour would not.
                        //
                        // **A hikiwake is neither**, and the first version
                        // dimmed it — `rowWon` is false for a draw, so five
                        // drawn Freshman Youth pool matches all read as losses.
                        // The ✕ is the whole of what a draw says.
                        outcome &&
                          outcome.winner !== "draw" &&
                          (rowWon ? "font-bold" : "opacity-60")
                      )}
                      title={
                        meeting
                          ? `Match ${meeting.number} — ${entrants.get(rowId)?.label ?? "this row"} is ${
                              meeting.red ? "red" : "white"
                            }${
                              outcome
                                ? outcome.winner === "draw"
                                  ? ", hikiwake"
                                  : rowWon
                                    ? ", won"
                                    : ", lost"
                                : ""
                            }`
                          : undefined
                      }
                    >
                      {/*
                        **The number keeps its corner and the letter takes the
                        middle.** The corner is the printed sheet's convention
                        for which side a row fights on and it stays; the result
                        is what a reader is scanning for, so it is large and
                        centred rather than tucked in beside a two-digit number.

                        On screen the tasuki is also said outright, with the
                        same swatch the rest of the app uses — position alone is
                        a convention you have to have been told.
                      */}
                      {results ? (
                        <Cell
                          {...(meeting ? { meeting } : {})}
                          mark={mark}
                          {...(outcome && matchHref ? { href: matchHref(outcome.id) } : {})}
                        />
                      ) : (
                        (meeting?.number ?? "")
                      )}
                    </td>
                  );
                })}
                {/*
                  Filled from `groupStandings`, which is also what decides who
                  advances — see the prop. Blank until something has been
                  recorded, so a printed sheet still goes out empty.
                */}
                <td className="border-y border-r border-l-2 border-current px-1 py-1 text-center font-bold tabular-nums">
                  {standings?.[rowId]?.wins ?? ""}
                </td>
                <td className="border border-current px-1 py-1 text-center tabular-nums">
                  {standings?.[rowId]?.points ?? ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/*
        **The tie, said out loud.** `groupStandings` has always known — it flags
        every row it cannot separate — and `resolveRef` has always refused to
        fill a slot from one, deliberately: *"a dead heat at the qualifying line
        is a decision for the shunin, not for a sort order."* What was
        missing is that nothing ever *said* so, and the finals block below simply
        showed two empty boxes.

        Only once the group is actually finished: a tie with matches still to
        run is not a tie yet, it is a table halfway through.
      */}
      {tied.length > 1 && groupFinished && (
        <p className="mt-1 rounded-md border border-warn/40 bg-warn/5 px-2 py-1.5 text-xs">
          <span className="font-bold">
            {tied.length === 2 ? "Tied" : `${tied.length}-way tie`}
          </span>{" "}
          — {tied.map((id) => entrants.get(id)?.label ?? id).join(", ")} cannot be separated on
          wins, points or losses
          {statedOrder?.decided.length
            ? ", so it was fought off."
            : statedOrder?.settled.length
              ? ", so the shunin placed them."
              : ", so the places they qualify for stay blank until an organizer settles it."}
        </p>
      )}

      {/*
        **What the daihyosen decided.** The organizer's ask, 2026-08-26: *"after
        the match or order is determined, the text here should be updated to
        either show the match results or the shunin-determined order."* Without
        this the matrix went on saying the places "stay blank until an organizer
        settles it" after somebody had gone out and settled it on the floor.

        The code, not the scoreline: the result is a row on `/scores` and a cell
        nowhere, because the matrix is the record of the **pool** and a
        tiebreaker is a layer over it. What belongs here is which match answered
        the question and what the answer was.
      */}
      {statedOrder?.decided.map((run) => (
        <p
          key={run.order.join("-")}
          className="mt-1 rounded-md border border-border bg-muted/40 px-2 py-1.5 text-xs"
        >
          <span className="font-bold">
            Settled by {run.codes.length === 1 ? "tiebreaker" : "tiebreakers"}{" "}
            {run.codes.join(", ")}
          </span>{" "}
          — {run.order.map((id, index) => `${index + 1}. ${entrants.get(id)?.label ?? id}`).join("  ")}
        </p>
      ))}

      {/*
        **The order the shunin gave, said next to the table and not inside it.**
        *"Leave the pool results as is, and instead add a line."* The matrix
        above still prints what the pool did — the tie is still a tie, and the
        Total columns are untouched — and this is the separate layer that
        decides which slot each of them fills.

        Nothing here is derived: `applied` and `stale` come from
        `applyStatedOrder` on the server. A stale order says so rather than
        disappearing, because an organizer who stated one and then corrected a
        score needs to know their decision is no longer the thing deciding.
      */}
      {statedOrder?.settled.map((run) => (
        <p
          key={run.join("-")}
          className="mt-1 rounded-md border border-border bg-muted/40 px-2 py-1.5 text-xs"
        >
          <span className="font-bold">Shunin-determined order</span> —{" "}
          {run.map((id, index) => `${index + 1}. ${entrants.get(id)?.label ?? id}`).join("  ")}
        </p>
      ))}

      {statedOrder?.stale.map((run) => (
        <p
          key={run.join("-")}
          className="mt-1 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1.5 text-xs"
        >
          <span className="font-bold">A stated order no longer matches the pool result</span> — it
          placed {run.map((id) => entrants.get(id)?.label ?? id).join(", ")}, and a score has been
          corrected since, so the table decides again and the places it settled are blank.
        </p>
      ))}

      <p className="mt-1 text-xs">
        <span className="font-bold">Match Order: (Red-White)</span>{" "}
        {group.matchOrder
          .map(
            (m) =>
              `${m.matchNumber}: ${shortOf(m.redEntrantId)}-${shortOf(m.whiteEntrantId)}`
          )
          .join(", ")}
      </p>
    </section>
  );
}

/**
 * Surname only, which is what the printed match order uses.
 *
 * `lineLabel` wins when the caller has one. A column head reading "Kasai"
 * twice is the pool table's version of the ambiguity `junctionNames` fixes on
 * the bracket beside it, and the public pages pass the same answer to both so
 * the two cannot disagree. The organizer's screen has no index to build one
 * from and falls through to the surname, as it always has.
 *
 * The fallback takes the **last** whitespace token where `surnameOf` splits
 * after the first. They agree on every name this app registers and differ on a
 * surname of several words; the printed match order has used this form since
 * before either rule existed and is left alone rather than quietly restyled.
 */
export function short(label: string | undefined, lineLabel?: string): string {
  if (lineLabel) return lineLabel;
  if (!label) return "—";
  const parts = label.trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : label;
}

/**
 * One meeting: the number in its corner, the result in the middle.
 *
 * The corner is load-bearing and is the printed sheet's own convention — high
 * on the left when this row is red, low on the right when it is white — so it
 * stays exactly where it was. What changes is that the **result no longer
 * shares that corner**: a reader scanning a table for who won was reading a
 * letter the size of a match number, tucked wherever the number happened to be.
 *
 * The swatch is screen-only company for the corner, not a replacement: the same
 * `SideSwatch` the score sheet and the brackets use, so which tasuki a row wore
 * is legible without knowing the convention.
 */
function Cell({
  meeting,
  mark,
  href,
}: {
  meeting?: { number: number; red: boolean };
  mark: string;
  href?: string;
}) {
  if (!meeting) return null;

  const body = (
    <>
      <span
        className={cn(
          "absolute inline-flex items-center gap-1 text-[0.7rem] leading-none opacity-80",
          meeting.red ? "left-1 top-1" : "right-1 bottom-1"
        )}
      >
        <SideSwatch side={meeting.red ? "red" : "white"} className="size-2" />
        {meeting.number}
      </span>
      <span className="text-base leading-none font-bold">{mark}</span>
    </>
  );

  const shape = "relative flex h-full w-full items-center justify-center";
  return href ? (
    <a href={href} className={cn(shape, "hover:bg-accent")}>
      {body}
    </a>
  ) : (
    <span className={shape}>{body}</span>
  );
}

/** The `redLabel|whiteLabel` key a `results` map is built with. */
function pairKey(
  meeting: { redEntrantId: string; whiteEntrantId: string },
  entrants: Map<string, { label: string }>
): string {
  return `${entrants.get(meeting.redEntrantId)?.label}|${entrants.get(meeting.whiteEntrantId)?.label}`;
}
