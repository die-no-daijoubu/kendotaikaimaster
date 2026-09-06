/**
 * Entering: participants, waivers, meals, the door desk, quotes and carts.
 *
 * Split out of `references.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { MAX_DOJO_ENTRY_BATCH } from "@/lib/dojo-entry";

import { DATE, GRADE, ID, nonEmpty } from "./shared";
import { z } from "zod";


import { RANK_OBJECT } from "./references";

export const addressSchema = z.object({
  street1: nonEmpty(120, "A street address"),
  street2: z.string().trim().max(120).optional(),
  city: nonEmpty(80, "A city"),
  state: nonEmpty(40, "A state or province"),
  postalCode: nonEmpty(20, "A postal code"),
  country: z.string().trim().max(60).optional(),
});

export const guardianSchema = z.object({
  firstName: nonEmpty(60, "The guardian's first name"),
  lastName: nonEmpty(60, "The guardian's last name"),
  email: z.email("The guardian's email is not an email address"),
  phone: nonEmpty(40, "The guardian's phone number"),
  relationship: z.string().trim().max(60).optional(),
});

export const mealSelectionSchema = z.object({
  priceItemId: ID,
  optionId: ID.optional(),
  // Capped rather than unbounded: a mistyped quantity is a catering order, and
  // twelve dinners for one person is a phone call, not a form submission.
  quantity: z.int().min(1).max(10),
});

/**
 * Which product was bought for a day that sells more than one.
 *
 * The id is checked against the price list by `priceCart`, not here — a schema
 * has no price list. What it cannot sell is refused as `day-choice-unknown`
 * rather than quietly falling back to the day's default, which would produce a
 * plausible total for a cart nobody asked for.
 */
export const daySelectionSchema = z.object({
  dayId: ID,
  priceItemId: ID,
});

export const waiverAgreementSchema = z.object({
  consentToElectronicRecords: z.literal(true, "Agree to sign electronically before signing"),
  intentToSign: z.literal(true, "Confirm that you intend this to be your signature"),
  signedName: nonEmpty(120, "A signature"),
  signedByGuardian: z.boolean(),
  guardianName: z.string().trim().max(120).optional(),
});

export const volunteerSchema = z.object({
  canHelp: z.boolean(),
  areas: z.array(z.string().trim().max(60)).max(12),
  organizerDinner: z.enum(["yes", "no", "maybe"]),
  note: z.string().max(400).optional(),
});

/**
 * One participant's answers, before the cross-field rules.
 *
 * Split out from `participantSchema` only so the edit schema can drop the two
 * fields an edit must never touch. Zod cannot `.omit()` through a `.refine()`,
 * and the alternative — a second hand-maintained copy of twenty fields — is the
 * shape of a validation rule that exists on one path and not the other.
 */
export const participationSchema = z.enum(["competing", "shinpan-only", "volunteer-only"]);

/**
 * What a candidate answers about the promotion exam.
 *
 * Seven questions, and every one of them is something the panel's list needs
 * that a competitor's entry does not already hold. `sex`, the date of birth
 * and the rank held now are **not** here — they are on the registration
 * already, and a second copy of a fact is a copy that can disagree with the
 * first.
 *
 * **The exception is here now, and it is a claim rather than a grant.** It was
 * deliberately absent at first, on the rule that a registrant does not get to
 * grant themselves one. That rule still holds and this does not break it: what
 * a candidate types is *"Sensei X of our federation said I could"*, which
 * `admitToShinsa` stamps `selfDeclared` and every screen that shows it labels
 * as unverified. Nobody's approval is forged by it.
 *
 * What it replaced was worse. A candidate with genuine permission met a
 * refusal with nowhere to go — the form simply had no field — so the claim was
 * made by email and typed in at the desk, off-record until somebody got round
 * to it. Recording it at the point it is made is the smaller lie, and the only
 * one of the two that leaves a trace.
 *
 * `federation` is required of a candidate and not of an organizer: kendo has
 * more than one Tanaka Sensei, and an organizer checking a stranger's claim
 * needs to know which body to ask.
 */
