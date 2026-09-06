import { BRAND } from "@/lib/branding";
import {
  DEFAULT_COLLECTION,
  collectionPolicy,
  type ResolvedCollectionPolicy,
} from "@/lib/collection-policy";
import type { PrivacySettings, TournamentSettings } from "@/types";

/**
 * The privacy notice, assembled rather than written out.
 *
 * **Half of this document is a fact about the software and half is a decision
 * by the organisation running it**, and keeping the two apart is the whole
 * design. What is collected, who it is sent to, and what the tooling can remove
 * are facts — they are generated from the same knowledge the rest of the app
 * has, so the notice cannot quietly drift from the form. How long waivers are
 * kept, and who is legally answerable, are decisions no program can make; they
 * come from configuration, and where they are unanswered this file **says so**
 * rather than inventing a period.
 *
 * That refusal is the point. A privacy notice that states a retention period
 * nobody chose is worse than no notice at all: it is a promise made on the
 * organisers' behalf, in public, that nothing in the building is keeping.
 *
 * ## Why the retention table is here and not linked
 *
 * `docs/DATA-RETENTION.md` is the engineering account of the same subject and
 * is not a substitute for this. The amended COPPA rule requires an operator
 * collecting children's information to publish its retention policy — what is
 * collected, why it must be kept, and when it is deleted — **inside** the
 * online privacy notice, and says that linking to a separate document does not
 * satisfy it. A kendo tournament with children entered is squarely within that.
 * So the schedule is rendered into the page itself.
 *
 * None of this is legal advice, and this file cannot give any. It is a
 * structure with the software's own answers already filled in, so that whoever
 * *is* qualified is reviewing something true about the real system.
 */

/**
 * One field the registration form asks for, and the reason it is asked.
 *
 * **A field with no purpose written beside it is the finding, not an
 * oversight.** "If you cannot say why a field is needed, stop collecting it" is
 * both the cheapest privacy measure available and the plainest legal principle
 * in this area, and this list is where that question gets asked out loud.
 */
export interface CollectedField {
  label: string;
  why: string;
  /** True where the answer is "we have always asked for it" — see below. */
  unjustified?: boolean;
}

/**
 * Which policy switch, if any, governs a field.
 *
 * A field the event has turned off is not listed as collected — which is the
 * entire point of the setting, and the one place a reader can check that
 * turning it off actually did something.
 */
export const COLLECTED_FIELDS: readonly (CollectedField & {
  governedBy?: keyof ResolvedCollectionPolicy;
})[] = [
  { label: "Name", why: "To enter you in your divisions, print the programme, and record results." },
  {
    label: "Email address",
    why: "To send your confirmation, the link that lets you view or change your entry, and anything you need to know before the day.",
  },
  {
    label: "Phone number",
    why: "So the organisers can reach you on the day of the event.",
    governedBy: "phone",
  },
  {
    label: "Home address",
    why: "Asked by the registration form. The organisers of this event should state here what it is used for — and if there is no use, stop asking for it.",
    unjustified: true,
    governedBy: "address",
  },
  {
    label: "Date of birth",
    why: "To place you in the correct age division and apply youth rates. Also used to work out whether a guardian must sign.",
  },
  { label: "Grade and dojo", why: "To seed divisions, group teams, and print the programme." },
  {
    label: "Guardian's name, email and phone",
    why: "Collected only for a participant under 18 — so a parent can be reached about their child on the day, and to record who gave consent on the child's behalf.",
  },
  {
    label: "Your signature on the waiver",
    why: "The record that you accepted the event's terms. Where signed in a browser, the date, your IP address and your browser are recorded alongside it as evidence that the signature was made.",
  },
  { label: "Meal choices", why: "To give the caterer numbers." },
  {
    label: "Anything you type in the notes box",
    why: "Passed to the organisers as written. Please do not put medical details or anything else sensitive here — there is no separate protection for this field.",
  },
] as const;

export interface Recipient {
  name: string;
  what: string;
}

/**
 * Who else receives a registrant's data in ordinary operation.
 *
 * The same three named by `lib/subject-access.ts`, because they are the same
 * three — a notice that listed different recipients from the report handed to
 * somebody who asked would be one of the two being wrong.
 */
export function recipientsFor(geocoderEnabled: boolean): Recipient[] {
  const list: Recipient[] = [
    {
      name: "Our email provider",
      what: "Your email address and the messages we send you, so that they can be delivered.",
    },
    {
      name: "PayPal",
      what: "Your name, email and billing details, if you pay online. We never see or store your card number — PayPal takes the payment.",
    },
  ];
  if (geocoderEnabled) {
    list.push({
      name: "An address lookup service",
      what: "What you type into the address box while filling the form in, so it can suggest completions. You can ignore the suggestions and type the address yourself.",
    });
  }
  return list;
}

export interface RetentionRow {
  what: string;
  howLong: string;
  why: string;
  /** Rendered as an unanswered gap rather than as a period. */
  unanswered?: boolean;
}

/**
 * The retention schedule, with the organisation's own answers where it has
 * given them and a visible gap where it has not.
 */
