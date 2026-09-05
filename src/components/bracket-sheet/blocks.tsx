/**
 * One block of a draw, and the converging splits above the final.
 *
 * Split out of `bracket-sheet.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { bracketDiagram } from "@/lib/brackets";
import { cn } from "@/lib/utils";
import { Advance, Rule, STAGE_NAME, SlotName, printedNumber } from "./marks";
import { COLUMN_WIDTH, FIRST_COLUMN_WIDTH, NAME_WIDTH, PRINT_COLUMN_WIDTH, PRINT_NAME_WIDTH, PRINT_ROW, ROW, type SheetEntrant, type SheetMatch } from "./sheet";

export function Block({
  divisionId,
  matches,
  byLabel,
  pickedId,
  onPick,
  disabled,
  mirror,
  scale = 1,
  surface = "card",
  matchHref,
  print: forPrint,
}: {
  divisionId: string;
  matches: SheetMatch[];
  byLabel: Map<string, SheetEntrant>;
  /** See `BracketSheet`. Absent in print and on the organizer's seeding board. */
  matchHref?: (matchId: string) => string;
  /** What the frozen entry column paints itself. See `BracketSheet`. */
  surface?: "card" | "background";

  pickedId?: string | null;
  onPick?: (entrantId: string) => void;
  disabled?: boolean;
  /**
   * Grows leftward from a name column on the right, instead of rightward from
   * one on the left — the right-hand half of `ConvergingSplits`.
   *
   * Pure arithmetic, same as everything else here: nothing is measured or
   * transformed, every box's `left` is `widthNum - left - itsOwnWidth` instead
   * of `left`, which is the reflection of its right edge. `bracketDiagram`
   * itself never sees this — it always lays a tree out left to right, and
   * mirroring is entirely this component's rendering choice.
   */
  mirror?: boolean;
  /**
   * Shrinks `NAME_WIDTH`, `COLUMN_WIDTH` and `ROW` together — set by
   * `ConvergingSplits` so two blocks side by side still fit `PAGE_WIDTH`.
   * 1 everywhere else: a single block already had the whole sheet to work
   * with, and nothing sized it down before this existed.
   */
  scale?: number;
  /**
   * The sheet as the program prints it, which says less rather than more.
   *
   * Two things come off. The **round header** — a screen's way of counting
   * where it is in a draw, and on paper the tree already shows that. And the
   * **match code on a named junction**: `FYFinal Final` and `JYSF1 SF` say the
   * same word twice, and a printed program that names the final twice is
   * reading like a debug label. Ordinary junctions keep their code, because on
   * an unnamed one it is the only thing identifying the match at the court
   * table.
   */
  print?: boolean;
}) {
  const diagram = bracketDiagram(divisionId, matches);
  const byId = new Map(matches.map((m) => [m.id, m]));

  if (!diagram.rows) return null;

  const nameWidth = (forPrint ? PRINT_NAME_WIDTH : NAME_WIDTH) * scale;
  const columnWidth = (forPrint ? PRINT_COLUMN_WIDTH : COLUMN_WIDTH) * scale;

  /**
   * The first junction column is **short**, the rest are full width.
   *
   * A first-round junction joins two names that are already next to each other,
   * and a 6rem run of line between them made it hard to see which two the
   * bracket had paired — the organizer's *"the R1 lines can be a lot shorter…
   * so that it's easier to see which matches"*. Every later column still needs
   * its width, because that is where the winner's name is written.
   *
   * Print keeps one width for all of them: its columns are already 1.7rem, the
   * lines are short by construction, and the printed sheet is a fixed page
   * whose fit has been checked against the real program.
   */
  const firstColumnWidth = forPrint ? columnWidth : FIRST_COLUMN_WIDTH * scale;
  const widthOf = (column: number) => (column === 0 ? firstColumnWidth : columnWidth);
  const xOfNum = (column: number) =>
    column === 0 ? nameWidth : nameWidth + firstColumnWidth + columnWidth * (column - 1);
  const row = (forPrint ? PRINT_ROW : ROW) * scale;
  const yOf = (rows: number) => `${row * rows}rem`;

  const widthNum = xOfNum(diagram.columns + 1);
  /** The winner's line needs somewhere to go past the last junction. */
  const width = `${widthNum}rem`;
  /** A box's mirrored `left`, from its unmirrored `left` and its own width. */
  const reflect = (left: number, boxWidth: number) => (mirror ? widthNum - left - boxWidth : left);

  /**
   * The entry column stays put while the rounds scroll under it.
   *
   * The organizer's addition, and it is what makes the surname on an advancing
   * line safe: whatever you scroll to, the whole name and its dojo are still on
   * screen to the left of it.
   *
   * **Screen only, and only unmirrored.** `position: sticky` needs the names to
   * be a box in flow rather than absolutely positioned siblings of the lines, so
   * the block splits into two panes — names, then everything else — and every
   * `left` in the second pane loses `nameWidth`. Print skips all of it: the
   * printed sheet is sized to the page and is deliberately not a scroll
   * container, so there is nothing for a sticky column to do, and `mirror` only
   * ever happens in print (`ConvergingSplits`).
   */
  const sticky = !forPrint && !mirror;
  /** What the second pane's coordinates are shifted by. 0 when there is one pane. */
  const pane = sticky ? nameWidth : 0;
  /** A box's left edge **within the pane it is drawn in**. */
  const at = (left: number, boxWidth: number) => reflect(left, boxWidth) - pane;

  return (
    // Scrollable on a screen, and **not a scroll container at all** on the
    // printed sheet. `overflow-x: auto` draws a scrollbar track whenever the
    // reader's system is set to always show scrollbars, even with nothing to
    // scroll — which put a grey bar under every split of the printed brackets.
    // The sheet is sized to fit the page, so there is nothing for it to do.
    <div className={forPrint ? "" : "overflow-x-auto pb-1"}>
      <div style={{ width }} className={cn("min-w-max", sticky && "flex")}>
        {/*
          The frozen pane: the names, and nothing else. It has to be opaque, or
          the rounds scroll visibly through the names — which is why `surface`
          is a named prop rather than something clever with `inherit`.
        */}
        {sticky && (
          <div
            style={{ width: `${nameWidth}rem` }}
            className={cn(
              "sticky left-0 z-10 shrink-0",
              surface === "card" ? "bg-card" : "bg-background"
            )}
          >
            <div className="mb-1 h-4" />
            <div style={{ height: yOf(diagram.rows) }} className="relative">
              {diagram.slots.map((slot) => (
                <SlotName
                  key={`${slot.matchId}-${slot.side}`}
                  slot={slot}
                  left={0}
                  width={nameWidth}
                  height={row}
                  top={yOf(slot.row)}
                  entrant={byLabel.get(slot.label)}
                  {...(matchHref ? { matchHref } : {})}
                  {...(byId.get(slot.matchId)?.winner === slot.side ? { won: true } : {})}
                  {...(pickedId != null ? { pickedId } : {})}
                  {...(onPick ? { onPick } : {})}
                  {...(disabled ? { disabled } : {})}
                />
              ))}
            </div>
          </div>
        )}

        <div
          className={cn(sticky && "relative shrink-0")}
          {...(sticky ? { style: { width: `${widthNum - nameWidth}rem` } } : {})}
        >
        {/*
          Numbered, never named. Naming a column "Final" because it is last is a
          guess that goes wrong exactly where it matters: a four-split division
          ends with two split semifinals, a final and a third-place match all at
          the same depth, and calling that column "Final" is four wrong labels.
          Each junction carries its own stage instead, which comes from the draw
          rather than from where it landed on the page.
        */}
        {!forPrint && (
        <div className="relative mb-1 h-4">
          {Array.from({ length: diagram.columns }, (_, i) => i + 1).map((column) => (
            <p
              key={column}
              style={{
                left: `${at(xOfNum(column - 1), widthOf(column - 1))}rem`,
                width: `${widthOf(column - 1)}rem`,
              }}
              // Dimmed by opacity rather than by a muted colour: a grey set in
              // the theme prints grey, and a copier drops it.
              className="absolute text-center text-[10px] opacity-60"
            >
              {/*
                "R1", and **one number**. It used to read "Round 1 4" — the
                round, then how many matches were in it — which the organizer
                read as two numbers for one column and could not tell apart.
                The count is not what a header is for.
              */}
              R{column}
            </p>
          ))}
        </div>
        )}

        <div style={{ height: yOf(diagram.rows) }} className="relative">
          {/* Drawn in the frozen pane instead, when there is one. */}
          {!sticky &&
            diagram.slots.map((slot) => (
              <SlotName
                key={`${slot.matchId}-${slot.side}`}
                slot={slot}
                left={reflect(0, nameWidth)}
                width={nameWidth}
                height={row}
                top={yOf(slot.row)}
                entrant={byLabel.get(slot.label)}
                {...(matchHref ? { matchHref } : {})}
                {...(byId.get(slot.matchId)?.winner === slot.side ? { won: true } : {})}
                {...(forPrint ? { print: forPrint } : {})}
                {...(pickedId != null ? { pickedId } : {})}
                {...(onPick ? { onPick } : {})}
                {...(disabled ? { disabled } : {})}
              />
            ))}

          {diagram.joins.map((join) => {
            const match = byId.get(join.id);
            const top = Math.min(join.redY, join.whiteY);
            const codeWidth = xOfNum(join.column) - pane;

            return (
              <React.Fragment key={join.id}>
                {/* The two lines coming in, then the bar that joins them. */}
                {/*
                  Measured between the two columns rather than multiplied by a
                  single width — the first column is shorter than the rest, so
                  `columnWidth × columns` stopped being the distance.
                */}
                <Rule
                  left={at(xOfNum(join.redFrom), xOfNum(join.column) - xOfNum(join.redFrom))}
                  width={xOfNum(join.column) - xOfNum(join.redFrom)}
                  top={yOf(join.redY)}
                />
                <Rule
                  left={at(xOfNum(join.whiteFrom), xOfNum(join.column) - xOfNum(join.whiteFrom))}
                  width={xOfNum(join.column) - xOfNum(join.whiteFrom)}
                  top={yOf(join.whiteY)}
                />
                <span
                  aria-hidden
                  style={{
                    left: `${at(xOfNum(join.column), 0)}rem`,
                    top: yOf(top),
                    height: yOf(Math.abs(join.redY - join.whiteY)),
                  }}
                  className="absolute -ml-0.5 w-0.5 bg-current"
                />

                {/*
                  A **bye written again where it joins.**

                  Somebody who drew a bye is a leaf whose line runs straight
                  across two or more columns, and at the far end of it the
                  junction gives no clue who is standing there — the organizer's
                  *"write their name again on the R2 so it's easier to see who's
                  going to play"*. Only for a line that actually travels: a
                  first-round name is already an inch away from its own
                  junction.
                */}
                {!forPrint &&
                  (["red", "white"] as const).map((side) => {
                    const from = side === "red" ? join.redFrom : join.whiteFrom;
                    if (from !== 0 || join.column < 2) return null;
                    const slot = diagram.slots.find(
                      (s) => s.matchId === join.id && s.side === side
                    );
                    const entrant = slot && byLabel.get(slot.label);
                    if (!slot || !entrant) return null;
                    return (
                      <Advance
                        key={`bye-${join.id}-${side}`}
                        left={at(xOfNum(join.column - 1), widthOf(join.column - 1))}
                        width={widthOf(join.column - 1)}
                        top={yOf(side === "red" ? join.redY : join.whiteY)}
                        label={slot.label}
                        entrant={entrant}
                        // The same mark an advancing winner carries: which
                        // corner they take in the match they are waiting for.
                        // Without it a bye read as a different kind of thing
                        // from the name on the line beside it.
                        side={side}
                      />
                    );
                  })}

                {/*
                  Who won, written along the line they leave on — which is what
                  a court table does to the paper sheet with a pen, and the
                  whole of what this junction gained.

                  Screen only. `forPrint` never sets `winner`, so this cannot
                  appear on paper even if a caller passed one: the printed sheet
                  goes to the court table blank, on purpose.
                */}
                {!forPrint && join.advance && (
                  <Advance
                    left={at(xOfNum(join.column), widthOf(join.column))}
                    width={widthOf(join.column)}
                    top={yOf(join.y)}
                    label={join.advance.label}
                    entrant={byLabel.get(join.advance.label)}
                    {...(join.advance.side ? { side: join.advance.side } : {})}
                    {...(matchHref ? { href: matchHref(join.id) } : {})}
                  />
                )}

                {/*
                  A junction with nothing after it — the final, the third-place
                  match, a split's own last match — draws the line its winner
                  leaves on. On the printed sheet that is the blank the result
                  gets written on at the court table.
                */}
                {join.root && (
                  <Rule
                    left={at(xOfNum(join.column), widthOf(join.column))}
                    width={widthOf(join.column)}
                    top={yOf(join.y)}
                  />
                )}

                <span
                  style={{ left: `${mirror ? reflect(0, codeWidth) : 0}rem`, width: `${codeWidth}rem`, top: yOf(join.y) }}
                  className={cn(
                    "absolute -translate-y-1/2 text-[10px] leading-tight",
                    // Hugging the join either way: unmirrored, the join sits
                    // to this label's right, so the text pushes right against
                    // it; mirrored, the join is to its left instead.
                    mirror ? "pl-1.5 text-left" : "pr-1.5 text-right"
                  )}
                >
                  {/* Named junctions print as their name alone: "Final",
                      not "FYFinal Final". The code stays on screen, where it
                      is what an organizer quotes into the Match Board. */}
                  {!(forPrint && match && STAGE_NAME[match.stage]) && (
                    <span className="font-mono tabular-nums">
                      {/*
                        On paper the number alone, as the program prints it:
                        the sheet's own heading already says Men's Kyu and
                        court A, so "MKA4" repeats both at every junction. The
                        screen keeps the whole code, which is what an organizer
                        quotes into the Match Board and hears over the radio.
                      */}
                      {forPrint ? printedNumber(match?.code) : match?.code}
                    </span>
                  )}
                  {/*
                    **Not when the code already says it.** `matchCode` names the
                    last matches instead of numbering them — "M12Final",
                    "MKSF1" — so printing the stage beside the code read
                    "M12Final Final" and "MKSF1 SF". Print had a rule for this
                    already and the screen did not.
                  */}
                  {match &&
                    STAGE_NAME[match.stage] &&
                    !match.code.toLowerCase().includes(STAGE_NAME[match.stage].toLowerCase()) && (
                      <span className={cn("font-medium", !forPrint && "ml-1")}>
                        {STAGE_NAME[match.stage]}
                      </span>
                    )}
                  {/*
                    Two marks, screen only, and neither exists on paper: a
                    printed sheet is a snapshot taken before the day started,
                    so "on now" would be a lie by the time anybody read it.
                  */}
                  {!forPrint && match?.movedFrom && (
                    <span
                      title={`Drawn on court ${match.movedFrom}, being fought on court ${match.court}`}
                      className="ml-1 font-medium text-primary"
                    >
                      →{match.court}
                    </span>
                  )}
                  {!forPrint && match?.live && (
                    <span
                      title="On now"
                      aria-label="On now"
                      className="ml-1 inline-block size-1.5 rounded-full bg-primary align-middle"
                    />
                  )}
                </span>
              </React.Fragment>
            );
          })}
        </div>
        </div>
      </div>
    </div>
  );
}
