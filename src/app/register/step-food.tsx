"use client";

import * as React from "react";
import { Info, Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  bandsAvailable,
  type MealBand,
  type MealCandidate,
  type PartyMealOrder,
} from "@/lib/meal-allocation";
import { formatCents } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import type { AgeAnswer, EventDay, PriceItem } from "@/types";

import { Problems, StepHeading, StepNav } from "@/components/step-chrome";

/**
 * Food, asked once for the whole party.
 *
 * The organizer's framing, and the words are his: *"if more than one person, it
 * should be clear that this is IN TOTAL for the whole family (and
 * spectators)"*. So this screen comes after everybody is known, and it asks for
 * quantities rather than ticking a box on each person in turn.
 *
 * **A quantity per band, which is not a nicety.** `unitPrice(item, age)` reads
 * the youth rate off whoever a meal is attached to, so a single "how many"
 * box for Saturday dinner would bill a family's three dinners at 3 × $40
 * instead of $40 + 2 × $25. A hand-built form asks *"Adult [qty] $40.00"* beside
 * *"Child (12 years and under) [qty] $25.00"* and was right to; the boxes below
 * are that, generated from `youthAmountCents` rather than hand-written.
 * `lib/meal-allocation.ts` is where each band's portions are put on people, and
 * `verify:pricing` prices the result.
 *
 * A choice — chicken, beef, salmon — gets a box of its own too, for the same
 * reason: the caterer counts by choice, and one dropdown for a family of four
 * makes them all eat the same bento.
 */

export interface FoodStepProps {
  /** Every meal item on the price list, active or not — filtered here. */
  mealItems: PriceItem[];
  days: EventDay[];
  /** The party, in the order it was entered. */
  people: {
    name: string;
    age?: AgeAnswer;
    dayIds: string[];
    feeWaived: boolean;
  }[];
  orders: PartyMealOrder[];
  onChange: (orders: PartyMealOrder[]) => void;
  onBack: () => void;
  onContinue: () => void;
  /** True when nobody in the party will be charged for anything. */
  allWaived: boolean;
  /** Named by the caller, so the step order lives in one place. */
  forwardLabel: string;
}

const BAND_LABEL: Record<MealBand, string> = {
  all: "How many",
  adult: "Adult",
  youth: "Youth",
};

