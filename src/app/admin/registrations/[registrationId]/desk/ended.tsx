"use client";

/**
 * Withdrawal: the panel that ends a registration and the record it leaves.
 *
 * Split out of `desk.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Undo2, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Field, Problems } from "@/components/admin/editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { centsToDollars, formatCents, parseDollars } from "@/lib/pricing";
import { WITHDRAWAL_LABEL, type WithdrawalKind } from "@/lib/registration-changes";
import type { DeskContext } from "@/lib/registration-desk";
import { cn } from "@/lib/utils";
import type { Division, Registration } from "@/types";
import { reinstateRegistrationAction, withdrawRegistrationAction } from "../actions";

// ─────────────────────────────────────────────────────────────────────────────
// Ending an entry, and putting it back
// ─────────────────────────────────────────────────────────────────────────────

export function EndedPanel({
  registration,
  context,
  divisions,
}: {
  registration: Registration;
  context: DeskContext;
  divisions: Division[];
}) {
  const router = useRouter();
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problems, setProblems] = React.useState<string[]>([]);
  const withdrawal = registration.withdrawal;

  const marked = context.drawnDivisions.filter((d) => d.seatWithdrawn === "desk");
  const byHand = context.drawnDivisions.filter((d) => d.seatWithdrawn === "hand");

  const reinstate = async () => {
    setBusy(true);
    setProblems([]);
    const result = await reinstateRegistrationAction(registration.id, { reason: reason.trim() });
    setBusy(false);
    if (result.ok) {
      toast.success("Reinstated");
      router.refresh();
    } else {
      setProblems(result.problems);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {registration.status === "cancelled" ? "Cancelled" : "Withdrawn"}
          {withdrawal ? ` by ${withdrawal.by}` : ""}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {withdrawal ? (
          <dl className="space-y-1 text-sm">
            <Row label="Reason" value={withdrawal.reason} />
            <Row label="Refund requested" value={formatCents(withdrawal.refundRequestedCents)} />
            <Row label="Was" value={withdrawal.previousStatus} />
            {withdrawal.exceptions?.length ? (
              <Row label="Exception" value={withdrawal.exceptions.join(" ")} />
            ) : null}
            {withdrawal.voidedCartIds?.length ? (
              <Row
                label="Voided carts"
                value={`${withdrawal.voidedCartIds.length} unpaid cart(s), which stay void`}
              />
            ) : null}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">
            {/* Possible for anything ended before this screen existed, or by a
                script. The state is honest about not knowing rather than
                inventing a reason. */}
            No record of who ended this or why — it predates the desk.
          </p>
        )}

        <p className="text-xs text-muted-foreground">
          Nothing they chose was rewritten, so reinstating brings back the same days, divisions and
          meals. A refund already requested is not reversed, and a cart voided at the time stays
          void — what is owed has to be re-issued.
        </p>

        {marked.length > 0 && (
          <div className="space-y-1 rounded-lg border p-2.5 text-xs">
            <p className="font-medium">Seats this desk marked, which reinstating lifts</p>
            {marked.map((seat) => (
              <p key={seat.id} className="text-muted-foreground">
                {divisions.find((d) => d.id === seat.id)?.name ?? seat.id}
              </p>
            ))}
          </div>
        )}
        {byHand.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {/* The half of that was right, kept visible. */}
            {byHand.map((s) => divisions.find((d) => d.id === s.id)?.name ?? s.id).join(" and ")}{" "}
            {byHand.length === 1 ? "was" : "were"} marked on Brackets rather than here, so
            reinstating leaves {byHand.length === 1 ? "it" : "them"} alone — somebody in the hall
            decided that, and it is a different fact.
          </p>
        )}

        <Field label="Why they are being reinstated">
          {(id) => (
            <Input
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Rang back — the injury has healed"
              className="h-8"
            />
          )}
        </Field>

        <Problems problems={problems} />

        <Button size="sm" onClick={reinstate} disabled={busy || !reason.trim()}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Undo2 className="size-3.5" />}
          Reinstate
        </Button>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <dt className="w-36 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{value}</dd>
    </div>
  );
}

/**
 * Cancel, or drop.
 *
 * One dialog with two answers, because they are the same act with different
 * money and an organizer should see both at once. The date proposes one; the
 * other is a click away and records why. The refund starts at what cancelling
 * would give back and can be lowered — sometimes the honest answer involves a
 * conversation, and "keep the lunch, we ordered it" is a real outcome.
 */
