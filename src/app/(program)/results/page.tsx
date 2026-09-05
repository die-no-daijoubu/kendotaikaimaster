import { getProgramContext } from "@/lib/program";
import { getPublicResults, type PublicPlacement } from "@/lib/program-day";
import { Empty, NotPublished, Notices, PageHeading, SectionHeading } from "../program-chrome";

export const metadata = {
  title: "Results",
  description: "Placings and special awards.",
};

/** Dynamic, not cached: a publish switch has to take effect on the next request. See /schedule. */
export const dynamic = "force-dynamic";

/**
 * The placings, as an organizer stated them.
 *
 * **Stated, never derived.** The brackets propose and an organizer confirms,
 * because the day produces outcomes a bracket cannot model — a withdrawal
 * between the semifinal and the final, a division merged at 9am, a placing
 * agreed by the shinpan-cho after a double hantei. A public page showing what
 * the draw implies would sooner or later contradict the medal somebody is
 * holding.
 *
 * Two thirds, always. Kendo awards both losing semifinalists and there is no
 * play-off unless the division asked for one, so a layout with one third-place
 * slot quietly drops a medal, and a division can genuinely award two.
 */
export default async function PublicResultsPage() {
  const context = await getProgramContext();
  if (!context.published.results) {
    return <NotPublished what="results" year={context.displayYear} plural />;
  }

  const results = await getPublicResults(context);

  return (
    <>
      <PageHeading
        title="Results"
        lead={`${context.displayYear} placings, confirmed by the organizers.`}
      />

      <Notices notices={results.notices} />

      {results.divisions.length === 0 && results.specialAwards.length === 0 ? (
        <Empty>No results have been recorded for {context.displayYear} yet.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {results.divisions.map((division) => (
            <section key={division.divisionName} className="rounded-lg border bg-card p-4">
              <h2 className="font-medium">{division.divisionName}</h2>
              <ol className="mt-3 space-y-1.5">
                <Place label="1st" placement={division.first} />
                <Place label="2nd" placement={division.second} />
                {division.third.map((third, index) => (
                  <Place key={`${third.name}-${index}`} label="3rd" placement={third} />
                ))}
              </ol>
              {division.note && (
                <p className="mt-2 text-xs text-muted-foreground">{division.note}</p>
              )}
            </section>
          ))}
        </div>
      )}

      {results.specialAwards.length > 0 && (
        <section className="space-y-3">
          <SectionHeading>Special awards</SectionHeading>
          <ul className="divide-y rounded-lg border bg-card">
            {results.specialAwards.map((award) => (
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
    </>
  );
}

function Place({ label, placement }: { label: string; placement?: PublicPlacement }) {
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
