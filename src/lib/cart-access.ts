import "server-only";

import { dojoEnteredBy } from "@/lib/dojo-entry";
import { getDojoSession } from "@/lib/dojo-session";
import { getCartWithRegistrations } from "@/lib/registration";
import { requireRegistrant } from "@/lib/roles";
import type { AuthSession, Cart, Registration } from "@/types";

/**
 * Loading a cart that belongs to the person asking for it.
 *
 * Ownership is checked, never assumed. A cart id is a Firestore document id —
 * unguessable in practice, but "unguessable" is not an authorization model, and
 * these documents hold home addresses, minors' guardians' contact details and
 * signed waivers.
 *
 * Organizers pass too, which is deliberate: the same pages are how an admin
 * looks at somebody's registration when they phone up about it. That is an
 * access decision worth making explicitly rather than one that falls out of a
 * rank comparison — `requireRegistrant` and `session.staff` are separate
 * facets, and this is the one place they are both accepted.
 *
 * A dojo rep is the third, added when a club could first enter its own members
 * and pay for them in one cart. Same shape of decision, stated in full below.
 */

export type CartAccess =
  | { ok: true; cart: Cart; registrations: Registration[]; session: AuthSession }
  | { ok: false; status: 401 | 403 | 404; error: string };

export async function loadOwnedCart(year: string, cartId: string): Promise<CartAccess> {
  const guard = await requireRegistrant();
  if (!guard.ok) return { ok: false, status: guard.status, error: guard.error };

  const loaded = await getCartWithRegistrations(year, cartId);
  if (!loaded) return { ok: false, status: 404, error: "That registration could not be found" };

  const isOwner = loaded.cart.registrantUid === guard.session.uid;
  const isOrganizer = Boolean(guard.session.staff);

  /**
   * A club's own batch — the third facet, and the narrowest of the three.
   *
   * A cart a dojo created carries `registrantUid: "dojo:<dojoId>"`, which
   * matches no Firebase uid by design, so without this the rep who entered
   * twenty people could not open the page that pays for them. That was the
   * whole point of the prefix and also its entire cost.
   *
   * **The dojo id is compared, never accepted.** `getDojoSession()` re-derives
   * it from a verified address on that club's contact list on every request —
   * it takes no argument and there is no id in this function's parameters to
   * pass it. So this reads as: *the cart names a dojo, and the person asking is
   * a current contact of exactly that dojo.* A rep removed from the contact
   * list loses it on their next request, the same as every other portal read.
   *
   * A **read**, and it stays one. This grants opening the checkout page and
   * the receipt for a batch the club created — nothing about a registration on
   * it. Editing somebody's entry is still theirs or an organizer's, which is
   * what `dojo-portal-writes` says a rep may never do.
   */
  const dojoOnCart = dojoEnteredBy(loaded.cart.registrantUid);
  const isEnteringDojo = dojoOnCart
    ? (await getDojoSession())?.dojoId === dojoOnCart
    : false;

  if (!isOwner && !isOrganizer && !isEnteringDojo) {
    // Deliberately the same wording as the not-found case. Distinguishing them
    // would confirm that a given cart id exists.
    return { ok: false, status: 404, error: "That registration could not be found" };
  }

  return { ok: true, ...loaded, session: guard.session };
}
