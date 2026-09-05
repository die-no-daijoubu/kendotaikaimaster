import "server-only";

import { mailPause, tournamentRef } from "@/lib/config";
import { heldByPause } from "@/lib/mail-policy";
import type { MailContent } from "@/lib/mail-templates";
import type { MailFlow, MailLogEntry } from "@/types";

/**
 * Sending mail, and remembering that we did.
 *
 * Two rules, both learned from the shape of the thing rather than from this
 * codebase:
 *
 * 1. **A send never fails the work that triggered it.** A confirmation email
 *    that bounces must not roll back a payment that succeeded. Every function
 *    here resolves; none throws. The caller finds out through the return value
 *    if it cares, and mostly it should not.
 *
 * 2. **Every attempt is logged, successful or not.** `mailLog` is how an
 *    organizer answers "did she ever get her confirmation?" three weeks later,
 *    which is a question that gets asked every year and cannot be answered by
 *    looking at a mailbox nobody owns.
 *
 * Resend is called over plain HTTP rather than through its SDK. One fetch
 * against a stable, documented endpoint is less to keep working than a
 * dependency, and it keeps the failure surface visible.
 */

const ENDPOINT = "https://api.resend.com/emails";

export interface SendInput {
  to: string;
  content: MailContent;
  flow: MailFlow;
  /** Registration or cart id, so the log can be traced back to a person. */
  relatedDoc?: string;
  /** Blind copy to the organizers. Used for confirmations, not for sign-ins. */
  bcc?: string;
  year: string;
}

export type SendResult =
  | { sent: true; id?: string }
  | { sent: false; error: string; configured: boolean; paused?: true };

interface MailConfig {
  apiKey: string;
  from: string;
  replyTo?: string;
}

/**
 * Missing configuration is a *state*, not an exception.
 *
 * Local development has no Resend key and should still be able to complete a
 * registration end to end. The log records "not configured" so the gap is
 * visible on the dashboard rather than looking like a delivery failure.
 */
function config(): MailConfig | null {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!apiKey || !from) return null;
  return { apiKey, from, replyTo: process.env.MAIL_REPLY_TO };
}

export function mailConfigured(): boolean {
  return config() !== null;
}

export async function sendMail(input: SendInput): Promise<SendResult> {
  const { to, content, flow, relatedDoc, bcc, year } = input;

  /**
   * Held rather than sent — checked **before** anything else.
   *
   * Before the configuration check, before the fetch, and before any caller can
   * decide it knows better. `sendMail` is the only door to Resend in this
   * codebase (nothing else references the endpoint), so this one branch is the
   * whole of the switch.
   *
   * A pause may name flows it does not cover (`mailPaused.except`), so the
   * question is not "is mail paused" but "is *this* message held" — the two
   * stopped being the same thing when the exception list arrived, and
   * `heldByPause` is the only place that difference is decided.
   *
   * **The year goes with it**. An exception may be narrowed to
   * one year, so the same flow can be sending for the rehearsal and held for
   * the live tournament at the same moment. Every send already carries `year`
   * because `mailLog` is written under `tournaments/{year}`; nothing new had
   * to be threaded through to ask this.
   *
   * The entry is logged with its **body**, which ordinary mail never is: a
   * sign-in link is the message rather than a notice about one, and losing it
   * would make the two portals untestable while paused.
   */
  const paused = await mailPause();
  if (heldByPause(paused, flow, year)) {
    /*
     * Two reasons a message can be held here, and the log has to say which.
     *
     * `paused` used to be non-null whenever `heldByPause` was true, and this
     * line optional-chained it on the principle that the compiler could not see
     * that. It is no longer true at all: a rehearsal holds its own mail with no
     * pause in existence, so the honest message for that case is not "Mail is
     * paused" — an organizer reading that in the log would go looking for a
     * pause nobody set.
     */
    const result: SendResult = {
      sent: false,
      error: paused
        ? `Mail is paused${paused.note ? ` — ${paused.note}` : ""}`
        : "Rehearsal — mail is held unless a pause excepts the flow",
      configured: mailConfigured(),
      paused: true,
    };
    await log({ to, bcc, content, flow, relatedDoc, year, result });
    return result;
  }

  const cfg = config();

  if (!cfg) {
    const result: SendResult = {
      sent: false,
      error: "No RESEND_API_KEY or MAIL_FROM is configured",
      configured: false,
    };
    await log({ to, bcc, content, flow, relatedDoc, year, result });
    return result;
  }

  let result: SendResult;
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: cfg.from,
        to: [to],
        ...(bcc ? { bcc: [bcc] } : {}),
        ...(cfg.replyTo ? { reply_to: [cfg.replyTo] } : {}),
        subject: content.subject,
        html: content.html,
        text: content.text,
      }),
    });

    if (response.ok) {
      const body = (await response.json().catch(() => ({}))) as { id?: string };
      result = { sent: true, ...(body.id ? { id: body.id } : {}) };
    } else {
      // Resend puts a usable reason in the body — an unverified domain, a
      // suppressed address. Losing it and logging the status alone turns a
      // two-minute DNS fix into an afternoon.
      const body = await response.text().catch(() => "");
      result = {
        sent: false,
        error: `Resend returned ${response.status}: ${body.slice(0, 300)}`,
        configured: true,
      };
    }
  } catch (err) {
    result = {
      sent: false,
      error: err instanceof Error ? err.message : String(err),
      configured: true,
    };
  }

  await log({ to, bcc, content, flow, relatedDoc, year, result });
  return result;
}

