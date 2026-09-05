"use client";

import * as React from "react";

import { insertBlock, nextBlockId, onCourt, renumberCourt } from "@/lib/schedule-day";
import { SPLIT_LABELS, type CourtId, type ScheduleBlock } from "@/types";

/**
 * The grid's editing operations, away from the markup.
 *
 * Every one of them renumbers the whole affected court so `order` stays 10, 20,
 * 30 — gaps and ties are the two ways a hand-maintained order goes wrong, and
 * both are invisible until two blocks swap places on their own.
 *
 * Drag-and-drop is HTML5's, with no library: the payload is a block id, the
 * drop target is a court plus an index, and everything else is a re-sort. The
 * up/down buttons stay because this gets used on a tablet on a gym floor, where
 * HTML5 drag does not fire at all.
 */

export interface GridOps {
  /** Move an existing block to a court, before the block at `index`. */
  move: (blockId: string, court: CourtId, index: number) => void;
  /** Place a division that is not on the grid yet. */
  place: (divisionId: string, court: CourtId, index: number) => void;
  /** Add or remove courts for one division, keeping its existing blocks. */
  setCourtCount: (divisionId: string, count: number, courts: CourtId[]) => void;
  addBreak: (court: CourtId) => void;
  /**
   * Lunch. One block per court, tied by a group id, because it is one thing
   * that happens to the whole hall — but each court still has to carry its own
   * copy or its clock would not stop for it.
   *
   * `positionFor` says where in each court's order it goes, which the caller
   * works out from the grid: the point at which that court crosses noon. It is
   * placed, not pinned — where it lands is the answer, and appending it to the
   * bottom of every column put lunch at half past one.
   */
  addBreakEverywhere: (
    courts: CourtId[],
    label: string,
    minutes: number,
    positionFor: (court: CourtId) => number
  ) => void;
  /** Place a list of divisions, in order, on one court. */
  placeAll: (divisionIds: string[], court: CourtId) => void;
  /**
   * Pause a division at the next break on its court and resume it after.
   *
   * A program's own words, in italics under the lunch row: *"Men's 4Dan+
   * may pause halfway and resume after lunch depending on time."* A division too
   * long to finish before noon does not have to wait until after it.
   *
   * Undone by deleting either piece, which renumbers the other back to whole.
   */
  pauseAtBreak: (blockId: string, breakStartsAt: string) => void;
  /**
   * Hold a hall-wide break at a time, or let it float again.
   *
   * `"LUNCH will be around 12:00pm"` is normally an *answer*: the Add button
   * places the row and the grid reports where it lands. Typing a time here is
   * the other direction the type comment on `pinnedStart` describes — hold it
   * here regardless — so an organizer can drag lunch earlier and see which
   * court waits, or later and see which one that buys more of. `at: null`
   * removes the pin rather than setting it to `undefined`; Firestore rejects
   * the latter, so the keys are deleted, not blanked.
   */
  pinBreak: (blockId: string, at: string | null) => void;
  patch: (blockId: string, changes: Partial<ScheduleBlock>) => void;
  remove: (blockId: string) => void;
  nudge: (blockId: string, by: -1 | 1) => void;
}

/**
 * `unpin()` used to live here, and its absence is the point.
 *
 * The layout generators stamped every block with the time they happened to put
 * it at, so a block dragged somewhere else carried a stale instruction from a
 * layout that no longer existed — and because a pin means "not before", the
 * card sat at its old time with a gap above it that could not be closed. The
 * fix was a function that guessed whether a stored time was a decision or a
 * leftover.
 *
 * A division block cannot carry a pinned time at all now; the schema refuses
 * one. Its time is derived from what is above it on its court, which is the
 * only thing that was ever true. So there is nothing to guess and nothing to
 * strip.
 */

/** `nextBlockId`, under the name this file has always called it. */
const nextId = nextBlockId;

/**
 * Renumber the pieces of every paused division, in the order they run.
 *
 * Deleting the first half of a division left the second half numbered 2 with no
 * 1, which the schema refuses and the projection would hand half the matches to
 * nobody. A division back down to one block loses its number entirely, because
 * "part 1 of 1" is a piece of bookkeeping pretending to be a fact.
 */
