"use client";

import * as React from "react";
import { Search, UtensilsCrossed } from "lucide-react";

import { Input } from "@/components/ui/input";
import type { PortalEntrant } from "@/lib/dojo-portal";
import type { MealItemTotal, MealSummary } from "@/lib/meals";
import { cn } from "@/lib/utils";

/**
 * Day by day, item by item, names grouped under the option they chose.
 *
 * Only meal items with a choice to make — the "which" in "who ordered which
 * Saturday and Sunday lunch." An item with no options (a fixed-menu dinner) has
 * nothing to differentiate and is left out; its headcount already shows up in
 * "Days" on the roster.
 *
 * Never shows money. A rep can see whether somebody is paid and never what
 * anything costs, which is why `mealSummary.revenueCents` is not read here.
 *
 * **Rebuilt** from an organizer reading it against real data. Three things
 * were wrong and all three were about what a person standing at a table
 * actually needs:
 *
 *   1. *"fed vs portions not really needed. Rather # of total ordered."* The
 *      header carried two numbers whose difference almost never matters — the
 *      one time it does is a person taking two, and that is on their own row.
 *   2. *"if I type a name, the information isn't helpful — we want to know how
 *      many he ordered."* Searching "yur" printed `Grilled chicken (5): Yuriy
 *      Fuksenko`, where the 5 is everybody's total. Filtered to one person, the
 *      only number worth showing is theirs.
 *   3. The day belonged in a control, not in the search box. *"a quick filter
 *      button by day rather than having it be part of the search bar."*
 */
