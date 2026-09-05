"use client";

import * as React from "react";
import { Minus, Plus } from "lucide-react";

import { Choice } from "@/components/admin/editor";
import { SideBadge, SideSwatch } from "@/components/side-badge";
import { Button } from "@/components/ui/button";
import {
  boutIsSettled,
  boutMarks,
  creditedIppons,
  hansokuCount,
  IPPON_LABEL,
  IPPON_SYMBOLS,
  MARK_LABEL,
  MAX_HANSOKU,
  resolveBout,
  runOfPlay,
  type StageOutcomeRules,
} from "@/lib/scoring";
import { cn } from "@/lib/utils";
import type { BoutScore, ScoreEvent, SideId } from "@/types";

/**
 * One bout, and the two sides' controls.
 *
 * Every control records something a shinpan actually did, in the order they did
 * it. Nothing here writes a total: the numbers on screen are folded out of the
 * same event list that gets posted, by the same `lib/scoring.ts` the server
 * decides the result with.
 *
 * **Built for the score sheet** — the sheet prints the marks a scorekeeper
 * writes on paper, and the ending is chosen with buttons rather than a
 * dropdown:
 *
 *   - `OO` for a fusensho, `H` for the flags, `I` for the point two hansoku
 *     gave the opponent, `X` for a hikiwake, `E` beside a bout that went to
 *     overtime. All of them **folded, none of them stored twice** — see
 *     `boutMarks`.
 *   - **Encho is its own toggle**, not an ending, because a bout goes to
 *     overtime *and then* ends on a point or on the flags. That pair is the
 *     normal case and one `decision` field could only ever say one of them.
 *   - The dropdown offered "Ippon" and "Not set", which decided nothing and
 *     read as an unfilled obligation on every bout of every match.
 *
 * The two ways a point comes off the board are deliberately different controls,
 * because they are different events:
 *
 *   - **Undo** is a mis-tap. The entry never happened and leaves no trace.
 *   - **Torikeshi** is a point that was awarded and then taken back. It stays on
 *     the sheet, struck through, because it happened.
 *
 * One undo arrow doing both jobs is how a torikeshi ends up indistinguishable
 * from a scorekeeper's slip three weeks later.
 *
 * **They are two named buttons, because the sheet autosaves.** Once every tap
 * is stored the moment it is made, "I hit the wrong button" and "the shinpan
 * took the point back" stop being two ways of correcting a screen and become
 * two different *records*, and a scorekeeper has to be choosing between them
 * knowingly rather than reaching for whichever icon looks like an undo.
 * Tapping a point asks which it was, in words.
 */