function renumberParts(blocks: ScheduleBlock[]): ScheduleBlock[] {
  const groups = new Map<string, ScheduleBlock[]>();
  for (const block of blocks) {
    if (block.kind !== "division" || !block.divisionId) continue;
    const key = `${block.court}/${block.divisionId}/${block.splitLabel ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), block]);
  }

  const numbers = new Map<string, number | undefined>();
  for (const group of groups.values()) {
    const ordered = [...group].sort((a, b) => a.order - b.order);
    ordered.forEach((block, i) => numbers.set(block.id, ordered.length > 1 ? i + 1 : undefined));
  }

  return blocks.map((block) => {
    if (!numbers.has(block.id)) return block;
    const part = numbers.get(block.id);
    const next = { ...block };
    delete next.part;
    return part == null ? next : { ...next, part };
  });
}


export function useGrid(
  blocks: ScheduleBlock[],
  onChange: (next: ScheduleBlock[]) => void
): GridOps {
  return React.useMemo(() => {
    /**
     * Insert `block` into `court` at `index`, then tidy both courts' numbers.
     *
     * The insertion itself is `insertBlock`, shared with `layOutDay` so the
     * grid and the demo seed put a block in the same place. What is added here
     * is the court it *left*, which only a move has.
     */
    const insert = (
      rest: ScheduleBlock[],
      block: ScheduleBlock,
      court: CourtId,
      index: number,
      from?: CourtId
    ) => {
      const next = insertBlock(rest, block, court, index);
      return from && from !== court ? renumberCourt(next, from) : next;
    };

    return {
      move(blockId, court, index) {
        const block = blocks.find((b) => b.id === blockId);
        if (!block) return;
        onChange(
          insert(blocks.filter((b) => b.id !== blockId), block, court, index, block.court)
        );
      },

      place(divisionId, court, index) {
        onChange(
          insert(
            blocks,
            { id: nextId(blocks), court, order: 0, kind: "division", divisionId },
            court,
            index
          )
        );
      },

      /**
       * Split a division across more courts, or pull it back onto fewer.
       *
       * Growing puts each new piece at the bottom of the emptiest court it is
       * not already on, which is where an organizer would put it anyway.
       * Shrinking removes from the rightmost court first, so the A piece — the
       * one everything else is labelled relative to — stays put.
       */
      setCourtCount(divisionId, count, courts) {
        const mine = blocks.filter((b) => b.kind === "division" && b.divisionId === divisionId);
        const on = [...new Set(mine.map((b) => b.court))].sort();
        const wanted = Math.max(1, Math.min(count, SPLIT_LABELS.length, courts.length));
        if (wanted === on.length) return;

        let next = [...blocks];

        if (wanted < on.length) {
          const dropping = new Set(on.slice(wanted));
          next = next.filter(
            (b) => !(b.kind === "division" && b.divisionId === divisionId && dropping.has(b.court))
          );
          for (const court of dropping) next = renumberCourt(next, court);
        } else {
          const free = courts.filter((c) => !on.includes(c));
          for (const court of free.slice(0, wanted - on.length)) {
            const column = onCourt(next, court);
            next = [
              ...next,
              {
                id: nextId(next),
                court,
                order: (column.at(-1)?.order ?? 0) + 10,
                kind: "division",
                divisionId,
              },
            ];
          }
        }

        onChange(next);
      },

      addBreakEverywhere(courts, label, minutes, positionFor) {
        const groupId = `lunch-${Date.now().toString(36)}`;
        let next = [...blocks];
        for (const court of courts) {
          next = insert(
            next,
            { id: nextId(next), court, order: 0, kind: "break", label, minutes, groupId },
            court,
            positionFor(court)
          );
        }
        onChange(next);
      },

      placeAll(divisionIds, court) {
        let next = [...blocks];
        // Anything already on the grid moves rather than being duplicated: the
        // point is "put these here", not "put another copy of these here".
        next = next.filter(
          (b) => !(b.kind === "division" && b.divisionId && divisionIds.includes(b.divisionId))
        );
        for (const divisionId of divisionIds) {
          const column = onCourt(next, court);
          next = [
            ...next,
            {
              id: nextId(next),
              court,
              order: (column.at(-1)?.order ?? 0) + 10,
              kind: "division",
              divisionId,
            },
          ];
        }
        const touched = new Set([court, ...blocks.map((b) => b.court)]);
        for (const c of touched) next = renumberCourt(next, c);
        onChange(next);
      },

      pauseAtBreak(blockId, breakStartsAt) {
        const block = blocks.find((b) => b.id === blockId);
        if (!block || block.kind !== "division" || !block.divisionId) return;

        const column = onCourt(blocks, block.court);
        const at = column.findIndex((b) => b.id === blockId);
        const breakAfter = column.findIndex((b, i) => i > at && b.kind !== "division");
        // Nothing to pause *at*. Add lunch first — a division cut in half with
        // no break between the halves is just the same division twice.
        if (breakAfter < 0) return;

        const siblings = column.filter(
          (b) =>
            b.kind === "division" &&
            b.divisionId === block.divisionId &&
            (b.splitLabel ?? "") === (block.splitLabel ?? "")
        );

        /**
         * Pausing a division across a break **holds the break**.
         *
         * "Run what you can before lunch" only means something if lunch is at a
         * time. Without one there is nothing for the first piece to fill to and
         * the two halves fall back to an even split, which is the thing this
         * was asked to stop doing. So the break takes the time it was already
         * projected to land at, which changes nothing about the day and makes
         * the sentence true — and it is a time on the bar, editable, that the
         * organizer can now see and move.
         *
         * A break that already had one keeps it.
         */
        const theBreak = column[breakAfter];
        let next: ScheduleBlock[] = blocks.map((b) =>
          (b.id === theBreak.id || (theBreak.groupId && b.groupId === theBreak.groupId)) &&
          !b.pinnedStart
            ? { ...b, pinnedStart: breakStartsAt, pinnedRule: "not-before" as const }
            : b
        );

        next = next.map((b) =>
          siblings.some((s) => s.id === b.id) && b.part == null ? { ...b, part: 1 } : b
        );
        next = insert(
          next,
          {
            ...block,
            id: nextId(next),
            part: siblings.length + 1,
          },
          block.court,
          breakAfter + 1
        );
        onChange(next);
      },

      addBreak(court) {
        const column = onCourt(blocks, court);
        onChange([
          ...blocks,
          {
            id: nextId(blocks),
            court,
            order: (column.at(-1)?.order ?? 0) + 10,
            kind: "break",
            label: "Break",
            minutes: 30,
          },
        ]);
      },

      pinBreak(blockId, at) {
        const block = blocks.find((b) => b.id === blockId);
        if (!block) return;
        // Lunch is one decision, however many courts carry it — the same
        // group-wide write `patch` and `pauseAtBreak` already make.
        const group = block.groupId;
        onChange(
          blocks.map((b) => {
            if (b.id !== blockId && !(group && b.groupId === group)) return b;
            if (at == null) {
              const next = { ...b };
              delete next.pinnedStart;
              delete next.pinnedRule;
              return next;
            }
            return { ...b, pinnedStart: at, pinnedRule: "not-before" as const };
          })
        );
      },

      patch(blockId, changes) {
        const block = blocks.find((b) => b.id === blockId);
        if (!block) return;
        // Lunch is one decision, however many courts carry it.
        const group = block.groupId;
        onChange(
          blocks.map((b) =>
            b.id === blockId || (group && b.groupId === group) ? { ...b, ...changes } : b
          )
        );
      },

      remove(blockId) {
        const block = blocks.find((b) => b.id === blockId);
        if (!block) return;
        const group = block.groupId;
        const gone = new Set(
          blocks.filter((b) => b.id === blockId || (group && b.groupId === group)).map((b) => b.id)
        );
        const courts = new Set(blocks.filter((b) => gone.has(b.id)).map((b) => b.court));
        let next = blocks.filter((b) => !gone.has(b.id));
        for (const court of courts) next = renumberCourt(next, court);
        onChange(renumberParts(next));
      },

      nudge(blockId, by) {
        const block = blocks.find((b) => b.id === blockId);
        if (!block) return;
        const column = onCourt(blocks, block.court);
        const index = column.findIndex((b) => b.id === blockId);
        const target = index + by;
        if (target < 0 || target >= column.length) return;
        const swapped = [...column];
        [swapped[index], swapped[target]] = [swapped[target], swapped[index]];
        const numbered = new Map(swapped.map((b, i) => [b.id, (i + 1) * 10]));
        onChange(
          blocks.map((b) => (numbered.has(b.id) ? { ...b, order: numbered.get(b.id)! } : b))
        );
      },
    };
  }, [blocks, onChange]);
}
