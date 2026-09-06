/**
 * Running the day: check-in, doors, officials, results, mail and the audit log.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { ActorKind } from "./identity";
import type { CourtId, DateString, IsoTimestamp } from "./primitives";
import type { Rank } from "./ranks";

/**
 * Whether this door takes one person at a time or one club at a time.
 *
 * A property of the **checkpoint**, not of the app, and one event used both on the
 * same weekend: Friday, Saturday and all three dinners were individual;
 * the Sunday tournament and both lunches were by dojo. Which is which is
 * configuration — see `defaultCheckpointMode` in `lib/check-in.ts` for the
 * rule a year starts from and why it reproduces a printed sheet without naming
 * a single stored id.
 */
export type CheckInMode = "individual" | "dojo";

/**
 * Something handed out at the door.
 *
 * Check-in is a distribution point, not a turnstile: a `FRIDAY` and
 * `SATURDAY` tabs carry a per-person `Need Tenugui`, and `SUNDAY`'s free-text
 * column reads *"add 1 tenugui, remove 1 program"*. Configured per year because
 * what is in the bag changes — a program, a tenugui, a name badge.
 *
 * Whether the tenugui is *asked for at registration* or decided at the door is
 * It is still with the organizers. Nothing here depends on the
 * answer: a handout is issued and counted at the door either way, and if it
 * later becomes a registration field the expected number joins the row beside
 * the issued one without the record changing shape.
 */
export interface CheckInHandout {
  id: string;
  label: string;
  order: number;
}

/** The organizer's settings for one derived checkpoint. */
export interface CheckInCheckpointConfig {
  /** `day:<dayId>` or `meal:<priceItemId>` — see `lib/check-in.ts`. */
  id: string;
  mode: CheckInMode;
  /** Off means this door is not run at all this year. */
  enabled: boolean;
  /** Which handouts are given out here. */
  handoutIds: string[];
}

/**
 * `tournaments/{year}/meta/checkIn`.
 *
 * Its own document rather than a block on `TournamentSettings`, for the reason
 * `Division.offline` had to be carried forward by hand: the settings form
 * writes the whole shape it knows about, and a field it has never heard of
 * survives only as long as somebody remembers to copy it.
 */
export interface CheckInConfig {
  year: string;
  handouts: CheckInHandout[];
  /** Only checkpoints an organizer has touched. Everything else takes its default. */
  checkpoints: CheckInCheckpointConfig[];
  updatedAt: IsoTimestamp;
}

export type CheckInAction = "in" | "undo";

/** How many of one handout went out with one record. */
export interface CheckInHandoutIssue {
  id: string;
  quantity: number;
}

/**
 * One thing that happened at one door, at one moment.
 *
 * **Append-only, like the financial records.** A check-in is a fact about a
 * person at a time — "Dakota Quimby was here at 07:52, ticked by the Saturday
 * front desk" — and an undo is a *new record saying so*, never a deletion. The
 * current state is folded out of the records by `foldCheckIns`; nothing stores
 * a boolean anywhere, which is what makes two volunteers ticking the same name
 * on two phones a duplicate rather than a conflict.
 *
 * `id` is supplied by the client — one id per press of the button. That is
 * what makes a retry over bad venue wifi idempotent: the write is a `create()`
 * on a known id, and "already exists" is success, not a second tick. A fresh
 * press is a fresh id, so genuine repeats still record.
 *
 * **A field is only carried on the record that sets it.** Omitted means "not
 * touched, keep what the log already says"; an empty string means "cleared".
 * Otherwise ticking somebody off would blank the note a volunteer typed an
 * hour earlier, which is the one column a printed sheet uses most.
 */
export interface CheckInRecord {
  id: string;
  year: string;
  checkpointId: string;
  action: CheckInAction;
  /** Individual mode: whose. Absent at a by-dojo checkpoint. */
  registrationId?: string;
  /** Always present — it is how a record is found and counted. */
  dojoId: string;
  handouts?: CheckInHandoutIssue[];
  /** By-dojo mode: how many actually turned up, which is rarely the number that registered. */
  arrivedCount?: number;
  /** By-dojo mode: free text. *"remove 2"*, *"add 1 tenugui, remove 1 program"*. */
  fixesNeeded?: string;
  /** By-dojo mode: whoever actually came to collect. Not the dojo's contact on file. */
  pointPerson?: string;
  /** An organizer's email, or `door:<pass label>`. */
  by: string;
  byKind: ActorKind;
  at: IsoTimestamp;
}

/**
 * A shift pass for the door, issued by an organizer and held on a phone.
 *
 * The same shape as the dojo roster token and for the same reason: the people
 * who work a door are recruited on the morning, use their own phones, and are
 * not organizers. `StaffRole.staff` would also open the match board, the score
 * screens and the results; `viewer` still needs a Google account. So the link
 * *is* the credential, only its hash is stored, and it expires.
 *
 * `checkpointIds` is what it opens — usually a day's door and that day's meals,
 * not the whole weekend. Empty means every enabled checkpoint, which is the
 * right pass for the organizer running the desk.
 */
