/**
 * The sheet itself: its measurements and the page it draws.
 *
 * Split out of `bracket-sheet.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { RoundRobinMatrix } from "@/components/round-robin-matrix";
import { bracketBlocks, bracketDiagram, knockoutMatches, type TreeBlock, type TreeMatch } from "@/lib/brackets";
import type { CourtId, MatchStage, RoundRobinGroup } from "@/types";
import { Block } from "./blocks";

/**
 * A single-elimination draw, drawn — names down the left, lines to the right.
 *
 * Shared by the organizer's screen at `/admin/brackets` and the printed sheet at
 * `/print/brackets`, for the same reason `ScoreSheet` is shared by the two
 * screens that score a match: two implementations of "who does this person
 * meet" is two answers to it, and the one that matters is whichever the person
 * holding the paper is looking at. The printed sheet is what a competitor reads
 * to find themselves, so it is the one that has to be right, and the way to keep
 * it right is for the screen to be the same component.
 *
 * The geometry is `bracketDiagram`, which is pure and checked by
 * `npm run verify:brackets`. Nothing here measures anything: every position is
 * arithmetic done before render, so the sheet is correct in the HTML the server
 * sends and needs no JavaScript to be correct on paper.
 *
 * Print is the tighter constraint and drives the whole design — black on white,
 * Letter with a half-inch margin, and it gets photocopied. The lines are
 * `bg-current`, so they take the colour of whatever they sit in: the theme's
 * foreground on screen, and the `text-black` of a print sheet on paper. There is
 * no fill anywhere, because a copier drops fills.
 */

export interface SheetMatch extends TreeMatch {
  /** "MK A3", "MSFinal" — the number printed at the junction. */
  code: string;
  stage: MatchStage;
  court: CourtId;
  /**
   * Being fought right now. Screen only, and a **mark rather than a sentence**
   * — the junction has room for a dot and the page has a "Changes today"
   * section for words.
   */
  live?: boolean;
  /**
   * Where it was drawn, when that is not where it is being fought.
   *
   * The junction keeps its code — `codesFor` numbers by the drawn court on
   * purpose, so a move never renames a match under the people looking for it —
   * and gains the destination court instead. The full sentence is `Changes`.
   */
  movedFrom?: CourtId;
}

/** Enough of an entrant to decorate the line with their name. */
export interface SheetEntrant {
  id: string;
  label: string;
  dojoAbbrev: string;
  /** A team's name already names its clubs — see the dojo column in `Name`. */
  kind?: "individual" | "team";
  /** "4 Dan". Screen only — the printed sheet carries name and dojo. */
  rankLabel?: string;
  /**
   * `label` is already in its published form — do not shorten it again.
   *
   * The public pages abbreviate with the whole tournament in view, so
   * "Tatsu Kasai" may be published *whole* precisely because a Tatsuya
   * Kasai exists and one letter would not separate them. `shortName` cannot
   * know that and would turn it back into "T. Kasai", undoing the only thing
   * telling the two apart. So the server says when it has already decided.
   *
   * Absent on `/admin/brackets` and `/print/brackets`, which hold raw labels
   * and shorten them here as they always have.
   */
  labelIsFinal?: boolean;
  /**
   * What to write along the line this entrant advances on, when the surname
   * alone will not do.
   *
   * `junctionNames` decides it: the surname while it is unambiguous in this
   * draw, and the published short form when two entrants share one. Carried
   * rather than derived, because only the server has the index that knows what
   * the published short form is. Absent means `surnameOf`, which is what the
   * organizer's screen and the printed sheet still use.
   */
  lineLabel?: string;
  priorPlace?: 1 | 2 | 3;
  /**
   * Drawn, and did not turn up.
   *
   * Struck through rather than removed, on paper as on screen. The sheet is
   * the record of who was drawn, and a name that vanishes from it leaves a
   * court table wondering whether the draw was wrong; a name with a line
   * through it tells them the match above it is a walkover.
   */
  withdrawn?: { reason: string };
}

