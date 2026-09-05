"use client";

import * as React from "react";
import { ChevronRight, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  choicesOnDay,
  itemsOnDay,
  type MealDojoBucket,
  type MealItemTotal,
  type MealPersonOrder,
} from "@/lib/meals";
import { frozenColumn } from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";

import { ChoiceChip, FilterChip, DishCounts } from "./dish-chips";
import { SeatButton } from "./seat-button";

/**
 * What each dojo ordered, and — when you open one — who ordered it.
 *
 * The organizer's ask was four things on one table: filter by day, sort,
 * search, and expand a dojo to see the names. All four are client-side over
 * data the page already has, because the whole answer is a few hundred rows
 * and a round trip per keystroke at a venue is the thing this app keeps
 * getting wrong when it does not think about it (see the check-in board's
 * note on folding writes locally).
 *
 * **The day filter is a filter on items, not a second aggregation.** Every
 * bucket carries every configured meal item with its `dayIds`, so "Saturday"
 * is `itemsOnDay(dojo, "sat")` — which is exactly why `aggregateMeals`
 * deliberately does not produce a day × dojo matrix.
 *
 * Nobody at the sensei table is in these rows. That is the accounting split,
 * not a hidden filter — the sensei block above holds them, and the two add to
 * the day totals at the top of the page.
 */

type Sort = "dojo" | "portions" | "people";

const SORTS: { value: Sort; label: string }[] = [
  { value: "dojo", label: "Dojo" },
  { value: "portions", label: "Most portions" },
  { value: "people", label: "Most people" },
];

