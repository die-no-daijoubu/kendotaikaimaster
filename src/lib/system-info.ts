import type { StaffRole } from "@/types";

/**
 * Content for `/admin/info`.
 *
 * Kept as data rather than JSX so that adding a collection, a hidden URL or a
 * decision is a two-line edit somebody will actually make. Per
 * By the same principle, this page is built early and updated as part of
 * completing each feature — not written once at the end, when the reasons have
 * already been forgotten.
 *
 * The permissions matrix is not duplicated here: it is rendered from
 * `lib/nav.ts`, so documented access and displayed access are the same array.
 */

export interface CollectionDoc {
  path: string;
  scope: "root" | "year";
  summary: string;
  /** Why it lives where it lives, when that isn't obvious. */
  note?: string;
  minimumRole: StaffRole;
}

export const COLLECTIONS: CollectionDoc[] = [
  {
    path: "users/{email}",
    scope: "root",
    summary: "Organizers who can sign in, and at what role.",
    note: "Root-level so it survives a year being wiped. Keyed by lowercased email, not uid, so someone can be granted access before they ever sign in.",
    minimumRole: "admin",
  },
  {
    path: "registrants/{uid}",
    scope: "root",
    summary: "People who submitted registrations. Separate from users — a registrant is never staff.",
    minimumRole: "admin",
  },
  {
    path: "people/{personId}",
    scope: "root",
    summary: "Cross-year identity: rank history, past dojos, past results.",
    note: "Admin record-keeping only. It never prefills a registration form and never drives a 'who hasn't registered' list.",
    minimumRole: "admin",
  },
  {
    path: "settings/global",
    scope: "root",
    summary: "Which tournament year the app is currently operating on.",
    minimumRole: "viewer",
  },
  {
    path: "archive/{year}",
    scope: "root",
    summary: "Published results and roster snapshot for a finished year.",
    note: "Root-level, so closing one event out cannot delete an earlier one.",
    minimumRole: "viewer",
  },
  {
    path: "mailLog/{id}",
    scope: "root",
    summary: "Every email the app tried to send, with sent/error status.",
    note: "Send failures are logged and swallowed, so a broken mail server never fails a registration. This is the only place those failures are visible.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/audit/{id}",
    scope: "year",
    summary: "Who changed what, when. Append-only and never deleted.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/meta/settings",
    scope: "year",
    summary: "Event days, venues, registration windows, age cutoff, publish flags.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/meta/pricing",
    scope: "year",
    summary: "Price list, meal options and the rank-based fee-waiver rule.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/dojos/{dojoId}",
    scope: "year",
    summary: "Dojo, contacts, and the hash of its roster-portal token.",
    note: "Only the SHA-256 of the token is stored. A Firestore leak cannot grant portal access.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/divisions/{divisionId}",
    scope: "year",
    summary: "Eligibility, shiai rules, bracket format, special rules, merge/cancel status.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/registrations/{id}",
    scope: "year",
    summary:
      "One per participant: details, divisions, meals, waiver, line items, what they are taking part as, and how the entry ended if it did.",
    note: "Contains home addresses, guardians' contact details and signed waivers. The most sensitive collection in the project.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/carts/{id}",
    scope: "year",
    summary: "One per payment. May cover several registrations.",
    note: "Financial records are append-only. An edit that raises the total creates a top-up cart rather than rewriting the original; refund requests and invoice attempts are appended, never replaced.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/audit/{id}",
    scope: "year",
    summary:
      "Every change anybody has made, with field-level before and after. Rendered by /admin/changelog.",
    note: "Append-only, and there is deliberately no code anywhere in the app that deletes from it. An organizer who can erase the record of what they changed has a record worth nothing.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/mailLog/{id}",
    scope: "year",
    summary: "Every email attempted, successful or not, with the reason it failed.",
    note: "How \"she never got the link\" gets answered in March. Written by every send; still not read by any screen.",
    minimumRole: "admin",
  },
  {
    path: "tournaments/{year}/teams/{id}",
    scope: "year",
    summary: "Team membership by division. dojoIds is an array — composite teams are normal.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/brackets/{divisionId}",
    scope: "year",
    summary: "Entrants, seeding, groups and publish state for one division.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/matches/{id}",
    scope: "year",
    summary: "One per shiai: sides, court, sequence, score, admin override.",
    note: "Almost all of them are written once by drawDivision. The exception is a tiebreak match, which an organizer adds on the day to settle a pool dead heat — it is the only match created after a bracket is public, it carries no sourceRef because both sides are named facts rather than derivations, and it is sequenced straight after the last pool match.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/shinpan/{id}",
    scope: "year",
    summary: "Referees, ranks, court assignments and dojo affiliation.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/officials/{id}",
    scope: "year",
    summary: "Guest sensei, committee, court managers and media, as printed in the program.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/courts/{court}",
    scope: "year",
    summary: "What is live on each court right now. Polled by the public boards.",
    minimumRole: "viewer",
  },
  {
    path: "tournaments/{year}/content/{slug}",
    scope: "year",
    summary: "Program prose: history, sensei bios, in memoriam, acknowledgements.",
    minimumRole: "viewer",
  },
];

