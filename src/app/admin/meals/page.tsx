import Link from "next/link";
import { Printer } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getTournamentYear } from "@/lib/config";
import { getMealSummary, getOrganizerDinner, getUnsoldMealItems } from "@/lib/meals-admin";
import type { OrganizerDinner } from "@/lib/meals-admin";
import { itemsOnDay, type MealItemTotal } from "@/lib/meals";
import { getSettings } from "@/lib/tournament";
import { requireViewer } from "@/lib/roles";
import { hasRole } from "@/lib/roles-client";

import { MealsByDojo } from "./by-dojo";
import { DishCounts } from "./dish-chips";
import { SenseiTable } from "./sensei-table";

export const metadata = { title: "Meals" };
export const dynamic = "force-dynamic";

/**
 * What has been ordered, for whoever runs catering.
 *
 * All the arithmetic lives in the pure `lib/meals.ts`, checked against real
 * rows from a real registration sheet by `npm run verify:meals`; this
 * page only lays the answer out.
 *
 * **Built around the accounting model, not around a nicer layout.** The
 * organizer said most of these numbers were wrong and they were right: a paper
 * process kept the dojo sheets as club members only, the guest sensei on a tab
 * of their own, and the grand total as both. Their *"28 beef and 23 chicken"*
 * is the dojo sheets' 25 and 20 plus the sensei tab's 3 and 3. So the page is
 * now three layers that add up rather than three views of one number:
 *
 *   1. **Per day** — the grand total, which is what the caterer orders.
 *   2. **The sensei table** — its own summary, then what each sensei ordered.
 *   3. **By dojo** — everybody else, and the two halves make the total.
 *
 * **And then again for the two people who read it.** Layer 1 is written for whoever places the order — a
 * meal you choose between prints how many of each and not how many people,
 * because nobody orders 45 trays of a thing that comes in two kinds. Layer 2
 * is written for whoever lays the top table — one roster in seating order,
 * arrangeable by dragging, with each sensei's dish in a colour beside its
 * name, and only the meals that carry a choice at all. Both are the same
 * predicate, `itemsWithChoices`, and both read the price list rather than the
 * word "lunch".
 *
 * Three things the organizer asked to have *removed* are as much the point:
 * revenue and "total fed" are gone from the top (money is answered once, on
 * the dashboard), and "by item" is gone entirely because by item and by day
 * were the same table twice.
 */
