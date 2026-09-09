import Link from "next/link";
import { UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getTournamentYear } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import { formatCents, takings } from "@/lib/pricing";
import { getAllRegistrations } from "@/lib/registration";
import { getAdminQueue } from "@/lib/registration-admin";
import { requireAdmin } from "@/lib/roles";
import { getAllDivisions, getPayments, getPricing, getSettings } from "@/lib/tournament";
import { RANK_LABEL } from "@/types";
import type { Cart, Registration } from "@/types";
import { AdminQueue } from "./admin-queue";
import { RegistrationsTable, type RegistrationRow } from "./registrations-table";
import { needsWaiver } from "@/lib/dojo-entry";

export const metadata = { title: "Registrations" };

/** Registrations change constantly while the window is open. Never cached. */
export const dynamic = "force-dynamic";

/**
 * Every participant.
 *
 * The rows are flattened here rather than in the browser so that a division
 * name, a dojo name and an amount owed are resolved exactly once, by the same
 * server that stored them.
 *
 * Selecting a name opens `/admin/registrations/[id]`, the organizer's desk. It
 * used to open `/register/manage/[id]` — the registrant's own form — on the
 * reasoning that a second editor would be a second place for the pricing rules
 * to live. That was half right: the pricing and top-up rules *are* shared, in
 * `lib/registration-edit.ts`. What was wrong was sharing the surface, because
 * the registrant's form refuses the moment every registration window closes, and
 * that left an organizer unable to change anything from the March deadline
 * onward.
 */
export default async function RegistrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ dojo?: string }>;
}) {
  const { dojo: initialDojo } = await searchParams;
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [{ registrations, carts }, divisions, dojos, settings, queue, pricing, payments] =
    await Promise.all([
      getAllRegistrations(year),
      getAllDivisions(year),
      getDojos(year),
      getSettings(year),
      getAdminQueue(year),
      getPricing(year),
      getPayments(year),
    ]);

  const divisionName = new Map(divisions.map((d) => [d.id, d.shortName ?? d.name]));
  const dojoName = new Map(dojos.map((d) => [d.id, d.abbrev || d.name]));
  const dayName = new Map(
    (settings?.days ?? []).map((d) => [d.id, d.label.split("—")[0].trim() || d.label])
  );

  const rows: RegistrationRow[] = registrations.map((registration) =>
    toRow(registration, carts, { divisionName, dojoName, dayName })
  );

  const live = rows.filter((r) => r.status !== "cancelled" && r.status !== "withdrawn");
  const outstanding = rows.reduce((sum, r) => sum + r.owedCents, 0);
  // Through `takings()` over the year's actual payments, never a percentage
  // applied to a summed subtotal — see the note on `PaymentRecord.feeCents`.
  const collected = takings(payments, pricing?.paymentFeeEstimate);

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-72 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Registrations</h1>
          <p className="text-sm text-muted-foreground">
            Everyone entered for {year}. Selecting a name opens the organizer&apos;s desk for that
            person — days, meals, divisions, teams, and cancelling or dropping them. Changes are
            priced at the window the registration was made in and the registrant is emailed the
            diff.
          </p>
        </div>
        <Button
          nativeButton={false}
          render={<Link href="/admin/registrations/new" />}
          className="shrink-0"
        >
          <UserPlus className="size-4" />
          Register at the door
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Entrants" value={String(live.length)} />
        <Stat
          label="Dojos represented"
          value={String(new Set(live.map((r) => r.dojoId)).size)}
        />
        {/*
          The big number is the **net** — what the tournament actually has to
          spend. Gross was the headline until an organizer pointed out that it
          is the one figure nobody can budget against: the processor's
          percentage and its flat fee per cart come out before the money
          arrives, and the hall and the caterer are paid out of what is left.
          Gross stays underneath, because it is what the registrants were
          charged and it is the number one of them will quote when they ask.
        */}
        <Stat
          label="Collected"
          value={formatCents(collected.netCents)}
          hint={
            // On `feeCents`, not `transactions`: with no fee known and no rate
            // configured the two figures are the same number, and printing it
            // twice invites the reader to look for a difference there isn't.
            collected.feeCents > 0
              ? `${formatCents(collected.grossCents)} charged before fees${
                  collected.estimated ? ", estimated" : ""
                }`
              : undefined
          }
        />
        <Stat
          label="Outstanding"
          value={formatCents(outstanding)}
          tone={outstanding > 0 ? "warn" : undefined}
          // Named rather than left to be inferred from a number: an amount
          // outstanding is somebody to contact, not a statistic.
          hint={outstanding > 0 ? "Unpaid carts and top-ups from edits" : undefined}
        />
        {/*
          Refunded is gross out, not netted off the collected figure above.
          Subtracting it would produce a single number that answers neither "what
          came in" nor "what we kept" — and PayPal's fee on a refunded payment is
          not returned, so the two are genuinely separate facts.
        */}
        <Stat
          label="Refunded"
          value={formatCents(queue.money.refundedCents)}
          hint={
            queue.money.refundPendingCents > 0
              ? `${formatCents(queue.money.refundPendingCents)} still to send`
              : queue.money.refundedCount > 0
                ? `${queue.money.refundedCount} sent and recorded`
                : "nothing refunded"
          }
        />
      </div>

      <AdminQueue
        flags={queue.flags}
        refunds={queue.refunds}
        owed={queue.owed}
        dojoNames={Object.fromEntries(dojoName)}
      />

      <RegistrationsTable
        rows={rows}
        paymentFeeRate={pricing?.paymentFeeEstimate}
        initialDojo={initialDojo ?? ""}
        filters={{
          dojos: [...dojoName]
            .map(([id, label]) => ({ id, label }))
            .sort((a, b) => a.label.localeCompare(b.label)),
          divisions: divisions.map((d) => ({ id: d.id, label: d.name })),
          days: (settings?.days ?? []).map((d) => ({ id: d.id, label: dayName.get(d.id) ?? d.id })),
        }}
      />
    </main>
  );
}

