import "server-only";

import { getTournamentYear, tournamentRef } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import { groupOfficials, type OfficialGrouping } from "@/lib/officials";
import { isLive, rankValueOf } from "@/lib/participation";
import { nameIndex, publicName, type NameIndex } from "@/lib/publication";
import { rankLabel, shinpanName, sortShinpan } from "@/lib/shinpan";
import { getShinpan } from "@/lib/shinpan-admin";
import { getArchive } from "@/lib/system-admin";
import { getDivisions, getOfficials, getSettings } from "@/lib/tournament";
import { db } from "@/lib/firebase/admin";
import { previewSwitches } from "@/lib/view-as-session";
import { previewPublished, type PreviewableSwitch } from "@/lib/view-as";
import type {
  ArchiveEntry,
  CourtId,
  Division,
  Official,
  Registration,
  ScoresDetail,
  TournamentSettings,
} from "@/types";

/**
 * Everything the public program pages read, and the only thing they read.
 *
 * **The point of this file is what it does not return.** Firestore rules are
 * deny-all and every page is server-rendered, so the risk on a public page was
 * never access — it is *content*. A page holding a `Registration` is one
 * careless line away from printing a home address, a guardian's name, or an
 * organizer's email out of a `movedFrom.byEmail`; a page holding a
 * `PublicPerson` cannot, because there is nothing else in it.
 *
 * So the rule is: **no page under `src/app/(program)` imports a Firestore
 * reader, and nothing here returns a stored document.** Every read is
 * `.select()`-projected to the fields that end up on the page, so the rest
 * never leaves the database in the first place.
 *
 * What may be said about a person is `/print/participants`' rule — name, rank,
 * dojo, and nothing else — plus one thing that sheet did not need: a public
 * page is permanent and indexed, so **everybody is named by an initial and a
 * surname**, extended only as far as it takes to separate two of them. That
 * decision is `NameIndex` in `lib/publication.ts`, and `getNameIndex` below is
 * the read it needs. What is still a *privacy* rule rather than a display one
 * is `mayMatchFullName`: a child's given name is never searchable.
 *
 * The day-of surfaces — schedule, brackets, results — are `lib/program-day.ts`.
 */

/** Everything a public page may print about one person. There is no more. */
export interface PublicPerson {
  /** Already resolved by `publicName`: full for an adult, "Kenji O." for a child. */
  name: string;
  /** "4 Dan", or empty where they hold no grade. */
  rank: string;
  /** The three-letter code the program prints. */
  dojoAbbrev: string;
}

/**
 * The year, its shape, and what is switched on.
 *
 * `published` falls back to all-off rather than all-on when a year has no
 * settings document. A year nobody has configured publishes nothing, which is
 * the only safe direction for a default that decides what strangers can read.
 */
export interface ProgramContext {
  /**
   * Which event's documents to read. **Not for printing.**
   *
   * For an event whose id is not its year this is the id, which is how the
   * Officials page came to say "an-event-id — the people teaching,
   * organizing and running the courts." Use `displayYear` in prose.
   */
  year: string;
  /**
   * The year to show a reader, which is the event's own.
   *
   * Separate from `year` because the id and the year stopped being the same
   * string when events got ids of their own. For every ordinary event they are
   * still identical, so this costs nothing for an ordinary event.
   */
  displayYear: string;
  settings: TournamentSettings | null;
  /** Active divisions only, in program order. */
  divisions: Division[];
  /**
   * What may be read — **already including any preview**, so every caller is
   * previewing or not previewing together and none of them has to remember.
   */
  published: TournamentSettings["published"];
  /**
   * How much of a score `/scores` may print, once that switch is on.
   *
   * **Not previewable and not a switch.** `previewPublished` forces booleans on
   * and this is neither — an organizer previewing the scores page sees it at
   * the detail they have actually chosen, which is the honest preview. Defaults
   * to `"results"`, so a settings document written reads as
   * the narrower of the two.
   */
  scoresDetail: ScoresDetail;
  courts: CourtId[];
  /**
   * The switches this request is being shown as on that are not really on.
   *
   * Only ever non-empty for an admin or above (`previewSwitches()` decides
   * that, not this file). It drives the bar that says so; nothing else should
   * branch on it, because a page that renders differently under preview is a
   * page the preview is no longer testing.
   */
  previewing: PreviewableSwitch[];
}

