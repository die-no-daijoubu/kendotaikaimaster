import { isYouthDivision } from "@/lib/divisions";
import { nameKey, termsMatch } from "@/lib/names";
import type { BracketStatus, CourtId, Division, Match, TournamentSettings } from "@/types";

/**
 * What the public may see, division by division.
 *
 * Publishing has been one switch per year in `settings.published` — six
 * booleans, one per public page. That is the right granularity for February,
 * when the question is "is the participant list ready". It is the wrong
 * granularity at two in the afternoon, when one court has gone wrong, that
 * division has reverted to paper, and everybody else's day is fine. Turning
 * the whole brackets page off to deal with one division punishes fifteen
 * divisions for the state of one.
 *
 * So there are now two switches, and they answer different questions:
 *
 *   - `settings.published[surface]` — **is this page live at all this year?**
 *   - `Division.offline` — **is this division still worth reading right now?**
 *
 * Plus the one that was already there: `Bracket.status`, which holds a *draw*
 * back until it has been reviewed.
 *
 * Pure, and checked by `npm run verify:publication`. The public pages it
 * governs are `src/app/(program)/*`, and `lib/program.ts` is the only thing
 * that reads Firestore for them. Nothing in a page re-states a rule from this
 * file.
 */

export type PublicSurface =
  | "participants"
  | "shinpan"
  | "schedule"
  | "brackets"
  | "scores"
  | "results";

/**
 * The six surfaces, in the order the settings screen lists them.
 *
 * Exported so a page and `verify:publication` can agree that there are exactly
 * six and that each has somewhere to be. `settings.published` is typed with
 * the same six keys; this is the iterable form of it.
 */
export const PUBLIC_SURFACES: readonly PublicSurface[] = [
  "participants",
  "shinpan",
  "schedule",
  "brackets",
  "scores",
  "results",
] as const;

/**
 * What each surface is called on a screen an organizer reads.
 *
 * Here rather than beside either switch list, because there are **two** screens
 * that draw these switches — `/admin/settings` and the block on `/admin/config`
 * — and they had already drifted apart on wording before a sixth surface was
 * added to one of them. A `Record` keyed by the union is what makes a new
 * surface a compile error in both rather than a silent omission in one.
 */
export const PUBLIC_SURFACE_LABEL: Record<PublicSurface, string> = {
  participants: "Participants",
  shinpan: "Shinpan",
  schedule: "Schedule",
  brackets: "Brackets",
  scores: "Scores",
  results: "Results",
};

/**
 * Surfaces that show nothing on their own, and what each needs first.
 *
 * `scores` names two competitors and the match they are in, which *is* the
 * draw. Publishing it while `brackets` is off would leak exactly the pairings
 * that switch is holding back, so the dependency is a rule rather than a note
 * on a settings screen — and being here means `divisionVisibility` enforces it
 * for every reader at once.
 */
export const SURFACE_REQUIRES: Partial<Record<PublicSurface, PublicSurface>> = {
  scores: "brackets",
};

/** Which of the six are actually reaching the public, and which only look it. */
export interface PublishedSurfaces {
  /** On, and everything they depend on is on too. These are visible. */
  live: PublicSurface[];
  /** On, and showing nothing, because what they need is off. */
  inert: PublicSurface[];
  /** Off. */
  off: PublicSurface[];
}

/**
 * Sort the six surfaces into on, off, and **on but showing nothing**.
 *
 * The third bucket is the reason this exists rather than a `.filter(Boolean)`
 * at each call site. `SURFACE_REQUIRES` means a switch can be on and publish
 * nothing — `scores` without `brackets` is the case that exists today — and an
 * organizer reading "5 of 6 pages are on" while one of the five publishes
 * nothing has been told something false by a screen they trusted.
 * settled that wording on the settings screen; this is the same fact wherever
 * else it gets counted.
 *
 * An absent switch reads as off. `scores` and the two non-page flags beside it
 * are optional on documents written before they existed, and off is the safe
 * direction for all of them.
 *
 * Pure, so `verify:publication` can check the inert case without a deployment —
 * which matters because it is the case nobody sets up by hand to look at.
 */
