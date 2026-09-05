"use client";

import { dayItemsFor, formatCents, unitPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import type { AgeAnswer, EventDay, PriceItem } from "@/types";

/**
 * How much of a day somebody is buying, where the day sells more than one.
 *
 * Saturday sells a full day and an afternoon; Friday and Sunday sell one thing
 * each. So this renders nothing at all for most price lists, and appears the
 * moment a second `event-day` item is added for a day — which is the whole
 * point of expressing a half day as an item rather than as an option.
 *
 * **One implementation for the desk and the door.** The two screens ask the
 * same question about the same data and would otherwise drift, which is the
 * lesson wrote down: a control that exists twice is a control whose
 * two copies eventually disagree about what they may do.
 *
 * Plain `<button>`s rather than a `Select`, deliberately — a Base UI `Select`
 * does not respond to synthetic clicks, so a picker built from one cannot be
 * driven in a browser session (see `docs/TRAPS.md`). This one can be, and was.
 */
export function DayVariants({
  days,
  items,
  dayIds,
  value,
  age,
  onChange,
}: {
  days: readonly EventDay[];
  /** The whole price list; the active `event-day` items are picked out here. */
  items: readonly PriceItem[];
  /** Which days are selected. Nothing is asked about a day nobody is attending. */
  dayIds: readonly string[];
  /** Chosen item per day id. A day missing from this takes its default. */
  value: Record<string, string>;
  age?: AgeAnswer;
  onChange: (next: Record<string, string>) => void;
}) {
  const rows = days
    .filter((d) => dayIds.includes(d.id))
    .map((day) => ({ day, options: dayItemsFor(items, day.id) }))
    .filter((row) => row.options.length > 1);

  if (!rows.length) return null;

  return (
    <div className="space-y-3">
      {rows.map(({ day, options }) => {
        // The default is the lowest `order`, which is what `priceCart` will use
        // for a day with no stored choice — so the screen shows the same answer
        // the till will reach rather than an empty control.
        const chosen = value[day.id] ?? options[0].id;

        return (
          <div key={day.id} className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              How much of {day.label.split("—")[0].trim()}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {options.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === chosen}
                  onClick={() => onChange({ ...value, [day.id]: item.id })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs transition-colors",
                    item.id === chosen
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background hover:bg-muted"
                  )}
                >
                  {item.label} · {formatCents(unitPrice(item, age))}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