export function MealsByDojo({
  dojos,
  days,
}: {
  dojos: MealDojoBucket[];
  days: { id: string; label: string }[];
}) {
  const [dayId, setDayId] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<Sort>("dojo");
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState<Set<string>>(new Set());

  const needle = query.trim().toLowerCase();

  const rows = React.useMemo(() => {
    const scoped = dojos
      .map((dojo) => {
        const items = (dayId ? itemsOnDay(dojo, dayId) : dojo.items).filter(
          (item) => item.portionCount > 0
        );
        const people = dojo.people.filter(
          (person) => !dayId || choicesOnDay(person, dayId).length > 0
        );
        const portionCount = items.reduce((sum, item) => sum + item.portionCount, 0);
        return { dojo, items, people, portionCount, headCount: people.length };
      })
      .filter((row) => row.portionCount > 0);

    // A search matches the club or anybody in it — a name is what an organizer
    // has when a caterer rings about one bento, and they rarely know the club.
    const matched = needle
      ? scoped.filter(
          (row) =>
            row.dojo.dojoLabel.toLowerCase().includes(needle) ||
            row.people.some((p) => p.name.toLowerCase().includes(needle))
        )
      : scoped;

    return [...matched].sort((a, b) => {
      if (sort === "portions") return b.portionCount - a.portionCount || a.dojo.dojoLabel.localeCompare(b.dojo.dojoLabel);
      if (sort === "people") return b.headCount - a.headCount || a.dojo.dojoLabel.localeCompare(b.dojo.dojoLabel);
      return a.dojo.dojoLabel.localeCompare(b.dojo.dojoLabel);
    });
  }, [dojos, dayId, needle, sort]);

  const totalPortions = rows.reduce((sum, row) => sum + row.portionCount, 0);

  const toggle = (dojoId: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(dojoId)) next.delete(dojoId);
      else next.add(dojoId);
      return next;
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <FilterChip active={dayId === null} onClick={() => setDayId(null)}>
          Every day
        </FilterChip>
        {days.map((day) => (
          <FilterChip key={day.id} active={dayId === day.id} onClick={() => setDayId(day.id)}>
            {day.label.split("—")[0].trim()}
          </FilterChip>
        ))}
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Dojo or name"
            className="h-8 w-48 pl-7 text-sm"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>Sort</span>
        {SORTS.map((option) => (
          <FilterChip key={option.value} active={sort === option.value} onClick={() => setSort(option.value)}>
            {option.label}
          </FilterChip>
        ))}
        <span className="ml-auto tabular-nums">
          {rows.length} dojo{rows.length === 1 ? "" : "s"} · {totalPortions} portions
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {needle ? "Nothing matches that." : "Nothing has been ordered for this day."}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((row) => {
            const expanded = open.has(row.dojo.dojoId);
            return (
              <li key={row.dojo.dojoId}>
                <button
                  type="button"
                  onClick={() => toggle(row.dojo.dojoId)}
                  className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-muted/50"
                >
                  <ChevronRight
                    className={cn(
                      "mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform",
                      expanded && "rotate-90"
                    )}
                  />
                  <span className="font-medium">{row.dojo.dojoLabel}</span>
                  <span className="ml-auto shrink-0 text-sm tabular-nums text-muted-foreground">
                    {row.headCount} eating · {row.portionCount} portion
                    {row.portionCount === 1 ? "" : "s"}
                  </span>
                </button>

                <div className="space-y-2 px-3 pb-3 pl-8">
                  <ul className="space-y-0.5 text-sm">
                    {row.items.map((item) => (
                      <li
                        key={item.priceItemId}
                        className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
                      >
                        <span>{item.label}</span>
                        {/* Same chips as the recap and the sensei table —
                            *"do the same for dojos so it's easy to see"*. A
                            club's mix used to be grey prose reading "26 — 14
                            beef, 12 chicken", which is the number you want
                            written as the thing you skip. */}
                        <DishCounts item={item} />
                        <span className="tabular-nums text-muted-foreground">
                          {item.portionCount}
                          {item.options.length === 0 ? "" : " total"}
                          {item.byAge &&
                            item.byAge.youthPortionCount > 0 &&
                            ` — ${item.byAge.adultPortionCount} adult, ${item.byAge.youthPortionCount} child`}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {expanded && <PeopleList people={row.people} items={row.items} dayId={dayId} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Who in this club ordered what.
 *
 * `items` is the club's own item totals, and it is here only to colour the
 * choices: `dishClass` is keyed to an option's position on the price list, and
 * a `MealChoiceLine` carries the option's id rather than its index. Passing the
 * items the row already computed is cheaper than looking the price list up
 * again per person, and it guarantees a name's chip is the colour of the count
 * directly above it.
 */
function PeopleList({
  people,
  items,
  dayId,
}: {
  people: MealPersonOrder[];
  items: MealItemTotal[];
  dayId: string | null;
}) {
  const itemById = new Map(items.map((item) => [item.priceItemId, item]));
  if (!people.length) {
    return <p className="text-xs text-muted-foreground">Nobody in this club ordered anything.</p>;
  }
  // The name and the seat button are both `whitespace-nowrap`, so on a phone
  // the row is wider than the card — and the card clips rather than scrolls,
  // which took the seat button off the screen entirely. Scroll it, the way
  // the dojo and registration tables already do.
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-t pt-2 text-xs">
        <tbody>
          {people.map((person) => {
            const choices = dayId ? choicesOnDay(person, dayId) : person.choices;
            return (
              <tr key={person.registrationId} className="align-top">
                <td className={cn("py-0.5 pr-3 whitespace-nowrap", frozenColumn)}>
                  {person.name}
                  {person.rankLabel && (
                    <span className="ml-1 text-muted-foreground">{person.rankLabel}</span>
                  )}
                  {person.seatOverride === false && (
                    <span className="ml-1 text-muted-foreground">(kept with their dojo)</span>
                  )}
                </td>
                <td className="py-0.5 pr-3">
                  <span className="flex flex-wrap gap-1">
                    {choices.map((choice) => {
                      const item = itemById.get(choice.priceItemId);
                      // A club's items are pre-populated from the price list,
                      // so a miss here means the item was dropped from it since
                      // this order was placed. Print the words, uncoloured,
                      // rather than nothing.
                      return item ? (
                        <ChoiceChip
                          key={`${choice.priceItemId}:${choice.optionId ?? ""}`}
                          item={item}
                          choice={choice}
                        />
                      ) : (
                        <span
                          key={`${choice.priceItemId}:${choice.optionId ?? ""}`}
                          className="text-muted-foreground"
                        >
                          {choice.quantity > 1 && `${choice.quantity}× `}
                          {choice.optionLabel ?? choice.optionId ?? choice.itemLabel}
                        </span>
                      );
                    })}
                  </span>
                </td>
                <td className="py-0.5 text-right whitespace-nowrap">
                  <SeatButton
                    registrationId={person.registrationId}
                    // `default` where that restores the grade rule, so an undo
                    // leaves nothing pinned behind. See `setSenseiTable`.
                    seating={person.seatOverride === false ? "default" : "sensei"}
                    label="→ Sensei table"
                    title={`Count ${person.name}'s food at the sensei table instead of with ${person.dojoLabel}`}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