export function publishedSurfaces(
  published: Partial<Record<PublicSurface, boolean>> | null | undefined
): PublishedSurfaces {
  const out: PublishedSurfaces = { live: [], inert: [], off: [] };

  for (const surface of PUBLIC_SURFACES) {
    if (published?.[surface] !== true) {
      out.off.push(surface);
      continue;
    }
    const needs = SURFACE_REQUIRES[surface];
    if (needs && published?.[needs] !== true) out.inert.push(surface);
    else out.live.push(surface);
  }

  return out;
}

/**
 * The surfaces an offline division disappears from.
 *
 * Not all six, and the line is "does this go stale when a court reverts to
 * paper?". A running order, a bracket, a scoreline and a results table all do —
 * that is the whole complaint the request came from, somebody reading a stale
 * bracket on their phone while the court runs off a clipboard. Who entered and
 * who is refereeing do not: those were true this morning and are still true,
 * and hiding a referee's court assignment while a court is in trouble makes the
 * afternoon worse, not better.
 *
 * `scores` is the most obviously stale of the four: a court that has gone back
 * to paper is by definition no longer entering the scores this page prints, so
 * every number on it is frozen at the moment the clipboard came out.
 */
const STALE_WHEN_OFFLINE: readonly PublicSurface[] = [
  "schedule",
  "brackets",
  "scores",
  "results",
] as const;

/**
 * The standing sentence. An organizer's note is appended to it rather than
 * replacing it, so the reason is optional and the instruction never is.
 */
export const OFFLINE_NOTICE = "Running on paper — check at the court, not here.";

export interface DivisionVisibility {
  /** The public may see this division's rows on this surface. */
  visible: boolean;
  /**
   * Printed where the division's rows would have been. Absent when there is
   * nothing to say — either it is visible, or the whole page is switched off
   * and the reader never gets here.
   */
  notice?: string;
  /** True when the reason is an organizer taking it offline on the day. */
  offline: boolean;
}

/**
 * Whether one division's rows belong on one public page, and what to print
 * instead.
 *
 * The order of the tests is the design. A page switched off for the year says
 * nothing at all, because nobody reaches it. Below that, **offline wins over
 * every other reason to hide something**: an organizer who has just taken a
 * division off the app has said the most informative thing anybody can say
 * about it, and "the draw is not published yet" underneath that would be
 * technically true and useless.
 *
 * A surface with a prerequisite in `SURFACE_REQUIRES` is off whenever the
 * surface it depends on is — silently, in the same breath as its own switch,
 * because the reader of a page that does not exist is nobody.
 */
export function divisionVisibility(input: {
  surface: PublicSurface;
  published: TournamentSettings["published"];
  division: Pick<Division, "name" | "status" | "offline">;
  /**
   * Consulted for `brackets` and for `scores`: a draw is published division by
   * division, and a score is the draw with a number on it.
   */
  bracketStatus?: BracketStatus;
}): DivisionVisibility {
  const { surface, published, division, bracketStatus } = input;

  if (!published[surface]) return { visible: false, offline: false };

  const requires = SURFACE_REQUIRES[surface];
  if (requires && !published[requires]) return { visible: false, offline: false };

  if (division.offline && STALE_WHEN_OFFLINE.includes(surface)) {
    return {
      visible: false,
      offline: true,
      notice: division.offline.note
        ? `${OFFLINE_NOTICE} ${division.offline.note}`
        : OFFLINE_NOTICE,
    };
  }

  if (division.status === "cancelled") {
    return { visible: false, offline: false, notice: `${division.name} is not running this year.` };
  }
  if (division.status === "merged") {
    // The target's name is not in scope here and the caller has the division
    // list; naming it is their job. Saying *that* it moved is this one's.
    return {
      visible: false,
      offline: false,
      notice: `${division.name} was merged into another division.`,
    };
  }

  // Both surfaces, and for one reason: `/scores` prints who fought whom, which
  // is the draw. A division whose bracket an organizer is still reviewing must
  // not have its pairings readable from the other page.
  if ((surface === "brackets" || surface === "scores") && bracketStatus !== "published") {
    return {
      visible: false,
      offline: false,
      notice: `The draw for ${division.name} is not published yet.`,
    };
  }

  return { visible: true, offline: false };
}

