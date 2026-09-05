import "server-only";

import { z } from "zod";

import { tournamentRef } from "@/lib/config";
import { nameKey } from "@/lib/names";
import { problems } from "@/lib/schemas";
import type { Dojo, DojoContact, SuggestedDojoContact } from "@/types";

/**
 * The dojo list, and what happens when somebody is not on it.
 *
 * "Other, Not Listed" is a rule every paper form has, and it is not an edge case:
 * every year brings a club that has never entered before, and the alternative
 * is a free-text dojo name that never becomes a real dojo and quietly breaks
 * the roster portal, the participants page and the bracket abbreviations.
 *
 * So an unlisted dojo becomes a real `dojos/{id}` document immediately, flagged
 * `provisional` so an organizer can see which ones arrived this way and fix the
 * abbreviation before the program is printed.
 */

export async function getDojos(year: string): Promise<Dojo[]> {
  try {
    const snap = await tournamentRef(year).collection("dojos").get();
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Dojo)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/**
 * Dojos with what an organizer needs to decide anything about them: how many
 * have entered, and whether the rep has confirmed the roster.
 *
 * One pass over the year's registrations rather than a count query per dojo —
 * thirty-odd dojos meant thirty round trips to produce thirty small numbers.
 */
export async function getDojosWithCounts(year: string): Promise<
  (Dojo & { entrantCount: number; confirmedCount: number; registrationCount: number })[]
> {
  const dojos = await getDojos(year);

  const counts = new Map<string, { entrants: number; confirmed: number; all: number }>();
  try {
    const snap = await tournamentRef(year)
      .collection("registrations")
      .select("dojoId", "status")
      .get();

    for (const doc of snap.docs) {
      const data = doc.data() as { dojoId?: string; status?: string };
      if (!data.dojoId) continue;
      const entry = counts.get(data.dojoId) ?? { entrants: 0, confirmed: 0, all: 0 };
      // Counted before the status check, and separately from the entrants:
      // `all` is what decides whether the dojo can be deleted, and a cancelled
      // registration still names its dojo on the desk and in the export. The
      // two numbers answer different questions — how many are coming, and
      // whether anything would be left pointing at nothing.
      entry.all += 1;
      if (data.status !== "cancelled" && data.status !== "withdrawn") {
        entry.entrants += 1;
        if (data.status === "confirmed") entry.confirmed += 1;
      }
      counts.set(data.dojoId, entry);
    }
  } catch {
    // Before any registration exists the collection does not either.
  }

  return dojos.map((dojo) => ({
    ...dojo,
    entrantCount: counts.get(dojo.id)?.entrants ?? 0,
    confirmedCount: counts.get(dojo.id)?.confirmed ?? 0,
    registrationCount: counts.get(dojo.id)?.all ?? 0,
  }));
}

export const dojoContactSchema = z.object({
  name: z.string().trim().min(1, "A contact name is required").max(120),
  email: z.email("That is not an email address"),
  phone: z.string().trim().max(40).optional(),
});

export const newDojoSchema = z.object({
  name: z.string().trim().min(2, "Your dojo's name is required").max(120),
  contacts: z
    .array(dojoContactSchema)
    .min(1, "One contact for the dojo is required")
    // A paper form has an "additional contacts" repeater. A club with a dozen
    // listed leads is a mistake, not a club.
    .max(6, "That is more contacts than we need"),
});

export type NewDojoInput = z.infer<typeof newDojoSchema>;

/**
 * A three-letter code, guessed from the name.
 *
 * Guessed rather than asked for. The abbreviation appears on bracket sheets and
 * in the program, and asking a first-time registrant to invent one produces
 * exactly the drift the seeded list exists to avoid — the organizers will pick
 * the real one. This is a placeholder that reads sensibly until they do.
 */
function guessAbbrev(name: string): string {
  const words = name
    .replace(/[^A-Za-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["of", "the", "and", "club", "kendo"].includes(w.toLowerCase()));

  const initials = words.map((w) => w[0]).join("").toUpperCase();
  if (initials.length >= 2) return initials.slice(0, 3);
  return name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "NEW";
}

/** `"Riverbend Kendo Club"` → `"new-riverbend-kendo-club"`. */
function provisionalId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  // Prefixed so a provisional id can never collide with a seeded one, which is
  // the dojo's abbreviation ("AKC", "CDK").
  return `new-${slug || "dojo"}`;
}

export type DojoChoice =
  | { kind: "listed"; dojoId: string; contact?: unknown }
  | { kind: "other"; newDojo: unknown };

export type ResolvedDojo =
  | { ok: true; dojoId: string; dojoNameRaw?: string }
  | { ok: false; problems: string[] };

/** A club with a dozen registrants each typing a name is still one suggestion an admin needs to see, not twelve. */
const MAX_SUGGESTED_CONTACTS = 3;

/**
 * Record a registrant-offered contact against a dojo, without touching
 * `contacts`.
 *
 * This is the request-35 half of the contract `resolveDojo`'s big comment
 * states for the "other" branch: a registration form does not get to grant
 * roster-portal access, because `contacts` is who receives that link. So this
 * writes to `suggestedContacts` only, an admin reviews it on `/admin/dojos`,
 * and *that* screen is what promotes it into `contacts` — same access-control
 * boundary, just no longer silently discarding a contact nobody else offered.
 *
 * Silently gives up on any error: a missed suggestion is a slightly less
 * complete admin screen, never a reason to fail somebody's registration.
 */
async function recordSuggestedContact(
  year: string,
  dojoId: string,
  contact: { name: string; email: string; phone?: string },
  suggestedByEmail: string
): Promise<void> {
  try {
    const ref = tournamentRef(year).collection("dojos").doc(dojoId);
    const snap = await ref.get();
    if (!snap.exists) return;
    const dojo = snap.data() as Dojo;

    // Once a real contact exists, a registrant-supplied name has nothing to
    // add — the roster portal link already tells that person where to go.
    if ((dojo.contacts ?? []).length > 0) return;

    const existing = dojo.suggestedContacts ?? [];
    const email = contact.email.toLowerCase();
    if (existing.some((c) => c.email === email)) return;
    if (existing.length >= MAX_SUGGESTED_CONTACTS) return;

    const suggestion: SuggestedDojoContact = {
      name: contact.name,
      email,
      ...(contact.phone ? { phone: contact.phone } : {}),
      suggestedByEmail,
      suggestedAt: new Date().toISOString(),
    };

    await ref.set({ suggestedContacts: [...existing, suggestion] }, { merge: true });
  } catch {
    // See the note above — never let this affect the registration itself.
  }
}

/**
 * Turn what the form chose into a dojo id that actually exists.
 *
 * The listed branch re-checks that the id is real rather than trusting it: a
 * registration pointing at a dojo that was deleted between page load and submit
 * would show up on nobody's roster.
 *
 * The unlisted branch matches an existing dojo by normalised name first. Someone
 * who does not spot "Alderbrook Kendo Club" in a list of thirty and types it into
 * the other box should land on the same dojo, not create a second one that
 * splits their club's roster across two portals. Name matching is exact after
 * normalisation — no fuzziness — for the reasons in `lib/names.ts`, though the
 * stakes here are far lower than for people: a wrongly merged dojo is a rename,
 * not a refund.
 */
export async function resolveDojo(
  year: string,
  choice: DojoChoice,
  context: { suggestedByEmail: string }
): Promise<ResolvedDojo> {
  const root = tournamentRef(year);

  if (choice.kind === "listed") {
    const id = String(choice.dojoId ?? "").trim();
    if (!id) return { ok: false, problems: ["Choose your dojo."] };
    try {
      const snap = await root.collection("dojos").doc(id).get();
      if (!snap.exists) {
        return { ok: false, problems: ["That dojo is no longer on the list — please choose again."] };
      }

      if (choice.contact != null) {
        const parsedContact = dojoContactSchema.safeParse(choice.contact);
        // A malformed contact never fails the registration — worst case is
        // that nothing gets suggested, which is exactly where things stood
        // before this existed.
        if (parsedContact.success) {
          await recordSuggestedContact(year, id, parsedContact.data, context.suggestedByEmail);
        }
      }

      return { ok: true, dojoId: id };
    } catch (err) {
      return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
    }
  }

  const parsed = newDojoSchema.safeParse(choice.newDojo);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const { name, contacts } = parsed.data;
  const key = nameKey(name);

  try {
    const existing = await getDojos(year);
    const match = existing.find((d) => nameKey(d.name) === key);
    if (match) {
      // Deliberately does not merge the contacts they just typed into a real
      // dojo's contact list. Those contacts control the roster portal, and a
      // registration form is not the place to grant somebody access to one.
      // What it typed is still useful, so it becomes a suggestion instead —
      // never written to `contacts` from here.
      await recordSuggestedContact(year, match.id, contacts[0], context.suggestedByEmail);
      return { ok: true, dojoId: match.id, dojoNameRaw: name };
    }

    const id = provisionalId(name);
    const now = new Date().toISOString();
    const dojoContacts: DojoContact[] = contacts.map((c, index) => ({
      name: c.name,
      email: c.email.toLowerCase(),
      ...(c.phone ? { phone: c.phone } : {}),
      primary: index === 0,
    }));

    const dojo: Omit<Dojo, "id"> = {
      year,
      name,
      abbrev: guessAbbrev(name),
      contacts: dojoContacts,
      provisional: true,
      createdAt: now,
      updatedAt: now,
    };

    // `create` rather than `set`: two people from the same new dojo registering
    // within a minute of each other would otherwise have the second overwrite
    // the first's contact list.
    try {
      await root.collection("dojos").doc(id).create(dojo);
    } catch {
      // Already there — the other registration won the race, which is fine.
      // Both belong to the same dojo either way.
    }

    return { ok: true, dojoId: id, dojoNameRaw: name };
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}
