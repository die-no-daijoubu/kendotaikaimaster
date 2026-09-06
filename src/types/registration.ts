/**
 * Entering: participants, waivers, meals, carts, payments and teams.
 *
 * Split out of a single 2,475-line `types/index.ts`, which is now a barrel,
 * so every `from "@/types"` import is unchanged.
 */


import type { TeamPosition } from "./divisions";
import type { AgeAnswer, Gender, RegistrationWindowId } from "./event";
import type { Address, Cents, DateString, IsoTimestamp } from "./primitives";
import type { Rank } from "./ranks";
import type { ShinsaEntry } from "./shinsa";

export interface Guardian {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  relationship?: string;
}

export interface MealSelection {
  priceItemId: string;
  optionId?: string;
  quantity: number;
}

/**
 * Which product was bought for a day that sells more than one.
 *
 * `dayIds` says which days somebody is here for, and every reader of it — meals,
 * check-in, `divisionHold`, the program, the dojo portal — means exactly that.
 * `priceCart` used to read it as a second thing, "what are they buying", which
 * worked only while the mapping was one to one. A Saturday that sells a full day
 * and an afternoon breaks it: `chooseDayItems` would charge for both.
 *
 * So the purchase is recorded separately from the attendance. Absent for a day
 * with one product, which is most days — see `defaultDayItem` for what absent
 * then means, and note that an import writes an explicit entry for all 204
 * registrations precisely so that no stored record depends on that default being
 * read the same way twice.
 */
export interface DaySelection {
  dayId: string;
  priceItemId: string;
}

/** Only asked of host-dojo members, per a paper form's condition rule 4. */
export interface VolunteerAnswers {
  canHelp: boolean;
  areas: string[];
  organizerDinner: "yes" | "no" | "maybe";
  note?: string;
}

/**
 * A signature, captured so it stands up under ESIGN/UETA: consent to
 * transact electronically, a separate act of signing, attribution to a
 * verified email, and a snapshot of the exact text agreed to. The snapshot
 * matters most — editing the waiver wording next year must not silently
 * rewrite what someone signed this year.
 *
 * ## Paper is a first-class case, not a fudge
 *
 * Somebody walking up to the desk on the Saturday signs a printed form, and the
 * organizer types their entry in afterwards. That record must not claim to be an
 * electronic signature: there was no browser, no IP address, and — the part that
 * matters — **no consent to transact electronically**, because they did the
 * opposite of transacting electronically. Every one of those fields being honest
 * about a wet signature is what keeps the electronic ones meaningful.
 *
 * So `method: "paper"` sets `consentToElectronicRecords: false`, omits
 * `ipAddress` and `userAgent` entirely, and records `recordedBy` — the organizer
 * who transcribed it. `signedName` is what is written on the paper. The paper
 * itself is the primary record and lives in a folder; this is the index to it.
 *
 * `method` absent means electronic, which is what all 204 imported
 * registrations and everything the public form has ever written are.
 */
export interface WaiverRecord {
  version: string;
  textSnapshot: string;
  /** Absent means `"electronic"` — see the note above. */
  method?: "electronic" | "paper";
  /** Necessarily false for a paper signature. Nobody consented to anything electronic. */
  consentToElectronicRecords: boolean;
  intentToSign: boolean;
  signedName: string;
  signedByGuardian: boolean;
  guardianName?: string;
  signedDate: DateString;
  signedAt: IsoTimestamp;
  /** Absent for a paper signature: there was no browser to record. */
  ipAddress?: string;
  userAgent?: string;
  /** The organizer who transcribed a paper signature. Absent when electronic. */
  recordedBy?: string;
}

export interface LineItem {
  priceItemId: string;
  label: string;
  optionId?: string;
  optionLabel?: string;
  quantity: number;
  unitAmountCents: Cents;
  amountCents: Cents;
  /** Set on the synthetic line the late window adds. */
  isLateFee?: boolean;
  /**
   * Why this line is priced at nothing, when it is not simply free.
   *
   * A marker rather than a sentence, for the reason `PricingGate` gives: code
   * that matches on wording is code a rewording silently changes. The sentence
   * for the receipt and the desk comes from `ZEROED_BECAUSE` in
   * `lib/pricing.ts`.
   *
   * Only `"not-competing"` today — a shinpan-only or volunteer-only entry is
   * charged for the seminar days and not for the tournament day, because that
   * fee is for entering and they are not entering. The line stays and is
   * zeroed rather than being dropped, the same way a fee waiver's lines do:
   * a receipt with no lines on it reads as a broken registration, and
   * `dayAttendance` buckets people by the day item they bought.
   */
  zeroedBecause?: "not-competing";
}