/**
 * Row height, and the two column widths, in `rem`.
 *
 * Fixed rather than measured. **The two media no longer share the widths** —
 * paper has its own pair below, and the screen's junction
 * column is wider than paper's because it carries a name paper does not. Height
 * is still shared: sixteen entrants in one split is 28rem tall, inside a Letter
 * page, and the largest division on a full card is 41 entrants across four
 * splits, so the real sheets sit well under it.
 *
 * The name column is sized off the longest name actually registered — "Georgie
 * Delacroix de la Rosa" — rather than off a round number, because a truncated
 * name on a bracket is a competitor who cannot find themselves on it. Anything
 * longer still truncates rather than reflowing: a name box that grows a second
 * line would break the one-row-per-entrant rule the whole layout rests on.
 */
export const ROW = 1.75;

/**
 * And on paper, where the page has a bottom.
 *
 * The program fits Men’s Kyu and Men’s 1–2 Dan on one sheet — fifty people, two
 * divisions, four courts — and it does it by giving each name a row barely
 * taller than the type in it. 1.35rem against a 10px name is that, and it is
 * what lets two divisions share a page instead of each taking one and leaving
 * half of it white.
 */
export const PRINT_ROW = 1.35;
export const NAME_WIDTH = 14;

/**
 * A junction column on screen: 6rem, widened from 4.5.
 *
 * It used to hold a two-digit number and two short lines. It now also holds the
 * winner's surname, written along the outgoing line the way a court table
 * writes it on paper. Measured against the sample draw, whose deepest
 * division is Men's Senior at five rounds — so six columns:
 *
 *   - 4.5rem, no names:    `14 + 4.5 × 6` = 41rem / 656px
 *   - **6rem, surnames:    `14 + 6 × 6`   = 50rem / 800px**
 *   - 15rem, full names:   `14 + 15 × 6`  = 104rem / 1664px
 *
 * Full names would roughly triple the sheet, so the line carries the surname
 * and the **entry column freezes while the rounds scroll** — the whole name and
 * its dojo are never off screen, which is what makes shortening the line safe
 * rather than lossy. See `surnameOf` and `sticky` in `Block`.
 *
 * `PRINT_COLUMN_WIDTH` is deliberately untouched: paper carries no result at
 * all, so it has nothing to make room for.
 */
export const COLUMN_WIDTH = 6;

/**
 * And the first one, which carries no name — 2.75rem.
 *
 * A round-one junction joins two adjacent names and writes its winner in the
 * *next* column along, so it needs room for a match code and two short lines
 * and nothing else. Full width there made the leaf lines long enough that the
 * pairing was hard to read on a phone.
 */
export const FIRST_COLUMN_WIDTH = 2.75;

/**
 * The same three measurements, for paper.
 *
 * A screen scrolls and a page does not, so the printed sheet spends its width
 * where a reader needs it: **the name column keeps almost all of its size while
 * the junction columns give up two thirds of theirs.** A junction column holds
 * a two-digit number and two short lines; a name column holds "Rajagopalan
 * Subrahmanian" and a dojo, and the first version of this sheet scaled both
 * together until the names read "Vandermee… SUM".
 *
 * The program does the same thing by hand: page 18 fits four splits of ten
 * across one portrait page with every name whole, because its brackets are
 * mostly name column and its connecting lines are short.
 */
export const PRINT_NAME_WIDTH = 12.2;
export const PRINT_COLUMN_WIDTH = 1.7;

/**
 * The middle column of a split division: `PrintFinals`, which is lines.
 *
 * `w-16` in rem. It used to be a whole block with a name column in it, whose
 * slots read "Winner of A" — a placeholder as wide as a person's name, costing
 * the two real brackets five rem between them and standing exactly where the
 * lines needed to meet.
 */
const FINALS_COLUMN_WIDTH = 4;

/**
 * The height of a split heading and the space under it, in `rem`.
 *
 * `Split A  Court A` is `text-sm` — a 1.25rem line — and the section stacks it
 * on the block with `space-y-1.5`. It is written down because the finals
 * column has to know where a block starts to know where its winner line is.
 */
const SPLIT_HEADING = 1.625;