/** A division kept off a page, and the sentence printed where it would have been. */
export interface PublicNotice {
  divisionId: string;
  divisionName: string;
  notice: string;
  offline: boolean;
}

/**
 * One surface's divisions, split into what may be shown and what must be
 * explained.
 *
 * Every public page needs the same two lists and would otherwise build them
 * from `divisionVisibility` in its own way — which is how one page comes to
 * drop a hidden division silently while another prints its notice. A reader
 * who cannot find their division and is told nothing assumes the app has lost
 * them; the notice is the whole difference between that and "running on
 * paper — check at the court".
 *
 * A page switched off for the year produces neither list, because nobody
 * reaches it: the caller checks `published[surface]` first and renders the
 * closed page instead. Passing it here anyway is harmless and yields nothing.
 */
export function forPublic<T extends Pick<Division, "id" | "name" | "status" | "offline">>(input: {
  surface: PublicSurface;
  published: TournamentSettings["published"];
  divisions: T[];
  /** Only consulted for `brackets` and `scores`, keyed by division id. */
  bracketStatuses?: Record<string, BracketStatus>;
}): { shown: T[]; notices: PublicNotice[] } {
  const shown: T[] = [];
  const notices: PublicNotice[] = [];

  for (const division of input.divisions) {
    const bracketStatus = input.bracketStatuses?.[division.id];
    const visibility = divisionVisibility({
      surface: input.surface,
      published: input.published,
      division,
      ...(bracketStatus ? { bracketStatus } : {}),
    });

    if (visibility.visible) shown.push(division);
    else if (visibility.notice) {
      notices.push({
        divisionId: division.id,
        divisionName: division.name,
        notice: visibility.notice,
        offline: visibility.offline,
      });
    }
  }

  return { shown, notices };
}

// ─────────────────────────────────────────────────────────────────────────────
// What a public page may say about a person
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Whether a public search may match the full name behind what is printed.
 *
 * **This used to be `namesInFull`, and it used to decide the rendering.** Until
 * an adult was published in full and a child as "K. Oda", and this
 * one predicate answered both questions at once — who is printed whole, and
 * therefore what a search is allowed to find. abbreviates
 * *everybody* on the public pages, which splits the two questions apart:
 * rendering is now `NameIndex.short` and applies to every person alike, and
 * what is left here is the privacy half on its own.
 *
 * So the question this answers is no longer "is this name printed whole" — none
 * of them are — but **"may `/next` match the given name it is not printing?"**
 *
 * - **An adult: yes.** They were published in full, so
 *     typing "Tatsu" has always found Tatsu Kasai and still does. Abbreviating
 *     the *display* for room on a phone is not a reason to take away a search
 *     that already worked, and it reveals nothing a visitor could not read on
 *     the page a week ago.
 *   - **A child: no**, and this is the whole reason the function survived the
 *     split. Matching a minor's hidden given name would make the server an
 *     oracle — it confirms which children are entered to anybody who guesses a
 *     first name, with nothing on screen to say that is what happened. That
 *     design was weighed and rejected, and is rejected again here.
 *
 * Two signals, either of them enough. `Registration.isMinor` is recorded at
 * registration and is the direct answer. A **youth division** is the other, and
 * it is the one that works where the first is not in scope: a bracket entrant
 * carries a pre-composed label and no age, and every entrant in a division with
 * `ageMax <= 17` is a child by its own eligibility rule. `isYouthDivision` is
 * that rule — the same one the schedule, the team caps and the grid read, never
 * a second opinion about who counts as a child.
 *
 * A **team** answers true, which is trivially correct rather than a special
 * case: "AKC A" is published exactly as it is written, so there is no hidden
 * half for a search to reach. Teams are kept away from the abbreviator by their
 * callers passing `kind`, not by this.
 */
