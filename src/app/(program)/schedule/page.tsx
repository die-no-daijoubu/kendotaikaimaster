import { ArrowDown } from "lucide-react";
import Link from "next/link";

import { getProgramContext } from "@/lib/program";
import { getPublicSchedule, type PublicDivisionWhen } from "@/lib/program-day";
import { cn } from "@/lib/utils";
import {
  Changes,
  CourtBadge,
  CourtBadges,
  Empty,
  ESTIMATE_NOTE,
  Notices,
  NotPublished,
  PageHeading,
  RunBadge,
  SectionHeading,
} from "../program-chrome";

export const metadata = {
  title: "Schedule",
  description: "Which divisions run on which court, and roughly when.",
};

/**
 * Rendered per request, and that is a decision about the switches rather than
 * about freshness.
 *
 * Caching this for even thirty seconds is tempting — two hundred people in one
 * hall on one access point is a real load, and thirty seconds is under the time
 * it takes to walk between courts. But a cached page is a page that keeps
 * serving after a switch is turned **off**, and both switches that reach here
 * are pressed in a hurry: `settings.published.schedule` when something is wrong
 * with the whole page, and `Division.offline` when one court has reverted to
 * paper *right now*. A control that takes effect in half a minute is one an
 * organizer presses twice and then stops believing.
 *
 * So the gated pages are dynamic and the ungated ones — `/about`, `/officials`,
 * `/archive` — are cached, because nothing on those is being withheld from
 * anybody and there is no switch to be slow about.
 */
export const dynamic = "force-dynamic";

/**
 * Where am I fighting, and when.
 *
 * **That question first, and it decides the whole layout.** Somebody opening
 * this on a phone in a hall knows one thing — the name of their division — and
 * wants two: a court and a time. So the division list is the top of the page
 * and the court-by-court running order is underneath it, which is the reverse
 * of how `/admin/schedule` and the printed program are laid out. Those are read
 * by somebody standing in front of the whole hall; this is read by somebody
 * standing in a queue.
 *
 * Above both sits anything that moved today, because a change is the only thing
 * on this page that can make a program somebody is holding wrong.
 */
export default async function PublicSchedulePage() {
  const context = await getProgramContext();
  if (!context.published.schedule) {
    return <NotPublished what="schedule" year={context.displayYear} />;
  }

  const schedule = await getPublicSchedule(context);
  const anyBlocks = schedule.courts.some((c) => c.blocks.length > 0);

  return (
    <>
      <PageHeading
        title="Schedule"
        lead={
          anyBlocks
            ? ESTIMATE_NOTE
            : "The running order has not been laid out yet. It goes up here once the organizers have built the grid."
        }
      >
        {schedule.end && anyBlocks && (
          <p className="text-sm text-muted-foreground">
            The hall is currently projected to finish around{" "}
            <span className="font-medium text-foreground tabular-nums">{schedule.end}</span>.
          </p>
        )}
      </PageHeading>

      {/* Shared with `/brackets` — see `Changes`. */}
      <Changes moves={schedule.moves} />

      <Notices notices={schedule.notices} />

      {anyBlocks && (
        <p className="text-sm">
          <a
            href="#by-court"
            className="inline-flex items-center gap-1.5 rounded-md border bg-card px-3 py-1.5 underline-offset-4 hover:underline"
          >
            <ArrowDown className="size-3.5" aria-hidden />
            Skip to By court
          </a>
        </p>
      )}

      <section className="space-y-3">
        <SectionHeading>All Divisions</SectionHeading>
        {schedule.divisions.length === 0 ? (
          <Empty>No divisions are running this year yet.</Empty>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {schedule.divisions.map((division) => (
              <DivisionRow key={division.divisionId} division={division} />
            ))}
          </ul>
        )}
      </section>

      {anyBlocks && (
        <section id="by-court" className="scroll-mt-4 space-y-3">
          <SectionHeading>By court</SectionHeading>
          <p className="text-sm text-muted-foreground">
            The order each court works through. Times are estimates from the running order —
            follow the division order and listen for announcements. Do not leave for lunch until it
            is announced or you are done playing.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {schedule.courts.map((column) => (
              <div key={column.court} className="rounded-lg border bg-card p-3">
                <CourtBadge court={column.court} />
                {column.blocks.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">Nothing on this court.</p>
                ) : (
                  <ol className="mt-3 space-y-2">
                    {column.blocks.map((block, index) => (
                      <li
                        key={`${block.divisionId ?? block.label}-${index}`}
                        className={cn(
                          "flex items-baseline gap-2 text-sm",
                          block.state === "done" && "text-muted-foreground"
                        )}
                      >
                        <span className="w-11 shrink-0 tabular-nums text-muted-foreground">
                          {block.start}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn(block.state === "done" && "line-through")}>
                            {block.label}
                          </span>
                          {block.state === "live" && (
                            <span className="ml-2 align-middle">
                              <RunBadge state="live" />
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/**
 * One division's answer: court, time, and how far through it is.
 *
 * A division with no projected time says so rather than showing a guess. That
 * happens for a division nobody has put on the grid, and for one whose matches
 * sit on a court its division no longer has — `projectSchedule` tells those two
 * apart and the organizer's screen reports the difference, because it is a
 * difference an organizer can act on. A competitor cannot, so both read the
 * same here: ask at the court.
 */
function DivisionRow({ division }: { division: PublicDivisionWhen }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 p-3">
      <span className="w-14 shrink-0 text-base font-semibold tabular-nums">
        {division.startsAt ?? <span className="text-xs font-normal text-muted-foreground">TBA</span>}
      </span>

      <span className="min-w-0 flex-1">
        <Link
          href={`/divisions#${division.divisionId}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {division.name}
        </Link>
        {division.matchesExpected > 0 && (
          <span className="ml-2 text-xs text-muted-foreground tabular-nums">
            {division.drawn
              ? `${division.matchesDone} of ${division.matchesExpected} played`
              : `about ${division.matchesExpected} matches`}
          </span>
        )}
        {!division.startsAt && (
          <span className="block text-xs text-muted-foreground">
            No time yet — ask at the court on the day.
          </span>
        )}
      </span>

      <RunBadge state={division.state} />
      <CourtBadges courts={division.courts} />
    </li>
  );
}
