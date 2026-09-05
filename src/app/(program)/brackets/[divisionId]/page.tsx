import Link from "next/link";

import { BracketSheet } from "@/components/bracket-sheet";
import { LiveRefresh } from "../../live-refresh";
import { MatchModal } from "../../match-detail";
import { getProgramContext } from "@/lib/program";
import { getPublicDraw, getPublicDraws } from "@/lib/program-day";
import { Changes, CourtBadges, Empty, NotPublished, PageHeading } from "../../program-chrome";
import { DivisionStrip } from "../../division-strip";

/** Dynamic, not cached: a publish switch has to take effect on the next request. See /schedule. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ divisionId: string }> }) {
  const { divisionId } = await params;
  const context = await getProgramContext();
  const result = await getPublicDraw(context, divisionId);
  const name = result.found ? result.draw.divisionName : result.divisionName;
  return { title: name ? `${name} — draw` : "Draw" };
}

/**
 * One division's draw, and what the courts have recorded against it.
 *
 * The sheet is `BracketSheet`, the same component `/admin/brackets` and
 * `/print/brackets` render — the rule `ScoreSheet` already follows and for the
 * same reason. A competitor holding the printed sheet and a competitor holding
 * a phone have to be looking at the same draw, and the way to guarantee that is
 * for it to be the same code rather than the same intention.
 *
 * Underneath it, the matches as a list. The sheet is the shape of the division;
 * the list is the thing that is readable on a 375px screen and the thing that
 * can carry a court, a change of court, and a result.
 */
export default async function PublicDrawPage({
  params,
}: {
  params: Promise<{ divisionId: string }>;
}) {
  const { divisionId } = await params;
  const context = await getProgramContext();

  if (!context.published.brackets) {
    return <NotPublished what="brackets" year={context.displayYear} plural />;
  }

  const result = await getPublicDraw(context, divisionId);
  /*
   * The other published draws, for the strip above the sheet.
   *
   * The same read `/brackets` makes, and already the projected public shape.
   * Only three fields of it are passed on — id, name, href — because the strip
   * is a client component; `division-strip.tsx` and `program-chrome.tsx` both
   * state what that does and does not cost.
   *
   * Deliberately **not** in `generateMetadata`: that runs for the title alone,
   * and a second Firestore read there would be paid on every request to build a
   * string this page does not use.
   */
  const { draws } = await getPublicDraws(context);

  if (!result.found) {
    return (
      <>
        <PageHeading title={result.divisionName ?? "Draw"} />
        <Empty>
          {result.notice ?? "That division is not part of this year's tournament."}
        </Empty>
        <Link href="/brackets" className="text-sm underline underline-offset-4">
          Back to the brackets
        </Link>
      </>
    );
  }

  const { draw } = result;
  const fought = draw.lines.filter((line) => line.state === "done").length;

  return (
    <>
      {/*
        Thirty seconds, and it is handed no data — see `LiveRefresh`. The page
        stays a server component; this only asks for it again.
      */}
      <LiveRefresh />

      <DivisionStrip
        divisions={draws.map((d) => ({
          id: d.divisionId,
          name: d.divisionName,
          href: `/brackets/${d.divisionId}`,
        }))}
        activeId={divisionId}
      />

      <PageHeading
        title={draw.divisionName}
        lead={`${draw.entrantCount} ${draw.kind === "team" ? "teams" : "entrants"} · ${draw.shiai}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <CourtBadges courts={draw.courts} />
          <span className="text-xs text-muted-foreground tabular-nums">
            {fought} of {draw.lines.length} matches played
          </span>
        </div>
      </PageHeading>

      {/*
        Above the sheet, not below it. A reader who has been sent to the wrong
        court has to meet this before they start looking for their own line —
        and it is the one thing on the page the drawing cannot say by being
        correct, because the sheet keeps the court a match was *drawn* on.
      */}
      <Changes moves={draw.moves} scope="division" />

      <section className="rounded-lg border bg-card p-4">
        <BracketSheet
          divisionId={draw.divisionId}
          matches={draw.matches}
          // Tapping a name opens that match over the sheet. An in-page anchor
          // rather than a handler, so it needs no JavaScript and is an address
          // somebody can send to a clubmate — see `MatchModal`.
          matchHref={(matchId) => `#match-${matchId}`}
          {...(draw.standings ? { standings: draw.standings } : {})}
          {...(draw.statedOrders ? { statedOrders: draw.statedOrders } : {})}
          entrants={draw.entrants}
          {...(draw.groups ? { groups: draw.groups } : {})}
        />
      </section>

      {/*
        The one link to `/scores`, and it exists only when `/scores` does.
        **Nothing hints at the page when the switch is off** — the organizer was
        explicit, and a "see scores" that leads to "not published yet" is worse
        than silence. Both switches, the same pair the nav and
        `divisionVisibility` test.
      */}
      {context.published.scores && context.published.brackets ? (
        <p className="text-sm text-muted-foreground">
          <Link
            href={`/scores?division=${draw.divisionId}`}
            className="font-medium text-foreground underline underline-offset-4"
          >
            See the scores for {draw.divisionName}
          </Link>{" "}
          — every match, with what each court has recorded. The placings are confirmed by an
          organizer before they appear on the results page.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          The sheet shows what the courts have recorded so far. The placings are confirmed by an
          organizer before they appear on the results page.
        </p>
      )}

      <Link href="/brackets" className="inline-block text-sm underline underline-offset-4">
        Back to the brackets
      </Link>

      {/*
        One panel per match, hidden until its own `#match-<id>` is the target.
        Rendered with the page rather than fetched, so opening one is instant on
        venue wifi and costs no request at all.
      */}
      {draw.lines.map((line) => (
        <MatchModal key={line.id} line={line} />
      ))}
    </>
  );
}