/**
 * Whether this attempt was held rather than refused.
 *
 * Every caller that reports a send has to ask, because `sent: false` covers two
 * completely different things — "the address bounced" and "mail is off on
 * purpose" — and reporting the second as the first sends somebody to debug
 * Resend over a switch they threw themselves. It also, worse, writes "failed"
 * into an append-only audit log.
 */
export function wasHeld(result: SendResult): boolean {
  return result.sent === false && result.paused === true;
}

/**
 * "emailed to 2", "held for 2 — mail is paused", "emailed to 1, 1 failed".
 *
 * The one place the three outcomes are turned into a sentence, so a screen and
 * an audit note cannot describe the same attempt differently — which is exactly
 * what they did before this existed.
 */
export function describeSend(results: readonly SendResult[]): string {
  const sent = results.filter((r) => r.sent).length;
  const held = results.filter(wasHeld).length;
  const failed = results.length - sent - held;

  const parts: string[] = [];
  if (sent) parts.push(`emailed to ${sent}`);
  if (held) parts.push(`held for ${held} — mail is paused`);
  if (failed) parts.push(`${failed} failed`);
  return parts.join(", ") || "nobody to email";
}

/**
 * Append to `mailLog`.
 *
 * Swallows its own errors for the same reason `recordAudit` does: a log entry
 * that cannot be written is a lost note, and a payment rolled back because of
 * a lost note is a much worse outcome.
 */
async function log(entry: {
  to: string;
  bcc?: string;
  content: MailContent;
  flow: MailFlow;
  relatedDoc?: string;
  year: string;
  result: SendResult;
}): Promise<void> {
  try {
    await tournamentRef(entry.year)
      .collection("mailLog")
      .add({
        to: entry.to,
        ...(entry.bcc ? { bcc: entry.bcc } : {}),
        subject: entry.content.subject,
        flow: entry.flow,
        status: entry.result.sent ? "sent" : entry.result.paused ? "paused" : "error",
        ...(entry.result.sent ? {} : { error: entry.result.error }),
        // Only on a paused entry — see the note on `MailLogEntry.body`.
        ...(!entry.result.sent && entry.result.paused
          ? { body: { html: entry.content.html, text: entry.content.text } }
          : {}),
        ...(entry.relatedDoc ? { relatedDoc: entry.relatedDoc } : {}),
        createdAt: new Date().toISOString(),
      });
  } catch (err) {
    console.error("mail log write failed", err);
  }
}

/**
 * Everything the app has tried to send, newest first.
 *
 * Read by the admin dashboard, which is the only place anyone will ever look
 * for it.
 */
export async function recentMail(year: string, limit = 50): Promise<MailLogEntry[]> {
  try {
    const snap = await tournamentRef(year)
      .collection("mailLog")
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as MailLogEntry);
  } catch {
    return [];
  }
}

export interface MailSummary {
  sent: number;
  failed: number;
  /**
   * Held rather than sent, because mail is paused.
   *
   * Counted apart from `failed` deliberately. A paused message is not a
   * delivery problem and putting it in the failure count would either alarm
   * somebody or, worse, train them to ignore that number.
   */
  paused: number;
  /** Failures only, newest first — a send that worked needs no attention. */
  recentFailures: MailLogEntry[];
}

/**
 * `mailLog` has been writing since the first commit and nothing
 * has ever read it — exactly the state `audit` was in before The
 * question this answers is "did an ask get through", the same one a top-up
 * invoice already depends on to tell "asked and it bounced" apart from
 * "asked": read the note on `sendInvoice` in `lib/registration-admin.ts`.
 *
 * Totals come from `count()` aggregates rather than reading every document —
 * cheap regardless of how large the log gets, the same reasoning `setup-status.ts`
 * already uses for collection counts. Deliberately not a full page: what an
 * organizer needs from the dashboard is "is anything actually failing", not
 * every successful send — `recentMail` already exists for the full list if
 * that is ever wanted.
 *
 * **Needs the composite index in `firestore.indexes.json` deployed** —
 * `status` ASC, `createdAt` DESC — the same requirement `audit`'s equivalent
 * query had, and the same failure mode: until `firebase deploy --only
 * firestore:indexes` runs, the query throws and this falls back to zeros
 * rather than 500ing the dashboard. Not deployed as part of this change; see
 * CHANGELOG.
 */
export async function mailSummary(year: string): Promise<MailSummary> {
  const collection = tournamentRef(year).collection("mailLog");
  try {
    const [sentCount, failedCount, pausedCount, failedSnap] = await Promise.all([
      collection.where("status", "==", "sent").count().get(),
      collection.where("status", "==", "error").count().get(),
      collection.where("status", "==", "paused").count().get(),
      collection.where("status", "==", "error").orderBy("createdAt", "desc").limit(5).get(),
    ]);
    return {
      sent: sentCount.data().count,
      failed: failedCount.data().count,
      paused: pausedCount.data().count,
      recentFailures: failedSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as MailLogEntry),
    };
  } catch {
    return { sent: 0, failed: 0, paused: 0, recentFailures: [] };
  }
}