export type TeamPreference = "own-dojo" | "looking-for-open-team" | "none";

/**
 * Two ways an entry ends, and the difference is money.
 *
 * `cancelled` is a withdrawal made while a refund is still owed — before the
 * final registration deadline, when the tournament has not yet spent the entry
 * fee on catering, a printed program and a hall. `withdrawn` is a drop after
 * it, which owes nothing. Which one applies is proposed from the date by
 * `withdrawalPolicy` in `lib/registration-changes.ts` and can be overridden by
 * an organizer, who then has to say why — see `Registration.withdrawal`.
 *
 * Neither rewrites the entry. A cancelled registration keeps its divisions,
 * meals and line items, because the record of what somebody signed up for is
 * not the same document as the record of whether they came.
 */
export type RegistrationStatus =
  | "draft"
  | "awaiting-payment"
  | "confirmed"
  | "cancelled"
  | "withdrawn";

/**
 * What somebody is at the tournament to do — instead of competing.
 *
 * Absent means `"competing"`, which is what all 204 imported
 * registrations are. It is a field rather than an inference from "has no
 * division" because those two are genuinely different states in March: a
 * registration with no division is usually somebody who has not chosen yet,
 * and a registration marked `shinpan-only` is an organizer stating that they
 * never will.
 *
 * **One exclusive value, not two flags.** Somebody who referees in the morning
 * and helps at the desk in the afternoon is `shinpan-only` — the refereeing is
 * the part with consequences for the hall — and their `volunteer` answers still
 * record what else they will do. Two independent booleans would make
 * "shinpan-only and volunteer-only" expressible and force every reader to
 * decide what it meant.
 *
 * ## What it changes elsewhere, which is the point
 *
 *   - **The shinpan list is derived**, from registrations at or above
 *     `TournamentSettings.shinpanMinRankValue`. `shinpan-only` puts somebody on
 *     it whatever the bar says — a named exception beating a bulk rule, exactly
 *     as the fee waiver's guest list beats its grade threshold — and
 *     `volunteer-only` takes them off it however senior they are. The one
 *     predicate both facts live in is `derivesShinpan` in `lib/participation.ts`
 *     and there must never be a second.
 *   - **`SHINPAN_FLOOR_RANK_VALUE` still binds.** 2 Dan and below is not a
 *     judging grade whatever anybody marks, so `shinpan-only` is refused below
 *     it and `volunteer-only` offered instead.
 *   - **`lib/schedule-rules.ts` counts a division's entrants who are also
 *     shinpan**, to know whether the hall has referees free while that division
 *     runs. Somebody refereeing and not competing is free all day, and that
 *     falls out of this: they have no division to be counted against. A
 *     volunteer-only 7 Dan used to be counted as an available referee and is
 *     not one.
 *
 * Anything that is not `"competing"` carries no divisions and no team — the
 * desk clears them on the way in rather than leaving readers to check, which is
 * why `getDivisionCounts` and the draw can trust the ids they find.
 */
export type ParticipationType = "competing" | "shinpan-only" | "volunteer-only";

/**
 * How and why an entry ended.
 *
 * Kept together in one field so that reinstating is deleting one thing, and so
 * that the refund position at the moment of the decision survives whatever
 * happens to the carts afterwards. `refundRequestedCents` is what was asked
 * for, not what was sent — refunds are made by hand in PayPal and recorded, and
 * nothing in this app moves money.
 */
export interface RegistrationWithdrawal {
  at: IsoTimestamp;
  by: string;
  reason: string;
  refundRequestedCents: Cents;
  /**
   * Where the status came back to on reinstatement. Stored rather than
   * re-derived: whether somebody was confirmed depends on carts that may since
   * have been voided, and guessing would quietly confirm an unpaid entry.
   */
  previousStatus: RegistrationStatus;
  /**
   * Set when the organizer departed from what the date proposed — a refund
   * after the deadline, or a drop before it. The sentences are the record of a
   * deliberate exception; an empty list means the default was taken.
   */
  exceptions?: string[];
  /** Unpaid carts covering only this entry, voided because nobody owes them now. */
  voidedCartIds?: string[];
}

export interface Registration {
  id: string;
  year: string;
  cartId: string;
  /** Whoever submitted and pays. For a minor, that is the guardian. */
  registrantUid: string;

