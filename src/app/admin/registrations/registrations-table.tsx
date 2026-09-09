"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Download, Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { dayOf, formatShort } from "@/lib/dates";
import { formatCents, takings } from "@/lib/pricing";
import { TOURNAMENT_TIME_ZONE } from "@/lib/schedule";
import {
  REGISTRATION_SORTS,
  filterRegistrationRows,
  type SortOrder,
  type StatusFilter,
} from "@/lib/registrations-filter";
import { frozenColumn, frozenHead } from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";
import type { IsoTimestamp, PaymentFeeRate, RegistrationStatus } from "@/types";

/**
 * Every entrant, in one filterable table.
 *
 * The rows arrive already flattened — labels resolved, money summed. The
 * browser's job here is to filter and sort, not to re-derive what a division is
 * called or what somebody owes, because a second implementation of that is a
 * second thing that can disagree with the registration itself.
 *
 * Filtering is client-side over the whole year. At ~250 rows that is instant
 * and the alternative — a round trip per keystroke — would be slower, more
 * code, and would need composite indexes for every combination of filters.
 *
 * The default order is newest submission first, not alphabetical. What an
 * organizer opens this screen to see while registration is open is what has
 * come in since it was last looked at. A name is found through the search box,
 * which is one keystroke away and does not need the table sorted to work.
 * Alphabetical is still here as one of the other orders, because a roster read
 * against a paper list wants it.
 */

export interface RegistrationRow {
  id: string;
  name: string;
  /** Carried separately from `name` only so "Surname A–Z" can order by it. */
  lastName: string;
  email: string;
  dojoId: string;
  dojoLabel: string;
  rank: string;
  age: string;
  dayIds: string[];
  dayLabel: string;
  divisionIds: string[];
  divisionLabel: string;
  lookingForTeam: boolean;
  status: RegistrationStatus;
  paid: boolean;
  owedCents: number;
  subtotalCents: number;
  feeWaived: boolean;
  isMinor: boolean;
  flagCount: number;
  waiverOutstanding: boolean;
  /**
   * The registration's `createdAt` — see `SortableRegistrationRow` for why it
   * is that and not `updatedAt`.
   */
  createdAt: IsoTimestamp;
  /** The cart that paid for this entry, so a shared family cart is not double-counted. */
  cartId: string;
  /** Present only when `paid` — what that cart actually charged and kept. */
  payment?: { amountCents: number; feeCents?: number; feeEstimated?: boolean };
}

export interface TableFilters {
  dojos: { id: string; label: string }[];
  divisions: { id: string; label: string }[];
  days: { id: string; label: string }[];
}