export function BracketSheet({
  divisionId,
  matches,
  entrants,
  groups,
  pickedId,
  onPick,
  disabled,
  surface = "card",
  matchHref,
  standings,
  statedOrders,
  print,
}: {
  divisionId: string;
  matches: SheetMatch[];
  entrants: SheetEntrant[];
  /**
   * Wins and ippons per entrant, for a group division's two total columns.
   *
   * Computed by the caller with `groupStandings` — the same function that
   * decides who advances — rather than summed here, so the number a reader adds
   * up and the number that fills a slot cannot disagree.
   */
  standings?: Record<string, { wins: number; points: number; tied?: boolean }>;
  /**
   * The shunin's order per group label, where a tie was settled without a match.
   *
   * Screen only, and guarded below rather than inherited: `standings` reaches
   * the matrix only when `!print`, but `groups` is passed to print as well, so
   * an order living on the group would otherwise appear on a court sheet. Paper
   * goes to the table blank
   */
  statedOrders?: Record<
    string,
    { settled: string[][]; decided: { order: string[]; codes: string[] }[]; stale: string[][] }
  >;
  /**
   * Set for a round-robin or seeded division. The sheet is then the printed
   * matrix — or matrices — followed by the bracket the table feeds, rather than
   * one bracket per split.
   */
  groups?: RoundRobinGroup[];
  /** Screen only: the entrant waiting to be swapped with the next one clicked. */
  pickedId?: string | null;
  /** Screen only. Absent — as it is in print — makes every name plain text. */
  onPick?: (entrantId: string) => void;
  disabled?: boolean;
  /**
   * What the sheet is sitting on, so the frozen entry column can be opaque.
   *
   * **Named rather than inherited, because `bg-inherit` does not work here.**
   * `background-color: inherit` takes the parent's *computed* value, so it only
   * carries a colour down when every ancestor in between also inherits — and
   * the divs between this component and the coloured one do not. It was tried,
   * and it computed to `rgba(0, 0, 0, 0)`: the lines would have scrolled
   * visibly through the names.
   *
   * The two real answers differ in both themes (`--card` is white on a
   * near-white `--background` in light, and lighter than it in dark), so one
   * hardcoded token would be wrong on one screen. The public draw sits on a
   * card; `/admin/brackets` sits on the page.
   */
  surface?: "card" | "background";
  /**
   * Where tapping a name goes, given the match that name feeds.
   *
   * The public draw hands back `#match-<id>`, which opens that match without
   * leaving the page and is an address somebody can send to a clubmate.
   * `/admin/brackets` passes `onPick` instead and gets swap-to-seed behaviour;
   * `/print/brackets` passes neither and gets plain text on paper.
   */
  matchHref?: (matchId: string) => string;
  /**
   * A split division converges to the middle of the sheet rather than running
   * down the page. A single stacked column of splits is right for
   * a screen scrolled top to bottom; the printed program never did that, and
   * a real program's Men's 4 Dan+ and Teams are two courts each
   * side of a shared Final, not four blocks in a row. Screen keeps the stack —
   * it is the layout somebody drags cards against — so this only changes
   * anything when it is explicitly asked for.
   */
  print?: boolean;
}) {
  const byLabel = new Map(entrants.map((e) => [e.label, e]));
  const draw = (subset: SheetMatch[], mirror?: boolean, scale?: number) => (
    <Block
      divisionId={divisionId}
      matches={subset}
      byLabel={byLabel}
      surface={surface}
      {...(matchHref ? { matchHref } : {})}
      {...(print ? { print } : {})}
      {...(pickedId != null ? { pickedId } : {})}
      {...(onPick ? { onPick } : {})}
      {...(disabled ? { disabled } : {})}
      {...(mirror ? { mirror } : {})}
      {...(scale != null ? { scale } : {})}
    />
  );

  /**
   * A group division is a table *and* a bracket, both on the one sheet.
   *
   * The matrix decides who is 1st and 2nd; the bracket under it is where the
   * division is actually decided, and stopping at the matrix leaves the sheet
   * short of the match everybody came to watch. Both shapes do this —
   * Girls Senior Youth is the matrix with `1 — Final* — 2` beneath it, and
   * Women's Senior is the seeding table with `Seed #` 1/4 and 3/2 meeting at
   * SF1 and SF2.
   */
  if (groups?.length) {
    const knockout = knockoutMatches(matches);

    /**
     * Who won each meeting, keyed by the pair of labels.
     *
     * Built here because this is where both halves are in hand — the matrix
     * knows entrant ids and a `SheetMatch` knows labels, and `byLabel` above
     * already treats a label as an entrant's key.
     *
     * **Never on paper.** The printed table goes to the court table blank for
     * the same reason the printed bracket does; `print` builds no winners
     * either, so this is the second of two independent guards.
     *
     * **Pool and seeding matches only, and the key is why.** Two people from
     * one group can meet twice — once in the pool and again in the final that
     * the pool feeds — and a key built from their two labels is the same key
     * both times, so the later match silently overwrote the earlier one. Found
     * live: a Freshman Youth matrix showed R. Kim beating A. Hotei in the cell
     * where they actually drew 1–1, because their final said so. The matrix is
     * the record of the pool, which is the same rule `poolMatchesOf` states
     * for the Total columns beside it.
     */
    const results = print
      ? undefined
      : new Map(
          matches
            .filter((m) => m.winner && (m.stage === "pool" || m.stage === "seeding"))
            .map((m) => [
              `${m.redLabel}|${m.whiteLabel}`,
              { id: m.id, winner: m.winner! },
            ] as const)
        );
    return (
      <div className="space-y-4">
        {groups.map((group) => (
          <RoundRobinMatrix
            key={group.label}
            group={group}
            entrants={new Map(entrants.map((e) => [e.id, e]))}
            showLabel={groups.length > 1}
            {...(results?.size ? { results } : {})}
            {...(!print && standings ? { standings } : {})}
            {...(!print && statedOrders?.[group.label]
              ? { statedOrder: statedOrders[group.label] }
              : {})}
            {...(!print && matchHref ? { matchHref } : {})}
            {...(pickedId != null ? { pickedId } : {})}
            {...(onPick ? { onPick } : {})}
            {...(disabled ? { disabled } : {})}
          />
        ))}

        {knockout.length > 0 && (
          <section className="print-keep space-y-1.5">
            {/*
              The slots read "A1", "B2", "Seed 4", "1st in the table" — the
              position that fills them, which is exactly what the printed sheet
              writes on those lines, because nobody has qualified yet.
            */}
            <h4 className="text-sm font-medium">Finals</h4>
            {draw(knockout)}
          </section>
        )}
      </div>
    );
  }

  const blocks = bracketBlocks(matches);
  const splits = blocks.filter((b) => b.splitLabel != null);
  const finals = blocks.find((b) => b.splitLabel == null);

  if (print && splits.length > 1) {
    return <ConvergingSplits divisionId={divisionId} splits={splits} finals={finals} draw={draw} />;
  }

  return (
    <div className="space-y-4">
      {blocks.map((block) => {
        const court = block.matches[0]?.court;

        return (
          <section key={block.splitLabel ?? "finals"} className="print-keep space-y-1.5">
            <SplitHeading splitLabel={block.splitLabel} court={court} />
            {draw(block.matches)}
          </section>
        );
      })}
    </div>
  );
}

