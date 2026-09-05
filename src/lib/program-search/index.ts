import "server-only";

/**
 * "Where am I fighting, and am I up?" — asked by a person rather than by a
 * division.
 *
 * Every other public surface is indexed by division: `/schedule`
 * gives a court, `/brackets/[divisionId]` gives a sheet, and both need the
 * reader to know their division and then find themselves inside it. In a hall,
 * on a phone, that is two navigations and a squint before the question is
 * answered. This is the one read that starts from a name.
 *
 * Same two rules as `lib/program.ts` and `lib/program-day.ts`, and one more
 * that is specific to a search box:
 *
 *   - Nothing here returns a stored document.
 *   - Nothing decides visibility for itself; `divisionVisibility` decides it.
 *   - **It matches the string it prints, and nothing behind it.** That rule is
 *     `publicMatches` in `lib/publication.ts`, and it is the whole privacy
 *     design of the feature.
 *
 * The reference is an earlier tournament app's `/next`, whose shape this borrows. What it does
 * not borrow is *where the filtering happens* — see `publicMatches`.
 */

// ─────────────────────────────────────────────────────────────────────────────
// What a card says
// ─────────────────────────────────────────────────────────────────────────────

export {
  getPublicSearchOptions,
} from "./options";
export type {
  PublicOption,
  PublicSearchOptions,
} from "./options";
export {
  searchPublicMatches,
} from "./search";
export type {
  PublicCard,
  PublicNextMatch,
  PublicPastMatch,
  PublicSearchResult,
  PublicSelection,
  PublicShinpanDuty,
} from "./search";