export function RegistrationsTable({
  rows,
  filters,
  paymentFeeRate,
  initialDojo = "",
}: {
  rows: RegistrationRow[];
  filters: TableFilters;
  paymentFeeRate?: PaymentFeeRate;
  /** Arrives from `?dojo=` — how the dojo export's per-dojo link lands here pre-filtered. */
  initialDojo?: string;
}) {
  const [search, setSearch] = React.useState("");
  const [status, setStatus] = React.useState<StatusFilter>("all");
  const [dojo, setDojo] = React.useState(initialDojo);
  const [division, setDivision] = React.useState("");
  const [day, setDay] = React.useState("");
  const [sort, setSort] = React.useState<SortOrder>("newest");

  const visible = React.useMemo(
    () =>
      // `filterRegistrationRows` already returns a new array, so sorting it in
      // place cannot reorder the `rows` prop underneath the server's render.
      filterRegistrationRows(rows, { search, status, dojo, division, day }).sort(
        REGISTRATION_SORTS[sort]
      ),
    [rows, search, status, dojo, division, day, sort]
  );

  const owed = visible.reduce((sum, r) => sum + r.owedCents, 0);

  /**
   * Gross and net over whatever is currently filtered, through `takings()` —
   * never a percentage applied to a summed subtotal, which disagrees with the
   * cart-by-cart rounding PayPal actually does. Carts are deduplicated first: a
   * family cart with two entrants in the visible set must contribute its fee
   * once, not once per row.
   */
  const collectedTakings = React.useMemo(() => {
    const paidCarts = new Map<string, { amountCents: number; feeCents?: number; feeEstimated?: boolean }>();
    for (const row of visible) {
      if (row.paid && row.payment) paidCarts.set(row.cartId, row.payment);
    }
    return takings([...paidCarts.values()], paymentFeeRate);
  }, [visible, paymentFeeRate]);

  const filtering = Boolean(search || dojo || division || day || status !== "all");

  const clear = () => {
    setSearch("");
    setStatus("all");
    setDojo("");
    setDivision("");
    setDay("");
  };

  /**
   * The export gets exactly what the screen is showing — same params, same
   * `matchesRegistrationFilter` on the other end — never a second "export
   * everything" path that quietly disagrees with the filters on screen.
   */
  const exportHref = React.useMemo(() => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (status !== "all") params.set("status", status);
    if (dojo) params.set("dojo", dojo);
    if (division) params.set("division", division);
    if (day) params.set("day", day);
    const qs = params.toString();
    return `/admin/registrations/export${qs ? `?${qs}` : ""}`;
  }, [search, status, dojo, division, day]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, email, dojo or division"
            className="h-8 pl-8"
          />
        </div>

        <Picker
          value={status}
          onChange={(v) => setStatus(v as StatusFilter)}
          options={[
            { value: "all", label: "Everyone" },
            { value: "confirmed", label: "Confirmed" },
            { value: "awaiting-payment", label: "Awaiting payment" },
            { value: "owing", label: "Money outstanding" },
            { value: "unsigned", label: "Waiver unsigned" },
            { value: "flagged", label: "Flagged by a dojo" },
            { value: "inactive", label: "Cancelled or withdrawn" },
          ]}
        />
        <Picker
          value={dojo}
          onChange={setDojo}
          options={[{ value: "", label: "All dojos" }, ...filters.dojos.map(toOption)]}
        />
        <Picker
          value={division}
          onChange={setDivision}
          options={[{ value: "", label: "All divisions" }, ...filters.divisions.map(toOption)]}
        />
        <Picker
          value={day}
          onChange={setDay}
          options={[{ value: "", label: "All days" }, ...filters.days.map(toOption)]}
        />

        {/* Sort, not a filter — so it is deliberately outside `clear()`. An
            organizer who has chosen surname order is stating how they read the
            table, and clearing a dojo filter is not them changing their mind
            about that. */}
        <Picker
          value={sort}
          onChange={(v) => setSort(v as SortOrder)}
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "name", label: "Surname A–Z" },
          ]}
        />

        {filtering && (
          <button
            type="button"
            onClick={clear}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            <X className="size-3" />
            Clear
          </button>
        )}

        <a
          href={exportHref}
          title={
            filtering
              ? `Downloads only the ${visible.length} rows currently shown, not the whole year.`
              : `Nothing is filtered right now, so this downloads all ${rows.length} registrations for the year.`
          }
          className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted"
        >
          <Download className="size-3" />
          {filtering ? `Export CSV (${visible.length} filtered)` : `Export CSV (all ${rows.length})`}
        </a>
      </div>

      <p className="text-xs text-muted-foreground">
        {/* Net first, gross in the bracket — the same way round as the
            Collected card above it, and for the same reason: the money the
            tournament has is the number to lead with. Two lines on one screen
            emphasising different figures is how somebody budgets off the
            wrong one. */}
        {visible.length} of {rows.length} shown · {formatCents(collectedTakings.netCents)}{" "}
        collected
        {collectedTakings.feeCents > 0 && (
          <>
            {" "}
            ({formatCents(collectedTakings.grossCents)} charged before fees
            {collectedTakings.estimated ? ", estimated" : ""})
          </>
        )}
        {owed > 0 && (
          <span className="text-destructive"> · {formatCents(owed)} outstanding</span>
        )}
      </p>

      {visible.length === 0 ? (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          {rows.length === 0
            ? "Nobody has registered yet."
            : "Nobody matches those filters."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <Th className={frozenHead}>Name</Th>
                <Th>Dojo</Th>
                <Th>Rank</Th>
                <Th>Days</Th>
                <Th>Divisions</Th>
                <Th className="text-right">Total</Th>
                <Th>Registered</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {visible.map((row) => (
                <tr key={row.id} className="hover:bg-muted/30">
                  <td className={cn("px-3 py-2", frozenColumn)}>
                    {/* The organizer's desk, not `/register/manage/{id}`. That
                        is the registrant's own form and it refuses once every
                        registration window has closed — which is when almost
                        every change arrives. See */}
                    <Link
                      href={`/admin/registrations/${row.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {row.name}
                    </Link>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span className="truncate">{row.email}</span>
                      {row.isMinor && <span>· under 18</span>}
                      {row.flagCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-destructive">
                          <AlertTriangle className="size-3" />
                          {row.flagCount}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2">{row.dojoLabel}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{row.rank}</td>
                  <td className="px-3 py-2 text-xs">{row.dayLabel || "—"}</td>
                  <td className="px-3 py-2 text-xs">
                    {row.divisionLabel || <span className="text-muted-foreground">—</span>}
                    {row.lookingForTeam && (
                      <span className="block text-muted-foreground">looking for a team</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                    {formatCents(row.subtotalCents)}
                    {row.feeWaived && (
                      <span className="block text-xs text-muted-foreground">waived</span>
                    )}
                  </td>
                  {/* The column the default order is by. Without it, "newest
                      first" is an order nobody on the screen can see, which
                      reads as no order at all. The day in the hall's zone, not
                      the stored UTC one — see `dayOf` — with the exact stamp on
                      `title` for anyone who needs the minute. The deployment's
                      zone rather than the reader's, so the server's render and
                      the browser's are the same string. */}
                  <td
                    className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground"
                    title={row.createdAt}
                  >
                    {formatShort(dayOf(row.createdAt, TOURNAMENT_TIME_ZONE))}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge row={row} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const toOption = (o: { id: string; label: string }) => ({ value: o.id, label: o.label });

function Th({ children, className }: { children: React.ReactNode; className?: string }) {
  return <th className={cn("px-3 py-2 text-left font-medium", className)}>{children}</th>;
}

/**
 * A plain `<select>`, not the Base UI one.
 *
 * These are filters over a table, not form fields: a native control is
 * keyboard-searchable, needs no portal, and behaves correctly inside a
 * horizontally scrolling toolbar on a phone.
 */
function Picker({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 rounded-md border border-input bg-background px-2 text-xs focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function StatusBadge({ row }: { row: RegistrationRow }) {
  if (row.status === "cancelled" || row.status === "withdrawn") {
    return <Pill className="bg-muted text-muted-foreground">{row.status}</Pill>;
  }
  /*
    Ahead of the money, and it is the one ordering decision in this badge worth
    arguing about. An entry that is paid for and unsigned still cannot take the
    floor, so on the morning of the event the signature is the more urgent of
    the two — and the person reading this column is deciding who to chase.
  */
  if (row.waiverOutstanding) {
    return <Pill className="bg-warn text-warn-foreground">Waiver unsigned</Pill>;
  }
  if (row.owedCents > 0) {
    return (
      <Pill className="bg-destructive/10 text-destructive">
        {formatCents(row.owedCents)} due
      </Pill>
    );
  }
  if (row.status === "confirmed") {
    return <Pill className="bg-primary/10 text-primary">Confirmed</Pill>;
  }
  return <Pill className="bg-accent/20">Awaiting payment</Pill>;
}

function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs whitespace-nowrap", className)}>
      {children}
    </span>
  );
}