export function mayMatchFullName(input: {
  kind?: "individual" | "team";
  isMinor?: boolean;
  division?: Pick<Division, "eligibility">;
}): boolean {
  if (input.kind === "team") return true;
  if (input.isMinor) return false;
  if (input.division && isYouthDivision(input.division)) return false;
  return true;
}

/**
 * Letters and then a full stop — a given name somebody has already shortened.
 *
 * **`\p{L}+`, not a single letter, and the disambiguation is why.** Under the
 * old rule the only abbreviation this app produced was one letter, so
 * `/^[A-Za-z]\.$/` recognised all of them. Disambiguation produces "Tat." and
 * "Kenj." as well, and a pattern that did not recognise those would let a
 * second pass collapse "Tat. Kasai" back to "T. Kasai" — silently undoing the
 * only thing telling two brothers apart. Every shortener here is idempotent
 * because of this constant, and `verify:publication` asserts it for each.
 */
const ABBREVIATED = /^\p{L}+\.$/u;

/**
 * A composed label split where every rule here splits it: **one token of given
 * name, everything after it is surname.**
 *
 * Right for the names this app holds. A surname of several words ("de la Rosa")
 * survives whole, where a "last whitespace token" rule would keep only "Rosa".
 * The residual case is a given name of two *separate* words, which the
 * registration form cannot produce — it has one `firstName` field, and a
 * compound given name typed into it is hyphenated ("Mary-Jane"), a single
 * whitespace token that abbreviates correctly.
 *
 * `null` for anything with no second token: a team name that slipped through, a
 * bracket slot nobody has qualified for yet, or somebody who goes by one name.
 * There is nothing to shorten, and a line reading nothing at all is worse than
 * a line reading "Madonna".
 */
function splitLabel(label: string): { given: string; surname: string } | null {
  const parts = label.trim().split(/\s+/);
  if (parts.length < 2) return null;
  return { given: parts[0], surname: parts.slice(1).join(" ") };
}

/**
 * One folded character per character of the original, so a prefix length
 * measured on the fold can be sliced off the original.
 *
 * `nameKey` cannot be used for this. It is the right comparison for *whole*
 * names and the wrong one for prefixes, because it deletes and substitutes
 * characters — apostrophes vanish, hyphens become spaces — so position five of
 * the key is not position five of the name, and slicing the original by an
 * index found in the key would cut in the wrong place. This folds case and
 * accents only, one character at a time, which is exactly the part that must
 * not make two given names look different: "Ōta" and "Ota" are one name typed
 * by two registration forms and must not disambiguate against each other.
 */
function foldedChars(text: string): string[] {
  return [...text].map((char) =>
    char
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
  );
}

/**
 * `"Kenji"` → `"K."`, and a name already an initial is left alone.
 *
 * **The given name is the half that goes, and it was once the other way
 * round.** The rule it replaces initialled the *surname* — "Kenji O." — on the
 * reasoning that a surname is the permanent, family-linking, indexable half,
 * and that a first name beside a dojo code is harder to tie to a household a
 * decade later. That reasoning is not wrong, and reversing it was an
 * organizer's decision taken with it stated (, the search design). Two things
 * outweighed it:
 *
 *   - **It is the form the program already prints.** Every archived placing was
 *     typed off a printed page as "K. Oda". This function was the only surface
 *     using the other convention.
 *   - **It is what a competitor types.** `/next` searches the string that is
 *     published and nothing else, so the published form decides whether a
 *     search works at all.
 *
 * A third thing came free: the transform is **idempotent**. "K. Oda" in, "K.
 * Oda" out, because a token that is already an initial is returned as-is. Under
 * the old rule it became "K. O.", which is why the archive was kept away from
 * these functions by a documented refusal rather than by their being safe.
 *
 * **The base rule, and no longer the whole of it.** One initial is what a name
 * gets when nothing collides with it; `NameIndex.short` is the same rule with
 * the collisions taken into account, and it is what every public surface calls.
 */
function initialOf(givenName: string): string {
  const trimmed = givenName.trim();
  if (!trimmed) return "";
  if (ABBREVIATED.test(trimmed)) return trimmed;
  return `${[...trimmed][0]}.`;
}

