import Link from "next/link";

import { getProgramContext } from "@/lib/program";
import { getPublicScores, type PublicScoreLine } from "@/lib/program-day";
import { LiveRefresh } from "../live-refresh";
import { MatchGrid } from "../match-detail";
import { cn } from "@/lib/utils";
import { CourtBadge, Empty, Notices, NotPublished, PageHeading } from "../program-chrome";

export const metadata = {
  title: "Scores",
  description: "What each court has recorded, through the day.",
};

/** Dynamic, not cached: a publish switch has to take effect on the next request. */
export const dynamic = "force-dynamic";

/**
 * What the courts have recorded — the whole card, or one division of it.
 *
 * **The scoreboard, not the record.** `/results` is what an organizer has
 * confirmed; this is what a court table has typed, up to and including a match
 * still being fought. The two are deliberately different pages with different
 * switches, and the note at the foot says so rather than leaving a reader to
 * discover that a placing here is not a medal.
 *
 * **Its own gate, riding on brackets.** `divisionVisibility` resolves all of it
 * — the year's scores switch, the brackets switch a score's pairings belong to,
 * and each division's own published draw. Off means this page does not exist
 * and nothing anywhere links to it; the organizer asked for that in those
 * words.
 *
 * **No JavaScript.** The division filter is links and the team breakdown is a
 * `<details>`, like every other public page under here: this is read in a hall,
 * on venue wifi, on a phone, and a page that ships a bundle to answer one
 * question is a page that sometimes does not.
 */
export default async function PublicScoresPage({
  searchParams,
}: {
  searchParams: Promise<{ division?: string }>;
}) {
  const { division } = await searchParams;
  const context = await getProgramContext();

  // Both switches, in the order a reader meets them. `scores` off is the page
  // not existing; `brackets` off is the reason it has nothing to show.
  if (!context.published.scores || !context.published.brackets) {
    return <NotPublished what="scores" year={context.displayYear} plural />;
  }

  const scores = await getPublicScores(context, division);

  const total = scores.courts.reduce((n, court) => n + court.lines.length, 0);

  return (
    <>
      {/*
        Thirty seconds, and it is handed no data — see `LiveRefresh`. The page
        stays a server component; this only asks for it again.
      */}
      <LiveRefresh />
      <PageHeading
        title="Scores"
        lead={
          scores.selected
            ? `${scores.selected.name}, as the court has recorded it.`
            : "Live scores as the courts enter them so they may change. Paper is still our primary record."
        }
      >
        <Filter
          divisions={scores.divisions}
          {...(scores.selected ? { selectedId: scores.selected.id } : {})}
        />
      </PageHeading>

      <Notices notices={scores.notices} />

      {total === 0 ? (
        <Empty>
          {scores.selected
            ? `Nothing has been recorded for ${scores.selected.name} yet.`
            : `No matches have been drawn for ${context.displayYear} yet.`}
        </Empty>
      ) : (
        <div className="space-y-6">
          {scores.courts.map((court) => (
            <section key={court.court} className="space-y-2">
              <h2 className="flex items-center gap-2 text-lg font-medium">
                <CourtBadge court={court.court} />
                <span className="text-sm font-normal text-muted-foreground tabular-nums">
                  {court.lines.filter((l) => l.state === "done").length} of {court.lines.length}{" "}
                  played
                </span>
              </h2>
              <ul className="divide-y rounded-lg border bg-card">
                {court.lines.map((line) => (
                  <ScoreRow key={line.id} line={line} showDivision={!scores.selected} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="text-sm text-muted-foreground">
        These are the courts&rsquo; own entries and can still change. Placings are confirmed by an
        organizer before they appear on the{" "}
        <Link href="/results" className="underline underline-offset-4">
          results page
        </Link>
        .
      </p>
    </>
  );
}

/**
 * The division filter: links, never a dropdown.
 *
 * A link is a shareable address — `?division=mens-kyu` is what `/brackets` sends
 * a reader to, and what somebody can text to a clubmate — and it needs no
 * JavaScript to work. A `select` would need both a bundle and a submit button
 * to do less.
 */
function Filter({
  divisions,
  selectedId,
}: {
  divisions: { id: string; name: string }[];
  selectedId?: string;
}) {
  if (divisions.length < 2) return null;

  return (
    <nav aria-label="Filter by division" className="flex flex-wrap gap-1.5">
      <Chip href="/scores" label="All courts" active={!selectedId} />
      {divisions.map((division) => (
        <Chip
          key={division.id}
          href={`/scores?division=${division.id}`}
          label={division.name}
          active={selectedId === division.id}
        />
      ))}
    </nav>
  );
}

function Chip({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"
      )}
    >
      {label}
    </Link>
  );
}

/**
 * One match: who fought, where, and how it went.
 *
 * The body is `match-detail.tsx`, shared with the modal on the bracket page —
 * one rendering of a match for the whole public program.
 */
function ScoreRow({ line, showDivision }: { line: PublicScoreLine; showDivision: boolean }) {
  return (
    <li className="space-y-1.5 p-3 text-sm">
      {/* Which match this is — the same header the modal carries. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="font-mono text-muted-foreground">{line.code}</span>
        {showDivision && <span className="text-muted-foreground">{line.divisionName}</span>}
      </div>

      {/* The badge and every note now live in the grid's own right-hand column. */}
      <MatchGrid line={line} />
    </li>
  );
}