export function BoutRow({
  label,
  fighters,
  bout,
  redLabel,
  whiteLabel,
  rules,
  showFought = true,
  onChange,
}: {
  label: string;
  /** "K. Oda v T. Sato", or absent when nobody named this bout. */
  fighters?: string;
  bout: BoutScore;
  redLabel: string;
  whiteLabel: string;
  rules: StageOutcomeRules;
  /**
   * Offer "Fought" on this bout.
   *
   * False for an **individual** match, where the bout is the match and pressing
   * *Record result* already says it is over. A team match keeps it, because five
   * bouts finish one at a time and it is the only thing that says how far the
   * match has got. Either way it disappears once the marks settle the bout —
   * see `boutIsSettled`.
   */
  showFought?: boolean;
  onChange: (patch: Partial<BoutScore>) => void;
}) {
  const winner = resolveBout(bout);
  const settled = boutIsSettled(bout);

  /**
   * The order the points were called, across both sides.
   *
   * Recorded since the event list landed, and shown here — the whole reason
   * `ScoreEvent[]` is one interleaved list rather than a column each. The two
   * panels below cannot express it: red holding M and K beside white holding D
   * says nothing about whether the bout went M, D, K or D, M, K.
   *
   * It decides nothing (see `groupStandings` for why the rules do not break
   * a tie on who opened); it is a fact about the bout that a sheet should say,
   * and one nobody can reconstruct afterwards from a pair of totals.
   *
   * A forfeit has no run of play — nobody fought — and a hantei is not a point
   * that was *called* in a sequence. Both say what they are in the panels.
   */
  const run = runOfPlay(bout);

  /**
   * Turning an ending off clears the winner with it.
   *
   * `decision: undefined` rather than a deletion, because the patch is spread
   * over the current bout; `normalizeBout` omits the key on the way out, which
   * is what keeps an explicit `undefined` from reaching a Firestore write.
   */
  const setDecision = (next: NonNullable<BoutScore["decision"]>) =>
    onChange(
      bout.decision === next
        ? { decision: undefined, winner: null, completed: false }
        : next === "draw"
          ? { decision: "draw", winner: "draw", completed: true }
          : { decision: next, winner: null, completed: false }
    );

  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <span>
            {label}
            {rules.minutes != null && (
              <span className="ml-1.5 font-normal">{rules.minutes}&prime;</span>
            )}
            {/*
              Who is fighting it, when a court table has said. Beside the
              position rather than instead of it: the sheet is
              keyed by position, the hall calls positions, and somebody holding
              this against a paper bracket is looking for one.

              Absent on almost every bout, and that is the designed state rather
              than a gap. Transcribing a lineup is optional because a court may
              be too busy, so this row has to read correctly with nothing here.
            */}
            {fighters && (
              <span className="ml-1.5 font-normal text-foreground/80">{fighters}</span>
            )}
          </span>
          {/* The whole of what E does. It is a data point, and the sheet is
              where a data point belongs. */}
          {bout.encho && (
            <span
              className="rounded border px-1 font-mono text-[0.65rem] text-foreground"
              title="This bout went to encho"
            >
              E
            </span>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {/*
            Three buttons, off by default, and none of them a resting state.
            Only the endings this stage allows are drawn — a hantei button on a
            round-robin bout offers a result nobody on the floor may call — and
            `decisionProblems` refuses the same thing server-side, where it
            cannot be defeated by posting past the screen.
          */}
          {/*
            **Offered exactly where the division's rules say encho is fought.**

            Three settings in five days, and the third is an organizer's own:
            *"the early round encho time varies year by year (it's part of the
            division setup) — what's important is that if there's an encho, I
            have the ability to mark encho, and if there's no encho for that
            match, it doesn't appear as an option."*

            It was gated on `rules.encho` originally. On 2026-08-20 it went
            missing from a Men's Kyu elimination bout that had gone to overtime,
            and was ungated entirely — but the real fault was the **document**,
            which said `encho: false` for that division's early rounds, and the
            fix for that is in division setup where the length is configured.
            A brief attempt to gate it on `mustDecide` instead got the round
            robin right and the configured rule wrong.

            So: back to `rules.encho`, which is the year's own answer for this
            stage, and absent rather than disabled — a control that cannot be
            pressed is a question a court table has to stop and ask.
          */}
          {rules.encho && (
            <Ending
              on={Boolean(bout.encho)}
              label="Encho"
              title="This bout went to overtime. Records an E and nothing else."
              onClick={() => onChange({ encho: !bout.encho })}
            />
          )}

          {rules.hantei && (
            <Ending
              on={bout.decision === "hantei"}
              label="Hantei"
              title="The flags decided it. Worth one point to the side they went to."
              onClick={() => setDecision("hantei")}
            />
          )}
          <Ending
            on={bout.decision === "forfeit"}
            label="Forfeit"
            title="One side did not fight. Fusensho — two points to the other."
            onClick={() => setDecision("forfeit")}
          />

          {/*
            Only while the bout could still end on time at 0–0 or 1–0. Two
            credited points, a forfeit, a hantei or an X all say so themselves,
            and a checkbox that repeats what the marks already show is the tap
            this rebuild exists to remove.
          */}
          {showFought && !settled && (
            <label className="ml-1 flex items-center gap-1.5 text-xs whitespace-nowrap">
              <input
                type="checkbox"
                checked={bout.completed}
                onChange={(e) => onChange({ completed: e.target.checked })}
              />
              Fought
            </label>
          )}
        </div>
      </div>

      {/*
        Red, the X, then white — the centre mark where the paper sheet puts it.
        Three columns rather than two so the X sits *between* the sides and not
        under them; on a phone it stacks and stays in the middle of the stack.
      */}
      <div className="mt-2 grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <SideControls
          side="red"
          name={redLabel}
          bout={bout}
          settled={settled}
          onChange={onChange}
          won={winner === "red"}
        />

        {rules.allowDraw ? (
          <button
            type="button"
            aria-pressed={bout.decision === "draw"}
            aria-label="Hikiwake — this bout was drawn"
            title="Hikiwake — this bout was drawn"
            onClick={() => setDecision("draw")}
            className={cn(
              "mx-auto flex size-9 items-center justify-center rounded-full border font-mono text-base transition-colors",
              bout.decision === "draw"
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent"
            )}
          >
            X
          </button>
        ) : (
          <span className="hidden sm:block" />
        )}

        <SideControls
          side="white"
          name={whiteLabel}
          bout={bout}
          settled={settled}
          onChange={onChange}
          won={winner === "white"}
        />
      </div>

      {run.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
          <span className="font-medium text-muted-foreground">In order</span>
          {run.map((point, at) => (
            <React.Fragment key={point.index}>
              {at > 0 && <span className="text-muted-foreground/60">›</span>}
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono",
                  point.cancelled && "text-muted-foreground line-through"
                )}
                // The swatch says whose it is; this says it out loud, because a
                // colour is exactly what does not survive being read aloud.
                title={`${point.from === "hansoku" ? MARK_LABEL.I : IPPON_LABEL[point.from]} to ${
                  point.side === "red" ? redLabel : whiteLabel
                }${point.cancelled ? " — taken back" : ""}`}
              >
                <SideSwatch side={point.side} />
                {point.from === "hansoku" ? "I" : point.from}
              </span>
            </React.Fragment>
          ))}
          {run.some((point) => point.cancelled) && (
            <span className="text-muted-foreground">· struck through is torikeshi</span>
          )}
        </div>
      )}

      {/* Forfeits are the one case where the winner is stated, not counted —
          there are no marks on the sheet to derive it from until this is
          answered. A hantei is the same: the flags decide it, and naming the
          side is what puts the H on the board. */}
      {(bout.decision === "forfeit" || bout.decision === "hantei") && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">
            {bout.decision === "forfeit" ? "Forfeit — who advances?" : "Hantei — flags to"}
          </span>
          {/* Native, like the desk's participation picker and for the same
              reason — see `Choice`'s `native` prop. This is how a match was
              *won*, and as a styled listbox it could not be reached by a
              synthetic click, a real one, or the keyboard, which on the day
              means a court table with a drawn match and no way to enter the
              flags. */}
          <Choice
            native
            value={bout.winner ?? "none"}
            options={[
              { value: "none", label: "Not named" },
              { value: "red", label: redLabel },
              { value: "white", label: whiteLabel },
            ]}
            triggerClassName="w-40"
            onChange={(v) =>
              onChange({ winner: v === "none" ? null : (v as SideId), completed: v !== "none" })
            }
          />
        </div>
      )}
    </div>
  );
}