/** `publicName({ firstName: "Kenji", lastName: "Oda" }, false)` → `"K. Oda"` */
export function publicName(
  person: { firstName?: string; lastName?: string },
  inFull: boolean
): string {
  const first = (person.firstName ?? "").trim();
  const last = (person.lastName ?? "").trim();
  if (inFull) return [first, last].filter(Boolean).join(" ") || "(no name)";
  return [initialOf(first), last].filter(Boolean).join(" ") || "(no name)";
}

/**
 * `"Reese Fairbanks-Zabriskie"` → `"R. Fairbanks-Zabriskie"`, for everybody,
 * without consulting who else is in the hall.
 *
 * **The organizer's screen, not the public pages.** The bracket sheet gives a
 * name 14rem beside a phone that is 375px wide, and the short form is what buys
 * the rounds their space back. A disambiguating pass needs the
 * whole roster, which `/admin/brackets` has no reason to load and
 * `/print/brackets` does not want — paper keeps full names. So this is the
 * un-indexed rule, and the public surfaces call `NameIndex.short` instead.
 *
 * Composes with everything else rather than fighting it: `initialOf` returns an
 * already-abbreviated token unchanged, so a name that has been through the
 * index arrives here as "Tat. Kasai" and leaves as "Tat. Kasai".
 *
 * **Never on a team.** `"Clearwater A"` would come back `"C. A"`. The caller knows
 * the kind; this cannot, and does not guess.
 */
export function shortName(label: string): string {
  const split = splitLabel(label);
  if (!split) return label.trim();
  return `${initialOf(split.given)} ${split.surname}`;
}

/**
 * The surname alone, for a bracket line that has no room for the rest.
 *
 * A junction column is 6rem against the entry column's 14. Full names on every
 * advancing line would take the deepest division from 800px to 1664px, so
 * the line carries the surname and the **entry column stays frozen while the
 * rounds scroll** — the full name and dojo are never off screen, which is what
 * makes shortening this one safe rather than lossy.
 *
 * **The same split as everything else here, deliberately**: one token of given
 * name, everything after it is surname. Sharing the rule is what makes this
 * idempotent over an already-abbreviated name — a child published as `"K. Oda"`
 * comes back `"Oda"`, where a "last whitespace token" rule would agree here and
 * disagree on `"Delacroix de la Rosa"`, keeping only `"Rosa"`.
 *
 * **Never call this on a team.** `"Clearwater A"` would come back `"A"`: a team's
 * name is not a person's and has no surname in it. The caller knows the kind —
 * `SheetEntrant.kind` — and this cannot, which is why it does not guess.
 *
 * A single-token name is returned whole. There is nothing to drop.
 *
 * Two entrants who share a surname make this ambiguous rather than merely
 * short, which is what `junctionNames` exists to notice.
 */
export function surnameOf(label: string): string {
  const split = splitLabel(label);
  if (!split) return label.trim();
  return split.surname;
}

// ─────────────────────────────────────────────────────────────────────────────
// Telling two people apart
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The published form of one person's name, knowing who else is in the hall.
 *
 * **Built once from the whole tournament, not per page.** An organizer's
 * decision was that a person has *one* published name and it is the same
 * string everywhere — which matters beyond tidiness, because `publicMatches`
 * compares against the published string and nothing else. A `/next` dropdown
 * offering "Tat. Kasai" while `/brackets` printed "T. Kasai" would be two
 * names for one person, and a search would find only one of them.
 *
 * The consequence is accepted rather than worked around: somebody who
 * registered and never entered a division still forces the Kasai who *is* drawn
 * to be published as "Tat. Kasai" on a bracket where he is the only Kasai. That
 * is the price of one stable name, and it is the cheap direction — the reverse
 * mistake is a bracket that cannot tell two brothers apart.
 */
export interface NameIndex {
  /**
   * `"Tatsu Kasai"` → `"Tat. Kasai"` when a Taka Kasai is also entered, and
   * `"T. Kasai"` when nobody collides.
   *
   * **Never call this on a team.** `"Clearwater A"` would come back `"C. A"`, for
   * the same reason `shortName` says so: the caller knows the kind.
   */
  short(label: string): string;
}

