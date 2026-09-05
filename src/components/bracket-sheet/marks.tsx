/**
 * The small parts — a name, a side mark, an advancing line.
 *
 * Split out of `bracket-sheet.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { SideSwatch } from "@/components/side-badge";
import { type DiagramSlot } from "@/lib/brackets";
import { shortName, surnameOf } from "@/lib/publication";
import { cn } from "@/lib/utils";
import type { MatchStage } from "@/types";
import { type SheetEntrant } from "./sheet";

/**
 * "MKA4" as the program prints it: 4.
 *
 * The trailing digits, which is the number the junction carries; everything
 * before them is the division and the court, both of which are already at the
 * top of the sheet. A code that does not end in digits is left whole rather
 * than guessed at.
 */
export function printedNumber(code: string | undefined): string {
  if (!code) return "";
  return /\d+$/.exec(code)?.[0] ?? code;
}

/**
 * Which tasuki somebody wears: the swatch, and the letter beside it.
 *
 * **`SideSwatch`, not a second red box.** already settled what aka
 * and shiro look like in this app — including why white is a white fill with a
 * border rather than a grey one, and why `--side-white` is never drawn as text.
 * A bracket that invented its own pair would be a second answer to a question
 * with one.
 *
 * The **letter is the addition** here, and it is not decoration: hue alone fails
 * a red-green colourblind reader, and this is the one screen where the mark has
 * to survive being glanced at across a hall. `SideSwatch` is `aria-hidden`, so
 * the letter is also what a screen reader gets.
 *
 * Screen only. Paper carries no result and no tasuki: the sheet goes to the
 * court table blank, and a red box photocopies to the same grey as a white one.
 */
function SideMark({ side }: { side: "red" | "white" }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5" title={side === "red" ? "Red" : "White"}>
      <SideSwatch side={side} className="size-2" />
      <span className="font-mono text-[9px] leading-none opacity-70">
        {side === "red" ? "R" : "W"}
      </span>
    </span>
  );
}

/**
 * One entry slot: the mark, then the name.
 *
 * A thin wrapper rather than a prop on `Name`, because the mark belongs to the
 * *slot* — which corner of which match this line feeds — and `Name` is also used
 * where there is no side to speak of. It also keeps `Name`'s print path exactly
 * as it was.
 */
export function SlotName({
  slot,
  entrant,
  matchHref,
  won,
  print: forPrint,
  ...rest
}: {
  slot: DiagramSlot;
  entrant?: SheetEntrant;
  matchHref?: (matchId: string) => string;
  /** This slot's side won the match it feeds. */
  won?: boolean;
  print?: boolean;
  top: string;
  left: number;
  width: number;
  height: number;
  pickedId?: string | null;
  onPick?: (entrantId: string) => void;
  disabled?: boolean;
}) {
  return (
    <Name
      label={slot.label}
      {...(forPrint ? { print: forPrint } : {})}
      {...(slot.sourceRef ? { sourceRef: slot.sourceRef } : {})}
      {...(entrant ? { entrant } : {})}
      // A slot still waiting on another match has no tasuki to wear yet, and a
      // mark against "Winner of 3" would be a colour assigned to nobody.
      {...(!forPrint && entrant ? { side: slot.side } : {})}
      {...(matchHref && !forPrint ? { href: matchHref(slot.matchId) } : {})}
      {...(won ? { won } : {})}
      {...rest}
    />
  );
}

/**
 * The winner's name, written along the line they leave the junction on.
 *
 * Sits **above** the rule rather than centred on it, which is where a pen puts
 * it on paper and is what keeps the line itself unbroken. `truncate` inside one
 * column width is the guarantee that a long surname cannot bleed into the next
 * round's junction — the entry column is frozen alongside, so the whole name is
 * always readable to the left of whatever this shortens.
 *
 * A **team keeps its whole name**: `surnameOf("Clearwater A")` would be `"A"`, and a
 * team name has no surname in it. `kind` is what tells them apart, and an
 * unknown label is left whole rather than guessed at.
 */
