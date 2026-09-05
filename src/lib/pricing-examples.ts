import { defaultDayItem, priceCart, type PricedCart } from "@/lib/pricing";
import { RANK_LABEL, RANK_VALUE } from "@/types";
import type {
  AgeAnswer,
  AgeOption,
  DateString,
  EventDay,
  PriceItem,
  Pricing,
  RankGrade,
  RegistrationWindow,
} from "@/types";

/**
 * What real people will actually be charged.
 *
 * A price table can be read, approved and still produce a total nobody
 * expected — a youth three-day bundle at $85 against $80 of day passes,
 * and it took counting the submissions to notice. So the Prices screen shows
 * worked carts alongside the table, priced by `priceCart`, the same function
 * the checkout uses. Arithmetic repeated here would agree with itself and
 * disagree with the till.
 *
 * Nothing is hard-coded to Friday/Saturday/Sunday. The cases are derived from
 * whatever days, meals and age bands are configured, so they keep working when
 * a day is renamed or a fourth one is added — and they recompute from the
 * *unsaved* draft, which is the point: you see the consequence of a price
 * before you commit it.
 */

export interface WorkedExample {
  id: string;
  who: string;
  note: string;
  priced: PricedCart;
}

function toAnswer(option: AgeOption | undefined): AgeAnswer | undefined {
  if (!option) return undefined;
  return {
    optionId: option.id,
    label: option.label,
    minYears: option.minYears,
    maxYears: option.maxYears,
  };
}

/** The lowest adult band — the one most registrants pick. */
function adultBand(ageOptions: AgeOption[]): AgeOption | undefined {
  return [...ageOptions]
    .filter((a) => a.minYears >= 18)
    .sort((a, b) => a.minYears - b.minYears)[0];
}

/**
 * The oldest exact youth age that still gets a youth price.
 *
 * Oldest rather than youngest because it is the boundary that gets mistyped:
 * a cutoff set one year low silently charges every fifteen-year-old the adult
 * rate, and only a boundary case shows it.
 */
function youthAge(ageOptions: AgeOption[], cutoff: number): AgeOption | undefined {
  return [...ageOptions]
    .filter((a) => a.maxYears != null && a.maxYears <= cutoff && a.minYears === a.maxYears)
    .sort((a, b) => (b.maxYears ?? 0) - (a.maxYears ?? 0))[0];
}

function gradeFor(value: number): RankGrade | undefined {
  return (Object.keys(RANK_VALUE) as RankGrade[]).find((g) => RANK_VALUE[g] === value);
}

/** "Sunday — Kendo Tournament" → "Sunday". The program's own shorthand. */
export function shortDayLabel(day: EventDay | undefined, fallback = ""): string {
  if (!day) return fallback;
  return day.label.split("—")[0].trim() || day.id;
}