/** What two people must share before their names are worth extending. */
function collisionKey(given: string, surname: string): string {
  return `${foldedChars(given)[0] ?? ""}|${nameKey(surname)}`;
}

/**
 * Everybody at the tournament, reduced to how far each given name has to be
 * spelled out.
 *
 * The population is composed full names — `"Tatsu Kasai"` — and it is the
 * organizer's whole roster plus the referees, which `lib/program.ts` reads. It
 * may safely contain duplicates, teams, one-word names, and names that are
 * already abbreviated; each is ignored rather than counted as a collision.
 *
 * **Names already abbreviated are dropped from the population, not treated as
 * people.** A placing typed off a printed page as "K. Oda" carries no given
 * name to measure, and counting it as a *second* K. Oda would push the real one
 * to "Ken. Oda" on the strength of a record that is the same person.
 *
 * The extension is **mechanical and minimal**, which is the organizer's choice
 * of 2026-08-27 over anything that reads better:
 *
 *   - `Tatsu` and `Taka` Kasai diverge at the third letter, so they are
 *     `"Tat. Kasai"` and `"Tak. Kasai"` — the case the request came from.
 *   - `Tatsu` and `Tatsuya` Kasai never diverge, because one *is* a prefix of
 *     the other. The longer name goes to `"Tatsuy. Kasai"`, one letter short of
 *     whole, and the shorter one runs out of letters and is printed in full as
 *     `"Tatsu Kasai"` — **no full stop**, because nothing has been left off.
 *     Visibly odd, and chosen with that stated.
 *   - Two people genuinely both called Tatsu Kasai cannot be separated by any
 *     number of letters, so both are `"T. Kasai"` and the dojo code beside the
 *     name is what distinguishes them — which is already true on paper.
 *
 * A collision is judged on the **initial and the surname together**, so Taka
 * Kasai and Kenji Kasai do not extend each other: they are already "T. Kasai"
 * and "K. Kasai". Folded for case and accents, so "Ōta" and "Ota" are one name
 * rather than two, and **never on the dojo** — two T. Kasais from different
 * clubs are still disambiguated, because a published name has to stand alone in
 * a `/next` dropdown that lists a division rather than a club.
 */
export function nameIndex(population: Iterable<string>): NameIndex {
  /** Collision key → the distinct folded given names filed under it. */
  const given = new Map<string, string[]>();

  for (const raw of population) {
    const split = splitLabel(raw ?? "");
    if (!split || ABBREVIATED.test(split.given)) continue;
    const key = collisionKey(split.given, split.surname);
    const folded = foldedChars(split.given).join("");
    const seen = given.get(key);
    if (!seen) given.set(key, [folded]);
    else if (!seen.includes(folded)) seen.push(folded);
  }

  return {
    short(label: string): string {
      const split = splitLabel(label);
      if (!split) return label.trim();
      const { given: name, surname } = split;

      // Already shortened by somebody else — a typed-in placing, or a second
      // pass over this function's own output. There is no given name left to
      // measure and nothing to be gained by guessing at one.
      if (ABBREVIATED.test(name)) return `${name} ${surname}`;

      const chars = foldedChars(name);
      const mine = chars.join("");
      const others = (given.get(collisionKey(name, surname)) ?? []).filter((g) => g !== mine);
      if (!others.length) return `${initialOf(name)} ${surname}`;

      const letters = [...name];
      for (let n = 1; n < chars.length; n += 1) {
        const prefix = chars.slice(0, n).join("");
        if (!others.some((other) => other.startsWith(prefix))) {
          return `${letters.slice(0, n).join("")}. ${surname}`;
        }
      }

      // Out of letters: this given name is a prefix of somebody else's, or the
      // two are the same name. Printed whole and without a full stop — nothing
      // has been left off, so nothing should say it has.
      return `${name} ${surname}`;
    },
  };
}