  firstName: string;
  lastName: string;
  /** A minor's guardian's address, per a paper form's help text. */
  email: string;
  /**
   * Both optional since the event chooses whether to ask — see
   * `CollectionPolicy`. Absent means this event does not collect it, which is
   * a different fact from `"[redacted]"`, meaning it was collected and then
   * deliberately removed.
   */
  phone?: string;
  address?: Address;
  /**
   * Optional, and in practice unanswered — not one of the 201 submissions in
   * Almost everybody filled it in. Divisions are gendered, but competitors pick their
   * division directly, so this is demographic information rather than
   * something eligibility depends on.
   */
  gender?: Gender;
  /** As of `TournamentSettings.ageCutoffDate`. A band for adults, exact for youth. */
  age: AgeAnswer;
  dateOfBirth?: DateString;
  rank: Rank;

  dojoId: string;
  /** Preserved when the registrant chose "Other, Not Listed". */
  dojoNameRaw?: string;

  isMinor: boolean;
  guardian?: Guardian;

  dayIds: string[];
  /** Which product was bought for a day that sells more than one. */
  dayChoices?: DaySelection[];
  meals: MealSelection[];

  /** One only, even when eligible for several — a paper form's rule. */
  individualDivisionId?: string;
  teamDivisionId?: string;
  teamPreference: TeamPreference;
  /** Assigned later by the dojo rep or, for open teams, by an admin. */
  teamId?: string;

  /**
   * What they are here to do instead of competing. Absent means competing —
   * see `ParticipationType`, and read it before changing anything that counts
   * referees.
   */
  participation?: ParticipationType;

  /**
   * Sitting the promotion exam, and everything the panel's list needs that a
   * competitor's entry does not already hold.
   *
   * **Nested, and short on purpose.** Every field here is meaningless to
   * somebody who is only competing, and a flat record with eight
   * usually-empty columns is how a form starts asking everybody for their
   * federation id. Absent means not sitting the exam.
   *
   * It is deliberately *shorter* than `docs/DESIGN-SHINSA.md` first drew it.
   * The note listed `sex`, `dateOfBirth` and `currentRank` inside this object;
   * all three already exist on the registration above — `gender`,
   * `dateOfBirth` and `rank` — and a second copy of a fact is a second copy
   * that can disagree with the first. What is here is only what is genuinely
   * new. `dateOfBirth` is optional on a competitor's entry and **required**
   * for a candidate, which the schema enforces rather than the type.
   */
  shinsa?: ShinsaEntry;

  /**
   * Whether their food is counted at the sensei table rather than in their
   * dojo's block.
   *
   * **Absent is not false.** Absent means "decide from the grade", which
   * `sitsAtSenseiTable` in `lib/meals.ts` does at 7 Dan and above; `true` and
   * `false` are both an organizer overriding that, in either direction, and
   * both are recorded in the audit log against this person. It exists because
   * "special guest" is not a grade — see the long note in `lib/meals.ts` for
   * why this is not `FeeWaiverRule.guests`, and why a catering split had to be
   * separable from a money one.
   *
   * It changes **no** price and no eligibility. The only thing it moves is
   * which sheet somebody's bento is ordered on.
   */
  atSenseiTable?: boolean;

  /**
   * Where this person sits at the sensei table, low number first.
   *
   * Presentation only, and the *one* place in this file where that is the
   * whole point: it changes no price, no count and no eligibility, and the
   * only thing it moves is the order of rows on the meals screen and on the
   * printed sheet the people laying the top table read. Seniority is the
   * default order and is derived from the grade; this field exists because
   * the seating plan at a Japanese top table is not always seniority, and the
   * organizer is the only one who knows why.
   *
   * **Absent means "not placed yet", not "first".** `orderedSenseiPeople` in
   * `lib/meals.ts` sorts anybody without one to the bottom by grade, so a
   * sensei who registers after an organizer has arranged the table appears at
   * the end waiting to be placed rather than silently landing in the middle of
   * an order somebody agreed. A drag writes a contiguous run across everybody
   * currently on the list, so the numbers never drift apart.
   */
  senseiOrder?: number;

