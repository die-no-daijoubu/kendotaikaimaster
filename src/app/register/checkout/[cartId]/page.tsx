import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle } from "lucide-react";

import { loadOwnedCart } from "@/lib/cart-access";
import { getTournamentYear } from "@/lib/config";
import { isRehearsalYear, mayTakePayment } from "@/lib/rehearsal";
import { getDivisions, getSettings } from "@/lib/tournament";
import { CartSummary } from "../../cart-summary";
import { PayPalButtons } from "./paypal-buttons";

export const metadata = { title: "Payment" };
export const dynamic = "force-dynamic";

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ cartId: string }>;
}) {
  const { cartId } = await params;
  const year = await getTournamentYear();
  const access = await loadOwnedCart(year, cartId);

  if (!access.ok) {
    if (access.status === 401) {
      redirect(`/register/sign-in?from=${encodeURIComponent(`/register/checkout/${cartId}`)}`);
    }
    return (
      <Shell title="Registration not found">
        <p className="text-muted-foreground">{access.error}</p>
        <Link href="/register" className="text-sm underline underline-offset-4">
          Start again
        </Link>
      </Shell>
    );
  }

  const { cart, registrations } = access;

  // A waived cart is settled at creation and a paid one is done. Either way
  // there is nothing to do here, and showing a Pay button would be alarming.
  if (cart.status === "paid") {
    redirect(`/register/confirmation/${cartId}`);
  }

  const [settings, divisions] = await Promise.all([getSettings(year), getDivisions(year)]);
  const dayLabels = new Map(
    (settings?.days ?? []).map((d) => [d.id, d.label.split("—")[0].trim() || d.label])
  );

  // Voided when its entry was withdrawn, and still reachable from every pay
  // link emailed before that. A Pay button here would take the money and
  // re-confirm the withdrawn entry. Both payment routes refuse too; this is so
  // nobody is shown a button that would only fail.
  if (cart.status === "void") {
    return (
      <Shell title="Nothing to pay">
        <p className="text-muted-foreground">
          This registration was withdrawn, so there is nothing to pay here. If that is not what you
          expected, write to the organizers
          {settings?.contactEmail ? (
            <>
              {" "}
              at{" "}
              <a href={`mailto:${settings.contactEmail}`} className="underline underline-offset-4">
                {settings.contactEmail}
              </a>
            </>
          ) : null}
          .
        </p>
      </Shell>
    );
  }

  /*
   * PayPal's JS SDK picks its environment from the client id alone — same host,
   * same script URL — so a rehearsal needs the test client id in the browser as well
   * as on the server.
   *
   * `NEXT_PUBLIC_PAYPAL_CLIENT_ID` is inlined at build (`availability: [BUILD,
   * RUNTIME]`), so the bundle carries the *live* id and this is
   * the line that keeps a rehearsal off it. Chosen here, on the server, from the
   * cart's year — the page already resolved it and already passes the id down.
   */
  // The same rule the create-order route enforces, so the page and the server
  // agree about what will happen when the button is pressed.
  const clientId = !mayTakePayment(year, process.env.PAYPAL_ENV ?? "sandbox")
    ? undefined
    : isRehearsalYear(year)
    ? process.env.NEXT_PUBLIC_PAYPAL_SANDBOX_CLIENT_ID ??
      (process.env.PAYPAL_ENV === "live" ? undefined : process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID)
    : process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID;

  return (
    <Shell title="Payment">
      <p className="text-sm text-muted-foreground">
        Registration incomplete until payment is received.
      </p>

      <CartSummary
        cart={cart}
        registrations={registrations}
        divisions={divisions}
        dayLabels={dayLabels}
      />

      {clientId ? (
        <PayPalButtons cartId={cart.id} clientId={clientId} />
      ) : (
        <div className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p>
            Payment is not switched on yet, so nothing can be paid here. Your registration has
            been saved — write to the organizers to settle it.
          </p>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Paying takes you through PayPal.
      </p>
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="min-h-svh bg-background">
      <header className="border-b bg-brand-primary text-brand-primary-foreground">
        <div className="mx-auto max-w-2xl px-4 py-5 sm:px-6">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        </div>
      </header>
      <div className="mx-auto max-w-2xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">{children}</div>
    </main>
  );
}