export function WithdrawPanel({
  registration,
  context,
  divisions,
}: {
  registration: Registration;
  context: DeskContext;
  divisions: Division[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<WithdrawalKind>(context.policy.kind);
  const [refundText, setRefundText] = React.useState(
    centsToDollars(context.policy.kind === "cancelled" ? context.proposedRefundCents : 0)
  );
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problems, setProblems] = React.useState<string[]>([]);

  const refundCents = parseDollars(refundText) ?? 0;
  const exceptional =
    kind !== context.policy.kind || (kind === "withdrawn" && refundCents > 0);

  // Named before the button is pressed, the same way `/admin/brackets` names it:
  // "records 3 walkovers" is a decision, "are you sure?" is a shrug.
  const seats = context.drawnDivisions.filter((d) => d.entrantId && !d.seatWithdrawn);
  const divisionName = (id: string) => divisions.find((d) => d.id === id)?.name ?? id;

  const chooseKind = (next: WithdrawalKind) => {
    setKind(next);
    // The refund follows the choice rather than being left at the other one's
    // figure: switching to a drop and forgetting to zero the amount is exactly
    // the mistake this would otherwise invite.
    setRefundText(centsToDollars(next === "cancelled" ? context.proposedRefundCents : 0));
  };

  const submit = async () => {
    setBusy(true);
    setProblems([]);
    const result = await withdrawRegistrationAction(registration.id, {
      kind,
      refundCents,
      reason: reason.trim(),
    });
    setBusy(false);

    if (result.ok) {
      toast.success(kind === "cancelled" ? "Cancelled" : "Withdrawn");
      setOpen(false);
      router.refresh();
    } else {
      setProblems(result.problems);
    }
  };

  return (
    <div className="rounded-lg border border-destructive/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-60 flex-1">
          <p className="text-sm font-medium">End this entry</p>
          <p className="text-xs text-muted-foreground">{context.policy.because}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <UserMinus className="size-3.5" />
          Cancel or drop
        </Button>
      </div>

      <p className="mt-2 text-xs text-muted-foreground">
        {/* second half, answered on the screen that answers it.
            The same sentence, from the other side, is on /admin/brackets. */}
        <strong className="font-medium">This is where you withdraw and reinstate somebody</strong>,
        and the brackets follow: a division already drawn has their seat marked here too, and
        reinstating lifts it.{" "}
        <Link href="/admin/brackets" className="underline underline-offset-4">
          Brackets
        </Link>{" "}
        is for the morning&apos;s no-shows — somebody who is registered, expected, and simply did
        not turn up.
      </p>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              End {`${registration.firstName} ${registration.lastName}`.trim()}&apos;s entry
            </DialogTitle>
            <DialogDescription>
              Nothing they chose is deleted. The entry stays on file as a record of what was
              cancelled, and can be reinstated.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              {(["cancelled", "withdrawn"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => chooseKind(option)}
                  aria-pressed={kind === option}
                  className={cn(
                    "w-full rounded-lg border p-2.5 text-left text-sm",
                    kind === option ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                  )}
                >
                  <span className="font-medium">{WITHDRAWAL_LABEL[option]}</span>
                  {option === context.policy.kind && (
                    <Badge variant="outline" className="ml-2 font-normal">
                      what the date says
                    </Badge>
                  )}
                </button>
              ))}
            </div>

            <Field
              label="Refund to request"
              hint={`At most ${formatCents(context.refundableCents)} — what came in on this entry's payments, less anything already refunded. An organizer sends it by hand in PayPal.`}
            >
              {(id) => (
                <div className="relative w-40">
                  <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted-foreground">
                    $
                  </span>
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={refundText}
                    onChange={(e) => setRefundText(e.target.value)}
                    className="h-8 pl-5 text-right tabular-nums"
                  />
                </div>
              )}
            </Field>

            <Field label="Reason — the changelog shows this">
              {(id) => (
                <Input
                  id={id}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Emailed to say she cannot travel"
                  className="h-8"
                />
              )}
            </Field>

            {exceptional && (
              <p className="flex gap-1.5 rounded-lg border border-warn/40 bg-warn/5 p-2.5 text-xs text-warn">
                <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                This departs from what the date proposes, and is recorded on the registration as a
                deliberate exception.
              </p>
            )}

            {seats.length > 0 && (
              <div className="space-y-1 rounded-lg border p-2.5 text-xs">
                <p className="font-medium">And the draw follows</p>
                {seats.map((seat) => (
                  <p key={seat.id} className="text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      {divisionName(seat.id)}
                    </strong>{" "}
                    — seat marked withdrawn
                    {seat.walkovers > 0
                      ? `, ${seat.walkovers} walkover${seat.walkovers === 1 ? "" : "s"} recorded`
                      : ", no unfought match to settle"}
                    {seat.pending > 0 && `, ${seat.pending} waiting on an opponent and left alone`}
                    {seat.fought > 0 && `, ${seat.fought} already fought and left standing`}.
                  </p>
                ))}
                <p className="text-muted-foreground">
                  Reinstating lifts these marks. Recorded walkovers are results and stay — undo
                  each on Matches.
                </p>
              </div>
            )}

            {context.voidableCartIds.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {context.voidableCartIds.length} unpaid cart(s) covering only this entry will be
                voided, so nothing keeps chasing them for it.
              </p>
            )}
            {context.sharedUnpaidCartIds.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {context.sharedUnpaidCartIds.length} unpaid cart(s) are shared with somebody else
                and are left alone — voiding one would cancel their entry too.
              </p>
            )}

            <Problems problems={problems} />
          </div>

          <DialogFooter>
            <DialogClose render={<Button variant="ghost" size="sm" />}>Keep the entry</DialogClose>
            <Button
              size="sm"
              variant="destructive"
              onClick={submit}
              disabled={busy || !reason.trim()}
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              {kind === "cancelled" ? "Cancel the entry" : "Drop them"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
