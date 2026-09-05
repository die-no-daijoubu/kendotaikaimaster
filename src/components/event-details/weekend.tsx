import { CalendarDays, Clock, MapPin } from "lucide-react";

import { LABELS } from "@/lib/branding";
import { formatClock, formatClockRange, weekdayName } from "@/lib/dates";
import type { EventDay, Venue } from "@/types";

import { Section } from "./section";

/**
 * The three days, each as a date, a hall and a time the doors open.
 *
 * **A day's own note is not printed here any more.** It moved to "Before you
 * come", which gathers every instruction a person has to act on before they
 * arrive — what to bring, and whatever is true of one day. It was printed in
 * both places for about an hour while this section was being split out, and a
 * page that tells you the gym is vacated at 9:30 twice within two screens
 * reads as a mistake rather than as emphasis.
 *
 * A venue can be unset — the 2026 halls were not confirmed until late — and an
 * unset one prints nothing at all rather than "TBA". See CHANGELOG 2026-08-26.
 *
 * The hours sit beside the doors because they are the pair of facts one
 * question wants: what time to turn up, and how long to stay. Both are
 * optional and each is simply absent when it is not set.
 */
export function WeekendSection({
  days,
  venues,
  year,
}: {
  days: EventDay[];
  venues: Venue[];
  year: string;
}) {
  const venueOf = (id: string | undefined) => venues.find((v) => v.id === id);

  return (
    <Section title="Events">
      {days.length === 0 ? (
        <p className="border-t border-rule p-8 text-center text-sm text-muted-foreground">
          The dates for {year} have not been set yet.
        </p>
      ) : (
        <ul>
          {days.map((day) => {
            const venue = venueOf(day.venueId);
            const hours = formatClockRange(day.startsAt, day.endsAt);
            return (
              /*
                Rows under rules rather than outlined boxes.

                The tournament day still marks itself out, but with a fill and
                no outline — `bg-primary/5` was already doing the work and the
                border beside it was saying the same thing twice.
              */
              <li
                key={day.id}
                className={`flex flex-col gap-3 border-t border-rule p-4 sm:flex-row sm:items-center sm:gap-6 ${
                  day.kind === "tournament" ? "bg-primary/5" : ""
                }`}
              >
                <span className="flex shrink-0 flex-col items-center justify-center rounded-md bg-accent px-4 py-2 text-accent-foreground sm:w-24">
                  <span className="text-xs font-medium uppercase tracking-wide">
                    {weekdayName(day.date).slice(0, 3)}
                  </span>
                  <span className="text-2xl font-bold leading-none">{day.date.split("-")[2]}</span>
                </span>

                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {day.label}
                    {/* Said out loud, because "is there a grading that
                        weekend" is a question somebody plans travel around,
                        and a highlight colour does not answer it. A day the
                        exam has to itself and a day it runs alongside read the
                        same here: what a candidate needs is the date.

                        Not repeated when the label already says it. A day
                        called "Sunday — Shinsa" printed "Sunday — ShinsaShinsa",
                        which reads as a rendering fault. This compares two
                        pieces of *presentation* against each other rather than
                        keying behaviour on a label — a deployment that renames
                        the word renames both sides of it, and nothing but the
                        badge changes. */}
                    {(day.kind === "shinsa" || day.hasShinsa) &&
                      !day.label.toLowerCase().includes(LABELS.shinsa.toLowerCase()) && (
                      <span className="ml-2 rounded-full bg-accent px-2 py-0.5 align-middle text-xs font-medium text-accent-foreground">
                        {LABELS.Shinsa}
                      </span>
                    )}
                  </span>
                  <span className="mt-1 flex flex-col gap-x-4 gap-y-1 text-sm text-muted-foreground sm:flex-row sm:items-center">
                    {venue && (
                      <span className="flex items-center gap-1.5">
                        <MapPin className="size-3.5 shrink-0" />
                        {venue.name}
                      </span>
                    )}
                    {day.doorsOpen && (
                      <span className="flex items-center gap-1.5">
                        <CalendarDays className="size-3.5 shrink-0" />
                        Doors open {formatClock(day.doorsOpen)}
                      </span>
                    )}
                    {hours && (
                      <span className="flex items-center gap-1.5">
                        <Clock className="size-3.5 shrink-0" />
                        {hours}
                      </span>
                    )}
                  </span>
                  {/* The day's own note, which used to live in a "Before you
                      come" section of its own. That section was deleted on
                      2026-08-29 along with "Entering", and the note came here
                      rather than being lost — it is a fact about one day, and
                      this is where that day is. */}
                  {day.note && (
                    <span className="mt-1 block text-sm text-muted-foreground">{day.note}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
