"use client";

/**
 * What this registration owes, line by line.
 *
 * Split out of `desk.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCents, MANUAL_METHOD_LABEL } from "@/lib/pricing";
import type { DeskCart, DeskContext } from "@/lib/registration-desk";
import type { Registration } from "@/types";
import { sendDeskInvoiceAction } from "../actions";

/**
 * Every payment on this entry, and what to do about the ones that are unpaid.
 *
 * A list of carts rather than a single balance, because the balance alone does
 * not say what to do. An entry with $18 outstanding is either "the top-up from
 * the lunch I just added, ask her for it" or "the original registration, which
 * has never been paid and may be someone who registered and never came" — and
 * the difference is what an organizer is deciding between.
 *
 * Nothing here computes a total from the registration's own subtotal. What was
 * paid is a property of the payments, and after an edit the two are not the same
 * question.
 */
export function MoneyPanel({
  registration,
  context,
}: {
  registration: Registration;
  context: DeskContext;
}) {
  if (!context.cartRows.length) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Money</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No cart names this registration. That is normal for an entry imported from a previous
            year and a fault for anything created in the app.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Money</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {context.cartRows.map((cart) => (
          <CartRow key={cart.id} registrationId={registration.id} cart={cart} />
        ))}
        <p className="text-xs text-muted-foreground">
          {/* The two things a button here could be assumed to do and does not. */}
          An invoice is an email with the payment link in it — the app never takes payment or issues
          a refund. A cart shared with somebody else is one payment for several entries, so
          invoicing it asks for all of them.
        </p>
      </CardContent>
    </Card>
  );
}

function CartRow({
  registrationId,
  cart,
}: {
  registrationId: string;
  cart: DeskCart;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [sentNow, setSentNow] = React.useState(false);

  const unpaid = cart.status !== "paid" && cart.status !== "void" && cart.totalCents > 0;
  const asked = cart.invoiceCount + (sentNow ? 1 : 0);

  const send = async () => {
    setBusy(true);
    const result = await sendDeskInvoiceAction(registrationId, cart.id);
    setBusy(false);
    if (result.ok) {
      setSentNow(true);
      toast.success("Invoice sent");
      router.refresh();
    } else {
      toast.error(result.problems[0] ?? "That could not be sent");
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-2.5">
      <div className="min-w-48 flex-1">
        <p className="text-sm font-medium tabular-nums">
          {formatCents(cart.totalCents)}
          {cart.isTopUp && (
            <Badge variant="outline" className="ml-2 font-normal">
              from a change
            </Badge>
          )}
          {cart.status === "void" && (
            <Badge variant="outline" className="ml-2 font-normal">
              void
            </Badge>
          )}
          {cart.manualMethod && (
            <Badge variant="outline" className="ml-2 font-normal">
              {cart.manualMethod === "comped"
                ? "comped"
                : `paid by ${MANUAL_METHOD_LABEL[cart.manualMethod].toLowerCase()}`}
            </Badge>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {cart.status === "paid"
            ? `Paid ${formatCents(cart.paidCents)}`
            : cart.status === "void"
              ? "Voided — nobody owes this"
              : "Unpaid"}
          {cart.refundedCents > 0 && <> · {formatCents(cart.refundedCents)} refunded or requested</>}
          {cart.sharedWith > 0 && (
            <> · shared with {cart.sharedWith} other {cart.sharedWith === 1 ? "entry" : "entries"}</>
          )}
          {unpaid && asked > 0 && (
            <>
              {" "}
              · asked {asked} {asked === 1 ? "time" : "times"}
              {sentNow ? " (just now)" : cart.lastInvoicedAt ? `, last ${cart.lastInvoicedAt.slice(0, 10)}` : ""}
            </>
          )}
          {unpaid && asked === 0 && <> · never asked</>}
        </p>
      </div>

      {unpaid && (
        <Button size="sm" variant="outline" disabled={busy} onClick={send}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          {asked === 0 ? "Send invoice" : "Ask again"}
        </Button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Divisions
// ─────────────────────────────────────────────────────────────────────────────
