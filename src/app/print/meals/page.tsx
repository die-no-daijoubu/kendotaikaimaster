import { BRAND } from "@/lib/branding";
import { getTournamentYear } from "@/lib/config";
import {
  choiceForItem,
  hasOrdersOfItem,
  itemTotal,
  orderedSenseiPeople,
  type MealItemTotal,
  type MealPersonOrder,
} from "@/lib/meals";
import { getMealSummary } from "@/lib/meals-admin";
import { requireAdmin } from "@/lib/roles";

import { PrintButton } from "../print-chrome";

export const metadata = { title: "Meals — print" };
export const dynamic = "force-dynamic";

/**
 * The by-dojo meal sheet, one page per meal.
 *
 * This is the paper organizers build by hand — `Sat Lunch` and
 * `Sun Lunch`, a block per dojo with one row per person and a subtotal — and
 * it is printed for the same reason: somebody stands at a table with a box of
 * bentos and a pen, and a phone is the wrong tool for that.
 *
 * **One page per meal, because it is used per meal.** It was one page per
 * *day* at first, which put Saturday lunch and Saturday dinner on one sheet —
 * two services, eight hours and often two venues apart, read by different
 * volunteers, with each person appearing twice on the page under a different
 * dish. The organizer asked for them split *"just like sun lunch and fri
 * dinner"*, which is what the other two days already looked like by accident:
 * those days happen to sell one meal each, so the day sheet and the meal sheet
 * were the same page. Splitting by meal makes that deliberate rather than a
 * property of this year's price list.
 *
 * **Lines, not shading, on paper.** *"Since humans have to read it, it might
 * be helpful to have lines so they can quickly see who has what."* The
 * organizer's preference was the shaded band and the worry was too many rules;
 * both are answered by the print shell's standing decision not to set
 * `print-color-adjust`, which means a browser drops background fills when it
 * prints and a shaded band cannot be the answer on paper at all. So the band
 * is the screen's version and a **hairline** rule is the paper's, with the
 * heavier rule kept for the boundary between one dojo and the next — the eye
 * gets a hierarchy rather than thirty identical lines.
 *
 * The sensei table gets its own block at the top of each sheet, in the order
 * an organizer arranged on `/admin/meals` (seniority until they do), and the
 * dojo blocks beneath it **exclude** those people — the same accounting split
 * the screen makes, and the same one a hand-typed sheet makes with a
 * `=sum(...)-1`. The footer states the split explicitly, because the whole
 * cost of was that a typed one did not.
 */
