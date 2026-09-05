import { boutKeys } from "@/lib/scoring";
import type { Division, TeamPosition } from "@/types";

/**
 * Who fights in which position, and what to print when nobody has said.
 *
 * **Pure** — `scripts/verify-lineups.mjs` checks it.
 *
 * Three things about this were already true before any of it was built, and
 * they are why the change is small:
 *
 *   1. `boutKeys()` already returns `Senpo, Jiho, Chuken, Fukusho, Taisho` — or
 *      `Senpo, Chuken, Taisho` for a three-person team, which is what the
 *      sheets print. The score is *already* keyed by position.
 *   2. No bout row anywhere displays a person's name. `rosters` exists on the
 *      score sheet for one purpose: naming a sudden-death representative.
 *   3. `TeamMember.position` has been declared, documented as *"only set if
 *      someone deliberately pre-planned the order"*, and never written.
 *
 * So the fallback the organizer asked for — *"if staff does not confirm names,
 * then it should just be senpo, jiho, chuken, fukusho, taisho"* — is the
 * existing behaviour. What is new is a names layer over it.
 *
 * **There is no lock, and that is deliberate.** Lineups are written on paper at
 * lunch and handed in; that hand-in is what fixes them, and it happens entirely
 * off-screen. An app-side lock would be a second, weaker copy of a rule the
 * paper already enforces, plus one more thing to explain and be asked to
 * override at 11:40 on a Sunday. A name sits against a position until somebody
 * changes it, and scoring writes it into `MatchScore.lineups`, where it stops
 * being editable for the same reason every other scored fact does.
 *
 * **Every screen must be complete with no names at all.** Not a default — a
 * requirement. The organizer: *"don't make it required tho bc we might be too
 * busy to do it so going by rows and no names is also acceptable."* Nothing may
 * become unreachable, unscoreable or unprintable because a busy court skipped
 * this.
 */

/** Somebody who could stand in a position. */
export interface LineupFighter {
  registrationId: string;
  name: string;
  position?: TeamPosition;
}

export interface LineupSlot {
  position: string;
  fighter?: LineupFighter;
}

/** The positions a division fights, in the order they are fought. */
export function positionsFor(division: Pick<Division, "kind" | "teamSize">): string[] {
  return division.kind === "team" ? boutKeys(division) : [];
}

/**
 * One side's lineup: every position the division fights, filled or not.
 *
 * Always returns a slot per position, never only the filled ones. A sheet with
 * three rows because two seats are unnamed is a sheet that has lost two bouts,
 * and the bouts are fought whether or not anybody typed a name.
 */
export function lineupSlots(
  division: Pick<Division, "kind" | "teamSize">,
  fighters: readonly LineupFighter[]
): LineupSlot[] {
  return positionsFor(division).map((position) => {
    const fighter = fighters.find((f) => f.position === position);
    return fighter ? { position, fighter } : { position };
  });
}

/** Nobody has been named. The common case, and never an error. */
export function lineupIsEmpty(slots: readonly LineupSlot[]): boolean {
  return slots.every((slot) => !slot.fighter);
}

/**
 * How many seats are named, for a court table deciding whether to bother.
 *
 * Deliberately not "is it valid". A half-filled lineup is a legitimate state —
 * somebody typed two names and got called away — and the sheet renders it with
 * two names and three position labels.
 */
export function lineupFilled(slots: readonly LineupSlot[]): number {
  return slots.filter((slot) => slot.fighter).length;
}

/**
 * Why this assignment cannot be saved, or null when it can.
 *
 * Both refusals are about the same mistake made two ways. A court table typing
 * from paper under time pressure will occasionally put one person in two
 * positions, or leave a stale name behind while adding a new one — and either
 * would produce a sheet claiming somebody fights twice, which no rule of the
 * tournament allows and which nothing downstream would catch.
 */
export function assignmentProblem(input: {
  division: Pick<Division, "kind" | "teamSize">;
  roster: readonly LineupFighter[];
  /** position → registrationId. An absent or empty value clears that seat. */
  assignments: Record<string, string | undefined>;
}): string | null {
  const { division, roster, assignments } = input;
  const positions = new Set(positionsFor(division));
  if (!positions.size) return "That division does not fight in positions.";

  const seen = new Map<string, string>();
  for (const [position, registrationId] of Object.entries(assignments)) {
    if (!registrationId) continue;

    if (!positions.has(position)) {
      return `${position} is not a position in this division.`;
    }

    const fighter = roster.find((f) => f.registrationId === registrationId);
    if (!fighter) return "Somebody in that lineup is not on this team.";

    const already = seen.get(registrationId);
    if (already) {
      return `${fighter.name} cannot fight both ${already} and ${position}.`;
    }
    seen.set(registrationId, position);
  }

  return null;
}

/**
 * Apply an assignment to a roster, returning the members as they should be
 * stored.
 *
 * Clears a position from anybody the assignment did not name, so a lineup is
 * always the whole answer rather than an accumulation of edits — the state that
 * would otherwise leave a person holding Chuken from an hour ago while the new
 * Chuken is also stored.
 */
export function applyAssignment(
  roster: readonly LineupFighter[],
  assignments: Record<string, string | undefined>
): { registrationId: string; position?: TeamPosition }[] {
  const positionOf = new Map<string, string>();
  for (const [position, registrationId] of Object.entries(assignments)) {
    if (registrationId) positionOf.set(registrationId, position);
  }
  return roster.map((f) => {
    const position = positionOf.get(f.registrationId);
    return position
      ? { registrationId: f.registrationId, position: position as TeamPosition }
      : { registrationId: f.registrationId };
  });
}

/**
 * What to print on the bout row.
 *
 * The position is always there; the name joins it when there is one. Never the
 * name alone — the position is what the sheet is keyed by, what the hall calls,
 * and what somebody comparing a screen to a paper bracket is looking for.
 */
export function boutRowLabel(slot: LineupSlot): string {
  return slot.fighter ? `${slot.position} · ${slot.fighter.name}` : slot.position;
}
