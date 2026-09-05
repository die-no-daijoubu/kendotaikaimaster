"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { GripVertical, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  choiceForItem,
  itemsWithChoices,
  orderedSenseiPeople,
  type MealItemTotal,
  type MealPersonOrder,
  type MealSenseiBucket,
} from "@/lib/meals";
import { frozenColumn, frozenColumnInner } from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";

import { ChoiceChip, FilterChip, DishCounts } from "./dish-chips";
import { SeatButton } from "./seat-button";
import { setSenseiOrderAction } from "./actions";

/**
 * The sensei table: who sits where, and what is on each plate.
 *
 * **One list, not one per day**, which is the change of shape rather than of
 * styling. This used to be a section per day, each with its own totals and its
 * own copy of the same people, and the two things it was actually asked for
 * both cut across days: a seating order is one order for the weekend, and a
 * volunteer laying Sunday lunch wants to find a name and read across to a
 * dish. So the counts appear once at the top, then one roster with a column
 * per meal.
 *
 * **Only meals with a choice appear.** The organizer's *"remove sat dinner,
 * not necessary... sensei table only matters for lunches"* — and the reason it
 * is not a filter on the word "lunch" is in `itemsWithChoices`: what makes
 * Friday and Saturday dinner useless here is that everybody gets the same
 * thing, so there is nothing for a table-setter to read. Those portions are
 * still in the day totals above and still on the printed sheet; it is this
 * screen's seating job they have nothing to do with.
 *
 * **Colour, with the word beside it.** *"use highlighting or color or
 * something to make it easier for people to quickly see what each sensei
 * ordered."* The swatch is `dishClass`, keyed to the choice's position on the
 * price list; the label is always printed inside it. A colour is a second
 * channel here and never the only one.
 *
 * **The drag is optimistic and the save is not.** The row moves under the
 * pointer immediately — a list that waits for a round trip before it moves is
 * a list people drag twice — and `router.refresh()` follows the write, so this
 * screen and the printed sheet cannot end up holding different arrangements. A
 * failed save puts the old order back rather than leaving the screen showing
 * something the database does not hold.
 */