export const shinsaAnswersSchema = z.object({
  federationId: nonEmpty(40, "The AUSKF ID"),
  /*
   * Both optional, and the rule that needs them is not this schema.
   *
   * A candidate holding no rank has no certificate to copy a date off and
   * nowhere it was granted; requiring them here made a beginner's first kyu
   * grading impossible to submit. `checkShinsaEligibility` refuses a missing
   * rank date wherever the grade being tested for has a waiting period — which
   * is every dan grade — so the fact is still demanded exactly where it means
   * something, by the code that knows the table.
   */
  rankDate: DATE.optional(),
  rankLocation: z.string().trim().max(120).optional(),
  testingFor: GRADE,
  kataOnly: z.boolean(),
  federationMember: z.boolean(),
  exception: z
    .object({
      grantedBy: nonEmpty(80, "The name of the sensei who granted the exception"),
      federation: nonEmpty(80, "The federation that sensei grades under"),
    })
    .optional(),
});

/**
 * The same answers, with an organizer's own form of the exception.
 *
 * Two differences from the public one above, and both follow from who is
 * typing. `federation` is optional, because an organizer recording their own
 * decision already knows who they meant. `note` exists at all, because the
 * desk is where the reasoning gets written down.
 *
 * `grantedBy` is required in both, rather than the object being a boolean,
 * because an exception with nobody attached is not an exception — see
 * `ShinsaException`.
 */
export const shinsaDeskAnswersSchema = shinsaAnswersSchema.extend({
  exception: z
    .object({
      grantedBy: nonEmpty(80, "Who granted the exception"),
      federation: z.string().trim().max(80).optional(),
      note: z.string().trim().max(300).optional(),
    })
    .optional(),
});

const participantBase = z.object({
  firstName: nonEmpty(60, "A first name"),
  lastName: nonEmpty(60, "A last name"),
  email: z.email("That is not an email address"),
  /**
   * Both structurally optional, and **required only when the event asks for
   * them** — `TournamentSettings.collect`, enforced by `collectionProblems` in
   * `lib/collection-policy.ts`.
   *
   * Not a weakening of this schema. It is the same division of labour the note
   * at the top of this file describes for money and eligibility: a rule that
   * depends on the event's configuration rather than on the shape of the
   * request does not belong in a static schema, because a static schema cannot
   * see the configuration. Every one of the six entry paths runs that check
   * immediately after parsing.
   */
  phone: z.string().trim().max(40).optional(),
  /**
   * Optional as a whole, complete when present. Not `.partial()`: an event that
   * asks for an address wants a usable one, and a half-filled address is the
   * shape of a form somebody abandoned rather than a policy choice.
   */
  address: addressSchema.optional(),
  gender: z.enum(["man", "woman", "nonbinary", "prefer-not-to-say", "other"]).optional(),
  ageOptionId: z.string().trim().min(1, "Choose an age"),
  dateOfBirth: DATE.optional(),
  rank: RANK_OBJECT,
  dojoId: nonEmpty(40, "A dojo"),
  dojoNameRaw: z.string().trim().max(120).optional(),
  guardian: guardianSchema.optional(),
  dayIds: z.array(ID).min(1, "Choose at least one day"),
  dayChoices: z.array(daySelectionSchema).max(7).optional(),
  meals: z.array(mealSelectionSchema).max(20),
  individualDivisionId: ID.optional(),
  teamDivisionId: ID.optional(),
  teamPreference: z.enum(["own-dojo", "looking-for-open-team", "none"]),
  volunteer: volunteerSchema.optional(),
  // Absent for everybody who is not sitting the exam, which is nearly
  // everybody. `admitToShinsa` on the server decides whether an entry that is
  // present is taken, and in what form it is stored.
  shinsa: shinsaAnswersSchema.optional(),
  waiver: waiverAgreementSchema,
  notes: z.string().max(1000).optional(),
});

/**
 * A choice about a day they are not attending, or two choices for one day, is a
 * form that has got out of step with itself — not something to price around.
 */
const dayChoicesRule = {
  check: (p: { dayIds: string[]; dayChoices?: { dayId: string }[] }) => {
    const chosen = p.dayChoices ?? [];
    const ids = chosen.map((c) => c.dayId);
    return (
      new Set(ids).size === ids.length && ids.every((d) => p.dayIds.includes(d))
    );
  },
  message: "One choice per day, and only for days being attended",
  path: ["dayChoices"] as const,
};

/** Entering a team division while declining a team leaves a competitor nobody can place. */
const teamPreferenceRule = {
  check: (p: { teamDivisionId?: string; teamPreference: string }) =>
    p.teamDivisionId == null || p.teamPreference !== "none",
  message: "You entered a team division — say whether you have a team",
  path: ["teamPreference"] as const,
};

