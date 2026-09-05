import { formatLong } from "@/lib/dates";
import type { Hotel } from "@/types";

import { Section } from "./section";

/** Where to sleep. Rates, codes and deadlines are this year's and are not copied forward. */
export function HotelsSection({ hotels }: { hotels: Hotel[] | undefined }) {
  if (!hotels?.length) return null;

  return (
    <Section title="Hotels" collapsible>
      <ul className="grid gap-4 sm:grid-cols-2">
        {hotels.map((hotel) => (
          <li key={hotel.id} className="border-t border-rule pt-4">
            <p className="font-medium">{hotel.name}</p>
            <p className="mt-1 text-sm text-muted-foreground">{hotel.address}</p>
            <dl className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {hotel.rate && (
                <div className="flex gap-2">
                  <dt className="w-16 shrink-0">Rate</dt>
                  <dd className="text-foreground">{hotel.rate}</dd>
                </div>
              )}
              {hotel.rateCode && (
                <div className="flex gap-2">
                  <dt className="w-16 shrink-0">Code</dt>
                  <dd className="font-mono text-foreground">{hotel.rateCode}</dd>
                </div>
              )}
              {hotel.bookByDate && (
                <div className="flex gap-2">
                  <dt className="w-16 shrink-0">Book by</dt>
                  <dd className="text-foreground">{formatLong(hotel.bookByDate)}</dd>
                </div>
              )}
            </dl>
            {hotel.note && <p className="mt-2 text-xs text-muted-foreground">{hotel.note}</p>}
            {hotel.url && (
              <a
                href={hotel.url}
                className="mt-2 inline-block text-sm underline underline-offset-4"
                rel="noreferrer"
                target="_blank"
              >
                Book
              </a>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