export default async function MealsPage() {
  const guard = await requireViewer();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [summary, settings, unsold, organizerDinner] = await Promise.all([
    getMealSummary(year),
    getSettings(year),
    getUnsoldMealItems(year),
    getOrganizerDinner(year),
  ]);

  if (!summary) {
    return (
      <main className="mx-auto max-w-5xl space-y-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Meals</h1>
        <p className="text-sm text-muted-foreground">
          {year} has no settings or price list yet, so there is nothing to total.
        </p>
      </main>
    );
  }

  const days = (settings?.days ?? []).map((d) => ({ id: d.id, label: d.label }));

  /*
   * `/print/meals` is admin-only and stays that way — the tick-box sheet is
   * printed in advance, and staff and viewers read this screen on a phone as
   * the backup to it. So the button is hidden rather
   * than left to refuse them: a link to a page you may not open is worse than
   * no link, and this screen is the one place the two audiences meet.
   */
  const mayPrint = hasRole(guard.session.staff?.role ?? "viewer", "admin");

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Meals</h1>
          <p className="text-sm text-muted-foreground">
            Every meal on file for {year}. A meal you choose between shows how many of each to
            order; one everybody gets the same shows how many people.
          </p>
        </div>
        {mayPrint && (
          <Link
            href="/print/meals"
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
          >
            <Printer className="size-3.5" />
            Print by dojo
          </Link>
        )}
      </header>

      <Card>
        <CardHeader>
          <CardTitle>By day</CardTitle>
          <CardDescription>
            Everybody, sensei included — this is the number the caterer orders against. How it is
            delivered is the split below.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {days.map((day) => {
            const bucket = summary.byDay.find((d) => d.dayId === day.id);
            const items = bucket ? itemsOnDay(bucket, day.id) : [];
            return (
              <div key={day.id} className="space-y-1.5">
                <h3 className="text-sm font-medium">{day.label.split("—")[0].trim()}</h3>
                {items.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No meals are sold for this day.</p>
                ) : (
                  <ul className="space-y-1">
                    {items.map((item) => (
                      <ItemLine key={item.priceItemId} item={item} />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          <OrganizerDinnerLine dinner={organizerDinner} />
          {unsold.length > 0 && (
            <p className="border-t pt-3 text-xs text-muted-foreground">
              {unsold.map((i) => i.label).join(", ")}{" "}
              {unsold.length === 1 ? "is" : "are"} on the price list but not on sale, so nothing is
              counted for {unsold.length === 1 ? "it" : "them"}.{" "}
              <Link href="/admin/pricing" className="underline">
                Prices
              </Link>{" "}
              is where that switch is.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sensei table</CardTitle>
          <CardDescription>
            {/* Not a heading over the same rows — these people are *removed*
                from their dojo's block below, which is how the caterer's sheets are
                kept and why the organizer's totals and this app's disagreed. */}
            7 Dan and above by default, plus anybody moved here. Counted here and{" "}
            <strong>not</strong> in their dojo&apos;s block, so the two halves make the day totals
            above. Drag to arrange the seats — top seat first, and the printed sheet follows.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SenseiTable sensei={summary.senseiTable} days={days} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>By dojo</CardTitle>
          <CardDescription>
            Club members only. Open a dojo to see who ordered what, and to move somebody to the
            sensei table.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <MealsByDojo dojos={summary.byDojo} days={days} />
        </CardContent>
      </Card>
    </main>
  );
}

/**
 * Sunday dinner — the organizers' dinner, which is an RSVP rather than a sale.
 *
 * The organizer asked for a Sunday dinner head count and this screen used to
 * answer "there is no such item on the price list", which was true and useless.
 * *"Sun dinner has no price and is only available for certain dojos (who help
 * organize)"* — so it is `VolunteerAnswers.organizerDinner`, which the
 * registration form already asks of host-dojo members only, and which nothing
 * had ever read.
 *
 * **The denominator is shown, and it is the point.** Nought out of nought means
 * the question reached nobody — which is what the data says, because that year's
 * spreadsheet had nowhere to record it — and that is a different fact from
 * everybody declining. Saying "0" alone would be the second.
 */
function OrganizerDinnerLine({ dinner }: { dinner: OrganizerDinner }) {
  return (
    <div className="space-y-1 border-t pt-3">
      <h3 className="text-sm font-medium">Sunday dinner</h3>
      {dinner.asked === 0 ? (
        <p className="text-xs text-muted-foreground">
          The organizers&apos; dinner. It has no price and is not sold — it is a yes/no/maybe on
          the registration form, asked only of the host dojos. <strong>Nobody has been asked
          yet</strong> for this year, which is not the same as nobody coming: none of the imported
          registrations carries the answer.
        </p>
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
            <span className="font-semibold tabular-nums">{dinner.yes}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {dinner.maybe} maybe · {dinner.no} no · {dinner.asked} asked
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            The organizers&apos; dinner — no price, and the question is only put to the host dojos.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * One meal item on one day, written for the person placing the order.
 *
 * **An item with choices prints its choices and nothing else.** The organizer
 * settled this: *"for the lunches, I do not need to know how many ppl… this is
 * meant for the person who's placing the order for the food, so they do not
 * care how many ppl, just how many of each quantity is needed."* Saturday
 * lunch used to lead with **45**, a head count, above a grey aside reading 47
 * portions and a second reading 21 and 26 — three numbers, of which the
 * caterer needs the last two and can be actively misled by the first. Nobody
 * orders 45 trays.
 *
 * **An item with no choices keeps its head count**, which is the same
 * decision rather than the opposite one: Friday dinner has nothing to break
 * down, so the count of people *is* the quantity, and the adult/child split
 * on Saturday dinner stays because that year's caterer priced and plated the
 * two differently. Portions are still shown against it where they differ from
 * heads, because somebody taking two is the case that makes them differ.
 *
 * `itemsWithChoices` in `lib/meals.ts` is the same predicate the sensei table
 * uses, and it reads the price list rather than the word "lunch".
 */
function ItemLine({ item }: { item: MealItemTotal }) {
  const chosen = item.options.filter((o) => o.portionCount > 0);
  const byChoice = item.options.length > 0;
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 text-sm">
      <span className="min-w-40">{item.label}</span>
      {byChoice ? (
        chosen.length > 0 ? (
          <>
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <DishCounts item={item} className="text-sm" />
            </span>
            {/* The one number a caterer double-checks against an invoice, and
                it is not always the sum of the chips above: a choice that fell
                off the price list is counted in the item and in neither
                option. Kept small — it is a check, not the order. */}
            <span className="text-xs text-muted-foreground tabular-nums">
              {item.portionCount} total
            </span>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">Nobody has chosen yet.</span>
        )
      ) : (
        <>
          <span className="font-semibold tabular-nums">{item.headCount}</span>
          {item.portionCount !== item.headCount && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {item.portionCount} portions
            </span>
          )}
          {item.byAge && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {item.byAge.adultPortionCount} adult · {item.byAge.youthPortionCount} child (
              {item.byAge.youthMaxAge} and under)
            </span>
          )}
        </>
      )}
      {item.unmatchedOptions.length > 0 && (
        // A choice that no longer exists on the price list. The item total is
        // right and every option beneath it reads zero, which looks like a bug
        // in this screen and is a bug in Prices — so say which.
        <span className="text-xs text-destructive">
          {item.unmatchedOptions.reduce((sum, o) => sum + o.portionCount, 0)} ordered as{" "}
          {item.unmatchedOptions.map((o) => o.optionId).join(", ")}, which{" "}
          {item.unmatchedOptions.length === 1 ? "is" : "are"} not on the price list —{" "}
          <Link href="/admin/pricing" className="underline">
            fix the option ids
          </Link>
        </span>
      )}
    </li>
  );
}
