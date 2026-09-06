import { formatCents } from "@/lib/pricing";
import { isRedacted } from "@/lib/redaction";
import type { AuditLogEntry, Cart, MailLogEntry, Registration } from "@/types";

/**
 * "Tell me everything you hold about me", answered as a document.
 *
 * The right to ask is in the GDPR, in most of the US state statutes, and in
 * every privacy notice that promises somebody a contact address. Until this
 * existed the honest answer was *an organizer will read the console for you*,
 * which is not an answer anybody can rely on and not one that can be given
 * twice the same way.
 *
 * **This is not the CSV export.** The CSV is an organizer's working file: many
 * people, one row each, the columns a desk needs. This is one person, every
 * field, in words, plus the two things a working file never carries — where
 * their data went after it left, and what the app cannot remove. Those are the
 * parts a subject-access answer is actually required to contain, and the parts
 * an organizer improvising from a spreadsheet would leave out.
 *
 * Pure, and checked by `npm run verify:subject-access`. It receives documents
 * that are already loaded and decides only what to say about them.
 */

export interface ReportRow {
  label: string;
  value: string;
}

export interface ReportSection {
  title: string;
  /** Why this section exists, when a reader would otherwise wonder. */
  note?: string;
  rows: ReportRow[];
}

export interface DataRecipient {
  name: string;
  what: string;
  retention: string;
}

export interface SubjectAccessReport {
  generatedAt: string;
  generatedBy: string;
  subject: string;
  registrationId: string;
  year: string;
  redacted: boolean;
  sections: ReportSection[];
  recipients: DataRecipient[];
  limits: string[];
}

/** Anything absent is said to be absent, rather than left out of the report. */
const NOT_HELD = "not held";

function row(label: string, value: unknown): ReportRow {
  if (value === undefined || value === null || value === "") return { label, value: NOT_HELD };
  if (typeof value === "boolean") return { label, value: value ? "yes" : "no" };
  if (Array.isArray(value)) {
    return { label, value: value.length ? value.join(", ") : NOT_HELD };
  }
  return { label, value: String(value) };
}

export interface SubjectAccessInput {
  registration: Registration;
  carts: Cart[];
  audit: AuditLogEntry[];
  mail: MailLogEntry[];
  /** Names rather than ids, resolved by the caller — this file reads no store. */
  dojoName?: string;
  divisionNames: { individual?: string; team?: string };
  /** Whether address autocomplete is configured. Changes who received data. */
  geocoder: "google" | "fallback" | "off";
  generatedAt: string;
  generatedBy: string;
}