/**
 * One participant, as the form posts them.
 *
 * `age` is an option id, not a number — see `AgeOption` for why the question
 * has that shape. The server resolves it against the configured options, so a
 * client cannot invent a band that grants a youth price.
 */
export const participantSchema = participantBase
  /**
   * **On creating, and not on editing.** At registration this is somebody
   * saying what they are coming for, which is and the whole point of
   * asking. Afterwards it moves money — a competitor turned volunteer-only
   * stops being charged for the tournament day — and takes them out of a
   * division that may already have been drawn. That is an organizer's
   * operation, so it is on `registrationDeskSchema` and absent from
   * `registrationEditSchema`.
   */
  .extend({ participation: participationSchema.optional() })
  .refine((p) => !p.waiver.signedByGuardian || Boolean(p.waiver.guardianName?.trim()), {
    message: "A guardian signing for a minor has to give their own name",
    path: ["waiver", "guardianName"],
  })
  .refine(teamPreferenceRule.check, {
    message: teamPreferenceRule.message,
    path: [...teamPreferenceRule.path],
  })
  .refine(dayChoicesRule.check, {
    message: dayChoicesRule.message,
    path: [...dayChoicesRule.path],
  });

/**
 * What a registrant may change after they have already paid.
 *
 * Three fields are absent, and each absence is a decision:
 *
 *   - **`waiver`.** It is already signed, with a snapshot of the text, a
 *     timestamp, an IP and a user agent. Re-collecting it on every edit would
 *     replace a signature made on a particular day with one made today, and
 *     the date somebody signed is part of what makes it a signature.
 *   - **`dojoId`** and **`dojoNameRaw`.** Moving between dojos changes whose
 *     roster somebody appears on and which rep can see their details. That is
 *     an organizer's operation, not a self-service one.
 */
export const registrationEditSchema = participantBase
  .omit({ waiver: true, dojoId: true, dojoNameRaw: true })
  .refine(teamPreferenceRule.check, {
    message: teamPreferenceRule.message,
    path: [...teamPreferenceRule.path],
  })
  .refine(dayChoicesRule.check, {
    message: dayChoicesRule.message,
    path: [...dayChoicesRule.path],
  });

export type RegistrationEditInput = z.infer<typeof registrationEditSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// The organizer's desk
//
// A separate schema from the registrant's, not a superset with a flag. The two
// paths answer different questions — "what may I change about my own entry"
// against "what may an organizer change about anybody's" — and the fields that
// differ are exactly the ones where merging them would hand one path the other's
// permissions. Sharing `participantBase` keeps the twenty fields they agree
// about in one place; the disagreements are stated here.
// ─────────────────────────────────────────────────────────────────────────────


/**
 * What an organizer may change about somebody else's registration.
 *
 * Three differences from the registrant's edit schema, each deliberate:
 *
 *   - **`dojoId` is here.** Moving between dojos changes whose roster somebody
 *     appears on and which rep can see their details, which is why it is not
 *     self-service — and this is the path it belongs to.
 *   - **`participation` is here.** Marking somebody shinpan-only or
 *     volunteer-only is a statement about the hall, not a preference.
 *   - **`waiver` is still absent**, on both paths and for the same reason. A
 *     signature carries the day it was made. An organizer has no more business
 *     replacing one than the signer does.
 *
 * `dojoNameRaw` stays out. It preserves what somebody typed under "Other, not
 * listed" and is a record of that moment; an organizer resolving a provisional
 * dojo sets `dojoId` and leaves the typed text alone.
 */
export const registrationDeskSchema = participantBase
  .omit({ waiver: true, dojoNameRaw: true })
  .extend({
    participation: participationSchema,
    /**
     * The organizer's version, which is the only one that can carry an
     * exception. Overriding the field rather than adding a second one keeps
     * the public endpoint with nowhere to put a name — a registrant who posts
     * `shinsa.exception` has it dropped by the schema, not honoured.
     */
    shinsa: shinsaDeskAnswersSchema.optional(),
  })
  .refine(teamPreferenceRule.check, {
    message: teamPreferenceRule.message,
    path: [...teamPreferenceRule.path],
  })
  .refine(dayChoicesRule.check, {
    message: dayChoicesRule.message,
    path: [...dayChoicesRule.path],
  });

export type RegistrationDeskInput = z.infer<typeof registrationDeskSchema>;