const NOTHING_PUBLISHED: TournamentSettings["published"] = {
  participants: false,
  shinpan: false,
  schedule: false,
  brackets: false,
  scores: false,
  results: false,
  // Not a page, and false is the safe direction here for the same reason as the
  // rest: unconfirmed rosters must not resolve a person to a team.
  teamRostersConfirmed: false,
  // Also not a page. Off means /divisions lists the divisions and says nothing
  // about how long a match runs — see the note on the field.
  divisionTimes: false,
};

export const DEFAULT_COURTS: CourtId[] = ["A", "B", "C", "D"];

/**
 * `published` carries the preview, and that is the whole of B.
 *
 * Applying it **here** rather than at each page is what keeps the preview
 * honest: the pages, the menu and `lib/program-day.ts` all read this one
 * object, so a previewed site is the real site with five booleans moved and
 * nothing else different. No second reader, no second projection, no second
 * set of name rules — if a preview ever needs its own path through this file,
 * the design has gone wrong and should stop rather than branch.
 *
 * `previewSwitches()` returns an empty list for anybody who is not staff, so an
 * anonymous request carrying the cookie is byte-identical to one without it.
 */
export async function getProgramContext(): Promise<ProgramContext> {
  const year = await getTournamentYear();
  const [settings, divisions, previewing] = await Promise.all([
    getSettings(year),
    getDivisions(year),
    previewSwitches(),
  ]);

  const real = settings?.published ?? NOTHING_PUBLISHED;

  return {
    year,
    displayYear: settings?.year ?? year,
    settings,
    divisions,
    published: previewPublished(real, previewing, true),
    scoresDetail: settings?.scoresDetail ?? "results",
    courts: settings?.courts?.length ? settings.courts : DEFAULT_COURTS,
    // Only the ones that actually differ, so the bar never claims a preview
    // over a page that is already live.
    previewing: previewing.filter((key) => !real[key]),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// One published name per person
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A minute is long enough to be worth caching and short enough that a walk-up
 * entered at the desk is disambiguated almost at once.
 *
 * The failure mode of a stale minute is mild and one-directional: a Kasai
 * registered forty seconds ago is not yet in the index, so his brother prints
 * as "T. Kasai" rather than "Tat. Kasai" until the slot expires. Nobody is
 * misnamed; a name is briefly less specific than it will be.
 */
const NAME_INDEX_CACHE_MS = 60_000;

/**
 * One slot, keyed by year.
 *
 * A rehearsal year and the live year alternating through the same slot simply
 * miss — one extra read on each request — which is the right trade for a
 * mechanism that must not serve one year's roster to the other's reader. A
 * rehearsal is a rare, low-traffic thing and `getPublicParticipants` reads the
 * same collection anyway.
 */
let cachedNameIndex: { year: string; at: number; index: NameIndex } | null = null;

/**
 * Everybody at the tournament, so a public page can tell two of them apart.
 *
 * **The population is the roster, not the page.** `nameIndex` explains why one
 * stable published name per person is worth an extra read; this is the read.
 * Live registrations plus the referees — the two lists of people this app names
 * publicly — composed back into "Tatsu Kasai" because that is the form the
 * abbreviator measures.
 *
 * The `.select()` is the same privacy boundary `getPublicParticipants` draws,
 * and narrower: two fields and the status that decides whether the row counts.
 *
 * **A read that fails yields an index over nobody**, which abbreviates every
 * name to a single initial — exactly what the app printed.
 * Degrading to the previous behaviour beats failing a public page, and it
 * cannot mis-name anybody: an unknown collision produces a *less* specific
 * name, never a wrong one.
 */
export async function getNameIndex(context: ProgramContext): Promise<NameIndex> {
  const { year } = context;
  if (cachedNameIndex?.year === year && Date.now() - cachedNameIndex.at < NAME_INDEX_CACHE_MS) {
    return cachedNameIndex.index;
  }

  const names: string[] = [];

  try {
    const snap = await tournamentRef(year)
      .collection("registrations")
      .select("firstName", "lastName", "status")
      .get();
    for (const doc of snap.docs) {
      const row = doc.data() as Pick<Registration, "firstName" | "lastName" | "status">;
      if (!isLive(row.status)) continue;
      const first = (row.firstName ?? "").trim();
      const last = (row.lastName ?? "").trim();
      // Half a name measures nothing. `nameIndex` would ignore it anyway; not
      // pushing it says why.
      if (first && last) names.push(`${first} ${last}`);
    }
  } catch {
    // See above: an index over nobody is the pre-150 behaviour, not a failure.
  }

  try {
    for (const s of await getShinpan(year)) names.push(shinpanName(s));
  } catch {
    // Referees are the smaller half of the population and the same reasoning
    // applies. A panel this app cannot read is a panel with no collisions.
  }

  const index = nameIndex(names);
  cachedNameIndex = { year, at: Date.now(), index };
  return index;
}

/** Forget the cached population. Called by whatever changes who is registered. */
export function clearNameIndexCache(): void {
  cachedNameIndex = null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Participants
// ─────────────────────────────────────────────────────────────────────────────

export interface PublicDojoRoster {
  dojoId: string;
  dojoName: string;
  dojoAbbrev: string;
  people: PublicPerson[];
}

/**
 * Who has entered, by dojo — the program's participants pages.
 *
 * Ordered exactly as `/print/participants` orders it: highest grade first, then
 * by surname. Sorting on the real surname while printing an initial is
 * deliberate and happens entirely on the server; the alternative, sorting on
 * what is printed, would shuffle a club's children into first-name order for no
 * reason a reader could see.
 *
 * Everybody live is here, including somebody marked shinpan-only or
 * volunteer-only. They registered and they are in the building — this is the
 * list of who is at the tournament, not the list of who is drawn.
 *
 * The `.select()` is the privacy boundary. Address, guardian, email, phone,
 * meals and money are all on `Registration` and none of them is read.
 */
export async function getPublicParticipants(
  context: ProgramContext
): Promise<{ dojos: PublicDojoRoster[]; total: number }> {
  const { year } = context;
  const index = await getNameIndex(context);

  let rows: Pick<Registration, "firstName" | "lastName" | "rank" | "dojoId" | "status">[] = [];

  try {
    const snap = await tournamentRef(year)
      .collection("registrations")
      .select("firstName", "lastName", "rank", "dojoId", "status")
      .get();
    rows = snap.docs.map((d) => d.data() as (typeof rows)[number]);
  } catch {
    return { dojos: [], total: 0 };
  }

  const dojos = await getDojos(year);
  const byDojo = new Map<string, typeof rows>();
  let total = 0;

  for (const row of rows) {
    if (!isLive(row.status)) continue;
    total += 1;
    const list = byDojo.get(row.dojoId) ?? [];
    list.push(row);
    byDojo.set(row.dojoId, list);
  }

  const rosters = dojos
    .map((dojo) => ({
      dojoId: dojo.id,
      dojoName: dojo.name,
      dojoAbbrev: dojo.abbrev || dojo.name,
      people: (byDojo.get(dojo.id) ?? [])
        .sort(
          (a, b) =>
            (rankValueOf(b.rank) ?? 0) - (rankValueOf(a.rank) ?? 0) ||
            (a.lastName ?? "").localeCompare(b.lastName ?? "")
        )
        .map((row) => {
          const first = (row.firstName ?? "").trim();
          const last = (row.lastName ?? "").trim();
          return {
            // `publicName` covers the half-named and the unnamed — "Oda", "K.",
            // "(no name)" — which have no given name and surname to measure and
            // must not be fed to the abbreviator as though they had.
            name: first && last ? index.short(`${first} ${last}`) : publicName(row, false),
            rank: rankLabel(row.rank),
            dojoAbbrev: dojo.abbrev || dojo.name,
          };
        }),
    }))
    .filter((roster) => roster.people.length > 0);

  return { dojos: rosters, total };
}

// ─────────────────────────────────────────────────────────────────────────────
// Shinpan
// ─────────────────────────────────────────────────────────────────────────────

export interface PublicCourtPanel {
  court: CourtId;
  /** The shunin leads the panel and is printed first. */
  shunin?: PublicPerson;
  panel: PublicPerson[];
}

/**
 * The referee list, by court.
 *
 * Somebody `excluded` on the board is not on it — that flag exists precisely to
 * say "at the bar, and not refereeing after all", and publishing them would
 * send a competitor's question to the wrong person.
 *
 * **No name here is ever abbreviated**, and that falls out of a rule rather
 * than an exception: `SHINPAN_FLOOR_RANK_VALUE` binds absolutely at 3 Dan, so
 * there are no children on this list to protect. A referee is a named official
 * of the tournament, which is what the printed program has always made them.
 */
export async function getPublicShinpan(context: ProgramContext): Promise<{
  cho?: PublicPerson;
  courts: PublicCourtPanel[];
  unassigned: PublicPerson[];
  total: number;
}> {
  const all = (await getShinpan(context.year)).filter((s) => !s.excluded);
  const toPerson = (s: (typeof all)[number]): PublicPerson => ({
    name: shinpanName(s),
    rank: rankLabel(s.rank),
    dojoAbbrev: s.dojoAffiliation ?? "",
  });

  const cho = all.find((s) => s.role === "shinpan-cho");

  const courts = context.courts.map((court) => {
    const on = sortShinpan(all.filter((s) => s.court === court));
    const shunin = on.find((s) => s.role === "shinpan-shunin");
    return {
      court,
      ...(shunin ? { shunin: toPerson(shunin) } : {}),
      panel: on.filter((s) => s !== shunin).map(toPerson),
    };
  });

  return {
    ...(cho ? { cho: toPerson(cho) } : {}),
    courts,
    unassigned: sortShinpan(all.filter((s) => !s.court)).map(toPerson),
    total: all.length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Officials
// ─────────────────────────────────────────────────────────────────────────────

/** An official as the program prints them. No emails, no ids beyond the key. */
export interface PublicOfficial {
  id: string;
  name: string;
  role: string;
  detail?: string;
  court?: CourtId;
}

export async function getPublicOfficials(
  context: ProgramContext
): Promise<OfficialGrouping<PublicOfficial>[]> {
  const officials: Official[] = await getOfficials(context.year);

  return groupOfficials(officials).map((section) => ({
    group: section.group,
    label: section.label,
    rows: section.rows.map((o) => ({
      id: o.id,
      name: o.name,
      role: o.role,
      ...(o.detail ? { detail: o.detail } : {}),
      ...(o.court ? { court: o.court } : {}),
    })),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Past years
// ─────────────────────────────────────────────────────────────────────────────

export interface ArchivedYear {
  year: string;
  tournamentNumber?: number;
  startDate?: string;
  venueName?: string;
  divisionCount: number;
}

/**
 * Every year with a published archive, newest first.
 *
 * A year is on this list because `meta/archive` exists, which only happens when
 * an organizer closed it out on `/admin/settings` — so there is no publish
 * switch for it and no need for one. Archiving *is* publishing; the snapshot
 * was written to be read.
 *
 * Deliberately not `listYears()`, which counts registrations and divisions for
 * every year including the live one and is an organizer's screen's read.
 */
export async function listArchivedYears(): Promise<ArchivedYear[]> {
  try {
    const snap = await db().collection("tournaments").get();
    const entries = await Promise.all(
      snap.docs.map(async (doc) => {
        const archive = await doc.ref.collection("meta").doc("archive").get();
        if (!archive.exists) return null;
        const entry = archive.data() as ArchiveEntry;
        return {
          year: doc.id,
          ...(entry.tournamentNumber ? { tournamentNumber: entry.tournamentNumber } : {}),
          ...(entry.startDate ? { startDate: entry.startDate } : {}),
          ...(entry.venueName ? { venueName: entry.venueName } : {}),
          divisionCount: entry.divisionResults?.length ?? 0,
        } satisfies ArchivedYear;
      })
    );

    return entries
      .filter((e): e is ArchivedYear => e !== null)
      .sort((a, b) => b.year.localeCompare(a.year));
  } catch {
    return [];
  }
}

/**
 * One year's snapshot, exactly as it was written.
 *
 * **Names are printed as they are stored**, not put through the abbreviator.
 * Imported years were typed off a printed results page and already read "K.
 * Oda". Doing it again would in fact change nothing — every rule in
 * `lib/publication.ts` is idempotent over an abbreviated name, which is what
 * bought and kept — so the refusal is not a safety
 * measure. It is that a closed-out year is a record the organizers published in
 * the form they published it in, and this page is where it is read, not where
 * it is edited.
 */
export async function getPublicArchive(year: string): Promise<ArchiveEntry | null> {
  return getArchive(year);
}