  volunteer?: VolunteerAnswers;
  /**
   * The signature, when there is one.
   *
   * **Optional, and absent means nobody has signed yet** — not that the
   * signature was lost. Exactly one path creates an entry in that state: a dojo
   * rep entering their club on an event whose `dojoEntryWaiver` is
   * `"electronic"`, where the rep supplies the answers and the person it is
   * about signs for themselves afterwards. Every other path — the public form,
   * the door desk, the dojo's own paper mode — writes one at creation and
   * always has.
   *
   * It is optional rather than a `WaiverRecord` with empty fields because a
   * record with `signedName: ""` is a record claiming a signature was taken,
   * and the whole reason `method: "paper"` exists is that this codebase does
   * not fabricate one. An absence says the true thing.
   *
   * `needsWaiver` in `lib/dojo-entry.ts` is the single predicate that reads it,
   * and `waiverRequestedAt` below records that the person was asked.
   */
  waiver?: WaiverRecord;
  /**
   * When the person this entry is about was asked to sign, and by whom.
   *
   * Written only alongside an absent `waiver`, and never cleared: it is the
   * record that the ask was made, which is what an organizer chasing an
   * unsigned entry in the last week needs. The signature landing does not
   * unmake the request.
   *
   * The rep's verified address, because a dojo rep is a person now — see
   * `lib/dojo-session.ts`.
   */
  waiverRequestedAt?: IsoTimestamp;
  waiverRequestedBy?: string;

  lineItems: LineItem[];
  subtotalCents: Cents;
  feeWaived: boolean;
  windowId: RegistrationWindowId;

  status: RegistrationStatus;
  /** Present only while `status` is `cancelled` or `withdrawn`. */
  withdrawal?: RegistrationWithdrawal;
  /**
   * Reserved for a cross-year identity that does not exist yet.
   *
   * **Nothing writes this, and there is no `people` collection to write it
   * against.** The field is kept because `lib/schemas/results.ts` carries the
   * same one and a placing typed off a printed page is the obvious first thing
   * to link, but until something creates the record on the other end this is a
   * reserved name and not a link. `/admin/info` used to list `people/{personId}`
   * as a stored collection and no longer does, because a page that tells an
   * organizer the system holds a rank history it does not hold is exactly the
   * wrong thing to consult when answering a data request.
   */
  personId?: string;
  /** "Any other notes or details you wish to share with the organizers". */
  notes?: string;
  /** Raised by a dojo rep; lands in the admin queue. */
  flags: RegistrationFlag[];

  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  confirmedAt?: IsoTimestamp;

  /**
   * When the identifying fields were removed, and by whom.
   *
   * Present means this entry has been through `lib/redaction.ts`: the name is
   * reduced to the form `/participants` prints, and the address, phone, date of
   * birth, guardian and signature text are gone. Everything the event needs to
   * describe itself — status, dojo, rank, divisions, money — is untouched.
   *
   * Stored rather than inferred from a tombstoned field, because "we removed
   * this on purpose, on this date, at this person's request" and "nobody ever
   * filled it in" are different answers to a subject-access request, and the
   * app has to be able to give the right one years later.
   */
  redactedAt?: IsoTimestamp;
  redactedBy?: string;

  /**
   * When this entry was reduced as part of closing its year out.
   *
   * A different and much smaller operation than `redactedAt` above — see
   * `lib/year-reduction.ts`. Reduction removes the home address, the date of
   * birth, the phone numbers and the free-text notes from a **finished** year,
   * because those had a job on the day and have none afterwards. It leaves the
   * name and the waiver completely alone, on purpose: a waiver is only worth
   * keeping while it is still tied to the person who signed it.
   *
   * Present means it has been done and a second pass has nothing to take.
   */
  reducedAt?: IsoTimestamp;
}