export interface SpecialUrl {
  path: string;
  label: string;
  access: string;
  note: string;
  minimumRole: StaffRole;
}

export const SPECIAL_URLS: SpecialUrl[] = [
  {
    path: "/dojo/{token}",
    label: "Dojo roster portal",
    access: "Signed token in the URL — no account",
    note: "Deliberately shareable: admins email it to every contact on file and reps forward it to co-leads. Revoked by rotating, which invalidates every outstanding link for that dojo. Scoped to one dojo's data.",
    minimumRole: "admin",
  },
  {
    path: "/print/*",
    label: "Print exports",
    access: "Admin only",
    note: "Letter-size pages for the Canva program. Not public — they list every participant with their dojo.",
    minimumRole: "admin",
  },
  {
    path: "/score/{court}",
    label: "Court scorekeeping",
    access: "Staff and above",
    note: "Unlisted in public navigation but not unauthenticated. Paper remains the source of truth for the 24th.",
    minimumRole: "staff",
  },
  {
    path: "/admin/registrations/new",
    label: "At-the-door entry",
    access: "Admin only",
    note: "Prices against a named registration window rather than today's date, quotes before any money is taken, and records the waiver as the paper it is. Creates an unlisted dojo inline as provisional — fix its three-letter abbreviation on Dojos before the program is printed.",
    minimumRole: "admin",
  },
  {
    path: "/register/manage",
    label: "Edit your registration",
    access: "Registrant email-link sign-in",
    note: "Reached from the link in a confirmation email. Requires a verified email, so nobody can open it by claiming someone else's address.",
    minimumRole: "admin",
  },
  {
    path: "/admin/mail-preview",
    label: "Mail template preview",
    access: "Admin only",
    note: "Renders every implemented mail template with sample data — no send, no network, no Firestore. The same pure functions `npm run verify:mail` asserts against.",
    minimumRole: "admin",
  },
];

export interface MailFlowDoc {
  flow: string;
  implemented: boolean;
  screen: string;
  trigger: string;
  recipient: string;
  note?: string;
}

/**
 * Every member of the `MailFlow` union, and what it takes to trigger one.
 *
 * The question it answers is what sends an email, so nobody sends one by
 * accident while working on a live event.
 *
 * Kept in sync with the `flow:` argument at each `sendMail()` call site by
 * hand — there is no code that derives this list, so a new call site needs a
 * new row here.
 */
