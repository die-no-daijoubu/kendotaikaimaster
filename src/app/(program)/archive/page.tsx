import { BRAND } from "@/lib/branding";
import Link from "next/link";

import { formatLong } from "@/lib/dates";
import { listArchivedYears } from "@/lib/program";
import { ordinal } from "@/lib/utils";
import { Empty, PageHeading } from "../program-chrome";

export const metadata = {
  title: "Past years",
  description: `Results from previous ${BRAND.name} tournaments.`,
};

export const revalidate = 3600;

/**
 * Every year that has been closed out, newest first.
 *
 * **Archiving is publishing**, which is why there is no switch here. A year
 * appears because an organizer pressed Archive on `/admin/settings`, which
 * writes a snapshot of the results specifically so it can be read later; a
 * second decision about whether the snapshot may be shown would be a decision
 * about something already made.
 */
export default async function ArchiveIndexPage() {
  const years = await listArchivedYears();

  return (
    <>
      <PageHeading
        title="Past years"
        lead={`Results from previous ${BRAND.name} tournaments.`}
      />

      {years.length === 0 ? (
        <Empty>No past years have been published yet.</Empty>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {years.map((year) => (
            <li key={year.year}>
              <Link
                href={`/archive/${year.year}`}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-4 transition-colors hover:bg-muted/50"
              >
                <span className="text-lg font-semibold tabular-nums">{year.year}</span>
                <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                  {[
                    year.tournamentNumber
                      ? `${ordinal(year.tournamentNumber)} Tournament`
                      : null,
                    year.startDate ? formatLong(year.startDate) : null,
                    year.venueName,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {year.divisionCount} division{year.divisionCount === 1 ? "" : "s"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
