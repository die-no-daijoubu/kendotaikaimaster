import { BRAND } from "@/lib/branding";
import { formatCents } from "@/lib/pricing";
import { formatClock, formatClockRange, formatLong, formatRange } from "@/lib/dates";
import type { Cents, DateString, EventDay, LineItem, Venue } from "@/types";

/**
 * The text of every email this app sends.
 *
 * Pure — no Resend, no Firestore, no React. That is what lets
 * `npm run verify:mail` assert that a confirmation quotes the right total and
 * never leaks an empty `undefined` into a subject line, without a network or a
 * mailbox. An email is the only artefact of this system most registrants will
 * ever keep, and it is the one thing that cannot be corrected after the fact.
 *
 * Every message is built as both HTML and plain text. Not politeness: a
 * registration confirmation carrying a payment total is exactly the shape of
 * message that lands in spam when it is HTML-only.
 */

export interface MailContent {
  subject: string;
  html: string;
  text: string;
}

const MAIL_STYLE = {
  ink: "#222a45",
  muted: "#5f6478",
  rule: "#dfe1e8",
  accent: "#3d4a86",
};

/** Minimal, table-free, inline-styled. Email clients are not browsers. */
function shell(heading: string, body: string, footer: string): string {
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;line-height:1.55;color:${MAIL_STYLE.ink};max-width:600px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 16px">${heading}</h1>
${body}
<hr style="border:none;border-top:1px solid ${MAIL_STYLE.rule};margin:28px 0 14px">
<p style="font-size:12px;color:${MAIL_STYLE.muted};margin:0">${footer}</p>
</div>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A money row, right-aligned, in a layout that survives Outlook. */
function lineRow(label: string, amount: Cents, strong = false): string {
  const weight = strong ? "600" : "400";
  return `<tr>
<td style="padding:4px 0;font-weight:${weight}">${escapeHtml(label)}</td>
<td style="padding:4px 0;text-align:right;font-weight:${weight};white-space:nowrap">${formatCents(amount)}</td>
</tr>`;
}

export interface ConfirmationParticipant {
  name: string;
  /** "Sunday tournament, Men's 3 Dan" — already assembled by the caller. */
  detail: string;
  lineItems: LineItem[];
  subtotalCents: Cents;
  feeWaived: boolean;
}

export interface ConfirmationInput {
  year: string;
  /** Who paid, and who the mail is addressed to. */
  payerName?: string;
  participants: ConfirmationParticipant[];
  totalCents: Cents;
  /** Absent when the total was zero and no payment was taken. */
  paymentReference?: string;
  days: EventDay[];
  venues: Venue[];
  manageUrl: string;
  contactEmail: string;
  /**
   * A copy of exactly what was signed.
   *
   * Part of what makes a typed signature hold up: the record has to be
   * retained *and reproducible by the signer*. A snapshot sitting in Firestore
   * that only organizers can read satisfies the first and not the second, and
   * this email is the copy the signer keeps.
   */
  waiver?: { version: string; text: string };
}

/**
 * The registration confirmation.
 *
 * Doubles as the receipt, because it is the only email most people keep, and
 * they will search it in April for what time the doors open rather than
 * going back to the website.
 */
export function registrationConfirmation(input: ConfirmationInput): MailContent {
  const {
    year,
    payerName,
    participants,
    totalCents,
    paymentReference,
    days,
    venues,
    manageUrl,
    contactEmail,
    waiver,
  } = input;

  const count = participants.length;
  const subject =
    count === 1
      ? `You're registered — ${BRAND.name} ${year}`
      : `${count} registrations confirmed — ${BRAND.name} ${year}`;

  const dates = [...days.map((d) => d.date)].sort();
  const dateLine =
    dates.length > 1
      ? formatRange(dates[0], dates[dates.length - 1])
      : dates.length === 1
        ? formatLong(dates[0])
        : "";

  const venueName = (id: string | undefined) => venues.find((v) => v.id === id);

  const peopleHtml = participants
    .map(
      (p) => `<div style="border:1px solid ${MAIL_STYLE.rule};border-radius:8px;padding:14px;margin:0 0 12px">
<p style="margin:0;font-weight:600">${escapeHtml(p.name)}</p>
<p style="margin:2px 0 10px;font-size:14px;color:${MAIL_STYLE.muted}">${escapeHtml(p.detail)}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">
${p.lineItems.map((l) => lineRow(l.quantity > 1 ? `${l.label} ×${l.quantity}` : l.label, l.amountCents)).join("")}
${lineRow("Subtotal", p.subtotalCents, true)}
</table>
${p.feeWaived ? `` : ""}
</div>`
    )
    .join("");

  const scheduleHtml = days.length
    ? `<table style="width:100%;border-collapse:collapse;font-size:14px">
${days
  .map((d) => {
    const venue = venueName(d.venueId);
    return `<tr>
<td style="padding:4px 0;vertical-align:top">${escapeHtml(formatLong(d.date))}</td>
<td style="padding:4px 0 4px 12px">${escapeHtml(d.label)}${
      venue ? `<br><span style="color:${MAIL_STYLE.muted}">${escapeHtml(venue.name)}, ${escapeHtml(venue.address)}</span>` : ""
    }${
      // Doors and hours on one line, in that order: when to turn up, then how
      // long the day runs. This is the copy people come back to the email for.
      d.doorsOpen || formatClockRange(d.startsAt, d.endsAt)
        ? `<br><span style="color:${MAIL_STYLE.muted}">${[
            d.doorsOpen ? `Doors ${escapeHtml(formatClock(d.doorsOpen))}` : null,
            formatClockRange(d.startsAt, d.endsAt),
          ]
            .filter((part): part is string => Boolean(part))
            .map((part) => escapeHtml(part))
            .join(" &middot; ")}</span>`
        : ""
    }</td>
</tr>`;
  })
  .join("")}
</table>`
    : "";

  // Last in the message, not first. It is a record to keep rather than
  // something to read now, and putting a page of legal text above the schedule
  // buries the part people actually came back to the email for.
  const waiverHtml = waiver
    ? `<h2 style="font-size:15px;margin:28px 0 8px">Signed Waiver</h2>
<div style="white-space:pre-line;font-size:12px;color:${MAIL_STYLE.muted};border:1px solid ${MAIL_STYLE.rule};border-radius:8px;padding:12px">${escapeHtml(waiver.text)}</div>`
    : "";

  const html = shell(
    count === 1 ? "You're registered" : `${count} registrations confirmed`,
    `<p style="margin:0 0 18px">${payerName ? `Thank you, ${escapeHtml(payerName)}. ` : "Thank you. "}${
      dateLine ? `${BRAND.name} ${year} runs ${escapeHtml(dateLine)}.` : ""
    }</p>
${peopleHtml}
<table style="width:100%;border-collapse:collapse;font-size:16px;margin-top:6px">
${lineRow("Total paid", totalCents, true)}
</table>
${paymentReference ? `<p style="margin:6px 0 0;font-size:13px;color:${MAIL_STYLE.muted}">Payment reference ${escapeHtml(paymentReference)}</p>` : ""}
${scheduleHtml}
<p style="margin:24px 0 0"><a href="${escapeHtml(manageUrl)}" style="color:${MAIL_STYLE.accent}">View or change your registration (before the deadline)</a></p>
${waiverHtml}`,
    `Questions? Reply to this email or send an email to ${escapeHtml(contactEmail)}.`
  );

  const text = [
    count === 1 ? "You're registered." : `${count} registrations confirmed.`,
    dateLine ? `${BRAND.name} ${year} runs ${dateLine}.` : "",
    "",
    ...participants.flatMap((p) => [
      p.name,
      `  ${p.detail}`,
      ...p.lineItems.map(
        (l) =>
          `  ${l.quantity > 1 ? `${l.label} x${l.quantity}` : l.label}  ${formatCents(l.amountCents)}`
      ),
      `  Subtotal  ${formatCents(p.subtotalCents)}`,
      p.feeWaived ? "  " : "",
      "",
    ]),
    `Total paid  ${formatCents(totalCents)}`,
    paymentReference ? `Payment reference ${paymentReference}` : "",
    "",
    ...(days.length
      ? [
          ...days.map((d) => {
            const venue = venueName(d.venueId);
            const hours = formatClockRange(d.startsAt, d.endsAt);
            return `  ${formatLong(d.date)} - ${d.label}${venue ? ` (${venue.name})` : ""}${
              d.doorsOpen ? `, doors ${formatClock(d.doorsOpen)}` : ""
            }${hours ? `, ${hours}` : ""}`;
          }),
          "",
        ]
      : []),
    `View or change your registration (before the deadline): ${manageUrl}`,
    "",
    ...(waiver ? [`Waiver you signed (version ${waiver.version})`, "", waiver.text, ""] : []),
    `Questions? Reply to this email or send an email to ${contactEmail}.`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  return { subject, html, text };
}

export interface SignInLinkInput {
  year: string;
  url: string;
  contactEmail: string;
}

/**
 * The email-link sign-in message.
 *
 * Says plainly that it was requested, and that an unrequested one can be
 * ignored — a bare "click here to sign in" from an address somebody has never
 * corresponded with is indistinguishable from phishing, and this one arrives
 * before any relationship exists.
 */
export function signInLink({ year, url, contactEmail }: SignInLinkInput): MailContent {
  return {
    subject: `Your sign-in link — ${BRAND.name} ${year}`,
    html: shell(
      "Your sign-in link",
      `<p style="margin:0 0 18px">Use the link below to register for ${BRAND.name} ${escapeHtml(year)}, or to change a registration you have already made. It expires in an hour and can be used once.</p>
<p style="margin:0 0 22px"><a href="${escapeHtml(url)}" style="display:inline-block;background:${MAIL_STYLE.ink};color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none">Continue to registration</a></p>
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">If the button does not work, paste this into your browser:<br>${escapeHtml(url)}</p>
<p style="margin:18px 0 0;font-size:13px;color:${MAIL_STYLE.muted}">If you did not ask for this, you can ignore it — nothing has been created and no one has access to your email.</p>`,
      `Questions? Write to ${escapeHtml(contactEmail)}.`
    ),
    text: [
      "Your sign-in link",
      "",
      `Use the link below to register for ${BRAND.name} ${year}, or to change a registration you have already made.`,
      "It expires in an hour and can be used once.",
      "",
      url,
      "",
      "If you did not ask for this, you can ignore it - nothing has been created and no one has access to your email.",
      "",
      `Questions? Write to ${contactEmail}.`,
    ].join("\n"),
  };
}

export interface RosterLinkInput {
  year: string;
  dojoName: string;
  /** The portal's own address. The same for every dojo, and secret from nobody. */
  url: string;
  /** The address this was sent to, which is the one that will open the roster. */
  recipientEmail: string;
  deadline?: DateString;
  contactEmail: string;
}

/**
 * The dojo rep's way in.
 *
 * **Carries no credential**, which is the whole difference from the version
 * that stood here once. That one held a bearer token: forwarding it handed the
 * roster to whoever received it, so the message had to say so, and the app
 * could never afterwards say who had confirmed anything. Now the link is a
 * plain address and the credential is the recipient's own mailbox — so the one
 * thing this message must be clear about is which address to sign in with,
 * because a rep who types a different one will be told, correctly, that they
 * are not a contact.
 */
export function dojoRosterLink(input: RosterLinkInput): MailContent {
  const { year, dojoName, url, recipientEmail, deadline, contactEmail } = input;

  const deadlineLine = deadline
    ? `Please confirm by ${formatLong(deadline)}.`
    : "Please confirm by the registration deadline.";

  return {
    subject: `Confirm your dojo's registrations — ${dojoName} — ${BRAND.name} ${year}`,
    html: shell(
      "Confirm your dojo's registrations",
      `<p style="margin:0 0 14px">This page opens ${escapeHtml(dojoName)}'s roster for ${BRAND.name} ${escapeHtml(year)}. Check that everyone who should be entered is there, that they are in the right divisions, and say who needs placing on a team.</p>
<p style="margin:0 0 18px">${escapeHtml(deadlineLine)}</p>
<p style="margin:0 0 22px"><a href="${escapeHtml(url)}" style="display:inline-block;background:${MAIL_STYLE.ink};color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none">Open the roster</a></p>
<p style="margin:0 0 14px;font-size:13px;color:${MAIL_STYLE.muted}">If the button does not work, paste this into your browser:<br>${escapeHtml(url)}</p>
<p style="margin:0 0 10px;font-size:13px;color:${MAIL_STYLE.muted}">You will be asked for your email address and sent a sign-in link. Use <strong>${escapeHtml(recipientEmail)}</strong> — the address this message came to. There is no password.</p>
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">Save the link / email we sent: the URL never changes. Do not forward — they will be unable to access. If someone else should also have access, add them from the roster page or email us.</p>`,
      `Questions? Reply to this email or send an email to ${escapeHtml(contactEmail)}.`
    ),
    text: [
      "Confirm your dojo's registrations.",
      "",
      `This page opens ${dojoName}'s roster for ${BRAND.name} ${year}. Check that everyone who should be entered is there, that they are in the right divisions, and say who needs placing on a team.`,
      deadlineLine,
      "",
      url,
      "",
      `You will be asked for your email address and sent a sign-in link. Use ${recipientEmail} - the address this message came to. There is no password.`,
      "",
      "Save the link / email we sent: the URL never changes. Do not forward — they will be unable to access. If someone else should also have access, add them from the roster page or email us.",
      "",
      `Questions? Write to ${contactEmail}.`,
    ].join("\n"),
  };
}

export interface ContactAddedInput {
  year: string;
  dojoName: string;
  addedName: string;
  addedEmail: string;
  byName: string;
  byEmail: string;
  totalContacts: number;
  dojosUrl: string;
}

/**
 * Told to the organizers when a rep grants somebody else access to their roster.
 *
 * A notification, not an approval — the organizer asked for delegation that does
 * not wait on them (*"not a blocker"*), and a request queue would put them back
 * in the 9pm phone call this was meant to remove. What it does buy is that
 * nobody grants access to a list of names, ages and minors without an organizer
 * hearing about it the same minute, with a link to the screen where it can be
 * undone.
 */
export function dojoContactAdded(input: ContactAddedInput): MailContent {
  const { year, dojoName, addedName, addedEmail, byName, byEmail, totalContacts, dojosUrl } = input;

  const line = `${byName} <${byEmail}> gave ${addedName} <${addedEmail}> access to ${dojoName}'s roster for ${BRAND.name} ${year}.`;
  const count = `${dojoName} now has ${totalContacts} contact${totalContacts === 1 ? "" : "s"} with roster access.`;

  return {
    subject: `${dojoName} added a roster contact — ${addedEmail}`,
    html: shell(
      "A dojo added a roster contact",
      `<p style="margin:0 0 14px">${escapeHtml(line)}</p>
<p style="margin:0 0 18px">${escapeHtml(count)} They can see every entrant from that dojo — names, ages, who is a minor, who has paid and what they ordered for lunch.</p>
<p style="margin:0 0 22px"><a href="${escapeHtml(dojosUrl)}" style="display:inline-block;background:${MAIL_STYLE.ink};color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none">Open Dojos</a></p>
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">Nothing needs doing. Remove them on that screen if they should not have it.</p>`,
      "Sent automatically because a dojo contact added a co-lead."
    ),
    text: [
      line,
      "",
      `${count} They can see every entrant from that dojo - names, ages, who is a minor, who has paid and what they ordered for lunch.`,
      "",
      dojosUrl,
      "",
      "Nothing needs doing. Remove them on that screen if they should not have it.",
    ].join("\n"),
  };
}

export interface FlagRaisedInput {
  year: string;
  dojoName: string;
  /** Whose entry it is. */
  participantName: string;
  /** "In the wrong division" — the label, not the stored kind. */
  kind: string;
  message: string;
  byName: string;
  byEmail: string;
  /** Straight to the queue that resolves it, not to a list to search. */
  queueUrl: string;
}

/**
 * A dojo rep reported something wrong with one of their entries.
 *
 * The one thing a rep can *ask of the organizers* from the portal, and until
 * 2026-08-24 it arrived nowhere: `raiseFlag` wrote the flag and an audit entry,
 * and the only way to learn of it was to open `/admin/registrations` and notice.
 * A club that reports a wrong division in February and hears nothing has been
 * given a suggestion box with no back.
 *
 * Says what it is and links to the queue that clears it, because the reply a rep
 * is waiting for is somebody resolving it rather than an answer to this mail.
 */
export function flagRaised(input: FlagRaisedInput): MailContent {
  const { year, dojoName, participantName, kind, message, byName, byEmail, queueUrl } = input;

  const line = `${byName} <${byEmail}> of ${dojoName} reported an issue with ${participantName}'s entry for ${BRAND.name} ${year}.`;

  return {
    subject: `${dojoName}: ${kind} — ${participantName}`,
    html: shell(
      "A dojo reported an issue",
      `<p style="margin:0 0 14px">${escapeHtml(line)}</p>
<p style="margin:0 0 6px;font-weight:600">${escapeHtml(kind)}</p>
<p style="margin:0 0 18px;padding:10px 12px;background:#f4f4f2;border-radius:6px">${escapeHtml(message)}</p>
<p style="margin:0 0 22px"><a href="${escapeHtml(queueUrl)}" style="display:inline-block;background:${MAIL_STYLE.ink};color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none">Open the queue</a></p>
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">The dojo sees this as open on their roster until somebody resolves it there.</p>`,
      "Sent automatically because a dojo rep reported an issue."
    ),
    text: [
      line,
      "",
      kind,
      message,
      "",
      queueUrl,
      "",
      "The dojo sees this as open on their roster until somebody resolves it there.",
    ].join("\n"),
  };
}

export interface WaiverRequestedInput {
  year: string;
  /** Whose entry it is — the person being asked to sign. */
  participantName: string;
  dojoName: string;
  /** The rep who entered them, so the recipient knows why this arrived. */
  byName: string;
  /** `/register/manage`, where signing in with this address finds the entry. */
  manageUrl: string;
  /** The address the entry carries, which is the one that will find it. */
  recipientEmail: string;
  contactEmail: string;
}

/**
 * Somebody's club entered them, and only they can sign.
 *
 * The counterpart to `dojoEntryWaiver: "electronic"`, and the reason that mode
 * is worth having: the rep supplies the answers, and the signature is made by
 * the person it binds, from their own browser, against an address they have
 * proved they control. Nothing about it is delegated.
 *
 * Two things this message must get right, and they are the same two the roster
 * link learned:
 *
 *   - **Which address to sign in with.** The entry is found by the address on
 *     it. A recipient who types a different one is told, correctly, that there
 *     is nothing there.
 *   - **Why it arrived at all.** Somebody who did not ask to be registered has
 *     received an email about a registration, and naming the club and the
 *     person who made it is the difference between that reading as a club
 *     secretary being organised and reading as a phishing attempt.
 *
 * It carries **no credential and no token** — a plain address, exactly as
 * `dojoRosterLink` does since the portal stopped using bearer links. Forwarding
 * it grants nothing.
 */
export function waiverRequested(input: WaiverRequestedInput): MailContent {
  const { year, participantName, dojoName, byName, manageUrl, recipientEmail, contactEmail } =
    input;

  const why = `${escapeHtml(byName)} of ${escapeHtml(dojoName)} has entered ${escapeHtml(participantName)} for ${BRAND.name} ${escapeHtml(year)}.`;
  const whyText = `${byName} of ${dojoName} has entered ${participantName} for ${BRAND.name} ${year}.`;

  return {
    subject: `Sign your waiver — ${BRAND.name} ${year}`,
    html: shell(
      "One thing left: your waiver",
      `<p style="margin:0 0 14px">${why} Everything else is done — this is the one part your club cannot do for you.</p>
<p style="margin:0 0 18px">The waiver has to be signed by the person it covers, or by a parent or guardian for anyone under 18. Until it is signed the entry is marked unsigned, and it is checked before anyone steps on the floor.</p>
<p style="margin:0 0 22px"><a href="${escapeHtml(manageUrl)}" style="display:inline-block;background:${MAIL_STYLE.ink};color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none">Read and sign the waiver</a></p>
<p style="margin:0 0 14px;font-size:13px;color:${MAIL_STYLE.muted}">If the button does not work, paste this into your browser:<br>${escapeHtml(manageUrl)}</p>
<p style="margin:0 0 10px;font-size:13px;color:${MAIL_STYLE.muted}">You will be asked for your email address and sent a sign-in link. Use <strong>${escapeHtml(recipientEmail)}</strong> — the address this message came to, and the one your entry is under. There is no password to make.</p>
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">You can check your divisions, days and meals on the same page, and change them while registration is open.</p>`,
      `Not expecting this? Write to ${escapeHtml(contactEmail)} and we will remove the entry.`
    ),
    text: [
      "One thing left: your waiver.",
      "",
      `${whyText} Everything else is done - this is the one part your club cannot do for you.`,
      "",
      "The waiver has to be signed by the person it covers, or by a parent or guardian for anyone under 18. Until it is signed the entry is marked unsigned, and it is checked before anyone steps on the floor.",
      "",
      manageUrl,
      "",
      `You will be asked for your email address and sent a sign-in link. Use ${recipientEmail} - the address this message came to, and the one your entry is under. There is no password to make.`,
      "",
      "You can check your divisions, days and meals on the same page, and change them while registration is open.",
      "",
      `Not expecting this? Write to ${contactEmail} and we will remove the entry.`,
    ].join("\n"),
  };
}

export interface EditedInput {
  year: string;
  participantName: string;
  changes: { field: string; from: string; to: string }[];
  /** Set when the change increased what is owed and a top-up is due. */
  amountDueCents?: Cents;
  payUrl?: string;
  /** Set when the change reduced the total. Refunds are never automatic. */
  refundDueCents?: Cents;
  manageUrl: string;
  contactEmail: string;
}

/**
 * Sent whenever a registration changes, whoever changed it.
 *
 * Including when an organizer made the change rather than the registrant. A
 * silent edit to somebody's division is how a competitor turns up on the wrong
 * court, and the diff is the whole point of the message.
 */
export function registrationEdited(input: EditedInput): MailContent {
  const { year, participantName, changes, amountDueCents, payUrl, refundDueCents, manageUrl, contactEmail } =
    input;

  const changesHtml = changes
    .map(
      (c) => `<tr>
<td style="padding:4px 12px 4px 0;color:${MAIL_STYLE.muted};vertical-align:top">${escapeHtml(c.field)}</td>
<td style="padding:4px 0"><span style="text-decoration:line-through;color:${MAIL_STYLE.muted}">${escapeHtml(c.from)}</span> → <strong>${escapeHtml(c.to)}</strong></td>
</tr>`
    )
    .join("");

  const owed = amountDueCents
    ? `<p style="margin:18px 0 0">This change adds <strong>${formatCents(amountDueCents)}</strong>. Please pay ASAP to complete your registration change.${
        payUrl ? ` <a href="${escapeHtml(payUrl)}" style="color:${MAIL_STYLE.accent}">Pay the difference</a>.` : ""
      }</p>`
    : "";

  // Deliberately does not promise a date. Refunds are made by hand in PayPal
  // by an organizer, and a confident "within 5 days" in an automated email is
  // a promise the app cannot keep.
  const refund = refundDueCents
    ? `<p style="margin:18px 0 0">This change reduces your total by <strong>${formatCents(refundDueCents)}</strong>. We will arrange the refund and confirm by email separately.</p>`
    : "";

  return {
    subject: `Registration updated — ${participantName} — ${BRAND.name} ${year}`,
    html: shell(
      "Your registration has been updated",
      `<p style="margin:0 0 14px">The registration for <strong>${escapeHtml(participantName)}</strong> has changed:</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${changesHtml}</table>
${owed}${refund}
<p style="margin:22px 0 0"><a href="${escapeHtml(manageUrl)}" style="color:${MAIL_STYLE.accent}">View your registration</a></p>
<p style="margin:14px 0 0;font-size:13px;color:${MAIL_STYLE.muted}">If you did not expect this, reply to this email so that we can fix it.</p>`,
      `Questions? Reply to this email or send an email to ${escapeHtml(contactEmail)}.`
    ),
    text: [
      `The registration for ${participantName} has changed:`,
      "",
      ...changes.map((c) => `  ${c.field}: ${c.from} -> ${c.to}`),
      "",
      amountDueCents ? `This change adds ${formatCents(amountDueCents)}. Please pay ASAP to complete your registration change.` : "",
      payUrl ? `Pay the difference: ${payUrl}` : "",
      refundDueCents
        ? `This change reduces your total by ${formatCents(refundDueCents)}. We will arrange the refund and confirm by email separately.`
        : "",
      "",
      `View your registration: ${manageUrl}`,
      "",
      "If you did not expect this, reply to this email so that we can fix it.",
      `Questions? Write to ${contactEmail}.`,
    ]
      .filter((line) => line !== "")
      .join("\n"),
  };
}

export interface InvoiceInput {
  year: string;
  /** Whose entry or entries this covers. */
  participantNames: string[];
  amountCents: Cents;
  lineItems: LineItem[];
  payUrl: string;
  /** True when this is the difference an edit created rather than a first bill. */
  isTopUp: boolean;
  /** Set when this is not the first time it has been sent. */
  previouslySentOn?: DateString;
  contactEmail: string;
}

/**
 * A request to pay for something already registered.
 *
 * Sent by an organizer rather than by the app, which is why it is a separate
 * message from the confirmation: a confirmation is a receipt for money that has
 * arrived, and this is a bill for money that has not. Conflating them produces
 * the worst version of both — a receipt somebody cannot reconcile, or a demand
 * that reads like a thank-you.
 *
 * It never says "or your entry will be cancelled". Whether an unpaid entry is
 * cancelled is a decision an organizer makes on the desk, with a refund position
 * and a reason, and a threat an automated email has no authority to make is a
 * threat that gets tested.
 *
 * A second sending says when the first went, because the commonest reason for a
 * chase is that the first one is in a spam folder and saying so is what makes
 * somebody go and look.
 */
export function invoiceDue(input: InvoiceInput): MailContent {
  const {
    year,
    participantNames,
    amountCents,
    lineItems,
    payUrl,
    isTopUp,
    previouslySentOn,
    contactEmail,
  } = input;

  const who = participantNames.filter(Boolean);
  const heading = isTopUp ? "There is a difference to pay" : "Your registration is not paid for yet";

  const opening = isTopUp
    ? `A change to ${who.length ? escapeHtml(who.join(" and ")) : "your"} registration for ${BRAND.name} ${escapeHtml(year)} left a difference of <strong>${formatCents(amountCents)}</strong> to pay.`
    : `${who.length ? escapeHtml(who.join(" and ")) : "Your"} registration for ${BRAND.name} ${escapeHtml(year)} is recorded, and <strong>${formatCents(amountCents)}</strong> is still outstanding.`;

  const itemsHtml = lineItems.length
    ? `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 14px">
${lineItems.map((l) => lineRow(l.quantity > 1 ? `${l.label} ×${l.quantity}` : l.label, l.amountCents)).join("")}
${lineRow("Due now", amountCents, true)}
</table>`
    : `<table style="width:100%;border-collapse:collapse;font-size:16px;margin:0 0 14px">
${lineRow("Due now", amountCents, true)}
</table>`;

  const again = previouslySentOn
    ? `<p style="margin:0 0 14px;font-size:13px;color:${MAIL_STYLE.muted}">We sent this on ${escapeHtml(formatLong(previouslySentOn))} as well — it may have gone to a spam folder.</p>`
    : "";

  return {
    subject: isTopUp
      ? `${formatCents(amountCents)} to pay after a change — ${BRAND.name} ${year}`
      : `${formatCents(amountCents)} outstanding — ${BRAND.name} ${year}`,
    html: shell(
      heading,
      `<p style="margin:0 0 14px">${opening}</p>
${again}${itemsHtml}
<p style="margin:0 0 20px"><a href="${escapeHtml(payUrl)}" style="display:inline-block;background:${MAIL_STYLE.ink};color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none">Pay ${formatCents(amountCents)}</a></p>
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">If the button does not work, paste this into your browser:<br>${escapeHtml(payUrl)}</p>
<p style="margin:14px 0 0;font-size:13px;color:${MAIL_STYLE.muted}">If you think this is wrong, or you have already paid, reply to this email rather than paying again.</p>`,
      `Questions? Reply to this email or send an email to ${escapeHtml(contactEmail)}.`
    ),
    text: [
      isTopUp
        ? `A change to ${who.join(" and ") || "your"} registration for ${BRAND.name} ${year} left a difference of ${formatCents(amountCents)} to pay.`
        : `${who.join(" and ") || "Your"} registration for ${BRAND.name} ${year} is recorded, and ${formatCents(amountCents)} is still outstanding.`,
      previouslySentOn
        ? `We sent this on ${formatLong(previouslySentOn)} as well - it may have gone to a spam folder.`
        : "",
      "",
      ...lineItems.map(
        (l) =>
          `  ${l.quantity > 1 ? `${l.label} x${l.quantity}` : l.label}  ${formatCents(l.amountCents)}`
      ),
      `Due now  ${formatCents(amountCents)}`,
      "",
      `Pay: ${payUrl}`,
      "",
      "If you think this is wrong, or you have already paid, reply to this email rather than paying again.",
      `Questions? Write to ${contactEmail}.`,
    ]
      .filter((line) => line !== "")
      .join("\n"),
  };
}

export interface WithdrawnInput {
  year: string;
  participantName: string;
  /** `cancelled` owes a refund; `withdrawn` is a drop after the deadline. */
  kind: "cancelled" | "withdrawn";
  refundDueCents?: Cents;
  contactEmail: string;
}

/**
 * Sent when an organizer ends somebody's entry.
 *
 * A confirmation, not an explanation. The organizer's reason — "her dojo rep
 * says she is injured" — is recorded on the registration and in the audit log
 * and is deliberately **not** quoted here: it is a working note about a person,
 * written to be read by the four people running the tournament, and mailing it
 * back to them turns every candid note into a message the organizer has to
 * phrase for its subject. What the registrant needs is the fact, the money, and
 * a way to say "that is wrong" — which is the last line.
 *
 * It never promises a refund date. An organizer sends refunds by hand in PayPal,
 * and `refundRecorded` is the message that says the money has actually gone.
 */
export function registrationWithdrawn(input: WithdrawnInput): MailContent {
  const { year, participantName, kind, refundDueCents, contactEmail } = input;

  const heading = kind === "cancelled" ? "Your registration has been cancelled" : "You have been withdrawn";
  const opening =
    kind === "cancelled"
      ? `The registration for <strong>${escapeHtml(participantName)}</strong> for ${BRAND.name} ${escapeHtml(year)} has been cancelled.`
      : `<strong>${escapeHtml(participantName)}</strong> has been withdrawn from ${BRAND.name} ${escapeHtml(year)}.`;

  const money = refundDueCents
    ? `<p style="margin:0 0 14px">A refund of <strong>${formatCents(refundDueCents)}</strong> has been requested. Sensei will review and once confirmed, we will email you separately.</p>`
    : `<p style="margin:0 0 14px;color:${MAIL_STYLE.muted}">No further actions needed. Sorry to miss you this year!</p>`;

  return {
    subject:
      kind === "cancelled"
        ? `Registration cancelled — ${participantName} — ${BRAND.name} ${year}`
        : `Withdrawn — ${participantName} — ${BRAND.name} ${year}`,
    html: shell(
      heading,
      `<p style="margin:0 0 14px">${opening}</p>
${money}
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">If this is not what you expected, reply to this email and we will put it right.</p>`,
      `Questions? Reply to this email or send an email to ${escapeHtml(contactEmail)}.`
    ),
    text: [
      kind === "cancelled"
        ? `The registration for ${participantName} for ${BRAND.name} ${year} has been cancelled.`
        : `${participantName} has been withdrawn from ${BRAND.name} ${year}.`,
      "",
      refundDueCents
        ? `A refund of ${formatCents(refundDueCents)} has been requested. Sensei will review and once confirmed, we will email you separately.`
        : "No further actions needed. Sorry to miss you this year!",
      "",
      "If this is not what you expected, reply to this email and we will put it right.",
      `Questions? Write to ${contactEmail}.`,
    ]
      .filter((line) => line !== "")
      .join("\n"),
  };
}

export interface ReinstatedInput {
  year: string;
  participantName: string;
  /** Set when a top-up or the original cart is still unpaid. */
  amountDueCents?: Cents;
  manageUrl: string;
  contactEmail: string;
}

/**
 * Sent when an organizer puts a cancelled entry back.
 *
 * Says plainly whether money is outstanding, because that is the case where
 * reinstating alone is not enough: a cart voided when they dropped out stays
 * void, so the entry is live again and unpaid, and somebody has to be asked.
 */
export function registrationReinstated(input: ReinstatedInput): MailContent {
  const { year, participantName, amountDueCents, manageUrl, contactEmail } = input;

  const owed = amountDueCents
    ? `<p style="margin:0 0 14px">There is <strong>${formatCents(amountDueCents)}</strong> still to pay. An organizer will send you the invoice.</p>`
    : "";

  return {
    subject: `Registration reinstated — ${participantName} — ${BRAND.name} ${year}`,
    html: shell(
      "Your registration is back",
      `<p style="margin:0 0 14px">The registration for <strong>${escapeHtml(participantName)}</strong> for ${BRAND.name} ${escapeHtml(year)} has been reinstated. Everything you had chosen — days, divisions and meals — is as it was.</p>
${owed}
<p style="margin:22px 0 0"><a href="${escapeHtml(manageUrl)}" style="color:${MAIL_STYLE.accent}">View your registration</a></p>`,
      `Questions? Reply to this email or send an email to ${escapeHtml(contactEmail)}.`
    ),
    text: [
      `The registration for ${participantName} for ${BRAND.name} ${year} has been reinstated.`,
      "Everything you had chosen - days, divisions and meals - is as it was.",
      "",
      amountDueCents
        ? `There is ${formatCents(amountDueCents)} still to pay. An organizer will send you the invoice.`
        : "",
      "",
      `View your registration: ${manageUrl}`,
      "",
      `Questions? Write to ${contactEmail}.`,
    ]
      .filter((line) => line !== "")
      .join("\n"),
  };
}

export interface RefundRecordedInput {
  year: string;
  participantName: string;
  amountCents: Cents;
  reason: string;
  contactEmail: string;
}

/** Sent when an organizer records a refund they have actually made. */
export function refundRecorded(input: RefundRecordedInput): MailContent {
  const { year, participantName, amountCents, reason, contactEmail } = input;
  return {
    subject: `Refund of ${formatCents(amountCents)} — ${BRAND.name} ${year}`,
    html: shell(
      "Your refund has been sent",
      `<p style="margin:0 0 14px">A refund of <strong>${formatCents(amountCents)}</strong> for ${escapeHtml(participantName)} has been sent back to the card or account you paid with.</p>
<p style="margin:0 0 14px;color:${MAIL_STYLE.muted}">${escapeHtml(reason)}</p>
<p style="margin:0;font-size:13px;color:${MAIL_STYLE.muted}">It can take a few days to appear on your statement, depending on your bank.</p>`,
      `Questions? Reply to this email or send an email to ${escapeHtml(contactEmail)}.`
    ),
    text: [
      `A refund of ${formatCents(amountCents)} for ${participantName} has been sent back to the card or account you paid with.`,
      "",
      reason,
      "",
      "It can take a few days to appear on your statement, depending on your bank.",
      "",
      `Questions? Write to ${contactEmail}.`,
    ].join("\n"),
  };
}

/** Re-exported so callers do not reach past this module for a date. */
export type { DateString };