/**
 * What each entrant is called on the line they advance along, given who else is
 * in this draw.
 *
 * The junction column carries the surname alone and is 6rem wide, which is fine
 * until two Kasais both win their first match and the sheet writes "Kasai"
 * twice. So the surname is kept **only while it is unambiguous within this
 * bracket**, and an entrant who shares one falls back to their published short
 * form — "Tat. Kasai", the same string the entry column and every other page
 * shows them under.
 *
 * **Ambiguity is judged inside the one draw, not across the tournament**, and
 * that is deliberate: an advancing line is read on the sheet it is drawn on,
 * against the fifteen other names on that sheet. Widening every division's
 * rounds because two people share a surname in divisions that never meet would
 * pay saving back for nothing.
 *
 * Takes the **published** labels — what `NameIndex.short` has already made of
 * them — and is keyed by them, so a caller looks the form up with the same
 * string it is rendering elsewhere on the sheet. That is what makes the
 * fallback exact rather than approximate: the wider junction says precisely
 * what the entry column says, character for character.
 *
 * **Individuals only** — a team's name has no surname in it, so callers filter
 * on `kind` before building this, exactly as they do before calling
 * `surnameOf`.
 */
export function junctionNames(published: readonly string[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const label of published) {
    const key = nameKey(surnameOf(label));
    count.set(key, (count.get(key) ?? 0) + 1);
  }

  const forms = new Map<string, string>();
  for (const label of published) {
    const shared = (count.get(nameKey(surnameOf(label))) ?? 0) > 1;
    forms.set(label, shared ? label : surnameOf(label));
  }
  return forms;
}

// ─────────────────────────────────────────────────────────────────────────────
// What a public search may match
// ─────────────────────────────────────────────────────────────────────────────

/** an earlier tournament app's floor, and the same reason: one letter matches most of the hall. */
export const SEARCH_MIN_LENGTH = 2;

/**
 * What somebody typed, reduced to the form a published name is compared in.
 *
 * `nameKey` is borrowed for its normalisation only — accents folded,
 * punctuation dropped, case flattened — so "K. Oda" is reachable by typing
 * "oda", "Oda" or "ōda", and the full stop after the initial is not something a
 * competitor has to reproduce.
 */
export function searchKey(raw: string): string {
  return nameKey(raw);
}

/**
 * Whether a published string answers to what somebody typed.
 *
 * The comparison, and only the comparison. **Who may be found by a name that is
 * not printed is `publicMatchesPerson` below** — this one takes a string and a
 * query and has no opinion about whose it is, which is what lets it serve a
 * team name, a club and a referee alike.
 *
 * A *prefix* test, where `nameKey`'s other callers demand equality —
 * identifying a person at the desk and offering a search suggestion are
 * opposite jobs, and only one of them may be forgiving.
 */
export function publicMatches(published: string, key: string): boolean {
  if (key.replace(/\s/g, "").length < SEARCH_MIN_LENGTH) return false;
  return termsMatch(published, key);
}

/**
 * Whether one person's name answers to what somebody typed — the published
 * form, and for an adult the full name behind it.
 *
 * **This is the privacy design of `/next`, not an implementation detail**, and
 * it lives here beside `publicName` and `mayMatchFullName` because it is the
 * same rule seen from the other side: those decide what a stranger may read,
 * and this decides what a stranger may *ask about*.
 *
 * the rule was absolute — a search could only find what a
 * stranger could already read on `/brackets` — because an adult was published
 * in full and so the published string *was* their whole name.
 * abbreviates everybody for room on a phone, which would have silently taken
 * away a search that has always worked: "Tatsu" finds Tatsu Kasai today and a
 * display change is not a reason to stop it. So `full` is passed for an adult
 * and the two forms are tried in turn.
 *
 * **`full` is never passed for a minor**, and the caller decides that with
 * `mayMatchFullName`. Matching a child's hidden given name is the one design
 * rejected in writing at and rejected again at 150: it makes the
 * server an oracle, confirming which children are entered to anybody who
 * guesses a first name, with nothing on screen to say that is what happened.
 * The cost is real and is paid deliberately — a parent typing their child's
 * given name finds nothing, and the page says why in so many words rather than
 * widening this function.
 *
 * The other rejected design is unchanged and worth restating, because it is the
 * one that looks easiest: **filtering in the browser** over a payload of full
 * names, which is what that earlier app page this borrows its shape from does.
 * Fine for a roster of adults; here it would put every child's full name in the
 * page source of the very page that abbreviates it. `full` is compared on the
 * server and never serialized.
 */