export function LunchSection({
  mealSummary,
  entrants,
}: {
  mealSummary: MealSummary;
  entrants: PortalEntrant[];
}) {
  const [query, setQuery] = React.useState("");
  const [day, setDay] = React.useState<string | null>(null);

  const allDays = mealSummary.byDay
    .map((d) => ({
      ...d,
      items: d.items.filter((item) => item.dayIds.includes(d.dayId) && item.options.length > 0),
    }))
    .filter((d) => d.items.length > 0);

  if (!allDays.length) {
    return (
      <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
        Nobody from your dojo has ordered a meal yet.
      </p>
    );
  }

  const days = day ? allDays.filter((d) => d.dayId === day) : allDays;
  const q = query.trim().toLowerCase();

  /** Who the search names, when it names somebody. Drives the per-person view. */
  const person = q
    ? entrants.find((e) => e.name.toLowerCase().includes(q) && e.meals.length > 0)
    : undefined;

  const sensei = entrants.filter(
    (e) =>
      e.atSenseiTable &&
      e.meals.length > 0 &&
      // A note about somebody else is noise while looking one person up.
      (!person || person.registrationId === e.registrationId)
  );

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <UtensilsCrossed className="mt-0.5 size-4 shrink-0" aria-hidden />
        Who ordered what. Please use this to hand out meals to your team.
      </p>

      {/*
        The day as buttons, above the search. Two controls doing two jobs, where
        one box doing both meant typing "Saturday" to see Saturday — which works
        and reads as a trick you have to know.
      */}
      {allDays.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <DayChip active={day === null} onClick={() => setDay(null)}>
            All days
          </DayChip>
          {allDays.map((d) => (
            <DayChip key={d.dayId} active={day === d.dayId} onClick={() => setDay(d.dayId)}>
              {d.dayLabel}
            </DayChip>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a person or a meal type"
          aria-label="Search the lunch list"
          className="pl-9"
        />
      </div>

      {sensei.length > 0 && (
        <p className="rounded-lg border bg-muted/30 p-3 text-sm">
          <span className="font-medium">
            {sensei.map((e) => e.name).join(", ")} {sensei.length === 1 ? "is" : "are"} at the
            sensei table
          </span>
          <span className="text-muted-foreground">
            , so their food is served there rather than with your dojo.
          </span>
        </p>
      )}

      {/*
        One person named: their own order, and their own numbers. The group
        totals beside a single name were the thing that read as unhelpful.
      */}
      {person ? (
        <PersonOrder person={person} days={days} />
      ) : (
        days.map((d) => {
          const items = d.items
            .map((item) => ({ item, options: matchingOptions(item, entrants, q) }))
            .filter(({ options }) => options.some((o) => o.names.length > 0));
          if (!items.length) return null;

          return (
            <div key={d.dayId} className="space-y-4">
              <h3 className="text-lg font-semibold">{d.dayLabel}</h3>
              {items.map(({ item, options }) => (
                <div key={item.priceItemId} className="space-y-3">
                  <p className="text-base font-medium">
                    {item.label}
                    <span className="ml-2 font-normal text-muted-foreground">
                      {item.portionCount} ordered
                    </span>
                  </p>
                  {/*
                    One bordered block per option, at reading size — 2026-08-24.
                    
                    It was a run of comma-separated names in `text-xs`: *"not the
                    easiest to read the names and see quantity — think about old
                    ppl needing to read this."* Handing out food means finding one
                    name in a list while holding a tray, and this is the only
                    thing on the page, so there is room to spend.
                    
                    Each name is its own line rather than wrapped prose, because
                    a wrapped run gives no fixed place for the eye to return to
                    after looking up at the table.
                  */}
                  {options.map((option) =>
                    option.names.length ? (
                      <div key={option.optionId} className="rounded-lg border">
                        <p className="border-b bg-muted/40 px-3 py-2 text-base font-medium">
                          {option.label}
                          <span className="ml-2 font-normal text-muted-foreground">
                            {option.portionCount} ordered
                          </span>
                        </p>
                        <ul className="divide-y">
                          {option.names.map((entry) => (
                            <li
                              key={entry.registrationId}
                              className="flex items-center gap-3 px-3 py-2 text-base"
                            >
                              {/*
                                The count **leads** the row — 2026-08-24, and the
                                organizer's reasoning beats the original: *"that
                                way the number is closer to the name and easier to
                                read."*
                                
                                It was right-aligned in its own column, which
                                scans vertically but puts a whole row's width
                                between the number and the person it is about.
                                Leading keeps the vertical column *and* closes
                                that gap; the fixed width is what lines the names
                                up under each other.
                              */}
                              <span
                                className={cn(
                                  "w-11 shrink-0 text-center tabular-nums",
                                  entry.quantity > 1
                                    ? "rounded-md bg-warn py-0.5 font-semibold text-warn-foreground"
                                    : "text-muted-foreground"
                                )}
                              >
                                ×{entry.quantity}
                              </span>
                              <span className="min-w-0 truncate">{entry.name}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null
                  )}
                </div>
              ))}
            </div>
          );
        })
      )}

      {q && !person && !days.some((d) =>
        d.items.some((item) => matchingOptions(item, entrants, q).some((o) => o.names.length > 0))
      ) && (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          Nothing matches that.{" "}
          <button type="button" onClick={() => setQuery("")} className="underline underline-offset-4">
            Show everything
          </button>
          .
        </p>
      )}
    </div>
  );
}

/**
 * One person's whole order — what they ordered, on which day, and how many.
 *
 * The organizer's second point, and it is the question actually asked at a
 * table: *"we want to know how many he ordered."* A person's name against
 * somebody else's total answers a different question badly.
 */
function PersonOrder({
  person,
  days,
}: {
  person: PortalEntrant;
  days: { dayId: string; dayLabel: string; items: MealItemTotal[] }[];
}) {
  const rows = days.flatMap((day) =>
    day.items.flatMap((item) =>
      person.meals
        .filter((m) => m.priceItemId === item.priceItemId)
        .map((m) => ({
          key: `${day.dayId}:${item.priceItemId}:${m.optionId ?? ""}`,
          day: day.dayLabel,
          label: item.options.find((o) => o.optionId === m.optionId)?.label ?? item.label,
          quantity: m.quantity,
        }))
    )
  );

  if (!rows.length) {
    return (
      <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
        {person.name} has not ordered a meal on {days.length === 1 ? "that day" : "any day"}.
      </p>
    );
  }

  const total = rows.reduce((n, r) => n + r.quantity, 0);

  return (
    <div className="space-y-2 rounded-lg border p-4">
      <p className="text-lg font-semibold">
        {person.name}
        <span className="ml-2 text-base font-normal text-muted-foreground">
          {total} {total === 1 ? "meal" : "meals"} in total
        </span>
      </p>
      <ul className="divide-y">
        {rows.map((row) => (
          <li key={row.key} className="flex items-center gap-3 py-2 text-base">
            {/*
              The count leads here too, so the eye lands in the same place on
              both screens. Always printed, even at one: on a per-person view the
              number *is* the answer, and hiding it at 1 would leave the reader
              working out whether its absence meant one or none.
            */}
            <span
              className={cn(
                "w-11 shrink-0 text-center tabular-nums",
                row.quantity > 1
                  ? "rounded-md bg-warn py-0.5 font-semibold text-warn-foreground"
                  : "text-muted-foreground"
              )}
            >
              ×{row.quantity}
            </span>
            <span className="w-24 shrink-0 text-sm text-muted-foreground">{row.day}</span>
            <span className="min-w-0 flex-1">{row.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DayChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3 py-1.5 text-sm transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

/**
 * The names under each option, narrowed by a dish search.
 *
 * The *person* case is handled above by `PersonOrder`, so this only has to deal
 * with an empty search or a dish name — which is why it no longer carries the
 * day, and why the asymmetry the old version needed is gone.
 */
function matchingOptions(
  item: MealItemTotal,
  entrants: PortalEntrant[],
  q: string
): {
  optionId: string;
  label: string;
  portionCount: number;
  names: { registrationId: string; name: string; quantity: number }[];
}[] {
  const broad = !q || item.label.toLowerCase().includes(q);

  return item.options.map((option) => {
    const show = broad || option.label.toLowerCase().includes(q);
    const names = show
      ? entrants
          .flatMap((entrant) =>
            entrant.meals
              .filter((m) => m.priceItemId === item.priceItemId && m.optionId === option.optionId)
              .map((m) => ({
                registrationId: entrant.registrationId,
                name: entrant.name,
                quantity: m.quantity,
              }))
          )
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];

    return {
      optionId: option.optionId,
      label: option.label,
      portionCount: option.portionCount,
      names,
    };
  });
}