export default async function PrintMealsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const summary = await getMealSummary(year);

  // Price-list order, which is the order of the weekend — `emptyBucketAgg`
  // sorts by `PriceItem.order` and every bucket inherits it. A meal nobody has
  // ordered gets no sheet: a blank page in a stack is one somebody has to pick
  // up and read before discarding.
  const meals = (summary?.items ?? []).filter((item) => item.portionCount > 0);

  if (!summary || meals.length === 0) {
    return (
      <main className="mx-auto max-w-[8in] p-6">
        <p className="text-sm text-muted-foreground">
          No meals have been ordered for {year} yet, so there is nothing to print.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[8in] p-6">
      <div className="no-print mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {meals.length} sheet{meals.length === 1 ? "" : "s"}, one per meal — sensei table first,
          then each dojo with who ordered what.
        </p>
        <PrintButton label="Print meal sheets" />
      </div>

      {meals.map((meal) => {
        const senseiTotal = itemTotal(summary.senseiTable, meal.priceItemId);
        const onSensei = hasOrdersOfItem(summary.senseiTable, meal.priceItemId);
        const dojos = summary.byDojo.filter((dojo) => hasOrdersOfItem(dojo, meal.priceItemId));

        return (
          <div
            key={meal.priceItemId}
            className="print-sheet mb-6 rounded-lg border bg-white p-8 text-black shadow-sm"
          >
            <h1 className="mb-1 text-center text-xl font-bold">{meal.label}</h1>
            <p className="mb-4 text-center text-sm">{year} {BRAND.longName}</p>

            <section className="print-keep mb-4 border-y border-black py-2">
              <h2 className="mb-1 text-[11px] font-bold uppercase tracking-wide">
                Order this much
              </h2>
              <Order item={meal} />
            </section>

            {onSensei && senseiTotal && (
              <section className="print-keep mb-4">
                <BlockHeading
                  label="Sensei table"
                  portionCount={senseiTotal.portionCount}
                  detail={<Breakdown item={senseiTotal} />}
                />
                <People
                  people={orderedSenseiPeople(summary.senseiTable.people)}
                  item={meal}
                  showDojo
                  numbered
                />
              </section>
            )}

            {dojos.map((dojo) => {
              const total = itemTotal(dojo, meal.priceItemId)!;
              return (
                <section key={dojo.dojoId} className="print-keep mb-3">
                  <BlockHeading
                    label={dojo.dojoLabel}
                    portionCount={total.portionCount}
                    detail={<Breakdown item={total} />}
                  />
                  <People people={dojo.people} item={meal} />
                </section>
              );
            })}

            <p className="mt-4 border-t border-black pt-1 text-[9px]">
              Dojo blocks are club members only. Anybody eating at the sensei table is counted in
              that block instead, so the two add to the total at the top of this sheet.
              {onSensei && " The sensei table is listed in seating order, top seat first."}
            </p>
          </div>
        );
      })}
    </main>
  );
}

/**
 * The number to give the caterer, at the top of the sheet.
 *
 * A meal with choices leads with the choices and gives the total second — the
 * same call `/admin/meals` makes, and for the same reason: nobody orders 45
 * trays of a thing that comes in two kinds. A meal without choices has only
 * the one number, and keeps its head count beside it, since there the two
 * differ only when somebody has taken two.
 */
function Order({ item }: { item: MealItemTotal }) {
  const chosen = item.options.filter((o) => o.portionCount > 0);
  return (
    <div className="text-sm leading-snug">
      {chosen.length > 0 ? (
        <p>
          <span className="font-bold">
            {chosen.map((o) => `${o.portionCount} ${o.label.toLowerCase()}`).join("  ·  ")}
          </span>
          <span className="ml-3 text-[11px]">{item.portionCount} portions in total</span>
        </p>
      ) : (
        <p>
          <span className="font-bold">{item.portionCount} portions</span>
          <span className="ml-3 text-[11px]">
            {item.headCount} {item.headCount === 1 ? "person" : "people"}
          </span>
        </p>
      )}
      {item.byAge && (
        <p className="text-[11px]">
          {item.byAge.adultPortionCount} adult · {item.byAge.youthPortionCount} child (
          {item.byAge.youthMaxAge} and under)
        </p>
      )}
      {/* A choice the price list no longer has. Silently dropping it from a
          caterer's sheet is how the wrong number of bentos is ordered. */}
      {item.unmatchedOptions.length > 0 && (
        <p className="text-[11px]">
          {item.unmatchedOptions.map((o) => `${o.portionCount} ${o.optionId}`).join(", ")} — not on
          the price list, and included in the total above
        </p>
      )}
    </div>
  );
}

/** A dojo's or the sensei table's line: who they are, how many, of what. */
function BlockHeading({
  label,
  portionCount,
  detail,
}: {
  label: string;
  portionCount: number;
  detail: React.ReactNode;
}) {
  return (
    <h2 className="mb-0.5 flex items-baseline justify-between gap-3 border-b border-black pb-0.5 text-[11px] font-bold">
      <span>{label}</span>
      <span className="font-normal">
        {detail}
        <span className="ml-2 font-bold">
          {portionCount} portion{portionCount === 1 ? "" : "s"}
        </span>
      </span>
    </h2>
  );
}

