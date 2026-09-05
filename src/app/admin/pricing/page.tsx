import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireAdmin } from "@/lib/roles";
import { getTournamentYear } from "@/lib/config";
import { getPayments, getPricing, getSettings } from "@/lib/tournament";
import { formatLong } from "@/lib/dates";
import { PricingEditor } from "./pricing-editor";

export const metadata = { title: "Prices" };

/**
 * The price list, the registration windows, and worked examples.
 *
 * The examples are the point. A price table can be read and approved while
 * still producing a total nobody expected, so this shows what a real cart
 * actually comes to — computed by the same `priceCart` the checkout uses, from
 * whatever is currently typed into the table rather than from what was last
 * saved.
 */
export default async function PricingPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [pricing, settings, payments] = await Promise.all([
    getPricing(year),
    getSettings(year),
    getPayments(year),
  ]);

  if (!settings) {
    return (
      <main className="mx-auto max-w-5xl space-y-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Prices</h1>
        <Card>
          <CardContent className="space-y-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              Prices are priced per event day, so {year} needs its days and venues before its
              price list.
            </p>
            <Button size="sm" nativeButton={false} render={<Link href="/admin/config" />}>
              Set up the event
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  // A year with days but no price document yet is an ordinary state, not an
  // error — start the editor empty rather than sending someone to the seed
  // script.
  const current = pricing ?? {
    year,
    currency: "USD" as const,
    items: [],
    feeWaiver: { enabled: false, minRankValue: 7 },
    updatedAt: new Date().toISOString(),
  };

  const regular = settings.registrationWindows.find((w) => w.id === "regular");

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Prices</h1>
        <p className="text-sm text-muted-foreground">
          {regular
            ? `Confirm every figure before registration opens ${formatLong(regular.opensAt)}.`
            : "No regular registration window is configured yet."}
        </p>
      </header>

      <PricingEditor
        pricing={current}
        settings={settings}
        payments={payments}
      />
    </main>
  );
}