/**
 * Permission to add something the window open now would not sell.
 *
 * The reason is required and is not decorative: it is the entire difference
 * between a recorded exception and a hole. It is written into the audit entry
 * beside the list of refusals it waived, so "who let somebody add a Sunday
 * bento in April" has an answer in April rather than an argument in
 * December.
 */
export const editOverrideSchema = z.object({
  reason: nonEmpty(300, "A reason for allowing this"),
});

/**
 * Ending an entry.
 *
 * `kind` is proposed from the date by `withdrawalPolicy` and sent back by the
 * screen rather than recomputed here, because an organizer is allowed to choose
 * the other one — the departure is recorded rather than refused. The *amount* is
 * still checked against what actually came in: `planRefund` refuses a request
 * larger than the payments can carry, which is the one thing no reason makes
 * acceptable.
 */
export const withdrawalSchema = z.object({
  kind: z.enum(["cancelled", "withdrawn"]),
  // Integer cents, like every other amount in this app. A float here would
  // become a refund request off by a penny that nobody could reconcile.
  refundCents: z.int().min(0).max(1_000_000),
  reason: nonEmpty(300, "A reason — it is what the changelog will show"),
});

export type WithdrawalInput = z.infer<typeof withdrawalSchema>;

/** Reinstating one. A reason, because un-cancelling is as consequential. */
export const reinstateSchema = z.object({
  reason: nonEmpty(300, "A reason for reinstating this"),
});

// ─────────────────────────────────────────────────────────────────────────────
// At the door
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A paper waiver, transcribed.
 *
 * Not `waiverAgreementSchema` with a flag. That schema demands
 * `consentToElectronicRecords: true`, and a paper signature is precisely the
 * case where nobody consented to anything electronic — asserting it to satisfy a
 * shared schema would put a false statement in a legal record. What is collected
 * instead is an organizer's confirmation that the signed form is in their hand,
 * and the name as written on it.
 *
 * `collected` is a `literal(true)`: there is no path through this that stores a
 * registration with no waiver behind it.
 */
export const paperWaiverSchema = z.object({
  collected: z.literal(true, "Confirm the signed paper waiver has been collected"),
  signedName: nonEmpty(120, "The name as signed on the form"),
  signedByGuardian: z.boolean(),
  guardianName: z.string().trim().max(120).optional(),
});

/**
 * How money was taken at the desk.
 *
 * No amount. The server prices the entry and the payment is for that figure or
 * it is comped — a typed amount would be a way to record having taken $60 for a
 * $68 entry, which is not a payment but a discrepancy, and it belongs in a
 * conversation rather than in this field.
 *
 * **Four methods, and `paypal` joins rather than replaces `comped`.** A comp is
 * not a way of paying, it is a decision not to charge — the fee waiver, an
 * invited sensei, an organizer's judgement at the desk — and the entry still
 * records what it cost. Dropping it to make room for PayPal would leave an
 * organizer choosing between charging a guest and lying about cash.
 *
 * The other three are all money that arrived, and they differ in exactly one
 * way that matters: **PayPal keeps a percentage and a flat fee, and a cash box
 * does not.** See `createDoorRegistration`, which is where that becomes
 * `feeCents`.
 *
 * `reference` is for a cheque number, a PayPal transaction id, or "in the blue
 * envelope". Free text on purpose: it is a note to the person reconciling the
 * cash box, and demanding a transaction id from somebody with a queue in front
 * of them is how a walk-up ends up on a paper list instead.
 */
export const doorPaymentSchema = z.object({
  method: z.enum(["cash", "check", "paypal", "comped"]),
  reference: z.string().trim().max(120).optional(),
});

/**
 * An entry taken at the door by an organizer.
 *
 * Shares `participantBase` with the public form, so a field that exists there
 * exists here. What differs:
 *
 *   - **`windowId`** — which window's prices apply. Not a date: an arbitrary date
 *     is a way to charge an arbitrary price, whereas a window is one of three
 *     named things an organizer can point at. `priceCart` still resolves it from
 *     a date internally, which is what `pricingDate` is for.
 *   - **`paperWaiver`** instead of `waiver`, per the note above.
 *   - **`payment`** — cash, cheque, PayPal or a comp. There is no card reader at
 *     a kendo tournament and the app has never taken a payment on anybody's
 *     behalf: even the PayPal option is money that moved elsewhere and is being
 *     recorded here.
 *   - **`participation`**, the same as the desk: somebody turning up to referee
 *     on the day is exactly the case this screen exists for.
 *   - **`acknowledgedDuplicate`** — "yes, I know, register them anyway". Only
 *     ever *asked for* when somebody with the same name and the same address is
 *     already on file, and it is a claim about what the organizer saw rather
 *     than a permission: the server looks the duplicate up again either way.
 *
 * `dojoId` is required here and resolved by the caller through `resolveDojo`,
 * which is what lets a walk-up from an unlisted club be entered without leaving
 * the queue standing there.
 */