export function FoodStep(props: FoodStepProps) {
  const candidates: MealCandidate[] = props.people.map((p, index) => ({
    index,
    ...(p.age ? { age: p.age } : {}),
    dayIds: p.dayIds,
    feeWaived: p.feeWaived,
  }));

  /**
   * Only what somebody in this party can actually eat.
   *
   * An item nobody is here for is not on sale — `priceCart` refuses a meal for
   * a day they are not attending, so offering it would be offering something
   * that gets dropped between the review page and the receipt.
   */
  const available = props.mealItems.filter(
    (item) => item.active && bandsAvailable(item, candidates).length > 0
  );

  const quantityOf = (priceItemId: string, optionId: string | undefined, band: MealBand) =>
    props.orders.find(
      (o) => o.priceItemId === priceItemId && (o.optionId ?? "") === (optionId ?? "") && o.band === band
    )?.quantity ?? 0;

  const setQuantity = (
    priceItemId: string,
    optionId: string | undefined,
    band: MealBand,
    quantity: number
  ) => {
    const clamped = Math.max(0, Math.min(10, Math.round(quantity)));
    const rest = props.orders.filter(
      (o) => !(o.priceItemId === priceItemId && (o.optionId ?? "") === (optionId ?? "") && o.band === band)
    );
    props.onChange(
      clamped > 0
        ? [...rest, { priceItemId, ...(optionId ? { optionId } : {}), band, quantity: clamped }]
        : rest
    );
  };

  const total = props.orders.reduce((n, o) => n + o.quantity, 0);
  const party = props.people.length;

  return (
    <div className="space-y-6">
      <StepHeading title="Food">
        {party > 1
          ? "Provide the total order count for everybody within your registration, including any additional meals for spectators. The orders for the whole party will be under the name of the first participant registered. No refunds will be given after the registration deadline."
          : "Provide the total order count, including any additional meals for spectators. No refunds will be given after the registration deadline."}
      </StepHeading>

      {props.allWaived && (
        <p className="flex gap-2 rounded-lg border border-accent/50 bg-accent/10 p-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" />
          {/* The counting is the point: a waived sensei who skips
              this screen is a missing bento on the day. */}
          <span>
            Please let us know which dinners you will be joining, as well as what type of
            lunches you would like.
          </span>
        </p>
      )}

      {!available.length && (
        <p className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          There is nothing on the menu for the days this registration covers.
        </p>
      )}

      <div className="space-y-4">
        {available.map((item) => {
          const bands = bandsAvailable(item, candidates);
          const rows = item.options?.length
            ? item.options.map((o) => ({ optionId: o.id, label: o.label, surcharge: o.surchargeCents }))
            : [{ optionId: undefined, label: null, surcharge: 0 }];
          const dayLabel = props.days
            .filter((d) => item.dayIds.includes(d.id))
            .map((d) => d.label.split("—")[0].trim())
            .join(", ");

          return (
            <section key={item.id} className="rounded-lg border p-4">
              <header className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="font-medium">
                  {item.label}
                  {rows.length === 1 && bands.length === 1 && !props.allWaived && (
                    <span className="ml-2 text-sm font-normal text-muted-foreground tabular-nums">
                      {formatCents(unitPriceForBand(item, bands[0]) + (rows[0].surcharge ?? 0))}
                    </span>
                  )}
                </h3>
                {dayLabel && <p className="text-xs text-muted-foreground">{dayLabel}</p>}
              </header>

              <div className="mt-3 space-y-3">
                {rows.map((row) => (
                  <div key={row.optionId ?? "only"} className="space-y-2">
                    {row.label && bands.length === 1 && (
                      <PriceLine
                        label={row.label}
                        price={
                          props.allWaived
                            ? null
                            : unitPriceForBand(item, bands[0]) + (row.surcharge ?? 0)
                        }
                      />
                    )}
                    {row.label && bands.length > 1 && (
                      <p className="text-sm font-medium">{row.label}</p>
                    )}
                    <div className={cn("grid gap-3", bands.length > 1 && "sm:grid-cols-2")}>
                      {bands.map((band) => (
                        <QuantityBox
                          key={band}
                          /* The price sits with the *name* of the thing, and
                             "How many" sits with the control (organizer,
                             2026-08-27). It used to read "How many $40.00",
                             which put a figure where a label belongs and made
                             every row a small puzzle. */
                          label={bands.length > 1 ? bandLabelFor(band, item) : null}
                          price={
                            bands.length > 1 && !props.allWaived
                              ? unitPriceForBand(item, band) + (row.surcharge ?? 0)
                              : null
                          }
                          value={quantityOf(item.id, row.optionId, band)}
                          onChange={(n) => setQuantity(item.id, row.optionId, band, n)}
                          describedBy={`${item.label}${row.label ? ` ${row.label}` : ""}${
                            bands.length > 1 ? `, ${bandLabelFor(band, item)}` : ""
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {bands.includes("youth") && item.youthMaxAge != null && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Youth is {item.youthMaxAge} years and under.
                </p>
              )}
            </section>
          );
        })}
      </div>

      {available.length > 0 && (
        <div className="text-xs text-muted-foreground">
          {total === 0 ? (
            <p>
              No selections — if you change your mind, you can edit your registration before the
              deadline to add food selections.
            </p>
          ) : (
            <OrderSummary items={available} orders={props.orders} />
          )}
        </div>
      )}

      <Problems problems={[]} />

      <StepNav
        back={props.onBack}
        backLabel="People"
        forward={props.onContinue}
        forwardLabel={props.forwardLabel}
      />
    </div>
  );
}

/** "Adult $40.00" / "Youth (15 and under) $25.00" — the two boxes. */
/**
 * What was actually ordered, per meal.
 *
 * In an organizer's own shape — "Sat dinner: 1 adult, 2
 * children · Sun lunch: 2 chicken, 1 beef". A running total answered "how
 * many" and never "of what", which is the question somebody re-reads this
 * step to check.
 *
 * Everything here is already in `orders`: a `PartyMealOrder` is keyed by item,
 * option and band, which is exactly the three things a line has to name. So
 * this renders state the step is holding rather than deriving anything new,
 * and a quantity that reaches the cart is a quantity printed here.
 *
 * A band is only named when the meal has more than one — Saturday lunch is a
 * flat price for everybody and reads "2" rather than "2 adult".
 */
function OrderSummary({
  items,
  orders,
}: {
  items: PriceItem[];
  orders: PartyMealOrder[];
}) {
  const lines = items
    .map((item) => {
      const mine = orders.filter((o) => o.priceItemId === item.id && o.quantity > 0);
      if (!mine.length) return null;

      const bands = new Set(mine.map((o) => o.band));
      const parts = mine.map((o) => {
        const option = item.options?.find((x) => x.id === o.optionId);
        // The option is the more useful word where there is one — "2 chicken"
        // says more than "2 adult" — and the band only earns its place when
        // the meal charges two rates.
        const what = option?.label ?? (bands.size > 1 ? bandWord(o.band, item) : null);
        return what ? `${o.quantity} ${what.toLowerCase()}` : String(o.quantity);
      });

      return { id: item.id, label: item.label, parts };
    })
    .filter((line): line is { id: string; label: string; parts: string[] } => Boolean(line));

  if (!lines.length) return null;

  return (
    <ul className="space-y-0.5">
      {lines.map((line) => (
        <li key={line.id}>
          <span className="text-foreground">{line.label}</span>: {line.parts.join(", ")}
        </li>
      ))}
    </ul>
  );
}

/** "Adult", "Youth" — the band as one word, for a summary line. */
function bandWord(band: MealBand, item: PriceItem): string {
  if (band === "youth") return item.youthMaxAge != null ? `under ${item.youthMaxAge + 1}` : "youth";
  if (band === "adult") return "adult";
  return "";
}

function bandLabelFor(band: MealBand, item: PriceItem): string {
  if (band === "youth") return `Youth (${item.youthMaxAge} and under)`;
  if (band === "adult") return "Adult";
  return BAND_LABEL.all;
}

/** What one portion costs in this band, at list price. */
function unitPriceForBand(item: PriceItem, band: MealBand): number {
  if (band !== "youth") return item.amountCents;
  // `unitPrice` wants an age; the band already is the answer, so read the rate
  // off the item directly rather than inventing an age to ask it with.
  return item.youthAmountCents ?? item.amountCents;
}

/**
 * A number with a minus and a plus either side of it.
 *
 * Not a `<select>`: this is the one control on the form somebody uses several
 * times in a row, and a dropdown costs two taps and a popup each time. The
 * input stays typeable for the person ordering eight.
 */
function QuantityBox({
  label,
  price,
  value,
  onChange,
  describedBy,
}: {
  label: string | null;
  price: number | null;
  value: number;
  onChange: (value: number) => void;
  describedBy: string;
}) {
  const id = React.useId();
  return (
    <div className="space-y-1.5">
      {label && (
        <PriceLine label={label} price={price} />
      )}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`One fewer — ${describedBy}`}
          disabled={value <= 0}
          onClick={() => onChange(value - 1)}
        >
          <Minus className="size-4" />
        </Button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={10}
          value={value}
          aria-label={describedBy}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-10 w-16 rounded-md border bg-background px-2 text-center tabular-nums"
        />
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`One more — ${describedBy}`}
          disabled={value >= 10}
          onClick={() => onChange(value + 1)}
        >
          <Plus className="size-4" />
        </Button>
        <span className="text-sm text-muted-foreground">How many</span>
      </div>
    </div>
  );
}

/** A name with its price beside it, which is where a price belongs. */
function PriceLine({ label, price }: { label: string; price: number | null }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <span>{label}</span>
      {price != null && (
        <span className="text-xs text-muted-foreground tabular-nums">{formatCents(price)}</span>
      )}
    </p>
  );
}
