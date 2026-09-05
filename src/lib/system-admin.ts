import "server-only";

import { recordAudit } from "@/lib/audit";
import {
  clearTournamentYearCache,
  getLiveTournamentYear,
  getTournamentYear,
  tournamentRef,
} from "@/lib/config";
import { db } from "@/lib/firebase/admin";
import { isRehearsalYear, REHEARSAL_YEAR } from "@/lib/rehearsal";
import { isEventId } from "@/lib/events";
import { requireAdmin, requireGlobalAdmin } from "@/lib/roles";
import { getResults } from "@/lib/results-admin";
import {
  activeYearSchema,
  archiveYearSchema,
  createYearSchema,
  problems,
  publishToggleSchema,
} from "@/lib/schemas";
import { getSettings } from "@/lib/tournament";
import type { ArchiveEntry, TournamentSettings } from "@/types";

/**
 * The year itself: which one the app is on, how a new one is made, and how an
 * old one is closed out.
 *
 * The riskiest screen in the app, and the reason every action here is explicit
 * and separately confirmed. Switching the active year repoints every read and
 * every write in the organizer app at a different tree — an organizer who does
 * it by accident spends an afternoon editing last year's prices and cannot
 * tell, because the screens look identical.
 */

export type MutationResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; problems: string[] };

const fail = (...messages: string[]): MutationResult<never> => ({ ok: false, problems: messages });

/**
 * Copy a Firestore document without certain fields.
 *
 * Deleting keys rather than setting them to `undefined`: the Admin SDK is
 * configured with `ignoreUndefinedProperties`, but that is the net, not the
 * plan — and a field that survives a copy because somebody turned the net off
 * would be a credential leaking into a new year.
 */
