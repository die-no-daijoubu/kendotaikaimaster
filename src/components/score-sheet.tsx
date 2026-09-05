"use client";

import * as React from "react";
import { Loader2, Lock } from "lucide-react";
import { toast } from "sonner";

import { LineupEditor } from "@/components/lineup-editor";
import { BoutRow } from "@/components/bout-row";
import { SideBadge } from "@/components/side-badge";
import { Choice } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import type { ScoreSheetMatch } from "@/lib/score-sheet";
import { TeamNoShow } from "@/components/team-no-show";
import {
  boutIn,
  suddenDeathDecided,
  boutKeys,
  resolveBout,
  forfeitedBout,
  emptyBout,
  firstPointOfMatch,
  IPPON_LABEL,
  needsSuddenDeath,
  normalizeBout,
  suddenDeathRules,
  STAGE_PHRASE,
  SUDDEN_DEATH_KEY,
  tallyMatch,
} from "@/lib/scoring";
import { cn } from "@/lib/utils";
import type { BoutScore, IsoTimestamp, MatchState, SideId } from "@/types";

/**
 * Entering a match, one bout at a time.
 *
 * Shared by the organizer's match board and the per-court scorekeeper screens,
 * because two implementations of "what counts as an ippon" is two answers to
 * that question. The running tally shown here comes from the same
 * `lib/scoring.ts` the server uses to decide the result, so the number on the
 * screen and the number that gets stored cannot disagree — and the match itself
 * is built by `toScoreSheetMatch`, so neither can what the two screens believe
 * about the rules.
 *
 * The sheet posts **marks, not a winner**. Every control here records something
 * a shinpan actually did — a point, a penalty, a hantei — and the winner is
 * derived. There is deliberately no "red won" button on this screen; that is an
 * organizer's override, and it lives elsewhere and gets a reason attached.
 */

export type { ScoreSheetMatch };

export type ScoreSubmission = {
  matchId: string;
  bouts: Record<string, BoutScore>;
  shortTeam?: { red: boolean; white: boolean };
  tiebreak?: { red: string; white: string };
  /** The version this sheet was opened at. The server refuses a stale one. */
  expectedUpdatedAt: IsoTimestamp;
  state: MatchState;
};

export type SaveResult = {
  ok: boolean;
  problems?: string[];
  value?: { updatedAt?: IsoTimestamp };
};

/** How long before "Robin has this open" stops meaning anything. */
const HOLD_STALE_MS = 90_000;

