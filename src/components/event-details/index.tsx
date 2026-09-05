import { publicPriceList } from "@/lib/price-list";
import { venuesWithUses } from "@/lib/venues";
import type { Division, Pricing, TournamentSettings } from "@/types";

import { CostsSection } from "./costs";
import { DivisionsSection } from "./divisions";
import { GuestSenseiSection } from "./guest-sensei";
import { HotelsSection } from "./hotels";
import { QuestionsSection } from "./questions";
import { RegisteringSection } from "./registering";
import { VenuesSection } from "./venues";
import { WeekendSection } from "./weekend";

/**
 * When, where, what it costs, what you may enter, where to sleep, who to ask.
 *
 * **This used to be two pages.** `/about` carried the detail and `/` carried a
 * shorter version of the same dates, the same registration state and a division
 * list `/about` did not have — an invitation and a reference that had grown
 * most of the way into each other. The organizer asked for one, so this is it:
 * `/` renders these sections under its own hero and `/about` redirects to it.
 *
 * **And it used to be one file.** It was 256 lines carrying six sections when
 * prices, meals and the flyer's rules were added to it, which would have taken
 * it well past the point where a one-line change costs a whole file's tokens to
 * make — so it became a directory of one file per section, per
 * `app-code-organization`. This file composes them and decides the order;
 * nothing else here knows what a section contains, and each section decides on
 * its own whether it has anything to say.
 *
 * **Nothing here is switch-gated.** Everything on the page is configuration an
 * organizer typed on `/admin/config` or `/admin/pricing` — the five publish
 * switches govern what the *day* produces (who entered, who is refereeing,
 * when things run, the draws, the placings). A tournament that would not say
 * where it is being held or what it charges is not one anybody can come to,
 * and both questions are asked in August.
 *
 * A server component, and it stays one — see `(program)/program-chrome.tsx`.
 */
export function EventDetails({
  settings,
  divisions,
  pricing,
  guestSensei,
  now,
  year,
}: {
  settings: TournamentSettings;
  divisions: Division[];
  /**
   * The whole price list. Read for the prices themselves, and for the venues
   * that are only a venue because a meal is served at one.
   */
  pricing: Pricing | null;
  /** The `guest-sensei` officials, name and grade only. Empty hides the section. */
  guestSensei: { name: string; detail?: string }[];
  now: string;
  year: string;
}) {
  const items = pricing?.items ?? [];
  const venues = venuesWithUses(settings.venues, settings.days, items);
  const prices = publicPriceList(pricing, settings.days, settings.registrationWindows);

  return (
    <>
      <WeekendSection days={settings.days} venues={settings.venues} year={year} />
      <GuestSenseiSection sensei={guestSensei} />
      <DivisionsSection divisions={divisions} />
      <CostsSection prices={prices} />
      <VenuesSection venues={venues} />
      <HotelsSection hotels={settings.hotels} />
      <RegisteringSection settings={settings} now={now} />
      <QuestionsSection contactEmail={settings.contactEmail} />
    </>
  );
}