export const MAIL_FLOWS: MailFlowDoc[] = [
  {
    flow: "registration-confirmation",
    implemented: true,
    screen: "Public checkout",
    trigger: "A registrant completes payment (or a $0/waived cart).",
    recipient: "The registrant's own email, bcc'd to ADMIN_EMAIL if set.",
  },
  {
    flow: "registration-edited",
    implemented: true,
    screen: "Registrations → a person's desk",
    trigger: "An organizer saves a change to a confirmed registration.",
    recipient: "The registration's email on file (post-edit).",
  },
  {
    flow: "registration-cancelled",
    implemented: true,
    screen: "Registrations → a person's desk → Cancel",
    trigger: "An organizer ends an entry before the final registration window closes (refund owed).",
    recipient: "The registration's email on file.",
  },
  {
    flow: "registration-withdrawn",
    implemented: true,
    screen: "Registrations → a person's desk → Withdraw",
    trigger: "An organizer ends an entry after the final registration window closes (nothing owed).",
    recipient: "The registration's email on file.",
  },
  {
    flow: "registration-reinstated",
    implemented: true,
    screen: "Registrations → a person's desk → Reinstate",
    trigger: "An organizer puts a cancelled or withdrawn entry back.",
    recipient: "The registration's email on file.",
  },
  {
    flow: "invoice",
    implemented: true,
    screen: "Registrations queue, or a person's desk → Send invoice",
    trigger: "An organizer asks to bill an unpaid cart or a top-up created by an edit.",
    recipient: "The registrant's email on the cart.",
  },
  {
    flow: "payment-receipt",
    implemented: false,
    screen: "—",
    trigger: "No code sends this. `registration-confirmation` is what a payment actually triggers.",
    recipient: "—",
  },
  {
    flow: "refund-recorded",
    implemented: true,
    screen: "Registrations → a person's desk → Record refund",
    trigger: "An organizer records a refund they already made by hand in PayPal.",
    recipient: "The registration's email on file.",
  },
  {
    flow: "dojo-roster-link",
    implemented: true,
    screen: "Dojos → a dojo → (re)send roster link",
    trigger: "An organizer sends or resends the roster-portal link, with \"email contacts\" checked.",
    recipient: "Every contact on file for that dojo, one email each.",
  },
  {
    flow: "dojo-contact-added",
    implemented: true,
    screen: "Dojo roster portal (not an admin screen)",
    trigger: "A dojo rep adds a co-lead's access from their own roster page.",
    recipient: "The organizer contact address (settings.contactEmail, falling back to organiser@example.org) — never the dojo.",
    note: "Sent to organizers, about a dojo action. Only fires if a dojo rep actually uses the portal.",
  },
  {
    flow: "deadline-reminder",
    implemented: false,
    screen: "—",
    trigger: "No code sends this and nothing schedules it.",
    recipient: "—",
  },
  {
    flow: "division-changed",
    implemented: false,
    screen: "—",
    trigger:
      "No code sends this. Divisions can be merged, cancelled or rearranged (Divisions page), but no email fires from it yet.",
    recipient: "—",
  },
  {
    flow: "admin-digest",
    implemented: false,
    screen: "—",
    trigger: "No code sends this. `mailSummary()` reads the mail log for the dashboard; it does not send anything.",
    recipient: "—",
  },
  {
    flow: "dojo-flag-raised",
    implemented: true,
    screen: "The dojo roster portal",
    trigger: "A dojo rep reports an issue with one of their own entrants.",
    recipient: "The organizers' contact address. Never the registrant.",
  },
  {
    flow: "registrant-sign-in",
    implemented: true,
    screen: "/register → \"Email me a link\"",
    trigger: "A registrant requests a passwordless sign-in link.",
    recipient: "The address typed into the form.",
  },
  {
    flow: "waiver-requested",
    implemented: true,
    screen: "The dojo roster portal → Enter people",
    trigger:
      "A dojo rep enters members on an event whose dojoEntryWaiver is \"electronic\". One per person entered; nothing is sent on a paper event, where the signature already exists.",
    recipient:
      "The person entered — the guardian's address instead, for a minor. Never the rep: a signature nobody asked the signer for is not one.",
  },
];

export interface Decision {
  title: string;
  body: string;
}

/**
 * Things that look arbitrary until you know why, and that someone will
 * otherwise "fix" back into a bug.
 */