export function SenseiTable({
  sensei,
  days,
}: {
  sensei: MealSenseiBucket;
  days: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [dayId, setDayId] = React.useState<string | null>(null);

  const allItems = itemsWithChoices(sensei).filter((item) => item.portionCount > 0);
  // Only the days that actually carry one of those meals. With this year's
  // price list that is Saturday and Sunday — Friday sells a dinner and a
  // dinner is not on this card at all, so a Friday chip would filter to an
  // empty table and read as a bug.
  const senseiDays = days.filter((day) => allItems.some((item) => item.dayIds.includes(day.id)));
  const items = dayId ? allItems.filter((item) => item.dayIds.includes(dayId)) : allItems;

  // The server's order is the truth; this is only what is on screen between a
  // drop and the refresh that follows it. Adjusted *during render* rather than
  // in an effect — the react.dev "resetting state when a prop changes"
  // pattern — because an effect here would paint the stale order for one frame
  // after every refresh, which on this screen is a row visibly jumping back.
  const serverOrder = React.useMemo(
    () => orderedSenseiPeople(sensei.people).map((p) => p.registrationId),
    [sensei.people]
  );
  // `/` is safe as a separator: a Firestore document id cannot contain one.
  const serverKey = serverOrder.join("/");
  const [order, setOrder] = React.useState<string[]>(serverOrder);
  const [syncedTo, setSyncedTo] = React.useState(serverKey);
  if (syncedTo !== serverKey) {
    setSyncedTo(serverKey);
    setOrder(serverOrder);
  }

  const byId = React.useMemo(
    () => new Map(sensei.people.map((person) => [person.registrationId, person])),
    [sensei.people]
  );
  const seated = order.map((id) => byId.get(id)).filter((p): p is MealPersonOrder => Boolean(p));
  // Filtered out entirely rather than shown as "not eating", and renumbered
  // 1..N — the organizer's call, and the right one: Saturday's top table is
  // seated by whoever is at Saturday's top table, so a seat held by somebody
  // eating elsewhere is not a seat that day.
  const people = seated.filter((person) =>
    items.some((item) => choiceForItem(person, item.priceItemId))
  );
  const arranged = sensei.people.some((person) => typeof person.senseiOrder === "number");

  const [dragging, setDragging] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<string | null>(null);

  const save = (next: string[]) => {
    const previous = order;
    setOrder(next);
    start(async () => {
      const result = await setSenseiOrderAction({ registrationIds: next });
      if (!result.ok) {
        setOrder(previous);
        toast.error(result.problems[0] ?? "That order could not be saved");
        return;
      }
      router.refresh();
    });
  };

  /** Move `id` to sit where `targetId` currently is. */
  const moveTo = (id: string, targetId: string) => {
    if (id === targetId) return;
    const next = order.filter((each) => each !== id);
    next.splice(next.indexOf(targetId), 0, id);
    save(next);
  };

  /**
   * The keyboard and touchscreen equivalent, so arranging is not mouse-only.
   *
   * Steps past the next **visible** neighbour and repositions in the whole
   * order. Stepping one place in `order` would be the same thing only while no
   * filter is on; under Saturday it would step a row past somebody who is not
   * on screen, and the arrow would appear to do nothing.
   */
  const nudge = (id: string, by: -1 | 1) => {
    const visible = people.map((person) => person.registrationId);
    const neighbour = visible[visible.indexOf(id) + by];
    if (neighbour === undefined) return;
    const next = order.filter((each) => each !== id);
    const at = next.indexOf(neighbour);
    next.splice(by < 0 ? at : at + 1, 0, id);
    save(next);
  };

  if (!seated.length) {
    return (
      <p className="text-sm text-muted-foreground">
        Nobody at the sensei table has ordered a meal with a choice on it. Open a dojo below to
        move somebody here.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {senseiDays.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <FilterChip active={dayId === null} onClick={() => setDayId(null)}>
            Every day
          </FilterChip>
          {senseiDays.map((day) => (
            <FilterChip key={day.id} active={dayId === day.id} onClick={() => setDayId(day.id)}>
              {day.label.split("—")[0].trim()}
            </FilterChip>
          ))}
        </div>
      )}

      <ul className="space-y-1.5">
        {items.map((item) => (
          <SenseiItemTotals key={item.priceItemId} item={item} />
        ))}
      </ul>

      {people.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nobody at the sensei table ordered that day&apos;s lunch.
        </p>
      ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              {/* Two frozen columns, so scrolling right to reach Sunday's
                  dish never loses whose seat it is. The separator belongs on
                  the outer edge of the pair, and `left-*` offsets do not
                  accumulate — see `frozen-column.ts`. */}
              <th className={cn("w-10 py-1 pr-1 font-normal", frozenColumnInner, "z-20")}>
                <span className="sr-only">Seat</span>
              </th>
              <th className={cn("py-1 pr-3 font-normal", frozenColumn, "left-10 z-20")}>Sensei</th>
              {items.map((item) => (
                <th key={item.priceItemId} className="py-1 pr-3 font-normal whitespace-nowrap">
                  {item.label}
                </th>
              ))}
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {people.map((person, index) => (
              <tr
                key={person.registrationId}
                // The whole row is the drag source, not only the grip: a
                // twelve-pixel target is a bad one on a trackpad. The grip
                // stays as the thing that says the row can be moved at all.
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", person.registrationId);
                  setDragging(person.registrationId);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOver(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setOver(person.registrationId);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain");
                  setOver(null);
                  setDragging(null);
                  if (id) moveTo(id, person.registrationId);
                }}
                className={cn(
                  "border-b align-top last:border-b-0",
                  dragging === person.registrationId && "opacity-40",
                  over === person.registrationId &&
                    dragging !== person.registrationId &&
                    "bg-accent/60"
                )}
              >
                <td className={cn("py-1 pr-1 whitespace-nowrap", frozenColumnInner)}>
                  <span className="flex items-center gap-0.5 text-muted-foreground">
                    <GripVertical className="size-3 cursor-grab" aria-hidden />
                    <span className="tabular-nums">{index + 1}</span>
                  </span>
                </td>
                <td className={cn("py-1 pr-3 whitespace-nowrap", frozenColumn, "left-10")}>
                  {person.name}
                  {person.rankLabel && (
                    <span className="ml-1 text-muted-foreground">{person.rankLabel}</span>
                  )}
                  <span className="ml-1 text-muted-foreground">{person.dojoLabel}</span>
                  {person.seatOverride === true && (
                    <span className="ml-1 text-muted-foreground">(moved here)</span>
                  )}
                </td>
                {items.map((item) => (
                  <td key={item.priceItemId} className="py-1 pr-3 whitespace-nowrap">
                    <DishChip person={person} item={item} />
                  </td>
                ))}
                <td className="py-1 text-right whitespace-nowrap">
                  {/* Arrow buttons as well as the drag: HTML5 drag has no
                      keyboard equivalent at all, and dragging a table row on a
                      touchscreen is unreliable. */}
                  <span className="inline-flex items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      disabled={pending || index === 0}
                      title={`Move ${person.name} up`}
                      onClick={() => nudge(person.registrationId, -1)}
                    >
                      <span aria-hidden>↑</span>
                      <span className="sr-only">Move up</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      disabled={pending || index === people.length - 1}
                      title={`Move ${person.name} down`}
                      onClick={() => nudge(person.registrationId, 1)}
                    >
                      <span aria-hidden>↓</span>
                      <span className="sr-only">Move down</span>
                    </Button>
                    <SeatButton
                      registrationId={person.registrationId}
                      // `default` where that restores the grade rule, so undoing
                      // a move leaves nothing pinned behind. See `setSenseiTable`.
                      seating={person.seatOverride === true ? "default" : "dojo"}
                      label={`→ ${person.dojoLabel}`}
                      title={`Count ${person.name}'s food with ${person.dojoLabel} instead of the sensei table`}
                    />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {pending && <Loader2 className="size-3 animate-spin" aria-hidden />}
        {arranged ? (
          <>
            <span>Arranged by hand. This is the order the printed sheet uses.</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              disabled={pending}
              title="Forget the arrangement and go back to seniority"
              onClick={() =>
                save(
                  orderedSenseiPeople(
                    // Sorted as though nobody had been placed, which is grade
                    // order — then written back as a real arrangement.
                    // Clearing the field for everybody would say the same
                    // thing today and would silently re-sort the table the
                    // next time a guest sensei's grade was corrected.
                    sensei.people.map((person) => ({ ...person, senseiOrder: undefined }))
                  ).map((p) => p.registrationId)
                )
              }
            >
              <RotateCcw className="mr-1 size-3" />
              Back to seniority
            </Button>
          </>
        ) : (
          <span>
            In grade order, seniors first. Drag a row, or use the arrows, to seat the table
            yourself.
          </span>
        )}
      </p>
    </div>
  );
}

/** What the table needs in total, per meal — the same shape the day recap uses. */
function SenseiItemTotals({ item }: { item: MealItemTotal }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
      <span className="min-w-40">{item.label}</span>
      <DishCounts item={item} className="text-sm" />
      <span className="text-xs text-muted-foreground tabular-nums">{item.portionCount} total</span>
    </li>
  );
}

/**
 * One person's dish for one meal.
 *
 * An empty cell would be ambiguous between "did not order this meal" and "the
 * screen lost it", so it says so with a dash. `optionLabel` falls back to the
 * stored id: a choice the price list no longer carries is a real state — see
 * `MealItemTotal.unmatchedOptions` — and printing the raw id is how somebody
 * notices, where a blank would hide it.
 */
function DishChip({ person, item }: { person: MealPersonOrder; item: MealItemTotal }) {
  const choice = choiceForItem(person, item.priceItemId);
  if (!choice) return <span className="text-muted-foreground">—</span>;
  return <ChoiceChip item={item} choice={choice} />;
}
