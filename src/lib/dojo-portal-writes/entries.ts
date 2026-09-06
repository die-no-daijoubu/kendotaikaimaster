/**
 * A dojo entering its own members.
 *
 * The decisions are pure and live in `lib/dojo-entry.ts`; the rules that turn
 * one person's answers into one priced registration are `buildRegistration` in
 * `lib/registration-build.ts`, shared with the public form. What is here is
 * everything that needs a request or the database: the guard, the settings, the
 * batch, the audit entry and the mail.
 */

import { getSettings } from "@/lib/tournament";
import { batchProblems, dojoEntryWaiver, MAX_DOJO_ENTRY_BATCH } from "@/lib/dojo-entry";
import { enterDojoBatch } from "@/lib/dojo-batch";
import { requireDojo, requireDojoWrite, type PortalResult } from "@/lib/dojo-portal-guard";
import { activeWindow } from "@/lib/registration-window";
import { today } from "@/lib/dates";
import type { DojoEntryWaiver } from "@/types";

/** What the screen needs to know before it lets a rep type anything. */
export interface DojoEntryContext {
  /** Whether this event has opened dojo entry at all. */
  allowed: boolean;
  /** How the signature is captured — the event's policy, not the rep's. */
  waiverMode: DojoEntryWaiver;
  /** The window that would price a batch submitted now, if one is open. */
  windowLabel: string | null;
  /** Days that window will sell, so the screen cannot offer one it will not. */
  allowedDayIds: string[];
  mealsEnabled: boolean;
  maxPerBatch: number;
  /** Everything wrong before a single person has been typed in. */
  problems: string[];
}

/**
 * What the Enter-people screen may offer, decided server-side.
 *
 * A read, and it goes through `requireDojo` rather than `requireDojoWrite`: an
 * organizer previewing a dojo's portal should see the screen and what it would
 * do, and be refused at the submit. Hiding it from them would mean the one
 * person who can answer "why can't my rep enter anybody?" cannot see the
 * answer.
 */
export async function getDojoEntryContext(): Promise<PortalResult<DojoEntryContext>> {
  const guard = await requireDojo();
  if (!guard.ok) return guard;

  const { year } = guard.value;
  const settings = await getSettings(year);
  if (!settings) {
    return { ok: false, error: "This year is not set up yet, so nothing can be entered." };
  }

  const window = activeWindow(settings.registrationWindows, today());
  const waiverMode = dojoEntryWaiver(settings.dojoEntryWaiver);

  return {
    ok: true,
    value: {
      allowed: true,
      waiverMode,
      windowLabel: window?.label ?? null,
      allowedDayIds: window?.allowedDayIds ?? [],
      mealsEnabled: window?.mealsEnabled ?? false,
      maxPerBatch: MAX_DOJO_ENTRY_BATCH,
      problems: batchProblems({
        mode: settings.registrationMode,
        waiverMode: settings.dojoEntryWaiver,
        windowOpen: Boolean(window),
        ...(guard.value.readOnly ? { readOnly: true } : {}),
        // Not a real batch yet. The count check is the submit's, and reporting
        // "add at least one person" on a screen nobody has typed into is
        // scolding somebody for not having started.
        count: 1,
      }),
    },
  };
}

export interface DojoEntryResult {
  cartId: string;
  totalCents: number;
  registrationIds: string[];
  /** How many are waiting for the person to sign. Zero on a paper event. */
  unsignedCount: number;
  /** How many waiver requests actually went out — routinely zero. */
  waiverRequestsSent: number;
}

/**
 * Enter a batch of members, priced and ready to pay for.
 *
 * ## What this does not take from the browser
 *
 * The dojo, any price, any total, any window, and — on an electronic event —
 * any signature. The dojo comes from the session, exactly as every other write
 * in this directory does; the money comes from `buildRegistration`, which is
 * the same call the public form makes; the window is whichever one is genuinely
 * open on the server's own date.
 *
 * ## The waiver, and the one attack worth naming
 *
 * `dojoEntryWaiver` is the **event's** setting, read here and never sent. A
 * batch that carries `paperWaiver` on an electronic event is refused rather
 * than ignored, because ignoring it would create the entries unsigned and tell
 * the rep nothing — and refusing it is what stops a rep choosing the mode by
 * posting. The mirror case, a paper event with no `paperWaiver`, is refused
 * too: on that event the signed form is the thing being indexed, and an entry
 * with no name transcribed indexes nothing.
 *
 * ## One batch, one cart
 *
 * Written in a single commit, for the reason `createRegistrationCart` gives: a
 * cart without its registrations, or registrations with no cart to pay for
 * them, is a support ticket that cannot be resolved from the data. A second
 * batch is a second cart and never an edit of the first — carts are
 * append-only, and a club adding three more people next week owes three more
 * people's money rather than a rewritten total.
 */
export async function createDojoEntry(input: unknown): Promise<PortalResult<DojoEntryResult>> {
  const guard = await requireDojoWrite();
  if (!guard.ok) return guard;

  return enterDojoBatch({ ...guard.value, actorKind: "dojo" }, input);
}