/**
 * What the app does, in the order somebody meets it.
 *
 * Each entry describes a workflow or a rule the app applies, in plain terms and
 * without reference to any particular tournament. It is the answer to "what
 * does this thing do" for somebody who has just opened the organizer app.
 *
 * The reasoning behind individual decisions lives in the source, beside the
 * code that makes them. This is the summary.
 */
export const KEY_FEATURES: Decision[] = [
  {
    title: "Registration",
    body:
      "A competitor picks the days they are attending, one individual division, one team division, and any meals on sale. The server prices the entry, records the waiver with a typed signature, and emails a payment link. Registration windows control what is on sale and when, and each window can carry a per-day late fee.",
  },
  {
    title: "Divisions and eligibility",
    body:
      "A division is defined by an age band, a grade band, a gender, or any combination. The registration form offers the divisions somebody qualifies for. Where an answer is missing or a band overlaps, the division is offered and flagged for an organizer to confirm.",
  },
  {
    title: "Prices",
    body:
      "Day passes, multi-day bundles and meals are set per event. An item can carry a separate youth rate with its own age cutoff. A fee waiver comps entrants at or above a grade, and named guests are comped whatever their grade.",
  },
  {
    title: "Dojo rosters",
    body:
      "A club contact signs in with their email address and sees their club's entrants. They confirm the roster is correct, flag entries that need an organizer, and build their club's teams from spare players.",
  },
  {
    title: "Teams",
    body:
      "Teams are assembled from registered entrants, by an organizer or by a club contact. A tool fills a division in one pass: each club's own full teams first, then short clubs topped up, then the remaining players pooled into mixed teams.",
  },
  {
    title: "Brackets",
    body:
      "Five formats are available: a single knockout, a round-robin matrix, groups feeding a cross-over, double elimination, and small pools feeding a seeded knockout. A large division can be split across courts, with the halves meeting in a cross-court final. The draw separates clubmates and seeds by grade.",
  },
  {
    title: "The schedule",
    body:
      "Each court runs a list of divisions in order. The list carries no clock times: start times are projected from the first match of the day and the length each division is expected to take, and are re-projected from real match times as the day runs. Breaks and a finals row are placed in the order.",
  },
  {
    title: "Scoring",
    body:
      "A court screen records each strike as it is called, with the position for team matches. Bouts resolve to a match result, matches resolve to division standings, and standings resolve to placings. A tie a pool cannot separate is held for an organizer to settle with a tiebreaker match or a stated order.",
  },
  {
    title: "Shinpan",
    body:
      "The referee list is derived from the registrations at or above a configurable grade. Referees are assigned to courts, and the app reports where somebody is scheduled to referee a division they are competing in.",
  },
  {
    title: "Check-in",
    body:
      "A door screen ticks people in per day and per meal sitting. It works on a phone and records who ticked what, so a check-in can be undone.",
  },
  {
    title: "Promotion exam",
    body:
      "An event can run a grading, either on a day of its own or alongside another day. Candidates enter with the grade they hold, when and where it was granted, and the grade they are testing for. Waiting periods and age floors are configured per grade, with a short grace period, and an entry outside them can be accepted by an organizer who is recorded by name.",
  },
  {
    title: "The public pages",
    body:
      "Participants, referees, the schedule, brackets, live scores and results are each published separately. A competitor can search their own name to find their court and their next match. Names are shortened to an initial and a surname.",
  },
  {
    title: "Printing",
    body:
      "Participants by club, referees by court, the schedule, bracket sheets and meal sheets print as plain black-on-white pages sized for letter paper.",
  },
  {
    title: "Roles",
    body:
      "Three roles, each able to do everything the one below it can. A Volunteer reads the dashboard, meal counts and check-in. Staff scores courts. An Admin runs the tournament and manages accounts, the active year and the settings that cannot be undone.",
  },
  {
    title: "A record of every change",
    body:
      "Every change made in the organizer app is recorded with who made it, when, and what changed. Money is stored in whole cents and calendar dates as plain text, so neither can be altered by a rounding or a timezone.",
  },
];
