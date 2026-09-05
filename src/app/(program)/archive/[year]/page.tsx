import { BRAND } from "@/lib/branding";
import Link from "next/link";
import { notFound } from "next/navigation";

import { formatLong, formatRange } from "@/lib/dates";
import { getPublicArchive } from "@/lib/program";
import { ordinal } from "@/lib/utils";
import type { Placement } from "@/types";
import { PageHeading, SectionHeading } from "../../program-chrome";

export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  return {
    title: `${year} results`,
    description: `Placings from the ${year} ${BRAND.longName}.`,
  };
}

/**
 * One past year, exactly as it was closed out.
 *
 * **A snapshot that stands on its own**, which is what `ArchiveEntry` is for:
 * it carries names rather than ids, so this page keeps working after somebody
 * merges two of last year's divisions while tidying up, and it works for older
 * years — imported from spreadsheets that predate this app entirely and have no
 * `divisions` collection to point at.
 *
 * Names are printed as stored. Both imported years record a placing the way it
 * was typed off a printed page — "K. Oda" — which is already an initial and a
 * surname; putting the youth rule over the top of that would give "K. O.". A
 * closed-out year is a record the organizers published in the form they
 * published it in.
 */
export default async function ArchiveYearPage({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  const archive = await getPublicArchive(year);
  if (!archive) notFound();

  const dates =
    archive.startDate && archive.endDate && archive.startDate !== archive.endDate
      ? formatRange(archive.startDate, archive.endDate)
      : archive.startDate
        ? formatLong(archive.startDate)
        : null;

  return (
    <>
      <PageHeading
        title={`${archive.year} results`}
        lead={[
          archive.tournamentNumber ? `${ordinal(archive.tournamentNumber)} Tournament` : null,
          dates,
          archive.venueName,
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <p className="text-sm text-muted-foreground">
          {[
            archive.participantCount ? `${archive.participantCount} registered` : null,
            archive.dojoCount ? `${archive.dojoCount} dojos` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {archive.note && <p className="text-sm text-muted-foreground">{archive.note}</p>}
      </PageHeading>

      <div className="grid gap-3 sm:grid-cols-2">
        {archive.divisionResults.map((division, index) => (
          <section
            key={`${division.divisionName}-${index}`}
            className="rounded-lg border bg-card p-4"
          >
            <h2 className="font-medium">{division.divisionName}</h2>
            <ol className="mt-3 space-y-1.5">
              <Place label="1st" placement={division.first} />
              <Place label="2nd" placement={division.second} />
              {division.third.map((third, i) => (
                <Place key={`${third.name}-${i}`} label="3rd" placement={third} />
              ))}
            </ol>
            {division.note && (
              <p className="mt-2 text-xs text-muted-foreground">{division.note}</p>
            )}
          </section>
        ))}
      </div>

      {archive.specialAwards.length > 0 && (
        <section className="space-y-3">
          <SectionHeading>Special awards</SectionHeading>
          <ul className="divide-y rounded-lg border bg-card">
            {archive.specialAwards.map((award) => (
              <li key={award.title} className="flex flex-wrap gap-x-3 gap-y-1 p-3 text-sm">
                <span className="min-w-0 flex-1 font-medium">{award.title}</span>
                <span className="text-muted-foreground">
                  {award.recipients
                    .map((r) => [r.name, r.dojoAbbrev].filter(Boolean).join(" · "))
                    .join(", ") || "—"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link href="/archive" className="inline-block text-sm underline underline-offset-4">
        Other years
      </Link>
    </>
  );
}

function Place({ label, placement }: { label: string; placement?: Placement }) {
  if (!placement) return null;
  return (
    <li className="flex items-baseline gap-3 text-sm">
      <span className="w-8 shrink-0 text-xs font-semibold text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1">{placement.name}</span>
      {placement.dojoAbbrev && (
        <span className="shrink-0 font-mono text-xs text-muted-foreground">
          {placement.dojoAbbrev}
        </span>
      )}
    </li>
  );
}