export function retentionRows(
  privacy: PrivacySettings | undefined,
  /** Absent means everything is collected — see `DEFAULT_COLLECTION`. */
  collect: ResolvedCollectionPolicy = DEFAULT_COLLECTION
): RetentionRow[] {
  return [
    {
      what: "Published results — placings, as an initial and a surname",
      howLong: "Indefinitely",
      why: "They are already public, and keeping a record of results is why a club runs a tournament.",
    },
    {
      what: collect.address
        ? "Your full registration — address, date of birth, phone, guardian details"
        : "Your full registration — date of birth and guardian details",
      howLong: answered(privacy?.generalRetention)
        ? privacy!.generalRetention!
        : "About six months after the event",
      why: "Needed through the event and for as long as a refund or a payment dispute can still arrive. After that the address has no job left, and it is removed.",
    },
    {
      what: "Your signed waiver",
      howLong: answered(privacy?.waiverRetention) ? privacy!.waiverRetention! : "",
      why: "It is the record that you accepted the terms. Where a child signed, the period in which a claim can be brought may not begin until they turn 18, so this is normally kept far longer than anything else here.",
      unanswered: !answered(privacy?.waiverRetention),
    },
    {
      what: "Payment records — amounts, not card details",
      howLong: "As long as our accounts require, commonly around seven years",
      why: "Tax and audit, rather than tournament administration.",
    },
    {
      what: "A log of emails we sent you",
      howLong: "12–24 months",
      why: 'It exists to answer "I never received the link". After a year it has answered every question it will be asked.',
    },
    {
      what: "A record of changes made to your entry",
      howLong: "With the event's records",
      why: "So that a change to your entry can be explained afterwards. This log cannot be edited or deleted, but the personal details inside it are removed when you ask us to erase your data.",
    },
  ];
}

/**
 * What the organisers have not answered yet.
 *
 * Returned rather than hidden, so the page can refuse to look finished and
 * `/admin` can report the notice as incomplete. An unpublished gap is a gap
 * somebody has to notice.
 */
/**
 * The marker `taikai.config.example.json` puts in every field a deployment has
 * to answer for itself.
 *
 * Checked for, rather than trusted to be noticed. A placeholder exists so that
 * somebody copying the example has a prompt in front of them instead of a blank
 * — but a prompt nobody acted on must not then be *published as the answer*,
 * which is a worse outcome than the blank was. So an unreplaced placeholder
 * counts as unanswered everywhere an empty value does, and `/privacy` says so
 * on the page.
 */
export const PLACEHOLDER_MARKER = "REPLACE ME";

/** Empty, whitespace, or a placeholder somebody never got round to replacing. */
export function answered(value: string | undefined): boolean {
  const v = (value ?? "").trim();
  return v.length > 0 && !v.toUpperCase().includes(PLACEHOLDER_MARKER);
}

export function unansweredQuestions(
  privacy: PrivacySettings | undefined,
  contactEmail: string | undefined
): string[] {
  const missing: string[] = [];
  if (!answered(privacy?.entityName)) {
    missing.push(
      "The name of the organisation legally answerable for this data. The event's name is not enough — somebody must still exist to answer when the tournament is over."
    );
  }
  if (!answered(contactEmail)) {
    missing.push("A working email address for questions about personal data.");
  }
  if (!answered(privacy?.waiverRetention)) {
    missing.push(
      "How long signed waivers are kept. This is the longest-lived record here and the one most likely to be wanted years later — it is worth asking a lawyer or your insurer, and asking specifically about waivers signed for children."
    );
  }
  return missing;
}

export interface PrivacyNotice {
  eventName: string;
  entityName?: string;
  entityAddress?: string;
  contactEmail?: string;
  lastReviewed?: string;
  collected: readonly CollectedField[];
  recipients: Recipient[];
  retention: RetentionRow[];
  unanswered: string[];
  /** True when nothing is missing and the page may present itself as complete. */
  complete: boolean;
}

/**
 * `settings` is nullable because this page renders for a year that has none.
 *
 * Every other page under `(program)` can decline to draw when the event is not
 * configured; this one cannot, because a privacy notice that disappears when
 * something is misconfigured is exactly the notice that is missing on the day
 * somebody looks for it. A missing settings document simply means every
 * organisation-specific answer is unanswered, which the page already knows how
 * to show.
 */
export function buildPrivacyNotice(input: {
  settings:
    | (Pick<TournamentSettings, "contactEmail"> & {
        privacy?: PrivacySettings;
        collect?: TournamentSettings["collect"];
      })
    | null
    | undefined;
  geocoderEnabled: boolean;
}): PrivacyNotice {
  /*
   * A field this event has switched off is not listed as collected.
   *
   * The notice is generated from the software's own knowledge precisely so it
   * cannot claim to gather something it does not. Filtering here rather than
   * in the page also means the setup wizard's preview and the published page
   * agree without either of them restating the rule.
   */
  const collect = collectionPolicy(input.settings);
  const privacy = input.settings?.privacy;
  const unanswered = unansweredQuestions(privacy, input.settings?.contactEmail);

  // Unanswered values are dropped rather than passed through, so the page
  // cannot end up naming "REPLACE ME" as the responsible organisation in one
  // section while the banner above says nobody has been named. One of those two
  // would be lying to a reader, and it would be the one printed in bold.
  const kept = (value: string | undefined) => (answered(value) ? value : undefined);

  return {
    eventName: BRAND.longName,
    entityName: kept(privacy?.entityName),
    entityAddress: kept(privacy?.entityAddress),
    contactEmail: kept(input.settings?.contactEmail),
    lastReviewed: kept(privacy?.lastReviewed),
    collected: COLLECTED_FIELDS.filter((f) => !f.governedBy || collect[f.governedBy]),
    recipients: recipientsFor(input.geocoderEnabled),
    retention: retentionRows(privacy, collect),
    unanswered,
    complete: unanswered.length === 0,
  };
}
