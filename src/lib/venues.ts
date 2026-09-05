import { formatClock } from "@/lib/dates";
import type { EventDay, PriceItem, Venue } from "@/types";

/**
 * What happens at each venue.
 *
 * The public venue list used to be four cards of a name and an address, in an
 * order nothing explained. Two of the four are restaurants, so a reader had
 * a school, a school, a bar and a garden with no way to tell which one to turn
 * up at on Sunday morning — the addresses were all correct and the list still
 * did not answer the only question anybody brings to it.
 *
 * Two things put a venue on the list, and both are named here:
 *
 * - **a day is held there** (`EventDay.venueId`), which is the schools;
 * - **a meal names it explicitly** (`PriceItem.venueId`), which is the
 *   restaurants. That field exists precisely because dinner is somewhere other
 *   than the day's own venue, so a meal *without* it is at the day venue and is
 *   deliberately not repeated here — "Saturday lunch" under the gym that
 *   already says "Saturday — Kendo Seminar" is noise, not information.
 *
 * Pure — no Firestore, no React, no `Date`. `verify:venues` runs it.
 */

export interface VenueWithUses extends Venue {
  /** In the order they happen: days first, then meals. Never empty — see below. */
  uses: string[];
}

/**
 * The venues **something actually happens at**, each carrying what it is for.
 *
 * **A venue nothing points at is not returned at all** (organizer,
 * 2026-08-29). It used to be listed with nothing claimed about it, sorted after
 * the used ones, on the reasoning that an address typed in is an address
 * somebody meant. What that produced in practice was the 2026 landing page
 * announcing "Venues — Riverside Sports Hall" while no day pointed at it: the
 * venue's id had been renamed and every day's reference dropped with it, so the
 * page named one hall for a weekend whose halls were unconfirmed. A hall the
 * page cannot say a day happens at is a hall the page should not name.
 *
 * A *meal* counts as something happening — a restaurant is only ever a venue
 * because a dinner is served there.
 *
 * **Order follows the days, not the stored array.** The venue list is typed in
 * on `/admin/config` in whatever order it was added; a reader wants Friday's
 * hall before Sunday's.
 *
 * Days are matched by `venueId` and kept in the order given, which is already
 * chronological everywhere it comes from (`settings.days` is the weekend in
 * order). This does not sort by date itself: a `DateString` sorts lexically, so
 * it *could*, but re-ordering the weekend here would silently disagree with
 * every other surface that prints `days` as given.
 *
 * A day with no venue yet (the venue is unconfirmed) contributes nothing to
 * the ranking at all — it is not a rank-consuming placeholder, so it cannot
 * push a later, confirmed venue further down the list than it should sit.
 */
export function venuesWithUses(
  venues: Venue[],
  days: EventDay[],
  meals: PriceItem[] = []
): VenueWithUses[] {
  const uses = new Map<string, string[]>();
  const add = (venueId: string | undefined, label: string) => {
    if (!venueId) return;
    const list = uses.get(venueId);
    if (list) list.push(label);
    else uses.set(venueId, [label]);
  };

  for (const day of days) add(day.venueId, day.label);

  for (const meal of meals) {
    // `venueId` set means "not the day's venue" — the only case worth printing.
    // Inactive items are last year's menu and are not on sale.
    if (meal.kind !== "meal" || !meal.active || !meal.venueId) continue;
    add(meal.venueId, meal.servedAt ? `${meal.label} · ${formatClock(meal.servedAt)}` : meal.label);
  }

  const order = new Map<string, number>();
  let next = 0;
  for (const day of days) {
    // A day with no venue yet claims no rank — it is not "the venue whose id
    // is undefined", it is not on this list at all.
    if (!day.venueId) continue;
    if (!order.has(day.venueId)) order.set(day.venueId, next++);
  }

  // A venue reached only by a meal has no day rank, so it sorts after the
  // halls, in the order it was typed.
  const rank = (id: string, index: number) =>
    order.has(id) ? order.get(id)! : days.length + index;

  return venues
    .filter((venue) => (uses.get(venue.id)?.length ?? 0) > 0)
    .map((venue, index) => ({ venue, rank: rank(venue.id, index) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ venue }) => ({ ...venue, uses: uses.get(venue.id) ?? [] }));
}

/**
 * The town out of a free-text address: `"42 Sample Street, Northgate, IL 60001"`
 * → `"Northgate"`. `null` when it cannot be known.
 *
 * **`null` is the whole point of this function existing.** The hero used to do
 * this inline as `address.split(",").slice(-2, -1)[0]`, which assumes three
 * comma-separated parts — street, town, state-and-zip. A venue address such as `"100 Example Rd. Springfield, IL 60000"` is a real shape organizers type
 * : a full stop where the comma after
 * "St." should be, so there are two parts, and the landing page's headline read
 * **"April 13–15, 2026 · 100 Example Rd. Springfield, IL"** — the street address
 * in the line that is supposed to say only which town to drive to.
 *
 * The address is what an organizer typed and this cannot repair it. What it can
 * do is refuse to guess: the site's standing rule for an unconfirmed venue is
 * to say nothing rather than substitute something, and a town it cannot
 * identify is the same case. Fix the address, and the town comes back.
 *
 * A trailing digit is the second guard. `"Springfield IL 60000"` with no commas at
 * all would otherwise have to be trusted whole; a part carrying a postcode is
 * not a town name.
 */
export function townOf(address: string): string | null {
  const parts = address
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  // Fewer than three means street and town were never separated. Two parts is
  // "street town" and "state zip", and the first is not a town.
  if (parts.length < 3) return null;
  const town = parts[parts.length - 2];
  if (!town || /\d/.test(town)) return null;
  return town;
}
