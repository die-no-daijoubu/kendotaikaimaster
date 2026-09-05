import Link from "next/link";
import { Search } from "lucide-react";

import { getProgramContext } from "@/lib/program";
import { LiveRefresh } from "../live-refresh";
import { getPublicDraws } from "@/lib/program-day";
import { Changes, CourtBadges, Empty, Notices, NotPublished, PageHeading } from "../program-chrome";

export const metadata = {
  title: "Brackets",
  description: "The published draws, one page per division.",
};

/** Dynamic, not cached: a publish switch has to take effect on the next request. See /schedule. */
export const dynamic = "force-dynamic";

/**
 * The draws, one division at a time.
 *
 * **An index rather than every sheet on one page.** The largest division on the
 * A full card is 41 entrants across four splits; four of those in one document is
 * a page that takes a while to arrive over venue wifi and that nobody can find
 * themselves in once it has. A competitor knows their division, so the division
 * is the unit.
 *
 * A division is on this list when three things agree — the year's brackets
 * switch, the division not being offline, and its own draw having been
 * published. `divisionVisibility` resolves all three; nothing here re-states
 * any of them.
 */
export default async function PublicBracketsPage() {
  const context = await getProgramContext();
  if (!context.published.brackets) {
    return <NotPublished what="brackets" year={context.displayYear} plural />;
  }

  const { draws, notices, moves } = await getPublicDraws(context);

  return (
    <>
      {/*
        Thirty seconds, and it is handed no data — see `LiveRefresh`. The page
        stays a server component; this only asks for it again.
      */}
      <LiveRefresh />
      <PageHeading
        title="Brackets"
        lead="Tap a division to see its bracket."
      >
        {/*
          A button, not a search box. This page is a list of divisions and the
          person reading it is looking for one — putting a name search on top of
          it would be two boxes doing different jobs in one place, and the
          organizer chose one search box on one page.
        */}
        <Link
          href="/next"
          className="inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors hover:bg-muted"
        >
          <Search className="size-4" aria-hidden />
          Find your own match
        </Link>
      </PageHeading>

      {/*
        Above the division list, because it is the thing a reader standing in
        the hall has to know before they pick a division — and because with the
        Scores page switched off this is the only place on `/brackets` a move is
        stated at all. The organizer asked for it in those terms.
      */}
      <Changes moves={moves} />

      <Notices notices={notices} />

      {draws.length === 0 ? (
        <Empty>
          Brackets for {context.displayYear} are not published yet. Stay tuned!
        </Empty>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {draws.map((draw) => (
            <li key={draw.divisionId}>
              <Link
                href={`/brackets/${draw.divisionId}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 p-4 transition-colors hover:bg-muted/50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{draw.divisionName}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {draw.entrantCount} drawn · {draw.matchesDone} of {draw.matchesTotal} matches
                    played
                  </span>
                </span>
                <CourtBadges courts={draw.courts} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
