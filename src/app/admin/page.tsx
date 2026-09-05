import { BRAND } from "@/lib/branding";
import { eventYear } from "@/lib/events-store";
import Link from "next/link";
import { AlertTriangle, Check, Circle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDashboardSummary, type DashboardSummary } from "@/lib/dashboard-admin";
import type { AgeSplit, DojoBreakdown } from "@/lib/dashboard";
import { getTournamentYear, mailPause } from "@/lib/config";
import { itemsOnDay, type MealSummary } from "@/lib/meals";
import { getMealSummary, getOrganizerDinner } from "@/lib/meals-admin";
import { formatCents } from "@/lib/pricing";
import { RANK_LABEL, type RankGrade } from "@/types";
import { requireViewer } from "@/lib/roles";
import { hasRole } from "@/lib/roles-client";
import { effectiveRole } from "@/lib/view-as";
import { viewAsRole } from "@/lib/view-as-session";
import { getSetupStatus, type CheckState } from "@/lib/setup-status";
import { offerSetupWizard } from "@/lib/setup/model";
import { Button } from "@/components/ui/button";
import { frozenColumn } from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const STATE_ICON: Record<CheckState, typeof Check> = {
  ok: Check,
  todo: Circle,
  blocked: AlertTriangle,
};

const STATE_STYLE: Record<CheckState, string> = {
  ok: "text-success",
  todo: "text-muted-foreground",
  blocked: "text-destructive",
};

