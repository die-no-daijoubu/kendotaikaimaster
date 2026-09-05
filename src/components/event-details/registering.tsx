import Link from "next/link";

import { formatLong } from "@/lib/dates";
import { SEMINAR_ONLY_LABEL, sellsSeminarOnly } from "@/lib/program-nav";
import { resolveRegistrationState } from "@/lib/registration-window";
import type { TournamentSettings } from "@/types";

import { Prose, Section } from "./section";

/**
 * When you may register, the button, and the rules for entering.
 *
 * **Entering sits inside this section rather than beside it.** The rules for
 * what you may enter, who needs their sensei's permission and how a team may
 * be made up are things a person reads *while* deciding to register, and a
 * separate heading two screens down would either duplicate this one's opening
 * sentence or be found by nobody. There is one Register button on this page,
 * and it is here.
 *
 * Every rule is optional configuration an organizer typed on `/admin/config`,
 * none of it is seeded, and nothing invented stands in for a field they have
 * left blank — an absent rule list is simply no rule list.
 */
export function RegisteringSection({
  settings,
  now,
}: {
  settings: TournamentSettings;
  now: string;
}) {
  const registration = resolveRegistrationState(settings.registrationWindows, now);
  const rules = settings.entryRules?.filter((r) => r.trim()) ?? [];

  return (
    <Section title="Registration Info">
      <p className="text-sm text-muted-foreground">
        {registration.status === "open"
          ? sellsSeminarOnly(registration.window, settings.days)
            ? "Tournament registration is now closed."
            : `Registration Deadline: ${formatLong(registration.window.closesAt)}`
          : registration.status === "before"
            ? // **The opening date only.** This carried the closing date too
              // once — added so a flyer's deadline was not on the printed
              // sheet and nowhere on the site, and taken out again by an
              // organizer because the deadline now has a line of its
              // own the moment the window opens ("Registration Deadline: …").
              `Registration opens ${formatLong(registration.next.opensAt)}.`
            : registration.status === "between"
              ? `${registration.previous.label} has closed. ${
                  registration.next.label
                } accepted until ${formatLong(registration.next.closesAt)}.`
              : registration.status === "unconfigured"
                ? // Not the same as closed, and the model has always said so.
                  // An event with no windows has not opened registration yet;
                  // saying it has closed tells somebody not to come back.
                  "Registration has not opened yet."
                : "Registration has closed for this year."}
      </p>

      {registration.status === "open" && (
        <Link
          href="/register"
          className="inline-flex items-center rounded-md bg-highlight px-5 py-2.5 text-sm font-semibold text-highlight-foreground transition-opacity hover:opacity-90"
        >
          {/* The verb has to agree with the sentence above it. During the
              at-the-door window that sentence says the tournament has closed,
              and a button reading "Register" beside it invites a competitor to
              try to enter a draw made the week before. Same wording as the
              hero's button, from `primaryAction` — one state, one phrase. */}
          {sellsSeminarOnly(registration.window, settings.days) ? SEMINAR_ONLY_LABEL : "Register"}
        </Link>
      )}

      {(rules.length > 0 || settings.teamRulesNote) && (
        <div className="space-y-2 pt-2">
          {rules.length > 0 && (
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              {rules.map((rule) => (
                <li key={rule} className="flex gap-2">
                  <span aria-hidden className="select-none text-muted-foreground/60">
                    &bull;
                  </span>
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          )}
          {settings.teamRulesNote && <Prose text={settings.teamRulesNote} />}
        </div>
      )}

      {settings.dojoReviewNote && <Prose text={settings.dojoReviewNote} className="space-y-2 pt-2 text-sm text-muted-foreground" />}
      {settings.changesNote && <Prose text={settings.changesNote} className="space-y-2 text-sm text-muted-foreground" />}
    </Section>
  );
}
