import type { VenueWithUses } from "@/lib/venues";

import { Section } from "./section";

/**
 * Where each thing happens.
 *
 * The list carries what a venue is *for* as well as its address — four correct
 * addresses in the order they were typed did not answer the only question
 * anybody brings to it. `venuesWithUses` decides both the uses and the order;
 * see its own note for why a meal at the day's own venue is not repeated here.
 */
export function VenuesSection({ venues }: { venues: VenueWithUses[] }) {
  if (!venues.length) return null;

  return (
    <Section title="Venues">
      <ul className="grid gap-4 sm:grid-cols-2">
        {venues.map((venue) => (
          <li key={venue.id} className="border-t border-rule pt-4">
            <p className="font-medium">{venue.name}</p>
            {venue.uses.length > 0 && (
              <ul className="mt-1 space-y-0.5">
                {venue.uses.map((use) => (
                  <li key={use} className="text-sm font-medium text-primary">
                    {use}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-sm text-muted-foreground">{venue.address}</p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                `${venue.name} ${venue.address}`
              )}`}
              className="mt-2 inline-block text-sm underline underline-offset-4"
              rel="noreferrer"
              target="_blank"
            >
              Open in maps
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}
