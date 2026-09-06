/**
 * The event itself: days, venues, hours, registration windows and the settings document.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { Cents, CourtId, DateString, IsoTimestamp } from "./primitives";
import type { RankValue } from "./ranks";
import type { ShinsaRules } from "./shinsa";

export type Gender = "man" | "woman" | "nonbinary" | "prefer-not-to-say" | "other";

/** What a division accepts. `open` means any gender. */
export type DivisionGender = "M" | "W" | "open";

/**
 * How age is asked.
 *
 * Not a plain number, because a paper form does not ask for one. Youth give an
 * exact age (their division depends on it: 13 and 15 are different divisions),
 * while adults picked a band — "18–45", "45+", "50+" — because the only thing
 * an adult's age decides is whether the senior divisions are open to them.
 *
 * Asking 200 adults for an exact age to answer a question with three possible
 * outcomes is friction for nothing, so this reproduces the real shape and
 * makes it configurable.
 */
export interface AgeOption {
  id: string;
  /** "18–45 years old", "13", "9 years and under" */
  label: string;
  minYears: number;
  /** Absent means open-ended: "50+ years old". */
  maxYears?: number;
  order: number;
}

/** A participant's answer, resolved to the range it represents. */
export interface AgeAnswer {
  optionId: string;
  label: string;
  minYears: number;
  maxYears?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Event shape (config, per year)
// ─────────────────────────────────────────────────────────────────────────────

export interface Venue {
  id: string;
  name: string;
  address: string;
}

/**
 * A hotel with a negotiated rate.
 *
 * Half of these fields expire. A group rate, its booking code and the date it
 * runs out are all *this year's* deal — copying a year carries the hotel and
 * drops those three, for the same reason it drops the results: a rate that
 * lapsed in March is worse than no rate at all, because somebody will ring up
 * and quote it.
 *
 * `rate` is free text rather than cents. Hotels quote in their own way —
 * "$149 + tax", "from $129", "10% off the flexible rate" — and a number would
 * force whoever types it to pick one of those and be wrong.
 */
export interface Hotel {
  id: string;
  name: string;
  address: string;
  /** The booking page, ideally one that has the group code baked in. */
  url?: string;
  /** "$149/night + tax". */
  rate?: string;
  /** The code a guest gives when booking. */
  rateCode?: string;
  /** Last day the group rate can be used. */
  bookByDate?: DateString;
  note?: string;
}

export interface EventDay {
  id: string;
  label: string;
  date: DateString;
  /**
   * What happens on this day: training, competition, or the promotion exam.
   *
   * Three values, because a weekend is often three things. `"shinsa"` is a day
   * the exam has to itself — it sells a day pass of its own, it runs no
   * brackets, and nobody is "entering" it in the sense Sunday's entry fee
   * means. A shinsa that runs *alongside* another day is `hasShinsa` below and
   * is not this: the distinction decides whether there is a day to sell.
   */
  kind: "seminar" | "tournament" | "shinsa";
  /**
   * A promotion exam runs alongside whatever else this day is.
   *
   * Several real events do it — a grading run alongside the
   * same day as the divisions — and forcing a two-hour exam into a day of its
   * own would misdescribe the weekend and sell a day pass nobody attends.
   *
   * Absent means no. It is deliberately independent of `kind`: a
   * `kind: "shinsa"` day has the exam as its whole purpose and does not need
   * the flag, while a tournament day with the flag has both.
   */
  hasShinsa?: boolean;
  /**
   * Absent when the venue is not yet confirmed. Every reader omits the venue
   * entirely in that case — never "TBA" — because saying nothing is the
   * organizer's explicit instruction, not a placeholder waiting for copy.
   */
  venueId?: string;
  /** Local wall-clock, `"HH:MM"`. Not a timestamp. */
  doorsOpen?: string;
  /**
   * When the day's session runs, local wall-clock `"HH:MM"`.
   *
   * The hours the flyer advertises — "9:00 AM – 4:00 PM" — not a timetable.
   * They are a commitment the organizer makes and types, which is what
   * separates them from `ScheduleBlock`: that has no clock times on purpose,
   * because the day's running order is *derived* from what the courts have
   * actually done and a hand-maintained one is wrong by 10:30.
   *
   * A field rather than words in `note`, because the note is where the
   * organizer had already restated `doorsOpen` in prose — the live Friday note
   * reads "Doors open at 6:30PM, join at any time Gym must be vacated by
   * 9:30PM" beside a `doorsOpen` of `18:30`. Given a free-text box next to a
   * structured field, the structured field gets duplicated into it and drifts.
   *
   * `endsAt` needs `startsAt` and must come after it — see `eventDaySchema`.
   * No day here crosses midnight.
   */
  startsAt?: string;
  endsAt?: string;
  note?: string;
}

/**
 * One thing that happens on one court, in order.
 *
 * A printed program's grid, which is a *sequence* and not a timetable: it has no
 * clock times on it at all except "LUNCH will be around 12:00pm" and finals at
 * 5:30. That is the honest shape, because a schedule somebody maintains by hand
 * is wrong by 10:30 and abandoned by lunch. The clock times are **derived** from
 * what the courts have actually done — see `lib/schedule.ts`.
 */
export interface ScheduleBlock {
  id: string;
  court: CourtId;
  /** Position on that court. 1, 2, 3… */
  order: number;
  kind: "division" | "break" | "ceremony";
  /** For kind: "division". A division may appear on several courts. */
  divisionId?: string;
  /** The split this court runs, when a division is split: "A". */
  splitLabel?: string;
  /**
   * Which piece of this court's share runs here, when a division is paused and
   * resumed. 1-based; absent means the court runs it in one go.
   *
   * A program says it outright, in italics under the lunch row: *"Men's
   * 4Dan+ may pause halfway and resume after lunch depending on time."* A big
   * division that cannot finish before noon does not have to wait until after
   * it — half of it runs, the hall eats, and the rest follows.
   *
   * How many pieces there are is **counted, not stored**: it is the number of
   * blocks sharing a court, a division and a split label. Storing the total
   * would be a second opinion about something the grid already states, and the
   * two would disagree the first time somebody deleted one.
   */
  part?: number;
  /** "Lunch", "Closing ceremony". */
  label?: string;
  /**
   * Ties the copies of a break that runs on every court at once.
   *
   * Lunch is one thing that happens to the whole hall, but each court has to
   * carry its own copy or that court's clock would not stop for it. The group
   * id is what makes them behave as one on screen: renaming, re-timing or
   * removing any of them does all of them.
   */
  groupId?: string;
  /** How long a break or ceremony takes. Divisions are estimated, not stated. */
  minutes?: number;
  /**
   * Only for the fixed points in the day, and **never on a division**.
   *
   * The schema refuses it on `kind: "division"`, which is the correction that
   * cost the most to learn. The layout generators used to stamp every block
   * with the time they happened to put it at, and a solver's output stored in
   * the document is then indistinguishable from a decision somebody made —
   * which is why dragging a card up left a gap that could not be closed, and
   * why a function called `unpin()` had to guess which it was. A division's
   * time is derived from what is above it on its court, always.
   *
   * Lunch usually has none either: where it lands is the *answer* the grid
   * gives ("LUNCH will be around 12:00pm"), and a time here means hold it
   * regardless.
   */
  pinnedStart?: string; // "HH:MM"
  /**
   * What the pinned time means, because the two cases behave differently.
   *
   * `"not-before"` is lunch: "LUNCH will be around 12:00pm", so the court does
   * not break early and running past it is simply a later lunch.
   * `"fixed"` is the finals at 5:30: a called time, and a court that cannot
   * reach it is a problem somebody has to know about at 3pm.
   *
   * Absent means `"not-before"`, because most pins are.
   */
  pinnedRule?: "not-before" | "fixed";
}

/**
 * The day's running order, and the two numbers the projection needs.
 *
 * Stored at `tournaments/{year}/meta/schedule`.
 */
export interface TournamentSchedule {
  year: string;
  blocks: ScheduleBlock[];
  /** When the first match is called. Local wall-clock, `"HH:MM"`. */
  startsAt: string;
  /**
   * Everything a match costs on top of its bout time: the bowing, the mat
   * change, the shinpan conferring, and the fact that most bouts do not run
   * their full time.
   *
   * **The only estimating knob there is**, deliberately. It replaced three
   * percentages asking what share of bouts end early, went the distance, or
   * went to encho — which is real knowledge in a form nobody has it in. People
   * who schedule tournaments know that a three-minute match takes about four
   * and a half door to door, and that is this number. The two models agree to
   * within six tenths of a minute; one of them is a sentence.
   */
  turnaroundMinutes: number;
  /**
   * The hall should be finished by this, `"HH:MM"`.
   *
   * An *input*, not a readout. It is what decides whether the format panel
   * offers the long thresholds or the shorter set — "depending on how many
   * registered **and time constraints**" — and the estimated finish is shown
   * against it.
   */
  endsBy?: string;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export type RegistrationWindowId = "regular" | "late" | "day-of";

/**
 * Which window is active is resolved server-side from today's date. The cart
 * is always priced by the server against the active window — a client that
 * claims a regular-window price during the late window is simply wrong.
 */
export interface RegistrationWindow {
  id: RegistrationWindowId;
  label: string;
  opensAt: DateString;
  closesAt: DateString;
  /** Added once per chargeable event day. Zero for the regular window. */
  lateFeePerEvent: Cents;
  /** Late and day-of registration do not include food — catering is ordered. */
  mealsEnabled: boolean;
  /** Day-of is seminar only; the tournament roster is fixed by then. */
  allowedDayIds: string[];
}

/**
 * Who may create a registration — `TournamentSettings.registrationMode`.
 *
 * Three values rather than a boolean, because "the dojo may enter people" and
 * "a person may not enter themselves" are separate facts. A large event often
 * wants both paths open at once: clubs enter their members in a block, and the
 * unaffiliated turn up through the public form.
 */
export type RegistrationMode = "individual" | "dojo" | "both";

/**
 * How a dojo-entered person's signature is captured —
 * `TournamentSettings.dojoEntryWaiver`.
 *
 * Not a flag on the entry. It is the event's policy, decided once by the
 * organizers, because it is their liability and not a rep's preference: a rep
 * offered the choice would take the one that finishes the job today.
 */
export type DojoEntryWaiver = "electronic" | "paper";

/**
 * How a club hands its members over — `TournamentSettings.dojoEntryMethod`.
 *
 * **The two are exclusive on purpose.** A club that both types people in and
 * sends a file has entered some of them twice, and the app cannot tell which
 * copy is the real one — the names match, the grades match, and only the club
 * knows. So the event picks one, and the other is closed rather than merely
 * discouraged.
 *
 * `"form"` is what every event before this setting existed did: a rep adds
 * people one card at a time. `"spreadsheet"` closes hand-adding and takes a
 * file instead — uploaded by the rep, or by an organizer on the club's behalf
 * when the rep would rather email it. Reviewing and correcting rows stays open
 * in both, because a row that cannot be corrected is a row that cannot be
 * entered.
 *
 * **Absent means `"form"`.** An event that has never answered this question has
 * the screen it has always had.
 */
export type DojoEntryMethod = "form" | "spreadsheet";

/**
 * How much of a score `/scores` prints.
 *
 * `"results"` is the scoreline and who won — `"2–1 to Clove Thorne"`. `"marks"`
 * adds the strikes in the order they were made, cancelled ones struck through.
 *
 * **Both levels come from the same stored events**, so `"marks"` costs a court
 * table nothing extra to produce: `redPoints` and `whitePoints` are folded out
 * of `BoutScore.events`, and every ippon event carries its symbol. There is no
 * such thing as a score recorded without saying which strikes made it. This
 * setting is editorial, never a question about what was captured.
 */
export type ScoresDetail = "results" | "marks";

/**
 * The organisation-specific half of the published privacy notice.
 *
 * The other half — what is collected, who receives it, how long the software
 * can hold it — is generated in `lib/privacy-notice.ts` from the same knowledge
 * the registration form has, so the notice cannot drift from the thing it
 * describes. This holds only what no program can decide for an organisation.
 */
export interface PrivacySettings {
  /**
   * The organisation legally answerable for this data — a club, a federation,
   * an incorporated body. **Not the event name**: "who do I complain to" has to
   * resolve to somebody who still exists when the tournament does not.
   */
  entityName?: string;
  /** Postal address for that entity, where the law where you are expects one. */
  entityAddress?: string;
  /**
   * How long signed waivers are kept, in the organisers' own words.
   *
   * Free text rather than a number of months, deliberately. The honest answer
   * for a minor is conditional — in many places the period in which a claim can
   * be brought does not begin until they turn 18 — and an integer cannot hold
   * that. It is also the answer here most likely to have come from a lawyer or
   * an insurer, and their words should survive into the page.
   */
  waiverRetention?: string;
  /** How long the rest is kept, where the organisers have decided otherwise. */
  generalRetention?: string;
  /** When the notice was last reviewed, `"YYYY-MM-DD"`. */
  lastReviewed?: string;
}

/**
 * Which questions this event's registration form asks at all.
 *
 * **The cheapest privacy measure available, and the only one with no downside.**
 * Everything else in this codebase — redaction, `year:reduce`, `auth:cleanup` —
 * cleans up data after the fact. This is about never holding it: a field that
 * was never asked for needs no retention policy, cannot be requested, cannot
 * leak, and costs nothing to protect.
 *
 * Only the fields where the answer genuinely varies between events are here.
 * A name and an email are what an entry *is*; a grade and a dojo are what a
 * division is drawn from. A home address is the field nobody has been able to
 * give a use for, and a phone number is one many events do not need.
 *
 * **Absent means asked**, so an existing deployment behaves exactly as it did.
 * `lib/collection-policy.ts` resolves that and is the only place the default
 * lives.
 */
export interface CollectionPolicy {
  /** The registrant's home address. */
  address?: boolean;
  /** A phone number to reach them on the day. */
  phone?: boolean;
}

/**
 * Which questions this event's registration form asks at all.
 *
 * **The cheapest privacy measure available, and the only one with no downside.**
 * Everything else in this codebase — redaction, `year:reduce`, `auth:cleanup` —
 * cleans up data after the fact. This is about never holding it: a field that
 * was never asked for needs no retention policy, cannot be requested, cannot
 * leak, and costs nothing to protect.
 *
 * Only the fields where the answer genuinely varies between events are here.
 * A name and an email are what an entry *is*; a grade and a dojo are what a
 * division is drawn from. A home address is the field nobody has been able to
 * give a use for, and a phone number is one many events do not need.
 *
 * **Absent means asked**, so an existing deployment behaves exactly as it did.
 * `lib/collection-policy.ts` resolves that and is the only place the default
 * lives.
 */
export interface CollectionPolicy {
  /** The registrant's home address. */
  address?: boolean;
  /** A phone number to reach them on the day. */
  phone?: boolean;
}

export type TournamentPhase =
  | "setup"
  | "registration-open"
  | "registration-closed"
  | "in-progress"
  | "complete";

export interface TournamentSettings {
  year: string;
  /**
   * The two colours the app is skinned with, as `#rrggbb`.
   *
   * Optional, and absent means the palette in `globals.css` stands. Stored
   * rather than compiled because the setup wizard sets them: a colour picker
   * that needs a rebuild before anything changes is not worth having.
   * `lib/color.ts` converts; the root layout emits the override.
   */
  brand?: { primary: string; accent: string };
  /** 2026 is the 24th tournament and the 27th seminar. They differ. */
  tournamentNumber: number;
  seminarNumber: number;
  days: EventDay[];
  venues: Venue[];
  /** Hotels with a negotiated rate. Optional — some years have none. */
  hotels?: Hotel[];
  /** Age is reported "as of" this date, matching a paper form's wording. */
  ageCutoffDate: DateString;
  /** The choices offered for the age question, in display order. */
  ageOptions: AgeOption[];
  registrationWindows: RegistrationWindow[];
  /**
   * Who may create a registration.
   *
   * **Absent means `"individual"`**, which is what every event before dojo
   * entry existed as and what a reader of an old document should conclude.
   * `"dojo"` closes the public form and sends people to their club's portal;
   * `"both"` opens the two paths at once. `lib/dojo-entry.ts` is the only place
   * that reads it, and `/register` and the dojo portal both ask it rather than
   * deciding for themselves.
   */
  registrationMode?: RegistrationMode;
  /**
   * How a dojo-entered person's waiver is captured — and it is a real choice,
   * not a default with an escape hatch.
   *
   * `"electronic"`: the rep supplies the answers and the entry is created
   * **unsigned**. The person it is about signs for themselves later, from
   * `/register/manage`, with their own verified address and their own browser
   * behind it. The strongest signature this app can produce, and the price is
   * that an entry is not complete on the day the rep submits it.
   *
   * `"paper"`: the club collects signed forms on paper and the rep transcribes
   * the name as written, exactly as the door desk does — `method: "paper"`,
   * `consentToElectronicRecords: false`, `recordedBy` the rep. Complete
   * immediately, and it rests on trusting a rep the way the desk already trusts
   * an organizer.
   *
   * **Absent means `"electronic"`.** An event that has never answered this
   * question has not authorised anybody to assert a signature on somebody
   * else's behalf, and reading an absence as `"paper"` would grant exactly
   * that.
   */
  dojoEntryWaiver?: DojoEntryWaiver;
  /**
   * How a club hands its members over — see `DojoEntryMethod`.
   *
   * Only means anything when `registrationMode` lets a club enter people, and
   * stored rather than inferred from anything else: an event that switches to
   * spreadsheets in September should not depend on which default happened to
   * be in force. `lib/dojo-entry.ts` holds what an absence means.
   */
  dojoEntryMethod?: DojoEntryMethod;
  /** Dojos whose members see the volunteer page and organizer-dinner RSVP. */
  hostDojoIds: string[];
  /**
   * Everyone registered at or above this grade is a shinpan.
   *
   * The list is derived, not typed in twice. Every referee is normally also
   * a registrant — they book meals and a seat like everyone else — so keeping a
   * second hand-maintained roster of names meant the same person existed twice
   * and the copies disagreed about rank the moment one was edited.
   *
   * Unset means the shinpan list is empty and nothing is derived. 4 Dan is the
   * usual bar.
   */
  shinpanMinRankValue?: RankValue;
  /**
   * The waiting periods and age floors this event examines against.
   *
   * **Configuration, not law**, and stored rather than compiled for the reason
   * `lib/shinsa.ts` sets out at length: federations publish different tables,
   * they revise them, and the grades above 4 Dan are examined by the federation
   * rather than at an event. The seed ships a published table's shape as a
   * starting point; every deployment edits it.
   *
   * Absent means this event does not run an exam, and every shinsa surface is
   * simply not there. It is not the same as an empty table, which is an event
   * that runs one and examines nothing — a half-finished edit, and reported as
   * such rather than silently behaving like "off".
   */
  shinsa?: ShinsaRules;
  courts: CourtId[];
  activeDayId: string | null;
  phase: TournamentPhase;
  /**
   * What the public may read. Six of these gate a page; the seventh does not.
   *
   * `teamRostersConfirmed` is on this object for where it is *edited* — the
   * organizer asked for one block and one mental model on the morning, rather
   * than a switch of its own somewhere else — and the name is the compromise
   * that buys it. **It publishes no page.** It is an assertion that the names
   * on team sheets are the people who registered, and the only thing it decides
   * is whether searching a competitor's name on `/next` may resolve them to
   * their team. Off is a working state, not a degraded one: team names and dojo
   * names still find team matches.,
   *
   *
   * A reader looking for the page `teamRostersConfirmed` publishes will not find
   * one. That is this comment's whole job.
   */
  published: {
    participants: boolean;
    shinpan: boolean;
    schedule: boolean;
    brackets: boolean;
    /**
     * The scores page — what the courts have recorded, live.
     *
     * **Only takes effect while `brackets` is also on**, and `divisionVisibility`
     * is where that is enforced rather than here. A score names two competitors
     * and the match they are in, which is the draw; publishing it while the draw
     * is held back would leak the pairings the brackets switch is holding.
     *
     * Optional only for documents written, exactly as
     * `teamRostersConfirmed` is. Absent reads as off, which is the safe
     * direction and the state every existing year should be in.
     */
    scores?: boolean;
    results: boolean;
    /** Not a page. See above — team sheets carry placeholders until this is on. */
    teamRostersConfirmed?: boolean;
    /**
     * **The match times on `/divisions`**, and not a page either.
     *
     * The division *list* is never gated: the landing page links to it and the
     * registration form points at it so somebody can see what they qualify for,
     * so hiding it would break the form's own explanation of itself. What is
     * held back is `shiai` — how long each match runs, whether it has encho,
     * what the final does — because those are decided late and a figure printed
     * in February is one the hall will contradict in April.
     *
     * Absent reads as off, the same safe direction as `scores`.
     */
    divisionTimes?: boolean;
  };
  /**
   * How much of a score the public may see, once `published.scores` is on.
   *
   * **Beside `published` rather than inside it**, and the distinction is
   * load-bearing. Every key of `published` is a boolean that gates a surface:
   * `PUBLIC_SURFACES` is iterated over those keys, `previewPublished` forces
   * them on by assigning `true`, and `verify:publication` asserts the two lists
   * are the same set. A three-valued key sitting among them would break all
   * three — there is no `true` to force, and no page it turns off.
   *
   * So the organizer's one three-way control (Off / Results only / Full marks)
   * is stored as two fields: the switch says whether the page exists, and this
   * says what it prints. Meaningless while `scores` is off, and deliberately
   * not cleared when it is — an organizer who switches the page off for an hour
   * gets their detail choice back when they switch it on again.
   *
   * Absent reads as `"results"`.,
   *
   */
  scoresDetail?: ScoresDetail;
  contactEmail: string;
  /**
   * The organisation-specific half of the published privacy notice.
   *
   * The other half — what is collected, who receives it, what the tooling can
   * remove — is generated from the code in `lib/privacy-notice.ts`, so it
   * cannot drift from the form. This holds only what no program can decide:
   * who is legally answerable, and how long waivers are kept.
   *
   * **Absent means the notice renders as incomplete rather than as finished.**
   * Publishing a retention period nobody chose would be a promise made on the
   * organisers' behalf, in public, that nothing here is keeping.
   */
  privacy?: PrivacySettings;
  /**
   * Which questions the registration form asks — see `CollectionPolicy`.
   *
   * Absent means all of them, which is what every event before this setting
   * existed asked for. Turning one off removes it from the public form, the
   * organizer's desk, the door, the dojo portal and the published privacy
   * notice at once; `lib/collection-policy.ts` is what they all read.
   */
  collect?: CollectionPolicy;
  /**
   * The flyer's rules and instructions, in an organizer's own words.
   *
   * Every one of these is optional, and absent means its section simply does
   * not render — never a placeholder like "TBA" or invented copy. Nothing
   * here is seeded with real text: the organizer pastes it, or it stays off
   * the page. Not rendered anywhere yet — that is.
   *
   * `EventDay.note` already covers anything true of *one* day rather than the
   * whole event — parking, "the gym will be vacated by 6pm" — and stays
   * there rather than being duplicated here.
   */
  /** What to bring. "Please bring a set of bokuto for the seminar…" */
  bringNote?: string;
  /** The rules for entering, one per item, in the order they should print. */
  entryRules?: string[];
  /** The team composition paragraph. */
  teamRulesNote?: string;
  /** "There may be changes to the precise time or location of events…" */
  changesNote?: string;
  /** The per-dojo review list and the 24-hour window. */
  dojoReviewNote?: string;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pricing
// ─────────────────────────────────────────────────────────────────────────────
