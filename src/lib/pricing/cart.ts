/**
 * priceCart: what a basket actually comes to.
 *
 * Split out of `pricing.ts`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */


import { LABELS } from "@/lib/branding";
import { chargedForDay } from "@/lib/participation";
import { activeWindow } from "@/lib/registration-window";
import { RANK_LABEL, type DaySelection, type LineItem, type PriceItem } from "@/types";


import { chooseDayItems, dayItemsFor, defaultDayItem, feeWaiverReason, shinsaFeeFor, unitPrice, type PricedCart, type PricingInput } from "./waiver";

/** Why a line is priced at nothing, in the words a receipt uses. */
export const ZEROED_BECAUSE: Record<NonNullable<LineItem["zeroedBecause"]>, string> = {
  "not-competing": "Not competing — no entry fee",
};

/**
 * The day products a priced cart actually charged for, as storable choices.
 *
 * **What was resolved, not what was clicked.** A form shows the default already
 * selected and sends nothing when it is accepted, so without this a record that
 * took the full Saturday stores no choice at all and is priced from
 * `defaultDayItem` for ever after. Reorder the price list and it silently
 * re-prices to the afternoon on its next edit — a refund nobody asked for.
 *
 * The registration model claimed no stored record would depend on the
 * default, and justified it by the import writing an explicit entry for all
 * 204. The forms then put implicit days back. This closes it at the only place
 * that knows the answer for certain: the cart that has just been priced.
 *
 * Emits nothing for a day that sells one thing — there is no choice to record —
 * and nothing for a bundle, which is all-or-nothing across its days and is
 * offered only when every day is at its default anyway.
 */
export function resolvedDayChoices(
  lineItems: readonly LineItem[],
  items: readonly PriceItem[],
  dayIds: readonly string[]
): DaySelection[] {
  const out: DaySelection[] = [];
  for (const dayId of dayIds) {
    const options = dayItemsFor(items, dayId);
    if (options.length < 2) continue;
    const line = lineItems.find((l) => options.some((o) => o.id === l.priceItemId));
    if (line) out.push({ dayId, priceItemId: line.priceItemId });
  }
  return out;
}