export const doorRegistrationSchema = participantBase
  /**
   * `shinsa` is omitted, and it is the one field of the base this path drops
   * on purpose.
   *
   * A candidate list closes before the morning — the panel is arranged around
   * how many are sitting, and "one more turned up" is a conversation with the
   * examiners rather than a form. An organizer who has had that conversation
   * takes the entry at the door and adds the exam on the desk screen
   * afterwards, which is also the only screen that can record who granted an
   * exception.
   *
   * Omitted rather than ignored: a field that validates and is then silently
   * dropped is a queue at the desk being told an entry was taken when half of
   * it was not.
   */
  .omit({ waiver: true, shinsa: true })
  .extend({
    participation: participationSchema,
    windowId: nonEmpty(40, "Which window's prices apply"),
    paperWaiver: paperWaiverSchema,
    payment: doorPaymentSchema,
    acknowledgedDuplicate: z.boolean().optional(),
  })
  .refine(teamPreferenceRule.check, {
    message: teamPreferenceRule.message,
    path: [...teamPreferenceRule.path],
  })
  .refine(dayChoicesRule.check, {
    message: dayChoicesRule.message,
    path: [...dayChoicesRule.path],
  })
  .refine(
    (p) => !p.paperWaiver.signedByGuardian || Boolean(p.paperWaiver.guardianName?.trim()),
    {
      message: "A guardian signing for a minor has to give their own name",
      path: ["paperWaiver", "guardianName"],
    }
  );

export type DoorRegistrationInput = z.infer<typeof doorRegistrationSchema>;

/** The same answers, cut to what a price depends on, for the quote before payment. */
export const doorQuoteSchema = z.object({
  windowId: nonEmpty(40, "Which window's prices apply"),
  ageOptionId: z.string().trim().max(64),
  rank: RANK_OBJECT,
  participation: participationSchema.optional(),
  dayIds: z.array(ID).max(7),
  dayChoices: z.array(daySelectionSchema).max(7).optional(),
  meals: z.array(mealSelectionSchema).max(20),
  firstName: z.string().trim().max(60),
  lastName: z.string().trim().max(60),
  email: z.string().trim().max(200),
});

/**
 * Putting one person on one team.
 *
 * Narrow on purpose. `/admin/teams` saves the whole board, which is
 * last-write-wins across the year — fine for building teams in one sitting, and
 * wrong for "Yuki is on AKC B" typed while somebody else is on that screen. An
 * empty string takes them off whatever team they are on.
 */
export const teamAssignmentSchema = z.object({
  teamId: z.string().trim().max(200),
});


/**
 * The same answers, cut down to what a *price* depends on.
 *
 * The review step shows a running total while the form is still half-filled, so
 * this cannot demand a valid email or a signed waiver — it would refuse to
 * price anything until the moment the form was complete, which is the one
 * moment the total is no longer a question. Every field that does not move the
 * total is simply absent, and the ones that remain are lenient: an email is
 * matched against the guest list, so a half-typed one just fails to match.
 *
 * It is a separate schema rather than `participantSchema.partial()` because the
 * two are answering different questions, and a partial submission schema would
 * quietly become a way to create a registration with no waiver on it.
 */
export const quoteParticipantSchema = z.object({
  firstName: z.string().trim().max(60),
  lastName: z.string().trim().max(60),
  email: z.string().trim().max(200),
  ageOptionId: z.string().trim().max(64),
  rank: RANK_OBJECT,
  /** It moves the total now — a non-competitor is not charged an entry fee. */
  participation: participationSchema.optional(),
  dayIds: z.array(ID).max(7),
  dayChoices: z.array(daySelectionSchema).max(7).optional(),
  meals: z.array(mealSelectionSchema).max(20),
  /**
   * The exam, cut to the two answers that move the total.
   *
   * **It was absent, and the absence was a bug** — found 2026-09-04 on the
   * deployed demo, where a candidate sitting a 3 Dan exam saw a $20 review
   * total (the examination *day*) and would have been charged $130 more at
   * checkout. `priceCart` has always added the fee; the quote simply never told
   * it there was an exam. A running total that under-states is the worst
   * direction for one to be wrong in.
   *
   * Two fields and no more, because only two change the figure: which grade is
   * examined, and whether the non-member surcharge applies. **Nothing here
   * decides whether the entry is taken** — `admitToShinsa` does that on
   * submission, with the table, the grace period and the exam's own date. A
   * quote for an entry that will be refused is not a problem; a quote for the
   * wrong money is.
   */
  shinsa: z
    .object({ testingFor: GRADE, federationMember: z.boolean() })
    .optional(),
});

