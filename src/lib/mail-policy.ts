import { isRehearsalYear } from "@/lib/rehearsal";
import type { GlobalSettings, MailFlow } from "@/types";

/**
 * Whether a pause holds *this* message.
 *
 * A pause is not all-or-nothing any more. `mailPaused.except` names the flows
 * that go out anyway, and this is the one function that reads it — `sendMail`
 * asks, nothing else decides.
 *
 * It lives here rather than inline in `mail.ts` for the reason every other
 * predicate in this directory does: `mail.ts` is `server-only` and reaches
 * Firestore, so a branch written inside it cannot be checked without a server,
 * and the branch is the whole of the switch. Getting it backwards sends mail an
 * organizer believed was held. `verify:mail` asserts it.
 *
 * The rule, stated once:
 *
 * - No pause → send, **unless this is the rehearsal year**, which holds.
 * - Paused, flow not excepted → hold.
 * - Paused, flow excepted, no `exceptYear` → send.
 * - Paused, flow excepted, `exceptYear` set and this message is for another
 *   year → **hold**.
 *
 * **A rehearsal is held by default, and that line is the whole of a fix.** It
 * used to fall through the first rule and send: an organizer walking a
 * registration in the rehearsal year, on a deployment with no pause set — which
 * is every fresh clone, because nothing in `src/lib/seed/` writes one — mailed
 * a real confirmation through their own Resend key. The point of a rehearsal is
 * that nothing in it is real, and mail was the one thing that was.
 *
 * It is inverted here rather than refused outright in `sendMail`, because a
 * rehearsal may send exactly what an organizer has deliberately allowed. The
 * mechanism for that already existed and is untouched — a pause naming the flow
 * in `except`, narrowed with `exceptYear` — so proving delivery still takes one
 * email and still cannot reach a list of two hundred people.
 *
 * **An empty or absent `except` holds everything**, which is the older
 * behaviour and the safe reading of a half-written document. A pause that
 * somehow lost its list must not turn into a pause that sends.
 *
 * **`exceptYear` narrows an exception to one year, and absent means it does
 * not narrow at all** — so every pause written means
 * exactly what it meant, and nothing that exists changes behaviour.
 *
 * It exists because of what an exception is *for*. The held body in `mailLog`
 * already proves a template renders and a link resolves; the only thing
 * lifting the pause can prove that the log cannot is **delivery** — the
 * from-domain, DKIM, the spam folder. That is worth one email and is not worth
 * opening the door on a list of 200 people. Scoping the exception to the
 * rehearsal year bounds it by construction rather than by care: the rehearsal
 * holds exactly the people the organizer typed into it, so
 * `registration-confirmation` allowed there cannot reach anybody else even if
 * a bulk flow fires while it is open.
 */
export function heldByPause(
  pause: GlobalSettings["mailPaused"] | null | undefined,
  flow: MailFlow,
  year?: string
): boolean {
  // Nothing to hold an ordinary year's mail; a rehearsal holds its own.
  if (!pause) return isRehearsalYear(year);
  if (!pause.except?.includes(flow)) return true;
  // The exception applies. It may still be narrowed to one year — and a caller
  // that did not say which year it is sending for gets the held answer, because
  // "I don't know" must not resolve to "send".
  if (pause.exceptYear && pause.exceptYear !== year) return true;
  return false;
}

/**
 * "paused", "paused except registrant-sign-in" — the phrase every screen uses.
 *
 * One sentence fragment, single-sourced, because the dashboard banner, the mail
 * script and an audit note all have to describe the same state and a pause that
 * is described three ways is a pause nobody trusts. Deliberately not a full
 * sentence: the callers put it in different ones.
 */
export function describePause(pause: GlobalSettings["mailPaused"] | null | undefined): string {
  if (!pause) return "live";
  const except = pause.except ?? [];
  if (!except.length) return "paused";
  // The year is part of what the exception *is*, not a footnote to it. A banner
  // reading "paused except registration-confirmation" over a pause that only
  // lets it through for the rehearsal would be the more alarming half of the
  // truth, and would be read as "we are emailing registrants".
  const scope = pause.exceptYear ? ` in ${pause.exceptYear}` : "";
  return `paused except ${except.join(", ")}${scope}`;
}
