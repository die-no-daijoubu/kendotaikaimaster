import { optionIndex, type MealChoiceLine, type MealItemTotal } from "@/lib/meals";
import { dishClass } from "@/lib/meals-ui";
import { cn } from "@/lib/utils";

/**
 * The coloured dish chips, in one place for the three screens that draw them.
 *
 * Deliberately **not** a `"use client"` module. `/admin/meals` is a Server
 * Component and the sensei table and by-dojo list are client ones; a plain
 * component file is usable from both, where a client module imported by the
 * server page would turn these into client references. That is the mistake
 * `frozen-column.ts` already documents having made once.
 *
 * It exists because the organizer asked for the same treatment in a second
 * place — *"do the same for dojos so it's easy to see"* — and two hand-rolled
 * copies of "look up the option's index, then colour it" is how one screen
 * ends up colouring beef green. `optionIndex` in the pure `lib/meals.ts` is the
 * single answer to *which* colour; this is the single answer to how it looks.
 */

/**
 * What was chosen, and how many of each — "21 grilled chicken · 26 grilled beef".
 *
 * Renders nothing when an item has no choices or nobody has picked yet; the
 * caller decides what to say instead, because "no meals are sold for this day"
 * and "nobody has chosen yet" are different sentences on different screens.
 */
export function DishCounts({ item, className }: { item: MealItemTotal; className?: string }) {
  const chosen = item.options.filter((option) => option.portionCount > 0);
  if (!chosen.length) return null;

  return (
    <>
      {chosen.map((option) => (
        <span
          key={option.optionId}
          className={cn(
            "rounded-md px-1.5 py-0.5 font-semibold tabular-nums",
            dishClass(optionIndex(item, option.optionId)),
            className
          )}
        >
          {option.portionCount} <span className="font-normal">{option.label.toLowerCase()}</span>
        </span>
      ))}
    </>
  );
}

/**
 * One person's choice, in the same colour as its count above.
 *
 * The label falls back to the stored id, because a choice the price list no
 * longer carries is a real state and printing the raw id is how somebody
 * notices — a blank would hide it. An item with no choices prints its own name,
 * which is what a Friday dinner row has to say.
 */
export function ChoiceChip({
  item,
  choice,
  className,
}: {
  item: MealItemTotal;
  choice: MealChoiceLine;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "rounded-md px-1.5 py-0.5 font-medium",
        dishClass(optionIndex(item, choice.optionId)),
        className
      )}
      title={item.label}
    >
      {choice.quantity > 1 && `${choice.quantity}× `}
      {choice.optionLabel ?? choice.optionId ?? choice.itemLabel}
    </span>
  );
}

/**
 * The pill both meal screens filter and sort with.
 *
 * The by-dojo list has had these since it was built — for the day and for the
 * sort — and the sensei table was asked for them too: *"add the quick filter
 * buttons so ppl can quickly see just Sat or Sun."* Shared rather than
 * reimplemented three pixels different on the second card.
 *
 * Named for what it is rather than for what it filters, because one of its
 * three uses is a sort and calling it `DayChip` there would be a lie.
 */
export function FilterChip({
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
      className={cn(
        "rounded-full border px-2.5 py-1 text-xs transition-colors",
        active ? "border-foreground bg-foreground text-background" : "hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}
