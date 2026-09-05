"use client";

/**
 * The heading, the status badge and the history of what the desk has done.
 *
 * Split out of `desk.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import Link from "next/link";
import { ClipboardList, DoorOpen, Gavel, HandHeart, Swords } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { CheckInHistoryRow } from "@/lib/check-in-admin";
import { formatCents } from "@/lib/pricing";
import type { DeskContext } from "@/lib/registration-desk";
import { rankLabel } from "@/lib/shinpan";
import { cn } from "@/lib/utils";
import type { Registration } from "@/types";

// ─────────────────────────────────────────────────────────────────────────────
// Header and money
// ─────────────────────────────────────────────────────────────────────────────

export function Header({
  registration,
  context,
  originalWindowLabel,
}: {
  registration: Registration;
  context: DeskContext;
  originalWindowLabel: string;
}) {
  return (
    <header className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {`${registration.firstName} ${registration.lastName}`.trim() || "(no name)"}
        </h1>
        <span className="text-sm text-muted-foreground">
          {rankLabel(registration.rank)} · {registration.dojoNameRaw ?? registration.dojoId}
        </span>
        <StatusBadge registration={registration} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Entry costs" value={formatCents(registration.subtotalCents)} hint={registration.feeWaived ? "fees waived" : `priced at ${originalWindowLabel.toLowerCase()}`} />
        <Figure
          label="Outstanding"
          value={formatCents(context.owedCents)}
          tone={context.owedCents > 0 ? "warn" : undefined}
          hint={context.owedCents > 0 ? "unpaid carts and top-ups" : "nothing owed"}
        />
        <Figure
          label="Refundable"
          value={formatCents(context.refundableCents)}
          hint="what came in, less refunds already asked for"
        />
        <Figure
          label="Carts"
          value={String(context.carts.length)}
          hint={context.carts.length === 1 ? "one payment" : "original plus top-ups"}
        />
      </div>
    </header>
  );
}

/**
 * `getCheckInHistoryView` has existed as long as the door has,
 * admin-guarded and correct, and nothing on this screen called it — "she says
 * she checked in on Saturday" had no answer an organizer could reach. Read-only,
 * same as the audit link beside it: neither can undo a tick, which stays a
 * door action.
 */
export function HistoryPanel({
  registrationId,
  checkIns,
  mayReadChangelog,
}: {
  registrationId: string;
  checkIns: CheckInHistoryRow[];
  /**
   * The changelog is admin-only, as this desk is. So the link is conditional
   * rather than left to refuse: an admin edits registrations here every day,
   * and a permanent link to a page they may never open reads as a fault in the
   * app rather than as a rule. The door history below it is unaffected — it is
   * on this page.
   */
  mayReadChangelog: boolean;
}) {
  return (
    <div className="space-y-2">
      {mayReadChangelog && (
        <Link
          href={`/admin/changelog?target=registrations/${registrationId}`}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
        >
          <ClipboardList className="size-3.5" />
          Full changelog for this person
        </Link>
      )}

      {checkIns.length > 0 && (
        <div className="rounded-lg border p-3">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <DoorOpen className="size-3.5" />
            At the door
          </p>
          <ul className="mt-2 space-y-1.5 text-xs">
            {checkIns.map((c, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-1.5">
                <span className={cn("font-medium", c.record.action === "undo" && "line-through")}>
                  {c.checkpointLabel}
                </span>
                {c.record.action === "undo" && (
                  <span className="text-muted-foreground">— undone</span>
                )}
                <span className="text-muted-foreground">
                  · {c.record.by} · {c.record.at.slice(0, 16).replace("T", " ")}
                </span>
                {c.handoutLabels.length > 0 && (
                  <span className="text-muted-foreground">
                    · {c.handoutLabels.map((h) => (h.quantity > 1 ? `${h.label} ×${h.quantity}` : h.label)).join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Figure({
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
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-xl font-semibold tabular-nums",
          tone === "warn" && "text-destructive"
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function StatusBadge({ registration }: { registration: Registration }) {
  const participation = registration.participation ?? "competing";

  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={registration.status === "confirmed" ? "default" : "outline"}>
        {registration.status}
      </Badge>
      {participation === "shinpan-only" && (
        <Badge variant="outline" className="gap-1">
          <Gavel className="size-3" />
          shinpan only
        </Badge>
      )}
      {participation === "volunteer-only" && (
        <Badge variant="outline" className="gap-1">
          <HandHeart className="size-3" />
          volunteer only
        </Badge>
      )}
      {participation === "competing" && registration.individualDivisionId && (
        <Badge variant="outline" className="gap-1">
          <Swords className="size-3" />
          competing
        </Badge>
      )}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The money, cart by cart
// ─────────────────────────────────────────────────────────────────────────────
