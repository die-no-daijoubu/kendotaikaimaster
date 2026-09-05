import { LABELS } from "@/lib/branding";
import { formatClock, weekdayName } from "@/lib/dates";
import type { PublicPriceItem, PublicPriceList } from "@/lib/price-list";
import { formatCents } from "@/lib/pricing";

import { Section } from "./section";

/**
 * What the weekend costs.
 *
 * **Nothing here is a number written in this file.** Every figure comes out of
 * `/admin/pricing` by way of `publicPriceList`, so the organizer who raises the
 * three-day rate raises it on the landing page in the same click. The rule is
 * worth stating because the tempting shortcut — one hard-coded table matching
 * this year's flyer — is how a site ends up quoting last year's price at
 * somebody standing at the desk with a printout.
 *
 * Money arrives as integer cents and is formatted here, at the edge, by the
 * same `formatCents` the receipts and the confirmation emails use.
 *
 * **No publish switch gates this.** It is configuration an organizer typed,
 * like the venues and the hotels; the five switches govern what the *day*
 * produces. A tournament that will not say what it charges is not one anybody
 * can decide to enter, and the decision is made in August.
 */
export function CostsSection({ prices }: { prices: PublicPriceList }) {
  if (prices.isEmpty) return null;

  return (
    <Section title="Pricing" id="costs">
      {prices.tuition.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Seminar and tournament</h3>
          <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {prices.tuition.map((row) => (
              <PriceRow key={row.item.id} row={row} showDays={row.item.kind === "bundle"} />
            ))}
          </ul>
        </div>
      )}

      {prices.meals.length > 0 && (
        <div className="space-y-2 pt-2">
          <h3 className="text-sm font-medium">Meals</h3>
          <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {prices.meals.map((row) => (
              <PriceRow key={row.item.id} row={row} showDays={false} />
            ))}
          </ul>
        </div>
      )}

      {/* The exam. A section of its own because it is a different kind of
          thing from a day pass — a candidate pays it *as well as* whatever
          day they are attending — and because the figure varies by grade far
          more than anything else on the page. */}
      {prices.shinsa.length > 0 && (
        <div className="space-y-2 pt-2">
          <h3 className="text-sm font-medium">{LABELS.Shinsa}</h3>
          <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {prices.shinsa.map((row) => (
              <PriceRow key={row.item.id} row={row} showDays={false} />
            ))}
          </ul>
        </div>
      )}

    </Section>
  );
}

/**
 * One line of the price list.
 *
 * The unqualified figure is the one most people pay; a youth rate hangs under
 * it **naming its own cutoff** rather than saying "youth", because the cutoff
 * is per item and has genuinely differed: `PriceItem.youthMaxAge` exists
 * because a dinner's child rate stopped at twelve while the tournament day's
 * ran to fifteen. "Youth" on a page that does not say what a youth is sends a
 * fourteen-year-old's parent to the contact address.
 */
function PriceRow({ row, showDays }: { row: PublicPriceItem; showDays: boolean }) {
  const { item } = row;
  const youth =
    item.youthAmountCents != null && item.youthMaxAge != null
      ? { amountCents: item.youthAmountCents, maxAge: item.youthMaxAge }
      : null;

  const detail = [
    // A bundle's label need not say which days it covers. A single day's
    // always does, so repeating the weekday under it is noise.
    showDays && row.days.length > 1 ? row.days.map((d) => weekdayName(d.date)).join(" · ") : null,
    item.servedAt ? `Served ${formatClock(item.servedAt)}` : null,
    item.options?.length ? choiceOf(item.options) : null,
    // Printed under the fee rather than folded into it: it is a surcharge
    // somebody either pays or does not, and quoting one combined figure would
    // overstate the price for the members, who are most of them.
    item.nonMemberSurchargeCents
      ? `+${formatCents(item.nonMemberSurchargeCents)} if not a federation member`
      : null,
  ].filter((line): line is string => Boolean(line));

  return (
    <li className="flex items-baseline justify-between gap-4 border-b border-border/60 pb-2">
      <span className="min-w-0">
        <span className="block text-sm font-medium">{item.label}</span>
        {detail.map((line) => (
          <span key={line} className="mt-0.5 block text-xs text-muted-foreground">
            {line}
          </span>
        ))}
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-sm font-medium tabular-nums">
          {formatCents(item.amountCents)}
        </span>
        {youth && (
          <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
            {formatCents(youth.amountCents)} for {youth.maxAge} and under
          </span>
        )}
      </span>
    </li>
  );
}

/**
 * "Choice of: chicken, beef or salmon" — with any surcharge said out loud.
 *
 * The colon is doing work. Option labels are an organizer's own text and are
 * often capitalised ("Grilled chicken", a caterer's proper name), so folding
 * them into a sentence produces "Choice of Grilled chicken" — and lower-casing
 * them to fix it would mangle every name that deserves its capital.
 */
function choiceOf(options: { id: string; label: string; surchargeCents: number }[]): string {
  const parts = options.map((o) =>
    o.surchargeCents > 0 ? `${o.label} (+${formatCents(o.surchargeCents)})` : o.label
  );
  if (parts.length === 1) return `Choice of: ${parts[0]}`;
  return `Choice of: ${parts.slice(0, -1).join(", ")} or ${parts[parts.length - 1]}`;
}
