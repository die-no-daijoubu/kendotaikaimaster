import Link from "next/link";
import { ListTree } from "lucide-react";

import { divisionCourts, formatEligibility, formatShiai, isYouthDivision } from "@/lib/divisions";
import { getProgramContext } from "@/lib/program";
import { getPublicDraws } from "@/lib/program-day";
import type { Division } from "@/types";
import { CourtBadges, Empty, PageHeading, SectionHeading } from "../program-chrome";

export const metadata = {
  title: "Divisions",
  description: "Every division, who may enter it, and how it is played.",
};

/** Dynamic, not cached: a publish switch has to take effect on the next request. See /schedule. */
export const dynamic = "force-dynamic";

/**
 * The divisions, with the rules the program prints beside each one.
 *
 * **No publish switch, on purpose.** The five switches govern what the day
 * produces — who entered, who is refereeing, when things run, the draws, the
 * placings. Which divisions exist and who may enter them is the thing a
 * registrant needs *before* any of that, it is already on the landing page, and
 * a tournament that would not say what its divisions are is not one anybody can
 * enter.
 *
 * **Three things per division, and that is the whole card**: who may enter, how
 * long a match is, and which court it is on. It used to also print the bracket
 * format ("single elimination, split A/B across courts C, D") and a live entry
 * count. Both were dropped in the nav pass — the format is how an organizer
 * draws the sheet rather than anything a competitor decides on, and the count
 * answered a question nobody was asking on the page that tells you what you are
 * allowed to enter. The court is the exception that earns its place, because it
 * is the answer on the day; it stays behind the schedule's switch, since court
 * assignment is the schedule's to make.
 */
export default async function PublicDivisionsPage() {
  const context = await getProgramContext();

  // Only the draws the public can already see — `getPublicDraws` applies the
  // brackets switch and each division's own publish state, so this is empty
  // until there is genuinely something to link to.
  const { draws } = await getPublicDraws(context);
  const drawnDivisionIds = new Set(draws.map((d) => d.divisionId));

  const individual = context.divisions.filter((d) => d.kind === "individual");
  const team = context.divisions.filter((d) => d.kind === "team");

  return (
    <>
      <PageHeading
        title="Divisions"
        lead={
          context.divisions.length
            ? `${individual.length} individual and ${team.length} team ${
                team.length === 1 ? "division" : "divisions"
              }. You may enter one individual division and one team division.`
            : undefined
        }
      />

      {context.divisions.length === 0 ? (
        <Empty>The divisions for {context.displayYear} have not been set up yet.</Empty>
      ) : (
        <>
          <Section
            title="Individual"
            divisions={individual}
            showCourts={context.published.schedule}
            showTimes={context.published.divisionTimes ?? false}
            drawnDivisionIds={drawnDivisionIds}
          />
          <Section
            title="Team"
            divisions={team}
            showCourts={context.published.schedule}
            showTimes={context.published.divisionTimes ?? false}
            drawnDivisionIds={drawnDivisionIds}
          />
        </>
      )}

      <p className="text-sm text-muted-foreground">
        Eligibility is checked when you register —{" "}
        <Link href="/register" className="underline underline-offset-4">
          the registration form
        </Link>{" "}
        offers you the divisions you qualify for.
        {context.published.brackets && (
          <>
            {" "}
            The draws are on{" "}
            <Link href="/brackets" className="underline underline-offset-4">
              the brackets page
            </Link>
            .
          </>
        )}
      </p>
    </>
  );
}

function Section({
  title,
  divisions,
  showCourts,
  showTimes,
  drawnDivisionIds,
}: {
  title: string;
  divisions: Division[];
  /** Court assignment is the schedule's, so it follows the schedule's switch. */
  showCourts: boolean;
  /**
   * Match times are their own switch. The division list is never
   * gated, because the registration form points at it; the times are, because
   * they are settled late.
   */
  showTimes: boolean;
  /** Divisions whose draw is public, so the card can offer a way into it. */
  drawnDivisionIds: Set<string>;
}) {
  if (!divisions.length) return null;

  return (
    <section className="space-y-3">
      <SectionHeading>{title}</SectionHeading>
      <ul className="grid gap-3 sm:grid-cols-2">
        {divisions.map((division) => {
          const courts = divisionCourts(division.format);

          return (
            // The anchor the schedule links a division row to, so "Men's Kyu"
            // on a phone lands on this card rather than the top of the page.
            <li
              key={division.id}
              id={division.id}
              className="scroll-mt-4 space-y-2 rounded-lg border bg-card p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-medium">{division.name}</h3>
                {showCourts && <CourtBadges courts={courts} />}
              </div>

              <p className="text-sm text-muted-foreground">
                {division.eligibility.note ?? formatEligibility(division.eligibility)}
                {isYouthDivision(division) && " · youth"}
              </p>

              {showTimes && (
                <dl className="space-y-1 text-xs text-muted-foreground">
                  <Row label="Match time">{formatShiai(division.shiai)}</Row>
                </dl>
              )}

              {/* second half: a way into this division's own
                  draw, from the card rather than from a second page. Only
                  where there is a published draw to reach — an inert link to
                  "not published yet" is worse than no link. */}
              {drawnDivisionIds.has(division.id) && (
                <Link
                  href={`/brackets/${division.id}`}
                  className="inline-flex items-center gap-1 text-xs underline underline-offset-4 hover:text-foreground"
                >
                  <ListTree className="size-3.5" aria-hidden />
                  See the bracket
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 shrink-0">{label}</dt>
      <dd className="min-w-0 flex-1 text-foreground">{children}</dd>
    </div>
  );
}
