import { formatCents, ZEROED_BECAUSE } from "@/lib/pricing";
import type { Cart, Division, Registration } from "@/types";

/**
 * What a cart contains, itemized.
 *
 * Rendered from the stored `lineItems` rather than re-priced, and that
 * distinction matters: on the review step the numbers are a *quote* and are
 * recomputed live, but from the moment a cart exists the line items are the
 * record of what was agreed. Re-pricing here would mean a receipt that changed
 * when an organizer corrected a price in April.
 */
export function CartSummary({
  cart,
  registrations,
  divisions,
  dayLabels,
}: {
  cart: Cart;
  registrations: Registration[];
  divisions: Division[];
  dayLabels: Map<string, string>;
}) {
  const divisionName = (id?: string) => divisions.find((d) => d.id === id)?.name;

  return (
    <div className="space-y-4">
      {registrations.map((registration) => {
        const days = registration.dayIds.map((id) => dayLabels.get(id) ?? id);
        const individual = divisionName(registration.individualDivisionId);
        const team = divisionName(registration.teamDivisionId);

        return (
          <div key={registration.id} className="rounded-lg border p-4">
            <p className="font-medium">
              {registration.firstName} {registration.lastName}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {[days.join(", "), individual, team].filter(Boolean).join(" · ")}
            </p>

            <table className="mt-3 w-full text-sm">
              <tbody>
                {registration.lineItems.map((line, index) => (
                  <tr key={index}>
                    <td className="py-1 pr-4">
                      {line.label}
                      {line.optionLabel && (
                        <span className="text-muted-foreground"> · {line.optionLabel}</span>
                      )}
                      {line.quantity > 1 && (
                        <span className="text-muted-foreground"> ×{line.quantity}</span>
                      )}
                      {/* A line at zero that is not simply free says why, or a
                          receipt reading "Sunday tournament $0.00" looks like a
                          mistake somebody should write in about. */}
                      {line.zeroedBecause && (
                        <span className="text-muted-foreground">
                          {" "}
                          · {ZEROED_BECAUSE[line.zeroedBecause]}
                        </span>
                      )}
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {formatCents(line.amountCents)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t font-medium">
                  <td className="pt-2">Subtotal</td>
                  <td className="pt-2 text-right tabular-nums">
                    {formatCents(registration.subtotalCents)}
                  </td>
                </tr>
              </tbody>
            </table>

            {registration.feeWaived && (
              <p className="mt-3 rounded-md bg-accent/15 px-3 py-2 text-xs">
                Fees waived — a guest of the tournament.{" "}
                {/* Derived from what was actually charged rather than from the
                    waiver rule, which this component never sees. */}
                {registration.lineItems.some((l) => l.amountCents > 0)
                  ? "Meals are still charged."
                  : "Meals are covered too."}
              </p>
            )}
          </div>
        );
      })}

      <div className="flex items-baseline justify-between rounded-lg border bg-muted/40 p-4">
        <span className="font-medium">
          {cart.status === "paid" ? "Total paid" : "Total due"}
        </span>
        <span className="text-xl font-semibold tabular-nums">{formatCents(cart.totalCents)}</span>
      </div>
    </div>
  );
}
