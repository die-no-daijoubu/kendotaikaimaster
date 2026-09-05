import { SideBadge } from "@/components/side-badge";
import type { PublicBout, PublicMark, PublicScoreLine } from "@/lib/program-day";
import { MARK_LABEL } from "@/lib/scoring";
import { cn } from "@/lib/utils";
import { CourtBadge, RunBadge } from "./program-chrome";

/**
 * What one match says, and the panel that says it.
 *
 * Shared by `/scores` and by the modal on `/brackets/[divisionId]`, because
 * they are the same match read in two places. Two
 * renderings would be two answers to "what happened in MKA2", and the one a
 * competitor saw would be whichever page they happened to open.
 *
 * Server components, like everything else under `(program)`. The modal opens on
 * `:target` and needs no JavaScript; see `.match-modal` in `globals.css`.
 */

/** "winner of MKA5" reads as a label, not a fragment, where a name would be. */
export function sentenceCase(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/**
 * The column tracks every row of a match shares.
 *
 * **All fixed except the two halves**, and that is what makes the rule under
 * the `v` land on the `v`. `auto` columns size to their own content, so the
 * centre moved between the names row and the marks row, and again between a
 * collapsed team match and an open one. Named widths cannot drift.
 */
const CENTRE = "1.5rem";
const POSITION = "5.5rem";
const NOTE = "5rem";
const columnsFor = (named: boolean) =>
  named
    ? `${POSITION} 1fr ${CENTRE} 1fr ${NOTE}`
    : `1fr ${CENTRE} 1fr ${NOTE}`;

/**
 * The centre of a row: a rule, or the ✕ of a hikiwake.
 *
 * The rule is a **centred child**, not a `border-left` on the cell. A border
 * sits on the cell's edge while the `v` above sits in its middle, which is
 * exactly the few pixels the organizer could see.
 */
function Centre({ drawn }: { drawn?: boolean }) {
  return (
    <span aria-hidden className="flex h-full items-center justify-center self-stretch">
      {drawn ? (
        <span className="font-mono text-sm text-muted-foreground">✕</span>
      ) : (
        <span className="h-full min-h-4 w-px bg-border" />
      )}
    </span>
  );
}

/**
 * One match as a single grid: the names, then what happened under them.
 *
 * **The names are on the grid too**, which is the whole point. The marks used
 * to be a grid of their own, centred under a row of names laid out separately,
 * so the rule down the middle did not line up with the `v` between the two
 * competitors. Sharing one set of column tracks is the only way to make them
 * agree without measuring anything: red reads **inward** to the centre, white
 * reads outward from it, and every row meets on the same line.
 *
 * `max-w-lg mx-auto` is the desktop half of the organizer's note — *"scores
 * looks better on mobile than desktop"*. It was true because a phone made the
 * grid narrow for free while a 1200px row spread one match across the whole
 * screen. Under `lg` this is 100% and mobile is untouched.
 */
export function MatchGrid({ line }: { line: PublicScoreLine }) {
  const team = line.kind === "team";
  const positions = team ? line.bouts : undefined;

  return (
    <div className="mx-auto w-full max-w-lg">
      {/*
        **A team's names grid carries the position column too**, empty. Without
        it the two grids have different tracks, and opening the positions moved
        the centre 46px right of the `v` it had just been under.
      */}
      <div
        className="grid w-full items-center gap-x-1 gap-y-0.5"
        style={{ gridTemplateColumns: columnsFor(team) }}
      >
        {team && <span />}
        <span className="flex min-w-0 justify-end">
          <SideBadge
            side="red"
            name={line.redPending ? sentenceCase(line.redPending) : line.red}
            nameClassName={cn(
              line.winner === "red" && "font-semibold",
              line.redPending && "italic opacity-60"
            )}
          />
        </span>
        <span className="text-center text-xs text-muted-foreground">v</span>
        <span className="flex min-w-0">
          <SideBadge
            side="white"
            name={line.whitePending ? sentenceCase(line.whitePending) : line.white}
            nameClassName={cn(
              line.winner === "white" && "font-semibold",
              line.whitePending && "italic opacity-60"
            )}
          />
        </span>
        {/*
          **The state badge sits in the note column**, which is what makes
          "hantei", "encho", "hikiwake" and "not fought yet" line up under it
          rather than floating wherever their row ended. The organizer asked for
          them right-aligned *under Finished*; putting Finished in the column
          they already share is the version that cannot drift.
        */}
        <span className="flex justify-end">
          <RunBadge state={line.state} />
        </span>

        {/*
          A team collapses to its bout wins — "4 | 0" — because five positions
          under every one of thirty-two matches is a page a phone cannot use.
          An individual's marks are the whole story and are drawn straight away.
        */}
        {team
          ? line.points && (
              <>
                <span className="self-center text-right text-xs text-muted-foreground">
                  matches
                </span>
                <span className="text-right font-mono text-base tabular-nums">
                  {line.points.red}
                </span>
                <Centre />
                <span className="font-mono text-base tabular-nums">{line.points.white}</span>
                <Outcome line={line} className="justify-end" />
              </>
            )
          : line.bouts?.map((bout) => <BoutRow key={bout.key} bout={bout} />)}

        {/*
          The match-level word — "hikiwake", "walkover", "not fought yet" — in
          the same column as the badge above it, on a row of its own. Drawn only
          when there is one, or four empty cells would leave a gap.
        */}
        {!team && outcomeWords(line).length > 0 && (
          <>
            <span />
            <span />
            <span />
            <Outcome line={line} className="justify-end" />
          </>
        )}
      </div>

      {team && positions?.length ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-center text-xs text-muted-foreground underline underline-offset-4">
            Bout by bout
          </summary>
          <div
            className="mt-1 grid w-full items-center gap-x-1 gap-y-0.5"
            style={{ gridTemplateColumns: columnsFor(true) }}
          >
            {positions.map((bout) => (
              <BoutRow key={bout.key} bout={bout} named />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * What each mark is called, for the title a reader can hover or hold.
 *
 * `MARK_LABEL` covers the seven a score carries; the penalty is not one of
 * them, on purpose — see `boutGrid`.
 */
const MARK_TITLE = (symbol: PublicMark["symbol"]): string =>
  symbol === "hansoku" ? "Hansoku" : MARK_LABEL[symbol];

/** Men, Kote, Do, Tsuki, the folded three — and the triangle a paper sheet uses. */
const MARK_GLYPH = (symbol: PublicMark["symbol"]): string =>
  symbol === "hansoku" ? "△" : symbol;

/**
 * One mark, at the size a sheet writes it.
 *
 * **The first point of the match is ringed**, the way a court table circles it
 * on paper. Drawn as a border rather than with an enclosed-alphanumeric glyph
 * (Ⓜ): those exist for letters but not for △, and they render at wildly
 * different weights across the fonts a phone might fall back to.
 *
 * **A torikeshi gets a slash**, not a strike-through. A horizontal line across
 * an `M` reads as a hyphen at this size; a diagonal reads as crossed out, which
 * is what it means and what a pen does.
 */
function Mark({ mark }: { mark: PublicMark }) {
  return (
    <span
      title={MARK_TITLE(mark.symbol) + (mark.cancelled ? " — taken back" : "")}
      className={cn(
        "relative inline-flex size-5 items-center justify-center font-mono text-sm leading-none",
        mark.first && "rounded-full border border-current"
      )}
    >
      {MARK_GLYPH(mark.symbol)}
      {mark.cancelled && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 h-px w-[125%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-current"
        />
      )}
    </span>
  );
}

/**
 * One bout, as a row of the grid: red's marks, the centre, white's marks.
 *
 * **`display: contents`, so the cells belong to the grid in `Bouts`** rather
 * than to a box of their own. That is what makes the centre line land at the
 * same x on every row — the first version used flex, and a row carrying the
 * word "hantei" pushed its own centre 21px left of the row above it. The
 * organizer asked for this properly aligned, and shared column tracks are the
 * only way to get it: nothing here measures anything.
 *
 * Red reads **inward**, right-aligned against the centre, so the two sides meet
 * in the middle the way they do on a printed sheet.
 *
 * The centre is normally a rule. **A drawn bout carries a ✕ there instead**,
 * which is how hikiwake is written on paper. Encho and hantei are said in words
 * at the end of the row, because neither is a mark anybody was awarded.
 */
export function BoutRow({ bout, named }: { bout: PublicBout; named?: boolean }) {
  const note = [bout.drawn && "hikiwake", bout.encho && "encho", bout.hantei && "hantei"]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="contents">
      {named && (
        <span className="truncate text-xs text-muted-foreground">
          {bout.key === "sudden-death" ? "Sudden death" : bout.key}
        </span>
      )}

      <span className="flex flex-wrap items-center justify-end gap-1">
        {bout.red.map((mark, i) => (
          <Mark key={i} mark={mark} />
        ))}
      </span>

      <Centre {...(bout.drawn ? { drawn: true } : {})} />

      <span className="flex flex-wrap items-center gap-1">
        {bout.white.map((mark, i) => (
          <Mark key={i} mark={mark} />
        ))}
      </span>

      <span className="text-right text-xs text-muted-foreground">{note}</span>
    </div>
  );
}

/**
 * The outcomes a mark cannot express — and only those.
 *
 * The scoreline sentence is gone: "1–0 to Reese Fairbanks-Zabriskie" repeated a
 * name already in bold above it and a number the grid already draws. What is
 * left is a walkover, a declared result, a draw, and the fact that a live
 * score can still move.
 */
export function outcomeWords(line: PublicScoreLine): string[] {
  return [
    line.outcome,
    // **Only where there is something to qualify.** A match called on with
    // nothing entered has no number to be provisional about, and the "On now"
    // badge already says it is running.
    line.provisional && line.recorded ? "not final" : null,
    !line.recorded && line.state === "upcoming" ? "not fought yet" : null,
  ].filter(Boolean) as string[];
}

export function Outcome({ line, className }: { line: PublicScoreLine; className?: string }) {
  const words = outcomeWords(line);
  if (!words.length && !line.moveNotice) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-xs", className)}>
      {words.map((word) => (
        <span
          key={word}
          className={cn(
            word === "not final" && "text-primary",
            word === "not fought yet" && "text-muted-foreground",
            word !== "not final" && word !== "not fought yet" && "font-medium"
          )}
        >
          {word}
        </span>
      ))}
      {line.moveNotice && <span className="text-primary">{line.moveNotice}</span>}
    </div>
  );
}


/**
 * One match, as a panel over the sheet it was opened from.
 *
 * **`:target`, so there is no JavaScript and no client component**, which keeps
 * the rule this whole directory is built on: nothing that came out of Firestore
 * is serialized as props to a client component. The panel is rendered on the
 * server with the rest of the page and shown by a CSS rule.
 *
 * Closing is a link to a target that does not exist — `#_` rather than `#`,
 * because `#` alone jumps a browser to the top of the document and would throw
 * away the reader's place on a long sheet.
 */
export function MatchModal({ line }: { line: PublicScoreLine }) {
  return (
    <div
      id={`match-${line.id}`}
      className="match-modal fixed inset-0 z-50 items-center justify-center p-4"
    >
      {/* The backdrop is itself the way out, which is what people try first. */}
      <a href="#_" aria-label="Close" className="absolute inset-0 bg-black/50" />

      <div className="relative w-full max-w-md space-y-3 rounded-lg border bg-card p-4 shadow-lg">
        {/*
          Everything about *which* match this is goes in the header — the
          number, the division, the court and how far along it is. The
          organizer asked for the court and the state up here rather than
          under the names, and they are right: they identify the match, they
          are not part of the score, and putting them below split the names
          from their own marks.
        */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-mono text-xs text-muted-foreground">{line.code}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
            {line.divisionName}
          </span>
          <CourtBadge court={line.court} />
          <a
            href="#_"
            className="shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium hover:bg-muted"
          >
            Close
          </a>
        </div>

        {/* The names, and the marks directly under them on the same tracks. */}
        <MatchGrid line={line} />

        {line.moveNotice && <p className="text-xs text-primary">{line.moveNotice}</p>}
      </div>
    </div>
  );
}
