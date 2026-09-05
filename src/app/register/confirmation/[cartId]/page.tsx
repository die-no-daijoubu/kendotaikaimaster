import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Clock } from "lucide-react";

import { loadOwnedCart } from "@/lib/cart-access";
import { getTournamentYear } from "@/lib/config";
import { formatLong } from "@/lib/dates";
import { getDivisions, getSettings } from "@/lib/tournament";
import { CartSummary } from "../../cart-summary";

export const metadata = { title: "Registration confirmed" };
export const dynamic = "force-dynamic";

/**
 * The receipt.
 *
 * Reads state; it never changes any. In particular it does not send the
 * confirmation email — a page render repeats on a refresh, a back button and a
 * prefetch, and an email cannot be unsent. That belongs to the capture route,
 * the webhook and the submit action, each of which fires once.
 */
export default async function ConfirmationPage({
  params,
}: {
  params: Promise<{ cartId: string }>;
}) {
  const { cartId } = await params;
  const year = await getTournamentYear();
  const access = await loadOwnedCart(year, cartId);

  if (!access.ok) {
    if (access.status === 401) {
      redirect(`/register/sign-in?from=${encodeURIComponent(`/register/confirmation/${cartId}`)}`);
    }
    return (
      <Shell>
        <h1 className="text-xl font-semibold tracking-tight">Registration not found</h1>
        <p className="text-muted-foreground">{access.error}</p>
        <Link href="/register" className="text-sm underline underline-offset-4">
          Start again
        </Link>
      </Shell>
    );
  }

  const { cart, registrations } = access;
  const [settings, divisions] = await Promise.all([getSettings(year), getDivisions(year)]);
  const dayLabels = new Map(
    (settings?.days ?? []).map((d) => [d.id, d.label.split("—")[0].trim() || d.label])
  );

  const paid = cart.status === "paid";
  const waived = paid && cart.totalCents === 0;

  const dates = [...new Set(registrations.flatMap((r) => r.dayIds))]
    .map((id) => settings?.days.find((d) => d.id === id)?.date)
    .filter((d): d is string => Boolean(d))
    .sort();

  return (
    <Shell>
      <div className="flex items-start gap-3">
        {paid ? (
          <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-primary" />
        ) : (
          <Clock className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
        )}
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {paid
              ? registrations.length === 1
                ? "You're registered"
                : `${registrations.length} registrations confirmed`
              : "Awaiting payment"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {waived
              ? "Entry fees are waived — you are a guest of the tournament. Nothing to pay."
              : paid
                ? "A receipt is on its way to your email, with a copy of the waiver you signed."
                : "This registration is held but not yet confirmed."}
          </p>
        </div>
      </div>

      {dates.length > 0 && (
        <p className="rounded-lg border bg-muted/40 p-4 text-sm">
          <span className="font-medium">
            {dates.length > 1
              ? `${formatLong(dates[0])} – ${formatLong(dates[dates.length - 1])}`
              : formatLong(dates[0])}
          </span>
          {settings?.venues.length ? (
            <span className="text-muted-foreground"> · {settings.venues[0].name}</span>
          ) : null}
        </p>
      )}

      <CartSummary
        cart={cart}
        registrations={registrations}
        divisions={divisions}
        dayLabels={dayLabels}
      />

      {!paid && (
        <Link
          href={`/register/checkout/${cart.id}`}
          className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Pay now
        </Link>
      )}

      <div className="space-y-2 border-t pt-6 text-sm">
        <p>
          <Link href="/register/manage" className="underline underline-offset-4">
            View or change your registration
          </Link>{" "}
          <span className="text-muted-foreground">
            before the registration deadline.
          </span>
        </p>
        {registrations.some((r) => r.teamPreference === "looking-for-open-team") && (
          <p className="text-muted-foreground">
            Somebody here is looking for an open team. The organizers assemble those from everyone
            in the same position, and you will hear before the day.
          </p>
        )}
        <p className="text-muted-foreground">
          Questions? Email {settings?.contactEmail ?? "organiser@example.org"}.
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-10 sm:px-6 sm:py-16">{children}</main>
  );
}
