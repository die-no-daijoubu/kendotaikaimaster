import { z } from "zod";

import type { DojoContact, TeamPreference } from "@/types";

/**
 * Who is allowed into a dojo's roster portal, and how the app knows.
 *
 * Deliberately **pure** — no `next/headers`, no Firestore, no React. This is the
 * code that decides whether somebody may read a dojo's roster, so it has to be
 * checkable without a browser or a server (`scripts/verify-auth.mjs`). The
 * request-bound half is `dojo-session.ts`; keep this file free of it or the
 * checks stop running. It replaces `dojo-token.ts`, which did the same job for
 * a credential that was a link rather than a person.
 *
 * ## The model, in one paragraph
 *
 * A rep signs in with the same email link registrants use, which proves control
 * of a mailbox and nothing else. That mailbox then has to appear in a dojo's
 * `contacts` — the list organizers maintain on `/admin/dojos`, and which a
 * registration form may only *suggest* additions to. **Access is the
 * intersection of a verified address and that list**, recomputed on every
 * request, so removing a contact takes effect immediately and no link anywhere
 * needs to change.
 *
 * What this replaced, and why: a shared bearer link
 * could not be static, could not be revoked for one person, and — the reason
 * the organizer raised it — could not say who confirmed a roster.
 */

/**
 * How many people may hold a dojo's roster access.
 *
 * The same six the registration form has always allowed (`newDojoSchema`), and
 * it is a privacy limit rather than a technical one. Everyone on this list can
 * read every entrant's name, age, whether they are a minor, whether they have
 * paid and what they ordered for lunch. It is meant for the people who run the
 * club — a head instructor and their assistants — not for a club mailing list.
 */
export const MAX_DOJO_CONTACTS = 6;

/** What deciding access needs from a dojo document. */
export interface ContactableDojo {
  id: string;
  name: string;
  abbrev?: string;
  contacts?: readonly DojoContact[];
}

/** One dojo a signed-in address may open, and the name it is known by there. */
export interface RepDojo {
  dojoId: string;
  dojoName: string;
  abbrev: string;
  /**
   * The name recorded against this address on the dojo, not whatever the
   * mailbox calls itself. Email-link sign-in carries no display name at all, so
   * this is the only name the app has ever actually been given — and it is the
   * one an organizer typed, which is what makes it worth writing into a record.
   */
  contactName: string;
  primary: boolean;
}

const emailSchema = z.email();

/** Addresses are compared lowercased and trimmed, everywhere, or they are not compared. */
export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isContactOf(email: unknown, dojo: ContactableDojo): boolean {
  const wanted = normalizeEmail(email);
  if (!wanted) return false;
  return (dojo.contacts ?? []).some((c) => normalizeEmail(c.email) === wanted);
}

/**
 * Every dojo this address may open.
 *
 * Usually one. Two happens for real — a regional lead listed on a club and on
 * the dojo they founded — and it is the reason the portal has a chooser at all.
 * Sorted by name so the chooser does not reorder itself between visits.
 */
export function dojosForContact(
  email: unknown,
  dojos: readonly ContactableDojo[]
): RepDojo[] {
  const wanted = normalizeEmail(email);
  if (!wanted) return [];

  const found: RepDojo[] = [];
  for (const dojo of dojos) {
    const contact = (dojo.contacts ?? []).find((c) => normalizeEmail(c.email) === wanted);
    if (!contact) continue;
    found.push({
      dojoId: dojo.id,
      dojoName: dojo.name,
      abbrev: dojo.abbrev ?? "",
      contactName: contact.name?.trim() || wanted,
      primary: contact.primary === true,
    });
  }

  return found.sort((a, b) => a.dojoName.localeCompare(b.dojoName));
}

/**
 * Which of them to open, given what they last chose.
 *
 * **The preference is not a credential.** It arrives in a cookie the visitor
 * controls, and it is resolved here against the dojos their *verified address*
 * already grants — so a hand-edited value selects nothing rather than selecting
 * somebody else's dojo. That is the same property the bearer link had to
 * enforce with a signature, obtained here by never trusting the input in the
 * first place.
 */
