/**
 * Clubs, and the people who speak for them.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { IsoTimestamp } from "./primitives";

export interface DojoContact {
  name: string;
  email: string;
  phone?: string;
  /** The primary rep. Several contacts may exist; the link goes to all. */
  primary: boolean;
}

/**
 * A contact name offered by a registrant, not yet an admin decision.
 *
 * Deliberately not a `DojoContact`: that array controls who receives the
 * roster-portal link, and a registration form is not the place to grant that
 * — see the note on `resolveDojo` in `lib/dojos.ts`. This is a suggestion an
 * admin reviews on `/admin/dojos` and either promotes into `contacts` or
 * dismisses.
 */
export interface SuggestedDojoContact {
  name: string;
  email: string;
  phone?: string;
  suggestedByEmail: string;
  suggestedAt: IsoTimestamp;
}

export interface Dojo {
  id: string;
  year: string;
  name: string;
  /** Three-letter code used everywhere in the program: AKC, CDK, BAY. */
  abbrev: string;
  contacts: DojoContact[];
  /** Offered at registration by someone entering under a dojo with no contact on file. Capped at 3. */
  suggestedContacts?: SuggestedDojoContact[];
  /** Set when a rep says the roster is correct. */
  rosterConfirmedAt?: IsoTimestamp;
  /**
   * Who confirmed it. An email address, since the portal authenticates people
   * rather than links; older records say
   * `"dojo rep"`, which was the honest answer while a shared link was the
   * credential. Readers must expect both.
   */
  rosterConfirmedBy?: string;
  /** Their name at the time, for a record an organizer can read. */
  rosterConfirmedByName?: string;
  /**
   * How many teams this dojo is entering, by team division id.
   *
   * **A count, never a membership** — who stands on which
   * team is decided by the dojo on the day, and the organizers deliberately do
   * not hold it: a team sheet they did not need is a thing to be accused of
   * rigging with. The bracket is drawn from these counts and the names (`AKC A`,
   * `AKC B`) are derived.
   *
   * **Only written when the arithmetic leaves a real choice**, which is
   * uncommon. Seven adults is two teams and nothing else, so nothing is stored;
   * nine could be 5+4 or 3+3+3 and only then is the dojo asked. `teamRange` in
   * `lib/dojo-teams.ts` decides which case a division is in, and a stored count
   * is ignored outright once the range narrows to one answer — so a number left
   * over from when the roster was bigger can never contradict arithmetic that
   * now has a single result.
   */
  teamCounts?: Record<string, number>;

  /** Created mid-registration by an "Other, Not Listed" submission. */
  provisional: boolean;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Divisions
//
// The heart of the config model. ~16 divisions, each with its own shiai rules,
// bracket shape and court. Hard-coding any of it makes next year a deploy —
// and the names really do drift (a form can say "Sophomore Youth" where
// the program said "Freshman Youth"; Freshman is correct).
// ─────────────────────────────────────────────────────────────────────────────