export function ScoreSheet({
  match,
  viewerEmail,
  canOverrideLock = false,
  onSave,
  onHold,
  onCancel,
  onRecorded,
}: {
  match: ScoreSheetMatch;
  /**
   * The viewer outranks the organizer lock — an admin, on the Match Board.
   *
   * The server decides this for real (`scoreSaveProblems`); this only keeps the
   * screen from disabling controls that would in fact work.
   */
  canOverrideLock?: boolean;
  /** Who is looking, so the sheet does not warn you about yourself. */
  viewerEmail?: string;
  onSave: (submission: ScoreSubmission) => Promise<SaveResult>;
  /** Claim the sheet while it is open, and let go on close. */
  onHold?: (matchId: string, release: boolean) => Promise<unknown>;
  onCancel?: () => void;
  /**
   * The result was recorded. The court board uses it to open the next match —
   * *"have pushing that tee up the next match to score"* — which is what makes
   * this the one button worth keeping now that everything else saves itself.
   */
  onRecorded?: (matchId: string) => void;
}) {
  /**
   * "K. Oda v T. Sato" for one position, or undefined.
   *
   * One side named and not the other is a real state — a court table typing
   * from two paper sheets does one first — and it renders as "K. Oda v ?"
   * rather than vanishing, so the half that was typed is not silently lost.
   */
  const rosterFor = (side: SideId) => match.rosters?.[side] ?? [];

  const fightersAt = (key: string): string | undefined => {
    if (match.kind !== "team" || !match.rosters) return undefined;
    const red = match.rosters.red.find((f) => f.position === key);
    const white = match.rosters.white.find((f) => f.position === key);
    if (!red && !white) return undefined;
    return `${red?.name ?? "?"} v ${white?.name ?? "?"}`;
  };

  const keys = React.useMemo(
    () => boutKeys({ kind: match.kind, teamSize: match.teamSize }),
    [match.kind, match.teamSize],
  );

  const [bouts, setBouts] = React.useState<Record<string, BoutScore>>(() => {
    // Through `normalizeBout`, because a few matches were scored before the
    // event list existed and their bouts are still two parallel arrays.
    const stored = match.score?.bouts ?? {};
    return {
      ...Object.fromEntries(
        keys.map((key) => [key, normalizeBout(stored[key])]),
      ),
      ...(stored[SUDDEN_DEATH_KEY]
        ? { [SUDDEN_DEATH_KEY]: normalizeBout(stored[SUDDEN_DEATH_KEY]) }
        : {}),
    };
  });
  const [tiebreak, setTiebreak] = React.useState(
    match.score?.tiebreak ?? { red: "", white: "" },
  );
  const [shortTeam, setShortTeam] = React.useState(
    match.score?.handicap
      ? {
          red: match.score.handicap.side === "red",
          white: match.score.handicap.side === "white",
        }
      : { red: false, white: false },
  );
  const [saving, setSaving] = React.useState(false);

  /**
   * The version this sheet is working from.
   *
   * Advanced on every successful save rather than left at what the page was
   * rendered with: saving progress three times during a team match would
   * otherwise have the second save rejected as stale by the first.
   */
  const [baseVersion, setBaseVersion] = React.useState(match.updatedAt);

  /**
   * Hold the sheet while it is open, and let go on close.
   *
   * A heartbeat rather than a one-off claim, because the useful question is
   * "is somebody on this *now*", and a claim that outlives the browser tab that
   * made it is worse than none. Nothing here blocks anybody.
   */
  React.useEffect(() => {
    if (!onHold) return;
    void onHold(match.id, false);
    const timer = setInterval(() => void onHold(match.id, false), 30_000);
    return () => {
      clearInterval(timer);
      void onHold(match.id, true);
    };
  }, [onHold, match.id]);

  /**
   * Somebody else, recently enough to still mean something.
   *
   * The clock is read in an effect rather than during render: the server has no
   * business deciding whether a claim made twelve seconds ago is stale, and
   * rendering `Date.now()` on both sides is a hydration mismatch as well as an
   * impure render. Before the first tick nothing is shown, which errs towards
   * *not* warning about a lock that may already have expired.
   */
  const clock = React.useSyncExternalStore(
    (onChange) => {
      const timer = setInterval(onChange, 15_000);
      return () => clearInterval(timer);
    },
    // Bucketed, so the snapshot is stable between ticks. Returning the raw
    // clock here would report a new value on every read and never settle.
    () => Math.floor(Date.now() / 15_000) * 15_000,
    () => null,
  );

  const heldByOther =
    clock != null &&
    match.editing &&
    match.editing.byEmail !== viewerEmail &&
    clock - new Date(match.editing.at).getTime() < HOLD_STALE_MS
      ? match.editing.byEmail
      : undefined;

  /**
   * Autosave. *"Can we autosave — don't require ppl to hit extra
   * buttons."*
   *
   * `edits` counts changes and `saved` counts how many of them have reached the
   * server. Debounced by a second, so a flurry of taps is one write rather than
   * five, and the server folds the audit entries on top of that (`coalesce` on
   * `match.scored`) — without which a day of scoring would bury the changelog,
   * which is the same mistake all over again.
   *
   * **Nothing here is optimistic.** A failed autosave says so and offers to send
   * again; the same rule the check-in board follows, and for the same reason —
   * it is the same venue wifi. Marks stay on screen when a save fails, because
   * throwing away what somebody entered is a worse answer than telling them it
   * has not landed yet.
   */
  const [edits, setEdits] = React.useState(0);
  const [saved, setSaved] = React.useState(0);
  const [failure, setFailure] = React.useState<string | null>(null);

  const setBout = (key: string, patch: Partial<BoutScore>) => {
    // `?? emptyBout()`, because a key may not be in state yet. Sudden death is
    // the real case: it is seeded above only when one was already stored, so the
    // first mark of a tiebreak would otherwise build `{ events }` alone — no
    // `winner`, which the schema requires — and the save was refused with a
    // field path. Found 2026-08-13; it meant a drawn team knockout could not be
    // recorded by anyone. The same fallback is already at the render site.
    setBouts((current) => ({
      ...current,
      [key]: { ...(current[key] ?? emptyBout()), ...patch },
    }));
    setEdits((n) => n + 1);
  };

  const running = React.useMemo(
    () =>
      tallyMatch({
        division: {
          kind: match.kind,
          teamSize: match.teamSize,
          specialRules: match.handicapEnabled
            ? [
                {
                  kind: "short-team-handicap",
                  playsTwicePosition: "Chuken",
                  penalty: match.handicapPenalty,
                },
              ]
            : [],
        },
        bouts,
        ...(match.handicapEnabled ? { shortTeam } : {}),
        ...(tiebreak.red && tiebreak.white ? { tiebreak } : {}),
      }),
    [
      bouts,
      match.handicapEnabled,
      match.handicapPenalty,
      match.kind,
      match.teamSize,
      shortTeam,
      tiebreak,
    ],
  );

  /**
   * Every scheduled bout has finished — settled by its marks, or said to be.
   *
   * `boutComplete` rather than the stored flag, which is what lets a bout at
   * 2–0 count as over without anybody ticking a box:
   * the only ending the marks cannot express is the clock running out at 0–0 or
   * 1–0, and that is the one case "Fought" still exists for.
   */
  /**
   * What the sheet would post if *Record result* were pressed now.
   *
   * **An individual match is its one bout**, so pressing the button *is* the
   * statement that the bout is over — there is no checkbox to tick and there
   * must not be a state where the button is grey with nothing to explain it.
   * That is the whole complaint this rebuild started from, and requiring
   * `completed` on an individual bout reintroduced it for the commonest result
   * of all: 1–0 when the clock ran out.
   *
   * A team match keeps its bouts as they are — five finish one at a time.
   */
  const recorded = React.useMemo(
    () =>
      match.kind === "team"
        ? bouts
        : {
            ...bouts,
            [keys[0]]: { ...(bouts[keys[0]] ?? emptyBout()), completed: true },
          },
    [bouts, keys, match.kind],
  );

  // `boutIn`, so a team bout with marks on it counts without the checkbox —
  // the same rule the server tallies with, or this screen would refuse to
  // record a result the server would have accepted.
  const everyBoutIn =
    match.kind === "team" ? keys.every((key) => boutIn(bouts[key], match.kind)) : true;
  const wouldDraw = running.winner === "draw";

  /** What recording would produce: a draw, or somebody winning. */
  const drawIfRecorded =
    match.kind === "team"
      ? wouldDraw
      : resolveBout(recorded[keys[0]]) === "draw";

  /**
   * Which team opened the match, and at which position.
   *
   * Only for a team match: an individual one has a single bout and `BoutRow`
   * already says it, and repeating it above would be the same sentence twice.
   * Derived from the bouts being edited rather than from `match.firstPointLabel`
   * so it tracks the last tap — the stored label is for the read-only boards.
   */
  const opened = React.useMemo(
    () =>
      match.kind === "team"
        ? firstPointOfMatch(
            {
              kind: match.kind,
              ...(match.teamSize ? { teamSize: match.teamSize } : {}),
            },
            bouts,
          )
        : undefined,
    [bouts, match.kind, match.teamSize],
  );

  // A drawn knockout team match is resolved on the floor, not declared: the
  // captains name a representative each and they fight one point.
  const suddenDeath = needsSuddenDeath(
    {
      kind: match.kind,
      ...(match.teamSize ? { teamSize: match.teamSize } : {}),
    },
    match.rules,
    { winner: everyBoutIn && wouldDraw ? "draw" : running.winner, bouts },
  );
  const tiebreakNamed = Boolean(tiebreak.red && tiebreak.white);
  // One point ends a daihyosen — see `suddenDeathDecided`. Asking `boutComplete`
  // for two left *Record result* disabled over a tiebreak that had been won.
  const tiebreakDone = suddenDeathDecided(bouts[SUDDEN_DEATH_KEY]) && tiebreakNamed;

  // Only individual matches and pool team matches are actually stuck. A team
  // knockout has somewhere to go, so it gets the sudden-death panel instead of
  // a warning telling it to fetch an organizer.
  //
  // Asked of what *recording* would write rather than of what has been ticked,
  // so an individual knockout is caught here instead of by the server — and
  // never gated on whether anybody has scored yet. A first attempt hid this
  // until the sheet had a mark on it, which left a fresh knockout offering
  // *Record hikiwake* on a match that cannot be drawn. The standard this file
  // already holds itself to is the answer: a refusal somebody cannot get past
  // has to say what would get them past it, so the paragraph shows whenever the
  // button is disabled — on an untouched sheet it doubles as a statement of what
  // this stage allows.
  const stuck =
    match.rules.mustDecide && everyBoutIn && drawIfRecorded && !suddenDeath;

  /**
   * `onSave` is an inline arrow on both boards, so it is a new function every
   * render. Held in a ref and updated in an effect — putting it in the autosave
   * effect's dependencies would fire a write on every render, and reading a ref
   * during render is a lint error the lint is right about.
   */
  const onSaveRef = React.useRef(onSave);
  React.useEffect(() => {
    onSaveRef.current = onSave;
  });

  /**
   * The save itself, shared by the autosave and by *Record result*.
   *
   * `at` is the edit count this write covers, so a save that lands can mark
   * exactly what it carried as saved — and taps made *while* it was in flight
   * stay counted as unsaved and get their own write.
   */
  const submit = React.useCallback(
    async (state: MatchState, at: number, announce: boolean) => {
      setSaving(true);
      try {
        const result = await onSaveRef.current({
          matchId: match.id,
          // Recording completes an individual match's bout; autosaving never
          // does — a sheet being filled in is not a sheet that is finished.
          bouts: state === "completed" ? recorded : bouts,
          ...(match.handicapEnabled ? { shortTeam } : {}),
          ...(tiebreak.red && tiebreak.white ? { tiebreak } : {}),
          expectedUpdatedAt: baseVersion,
          state,
        });
        if (!result.ok) {
          const problem = result.problems?.[0] ?? "That could not be saved";
          setFailure(problem);
          if (announce) toast.error(problem);
        } else {
          setFailure(null);
          setSaved(at);
          // Move the baseline on, or the next save collides with this one —
          // which with autosave is every second tap rather than a rare clash.
          if (result.value?.updatedAt) setBaseVersion(result.value.updatedAt);
          if (announce)
            toast.success(
              state === "completed" ? "Result recorded" : "Score saved",
            );
        }
        return result;
      } finally {
        setSaving(false);
      }
    },
    [
      bouts,
      recorded,
      shortTeam,
      tiebreak,
      baseVersion,
      match.id,
      match.handicapEnabled,
    ],
  );

  React.useEffect(() => {
    if (edits === saved || saving) return;
    const at = edits;
    const timer = setTimeout(() => {
      // A completed match being reviewed stays completed: autosaving it back to
      // `active` would quietly un-finish a result somebody has already called.
      void submit(
        match.state === "completed" ? "completed" : "active",
        at,
        false,
      );
    }, 1_000);
    return () => clearTimeout(timer);
  }, [edits, saved, saving, submit, match.state]);

  /**
   * An organizer entered this and has not handed it back.
   *
   * *"volunteers can't undo what admins write unless admins say ok."* The sheet
   * stays **visible** — every mark, exactly as entered — because a court table
   * that cannot read the result cannot check it against the paper either. A
   * disabled `fieldset` is what makes that one line rather than a `disabled`
   * prop threaded through every control: it turns off every button, checkbox and
   * select inside it, including *Record result*.
   */
  const lockedToOrganizers = Boolean(match.organizerScored) && !canOverrideLock;

  return (
    <div className="space-y-4">
      {lockedToOrganizers && (
        <p className="flex items-center gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-xs">
          <Lock className="size-3.5 shrink-0 text-warn" />
          <span>
            <strong>{match.organizerScored?.byEmail}</strong> entered this
            result. You can read it but not change it — ask them to release it
            if it is wrong.
          </span>
        </p>
      )}
      {/*
        A warning, never a block. Somebody has to be able to take a match over —
        the alternative is a court waiting ninety seconds because the person who
        opened the sheet walked off with it.
      */}
      {heldByOther && (
        <p className="flex items-center gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-xs">
          <Lock className="size-3.5 shrink-0 text-warn" />
          <span>
            <strong>{heldByOther}</strong> has this match open. You can still
            score it — check with them first, or their entry will be the one
            that gets refused.
          </span>
        </p>
      )}

      {/*
        One `disabled` for the whole sheet.

        A fieldset turns off every button, checkbox and select inside it, so the
        organizer lock does not have to be threaded through `BoutRow`,
        `SuddenDeath`, `TeamNoShow` and each footer button — four places that
        would each be a chance to miss one. `min-w-0` because a fieldset will not
        shrink below its content's intrinsic width without it, which on a phone
        at a court table is a horizontal scrollbar.

        The server refuses the write regardless; this is so nobody taps a control
        that was never going to take.
      */}
      <fieldset disabled={lockedToOrganizers} className="min-w-0 space-y-4">
        {/*
        Red first, white second — everywhere in the app, and the swatch rather
        than the position is what says which is which. The organizer was offered
        the paper sheet's white-on-the-left and chose uniformity: "let's have
        everything be uniform, so we can keep it red - white".
      */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <SideBadge
              side="red"
              name={match.redLabel}
              nameClassName="font-medium"
            />
            <span className="text-2xl font-semibold tabular-nums">
              <span className={cn(running.winner === "red" && "text-primary")}>
                {running.redPoints}
              </span>
              <span className="mx-1 text-muted-foreground">–</span>
              <span
                className={cn(running.winner === "white" && "text-primary")}
              >
                {running.whitePoints}
              </span>
            </span>
            <SideBadge
              side="white"
              name={match.whiteLabel}
              nameClassName="font-medium"
            />
          </div>
          {match.kind === "team" && (
            <span className="text-xs text-muted-foreground">
              bouts won · {running.redIpponTotal}–{running.whiteIpponTotal} on
              ippons
              {opened && (
                <>
                  {" · first point "}
                  {opened.from === "hansoku"
                    ? "on hansoku"
                    : IPPON_LABEL[opened.from]}{" "}
                  to {opened.side === "red" ? match.redLabel : match.whiteLabel}{" "}
                  at {opened.boutKey}
                </>
              )}
            </span>
          )}
        </div>

        {match.handicapEnabled && (
          <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-muted/30 p-3 text-xs">
            <span className="font-medium">Short team</span>
            {(["red", "white"] as SideId[]).map((side) => (
              <label key={side} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={shortTeam[side]}
                  onChange={(e) => {
                    setShortTeam({ ...shortTeam, [side]: e.target.checked });
                    setEdits((n) => n + 1);
                  }}
                />
                {side === "red" ? match.redLabel : match.whiteLabel} is short
              </label>
            ))}
            <span className="text-muted-foreground">
              {/* A program's note, verbatim in spirit: the shinpan call and the
                scoreboard stay honest, and the table does the subtraction. */}
              Deducts {match.handicapPenalty} from that team&rsquo;s result, not
              from the bouts.
            </span>
          </div>
        )}

        {/*
          Naming the order, off the paper sheet. Above the bouts because
          that is the order the work happens in at a court table: the lineup is
          transcribed when the teams arrive, the marks are made as they fight.

          Deliberately small and closed. It is optional, most tables will not
          use it, and it must not look like a step somebody has to complete
          before they can score.
        */}
        {match.kind === "team" && match.redTeamId && match.whiteTeamId && (
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <LineupEditor
              court={match.court}
              division={{
                id: match.divisionId,
                name: match.divisionName,
                kind: match.kind,
                ...(match.teamSize ? { teamSize: match.teamSize } : {}),
              }}
              teamId={match.redTeamId}
              teamName={match.redLabel}
              side="red"
              roster={rosterFor("red")}
            />
            <LineupEditor
              court={match.court}
              division={{
                id: match.divisionId,
                name: match.divisionName,
                kind: match.kind,
                ...(match.teamSize ? { teamSize: match.teamSize } : {}),
              }}
              teamId={match.whiteTeamId}
              teamName={match.whiteLabel}
              side="white"
              roster={rosterFor("white")}
            />
          </div>
        )}

        {/*
          Who fights each position, if anybody has said. Computed here
          rather than in `BoutRow` so the row stays a control and not a lookup,
          and returns undefined for every bout on a match nobody transcribed,
          which is most of them.
        */}
        <div className="space-y-2">
          {keys.map((key) => (
            <BoutRow
              key={key}
              label={match.kind === "team" ? key : "Match"}
              {...(fightersAt(key) ? { fighters: fightersAt(key) } : {})}
              bout={bouts[key] ?? emptyBout()}
              redLabel={match.redLabel}
              whiteLabel={match.whiteLabel}
              rules={match.rules}
              // An individual match *is* its one bout, and pressing *Record
              // result* is already the statement that it is finished. Two
              // controls for one fact is the tap this rebuild removes.
              showFought={match.kind === "team"}
              onChange={(patch) => setBout(key, patch)}
            />
          ))}
        </div>

        {suddenDeath && (
          <SuddenDeath
            match={match}
            bout={bouts[SUDDEN_DEATH_KEY] ?? emptyBout()}
            tiebreak={tiebreak}
            onNameChange={(next) => {
              setTiebreak(next);
              setEdits((n) => n + 1);
            }}
            onChange={(patch) => setBout(SUDDEN_DEATH_KEY, patch)}
          />
        )}

        {/*
        A drawn pool match is a real, final result and needs no warning. A drawn
        knockout has to be resolved — and if the division's own rules allow
        neither encho nor hantei, the scorekeeper has nothing to resolve it with
        and should be told to fetch somebody rather than left guessing.
      */}
        {stuck && (
          <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs">
            This is {STAGE_PHRASE[match.stage]} and it cannot end level.{" "}
            {match.rules.unresolvable
              ? "These rules allow neither encho nor hantei, so an organizer has to declare the result."
              : `Record ${
                  match.rules.encho && match.rules.hantei
                    ? "an encho or a hantei"
                    : match.rules.encho
                      ? "an encho"
                      : "a hantei"
                }, or have an organizer declare the result.`}
          </p>
        )}

        {/*
        Why *Record result* cannot be pressed yet.
 
        The other two reasons already speak: a stuck draw prints a paragraph
        above, and sudden death has a whole panel. **An unticked "Fought" said
        nothing at all** — the button was simply grey, and on 2026-08-13 both an
        organizer and the person who had written the feature that morning failed
        to work out why, on a match already sitting at 0–2.
 
        That is the same standard the desk holds itself to: a refusal somebody
        cannot get past has to say what would get them past it. On the day this
        is a court table stalling with a queue behind it.
      */}
        {!everyBoutIn && !stuck && keys.length > 1 && (
          <p className="text-xs text-muted-foreground">
            A bout finishes itself at two points, on a forfeit, on a hantei or
            on an X. Tick Fought on one that ran out of time level or at 1–0.
            The result can be recorded once every position is in.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {/*
          What the sheet has done with what was typed into it.

          Never optimistic: "Saved" appears when the server has it, and a failure
          says so and stays until it is dealt with rather than fading. A court
          table on bad wifi has to be able to see the difference between "the app
          has this" and "the app is holding this".
        */}
          <span
            className="mr-auto text-xs text-muted-foreground"
            aria-live="polite"
          >
            {failure ? (
              <span className="text-destructive">Not saved — {failure}</span>
            ) : saving ? (
              "Saving…"
            ) : edits === 0 ? (
              ""
            ) : edits === saved ? (
              "Saved"
            ) : (
              "Saving…"
            )}
          </span>

          {failure && (
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() =>
                void submit(
                  match.state === "completed" ? "completed" : "active",
                  edits,
                  true,
                )
              }
            >
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              Try again
            </Button>
          )}

          {/*
          Hikiwake, for the person looking at this row rather than at the bout.

          The same state the centre X writes, reached from the other end — one
          mark, two ways in, and the button below then says *Record hikiwake* so
          nobody records a draw without seeing that it is one. Individual matches
          only: a team match is drawn by its bouts, and there is a per-bout X on
          each of them.
        */}
          {match.kind !== "team" &&
            match.rules.allowDraw &&
            bouts[keys[0]]?.decision !== "draw" && (
              <Button
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() =>
                  setBout(keys[0], {
                    decision: "draw",
                    winner: "draw",
                    completed: true,
                  })
                }
              >
                Tie
              </Button>
            )}

          {onCancel && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onCancel}
              disabled={saving}
            >
              Close
            </Button>
          )}

          {/*
          The one button left, and the reason it survived autosave: recording a
          result writes the winner and `fillPlaceholders` derives the next
          round's names from it on the same save. Auto-completing would advance a
          bracket the instant the last "Fought" box was ticked — including on a
          mis-tap — and undoing that means unpicking a round already called over
          a radio. Every *mark* saves itself; saying the match is over is said.
        */}
          {/*
          Still gated on every position being in, and deliberately.

          An earlier draft let this sweep unmarked bouts to hikiwake behind one
          prompt. That guarded nothing real: a position with no marks is either a
          forfeit — which has its own button and settles the bout — or one that
          ran out of time at 1–0, which is **not** a draw and must not be swept
          into one. What is gone is the five ticks a *settled* bout needed; a
          bout that ended level or at 1–0 is still somebody's to state.
        */}
          <Button
            size="sm"
            onClick={async () => {
              const result = await submit("completed", edits, true);
              if (result.ok) onRecorded?.(match.id);
            }}
            // A team knockout that went to sudden death is not finished until
            // somebody has won the extra bout and both captains have been named.
            disabled={
              saving || !everyBoutIn || stuck || (suddenDeath && !tiebreakDone)
            }
          >
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            {/* Say what pressing it will write. A 0–0 pool match is a real result
              and this is the moment to be sure that is what is being recorded. */}
            {everyBoutIn && !suddenDeath && drawIfRecorded && !stuck
              ? "Record hikiwake"
              : "Record result"}
          </Button>
        </div>

        {/*
        One tap instead of five, writing the same per-bout forfeits. At the foot
        with the other things that end a match — the old whole-match panel sat
        above the bouts, where it read as a verdict rather than a button.
      */}
        {match.kind === "team" && (
          <div className="flex justify-end">
            <TeamNoShow
              redLabel={match.redLabel}
              whiteLabel={match.whiteLabel}
              disabled={saving}
              onForfeitAll={(absent) => {
                setBouts((current) => ({
                  ...current,
                  ...Object.fromEntries(
                    keys.map((key) => [
                      key,
                      {
                        ...(current[key] ?? emptyBout()),
                        ...forfeitedBout(absent),
                      },
                    ]),
                  ),
                }));
                setEdits((n) => n + 1);
              }}
            />
          </div>
        )}
      </fieldset>
    </div>
  );
}