/**
 * The cap is the largest batch anything may ask the price of, which is a dojo's
 * — **not** the largest cart anybody may create.
 *
 * Those are two different limits and they were only ever the same number by
 * coincidence. `cartSubmissionSchema` below still refuses more than twenty in
 * one public cart, because that limit is a policy about a family paying
 * together. This one is a bound on the work one read may do, and a rep with
 * thirty people has to be able to see what thirty people cost before they
 * commit to it. Raising it creates no cart of any size.
 */
export const quoteSubmissionSchema = z
  .array(quoteParticipantSchema)
  .max(MAX_DOJO_ENTRY_BATCH);

export type QuoteParticipantInput = z.infer<typeof quoteParticipantSchema>;

export const cartSubmissionSchema = z
  .array(participantSchema)
  .min(1, "Add at least one participant")
  // A single cart covering more than a dojo's whole delegation is a mistake or
  // a script, and either way it should be several submissions.
  .max(20, "That is too many people for one payment — please split it");

export type ParticipantInput = z.infer<typeof participantSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// A dojo entering its own members
//
// A third schema rather than a flag on either of the two above, for the reason
// the desk is a third one: the three paths answer different questions. The
// registrant signs. The organizer transcribes a signature and takes money. A
// rep does neither — they supply answers for people who are not in the room,
// and the signature is settled by the event's `dojoEntryWaiver` rather than by
// anything on this wire.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * One person in a dojo's batch.
 *
 * Three fields are absent from `participantBase`, and each absence is the same
 * decision made in three places:
 *
 *   - **`waiver`.** A rep cannot sign for somebody else, and
 *     `waiverAgreementSchema` demands `consentToElectronicRecords: true` — a
 *     rep ticking that box would be consenting on another adult's behalf. What
 *     replaces it is `paperWaiver`, or nothing at all.
 *   - **`dojoId`** and **`dojoNameRaw`.** Stamped from the session by
 *     `createDojoEntry`. A `dojoId` on this wire would be a dojo id an attacker
 *     chooses, which is the one thing the whole portal is built to refuse.
 *
 * `paperWaiver` is optional **here and required by the server**, because which
 * of the two it must be is a fact about the event and a schema has no settings
 * document. `createDojoEntry` refuses a batch that carries one on an electronic
 * event and a batch that omits one on a paper event — the first of those
 * matters most, since accepting it would let a rep choose the mode by posting.
 */
export const dojoEntryParticipantSchema = participantBase
  .omit({ waiver: true, dojoId: true, dojoNameRaw: true })
  .extend({
    participation: participationSchema.optional(),
    paperWaiver: paperWaiverSchema.optional(),
  })
  .refine(
    (p) => !p.paperWaiver?.signedByGuardian || Boolean(p.paperWaiver.guardianName?.trim()),
    {
      message: "A guardian signing for a minor has to give their own name",
      path: ["paperWaiver", "guardianName"],
    }
  )
  .refine(teamPreferenceRule.check, {
    message: teamPreferenceRule.message,
    path: [...teamPreferenceRule.path],
  })
  .refine(dayChoicesRule.check, {
    message: dayChoicesRule.message,
    path: [...dayChoicesRule.path],
  });

/**
 * A whole batch.
 *
 * The cap is `MAX_DOJO_ENTRY_BATCH` in `lib/dojo-entry.ts` and is stated there
 * rather than inlined, because the same number has to be on the screen that
 * refuses to add a fifty-first person. It is fifty and not twenty — the public
 * form's limit is a family paying together, and this is a club.
 */
export const dojoEntrySchema = z
  .array(dojoEntryParticipantSchema)
  .min(1, "Add at least one person")
  .max(MAX_DOJO_ENTRY_BATCH);

export type DojoEntryParticipantInput = z.infer<typeof dojoEntryParticipantSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Shinpan
// ─────────────────────────────────────────────────────────────────────────────