function omit(
  data: Record<string, unknown>,
  fields: readonly string[]
): Record<string, unknown> {
  const drop = new Set(fields);
  return Object.fromEntries(Object.entries(data).filter(([key]) => !drop.has(key)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Years
// ─────────────────────────────────────────────────────────────────────────────

export interface YearSummary {
  year: string;
  isActive: boolean;
  phase?: TournamentSettings["phase"];
  tournamentNumber?: number;
  divisionCount: number;
  registrationCount: number;
  archived: boolean;
  /**
   * The standing archive was transcribed from a spreadsheet rather than
   * recorded in this app — so closing the year out keeps it rather than
   * writing over it. See `archiveYear`.
   */
  archiveImported?: boolean;
}

/**
 * Every `tournaments/{year}` that exists, newest first.
 *
 * Both callers want the same answer — the year switcher and the dojo portal's
 * past-years table are each asking "which events exist" — so the question is
 * answered once here rather than at each screen.
 */
export async function listYears(): Promise<YearSummary[]> {
  // The *live* year. Inside a rehearsal `getTournamentYear()` answers 2099, and
  // this is the one screen where the chrome must not lie: it is where a year is
  // switched, and an active marker on the rehearsal would invite exactly that.
  const active = await getLiveTournamentYear();

  try {
    const snap = await db().collection("tournaments").get();
    const years = await Promise.all(
      snap.docs
        .map(async (doc) => {
          const root = doc.ref;
          const [settings, divisions, registrations, archive] = await Promise.all([
            root.collection("meta").doc("settings").get(),
            root.collection("divisions").count().get(),
            root.collection("registrations").count().get(),
            root.collection("meta").doc("archive").get(),
          ]);
          const data = settings.data() as TournamentSettings | undefined;

          return {
            year: doc.id,
            isActive: doc.id === active,
            ...(data?.phase ? { phase: data.phase } : {}),
            ...(data?.tournamentNumber ? { tournamentNumber: data.tournamentNumber } : {}),
            divisionCount: divisions.data().count,
            registrationCount: registrations.data().count,
            archived: archive.exists,
            ...(archive.data()?.imported ? { archiveImported: true } : {}),
          } satisfies YearSummary;
        })
    );

    return years.sort((a, b) => b.year.localeCompare(a.year));
  } catch {
    return [];
  }
}

/**
 * Point the app at a different year.
 *
 * Refuses a year that does not exist. Typing "2027" into a box and having the
 * whole app go blank — every screen correctly reporting that nothing is
 * configured — is indistinguishable from an outage, and the way back is not
 * obvious when the settings screen is itself reading the empty year.
 */
export async function setActiveYear(input: unknown): Promise<MutationResult> {
  // `settings/global` is outside every event, so the guard is drawn around the
  // document rather than around a role — see `requireGlobalAdmin`.
  const guard = await requireGlobalAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = activeYearSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const { year } = parsed.data;

  /**
   * **The one rule the whole rehearsal design rests on.**
   *
   * `settings/global.currentYear` is what every anonymous request reads. A
   * rehearsal year is reached through a cookie that resolves to nothing for
   * anybody who is not staff — but making it *active* would put it in front of
   * the public with no cookie required at all. One refusal, here, is the whole
   * boundary. See `lib/rehearsal.ts` and `verify:rehearsal`.
   */
  /*
   * A malformed id can never be made active.
   *
   * This one value is what every anonymous request resolves, so anything that
   * is not a legal event id must be refused before it reaches the public site
   * rather than after.
   */
  if (!isEventId(year)) {
    return fail(
      "That is not a valid event id.",
      "The active event is what every anonymous visitor resolves, so it has to name a real one."
    );
  }

  if (isRehearsalYear(year)) {
    return fail(
      `${REHEARSAL_YEAR} is the rehearsal year and can never be made active.`,
      "It exists so registration can be tested without the public seeing it. Making it active would point the public site at it.",
      "Enter it from the rehearsal panel on this page instead — that is a preview, and only for you."
    );
  }

  // The *live* year, deliberately: inside a rehearsal `getTournamentYear()`
  // answers 2099, and "switched from 2099 to 2026" would be a false record of
  // what actually moved.
  const previous = await getLiveTournamentYear();
  if (year === previous) return { ok: true, value: undefined };

  try {
    const exists = await tournamentRef(year).collection("meta").doc("settings").get();
    if (!exists.exists) {
      return fail(
        `${year} has not been set up yet.`,
        "Create it below first — switching to an empty year makes every screen look broken."
      );
    }

    await db()
      .collection("settings")
      .doc("global")
      .set({ currentYear: year, updatedAt: new Date().toISOString() }, { merge: true });

    clearTournamentYearCache();
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  // Logged under the year being switched *to*, so the first entry in a new
  // year's log says where it came from.
  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "year.activated",
    target: "settings/global",
    note: `Switched from ${previous} to ${year}.`,
  });

  return { ok: true, value: undefined };
}

/**
 * Start a new year from an existing one.
 *
 * Copies the *shape* — divisions, dojos, prices, event settings — and nothing
 * that happened: no registrations, teams, brackets, matches, results or audit
 * entries. That split is the whole point. A tournament's configuration is
 * ninety percent the same every year and is genuinely tedious to retype; its
 * results are the one thing that must never appear under a different year.
 *
 * Dates are shifted by the difference in years, which is a starting point and
 * not an answer — one year runs in March and the next in April. The event
 * screen is where they get fixed, and `phase` is left at `setup` so nothing is
 * open until somebody says so.
 */
export async function createYear(input: unknown): Promise<MutationResult<{ year: string }>> {
  // Creates a tournament root of its own, outside any existing event.
  const guard = await requireGlobalAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = createYearSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const { year, copyFrom, tournamentNumber, seminarNumber } = parsed.data;
  if (copyFrom === year) return fail("A year cannot be copied from itself.");

  /**
   * A rehearsal is a place to make mistakes in, so its configuration is not a
   * source. Copying out of it would launder a price typed to see what would
   * happen into a year somebody registers against.
   *
   * Copying *into* it is the normal case, and is how one is made.
   */
  if (isRehearsalYear(copyFrom)) {
    return fail(
      `${REHEARSAL_YEAR} is the rehearsal year, so it is not a source to copy from.`,
      "Copy from the live year instead. Anything worth keeping out of a rehearsal should be typed into the real year deliberately."
    );
  }

  const target = tournamentRef(year);

  try {
    const existing = await target.collection("meta").doc("settings").get();
    if (existing.exists) return fail(`${year} already exists.`);

    if (!copyFrom) {
      return fail(
        "Choose a year to copy the setup from.",
        "Starting from nothing means retyping sixteen divisions by hand — `npm run seed` is the tool for a genuinely fresh database."
      );
    }

    const sourceSettings = await getSettings(copyFrom);
    if (!sourceSettings) return fail(`${copyFrom} has no settings to copy.`);

    const shift = Number(year) - Number(copyFrom);
    /** `"2025-10-11"` → `"2026-10-11"`. Month and day are kept. */
    const moveYear = (date: string): string => {
      const [y, rest] = [date.slice(0, 4), date.slice(4)];
      return `${String(Number(y) + shift).padStart(4, "0")}${rest}`;
    };

    const source = tournamentRef(copyFrom);
    const [pricing, checkIn, divisions, dojos] = await Promise.all([
      source.collection("meta").doc("pricing").get(),
      source.collection("meta").doc("checkIn").get(),
      source.collection("divisions").get(),
      source.collection("dojos").get(),
    ]);

    const now = new Date().toISOString();
    const batch = db().batch();

    const settings: TournamentSettings = {
      ...sourceSettings,
      year,
      tournamentNumber,
      seminarNumber,
      days: sourceSettings.days.map((day) => ({ ...day, date: moveYear(day.date) })),
      ageCutoffDate: moveYear(sourceSettings.ageCutoffDate),
      registrationWindows: sourceSettings.registrationWindows.map((window) => ({
        ...window,
        opensAt: moveYear(window.opensAt),
        closesAt: moveYear(window.closesAt),
      })),
      // The hotel survives; this year's deal does not. A group rate, its code
      // and its deadline all expired months ago, and carrying them forward is
      // worse than carrying nothing — somebody rings up and quotes a rate the
      // hotel stopped honouring in March.
      hotels: (sourceSettings.hotels ?? []).map((hotel) => ({
        id: hotel.id,
        name: hotel.name,
        address: hotel.address,
        ...(hotel.url ? { url: hotel.url } : {}),
        ...(hotel.note ? { note: hotel.note } : {}),
      })),
      activeDayId: null,
      phase: "setup",
      // Nothing from last year is public in the new one. Carrying these across
      // would publish an empty participants page the moment the year flipped.
      published: {
        participants: false,
        shinpan: false,
        schedule: false,
        brackets: false,
        scores: false,
        results: false,
      },
      createdAt: now,
      updatedAt: now,
    };

    batch.set(target.collection("meta").doc("settings"), settings);

    if (pricing.exists) {
      batch.set(target.collection("meta").doc("pricing"), {
        ...pricing.data(),
        year,
        updatedAt: now,
      });
    }

    /**
     * The doors carry over; nothing that happened at them does.
     *
     * The checkpoint ids are `day:<dayId>` and `meal:<priceItemId>`, and a
     * copied year keeps both sets of ids, so last year's "Sunday is by dojo"
     * and its handout list are still the right answer for this one. The
     * `checkIns` collection is not copied — it is not in this loop at all —
     * for the same reason the registrations are not.
     *
     * Door passes are deliberately absent too. They are per-year credentials
     * with an expiry that has long since passed, exactly like a dojo's roster
     * token below.
     */
    if (checkIn.exists) {
      batch.set(target.collection("meta").doc("checkIn"), {
        ...checkIn.data(),
        year,
        updatedAt: now,
      });
    }

    for (const doc of divisions.docs) {
      // `mergedIntoId` is dropped rather than blanked. Last year's
      // cancellations are not this year's: a division merged away last year
      // starts 2026 as an ordinary division again.
      batch.set(target.collection("divisions").doc(doc.id), {
        ...omit(doc.data(), ["mergedIntoId"]),
        year,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const doc of dojos.docs) {
      // Portal links are per-year credentials. Copying the hash across would
      // hand every rep last year's link to this year's roster — including reps
      // who have since left the club.
      batch.set(target.collection("dojos").doc(doc.id), {
        ...omit(doc.data(), [
          "repTokenHash",
          "repTokenIssuedAt",
          "rosterConfirmedAt",
          "rosterConfirmedBy",
        ]),
        year,
        createdAt: now,
        updatedAt: now,
      });
    }

    /*
     * The root document is the events index.
     *
     * `listEvents()` reads this collection in one go to answer "which event
     * came before this one", so an event whose root lacks `year` is invisible
     * to prior placings, and one lacking `startDate` can only be ordered by
     * year — not enough once a year holds two events. The dates here are the
     * already-shifted ones, so this is the new event's first day, not the
     * source's.
     */
    const startDate = [...settings.days.map((d) => d.date)].sort()[0];
    batch.set(
      target,
      { year, ...(startDate ? { startDate } : {}), createdAt: now },
      { merge: true }
    );

    await batch.commit();
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "year.created",
    target: `tournaments/${year}`,
    note: `Copied the setup from ${copyFrom}. No registrations, teams, brackets or results were copied.`,
  });

  return { ok: true, value: { year } };
}

// ─────────────────────────────────────────────────────────────────────────────
// Publishing
// ─────────────────────────────────────────────────────────────────────────────

export async function savePublishToggles(input: unknown): Promise<MutationResult> {
  /*
   * `requireAdmin`, and deliberately not `requireGlobalAdmin`.
   *
   * Publishing writes `meta/settings` inside one event's tree, so an admin of
   * that event is the right guard. The two functions above are different
   * because what they write is not part of any event.
   */
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = publishToggleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const year = await getTournamentYear();
  const before = await getSettings(year);

  // One control on the screen, two fields on the document. `scoresDetail` is
  // not a switch and must not be stored among the booleans — the reason is on
  // `TournamentSettings["scoresDetail"]` and it is the whole of the setting.
  const { scoresDetail, ...published } = parsed.data;

  try {
    await tournamentRef(year)
      .collection("meta")
      .doc("settings")
      .set({ published, scoresDetail, updatedAt: new Date().toISOString() }, { merge: true });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  const turnedOn = (Object.keys(published) as (keyof typeof published)[]).filter(
    (key) => published[key] && !before?.published?.[key]
  );

  // `teamRostersConfirmed` shares this object but publishes nothing, so it must
  // not be logged as though it had. An audit line saying "Published:
  // teamRostersConfirmed" would be a false record of what the organizer did.
  const pages = turnedOn.filter((key) => key !== "teamRostersConfirmed");
  const confirmedRosters = turnedOn.includes("teamRostersConfirmed");

  /**
   * The detail level is logged only when it *changed*, and only in words.
   *
   * It is the one thing in this block that decides how much of a live match a
   * stranger can read, so "Scores set to full marks" has to be findable in the
   * audit later — but repeating it on every save of an unrelated switch would
   * bury the lines that matter.
   */
  const detailChanged = scoresDetail !== (before?.scoresDetail ?? "results");
  const said = [
    pages.length ? `Published: ${pages.join(", ")}.` : "",
    detailChanged
      ? `Scores detail set to ${scoresDetail === "marks" ? "full marks" : "results only"}.`
      : "",
    confirmedRosters ? "Team rosters confirmed." : "",
  ]
    .filter(Boolean)
    .join(" ");

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "settings.published.update",
    target: "meta/settings",
    note: said || "Publishing changed.",
  });

  return { ok: true, value: undefined };
}

// ─────────────────────────────────────────────────────────────────────────────
// Close-out
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Close a year out into an archive entry.
 *
 * A **snapshot**, written once and then standing on its own. The archive page
 * for a past year must keep working after somebody merges two of its divisions later
 * while tidying up, and it must keep working for the years imported from
 * spreadsheets that predate this app entirely — which is why `ArchiveEntry`
 * carries names rather than ids and why `imported` is on the model.
 *
 * Re-running it refreshes the snapshot. That is deliberate: the usual reason to
 * archive twice is that a placing was wrong the first time.
 *
 * **A year whose archive was imported is closed out around it, not over it.**
 * `meta/archive` is written with `set`, not merged — so for a year transcribed
 * from a results spreadsheet and never scored in this app, closing out would
 * have replaced real placings with whatever the empty `meta/results` produced.
 * In practice it refused first, on the "no results recorded" check, which read
 * as a bug in the close-out rather than as protection: the year plainly *has*
 * results, they are just on the imported entry. Both halves are now stated —
 * an imported archive with nothing of its own to replace it is kept, and the
 * year is marked complete around it. `docs/TRAPS.md` has recorded this trap since
 * 2026-08-13; 2025 is the year it applies to.
 */
export async function archiveYear(input: unknown): Promise<MutationResult<{ year: string }>> {
  // Writes the archive index and may move `settings/global.currentYear`, both
  // outside any one event.
  const guard = await requireGlobalAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = archiveYearSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const { year, note } = parsed.data;

  /**
   * **The rehearsal's only route to the public, closed.**
   *
   * `listArchivedYears()` is the one reader that crosses years on a public page,
   * and it selects on `meta/archive` existing — a document only this function
   * writes. So refusing here is what makes "the public never sees the rehearsal"
   * structural rather than a thing to remember: `/archive` cannot list 2099 and
   * `/archive/2099` cannot resolve, because the document they select on can
   * never come into being.
   *
   * It would also be false. `ArchiveEntry.participantCount` is a raw count of
   * the registrations collection, and a rehearsal's registrations are invented.
   */
  if (isRehearsalYear(year)) {
    return fail(
      `${REHEARSAL_YEAR} is the rehearsal year and is never archived.`,
      "An archive entry is the one thing about a year that the public reads across years, and a rehearsal's participant count is invented. Reset it instead."
    );
  }

  const root = tournamentRef(year);
  let replacedAnImport = false;

  try {
    const settings = await getSettings(year);
    if (!settings) return fail(`${year} has no settings, so there is nothing to archive.`);

    const results = await getResults(year);
    const standing = await getArchive(year);

    if (!results.divisionResults.length) {
      /**
       * Nothing of its own to write. If an **imported** archive is already
       * standing, that is the year's record and closing out means marking the
       * year complete around it — not refusing, and certainly not replacing
       * real placings with an empty snapshot.
       */
      if (standing?.imported) {
        await root
          .collection("meta")
          .doc("settings")
          .set({ phase: "complete", updatedAt: new Date().toISOString() }, { merge: true });

        await recordAudit(year, {
          actor: guard.session.email,
          actorKind: "staff",
          action: "year.archived",
          target: `tournaments/${year}/meta/settings`,
          note:
            note ??
            `${year} closed out. Its imported results were kept — nothing was recorded in the app to replace them.`,
        });

        return { ok: true, value: { year } };
      }

      return fail(
        `${year} has no results recorded.`,
        "Archiving an empty year would publish a blank page under it."
      );
    }

    const [registrations, dojos] = await Promise.all([
      root.collection("registrations").count().get(),
      root.collection("dojos").count().get(),
    ]);

    const dates = settings.days.map((d) => d.date).sort();
    const tournamentDay = settings.days.find((d) => d.kind === "tournament") ?? settings.days.at(-1);
    const venue = settings.venues.find((v) => v.id === tournamentDay?.venueId);

    const entry: ArchiveEntry = {
      year,
      tournamentNumber: settings.tournamentNumber,
      seminarNumber: settings.seminarNumber,
      ...(dates[0] ? { startDate: dates[0] } : {}),
      ...(dates.at(-1) ? { endDate: dates.at(-1)! } : {}),
      ...(venue?.name ? { venueName: venue.name } : {}),
      divisionResults: results.divisionResults,
      specialAwards: results.specialAwards,
      participantCount: registrations.data().count,
      dojoCount: dojos.data().count,
      // Run in this app, not read out of a spreadsheet.
      imported: false,
      ...(note ? { note } : {}),
      publishedAt: new Date().toISOString(),
    };

    replacedAnImport = Boolean(standing?.imported);

    const batch = db().batch();
    batch.set(root.collection("meta").doc("archive"), entry);
    batch.set(
      root.collection("meta").doc("settings"),
      { phase: "complete", updatedAt: new Date().toISOString() },
      { merge: true }
    );
    await batch.commit();
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "year.archived",
    target: `tournaments/${year}/meta/archive`,
    // Replacing a transcription with a re-derivation is a real change to what
    // the archive page says, and it should not be inferable only from a
    // timestamp.
    note:
      note ??
      (replacedAnImport
        ? `${year} closed out. This REPLACED an imported archive with results recorded in the app.`
        : `${year} closed out.`),
  });

  return { ok: true, value: { year } };
}

export async function getArchive(year: string): Promise<ArchiveEntry | null> {
  try {
    const snap = await tournamentRef(year).collection("meta").doc("archive").get();
    return snap.exists ? (snap.data() as ArchiveEntry) : null;
  } catch {
    return null;
  }
}

/**
 * There is deliberately no `deleteYear`.
 *
 * A year holds signed waivers and payment records. Removing it is a
 * data-retention question with a legal answer, not a button on a settings
 * screen — and the one plausible reason to want it, a year created by a typo,
 * is harmless if left alone. Whoever genuinely needs it can use the Firebase
 * console, having thought about it first.
 */
