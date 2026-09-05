/**
 * Who somebody is: staff, registrant, dojo rep, and the sessions that carry them.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { IsoTimestamp } from "./primitives";

/**
 * Three roles, and there used to be four.
 *
 * A `superadmin` rung once sat above `admin` and held the things that could
 * not be undone — accounts, the active year, closing a year out. It is gone,
 * and admin holds them. The reason is that a fourth rung was never
 * carrying its weight: a club running one tournament has one or two people who
 * do everything and a handful who score courts, and telling those one or two
 * apart from each other described no real difference in who is trusted. What it
 * did instead was produce a screen — Users — that most organizers could not
 * open, on a deployment where they were the organizer.
 *
 * **What superadmin was genuinely load-bearing for has been replaced rather
 * than dropped.** It protected the two writes that leave an event's tree —
 * `users/` and `settings/global` — by sitting a rung above everything else.
 * Those are now guarded by `requireGlobalAdmin()` in `lib/roles.ts`, which
 * draws the boundary around *what is being written* rather than around a rung
 * of the ladder. That form survives a change to the ladder; the old one did
 * not, which is how it came to be removed.
 */
export type StaffRole = "admin" | "staff" | "viewer";

/**
 * Higher wins. Duplicated in `lib/roles.ts` and `lib/roles-client.ts` because
 * those are two runtimes that cannot share an import. Adding a role means
 * editing both.
 *
 * The numbers are not consecutive and are deliberately left where they were:
 * they are compared, never counted, and renumbering a scale that other files
 * quote is how a comparison silently changes meaning.
 */
export const STAFF_ROLE_RANK: Record<StaffRole, number> = {
  admin: 5,
  staff: 4,
  viewer: 0,
};

/** A member of the organizing team. Keyed by lowercased email. */
export interface StaffUser {
  email: string;
  name?: string;
  picture?: string;
  role: StaffRole;
  active: boolean;
  createdAt: IsoTimestamp;
  lastSignInAt?: IsoTimestamp;
}

/** Someone who registered participants. Keyed by Firebase Auth uid. */
export interface Registrant {
  uid: string;
  email: string;
  name?: string;
  phone?: string;
  createdAt: IsoTimestamp;
  lastSignInAt?: IsoTimestamp;
}

/**
 * Resolved server-side on every request from the `__session` cookie. Staff and
 * registrant are facets, not alternatives — an organizer who also competes has
 * both, and collapsing them into a union would force her to sign out of the
 * admin app to edit her own registration.
 *
 * Authorization reads these facets; it never infers privilege from the mere
 * fact of being signed in.
 */
export interface AuthSession {
  uid: string;
  email: string;
  /**
   * Email-link sign-in sets this; a self-serve password signup does not until
   * the address is confirmed. Registrant access requires it, so nobody can
   * reach someone else's registration by claiming their address.
   */
  emailVerified: boolean;
  signInProvider: string;
  staff?: { role: StaffRole; name?: string; picture?: string };
  registrant?: { uid: string; name?: string };
}

/**
 * A dojo rep, acting for one dojo.
 *
 * Derived on every request from a **verified email address** and that dojo's
 * `contacts` list — not from a token, and never from anything the caller sends.
 * Until 2026-08-11 a rep was authenticated by a shared bearer link, which could
 * not be revoked for one person and could not attribute anything; see
 * The `email` and `contactName` here are
 * what every portal write is now recorded against.
 */
export interface DojoSession {
  dojoId: string;
  year: string;
  email: string;
  /** The name recorded against this address on the dojo record. */
  contactName: string;
}

/**
 * `door` is a volunteer holding a door pass — see `DoorPass`. They are not
 * staff: they have no Firebase account, reach nothing but check-in, and the
 * pass expires the day it was issued for. Recording them as `staff` would put
 * "Organizer" beside every tick in the changelog and lose the one fact anybody
 * asks of a check-in record afterwards, which is which door it came from.
 */
export type ActorKind = "staff" | "registrant" | "dojo" | "system" | "door";

// ─────────────────────────────────────────────────────────────────────────────
// Rank
//
// Grade and shogo title are orthogonal: a 6 Dan may or may not be Renshi, and
// a printed program lists both "6 Dan" and "Renshi 6 Dan" as distinct people.
// ─────────────────────────────────────────────────────────────────────────────
