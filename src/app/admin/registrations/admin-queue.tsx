"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Check, Loader2, Send, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatCents } from "@/lib/pricing";
import type { OpenFlag, OwedCart, PendingRefund } from "@/lib/registration-admin";

import { recordRefundAction, resolveFlagAction, sendInvoiceAction } from "./actions";

/**
 * What is waiting on an organizer.
 *
 * Above the table rather than inside it, because these are the three things on
 * this screen that somebody has to *act* on — a dojo has reported a problem,
 * money is owed to the tournament, or money is owed back. Everything below is
 * reference. A queue mixed into a two-hundred-row table is a queue nobody works.
 *
 * Each list shrinks to nothing and disappears, which is the point: an empty
 * queue should look like an empty queue, not like a section that failed to load.
 *
 * The two money sections are deliberately worded to say what the app does and
 * does not do. It sends a bill; it never takes payment on somebody's behalf. It
 * records a refund; it never issues one. Both would be reasonable assumptions
 * about a button, and both are wrong.
 */

const FLAG_LABELS: Record<string, string> = {
  "should-be-on-team": "Should be on a team",
  "wrong-division": "Wrong division",
  "not-attending": "No longer coming",
  other: "Other",
};

export function AdminQueue({
  flags,
  refunds,
  owed,
  dojoNames,
}: {
  flags: OpenFlag[];
  refunds: PendingRefund[];
  owed: OwedCart[];
  dojoNames: Record<string, string>;
}) {
  const [resolved, setResolved] = React.useState<Set<string>>(new Set());
  const [recorded, setRecorded] = React.useState<Set<string>>(new Set());

  const openFlags = flags.filter((f) => !resolved.has(f.flag.id));
  const openRefunds = refunds.filter((r) => !recorded.has(`${r.cartId}:${r.index}`));

  if (openFlags.length === 0 && openRefunds.length === 0 && owed.length === 0) return null;

  const owedTotal = owed.reduce((sum, c) => sum + c.amountCents, 0);

  return (
    <div className="space-y-3">
      {openFlags.length > 0 && (
        <section className="rounded-lg border border-accent/60 bg-accent/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <AlertTriangle className="size-4" />
            {openFlags.length} issue{openFlags.length === 1 ? "" : "s"} raised by a dojo
          </h2>
          <ul className="mt-3 space-y-2">
            {openFlags.map((item) => (
              <FlagRow
                key={item.flag.id}
                item={item}
                dojoName={dojoNames[item.dojoId] ?? item.dojoId}
                onResolved={() => setResolved((s) => new Set(s).add(item.flag.id))}
              />
            ))}
          </ul>
        </section>
      )}

      {owed.length > 0 && (
        <section className="rounded-lg border p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <Send className="size-4" />
            {formatCents(owedTotal)} owed across {owed.length} unpaid{" "}
            {owed.length === 1 ? "cart" : "carts"}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {/* Said plainly for the same reason the refund section says the
                opposite: the button sends a bill with a payment link, and it
                would be reasonable to assume it takes the money. */}
            Sending an invoice emails the payment link and records that it was asked for. It never
            takes payment — the registrant pays through the same PayPal checkout they would have
            used. One cart is one payment, so a family of three is one invoice.
          </p>
          <ul className="mt-3 space-y-2">
            {owed.map((cart) => (
              <OwedRow key={cart.cartId} cart={cart} />
            ))}
          </ul>
        </section>
      )}

      {openRefunds.length > 0 && (
        <section className="rounded-lg border border-destructive/40 bg-destructive/5 p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <Undo2 className="size-4" />
            {openRefunds.length} refund{openRefunds.length === 1 ? "" : "s"} to make
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {/* Stated plainly because the button does not move money and it
                would be reasonable to assume it does. */}
            The app never issues a refund. Make it in PayPal, then record it here — that is what
            emails the registrant.
          </p>
          <ul className="mt-3 space-y-2">
            {openRefunds.map((refund) => (
              <RefundRow
                key={`${refund.cartId}:${refund.index}`}
                refund={refund}
                onRecorded={() =>
                  setRecorded((s) => new Set(s).add(`${refund.cartId}:${refund.index}`))
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function OwedRow({ cart }: { cart: OwedCart }) {
  const [busy, setBusy] = React.useState(false);
  const [sentNow, setSentNow] = React.useState(false);

  const asked = cart.invoiceCount + (sentNow ? 1 : 0);

  async function send() {
    setBusy(true);
    const result = await sendInvoiceAction(cart.cartId);
    setBusy(false);
    if (result.ok) {
      setSentNow(true);
      toast.success("Invoice sent");
    } else {
      toast.error(result.problems[0] ?? "That could not be sent");
    }
  }

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-md bg-background/70 p-2 text-sm">
      <div className="min-w-0">
        <p className="font-medium tabular-nums">
          {formatCents(cart.amountCents)}
          <span className="font-normal text-muted-foreground">
            {" "}
            · {cart.participantNames.join(", ") || "nobody on file"}
          </span>
          {cart.isTopUp && (
            <Badge variant="outline" className="ml-2 font-normal">
              from a change
            </Badge>
          )}
          {cart.allEnded && (
            <Badge variant="outline" className="ml-2 font-normal">
              entry cancelled
            </Badge>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {cart.allEnded ? (
            // Chasing somebody who has withdrawn is the wrong action, and the
            // right one is on their desk. Said rather than the row being hidden,
            // because hidden it becomes money nobody can account for.
            <>Everyone on this cart has been cancelled — void it from their desk rather than asking.</>
          ) : asked === 0 ? (
            <>Never asked · raised {cart.createdAt.slice(0, 10)}</>
          ) : (
            <>
              Asked {asked} {asked === 1 ? "time" : "times"}
              {cart.lastInvoicedAt && !sentNow && <> · last on {cart.lastInvoicedAt.slice(0, 10)}</>}
              {sentNow && <> · just now</>}
            </>
          )}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {cart.registrationId && (
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<Link href={`/admin/registrations/${cart.registrationId}`} />}
          >
            Open
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={send}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          {asked === 0 ? "Send invoice" : "Ask again"}
        </Button>
      </div>
    </li>
  );
}

function FlagRow({
  item,
  dojoName,
  onResolved,
}: {
  item: OpenFlag;
  dojoName: string;
  onResolved: () => void;
}) {
  const [busy, setBusy] = React.useState(false);

  async function resolve() {
    setBusy(true);
    const result = await resolveFlagAction(item.registrationId, item.flag.id);
    if (result.ok) {
      onResolved();
      toast.success("Marked as dealt with");
    } else {
      toast.error(result.problems[0] ?? "That could not be resolved");
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-md bg-background/70 p-2 text-sm">
      <div className="min-w-0">
        <p>
          {/* The desk, not the registrant's form — the same correction the
              table got. A flag raised in April is unfixable on a form that
              refuses after the deadline. */}
          <Link
            href={`/admin/registrations/${item.registrationId}`}
            className="font-medium underline-offset-4 hover:underline"
          >
            {item.name}
          </Link>
          <span className="text-muted-foreground"> · {dojoName}</span>
        </p>
        <p className="text-xs">
          <span className="font-medium">
            {FLAG_LABELS[item.flag.kind] ?? item.flag.kind}
          </span>
          {item.flag.message && <span className="text-muted-foreground"> — {item.flag.message}</span>}
        </p>
      </div>
      <Button size="sm" variant="outline" disabled={busy} onClick={resolve}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
        Dealt with
      </Button>
    </li>
  );
}

/**
 * `refund.reason` is composed automatically — from the withdrawal
 * reason on the desk, or from the changed field names on an edit — and until
 * now it was the only text on this row: read-only, and the thing an organizer
 * would end up retyping into PayPal's own refund note by hand, or not typing
 * at all. `recordRefund` already accepted a `note`; nothing on this screen
 * ever sent one but `""`. Defaulting the box to the composed reason keeps the
 * common case a single click, same as before, while making it something an
 * organizer chose rather than something nobody did.
 */
function RefundRow({
  refund,
  onRecorded,
}: {
  refund: PendingRefund;
  onRecorded: () => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState(refund.reason);

  async function record() {
    setBusy(true);
    const result = await recordRefundAction(refund.cartId, refund.index, note);
    if (result.ok) {
      onRecorded();
      toast.success("Recorded, and the registrant has been told");
    } else {
      toast.error(result.problems[0] ?? "That could not be recorded");
      setBusy(false);
    }
  }

  return (
    <li className="space-y-2 rounded-md bg-background/70 p-2 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium tabular-nums">
            {formatCents(refund.amountCents)}
            <span className="font-normal text-muted-foreground">
              {" "}
              · {refund.participantNames.join(", ") || "unknown"}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            requested {refund.requestedAt.slice(0, 10)}
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={record}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          I&apos;ve refunded this
        </Button>
      </div>
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder="What this refund is for — copy it into PayPal's own note if you like"
        className="text-xs"
      />
    </li>
  );
}