export function chooseDojo(
  dojos: readonly RepDojo[],
  preferredId?: string | null
): RepDojo | null {
  if (!dojos.length) return null;
  const preferred = preferredId ? dojos.find((d) => d.dojoId === preferredId) : undefined;
  return preferred ?? dojos.find((d) => d.primary) ?? dojos[0];
}

/**
 * Why a co-lead cannot be added, or null when they can.
 *
 * The organizer's rule, agreed 2026-08-11: a signed-in contact may add another,
 * *"but make sure it's clear they're not supposed to just add everyone — think
 * data privacy — it's meant for other admin in their dojo."* The cap is how
 * that is enforced rather than merely asked for; the wording on the screen is
 * how it is explained.
 */
export function contactProblem(
  candidate: { name?: unknown; email?: unknown },
  existing: readonly DojoContact[]
): string | null {
  const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
  const email = normalizeEmail(candidate.email);

  if (!name) return "Give their name, so the roster says who made a change.";
  if (name.length > 120) return "That name is too long.";
  if (!email) return "Give their email address.";
  if (!emailSchema.safeParse(email).success) return "That is not an email address.";

  if (existing.some((c) => normalizeEmail(c.email) === email)) {
    return "They can already open this roster.";
  }
  if (existing.length >= MAX_DOJO_CONTACTS) {
    return `A dojo can have ${MAX_DOJO_CONTACTS} people with roster access. Remove somebody first, or ask the organizers.`;
  }

  return null;
}

/**
 * Why this contact cannot be removed from the portal, or null when they can.
 *
 * Two refusals, both about not locking a club out of its own roster: the last
 * contact, and yourself. Removing yourself would take effect on the next
 * request — which is the same page — and the person who could undo it is the
 * one who just lost access.
 */
export function removalProblem(
  targetEmail: unknown,
  actorEmail: unknown,
  existing: readonly DojoContact[]
): string | null {
  const target = normalizeEmail(targetEmail);
  const actor = normalizeEmail(actorEmail);

  if (!target) return "Say who to remove.";
  if (target === actor) {
    return "You cannot remove your own access here. Ask another contact, or the organizers.";
  }
  if (!existing.some((c) => normalizeEmail(c.email) === target)) {
    return "They are not on this dojo's list.";
  }
  if (existing.length <= 1) {
    return "A dojo needs at least one contact. Add somebody else first.";
  }

  return null;
}

/**
 * The team dropdown sends one string. This is what the server may believe of it.
 *
 * Four shapes, and no others: the three preferences, or `team:{id}` naming one
 * of the dojo's own teams. Pure, and here rather than in `dojo-portal.ts`,
 * because it parses input arriving at a public POST endpoint and a parser that
 * waves through `"team:"` or an unrecognized preference is exactly the kind of
 * thing that is cheap to check without a database. **It resolves an id; it
 * grants nothing** — whether that team belongs to this dojo, is in the right
 * division and has room is decided against Firestore afterwards.
 */
export type TeamChoice =
  | { kind: "preference"; preference: TeamPreference }
  | { kind: "team"; teamId: string };

const TEAM_PREFERENCES: TeamPreference[] = ["own-dojo", "looking-for-open-team", "none"];

export function parseTeamChoice(value: unknown): TeamChoice | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();

  if (trimmed.startsWith("team:")) {
    const teamId = trimmed.slice("team:".length);
    // A Firestore document id, not a path: a value with a slash in it would be
    // a different collection.
    if (!teamId || teamId.length > 128 || teamId.includes("/")) return null;
    return { kind: "team", teamId };
  }

  return TEAM_PREFERENCES.includes(trimmed as TeamPreference)
    ? { kind: "preference", preference: trimmed as TeamPreference }
    : null;
}

/**
 * How a person is written into a record — `"Robin Hu (robin@…)"`.
 *
 * Both halves, always. The name is what an organizer reads in March; the
 * address is what makes it checkable, and what stays meaningful when two
 * contacts share a first name or somebody's name is edited afterwards.
 */
export function actorLabel(name: string | undefined, email: string): string {
  const trimmed = name?.trim();
  return trimmed && normalizeEmail(trimmed) !== normalizeEmail(email)
    ? `${trimmed} (${email})`
    : email;
}