export interface RegistrationFlag {
  id: string;
  kind: "should-be-on-team" | "wrong-division" | "not-attending" | "other";
  message: string;
  /**
   * An email address — an organizer's, or the dojo contact's.
   * Flags raised while the portal used a shared link say `dojo:{dojoId}`,
   * because that was all it could honestly claim to know.
   */
  raisedBy: string;
  /** Their name at the time, when the app was given one. */
  raisedByName?: string;
  raisedAt: IsoTimestamp;
  resolvedAt?: IsoTimestamp;
  resolvedBy?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cart and payment
// ─────────────────────────────────────────────────────────────────────────────

export type CartStatus = "open" | "awaiting-payment" | "paid" | "void";

export interface RefundRequest {
  amountCents: Cents;
  reason: string;
  requestedBy: string;
  requestedAt: IsoTimestamp;
  /** Refunds are never automatic. An admin does this in PayPal, then records it. */
  completedAt?: IsoTimestamp;
  completedBy?: string;
  note?: string;
}

/**
 * How money was taken at the desk, when the app did not take it.
 *
 * `provider` stays `"manual"` for all four, **including `"paypal"`**: the app
 * did not process that payment, an organizer recorded one that happened in the
 * PayPal app while somebody stood at the desk. There is no `orderId` or
 * `captureId` to hold, and calling it a PayPal capture would make it
 * indistinguishable from one this app can reconcile against a webhook.
 *
 * What PayPal *does* share with a capture is the fee. Cash and cheques cost
 * nothing to accept; a PayPal transfer keeps a percentage and a flat fee
 * whether or not this app was involved, so it is the one manual method that
 * writes a non-zero `feeCents` — estimated, because nothing here saw PayPal's
 * own figure.
 *
 * `"comped"` is not a way of paying at all. It is a decision not to charge, and
 * the cart still records what the entry cost.
 */
export type ManualPaymentMethod = "cash" | "check" | "paypal" | "comped";

export interface PaymentRecord {
  provider: "paypal" | "manual";
  /** PayPal Orders v2 ids. Also the idempotency key for capture + webhook. */
  orderId?: string;
  captureId?: string;
  /** What the payer was charged. Gross — the fee comes out of this. */
  amountCents: Cents;
  /**
   * What the processor kept.
   *
   * Recorded because gross is not what the tournament has. PayPal takes a
   * percentage **plus a flat fee per transaction**, so the cost depends on how
   * many carts there were, not how much they came to: 194 carts at $0.49 is
   * $95 before a single percentage point. Budgeting off the gross figure
   * overstates the takings by roughly the price of a court's worth of lunches.
   *
   * Absent means unknown, which is not the same as zero.
   */
  feeCents?: Cents;
  /**
   * True when `feeCents` is calculated from a rate rather than reported by the
   * processor. Imported and manually recorded payments are estimates; a live
   * PayPal capture reports its own fee exactly and is not.
   */
  feeEstimated?: boolean;
  currency: "USD";
  capturedAt?: IsoTimestamp;
  payerEmail?: string;
  /** At-the-door registrations taken by an organizer. */
  manualMethod?: ManualPaymentMethod;
  recordedBy?: string;
  refunds: RefundRequest[];
}

/**
 * A request for payment, sent by an organizer.
 *
 * Append-only, like `PaymentRecord.refunds` and for the same reason: "we asked
 * her twice and heard nothing" is a fact about the year, and a counter that only
 * remembers the last attempt cannot state it. Nothing here moves money either —
 * an invoice is an email with a payment link in it.
 */
export interface InvoiceRecord {
  sentAt: IsoTimestamp;
  sentBy: string;
  /** Where it went, which is not always the registrant's current address. */
  toEmail: string;
  /** What was outstanding when it was sent, so a later top-up is distinguishable. */
  amountCents: Cents;
}

export interface Cart {
  id: string;
  year: string;
  registrantUid: string;
  registrationIds: string[];
  totalCents: Cents;
  status: CartStatus;
  payment?: PaymentRecord;
  /** Every time an organizer asked for this to be paid. */
  invoices?: InvoiceRecord[];
  /**
   * Set on a top-up cart created when an edit increased the amount owed. The
   * original cart is never rewritten — financial records are append-only.
   */
  parentCartId?: string;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Teams
//
// Membership, not fighting order. Order is decided on the day, so `position`
// is optional and normally absent. Cross-dojo teams are a first-class case:
// a bracket is full of AKC/BAY, ORC/CDK, GLK/MRD, Mixed A.
// ─────────────────────────────────────────────────────────────────────────────

export interface TeamMember {
  registrationId: string;
  /** Only set if someone deliberately pre-planned the order. */
  position?: TeamPosition;
}

export interface Team {
  id: string;
  year: string;
  divisionId: string;
  /** "AKC A", "AKC/BAY", "Mixed A", "Eastern Combined". */
  name: string;
  dojoIds: string[];
  members: TeamMember[];
  /** Assembled by an admin from the pooled looking-for-a-team list. */
  isOpenTeam: boolean;
  /**
   * The dojo whose rep created it, and **only** meaningful while `dojoIds` is
   * empty.
   *
   * `dojoIds` answers "whose team is this?" for every team anybody stands on,
   * and it is derived from membership so it cannot drift. An *empty* team has no
   * membership to derive from, and one exists for as long as it takes a rep to
   * put the first person on it — so without this, `repOwnsTeam` would have to
   * treat "no clubs on it" as "yours", which is a delete button on every empty
   * team an organizer has drawn. Never read in preference to `dojoIds`; see the
   * note on `repOwnsTeam` in `lib/dojo-teams.ts`.
   */
  ownerDojoId?: string;
  createdBy: "dojo-rep" | "admin";
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// ─────────────────────────────────────────────────────────────────────────────
// Brackets and matches
// ─────────────────────────────────────────────────────────────────────────────