export function Advance({
  left,
  width,
  top,
  label,
  entrant,
  side,
  href,
}: {
  left: number;
  width: number;
  top: string;
  label: string;
  entrant?: SheetEntrant;
  side?: "red" | "white";
  /** The match this winner came out of — the one worth opening from here. */
  href?: string;
}) {
  /**
   * **Only shortened when we positively know it is a person.**
   * `kind !== "team"` was the first version, and it shortened every entrant
   * whose kind had not been carried through — which turned "CDK C" into "C" on
   * the deployed sheet. Asking the question the other way round makes a missing
   * kind leave the name whole, which is the safe direction.
   */
  const short =
    entrant?.lineLabel ?? (entrant?.kind === "individual" ? surnameOf(label) : label);
  const body = (
    <>
      {side && <SideMark side={side} />}
      <span className="min-w-0 truncate font-medium" title={label}>
        {short}
      </span>
    </>
  );
  const box = { left: `${left}rem`, width: `${width}rem`, top };
  const shape =
    "absolute flex -translate-y-full items-center gap-1 pb-0.5 pl-1 text-[10px] leading-tight";

  if (href) {
    return (
      <a href={href} style={box} className={cn(shape, "hover:underline")}>
        {body}
      </a>
    );
  }
  return (
    <span style={box} className={shape}>
      {body}
    </span>
  );
}

/** One horizontal line, at an already-reflected, already-scaled position. */
export function Rule({ left, width, top }: { left: number; width: number; top: string }) {
  return (
    <span
      aria-hidden
      style={{ left: `${left}rem`, width: `${width}rem`, top }}
      className="absolute h-0.5 -translate-y-1/2 bg-current"
    />
  );
}

/**
 * A name on the left of the sheet.
 *
 * The box is exactly one row tall and the line meets it at its centre, which is
 * what makes a junction land halfway between two names however deep the tree
 * gets. A slot nobody has qualified for yet shows how it gets filled — "A1",
 * "Seed 4", "Winner of A" — because a blank line tells a court manager nothing.
 */
