import { emailKey, fullNameKey } from "@/lib/names";
import { isLive } from "@/lib/participation";
import type { RegistrationStatus } from "@/types";

/**
 * Is this person already registered?
 *
 * Nothing in this app asked that until now. Neither `createRegistrationCart`
 * nor `createDoorRegistration` looked for an existing entry before writing one,
 * so the same name and the same address could be entered any number of times
 * and the only thing that would ever notice was somebody reading the list. At a
 * desk, at speed, with a queue behind them, a double-tap on Save is the most
 * likely mistake there is.
 *
 * **Three strengths, because they are three different situations**, and running
 * them together is what would make this either useless or infuriating:
 *
 *   - `same-person` — the same name *and* the same address. Almost always one
 *     entry twice. This is the only one that stops anybody, and it stops them
 *     with a checkbox rather than a refusal.
 *   - `same-name` — the same name at a different address. A father and a son
 *     with one name is real, and so is a second Kenji Oda from another club.
 *     Worth reading; never worth blocking.
 *   - `same-email` — a different person at the same address. **This is the
 *     normal case, not the edge**: a guardian registering two children uses one
 *     mailbox, and so do a married couple. Shown because it is useful context —
 *     "you already did the sister" — and demanded of nobody.
 *
 * Comparison is by `nameKey` and `emailKey`, the same keys the fee waiver's
 * guest list matches on, so "Ōta" and "Ota" are one person here exactly as they
 * are there. No initials, no edit distance: see the note on `lib/names.ts` for
 * why matching loosely is the more expensive mistake.
 *
 * Ended entries (cancelled, withdrawn) match but never demand anything. Somebody
 * who cancelled in March and turns up at the door on the day is registering
 * again on purpose.
 */

export type DuplicateStrength = "same-person" | "same-name" | "same-email";

/** Enough of a stored registration to compare against. */
export interface DuplicateCandidate {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status?: RegistrationStatus;
  createdAt?: string;
}

/** Who is being entered. Partial on purpose — the form is half-typed. */
export interface DuplicateSubject {
  firstName: string;
  lastName: string;
  email: string;
}

export interface DuplicateMatch {
  registrationId: string;
  name: string;
  email: string;
  strength: DuplicateStrength;
  /** False for a cancelled or withdrawn entry, which never demands anything. */
  live: boolean;
  status?: RegistrationStatus;
  /** What an organizer standing at the desk needs to read. */
  sentence: string;
}

const ORDER: Record<DuplicateStrength, number> = {
  "same-person": 0,
  "same-name": 1,
  "same-email": 2,
};

function displayName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`.trim();
}

function sentenceFor(
  strength: DuplicateStrength,
  match: DuplicateCandidate,
  live: boolean
): string {
  const name = displayName(match) || "Somebody";
  const ended = live ? "" : ` That entry is ${match.status}.`;

  if (strength === "same-person") {
    return `${name} is already registered with this exact name and address.${ended}`;
  }
  if (strength === "same-name") {
    return `${name} is already registered, under ${match.email}.${ended}`;
  }
  return `${name} is already registered with this address — normal for a family sharing a mailbox.${ended}`;
}

/**
 * Everything already on file that this entry might be a second copy of.
 *
 * Blank keys never match. A half-typed form has an empty name and an empty
 * address, and a matcher that treated those as equal would report every
 * registration in the year as a duplicate of the first thing an organizer
 * types.
 */
export function findDuplicates(
  subject: DuplicateSubject,
  existing: readonly DuplicateCandidate[]
): DuplicateMatch[] {
  const nameOf = fullNameKey(subject.firstName, subject.lastName);
  const mailOf = emailKey(subject.email);
  if (!nameOf && !mailOf) return [];

  const matches: DuplicateMatch[] = [];

  for (const candidate of existing) {
    const sameName = Boolean(nameOf) && fullNameKey(candidate.firstName, candidate.lastName) === nameOf;
    const sameEmail = Boolean(mailOf) && emailKey(candidate.email) === mailOf;
    if (!sameName && !sameEmail) continue;

    const strength: DuplicateStrength = sameName && sameEmail
      ? "same-person"
      : sameName
        ? "same-name"
        : "same-email";
    const live = isLive(candidate.status);

    matches.push({
      registrationId: candidate.id,
      name: displayName(candidate),
      email: candidate.email,
      strength,
      live,
      ...(candidate.status ? { status: candidate.status } : {}),
      sentence: sentenceFor(strength, candidate, live),
    });
  }

  return matches.sort(
    (a, b) =>
      ORDER[a.strength] - ORDER[b.strength] ||
      Number(b.live) - Number(a.live) ||
      a.name.localeCompare(b.name)
  );
}

/**
 * The matches an organizer has to say "yes, anyway" to.
 *
 * Only the live same-person ones. Everything else is information — and a
 * warning that has to be dismissed for a case that is *usually correct* is a
 * warning that gets dismissed without being read, which would cost the one that
 * matters its meaning.
 */
export function duplicatesNeedingAcknowledgement(
  matches: readonly DuplicateMatch[]
): DuplicateMatch[] {
  return matches.filter((m) => m.strength === "same-person" && m.live);
}

/** The refusal, when nobody has said "anyway". Names what to do instead. */
export function duplicateRefusal(matches: readonly DuplicateMatch[]): string {
  const blocking = duplicatesNeedingAcknowledgement(matches);
  const names = [...new Set(blocking.map((m) => m.name))].join(", ");
  return (
    `${names} is already registered with this name and address. ` +
    `Open that entry instead if this is the same person — or tick the box to register them again anyway.`
  );
}