export function publicMatchesPerson(
  names: { published: string; full?: string },
  key: string
): boolean {
  if (publicMatches(names.published, key)) return true;
  return names.full ? publicMatches(names.full, key) : false;
}

/**
 * Which of the two things a public page may say about a referee's afternoon.
 *
 * The morning is an assignment — `Shinpan.court`, allocated by an organizer.
 * The afternoon is a **convention**, and `shinpan-admin.ts` states it: *"the
 * afternoon runs itself: whoever is competing in teams referees on the court
 * their team is playing on, so there is nothing to allocate."*
 *
 * Saying it concretely needs to know which team somebody is in, and that is
 * only trustworthy once `teamRostersConfirmed` says the sheets carry the people
 * who registered. So:
 *
 *   - **`named`** — rosters confirmed and they are on a team. Print the court.
 *   - **`general`** — rosters not confirmed. State the convention and print no
 *     court, because one read off a placeholder roster sends somebody to the
 *     wrong side of the hall, and a wrong court stated confidently is worse
 *     than a right rule stated vaguely.
 *   - **`none`** — rosters confirmed and they are on no team. There is nothing
 *     to say, and saying the convention anyway invites somebody with no team to
 *     go looking for one.
 *
 * Here, and pure, so both branches are checked by `verify:publication` — the
 * `general` one is otherwise only reachable by switching a live setting off.
 */
export function afternoonDuty<T>(
  rostersConfirmed: boolean,
  team: T | undefined
): { kind: "named"; team: T } | { kind: "general" } | { kind: "none" } {
  if (!rostersConfirmed) return { kind: "general" };
  return team ? { kind: "named", team } : { kind: "none" };
}

// ─────────────────────────────────────────────────────────────────────────────
// Where should I be?
// ─────────────────────────────────────────────────────────────────────────────

export interface MatchLocation {
  /** The court to stand at. */
  court: CourtId;
  /** The court the printed sheet says, when it is no longer the answer. */
  movedFrom?: CourtId;
  /** Said alongside the court, when the two disagree. */
  notice?: string;
}

/**
 * Where somebody should stand for one match.
 *
 * The question the whole move exists to answer, and the reason `Match.court` is
 * overwritten rather than shadowed: the court field *is* the answer, on every
 * surface, without anybody having to know a move happened.
 *
 * What a move adds is the second sentence. Somebody holding a program that
 * says court C, standing in front of court C, needs to be told the match went
 * to B — not silently shown a different letter, which reads as the app being
 * wrong. So the notice names both.
 *
 * Whether this is shown at all is a separate question, and the answer is
 * `divisionVisibility(..., "schedule")`: a division running on paper does not
 * get to answer "where should I be" through the app, because that is exactly
 * what taking it offline said.
 */
export function whereToStand(match: Pick<Match, "court" | "movedFrom">): MatchLocation {
  if (!match.movedFrom) return { court: match.court };
  return {
    court: match.court,
    movedFrom: match.movedFrom.court,
    notice: `Moved from court ${match.movedFrom.court} to court ${match.court}.`,
  };
}

/** Divisions currently off the public pages, in the order they were given. */
export function offlineDivisions<T extends Pick<Division, "offline">>(divisions: T[]): T[] {
  return divisions.filter((d) => Boolean(d.offline));
}

/**
 * One line for the organizer, saying what taking this division offline does.
 *
 * Written here rather than in the button so the screen and the verify script
 * agree about what the switch means — the list of hidden surfaces is a rule,
 * not a caption.
 */
export function offlineEffect(): string {
  const named = STALE_WHEN_OFFLINE.join(", ").replace(/, ([^,]*)$/, " and $1");
  return `Hides this division's ${named} from the public pages and says it is running on paper. Everything in the organizer app carries on.`;
}
