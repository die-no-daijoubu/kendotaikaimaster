/**
 * Who this deployment is for, and what it calls things.
 *
 * Pure — no React, no Firebase, no DOM — so `npm run verify` can read it and so
 * it is safe to import from anywhere, server or client.
 *
 * **Two different jobs, deliberately in one file.**
 *
 *   - `BRAND` is *this* organiser: the event's name, contact address, logo.
 *     Everything here is a build-time value because it appears in metadata,
 *     print headings and transactional mail, all of which are rendered before
 *     any Firestore read has happened. Where a value is *also* editable at
 *     runtime — `contactEmail` is, through `/admin/config` — the setting wins
 *     and this is only the fallback. Read the setting when you have one.
 *
 *   - `LABELS` is the vocabulary. The data model is kendo's and stays kendo's:
 *     the Firestore collections really are `dojos` and `shinpan`, and renaming
 *     them would mean migrating live tournament data to gain nothing. But no
 *     competitor reads a collection name, and a fencing club running this
 *     should not have to. So every *user-visible* noun comes from here, and a
 *     re-skin is this one object rather than a search-and-replace through five
 *     thousand call sites.
 *
 * The split is the whole point: **`LABELS` may be changed freely, `BRAND` must
 * be, and neither can alter behaviour.** Nothing in this file is ever compared,
 * keyed on, or persisted. If a label starts deciding something, that decision
 * has moved into presentation and belongs back in `lib/` proper.
 */

const env = process.env;

export interface Brand {
  /** Short name. Headings, sidebars, the `%s · <name>` title template. */
  name: string;
  /** Full name. Landing page, page metadata, mail subjects. */
  longName: string;
  /** Who runs it. Shown in the footer and the waiver. */
  organiser: string;
  /**
   * Fallback contact address. `TournamentSettings.contactEmail` overrides this
   * everywhere it is available — prefer the setting.
   */
  contactEmail: string;
  /** Canonical origin, no trailing slash. Used to build links in mail. */
  siteUrl: string;
  /** Logo in `public/`, light mark for dark grounds. Empty string hides it. */
  markLight: string;
  /** Logo in `public/`, dark mark for light grounds. Empty string hides it. */
  markDark: string;
}

export const BRAND: Brand = {
  name: env.NEXT_PUBLIC_EVENT_NAME ?? "Taikai",
  longName: env.NEXT_PUBLIC_EVENT_LONG_NAME ?? "Taikai Kendo Seminar & Tournament",
  organiser: env.NEXT_PUBLIC_ORGANISER_NAME ?? "Taikai Kendo Federation",
  contactEmail: env.NEXT_PUBLIC_CONTACT_EMAIL ?? "organiser@example.org",
  siteUrl: (env.NEXT_PUBLIC_SITE_URL ?? "https://example.org").replace(/\/$/, ""),
  markLight: env.NEXT_PUBLIC_BRAND_MARK_LIGHT ?? "/brand-mark-light.svg",
  markDark: env.NEXT_PUBLIC_BRAND_MARK_DARK ?? "/brand-mark-dark.svg",
};

/**
 * Every user-visible noun that is kendo-specific.
 *
 * Singular and plural are both spelled out rather than derived: "dojos" is not
 * "dojo" + "s" in every language a re-skinner might want, and a club calling
 * these "academies" should not have to think about English pluralisation to get
 * a correct heading.
 *
 * Capitalised forms are here for the same reason — a heading is not
 * `capitalize()` of a label once someone sets `club` to `"salle d'armes"`.
 */
export interface Labels {
  /** The organisation a competitor belongs to. Kendo: dojo. Fencing: club. */
  dojo: string;
  dojos: string;
  Dojo: string;
  Dojos: string;
  /** A match official. Kendo: shinpan. Most sports: referee or judge. */
  shinpan: string;
  Shinpan: string;
  /** A teacher, used for the seminar and the head-table seating. */
  sensei: string;
  Sensei: string;
  /** The mat or ring a match is fought on. Kendo: court (shiaijo). */
  court: string;
  courts: string;
  Court: string;
  Courts: string;
  /** A competitive category — by age, grade or weight. */
  division: string;
  divisions: string;
  Division: string;
  Divisions: string;
  /** The teaching day(s) that precede the tournament. */
  seminar: string;
  Seminar: string;
  /** The promotion examination. Kendo: shinsa. Most sports: grading, testing. */
  shinsa: string;
  Shinsa: string;
  /** A competitor's grade. Kendo: dan/kyu rank. */
  rank: string;
  Rank: string;
  /** The certificate a grade is awarded on. Kendo: menjo. */
  menjo: string;
  /**
   * The membership number the governing body issues.
   *
   * Kendo in the United States: an AUSKF ID. A deployment under another
   * federation renames it here and nothing else changes — the stored field is
   * `federationId` either way, and nothing compares on this string.
   */
  federationId: string;
}

export const LABELS: Labels = {
  dojo: "dojo",
  dojos: "dojos",
  Dojo: "Dojo",
  Dojos: "Dojos",
  shinpan: "shinpan",
  Shinpan: "Shinpan",
  sensei: "sensei",
  Sensei: "Sensei",
  court: "court",
  courts: "courts",
  Court: "Court",
  Courts: "Courts",
  division: "division",
  divisions: "divisions",
  Division: "Division",
  Divisions: "Divisions",
  seminar: "seminar",
  Seminar: "Seminar",
  shinsa: "shinsa",
  Shinsa: "Shinsa",
  rank: "rank",
  Rank: "Rank",
  menjo: "menjo",
  federationId: "AUSKF ID",
};
