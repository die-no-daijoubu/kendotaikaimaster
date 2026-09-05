import "server-only";

import { db } from "@/lib/firebase/admin";
import { dojoEntryAllowed, selfRegistrationAllowed } from "@/lib/dojo-entry";
import { tournamentRef } from "@/lib/config";
import {
  PUBLIC_SURFACES,
  PUBLIC_SURFACE_LABEL,
  SURFACE_REQUIRES,
  publishedSurfaces,
  type PublicSurface,
} from "@/lib/publication";
import type { TournamentSettings } from "@/types";

/**
 * What is actually configured, read from Firestore rather than assumed.
 *
 * The dashboard shows this so the gap between "the app is deployed" and "the
 * tournament is ready to open registration" is visible instead of discovered
 * in February.
 */

export type CheckState = "ok" | "todo" | "blocked";

export interface SetupCheck {
  id: string;
  label: string;
  state: CheckState;
  detail: string;
  /** The screen that clears it. */
  href?: string;
  /**
   * What this step needs to have happened first, by id.
   *
   * The order matters and is not obvious: divisions decide match *rules*, the
   * schedule decides which courts they run on, and the draw needs both. Doing
   * them out of order produces work that has to be redone rather than an error
   * — brackets drawn before the grid is settled get thrown away when a division
   * moves court — so the order is stated rather than left to be discovered.
   */
  after?: string[];
}

export interface SetupStatus {
  firestoreReady: boolean;
  checks: SetupCheck[];
}