function SplitHeading({ splitLabel, court }: { splitLabel: string | null; court?: CourtId }) {
  return (
    <h4 className="flex items-baseline gap-2 text-sm font-medium">
      {splitLabel ? (
        <>
          <span>Split {splitLabel}</span>
          {court && <span className="text-xs font-normal">Court {court}</span>}
        </>
      ) : (
        // Everything after the splits converge. Named for what it is, not for
        // the column it landed in.
        <span>Finals</span>
      )}
    </h4>
  );
}

/**
 * And in print, where `.print-sheet` drops its own padding.
 *
 * 8.5in less the `@page` half-inch each side is 7.5in, which is 45rem at the
 * browser's 16px root. Using the screen's 41 in print was throwing away four
 * rem of every page and shrinking the draw to pay for it.
 */
const PRINT_PAGE_WIDTH = 45;

/**
 * A split division, print only: two courts left and right of a shared Final,
 * or two rows of that for four courts — a real program's own
 * layout. Odd counts (splits run "one across up to six") pair off from the
 * start and leave the last one unmirrored in a row of its own, which is a
 * graceful fallback rather than a shape the real programs ever needed.
 *
 * The two halves of a row are not drawn as one continuous diagram — each
 * split is still `bracketDiagram`'s own independent tree, exactly as the
 * stacked layout draws it, so a slot with nobody in it yet still reads
 * "Winner of A" rather than a line connecting two blocks that do not
 * (deliberately) share geometry. What changes is only where each block sits,
 * and — the part a straight port of the stacked layout got wrong — how big.
 *
 * **Two blocks side by side need to be smaller than one block alone.** The
 * fixed row and column widths in `Block` were sized for a tree taking the
 * whole sheet; halving the width without halving them just runs one block off
 * the page, which is what the first version of this did. So the widest
 * split's own column count sets one scale for every block on the sheet —
 * arithmetic again, not a measurement: solve for the factor that makes two
 * splits and the Final fit `PAGE_WIDTH`, and floor it so a division nobody
 * has printed yet does not shrink to nothing.
 */