export function buildSubjectAccessReport(input: SubjectAccessInput): SubjectAccessReport {
  const r = input.registration;
  const redacted = isRedacted(r);

  const sections: ReportSection[] = [
    {
      title: "Who this is about",
      rows: [
        row("Name", `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim()),
        row("Email", r.email),
        row("Phone", r.phone),
        row(
          "Address",
          [
            r.address?.street1,
            r.address?.street2,
            r.address?.city,
            r.address?.state,
            r.address?.postalCode,
            r.address?.country,
          ]
            .filter(Boolean)
            .join(", ")
        ),
        row("Date of birth", r.dateOfBirth),
        row("Age band", r.age?.label),
        row("Gender", r.gender),
        row("Counted as a minor", r.isMinor),
      ],
    },
    {
      title: "Guardian",
      note: "Collected only for a participant under 18.",
      rows: r.guardian
        ? [
            row("Name", `${r.guardian.firstName ?? ""} ${r.guardian.lastName ?? ""}`.trim()),
            row("Email", r.guardian.email),
            row("Phone", r.guardian.phone),
            row("Relationship", r.guardian.relationship),
          ]
        : [{ label: "Guardian", value: NOT_HELD }],
    },
    {
      title: "Taking part",
      rows: [
        row("Dojo", input.dojoName ?? r.dojoId),
        row("Dojo as typed", r.dojoNameRaw),
        row("Rank", [r.rank?.title, r.rank?.grade].filter(Boolean).join(" ")),
        row("Individual division", input.divisionNames.individual),
        row("Team division", input.divisionNames.team),
        row("Team preference", r.teamPreference),
        row("Days", r.dayIds),
        row("Meals", (r.meals ?? []).map((m) => m.optionId ?? m.priceItemId)),
        row("Status", r.status),
        row("Withdrawn", r.withdrawal ? `${r.withdrawal.reason ?? ""}`.trim() || "yes" : false),
        row("Notes they wrote", r.notes),
      ],
    },
    {
      title: "Waiver",
      note:
        "Kept the longest of anything here. Where a minor signed, the period a " +
        "claim can be brought may not start until they turn 18.",
      rows: r.waiver
        ? [
            row("Signed", r.waiver.signedAt),
            row("Method", r.waiver.method ?? "electronic"),
            row("Signature as typed", r.waiver.signedName),
            row("Signed by a guardian", r.waiver.signedByGuardian),
            row("IP address recorded", r.waiver.ipAddress),
            row("Browser recorded", r.waiver.userAgent),
            row("Version of the terms", r.waiver.version),
          ]
        : [{ label: "Waiver", value: NOT_HELD }],
    },
    {
      title: "Payments",
      note:
        "Amounts only. No card number is stored, transmitted or logged by this " +
        "system at any point — the payment is taken by PayPal.",
      rows: input.carts.length
        ? input.carts.flatMap((cart) => [
            row(`Cart ${cart.id} — total`, formatCents(cart.totalCents)),
            row(`Cart ${cart.id} — status`, cart.status),
            row(`Cart ${cart.id} — created`, cart.createdAt),
          ])
        : [{ label: "Payments", value: NOT_HELD }],
    },
    {
      title: "Emails sent to them",
      note: "Subject and outcome. Message bodies are not kept.",
      rows: input.mail.length
        ? input.mail.map((m) => ({
            label: m.createdAt,
            value: `${m.subject} — ${m.status}${m.error ? ` (${m.error})` : ""}`,
          }))
        : [{ label: "Emails", value: NOT_HELD }],
    },
    {
      title: "Changes recorded about them",
      note:
        "The audit log. It is append-only: entries here can be emptied of " +
        "personal data but never removed.",
      rows: input.audit.length
        ? input.audit.map((entry) => ({
            label: entry.createdAt,
            value: `${entry.action} by ${entry.actor}${
              entry.changes?.length
                ? ` — ${entry.changes.map((c) => c.field).join(", ")}`
                : ""
            }`,
          }))
        : [{ label: "Changes", value: NOT_HELD }],
    },
  ];

  if (redacted) {
    sections.unshift({
      title: "This record has been redacted",
      // The legend at the top of the report tells an unredacted reader that
      // "not held" means never collected. On a redacted record that is no
      // longer the whole truth: a field the type marks optional is *removed*
      // rather than tombstoned — Firestore is not asked to store a marker
      // where it can store nothing — so it comes back looking identical to one
      // nobody ever filled in. Saying so here is the alternative to either
      // storing junk or letting the report quietly overstate what was never
      // collected.
      note:
        `Personal data was removed on ${r.redactedAt}` +
        `${r.redactedBy ? ` by ${r.redactedBy}` : ""}. On this record, ` +
        `"[redacted]" marks a field that was emptied, and "${NOT_HELD}" means ` +
        `either that it was never filled in or that it was removed outright — ` +
        `the two cannot be told apart afterwards, which is the point of ` +
        `removing it. The list of what redaction takes is in ` +
        `docs/DATA-RETENTION.md.`,
      rows: [],
    });
  }

  return {
    generatedAt: input.generatedAt,
    generatedBy: input.generatedBy,
    subject: `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || r.id,
    registrationId: r.id,
    year: r.year,
    redacted,
    sections,
    recipients: recipientsFor(input),
    limits: LIMITS,
  };
}

/**
 * Who else received this person's data.
 *
 * A subject-access answer that lists only what is in the database is a wrong
 * answer: the question is what was done with the data, and three third parties
 * receive it in ordinary operation. Their retention is theirs, and deleting
 * the Firestore document does not reach any of them — which is a fact the
 * person asking is entitled to be told rather than left to discover.
 */
function recipientsFor(input: SubjectAccessInput): DataRecipient[] {
  const list: DataRecipient[] = [
    {
      name: "The mail provider",
      what: "Email address, and the rendered message.",
      retention: "Set by the provider's own policy, not by this system.",
    },
  ];

  if (input.carts.length) {
    list.push({
      name: "PayPal",
      what: "Payer name, email, and often a billing address, per transaction.",
      retention:
        "As long as PayPal keeps transaction records. No card details ever reach this system.",
    });
  }

  if (input.geocoder !== "off") {
    list.push({
      name:
        input.geocoder === "google"
          ? "Google Places"
          : "The US Census geocoder, then Nominatim",
      what:
        "What was typed into the address field while the form was being filled in — " +
        "a partial home address. Sent from the server, not the browser.",
      retention: "Set by that service. Address autocomplete can be turned off entirely.",
    });
  }

  return list;
}

/**
 * What this report cannot see, said in the report rather than discovered later.
 *
 * Every one of these is a place the data genuinely is, and a reader who is
 * given a clean-looking document without them has been given a misleading one.
 */
const LIMITS: string[] = [
  "Backups. If point-in-time recovery or scheduled exports are switched on for this project, a document removed today stays readable in the backup until it ages out.",
  "The sign-in account. An email address and its sign-in timestamps exist in Firebase Authentication, and are removed separately from anything shown here.",
  "Exports already taken. A CSV or a printed roster that has left the system is outside it permanently.",
  "The mail provider's own logs, which this report can describe but not read.",
];

/** The report as a plain-text document, which is what gets handed over. */
export function renderSubjectAccessReport(report: SubjectAccessReport): string {
  const lines: string[] = [
    `Personal data held — ${report.subject}`,
    `Event year: ${report.year}`,
    `Registration: ${report.registrationId}`,
    `Prepared: ${report.generatedAt} by ${report.generatedBy}`,
    "",
    `"${NOT_HELD}" means this system never held that field. "[redacted]" means it did, and the value was deliberately removed.`,
    "",
  ];

  for (const section of report.sections) {
    lines.push(`## ${section.title}`);
    if (section.note) lines.push(`   ${section.note}`);
    for (const r of section.rows) lines.push(`   ${r.label}: ${r.value}`);
    lines.push("");
  }

  lines.push("## Who else has received this data");
  for (const recipient of report.recipients) {
    lines.push(`   ${recipient.name}`);
    lines.push(`      What: ${recipient.what}`);
    lines.push(`      Kept: ${recipient.retention}`);
  }
  lines.push("");

  lines.push("## What this report cannot see");
  for (const limit of report.limits) lines.push(`   - ${limit}`);
  lines.push("");

  return lines.join("\n");
}