/** The per-choice counts for one block, or nothing where there is no choice. */
function Breakdown({ item }: { item: MealItemTotal }) {
  const chosen = item.options.filter((o) => o.portionCount > 0);
  if (!chosen.length) return null;
  return <>{chosen.map((o) => `${o.portionCount} ${o.label.toLowerCase()}`).join(" · ")}</>;
}

/**
 * One row per person, with a box to tick as each is handed over.
 *
 * `numbered` prints the seat number down the left of the sensei block: the
 * order is the whole point of that block, and a list whose order matters and
 * does not say so is one somebody re-sorts by name without realising.
 */
function People({
  people,
  item,
  showDojo = false,
  numbered = false,
}: {
  people: MealPersonOrder[];
  item: MealItemTotal;
  showDojo?: boolean;
  numbered?: boolean;
}) {
  const rows = people
    .map((person) => ({ person, choice: choiceForItem(person, item.priceItemId) }))
    .filter((row) => row.choice !== undefined);
  if (!rows.length) return null;
  const widths = columnWidths({ numbered, showDojo });

  return (
    <table className="w-full table-fixed text-[10px] leading-tight">
      <colgroup>
        {numbered && <col style={{ width: `${widths.number}%` }} />}
        <col style={{ width: `${widths.box}%` }} />
        <col style={{ width: `${widths.name}%` }} />
        {showDojo && <col style={{ width: `${widths.dojo}%` }} />}
        <col style={{ width: `${widths.dish}%` }} />
      </colgroup>
      <tbody>
        {rows.map(({ person, choice }, index) => (
          <tr
            key={person.registrationId}
            className={
              // The band is the screen's answer and the rule is the paper's —
              // the print shell does not set `print-color-adjust`, so a browser
              // drops the fill. See the note at the top of this file.
              "border-b border-black/20 align-top last:border-b-0 odd:bg-black/[0.04] print:bg-transparent"
            }
          >
            {numbered && (
              <td className="py-0.5 pr-1 text-right tabular-nums">{index + 1}.</td>
            )}
            {/* An empty bordered cell rather than a ☐ glyph: this is
                photocopied, and a drawn box survives a bad copier where a
                font-dependent character does not. */}
            <td className="py-0.5 pr-1">
              <span className="inline-block size-2.5 border border-black" />
            </td>
            <td className="py-0.5 pr-2 break-words">
              {person.name}
              {person.rankLabel && <span className="ml-1">{person.rankLabel}</span>}
            </td>
            {showDojo && <td className="py-0.5 pr-2 break-words">{person.dojoLabel}</td>}
            <td className="py-0.5 font-medium">
              {choice!.quantity > 1 && `${choice!.quantity}× `}
              {/* Blank where the meal has no choice: a Friday dinner sheet
                  with "Friday dinner" printed against all twenty names is a
                  column that says only that the sheet is the sheet. */}
              {choice!.optionLabel ?? choice!.optionId ?? ""}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The columns every block on a sheet shares, in percent of the sheet's width.
 *
 * Each block is its own table, and a table sizes its columns to its own
 * names — so the dish column started wherever that dojo's longest name ended,
 * and the eye had to find it again in every block. Fixed widths line it up
 * down the whole sheet: **the dish column is the same width in every table,
 * and ends at the right edge**, so it starts at the same place in all of them.
 * A block without the seat number or the dojo gives that room to the name,
 * which is what keeps the sum, and so the dish column's start, the same.
 */
const COLUMN = { number: 4, box: 3, name: 37, dojo: 18, dish: 38 } as const;

function columnWidths({ numbered, showDojo }: { numbered: boolean; showDojo: boolean }) {
  const name = COLUMN.name + (numbered ? 0 : COLUMN.number) + (showDojo ? 0 : COLUMN.dojo);
  return { number: COLUMN.number, box: COLUMN.box, name, dojo: COLUMN.dojo, dish: COLUMN.dish };
}