function ConvergingSplits({
  divisionId,
  splits,
  finals,
  draw,
}: {
  divisionId: string;
  splits: TreeBlock<SheetMatch>[];
  finals: TreeBlock<SheetMatch> | undefined;
  draw: (subset: SheetMatch[], mirror?: boolean, scale?: number) => React.ReactNode;
}) {
  const pairs: TreeBlock<SheetMatch>[][] = [];
  for (let i = 0; i < splits.length; i += 2) pairs.push(splits.slice(i, i + 2));

  const naturalWidth = (block: TreeBlock<SheetMatch>, nameWidth: number) =>
    nameWidth + PRINT_COLUMN_WIDTH * (bracketDiagram(divisionId, block.matches).columns + 1);
  const splitWidth = Math.max(...splits.map((b) => naturalWidth(b, PRINT_NAME_WIDTH)));
  const finalsWidth = finals ? FINALS_COLUMN_WIDTH : 0;

  // Two side-by-side splits, the Final between them, and the two gutters
  // between all three columns.
  const scale = Math.max(0.55, Math.min(1, (PRINT_PAGE_WIDTH - 3) / (2 * splitWidth + finalsWidth)));
  const rowHeight = PRINT_ROW * scale;

  /**
   * Where a block's winner line sits, and how tall the block is — both from the
   * top of its section, both in `rem`.
   *
   * **Not its middle.** A bracket's last junction is halfway between the two
   * matches feeding it, which is only the middle of the sheet when the tree is
   * a full power of two; at eleven people it is five pixels off, which is
   * exactly what "the lines in the center are not quite aligned" was. The
   * junction's own `y` is what `bracketDiagram` already worked out to draw it.
   */
  const measure = (block: TreeBlock<SheetMatch>) => {
    const diagram = bracketDiagram(divisionId, block.matches);
    const root = diagram.joins.find((join) => join.root);
    return {
      winner: SPLIT_HEADING + (root?.y ?? diagram.rows / 2) * rowHeight,
      height: SPLIT_HEADING + diagram.rows * rowHeight,
    };
  };

  /**
   * Each row's two blocks, nudged down until their winner lines agree.
   *
   * Court C had eleven people where court D had ten, so their last junctions
   * are at different heights; padding the shallower one down by the difference
   * puts both on one line, and that line is where the finals column draws.
   */
  const rows = pairs.map((pair) => {
    const blocks = pair.map(measure);
    const winner = Math.max(...blocks.map((b) => b.winner));
    const pads = blocks.map((b) => winner - b.winner);
    const height = Math.max(...blocks.map((b, i) => pads[i] + b.height));
    return { winner, pads, height };
  });

  /** The vertical gap between rows: `gap-y-5`. */
  const ROW_GAP = 1.25;

  return (
    <div
      className="grid items-start gap-x-6 gap-y-5"
      style={{ gridTemplateColumns: "1fr auto 1fr", gridTemplateRows: `repeat(${pairs.length}, auto)` }}
    >
      {pairs.map((pair, row) => (
        <React.Fragment key={pair[0].splitLabel}>
          <section
            className="print-keep min-w-0 space-y-1.5"
            style={{ gridColumn: 1, gridRow: row + 1, paddingTop: `${rows[row].pads[0]}rem` }}
          >
            <SplitHeading splitLabel={pair[0].splitLabel} court={pair[0].matches[0]?.court} />
            {draw(pair[0].matches, false, scale)}
          </section>

          {pair[1] && (
            <section
              className="print-keep min-w-0 space-y-1.5"
              style={{ gridColumn: 3, gridRow: row + 1, paddingTop: `${rows[row].pads[1]}rem` }}
            >
              <SplitHeading splitLabel={pair[1].splitLabel} court={pair[1].matches[0]?.court} />
              {draw(pair[1].matches, true, scale)}
            </section>
          )}
        </React.Fragment>
      ))}

      {finals && (
        <PrintFinals
          matches={finals.matches}
          rows={rows.map((r, i) => ({
            winner: r.winner,
            // How far below this row's line the next row's line sits: the rest
            // of this row, the gap, and the next row's own offset.
            toNext:
              i + 1 < rows.length ? r.height - r.winner + ROW_GAP + rows[i + 1].winner : 0,
          }))}
        />
      )}
    </div>
  );
}