export interface DoorPass {
  id: string;
  year: string;
  /** Named after the shift, because it is what shows against every tick: "Saturday front desk". */
  label: string;
  checkpointIds: string[];
  /** SHA-256 of the token. The token exists only in the link. */
  tokenHash: string;
  /** Short by design — a pass is for a shift, not for a season. */
  expiresAt: IsoTimestamp;
  issuedAt: IsoTimestamp;
  issuedBy: string;
  revokedAt?: IsoTimestamp;
  revokedBy?: string;
}

/** Door volunteers are not Firebase-authed. Their session comes from a signed cookie. */
export interface DoorSession {
  passId: string;
  year: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shinpan and officials
// ─────────────────────────────────────────────────────────────────────────────

export type ShinpanRole = "shinpan-cho" | "shinpan-shunin" | "shinpan";

/**
 * A referee.
 *
 * **`id` is the registration id.** Shinpan are derived from the registrations
 * at or above `TournamentSettings.shinpanMinRankValue`, so the identity fields
 * below — name, rank, dojo — are read from the registration on every load and
 * are never stored. What *is* stored, in `shinpan/{registrationId}`, is only
 * the part an organizer decides: court, role, availability, order, and whether
 * they have been taken off the list.
 *
 * That split is the whole point. A referee is a registrant with meals and a
 * seat, managed on the registrations screen like anybody else; the shinpan
 * screen is for assigning courts, not for re-typing people.
 */
export interface Shinpan {
  /** The registration this referee is. */
  id: string;
  year: string;
  firstName: string;
  lastName: string;
  rank: Rank;
  /**
   * Set when somebody at or above the rank bar is not refereeing after all —
   * they are injured, competing all day, or simply have not agreed to it.
   * Recorded rather than deleted, because the bar would put them straight back
   * on the list at the next page load.
   */
  excluded?: boolean;
  /** Used to keep a shinpan off a court where their own dojo is competing. */
  dojoAffiliation?: string;
  court?: CourtId;
  role: ShinpanRole;
  availableDayIds: string[];
  order: number;
}

export type OfficialGroup =
  | "guest-sensei"
  | "leadership"
  | "committee"
  | "organizers"
  | "court-managers"
  | "media"
  | "consulate";

export interface Official {
  id: string;
  year: string;
  /**
   * The printed name, and the only field every reader uses.
   *
   * `firstName`/`lastName` are captured where the app has a reason to know the
   * parts — guest sensei, who are the one group sorted and addressed by
   * surname — and `name` is composed from them on save. Everyone else is a
   * single field, because a media credit is often a company and a consulate
   * line is a title rather than a person.
   */
  name: string;
  firstName?: string;
  lastName?: string;
  /** "President", "Court Manager", "Consul General". */
  role: string;
  /** "Kyoshi 7-Dan", or an affiliation. */
  detail?: string;
  court?: CourtId;
  group: OfficialGroup;
  order: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cross-year identity
//
// Admin record-keeping only. It never prefills a registration form, and it
// never drives a "who hasn't registered yet" list for dojo reps.
// ─────────────────────────────────────────────────────────────────────────────

export interface Person {
  id: string;
  fullName: string;
  /** Accent- and punctuation-stripped, lowercased. For matching only. */
  nameKey: string;
  emails: string[];
  dojoHistory: { year: string; dojoId: string; dojoAbbrev: string }[];
  rankHistory: { year: string; rank: Rank }[];
  registrationRefs: { year: string; registrationId: string }[];
  resultRefs: { year: string; divisionName: string; place: ResultPlace }[];
  /** Tombstone for a duplicate that was merged away. */
  mergedInto?: string;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Results and archive
//
// The shape a results sheet already has: one row per division with
// 1st, 2nd and *two* 3rd places, plus tournament-level special awards.
// ─────────────────────────────────────────────────────────────────────────────

export type ResultPlace = "first" | "second" | "third";

export interface Placement {
  /** As printed: "K. Oda". Historical rows have nothing more than this. */
  name: string;
  dojoAbbrev: string;
  registrationId?: string;
  teamId?: string;
  /** Reserved, never written — see `Registration.personId` for why it is here. */
  personId?: string;
}

export interface DivisionResult {
  divisionName: string;
  /** Absent for imported historical years, which predate this app. */
  divisionId?: string;
  first?: Placement;
  second?: Placement;
  /** Kendo awards two thirds. */
  third: Placement[];
  note?: string;
}

export interface SpecialAward {
  /** "Youth Fighting Spirit". */
  title: string;
  recipients: Placement[];
}

export interface ArchiveEntry {
  year: string;
  tournamentNumber?: number;
  seminarNumber?: number;
  startDate?: DateString;
  endDate?: DateString;
  venueName?: string;
  divisionResults: DivisionResult[];
  specialAwards: SpecialAward[];
  participantCount?: number;
  dojoCount?: number;
  /** True for years imported from spreadsheets rather than run in-app. */
  imported: boolean;
  note?: string;
  publishedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Logs
// ─────────────────────────────────────────────────────────────────────────────

export type MailFlow =
  | "registration-confirmation"
  | "registration-edited"
  // Cancelled and dropped are separate flows although they send one template,
  // because "did she ever get told we cancelled her?" is a question asked of
  // `mailLog` by flow, and the answer must not be mixed in with edits.
  | "registration-cancelled"
  | "registration-withdrawn"
  | "registration-reinstated"
  | "invoice"
  | "payment-receipt"
  | "refund-recorded"
  | "dojo-roster-link"
  // Told to the organizers when a dojo contact grants a co-lead roster access.
  | "dojo-contact-added"
  | "deadline-reminder"
  | "division-changed"
  | "admin-digest"
  | "registrant-sign-in"
  // A dojo rep reported something wrong with one of their entries. Told to the
  // organizers, because it is the one thing a rep can ask of them from the
  // portal, and before this it reached nobody.
  | "dojo-flag-raised"
  // A dojo rep entered somebody, and on an event whose `dojoEntryWaiver` is
  // "electronic" that person still has to sign for themselves. Sent to them,
  // never to the rep: a signature nobody asked the signer for is not one.
  | "waiver-requested";

export interface MailLogEntry {
  id: string;
  to: string;
  bcc?: string;
  subject: string;
  flow: MailFlow;
  status: "sent" | "error" | "paused";
  error?: string;
  relatedDoc?: string;
  createdAt: IsoTimestamp;
  /**
   * What would have been sent — **only ever set on a `paused` entry.**
   *
   * Ordinary mail logs its subject and not its body: a permanent record of
   * every message the app has ever sent to 200 people is a liability nobody
   * asked for. A paused entry is the deliberate exception, and it exists
   * because two flows are *delivered* by email rather than merely announced by
   * it — the registrant's sign-in link and the dojo rep's. Pausing mail without
   * keeping the body would silently make `/register/manage` and `/dojo`
   * untestable, which is the opposite of what pausing is for.
   *
   * It is temporary by construction: nothing writes this while mail is live.
   */
  body?: { html: string; text: string };
}

/** Append-only. Never deleted. */
export interface AuditLogEntry {
  id: string;
  actor: string;
  actorKind: ActorKind;
  action: string;
  target: string;
  /** Field-level before/after, for the diff shown in edit-notification emails. */
  changes?: { field: string; from: unknown; to: unknown }[];
  note?: string;
  createdAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Global settings (root collection — survives a year being wiped)
// ─────────────────────────────────────────────────────────────────────────────

export interface GlobalSettings {
  /**
   * The year of the current event. Still here, and still the answer to "when".
   *
   * `currentEventId` says *where* the documents are; this says *when* the event
   * is, which is what the age cutoff, the archive order and the flyer need. A
   * club running two events in one year has two ids and one year.
   */
  currentYear: string;
  /**
   * Which event is current — the document id under `tournaments/`.
   *
   * Optional, because a project written before events had ids has none, and
   * `getLiveEventId()` falls back to `currentYear`. It resolves to the same
   * documents either way, which is what makes this a rename rather than a
   * migration.
   *
   * **It may only ever name a real event.** This single value is what every
   * anonymous request resolves, and that is the whole of the public boundary —
   * the same rule `lib/rehearsal.ts` states about the rehearsal year.
   */
  currentEventId?: string;
  updatedAt: IsoTimestamp;
  /**
   * Mail is held rather than sent, for testing.
   *
   * **In Firestore rather than an environment variable**, and that is the whole
   * design decision. An env var lives in `apphosting.yaml`, so turning mail off
   * and on again is two deploys — and a deploy is exactly the thing somebody
   * skips when they are in a hurry, which is how a test pass ends up mailing
   * 200 real people. Here it is one write, it takes effect on the next request
   * in every running instance, and the app can *show* that it is paused.
   *
   * Present means paused. `by` and `note` are recorded because the question
   * asked three weeks later is never "is mail off" but "who turned it off and
   * what were they doing".
   *
   * `except` names the flows that go out anyway. It exists because the held
   * body is enough to prove a link *works* and cannot prove Resend *delivers*
   * it — the from-domain, the spam placement, the thing that is only true in
   * somebody's real inbox. Letting one flow through is the narrowest way to
   * answer that, and it is deliberately a list of flows rather than a second
   * boolean so the blast radius is written down in the document instead of
   * living in whoever threw the switch.
   *
   * Absent or empty means everything is held. `heldByPause()` in
   * `lib/mail-policy.ts` is the only reader — see the note there for why the
   * decision is not made inline in `sendMail`.
   */
  mailPaused?: {
    at: IsoTimestamp;
    by: string;
    note?: string;
    except?: MailFlow[];
    /**
     * Narrow every flow in `except` to a single year — the rehearsal, in
     * practice.
     *
     * **Absent means the exception is not narrowed**, which is what every
     * pause written before this field meant and still means. Set, it is the
     * difference between "registration confirmations send" and
     * "registration confirmations send *for the rehearsal*" — the second
     * being bounded by construction, since a rehearsal year holds only the
     * people an organizer typed into it. `heldByPause` is the one reader.
     */
    exceptYear?: string;
  };
}