/**
 * The extra bout, and who fought it.
 *
 * Two dropdowns rather than a text field: the bout has to attach to two
 * registrations or it appears in nobody's record and cannot be checked against
 * who was actually on the floor. The app offers each team's roster and the
 * captains choose — it never guesses, because there is nothing in the data that
 * says who a team would put up.
 */
function SuddenDeath({
  match,
  bout,
  tiebreak,
  onNameChange,
  onChange,
}: {
  match: ScoreSheetMatch;
  bout: BoutScore;
  tiebreak: { red: string; white: string };
  onNameChange: (next: { red: string; white: string }) => void;
  onChange: (patch: Partial<BoutScore>) => void;
}) {
  const rosterFor = (side: SideId) => match.rosters?.[side] ?? [];

  return (
    <div className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-3">
      <div>
        <p className="text-sm font-medium">Sudden death</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Level after every bout. Each team names one representative and they
          fight — first point wins, no time limit. The score above stays as the
          teams left it.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {(["red", "white"] as SideId[]).map((side) => {
          const roster = rosterFor(side);
          return (
            <div key={side} className="space-y-1 text-xs">
              <p className="text-muted-foreground">
                {side === "red" ? match.redLabel : match.whiteLabel} fields
              </p>
              {roster.length === 0 ? (
                <p className="rounded border bg-background p-2 text-muted-foreground">
                  No roster for this team — an organizer has to declare the
                  result.
                </p>
              ) : (
                <Choice
                  value={tiebreak[side] || "none"}
                  options={[
                    { value: "none", label: "Not named" },
                    ...roster.map((fighter) => ({
                      value: fighter.registrationId,
                      label: fighter.name,
                    })),
                  ]}
                  triggerClassName="w-full"
                  // Native, for the reason set out on `Choice`'s own prop: the
                  // styled listbox cannot be changed by anything but a hand on
                  // a mouse. The server checks both names against the rosters
                  // and a knockout final cannot be recorded until they are set,
                  // so this is a value with consequences worth testing — it was
                  // simply out of reach when the hantei controls were converted.
                  native
                  onChange={(v) =>
                    onNameChange({ ...tiebreak, [side]: v === "none" ? "" : v })
                  }
                />
              )}
            </div>
          );
        })}
      </div>

      <BoutRow
        label="Tiebreak"
        bout={bout}
        redLabel={match.redLabel}
        whiteLabel={match.whiteLabel}
        rules={suddenDeathRules()}
        onChange={onChange}
      />
    </div>
  );
}