export async function getSetupStatus(year: string): Promise<SetupStatus> {
  const root = tournamentRef(year);

  try {
    const [settings, pricing, schedule, divisions, dojos, registrations, brackets] =
      await Promise.all([
        root.collection("meta").doc("settings").get(),
        root.collection("meta").doc("pricing").get(),
        root.collection("meta").doc("schedule").get(),
        root.collection("divisions").count().get(),
        root.collection("dojos").count().get(),
        root.collection("registrations").count().get(),
        root.collection("brackets").count().get(),
      ]);

    const divisionCount = divisions.data().count;
    const dojoCount = dojos.data().count;
    const registrationCount = registrations.data().count;
    const bracketCount = brackets.data().count;

    // Read off the settings document already fetched above rather than a second
    // read, and sorted by the pure function so this screen cannot disagree with
    // the two that draw the switches.
    const { live, inert, off } = publishedSurfaces(
      settings.data()?.published as TournamentSettings["published"] | undefined
    );

    /*
     * An event is configured when it has days and venues, not when a document
     * exists. A from-scratch start writes the shell — the year, the numbering,
     * the age bands — with everything else empty, and a row that only asked
     * whether the document was there showed a green tick over it.
     */
    const stored = settings.data() as Partial<TournamentSettings> | undefined;
    const configured = (stored?.days?.length ?? 0) > 0 && (stored?.venues?.length ?? 0) > 0;

    /**
     * How many clubs somebody could actually sign in and act for.
     *
     * A second read of the collection the count above already touched, and it
     * happens **only on an event that lets a club enter people** — everywhere
     * else the answer changes nothing and the count is enough. `select()` asks
     * for the one field it needs rather than whole documents.
     *
     * It exists because of a deadlock that is otherwise completely silent.
     * `applySetup` deletes every sample dojo, and "Other — Not Listed" on the
     * registration form is the only path that creates one automatically — so a
     * from-scratch event set to `dojo` has no clubs, a closed public form, and
     * no way to reach either. Nothing errors. The organizer simply finds that
     * nobody can enter, weeks later.
     */
    const needsReps = dojoEntryAllowed(stored?.registrationMode);
    let dojosWithContact = 0;
    if (needsReps && dojoCount > 0) {
      const withContacts = await root.collection("dojos").select("contacts").get();
      dojosWithContact = withContacts.docs.filter((d) =>
        ((d.data().contacts ?? []) as { email?: string }[]).some((c) => c.email?.trim())
      ).length;
    }

    return {
      firestoreReady: true,
      checks: [
        {
          id: "settings",
          label: "Event settings",
          href: "/admin/config",
          /*
           * Content, not existence. This was `settings.exists`, so a document
           * holding empty arrays counted as configured and the row showed a
           * green tick over an event with no days and no venues — which is
           * exactly the state a from-scratch start now begins in.
           */
          state: configured ? "ok" : "todo",
          detail: configured
            ? "Dates, venues and registration windows are configured."
            : "Event days, venues and the registration windows have not been set.",
        },
        {
          id: "pricing",
          label: "Prices and meals",
          href: "/admin/pricing",
          after: ["settings"],
          state: pricing.exists ? "ok" : "todo",
          detail: pricing.exists
            ? "Price list and fee-waiver rule are configured."
            : "No price list yet — the cart cannot be totalled without one.",
        },
        {
          id: "divisions",
          label: "Divisions",
          href: "/admin/divisions",
          after: ["settings"],
          state: divisionCount > 0 ? "ok" : "todo",
          detail:
            divisionCount > 0
              ? `${divisionCount} division${divisionCount === 1 ? "" : "s"} configured.`
              : "No divisions yet. Registration cannot ask what someone is entering.",
        },
        {
          id: "dojos",
          label: "Dojos",
          href: "/admin/dojos",
          /*
           * Two different questions, and which one this row asks depends on
           * `registrationMode`. On a self-registration event a dojo is a
           * dropdown option, so having any is enough. Once a club may enter
           * its own members, a dojo with no contact is a club nobody can act
           * for — and if that is *every* club, the event has no way in at all.
           */
          state: dojoCount === 0 ? "todo" : needsReps && dojosWithContact === 0 ? "blocked" : "ok",
          detail:
            dojoCount === 0
              ? "No dojos yet. The registration form's first question has no options."
              : !needsReps
                ? `${dojoCount} dojo${dojoCount === 1 ? "" : "s"} on file.`
                : dojosWithContact === 0
                  ? `${dojoCount} dojo${dojoCount === 1 ? "" : "s"} on file, and not one has a contact email. ` +
                    "This event lets clubs enter their own members, so nobody can: a representative is " +
                    "someone whose verified address is on their club's contact list. Add one here." +
                    (selfRegistrationAllowed(stored?.registrationMode)
                      ? ""
                      : " The public form is closed as well, so there is currently no way to enter at all.")
                  : `${dojoCount} dojo${dojoCount === 1 ? "" : "s"} on file, ${dojosWithContact} with a contact who can enter members.`,
        },
        {
          id: "registrations",
          label: "Registrations",
          href: "/admin/registrations",
          after: ["divisions", "pricing", "dojos"],
          state: registrationCount > 0 ? "ok" : "todo",
          detail:
            registrationCount > 0
              ? `${registrationCount} registration${registrationCount === 1 ? "" : "s"} received.`
              : "None yet.",
        },
        {
          id: "schedule",
          label: "Running order and courts",
          href: "/admin/schedule",
          after: ["divisions", "registrations"],
          // Not needed until the day, and deliberately not "blocked" before
          // then: a tournament with no grid in July is a tournament, not a
          // problem. What it must not be is a surprise in April.
          state: schedule.exists ? "ok" : "todo",
          detail: schedule.exists
            ? "The day is laid out per court. Which courts a division runs on is set here, and the draw reads it."
            : "No grid yet. It decides which courts each division runs on, so it comes before the brackets.",
        },
        {
          id: "brackets",
          label: "Brackets",
          href: "/admin/brackets",
          after: ["schedule"],
          state: bracketCount > 0 ? "ok" : "todo",
          detail:
            bracketCount > 0
              ? `${bracketCount} division${bracketCount === 1 ? "" : "s"} drawn.`
              : "Nothing drawn yet. Settle the grid first — moving a division to another court after its draw means drawing it again.",
        },
        {
          id: "published",
          label: "Public pages",
          href: "/admin/settings",
          after: ["settings"],
          /*
           * The step that was missing, and the one nobody discovers on their own.
           *
           * Every other check clears itself by putting data somewhere. This one
           * clears by throwing six switches that default to off, on a screen
           * nothing else in this list points at — so a fresh deployment has a
           * fully configured tournament, a drawn set of brackets, and a public
           * site showing none of it, with nothing anywhere saying why. It reads
           * as the app being broken rather than as a step not taken.
           *
           * Deliberately **not** `blocked` when nothing is on, and never
           * ordered after `brackets`. Publishing is not the end of setup: the
           * participants list goes up while registration is still open, and the
           * results table goes up on the last afternoon. It is `after:
           * ["settings"]` because the switches live on the settings document
           * and there is nothing to throw before it exists.
           */
          state: live.length > 0 ? "ok" : "todo",
          detail: publishedDetail(live, inert, off),
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // The most likely cause by far, and the one worth naming explicitly.
    const notProvisioned = /has not been used|SERVICE_DISABLED|NOT_FOUND|5 NOT_FOUND/i.test(message);

    return {
      firestoreReady: false,
      checks: [
        {
          id: "firestore",
          label: "Firestore database",
          state: "blocked",
          detail: notProvisioned
            ? "No Firestore database exists in this project yet. Create one in the Firebase console " +
              "(Firestore Database → Create database → South Carolina us-east1 → production mode). " +
              "The location is permanent."
            : `Firestore is unreachable: ${message}`,
        },
      ],
    };
  }
}

/**
 * What the Public pages row says, in the order somebody needs to hear it.
 *
 * Three sentences at most, and the **inert** one is never dropped when there is
 * something else to say: a switch that is on and publishing nothing is the
 * state an organizer will otherwise spend an afternoon on, because the settings
 * screen shows it ticked and the public site shows no page.
 */
function publishedDetail(
  live: PublicSurface[],
  inert: PublicSurface[],
  off: PublicSurface[]
): string {
  const names = (surfaces: PublicSurface[]) =>
    surfaces.map((s) => PUBLIC_SURFACE_LABEL[s]).join(", ");

  const parts: string[] = [];

  if (!live.length) {
    parts.push(
      "Nothing is public yet. The site shows the event details and nothing else — " +
        "switch each page on here once it is ready to be seen."
    );
  } else if (off.length || inert.length) {
    parts.push(`${live.length} of ${PUBLIC_SURFACES.length} public pages are on: ${names(live)}.`);
  } else {
    parts.push("All six public pages are on.");
  }

  for (const surface of inert) {
    const needs = SURFACE_REQUIRES[surface];
    parts.push(
      `${PUBLIC_SURFACE_LABEL[surface]} is switched on but shows nothing until ` +
        `${PUBLIC_SURFACE_LABEL[needs!]} is on as well.`
    );
  }

  if (live.length && off.length) parts.push(`Still off: ${names(off)}.`);

  return parts.join(" ");
}

/** Ping Firestore without caring what is in it. */
export async function firestoreReachable(): Promise<boolean> {
  try {
    await db().collection("settings").doc("global").get();
    return true;
  } catch {
    return false;
  }
}