export function workedExamples(input: {
  pricing: Pricing;
  windows: RegistrationWindow[];
  days: EventDay[];
  ageOptions: AgeOption[];
  /** The date to price against. Defaults to the regular window's opening. */
  date?: DateString;
}): WorkedExample[] {
  const { pricing, windows, days, ageOptions } = input;
  if (!days.length) return [];

  const regular = windows.find((w) => w.id === "regular") ?? windows[0];
  const date = input.date ?? regular?.opensAt;
  if (!date) return [];

  const price = (
    dayIds: string[],
    meals: { priceItemId: string; optionId?: string; quantity: number }[],
    age: AgeOption | undefined,
    grade: RankGrade
  ) =>
    priceCart({
      pricing,
      windows,
      date,
      dayIds,
      meals,
      age: toAnswer(age),
      rank: { grade },
    });

  const mainDay = days.find((d) => d.kind === "tournament") ?? days[days.length - 1];
  const allDayIds = days.map((d) => d.id);
  const adult = adultBand(ageOptions);

  // The youth cutoff is whatever the price list says it is, not a constant.
  const cutoff = Math.max(
    0,
    ...pricing.items.filter((i) => i.youthMaxAge != null).map((i) => i.youthMaxAge!)
  );
  const youth = cutoff > 0 ? youthAge(ageOptions, cutoff) : undefined;

  // The most-ordered meal on the main day — a Sunday bento, at
  // 130 sold the single most-bought item of the weekend.
  const meal = pricing.items.find(
    (i) => i.active && i.kind === "meal" && i.dayIds.includes(mainDay.id)
  );
  const mealSelection = meal
    ? [{ priceItemId: meal.id, optionId: meal.options?.[0]?.id, quantity: 1 }]
    : [];

  const mainLabel = shortDayLabel(mainDay, mainDay.id);
  const examples: WorkedExample[] = [];

  examples.push({
    id: "adult-main",
    // The label is used verbatim: lowercasing it turns "Sunday lunch" into
    // "sunday lunch", and these labels are proper nouns as often as not.
    who: meal ? `Adult, ${mainLabel} only, with ${meal.label}` : `Adult, ${mainLabel} only`,
    note: "The most common cart",
    priced: price([mainDay.id], mealSelection, adult, "3-dan"),
  });

  if (youth) {
    examples.push({
      id: "youth-main",
      who: `${youth.label}-year-old, ${mainLabel} only`,
      note: `Youth rate, ${cutoff} and under`,
      priced: price([mainDay.id], [], youth, "1-kyu"),
    });
  }

  if (days.length > 1) {
    examples.push({
      id: "adult-all",
      who: `Adult, all ${days.length} days`,
      note: "Bundle applies only if it beats the day passes",
      priced: price(allDayIds, [], adult, "2-dan"),
    });

    if (youth) {
      examples.push({
        id: "youth-all",
        who: `${youth.label}-year-old, all ${days.length} days`,
        note: "Watch this one — a youth bundle can cost more than its parts",
        priced: price(allDayIds, [], youth, "1-kyu"),
      });
    }
  }

  if (pricing.feeWaiver?.enabled) {
    const grade = gradeFor(pricing.feeWaiver.minRankValue);
    if (grade) {
      examples.push({
        id: "waived",
        who: `${RANK_LABEL[grade]}, all ${days.length} day${days.length === 1 ? "" : "s"}`,
        note: "Fee waived — food is still charged",
        priced: price(allDayIds, mealSelection, adult, grade),
      });
    }
  }

  return examples;
}

/**
 * The youth-bundle trap, stated as a fact about the current price list rather
 * than as a paragraph somebody has to remember to delete once it is fixed.
 *
 * **The parts are one item per day, not every item touching one.** With a day
 * selling both a full day and an afternoon, summing all of them inflates the
 * comparison and the guard stops firing on a bundle that really is overpriced.
 * `defaultDayItem` is what a bundle is measured against because a bundle *is*
 * every day at its default — the same rule `chooseDayItems` applies.
 *
 * Worth knowing what this used to report: a youth three-day bundle at $85
 * against $20 + $25 + $35 = $80 of day passes, "and exactly one person bought
 * it". That $25 was never a youth Saturday rate — there is no such line anywhere
 * in the submissions, and youths aged 11, 12, 14 and 17 all appear on the
 * $50 full day. It was the half-day price, read as a youth one. At the real
 * figure the parts come to $105 and the bundle is a $20 saving, so **the
 * anomaly this function was written around never existed**. Kept because the
 * next mispriced bundle will be somebody else's.
 *
 * Returns null when no bundle is overpriced.
 */
export function overpricedBundles(pricing: Pricing): {
  label: string;
  bundleCents: number;
  partsCents: number;
  youth: boolean;
}[] {
  return pricing.items
    .filter((i) => i.active && i.kind === "bundle")
    .flatMap((bundle) => {
      const parts = bundle.dayIds
        .map((d) => defaultDayItem(pricing.items, d))
        .filter((i): i is PriceItem => i != null);
      if (!parts.length) return [];

      const rows: { label: string; bundleCents: number; partsCents: number; youth: boolean }[] = [];

      const adultParts = parts.reduce((sum, p) => sum + p.amountCents, 0);
      if (bundle.amountCents > adultParts) {
        rows.push({
          label: bundle.label,
          bundleCents: bundle.amountCents,
          partsCents: adultParts,
          youth: false,
        });
      }

      if (bundle.youthAmountCents != null) {
        // A day with no youth rate charges youth the adult price, so it counts
        // at full whack here too.
        const youthParts = parts.reduce((sum, p) => sum + (p.youthAmountCents ?? p.amountCents), 0);
        if (bundle.youthAmountCents > youthParts) {
          rows.push({
            label: bundle.label,
            bundleCents: bundle.youthAmountCents,
            partsCents: youthParts,
            youth: true,
          });
        }
      }

      return rows;
    });
}
