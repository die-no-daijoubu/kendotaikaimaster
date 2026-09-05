"use client";

/**
 * Processor fees, registration windows and the fee waiver.
 *
 * Split out of `pricing-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ChipToggles, Choice, MoneyInput, Problems, SaveBar, TextField, useDraft } from "@/components/admin/editor";
import { formatCents, takings as takingsOf, type PaymentSummary } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { RANK_LABEL, RANK_VALUE } from "@/types";
import type { FeeWaiverRule, PaymentFeeRate, RankGrade, RegistrationWindow } from "@/types";
import { savePaymentFeeRateAction } from "../actions";

/** The common US PayPal rates, so nobody has to convert a percentage by hand. */
const FEE_PRESETS = [
  { value: "", label: "Do not estimate fees" },
  { value: "349:49", label: "PayPal Checkout — 3.49% + $0.49" },
  { value: "299:49", label: "PayPal — 2.99% + $0.49" },
  { value: "289:49", label: "PayPal commercial — 2.89% + $0.49" },
  { value: "220:0", label: "Card, no flat fee — 2.20%" },
];

/**
 * Gross is not what the tournament has.
 *
 * PayPal takes a percentage **and a flat fee per transaction**, so the cost
 * scales with the number of carts rather than the money in them: 194 carts at
 * 49¢ is $95 before a single percentage point. Reading the gross figure as
 * income overstates the year by roughly a court's worth of lunches.
 *
 * A live capture reports its own fee and that number is used as-is. This rate
 * is only for imported history and manually recorded payments, where the real
 * figure was never written down — which is why the total below says so.
 */