export default async function AdminDashboard() {
  // The layout already guarded this route; re-checking here is deliberate.
  // A page that reads data should not depend on a parent's guard staying put.
  const guard = await requireViewer();
  if (!guard.ok) return null;

  const year = await getTournamentYear();
  /*
   * What the headings print, which is not always what locates the documents.
   *
   * For an event whose id is not its year the threaded key is that id, which
   * the dashboard printed as its heading. `eventYear` is the cached way back to the
   * year the event actually is, and it is a no-op for every ordinary event
   * where the two are the same string.
   */
  const shownYear = await eventYear(year);

  /**
   * The cut-down dashboard — staff and viewers.
   *
   * `/admin` is the landing page, so a role that may not read this screen has
   * nowhere to arrive: they would sign in and meet a refusal on the only page
   * they were sent to. That was the one permissions rule that blocked sign-in
   * outright, and this is its fix.
   *
   * **What they get is the meals card and two doors**, because that is the job:
   * hand out food, and work a court or a check-in. What they do not get is the
   * money, the head counts, the per-dojo table or the setup checklist — not
   * hidden with CSS but never fetched, which is why this returns early rather
   * than filtering the full summary below.
   *
   * `getMealSummary` rather than `getDashboardSummary` for the same reason: the
   * full summary computes what was collected net of processor fees, and there
   * is no version of "we did not render it" that makes computing it correct.
   *
   * **Drawn as the preview role, not the real one** — deliberately, and it is
   * the same category as the sidebar filtering in `admin/layout.tsx`. Which
   * dashboard you get is presentational: the guard above is `requireViewer()`
   * either way, and neither `getMealSummary` nor `getDashboardSummary` is
   * behind a role. So an admin previewing as staff sees what staff see,
   * which is the only way anyone holding the top role can check this screen.
   * The preview rule is intact — the chrome lies, the boundary does not.
   */
  const drawnAs = effectiveRole(guard.session.staff?.role ?? "viewer", await viewAsRole());
  if (!hasRole(drawnAs, "admin")) {
    const [meals, organizerDinner] = await Promise.all([
      getMealSummary(year),
      getOrganizerDinner(year),
    ]);

    return (
      <main className="mx-auto max-w-3xl space-y-6 p-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{shownYear}</h1>
          <p className="text-sm text-muted-foreground">
            Meal counts for handing out, and the two screens you work from.
          </p>
        </header>

        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            href="/score"
            className="rounded-lg border p-4 hover:bg-muted focus-visible:outline-2"
          >
            <span className="block font-medium">Score a court</span>
            <span className="block text-sm text-muted-foreground">
              Pick a court and mark the sheet.
            </span>
          </Link>
          <Link
            href="/admin/check-in"
            className="rounded-lg border p-4 hover:bg-muted focus-visible:outline-2"
          >
            <span className="block font-medium">Check-in</span>
            <span className="block text-sm text-muted-foreground">
              Tick people in at a door.
            </span>
          </Link>
        </div>

        {meals ? (
          <MealsCard meals={meals} organizerDinner={organizerDinner} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {year} has no price list yet, so there is nothing to total.
          </p>
        )}
      </main>
    );
  }

  const paused = await mailPause();
  const status = await getSetupStatus(year);

  // Decided in lib/setup/model.ts so it can be checked without a browser.
  const showSetupWizard = offerSetupWizard(status.checks, hasRole(drawnAs, "admin"));
  // Nothing to total until Firestore itself is reachable — same gate the
  // checklist below already uses.
  const summary = status.firestoreReady ? await getDashboardSummary(year) : null;

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      {/*
        Mail is being held. Stated here rather than only on the Mail card
        because the card is halfway down a long page and this is the fact that
        changes what every other screen means — an organizer who sends an
        invoice and sees nothing arrive should find out why in one glance
        rather than by debugging Resend.
      */}
      {paused && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          {/*
            An exception has to be named here, not just counted. "Mail is paused"
            over a pause that is sending real sign-in links to real people is the
            one sentence on this page that could get somebody mailed by accident,
            and it would read as reassurance while it happened.
          */}
          <p className="font-medium">
            {paused.except?.length
              ? `Mail is paused — except ${paused.except.join(", ")}, which ${
                  paused.except.length === 1 ? "is" : "are"
                } being sent for real.`
              : "Mail is paused — nothing is being sent."}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Held since {paused.at.slice(0, 10)}, by {paused.by}
            {paused.note ? ` — ${paused.note}` : ""}. Every message that would have gone out is
            recorded in the mail log with its full body, including sign-in links. Turn it back on
            with <code>npm run mail:resume</code>
            {paused.except?.length ? (
              <>
                , or hold the exception again with{" "}
                <code>npm run mail:deny -- {paused.except[0]}</code>
              </>
            ) : null}
            .
          </p>
        </div>
      )}

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{BRAND.name} {shownYear}</h1>
        <p className="text-sm text-muted-foreground">
          Signed in as {guard.session.email}.
        </p>
      </div>

      {summary && <Standing summary={summary} />}

      <Card>
        <CardHeader>
          <CardTitle>Setting up, in order</CardTitle>
          <CardDescription>
            {status.firestoreReady
              ? "Each step feeds the next. Divisions decide the rules and match times; the schedule decides which courts they run on; the draw needs both."
              : "The database is not reachable, so nothing else can be checked."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/*
            The way anybody finds the interview.

            `/admin/setup` is not in the sidebar, because after the first run it
            is the wrong tool — the editors handle "change one price" and it
            does not. But a first-run wizard nobody can reach is not a feature,
            and the person who most needs it is the one who has just deployed
            and does not know the URL. So it is offered exactly while it is the
            right answer: admin, nothing configured yet, nobody entered.
          */}
          {showSetupWizard && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
              <div className="space-y-0.5 text-sm">
                <p className="font-medium">Answer some questions instead</p>
                <p className="text-muted-foreground">
                  A guided run through the whole list — dates, divisions, prices — in one pass.
                </p>
              </div>
              <Button size="sm" nativeButton={false} render={<Link href="/admin/setup" />}>
                {/*
                  `shownYear`, like every other heading on this page — `year`
                  is the *event id*, which is a year for an ordinary event and
                  an opaque id for an event that has one. The button printed
                  that id the first time
                  this card was reachable from one.
                */}
                Set up {shownYear}
              </Button>
            </div>
          )}
          <ol className="space-y-4">
            {status.checks.map((check, index) => {
              const StateIcon = STATE_ICON[check.state];
              const waitingOn = (check.after ?? []).filter(
                (id) => status.checks.find((c) => c.id === id)?.state === "todo"
              );
              const waitingLabels = waitingOn
                .map((id) => status.checks.find((c) => c.id === id)?.label)
                .filter(Boolean);

              return (
                <li key={check.id} className="flex gap-3">
                  <span className="mt-0.5 w-4 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <StateIcon className={cn("mt-0.5 size-4 shrink-0", STATE_STYLE[check.state])} />
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium leading-none">
                      {check.href ? (
                        <Link href={check.href} className="hover:underline">
                          {check.label}
                        </Link>
                      ) : (
                        check.label
                      )}
                    </p>
                    <p className="text-sm text-muted-foreground">{check.detail}</p>
                    {/* Not a block — an organizer can do these in any order and
                        sometimes has to. It is worth knowing which ones will
                        need redoing if they do. */}
                    {waitingLabels.length > 0 && check.state !== "ok" && (
                      <p className="text-xs text-muted-foreground">
                        Usually after {waitingLabels.join(" and ")}.
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>
    </main>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Where the tournament stands
//
// The checklist above answers "is this configured". Everything below answers
// "what has happened" — own framing, and the reason the numbers
// sit above the checklist rather than replacing it: a dashboard with no
// entrants yet should still show the setup steps, and one with 200 should not
// bury them.
//
// Built against an organizer's own list of what they read. Three deletions are
// as much the point as the additions:
//
//   - **Money is one card, not five stats**, and the headline is *net* — what
//     is in hand — with collected underneath it. Gross was the largest figure
//     on the screen and the least actionable.
//   - **The per-dojo table carries no money at all.** Its "Billed" column was
//     what entries *cost*, which is neither what was collected nor what is
//     owed, and it was doing nothing but inviting the wrong conclusion.
//   - **Meals carry no money and no "total fed".** The catering question is a
//     head count per sitting; the revenue question is answered above, once.
//
// `requireViewer()` guards this whole page, and every figure here is read-only
// — no button here can resolve a flag, send an invoice or record a refund.
// Anything that needs doing links to the admin screen that can do it.
// ─────────────────────────────────────────────────────────────────────────────

function Standing({ summary }: { summary: DashboardSummary }) {
  const { money, queue, shinpan, teams } = summary;
  const waiting = queue.flagCount + queue.owedCount + queue.refundPendingCount;
  const shinpanBar =
    shinpan.minRankValue == null
      ? "no rank bar set yet"
      : `${RANK_LABEL[gradeFor(shinpan.minRankValue)]} and above`;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Net first and largest. The money billed is not the money in hand,
            and an organizer budgeting a hall against gross is short by the
            processor's cut — 194 carts at $0.49 before a percentage point. */}
        <div className="rounded-lg border p-4">
          <p className="text-xs text-muted-foreground">In hand, after fees</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{formatCents(money.netCents)}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatCents(money.grossCents)} collected
            {money.transactions > 0 ? ` across ${money.transactions} payments` : ""}
            {money.estimated ? ", fees estimated" : ""}
          </p>
        </div>
        <Stat label="Entrants" value={String(summary.entrantCount)} hint={`${summary.dojos.withEntrants} dojos`} />
        <Stat
          label="Teams"
          value={String(teams.teamCount)}
          hint={
            teams.unplaced > 0
              ? `${teams.unplaced} still to place, ${teams.lookingForTeam} asking for an open team`
              : "everybody placed"
          }
        />
        <Stat
          label="Eligible shinpan"
          value={String(shinpan.eligible)}
          hint={`${shinpanBar} · ${shinpan.shinpanOnly} shinpan-only, ${shinpan.volunteerOnly} volunteer-only`}
        />
      </div>

      {(money.outstandingCents > 0 || money.refundPendingCents > 0 || waiting > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Waiting on you</CardTitle>
            <CardDescription>Acted on from the registrations screen.</CardDescription>
          </CardHeader>
          <CardContent>
            {waiting === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing waiting.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {queue.flagCount > 0 && (
                  <WaitingRow
                    label={`${queue.flagCount} issue${queue.flagCount === 1 ? "" : "s"} flagged by a dojo`}
                  />
                )}
                {queue.owedCount > 0 && (
                  <WaitingRow
                    label={`${queue.owedCount} unpaid cart${queue.owedCount === 1 ? "" : "s"}`}
                    detail={formatCents(money.outstandingCents)}
                  />
                )}
                {queue.refundPendingCount > 0 && (
                  <WaitingRow
                    label={`${queue.refundPendingCount} refund${queue.refundPendingCount === 1 ? "" : "s"} requested`}
                    detail={formatCents(money.refundPendingCents)}
                  />
                )}
              </ul>
            )}
            <Link
              href="/admin/registrations"
              className="mt-3 inline-block text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              Open registrations →
            </Link>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <DaysCard summary={summary} />
        {summary.meals && (
          <MealsCard meals={summary.meals} organizerDinner={summary.organizerDinner} />
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Entered, by division</CardTitle>
          <CardDescription>Competing only — shinpan-only and volunteer-only are not counted.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <DivisionList title="Individual" divisions={summary.divisions.individual} />
          <DivisionList title="Team" divisions={summary.divisions.team} />
          {summary.divisions.individual.length === 0 && summary.divisions.team.length === 0 && (
            <p className="text-sm text-muted-foreground">No active divisions yet.</p>
          )}
        </CardContent>
      </Card>

      {summary.mail.sent + summary.mail.failed + summary.mail.paused > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Mail</CardTitle>
            <CardDescription>
              {/* Answers "did an ask get through" — the invoice path already depends
                  on mailLog to tell that apart from "asked", and nothing showed it
                  until now. */}
              Every send attempted since this year started.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
              <span>
                <span className="font-semibold tabular-nums">{summary.mail.sent}</span> sent
              </span>
              <span>
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    summary.mail.failed > 0 && "text-destructive"
                  )}
                >
                  {summary.mail.failed}
                </span>{" "}
                failed
              </span>
              {summary.mail.paused > 0 && (
                <span>
                  <span className="font-semibold tabular-nums">{summary.mail.paused}</span> held
                  while paused
                </span>
              )}
            </div>
            {summary.mail.recentFailures.length > 0 && (
              <ul className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
                {summary.mail.recentFailures.map((entry) => (
                  <li key={entry.id} className="truncate">
                    <span className="font-medium text-foreground">{entry.to}</span> — {entry.subject}
                    <span className="ml-1">({entry.error ?? "no reason given"})</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {summary.dojos.rows.length > 0 && <DojoTable summary={summary} />}
    </div>
  );
}

/** `RankValue` back to the grade whose label reads best in a sentence. */
function gradeFor(value: number): RankGrade {
  const grades: RankGrade[] = ["1-dan", "2-dan", "3-dan", "4-dan", "5-dan", "6-dan", "7-dan", "8-dan"];
  return grades[Math.min(Math.max(value, 1), 8) - 1];
}

/**
 * How many people on each day.
 *
 * `purchases` is shown only when a day sells more than one way in, and that is
 * the honest form of the organizer's "Saturday whole day versus half" — the
 * app has no half-day field, it has what people bought. See the note at the
 * top of `lib/dashboard.ts`.
 */
function DaysCard({ summary }: { summary: DashboardSummary }) {
  const split = summary.youthCutoff != null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>In the hall</CardTitle>
        <CardDescription>
          {split
            ? `Attending each day. Youth is ${summary.youthCutoff} and under, the cutoff the price list carries.`
            : "Attending each day. No price item carries a youth rate, so there is no youth count to show."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {summary.days.length === 0 && (
          <p className="text-sm text-muted-foreground">No days are configured yet.</p>
        )}
        {summary.days.map((day) => (
          <div key={day.dayId} className="border-b pb-2 last:border-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium">{day.dayLabel.split("—")[0].trim()}</span>
              <span className="tabular-nums">
                <span className="font-semibold">{day.people.total}</span>
                {split && day.people.total > 0 && (
                  <span className="ml-2 text-xs text-muted-foreground">
                    {day.people.adult} adult · {day.people.youth} youth
                  </span>
                )}
              </span>
            </div>
            {day.purchases.length > 1 && (
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                {day.purchases.map((purchase) => (
                  <li key={purchase.priceItemId} className="flex justify-between gap-3">
                    <span className="truncate">{purchase.label}</span>
                    <span className="tabular-nums">{purchase.headCount}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * Head counts per sitting. No money, and no "total fed".
 *
 * By day rather than by item, because the question is "how many will sit down
 * to this" and an item's own total spans nothing an organizer plans against.
 */
function MealsCard({
  meals,
  organizerDinner,
}: {
  meals: MealSummary;
  organizerDinner: DashboardSummary["organizerDinner"];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Meals</CardTitle>
        <CardDescription>Head count per sitting. Portions differ when somebody takes two.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {meals.byDay.map((day) => {
          const items = itemsOnDay(day, day.dayId).filter((item) => item.headCount > 0);
          if (!items.length) return null;
          return (
            <div key={day.dayId} className="border-b pb-2 last:border-0 last:pb-0">
              <p className="text-xs font-medium text-muted-foreground">
                {day.dayLabel.split("—")[0].trim()}
              </p>
              <ul className="mt-1 space-y-0.5 text-sm">
                {items.map((item) => (
                  <li key={item.priceItemId} className="flex items-baseline justify-between gap-3">
                    <span className="truncate">{item.label}</span>
                    <span className="shrink-0 tabular-nums">
                      {item.headCount}
                      {item.portionCount !== item.headCount && (
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({item.portionCount} portions)
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {/* Sunday dinner is the organizers' dinner: no price, never sold, and
            asked of the host dojos only. It is an RSVP, so it sits apart from
            the sittings above rather than being totalled with them. */}
        <div className="border-t pt-2">
          <p className="text-xs font-medium text-muted-foreground">Sunday dinner</p>
          {organizerDinner.asked === 0 ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              The organizers&apos; dinner — no price, host dojos only. Nobody has been asked yet.
            </p>
          ) : (
            <p className="mt-0.5 text-sm">
              <span className="font-semibold tabular-nums">{organizerDinner.yes}</span> coming
              <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                {organizerDinner.maybe} maybe · of {organizerDinner.asked} asked
              </span>
            </p>
          )}
        </div>
        <Link
          href="/admin/meals"
          className="inline-block text-xs text-muted-foreground hover:text-foreground hover:underline"
        >
          By dojo, by type, and the sensei table →
        </Link>
      </CardContent>
    </Card>
  );
}

/**
 * Per dojo, and deliberately no money.
 *
 * Sunday is broken into the three things that happen on it — individuals,
 * teams, and everybody in the hall who is not competing — because that is how
 * the organizer described reading it, and because "42 people from BAY" hides
 * whether that is 40 competitors and two referees or the other way round.
 */
function DojoTable({ summary }: { summary: DashboardSummary }) {
  const split = summary.youthCutoff != null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dojos</CardTitle>
        <CardDescription>
          Who is coming, from where.{" "}
          {split ? `Youth is ${summary.youthCutoff} and under. ` : ""}
          Roster confirmed means the club&apos;s rep has signed off their list in the portal.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className={cn("py-1.5 pr-3 font-normal", frozenColumn)}>Dojo</th>
                {summary.days.map((day) => (
                  <th key={day.dayId} className="py-1.5 pr-3 text-right font-normal">
                    {day.dayLabel.split("—")[0].trim()}
                  </th>
                ))}
                {/* The three things that happen on the tournament day. They
                    do not have to add to that day's column: somebody can come
                    on Sunday to watch, which made expressible. */}
                <th className="py-1.5 pr-3 text-right font-normal">Individuals</th>
                <th className="py-1.5 pr-3 text-right font-normal">Teams</th>
                <th className="py-1.5 pr-3 text-right font-normal">Not competing</th>
                <th className="py-1.5 pr-3 font-normal">Roster</th>
              </tr>
            </thead>
            <tbody>
              {summary.dojos.rows.map((dojo) => (
                <DojoRow
                  key={dojo.dojoId}
                  dojo={dojo}
                  dayIds={summary.days.map((d) => d.dayId)}
                  split={split}
                />
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function DojoRow({
  dojo,
  dayIds,
  split,
}: {
  dojo: DojoBreakdown;
  dayIds: string[];
  split: boolean;
}) {
  const notCompeting = dojo.shinpanOnly + dojo.volunteerOnly;
  return (
    <tr className="border-b align-top last:border-0">
      <td className={cn("py-1.5 pr-3", frozenColumn)}>
        <Link href={`/admin/registrations?dojo=${dojo.dojoId}`} className="hover:underline">
          {dojo.dojoLabel}
        </Link>
        <span className="ml-1 text-xs text-muted-foreground">{dojo.entrantCount}</span>
      </td>
      {dayIds.map((dayId) => {
        const day = dojo.days.find((d) => d.dayId === dayId);
        return (
          <td key={dayId} className="py-1.5 pr-3 text-right tabular-nums">
            <SplitCell value={day ?? { youth: 0, adult: 0, total: 0 }} split={split} />
          </td>
        );
      })}
      <td className="py-1.5 pr-3 text-right tabular-nums">
        <SplitCell value={dojo.individuals} split={split} />
      </td>
      <td className="py-1.5 pr-3 text-right tabular-nums">
        <SplitCell value={dojo.teamPlayers} split={split} />
        <span className="block text-xs text-muted-foreground">
          {dojo.teams.teamCount} team{dojo.teams.teamCount === 1 ? "" : "s"}
          {dojo.teams.unplaced > 0 && `, ${dojo.teams.unplaced} spare`}
        </span>
      </td>
      <td className="py-1.5 pr-3 text-right tabular-nums">
        {notCompeting === 0 ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <>
            {notCompeting}
            <span className="block text-xs text-muted-foreground">
              {dojo.shinpanOnly} shinpan, {dojo.volunteerOnly} staff
            </span>
          </>
        )}
      </td>
      <td className="py-1.5 pr-3">
        {dojo.rosterConfirmed ? (
          <span className="text-success">confirmed</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
    </tr>
  );
}

function SplitCell({ value, split }: { value: AgeSplit; split: boolean }) {
  if (value.total === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <>
      {value.total}
      {split && value.youth > 0 && (
        <span className="block text-xs text-muted-foreground">
          {value.adult} adult, {value.youth} youth
        </span>
      )}
    </>
  );
}

function DivisionList({
  title,
  divisions,
}: {
  title: string;
  divisions: { id: string; name: string; count: number }[];
}) {
  if (!divisions.length) return null;
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="space-y-1 text-sm">
        {divisions.map((division) => (
          <li key={division.id} className="flex items-baseline justify-between gap-3">
            <span className="truncate">{division.name}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{division.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function WaitingRow({ label, detail }: { label: string; detail?: string }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5">
        <AlertTriangle className="size-3.5 text-destructive" />
        {label}
      </span>
      {detail && <span className="tabular-nums text-muted-foreground">{detail}</span>}
    </li>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warn";
}) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", tone === "warn" && "text-destructive")}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
