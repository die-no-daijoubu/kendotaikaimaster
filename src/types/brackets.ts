/**
 * Draws — entrants, groups, and the bracket document.
 *
 * Split out of a single 2,475-line `types/index.ts`. That file is now a
 * barrel, so every `from "@/types"` import is unchanged.
 */


import type { BracketFormat } from "./divisions";
import type { IsoTimestamp } from "./primitives";
import type { RankValue } from "./ranks";

export type BracketStatus = "draft" | "published";

/**
 * Somebody who was drawn and is not going to fight.
 *
 * The morning's dropout: they registered, the draw was made from that, and at
 * 8am they are not in the hall. **Recorded on the seat rather than by
 * redrawing**, because the draw is already the record — "draw everything"
 * refuses to regenerate a division that has a scored match in it for exactly
 * that reason, and a withdrawal at 8am must not be the thing that discards it.
 *
 * Distinct from a structural bye, which is a property of an odd draw and is
 * derived from the matches by `byeEntrantIds` rather than stored. A bye means
 * nobody was there to fight; this means somebody was expected and is not.
 *
 * The consequence — their unfought matches becoming walkovers — is recorded on
 * each of those matches as a `MatchForfeit`, so a result is always a fact
 * about one match rather than something a reader has to infer from a flag
 * somewhere else.
 */
export interface BracketWithdrawal {
  /** "did not appear", "injured in the warm-up". Printed next to their name. */
  reason: string;
  byEmail: string;
  at: IsoTimestamp;
  /**
   * Set when the registration desk marked this seat rather than an organizer at
   * the court table — cancelling an entry, or taking somebody off the day the
   * divisions run.
   *
   * It is what makes that cascade reversible without making it destructive:
   * reinstating the entry lifts exactly the seats the desk marked and never one
   * somebody wrote "did not appear" against at eight in the morning. Absent
   * means a hand mark, including every seat marked before this field existed —
   * which is the safe reading, because the effect of guessing wrong is undoing
   * a decision a human made in the hall.
   */
  source?: "desk";
}

export interface BracketEntrant {
  /** Stable key within the bracket: "e1", "e2", … */
  id: string;
  kind: "individual" | "team";
  registrationId?: string;
  teamId?: string;
  /** Denormalized for display and print: "Kei Watanabe" or "AKC A". */
  label: string;
  dojoAbbrev: string;
  rankValue: RankValue;
  /** Where they finished in this division last year, if they placed. */
  priorPlace?: 1 | 2 | 3;
  /** Which split/group the seeder put them in. */
  splitLabel?: string;
  groupLabel?: string;
  seed?: number;
  /** Set when they were drawn and did not turn up. See `BracketWithdrawal`. */
  withdrawn?: BracketWithdrawal;
}

/**
 * The shunin's answer to a dead heat the record cannot settle.
 *
 * **The shunin, not the shinpan-cho** — a shunin governs their court and a pool
 * tie is a court's call. It is the third and last layer of's
 * ladder: the pool table decides what it can, tiebreaker matches decide what
 * the table could not, and this decides what is *still* level. It never
 * overrules a result, because it is only ever consulted where no result
 * separates anybody.
 *
 * The reasoning, and what was rejected —
 * an order over the whole group, and an order that outranks the table.
 */
export interface StatedGroupOrder {
  /**
   * The tied entrants, best first — **the tied set only, never the whole
   * group**, and all of them. Somebody the table already separated is not
   * restated here, and a half-stated order is refused rather than stored.
   */
  entrantIds: string[];
  /**
   * The tie this was stated against, so a record that moves underneath it takes
   * it with it.
   *
   * The organizer's rule: *"if the pool result is updated, then that should be
   * the source of truth — use the pool result and discard the stated order."*
   * Comparing this to the live table is what tells a correction that changed
   * the tie from one that did not: fixing a torikeshi on a match between two
   * people outside the tie must not throw away a decision that is still valid.
   *
   * From step 6 this also has to cover the tiebreak matches fought so far —
   * same rule, wider record.
   */
  against: { entrantId: string; wins: number; points: number; losses: number }[];
  byEmail: string;
  at: IsoTimestamp;
}

export interface RoundRobinGroup {
  label: string;
  entrantIds: string[];
  /** Published play order, as printed: 1: A-B, 2: C-D, 3: C-A, … */
  matchOrder: { matchNumber: number; redEntrantId: string; whiteEntrantId: string }[];
  /**
   * Set where the shunin has settled a tie the record could not.
   *
   * **A list, because a group can hold more than one dead heat** — four people
   * with the top two level and the bottom two level as well are two separate
   * decisions, and one field would have made the second silently replace the
   * first. Each entry names the run it settles, which is what `applyStatedOrder`
   * matches it against.
   */
  statedOrders?: StatedGroupOrder[];
}

export interface Bracket {
  /** Same id as the division it belongs to. */
  id: string;
  year: string;
  divisionId: string;
  format: BracketFormat;
  status: BracketStatus;
  entrants: BracketEntrant[];
  groups?: RoundRobinGroup[];
  generatedAt?: IsoTimestamp;
  publishedAt?: IsoTimestamp;
  /** Every hand-tweak after generation, so a draft can be explained later. */
  manualEdits: number;
}