export function PaymentFeeCard({
  rate,
  payments,
}: {
  rate?: PaymentFeeRate;
  payments: PaymentSummary[];
}) {
  // What is actually stored, for the case where no draft rate is set.
  const takings = React.useMemo(() => takingsOf(payments, rate), [payments, rate]);
  const draft = useDraft<PaymentFeeRate | null>(
    rate ?? null,
    (value) => savePaymentFeeRateAction(value),
    { successMessage: "Fee estimate saved" }
  );

  const current = draft.value;
  const key = current ? `${current.percentBps}:${current.fixedCents}` : "";
  const known = FEE_PRESETS.some((p) => p.value === key);

  /**
   * Recomputed against the draft, so choosing a rate shows its effect before it
   * is saved rather than after a reload.
   *
   * Through `takings` over the individual payments, **not** one percentage
   * applied to the grand total. Those two disagree: each cart's fee is rounded
   * to the cent on its own, and 187 of those roundings do not add up to a
   * single rounding of the sum. The first version of this card did the latter
   * and reported a penny more in fees than the carts actually carried — a
   * figure that disagrees with itself between two screens is the kind of thing
   * somebody spends an afternoon on in January.
   */
  const preview = React.useMemo(() => {
    const t = takingsOf(
      // A rate typed into the draft overrides whatever each payment recorded,
      // because the point of the control is to see what a different rate would
      // have cost.
      payments.map((p) => ({ amountCents: p.amountCents })),
      current ?? undefined
    );
    return { gross: t.grossCents, fee: t.feeCents };
  }, [current, payments]);

  return (
    <div className="space-y-3">
      <Card>
        <CardHeader>
          <CardTitle>Payment processing</CardTitle>
          <CardDescription>
            What PayPal keeps, so the year&rsquo;s takings are the money that actually arrived.
            Used only where the real fee is unknown — a live payment reports its own and that
            figure wins.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <Choice
            label="Rate"
            value={known ? key : "custom"}
            options={known ? FEE_PRESETS : [...FEE_PRESETS, { value: "custom", label: "Custom" }]}
            onChange={(value) => {
              if (value === "custom") return;
              if (value === "") return draft.set(() => null);
              const [bps, fixed] = value.split(":").map(Number);
              draft.set(() => ({ percentBps: bps, fixedCents: fixed }));
            }}
            hint="Check a PayPal statement rather than trusting the published rate — the real one depends on the card."
          />

          {current && (
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Percent"
                value={(current.percentBps / 100).toFixed(2)}
                onChange={(v) =>
                  draft.set((c) => ({
                    ...(c ?? { fixedCents: 0, percentBps: 0 }),
                    // Typed as a percentage and stored as basis points, because
                    // 3.49 is what a statement says and 349 is what avoids a
                    // float in the arithmetic.
                    percentBps: Math.round((Number(v.replace(/[^\d.]/g, "")) || 0) * 100),
                  }))
                }
                hint="3.49 means 3.49%"
              />
              <MoneyInput
                key={`fixed-${draft.epoch}`}
                aria-label="Flat fee per transaction"
                cents={current.fixedCents}
                onChange={(cents) =>
                  draft.set((c) => ({
                    ...(c ?? { percentBps: 0, fixedCents: 0 }),
                    fixedCents: cents ?? 0,
                  }))
                }
              />
            </div>
          )}

          <div className="rounded-lg border p-3 text-sm">
            {takings.transactions === 0 ? (
              <p className="text-muted-foreground">
                Nothing has been charged this year yet, so there is nothing to net off.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <Figure label="Charged" value={preview.gross} />
                  <Figure label="Fees" value={-preview.fee} />
                  <Figure label="Received" value={preview.gross - preview.fee} strong />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Across {takings.transactions} paid{" "}
                  {takings.transactions === 1 ? "transaction" : "transactions"}
                  {current ? `, ${formatCents(current.fixedCents)} of it flat, per transaction` : ""}
                  {takings.estimated || current ? " — estimated, not from a statement." : "."}
                </p>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <Problems problems={draft.problems} />
      <SaveBar draft={draft} label="Save fee estimate" sticky />
    </div>
  );
}

function Figure({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("tabular-nums", strong ? "text-base font-semibold" : "text-sm")}>
        {value < 0 ? `−${formatCents(-value)}` : formatCents(value)}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Registration windows
// ─────────────────────────────────────────────────────────────────────────────

export function WindowsCard({
  draft,
  dayOptions,
}: {
  draft: ReturnType<typeof useDraft<RegistrationWindow[]>>;
  dayOptions: { value: string; label: string }[];
}) {
  const update = (id: string, patch: Partial<RegistrationWindow>) =>
    draft.set((windows) => windows.map((w) => (w.id === id ? { ...w, ...patch } : w)));

  return (
    <div className="space-y-3">
    <Card>
      <CardHeader>
        <CardTitle>Registration windows</CardTitle>
        <CardDescription>
          Which dates sell what. The server prices every cart against whichever window is open on
          the day, so a form left sitting across a deadline pays the new price, not the old one.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {draft.value.map((w) => (
          <div key={w.id} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={`${w.id} window name`}
                value={w.label}
                onChange={(e) => update(w.id, { label: e.target.value })}
                className="h-8 max-w-64 font-medium"
              />
              <Badge variant="outline" className="font-mono text-xs font-normal">
                {w.id}
              </Badge>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <TextField
                label="Opens"
                type="date"
                value={w.opensAt}
                onChange={(opensAt) => update(w.id, { opensAt })}
              />
              <TextField
                label="Closes"
                type="date"
                value={w.closesAt}
                onChange={(closesAt) => update(w.id, { closesAt })}
              />
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Late fee, per day</p>
                <MoneyInput
                  key={`${w.id}-${draft.epoch}`}
                  aria-label={`${w.label} late fee`}
                  cents={w.lateFeePerEvent}
                  onChange={(cents) => update(w.id, { lateFeePerEvent: cents ?? 0 })}
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Meals</p>
                <div className="flex h-8 items-center gap-2">
                  <Switch
                    aria-label={`${w.label} sells meals`}
                    checked={w.mealsEnabled}
                    onCheckedChange={(mealsEnabled) => update(w.id, { mealsEnabled })}
                  />
                  <span className="text-sm">{w.mealsEnabled ? "On sale" : "Not on sale"}</span>
                </div>
              </div>
            </div>

            <ChipToggles
              label="Days on sale"
              options={dayOptions}
              selected={w.allowedDayIds}
              onChange={(allowedDayIds) => update(w.id, { allowedDayIds })}
              hint={
                w.allowedDayIds.length === 0
                  ? "No days selected — this window sells nothing at all."
                  : undefined
              }
            />

            {w.lateFeePerEvent > 0 && (
              <p className="text-xs text-muted-foreground">
                {formatCents(w.lateFeePerEvent)} is added once per chargeable day, so someone
                entering {w.allowedDayIds.length} day
                {w.allowedDayIds.length === 1 ? "" : "s"} pays{" "}
                {formatCents(w.lateFeePerEvent * Math.max(1, w.allowedDayIds.length))} on top.
              </p>
            )}
          </div>
        ))}

      </CardContent>
    </Card>

    <Problems problems={draft.problems} />
    <SaveBar draft={draft} label="Save windows" sticky />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Fee waiver — read-only here, edited in Configuration
// ─────────────────────────────────────────────────────────────────────────────

export function FeeWaiverCard({ waiver }: { waiver: FeeWaiverRule | undefined }) {
  const gradeName = (value: number) =>
    RANK_LABEL[(Object.keys(RANK_VALUE) as RankGrade[]).find((g) => RANK_VALUE[g] === value) ?? "none"];

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>Fee waiver</CardTitle>
          <CardDescription>
            Who the tournament treats as a guest. Edited in Configuration, with the rest of the
            rules about people rather than prices.
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          // A link renders an <a>, so Base UI has to be told not to expect a
          // native <button> — otherwise it warns about the lost semantics.
          nativeButton={false}
          render={<Link href="/admin/config#fee-waiver" />}
        >
          <SlidersHorizontal className="size-3.5" />
          Edit
        </Button>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {waiver?.enabled ? (
          <>
            <p>
              Waived at <strong>{gradeName(waiver.minRankValue)}</strong> and above, whatever title
              they hold.
            </p>
            {waiver.titledMinRankValue != null ? (
              <p>
                Also waived at <strong>{gradeName(waiver.titledMinRankValue)}</strong> and above
                when a shogo title is held.
              </p>
            ) : (
              <p className="text-muted-foreground">
                A shogo title does not lower the bar — a Renshi 6 Dan pays like any other 6 Dan.
              </p>
            )}
            {waiver.guests?.length ? (
              <p>
                Plus <strong>{waiver.guests.length}</strong>{" "}
                {waiver.guests.length === 1 ? "person" : "people"} comped by name, whatever their
                grade: {waiver.guests.map((g) => g.name).join(", ")}.
              </p>
            ) : null}
            {waiver.note && <p className="text-muted-foreground">{waiver.note}</p>}
            <p className="text-muted-foreground">
              {waiver.includesMeals !== false
                ? "A waiver clears entry fees and meals — an invited guest is not handed a lunch bill."
                : "A waiver clears entry fees only; meals are still charged."}
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">No fee waiver is in effect — everybody pays.</p>
        )}
      </CardContent>
    </Card>
  );
}