function toRow(
  registration: Registration,
  carts: Map<string, Cart>,
  labels: {
    divisionName: Map<string, string>;
    dojoName: Map<string, string>;
    dayName: Map<string, string>;
  }
): RegistrationRow {
  const divisionIds = [registration.individualDivisionId, registration.teamDivisionId].filter(
    (id): id is string => Boolean(id)
  );

  /**
   * What this person still owes.
   *
   * The sum of every unpaid cart that names them — their original one if it was
   * never settled, plus any top-up an edit created. Read from the carts rather
   * than from the registration, because the registration's subtotal is what the
   * entry *costs*, and after an edit that is no longer the same question as
   * what has been paid.
   */
  const owedCents = [...carts.values()]
    .filter(
      (cart) =>
        cart.registrationIds?.includes(registration.id) &&
        cart.status !== "paid" &&
        cart.status !== "void"
    )
    .reduce((sum, cart) => sum + cart.totalCents, 0);

  const parentCart = carts.get(registration.cartId);

  return {
    id: registration.id,
    name: `${registration.firstName} ${registration.lastName}`.trim() || "(no name)",
    lastName: registration.lastName,
    email: registration.email,
    dojoId: registration.dojoId,
    dojoLabel: labels.dojoName.get(registration.dojoId) ?? registration.dojoNameRaw ?? registration.dojoId,
    rank: [registration.rank.title, RANK_LABEL[registration.rank.grade]].filter(Boolean).join(" "),
    age: registration.age.label,
    dayIds: registration.dayIds,
    dayLabel: registration.dayIds.map((id) => labels.dayName.get(id) ?? id).join(", "),
    divisionIds,
    divisionLabel: divisionIds.map((id) => labels.divisionName.get(id) ?? id).join(" · "),
    lookingForTeam: registration.teamPreference === "looking-for-open-team",
    status: registration.status,
    paid: parentCart?.status === "paid",
    owedCents,
    subtotalCents: registration.subtotalCents,
    feeWaived: registration.feeWaived,
    isMinor: registration.isMinor,
    flagCount: (registration.flags ?? []).filter((f) => !f.resolvedAt).length,
    waiverOutstanding: needsWaiver(registration),
    createdAt: registration.createdAt,
    cartId: registration.cartId,
    ...(parentCart?.status === "paid" && parentCart.payment
      ? {
          payment: {
            amountCents: parentCart.payment.amountCents,
            ...(parentCart.payment.feeCents != null ? { feeCents: parentCart.payment.feeCents } : {}),
            ...(parentCart.payment.feeEstimated != null
              ? { feeEstimated: parentCart.payment.feeEstimated }
              : {}),
          },
        }
      : {}),
  };
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warn";
}) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${
          tone === "warn" ? "text-destructive" : ""
        }`}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