/**
 * The middle of a split division: the lines the two halves meet on.
 *
 * The program draws no boxes here. Men's Kyu's two courts each end in their own
 * junction and one horizontal line runs between them with **Final** on it;
 * Men's 4 Dan's four courts meet at two such lines joined by a bar into the
 * final. There is nothing to label "Winner of A" — the line coming in from the
 * left *is* the winner of A, which is the point of connecting them, and the
 * placeholder boxes that used to sit here were both the reason they did not
 * connect and five rem taken off the names either side.
 *
 * Every position is arithmetic handed down from `ConvergingSplits`: each line
 * sits exactly on its own pair's winner line, and the bar spans the measured
 * distance between them rather than a fraction of a box.
 */
function PrintFinals({
  matches,
  rows,
}: {
  matches: SheetMatch[];
  /** Per pair of splits: where its line sits, and how far to the next one. */
  rows: { winner: number; toNext: number }[];
}) {
  const ordered = [...matches].sort((a, b) => a.sequence - b.sequence);
  const semis = ordered.filter((m) => m.stage === "semifinal");
  const final = ordered.find((m) => m.stage === "final");
  const many = rows.length > 1;
  const drawn = many ? semis.slice(0, rows.length) : [final];

  return (
    <>
      {drawn.map((match, row) => (
        <div
          key={match?.id ?? row}
          className="relative w-16 justify-self-center self-start"
          style={{ gridColumn: 2, gridRow: row + 1, paddingTop: `${rows[row].winner}rem` }}
        >
          {/* Across the column and into both gutters, which are `gap-x-6`. */}
          <span aria-hidden className="absolute -left-6 -right-6 h-0.5 -translate-y-1/2 bg-current" />

          {/*
            Above the line, and left of centre. Centred, it sat on the bar that
            joins the two semifinals — a line through the middle of "SF 2".
          */}
          <span className="absolute left-0 -translate-y-[calc(100%+3px)] text-[10px] leading-none font-medium">
            {many ? `SF ${row + 1}` : "Final"}
          </span>

          {/* The bar down to the next row's line, and the final on the way. */}
          {row === 0 && many && (
            <>
              <span
                aria-hidden
                className="absolute left-1/2 w-0.5 -translate-x-1/2 bg-current"
                style={{ height: `${rows[row].toNext}rem` }}
              />
              {final && (
                <>
                  <span
                    aria-hidden
                    className="absolute left-1/2 h-0.5 w-5 -translate-y-1/2 bg-current"
                    style={{ top: `calc(${rows[row].winner}rem + ${rows[row].toNext / 2}rem)` }}
                  />
                  <span
                    className="absolute left-1/2 ml-1 -translate-y-[calc(100%+3px)] text-[10px] leading-none font-medium"
                    style={{ top: `calc(${rows[row].winner}rem + ${rows[row].toNext / 2}rem)` }}
                  >
                    Final
                  </span>
                </>
              )}
            </>
          )}
        </div>
      ))}
    </>
  );
}