/** One ending, on or off. Off is the ordinary state of every one of them. */
function Ending({
  on,
  label,
  title,
  onClick,
}: {
  on: boolean;
  label: string;
  title: string;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant={on ? "default" : "outline"}
      size="sm"
      className="h-7"
      aria-pressed={on}
      title={title}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

function SideControls({
  side,
  name,
  bout,
  settled,
  onChange,
  won,
}: {
  side: SideId;
  name: string;
  bout: BoutScore;
  /** Nothing further can be scored — two points, a forfeit, a hantei or an X. */
  settled: boolean;
  onChange: (patch: Partial<BoutScore>) => void;
  won: boolean;
}) {
  /** Everything this side has on the board, strikes and folded marks alike. */
  const marks = boutMarks(bout, side);
  const credited = creditedIppons(bout, side);

  /**
   * Hansoku, as they are written down.
   *
   * The stored count keeps climbing — every penalty is an event and stays one —
   * but the *sheet* resets on each pair, because that is what a scorekeeper
   * writes and a running total of five is a number nobody records. The point it
   * produced is over on the opponent's marks as an `I`.
   */
  const hansoku = hansokuCount(bout, side);
  const showing = hansoku % 2;

  /**
   * Which point is being asked about.
   *
   * Tapping a point does not remove it — it asks whether this was a mis-tap or a
   * torikeshi, in words. See the note at the top of the file: with autosave, the
   * two are different records rather than two ways of correcting a screen.
   */
  const [asking, setAsking] = React.useState<number | null>(null);

  const append = (event: ScoreEvent) => onChange({ events: [...bout.events, event] });

  /**
   * Drop one event and keep the list coherent.
   *
   * A torikeshi points at a *position* in the list, so removing an event above
   * one would silently make it cancel a different point.
   */
  const removeAt = (at: number) =>
    onChange({
      events: bout.events
        .filter((_, i) => i !== at)
        .map((e) => (e.kind === "torikeshi" && e.index > at ? { ...e, index: e.index - 1 } : e)),
    });

  const lastIndexOf = (matches: (event: ScoreEvent) => boolean): number => {
    for (let i = bout.events.length - 1; i >= 0; i -= 1) {
      if (bout.events[i].side === side && matches(bout.events[i])) return i;
    }
    return -1;
  };

  const removeLastHansoku = () => {
    const at = lastIndexOf((e) => e.kind === "hansoku");
    if (at >= 0) removeAt(at);
  };

  /** A torikeshi: the point was called and then taken back. It stays visible. */
  const cancelPoint = (index: number) => {
    append({ kind: "torikeshi", side, index });
    setAsking(null);
  };

  /** A mis-tap: the event never happened, so it leaves no trace. */
  const removePoint = (index: number) => {
    removeAt(index);
    setAsking(null);
  };

  return (
    <div
      className={cn(
        "rounded-md border p-2",
        side === "red"
          ? "border-l-2 border-l-destructive/60"
          : "border-l-2 border-l-muted-foreground/40",
        won && "bg-primary/5"
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <SideBadge side={side} name={name} nameClassName="text-sm font-medium" />
        <p className="shrink-0 text-sm tabular-nums">{credited}</p>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {IPPON_SYMBOLS.map((symbol) => (
          <Button
            key={symbol}
            variant="outline"
            size="sm"
            className="h-7 w-9 px-0"
            aria-label={`${IPPON_LABEL[symbol]} for ${name}`}
            // Nothing more can be called once the bout is over — two credited
            // points, a forfeit, a hantei or an X. **Credited**, not standing:
            // a side on one strike whose opponent has two hansoku is already on
            // two, and this used to let them be given a third.
            disabled={settled}
            onClick={() => append({ kind: "ippon", side, symbol })}
          >
            {symbol}
          </Button>
        ))}
      </div>

      {marks.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {marks.map((mark, at) =>
            // A mark with no position in `events` is folded rather than stored —
            // an `I`, an `O`, an `H` — and there is nothing to take back. The
            // forfeit or the hantei that produced it is what gets pressed again.
            mark.index == null ? (
              <span
                key={`${mark.symbol}-${at}`}
                title={`${MARK_LABEL[mark.symbol]} for ${name}`}
                className="rounded border border-dashed px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
              >
                {mark.symbol}
              </span>
            ) : (
              <button
                key={mark.index}
                type="button"
                aria-pressed={asking === mark.index}
                aria-label={`${MARK_LABEL[mark.symbol]} for ${name} — take it off the board`}
                title="Take this point off the board"
                onClick={() =>
                  setAsking(asking === mark.index ? null : (mark.index as number))
                }
                className={cn(
                  "rounded border px-1.5 py-0.5 font-mono text-xs transition-colors",
                  mark.cancelled && "text-muted-foreground line-through",
                  asking === mark.index
                    ? "border-primary bg-primary text-primary-foreground"
                    : "hover:bg-accent"
                )}
              >
                {mark.symbol}
              </button>
            )
          )}
        </div>
      )}

      {/*
        The distinction, in words rather than in two icons.

        It only appears once a point has been tapped, so the ordinary act of
        scoring is unchanged — and neither option is the default, because with
        autosave both of them are a written record and picking the wrong one is
        not something a scorekeeper should be able to do by reflex.
      */}
      {asking !== null && (
        <div className="mt-1.5 space-y-1 rounded-md border bg-background p-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-auto w-full justify-start px-2 py-1 text-left text-xs whitespace-normal"
            onClick={() => cancelPoint(asking)}
          >
            <span>
              <span className="font-medium">Torikeshi</span> — it was awarded and then taken
              back. Stays on the sheet, struck through.
            </span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-auto w-full justify-start px-2 py-1 text-left text-xs whitespace-normal"
            onClick={() => removePoint(asking)}
          >
            <span>
              <span className="font-medium">Mis-tap</span> — it was never called. Leaves no
              trace.
            </span>
          </Button>
        </div>
      )}

      <div className="mt-1.5 flex items-center gap-1.5 text-xs">
        <span className="text-muted-foreground">Hansoku</span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Fewer hansoku for ${name}`}
          disabled={hansoku === 0}
          onClick={removeLastHansoku}
        >
          <Minus className="size-3" />
        </Button>
        <span className="w-3 text-center tabular-nums">{showing}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`More hansoku for ${name}`}
          disabled={settled || hansoku >= MAX_HANSOKU}
          onClick={() => append({ kind: "hansoku", side })}
        >
          <Plus className="size-3" />
        </Button>
        {hansoku >= 2 && (
          <span className="text-muted-foreground">
            {/* The rule that is easy to miss: this is a real ippon, not a
                separate column — and it is over on the other side's marks. */}
            {Math.floor(hansoku / 2)} to opponent
          </span>
        )}
      </div>
    </div>
  );
}