export function priceCart(input: PricingInput): PricedCart {
  const { pricing, windows, date, dayIds, meals, age, rank, identity } = input;
  const latitude = input.latitude ?? {};
  const participation = input.participation ?? "competing";
  const competitionDays = new Set(input.competitionDayIds ?? []);
  const isCharged = (dayId: string) =>
    chargedForDay(participation, competitionDays.has(dayId) ? "tournament" : "seminar");
  const rejected: PricedCart["rejected"] = [];
  const allowed: PricedCart["allowed"] = [];
  const window = activeWindow(windows, date);

  if (!window) {
    return {
      lineItems: [],
      subtotalCents: 0,
      feeWaived: false,
      waiver: { waived: false },
      windowId: null,
      rejected: [
        { label: "Registration", reason: "Registration is not open.", gate: "no-window" },
      ],
      allowed: [],
    };
  }

  const byId = new Map(pricing.items.map((i) => [i.id, i]));

  /**
   * A day's name as the price list calls it, so a refusal reads "Sunday
   * tournament" rather than "sun". `priceCart` is never handed `settings.days`
   * — the price list is the only naming of a day it has.
   */
  const dayLabel = (dayId: string) => defaultDayItem(pricing.items, dayId)?.label ?? dayId;

  // Days this window will actually sell — plus any it will not, when the caller
  // has been given the latitude to add one anyway. Nothing about the price
  // changes: the day goes through `chooseDayItems` like every other.
  const forced: string[] = [];
  const allowedDays = dayIds.filter((d) => {
    if (window.allowedDayIds.includes(d)) return true;
    if (latitude.daysOffSale) {
      forced.push(d);
      allowed.push({
        label: dayLabel(d),
        reason: `Added although ${window.label.toLowerCase()} does not sell it.`,
        gate: "day-off-sale",
      });
      return true;
    }
    rejected.push({
      label: dayLabel(d),
      reason: `Not available during ${window.label.toLowerCase()}.`,
      gate: "day-off-sale",
    });
    return false;
  });

  const lineItems: LineItem[] = [];

  const chosen = chooseDayItems(pricing.items, allowedDays, age, {
    ...(input.dayChoices ? { dayChoices: input.dayChoices } : {}),
    isCharged,
  });

  for (const bad of chosen.unknown) {
    rejected.push({
      label: dayLabel(bad.dayId),
      reason: "That is not something the price list sells for that day.",
      gate: "day-choice-unknown",
    });
  }

  /**
   * A bundle is charged in full or not at all — `chooseDayItems` has already
   * refused to offer one covering a day this person is not charged for.
   */
  if (chosen.bundle) {
    const unit = unitPrice(chosen.bundle, age);
    lineItems.push({
      priceItemId: chosen.bundle.id,
      label: chosen.bundle.label,
      quantity: 1,
      unitAmountCents: unit,
      amountCents: unit,
    });
  }

  for (const day of chosen.days) {
    const unit = day.charged ? unitPrice(day.item, age) : 0;
    lineItems.push({
      priceItemId: day.item.id,
      label: day.item.label,
      quantity: 1,
      unitAmountCents: unit,
      amountCents: unit,
      // The line stays and is zeroed rather than being dropped. A Sunday-only
      // volunteer would otherwise be emailed a confirmation with no line items
      // on it, and `dayAttendance` — which buckets people by the day item they
      // bought — would count them in Sunday's head count and in none of its
      // purchases.
      ...(day.charged ? {} : { zeroedBecause: "not-competing" as const }),
    });
  }

  const dayItems = [...(chosen.bundle ? [chosen.bundle] : []), ...chosen.days.map((d) => d.item)];

  /**
   * The floor under the latitude above: a day let through that nothing charges
   * for is refused after all.
   *
   * Checked only for days the caller forced, because that is the only way a day
   * reaches here without the window vouching for it. This is the refusal the
   * long note in `registration-edit.ts` is about — the one no reason waives,
   * because what it stops is a free entry rather than a rule.
   */
  for (const dayId of forced) {
    if (dayItems.some((i) => i.dayIds.includes(dayId))) continue;
    rejected.push({
      label: dayLabel(dayId),
      reason: "The price list has no item covering that day, so there is nothing to charge.",
      gate: "no-price",
    });
  }

  // ── Meals ─────────────────────────────────────────────────────────────────
  for (const meal of meals) {
    const item = byId.get(meal.priceItemId);
    if (!item || !item.active || item.kind !== "meal") continue;

    if (!window.mealsEnabled) {
      if (!latitude.mealsAfterCatering) {
        rejected.push({
          label: item.label,
          reason: "Catering is ordered from the numbers at the deadline.",
          gate: "meals-after-catering",
        });
        continue;
      }
      allowed.push({
        label: item.label,
        reason: "Added after catering closed.",
        gate: "meals-after-catering",
      });
    }
    // A meal for a day they are not attending is a mistake, not an order —
    // unless somebody says otherwise, which is the spectator staying for lunch.
    if (!item.dayIds.some((d) => allowedDays.includes(d))) {
      if (!latitude.mealsWithoutTheDay) {
        rejected.push({
          label: item.label,
          reason: "You are not attending that day.",
          gate: "meal-day-not-attended",
        });
        continue;
      }
      allowed.push({
        label: item.label,
        reason: "Added for a day they are not attending.",
        gate: "meal-day-not-attended",
      });
    }

    const option = item.options?.find((o) => o.id === meal.optionId);
    const quantity = Math.max(1, Math.floor(meal.quantity || 1));
    const unit = unitPrice(item, age) + (option?.surchargeCents ?? 0);

    lineItems.push({
      priceItemId: item.id,
      label: item.label,
      ...(option ? { optionId: option.id, optionLabel: option.label } : {}),
      quantity,
      unitAmountCents: unit,
      amountCents: unit * quantity,
    });
  }

  // ── The promotion exam ────────────────────────────────────────────────────
  //
  // One line, priced by the grade being examined. The youth/adult split is
  // `unitPrice`'s, the same question the Saturday dinner asks, so a youth kyu
  // test costs what the item says a youth kyu test costs without a switch of
  // its own.
  if (input.shinsa) {
    const item = shinsaFeeFor(pricing.items, input.shinsa.testingFor);
    if (!item) {
      // Refused rather than charged at zero. An exam nobody has priced is a
      // half-finished price list, and taking the entry for nothing is the one
      // outcome that cannot be undone once somebody has paid.
      rejected.push({
        label: `${LABELS.Shinsa}: ${RANK_LABEL[input.shinsa.testingFor]}`,
        reason: "The price list has no fee for that grade, so there is nothing to charge.",
        gate: "no-price",
      });
    } else {
      const base = unitPrice(item, age);
      // Absent and zero mean the same thing here, which is the one place in the
      // price list where they do — see `PriceItem.nonMemberSurchargeCents`.
      const surcharge = input.shinsa.federationMember
        ? 0
        : (item.nonMemberSurchargeCents ?? 0);
      lineItems.push({
        priceItemId: item.id,
        label: surcharge ? `${item.label} (non-member)` : item.label,
        quantity: 1,
        unitAmountCents: base + surcharge,
        amountCents: base + surcharge,
      });
    }
  }

  // ── Late fee, once per chargeable day ─────────────────────────────────────
  if (window.lateFeePerEvent > 0) {
    /**
     * Only the days actually being charged for.
     *
     * `amountCents > 0` is what excludes a non-competitor's tournament day: it
     * is on the cart at zero, and charging a late fee for a day whose fee was
     * not charged would take $10 for nothing. **This is why the zeroing above
     * happens first** — reversed, a volunteer coming Saturday and Sunday in the
     * late window pays $10 twice for one chargeable day.
     *
     * A waived sensei is unaffected: their lines are still at list price here,
     * and the waiver below zeroes the late fee along with everything else.
     */
    const chargeableDays = lineItems.filter((l) => {
      const item = byId.get(l.priceItemId);
      return item && (item.kind === "event-day" || item.kind === "bundle") && l.amountCents > 0;
    });
    const days = chargeableDays.reduce((n, l) => {
      const item = byId.get(l.priceItemId);
      return n + (item?.dayIds.length ?? 0);
    }, 0);

    if (days > 0) {
      lineItems.push({
        priceItemId: "late-fee",
        label: `${window.label} fee`,
        quantity: days,
        unitAmountCents: window.lateFeePerEvent,
        amountCents: window.lateFeePerEvent * days,
        isLateFee: true,
      });
    }
  }

  const waiver = feeWaiverReason(pricing.feeWaiver, rank, identity);
  const feeWaived = waiver.waived;

  /**
   * A waiver zeroes the fees, and by default the food with them.
   *
   * `includesMeals` is absent on every waiver written before it existed, and
   * absent means *yes* — which is a deliberate change of behaviour rather than
   * a compatibility shim. It used to spare meals, reasoning that a guest eating
   * a bento still costs the tournament a bento, and citing eight waived
   * registrations all totalling $0.00 as evidence. Those sensei had simply
   * ordered no food, so the figure said nothing either way. An invited guest is
   * not handed a lunch bill.
   */
  const mealsWaived = pricing.feeWaiver?.includesMeals !== false;
  const priced = feeWaived
    ? lineItems.map((l) => {
        const item = byId.get(l.priceItemId);
        const isMeal = item?.kind === "meal";
        const waivable = l.isLateFee || (item && (!isMeal || mealsWaived));
        return waivable ? { ...l, unitAmountCents: 0, amountCents: 0 } : l;
      })
    : lineItems;

  return {
    lineItems: priced,
    subtotalCents: priced.reduce((sum, l) => sum + l.amountCents, 0),
    feeWaived,
    waiver,
    windowId: window.id,
    rejected,
    allowed,
  };
}