function Name({
  top,
  left,
  width,
  height,
  label,
  sourceRef,
  entrant,
  side,
  href,
  won,
  pickedId,
  onPick,
  disabled,
  print: forPrint,
}: {
  /**
   * Smaller type, on the sheet and in its preview both.
   *
   * Not a `print:` variant: the preview is what somebody looks at before
   * spending forty sheets of paper, and a preview that renders at a different
   * size from the page is a preview of something else. The program's own names
   * are about this size against a Letter page.
   */
  print?: boolean;
  top: string;
  /** In `rem`, from the block's own left edge. 0 unless the block is mirrored. */
  left: number;
  /** In `rem`. `NAME_WIDTH` unscaled; smaller when the block is. */
  width: number;
  /** In `rem`. `ROW` unscaled; smaller when the block is. */
  height: number;
  label: string;
  sourceRef?: string;
  entrant?: SheetEntrant;
  /**
   * Which tasuki this line wears in the match it feeds. Screen only, and set
   * only where somebody real is standing there — see `SlotName`.
   */
  side?: "red" | "white";
  /** Won the match this line feeds — bold, the way a sheet is marked up. */
  won?: boolean;
  /**
   * Where tapping this name goes — the match it feeds. Screen only.
   *
   * **Mutually exclusive with `onPick`**, and the two never meet: `onPick` is
   * the organizer seeding a draw by swapping two names, `href` is a reader on
   * the public sheet opening the match. A slot with neither is plain text, as
   * it is on paper.
   */
  href?: string;
  pickedId?: string | null;
  onPick?: (entrantId: string) => void;
  disabled?: boolean;
}) {
  // A slot filled by an earlier match is not a person and cannot be swapped —
  // moving it would mean moving whoever eventually stands there.
  const swappable = Boolean(entrant) && Boolean(onPick) && !disabled;
  const picked = Boolean(entrant && pickedId && pickedId === entrant.id);

  const body = (
    <>
      {side && <SideMark side={side} />}
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          // The winner in bold, as a court table marks up the sheet. Screen
          // only: paper goes out blank and is written on by hand.
          won && !forPrint && "font-semibold",
          !entrant && "italic opacity-60",
          entrant?.withdrawn && "line-through"
        )}
        {...(entrant?.withdrawn ? { title: `Withdrawn — ${entrant.withdrawn.reason}` } : {})}
      >
        {/*
          **Screen only, and never a team.** The organizer asked for
          "R. Fairbanks-Zabriskie" everywhere on the sheet so a phone has room
          for the rounds. Paper keeps the full name: the printed program is a
          settled artefact and its name column was sized against the real one.

          `labelIsFinal` opts out entirely — the public pages arrive with the
          name they publish and this must not shorten it a second time. See the
          field's own note.
        */}
        {entrant
          ? !forPrint && entrant.kind === "individual" && !entrant.labelIsFinal
            ? shortName(label)
            : label
          : sentenceCase(sourceRef ?? label)}
      </span>
      {entrant?.withdrawn && <span className="shrink-0 font-bold">W/D</span>}
      {entrant?.priorPlace && (
        // Screen only. Useful while seeding, noise on a sheet at
        // a court table, so it carries `no-print` rather than a prop: the same
        // rule every other screen-only mark on this sheet already follows.
        <span className="no-print shrink-0 font-medium">
          {entrant.priorPlace === 1 ? "1st" : entrant.priorPlace === 2 ? "2nd" : "3rd"}
        </span>
      )}
      {entrant?.rankLabel && <span className="shrink-0 opacity-60">{entrant.rankLabel}</span>}
      {/*
        A person's club, and never a team's.
        The program prints "ORC" beside Casey Eastwood and prints nothing beside
        "Eastern Combined" — because a composite team's dojo string is
        "ASH/BRC/CVW/DNM/ELM", which is longer than the name it is meant to
        qualify and squeezed that name to a quarter of its box. The team's name
        is already the answer to which club it is.
      */}
      {entrant?.dojoAbbrev && !(forPrint && entrant.kind === "team") && (
        <span className="shrink-0 font-mono">{entrant.dojoAbbrev}</span>
      )}
    </>
  );

  const shape = cn(
    "absolute flex items-center gap-1.5 overflow-hidden border border-current px-1.5 text-left text-xs",
    forPrint && "gap-1 px-1 text-[10px] leading-tight",
    picked && "ring-2 ring-primary"
  );
  const box = { top, left: `${left}rem`, width: `${width}rem`, height: `${height}rem` };

  if (!swappable) {
    // A link only where somebody real is standing: a slot still reading
    // "Winner of 5" opens a match whose sides nobody knows, which is a modal
    // with nothing in it.
    if (href && entrant && !forPrint) {
      return (
        <a href={href} style={box} className={cn(shape, "hover:bg-accent")}>
          {body}
        </a>
      );
    }
    return (
      <span style={box} className={shape}>
        {body}
      </span>
    );
  }

  return (
    <button type="button" onClick={() => onPick!(entrant!.id)} style={box} className={cn(shape, "hover:bg-accent")}>
      {body}
    </button>
  );
}

/**
 * Blank for the ordinary rounds, which the column headings already number.
 *
 * The stage is printed only where it is the thing worth saying — a final is a
 * final wherever it sits, and a round-4 match of an eight-draw is just round 4.
 */
export const STAGE_NAME: Record<MatchStage, string> = {
  pool: "",
  seeding: "",
  // Never drawn: `knockoutMatches` keeps it off the tree entirely.
  tiebreak: "",
  elimination: "",
  quarterfinal: "QF",
  semifinal: "SF",
  "third-place": "3rd",
  final: "Final",
};

/** "winner of A" reads as a label, not a sentence fragment, at the head of a line. */
function sentenceCase(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}
