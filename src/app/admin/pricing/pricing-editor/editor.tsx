"use client";

/**
 * The editor and the price list.
 *
 * Split out of `pricing-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { frozenColumn, frozenHead } from "@/components/ui/frozen-column";
import { ChipToggles, Choice, MoneyInput, Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { formatCents, formatOptions, parseOptions, type PaymentSummary } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { overpricedBundles, shortDayLabel, workedExamples } from "@/lib/pricing-examples";
import type { AgeOption, EventDay, PriceItem, Pricing, RegistrationWindow, Venue } from "@/types";
import { savePriceItemsAction, saveRegistrationWindowsAction } from "../actions";
import { FeeWaiverCard, PaymentFeeCard, WindowsCard } from "./cards";
import { KINDS, nextRowSeq, slugify, toItem, withKeys, type Row } from "./rows";

export function PricingEditor({
  pricing,
  settings,
  payments,
}: {
  pricing: Pricing;
  /** Every payment taken this year, so the rate has something to bite on. */
  payments: PaymentSummary[];
  settings: {
    days: EventDay[];
    venues: Venue[];
    ageOptions: AgeOption[];
    registrationWindows: RegistrationWindow[];
  };
}) {
  const dayOptions = settings.days.map((d) => ({
    value: d.id,
    label: shortDayLabel(d, d.id),
  }));

  const venueOptions = [
    { value: "", label: "At the day's venue" },
    ...settings.venues.map((v) => ({ value: v.id, label: v.name })),
  ];

  // Memoised because `withKeys` mints a fresh key per call: rebuilding it on
  // every render would give `useDraft` a different "initial" every time.
  const initialRows = React.useMemo(
    () => withKeys([...pricing.items].sort((a, b) => a.order - b.order)),
    [pricing.items]
  );

  const items = useDraft<Row[]>(
    initialRows,
    (rows) => savePriceItemsAction(rows.map(toItem)),
    { successMessage: "Price list saved" }
  );

  const windows = useDraft<RegistrationWindow[]>(
    settings.registrationWindows,
    (value) => saveRegistrationWindowsAction(value),
    { successMessage: "Registration windows saved" }
  );

  // What the examples are priced against: the draft, not the saved document.
  const draftPricing: Pricing = { ...pricing, items: items.value };
  const examples = workedExamples({
    pricing: draftPricing,
    windows: windows.value,
    days: settings.days,
    ageOptions: settings.ageOptions,
  });
  const overpriced = overpricedBundles(draftPricing);

  return (
    <div className="space-y-6">
      <PriceListCard
        draft={items}
        dayOptions={dayOptions}
        venueOptions={venueOptions}
        overpriced={overpriced}
      />
      <WorkedExamplesCard examples={examples} dirty={items.dirty || windows.dirty} />
      <PaymentFeeCard rate={pricing.paymentFeeEstimate} payments={payments} />
      <WindowsCard draft={windows} dayOptions={dayOptions} />
      <FeeWaiverCard waiver={pricing.feeWaiver} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The price list
// ─────────────────────────────────────────────────────────────────────────────

function PriceListCard({
  draft,
  dayOptions,
  venueOptions,
  overpriced,
}: {
  draft: ReturnType<typeof useDraft<Row[]>>;
  dayOptions: { value: string; label: string }[];
  venueOptions: { value: string; label: string }[];
  overpriced: ReturnType<typeof overpricedBundles>;
}) {
  /**
   * "The default for Saturday" / "One of 2 for Saturday", or nothing at all.
   *
   * Computed off the *draft*, like the worked examples, so the consequence of
   * moving a row is visible before it is saved.
   */
  const dayDefaultNote = (row: (typeof draft.value)[number]) => {
    if (row.kind !== "event-day" || !row.active) return null;
    const notes = row.dayIds.flatMap((dayId) => {
      const siblings = draft.value.filter(
        (i) => i.active && i.kind === "event-day" && i.dayIds.includes(dayId)
      );
      if (siblings.length < 2) return [];
      const label = dayOptions.find((d) => d.value === dayId)?.label ?? dayId;
      const isDefault = siblings[0]._key === row._key;
      return [
        isDefault
          ? `Default for ${label} \u2014 chosen when nobody picks`
          : `One of ${siblings.length} for ${label}`,
      ];
    });
    if (!notes.length) return null;
    return <p className="mt-1.5 text-xs text-muted-foreground">{notes.join(" \u00b7 ")}</p>;
  };

  const update = (key: string, patch: Partial<PriceItem>) =>
    draft.set((rows) => rows.map((r) => (r._key === key ? { ...r, ...patch } : r)));

  /**
   * A meal's `venueId` naming a venue that no longer exists — found live in
   * 2026 for `meal-fri-dinner` and `meal-sat-dinner` — used to render as
   * "At the day's venue", the same as no venue at all: `SelectValue` falls
   * back to the placeholder for a value none of `venueOptions` matches, which
   * hid the dangling id instead of showing it. Naming it here, rather than
   * silently defaulting, is what makes it something to fix rather than
   * something invisible.
   */
  const venueOptionsFor = (row: (typeof draft.value)[number]) => {
    if (!row.venueId || venueOptions.some((o) => o.value === row.venueId)) return venueOptions;
    return [...venueOptions, { value: row.venueId, label: `${row.venueId} — venue not found` }];
  };

  const addItem = () => {
    const order = Math.max(0, ...draft.value.map((r) => r.order)) + 10;
    draft.set((rows) => [
      ...rows,
      {
        _key: `r${nextRowSeq()}`,
        id: "",
        label: "",
        kind: "meal",
        amountCents: 0,
        dayIds: [],
        active: true,
        order,
      },
    ]);
  };

  /**
   * A new row's id tracks its name until the row is first saved, then never
   * again. Ids are what a registrant's stored meal choice points at, so
   * renaming "Saturday lunch" later must not orphan forty lunch orders.
   */
  const rename = (row: Row, label: string) => {
    const isNew = !row.id || row.id === slugify(row.label);
    update(row._key, { label, ...(isNew ? { id: slugify(label) } : {}) });
  };

  return (
    <div className="space-y-3">
    <Card>
      <CardHeader>
        <CardTitle>Price list</CardTitle>
        <CardDescription>
          Every item a registrant can buy. Options are a comma-separated list — “Chicken, Beef,
          Salmon” — and are what the caterer is counting.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {overpriced.length > 0 && (
          <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
            <div className="space-y-1">
              {overpriced.map((b) => (
                <p key={`${b.label}-${b.youth}`}>
                  The {b.youth ? "youth " : ""}
                  <strong>{b.label}</strong> bundle is {formatCents(b.bundleCents)} but its parts
                  come to {formatCents(b.partsCents)}. Nobody is overcharged — the checkout takes
                  whichever is cheaper — but the list says something it does not mean.
                </p>
              ))}
            </div>
          </div>
        )}

        {/* No wrapper: `Table` already puts itself in an `overflow-x-auto`
            box, and a second one around it only nests a scrollbar inside a
            scrollbar. */}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={cn("min-w-52", frozenHead)}>Item</TableHead>
              {/* `min-w-`, not `w-`, like every other column here. A plain
                  width is a suggestion a table drops the moment it runs out
                  of room, and this was the only column not pinned. */}
              <TableHead className="min-w-28">Adult</TableHead>
              <TableHead className="w-40">Youth</TableHead>
              <TableHead className="min-w-40">Days</TableHead>
              <TableHead className="min-w-52">Options</TableHead>
              <TableHead className="w-24 text-right">On sale</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {draft.value.map((row) => (
              <TableRow key={row._key} className={row.active ? "" : "opacity-60"}>
                <TableCell className={cn("align-top", frozenColumn)}>
                  <div className="space-y-1.5">
                    <Input
                      aria-label="Item name"
                      value={row.label}
                      placeholder="Item name"
                      onChange={(e) => rename(row, e.target.value)}
                      className="h-8"
                    />
                    <Choice
                      value={row.kind}
                      options={KINDS}
                      onChange={(kind) => update(row._key, { kind })}
                      triggerClassName="h-7 text-xs"
                    />
                    {/*
                      Meals only. A dinner is often not at the hall —
                      competed at Northgate and ate elsewhere — and "Saturday
                      dinner" on a receipt with no address is a hundred people
                      asking one organizer the same question. Blank means the
                      venue of the day it belongs to, which is right for
                      every lunch, so this stays out of the way until it is
                      needed.
                    */}
                    {row.kind === "meal" && (
                      <div className="flex items-center gap-1.5">
                        {venueOptions.length > 0 && (
                          <Choice
                            value={row.venueId ?? ""}
                            options={venueOptionsFor(row)}
                            onChange={(venueId) =>
                              update(row._key, {
                                venueId: venueId === "" ? undefined : venueId,
                              })
                            }
                            triggerClassName="h-7 text-xs"
                            className="flex-1"
                          />
                        )}
                        <Input
                          aria-label={`${row.label || "Item"} served at`}
                          type="time"
                          value={row.servedAt ?? ""}
                          onChange={(e) =>
                            update(row._key, { servedAt: e.target.value || undefined })
                          }
                          // Wide enough for a meridiem — see `format-panel.tsx`.
                          className="h-7 w-32 text-xs"
                        />
                      </div>
                    )}
                  </div>
                </TableCell>

                <TableCell className="align-top">
                  <MoneyInput
                    // Keyed on the epoch so Discard clears the half-typed
                    // text as well as restoring the price behind it.
                    key={`adult-${row._key}-${draft.epoch}`}
                    aria-label={`${row.label || "Item"} adult price`}
                    cents={row.amountCents}
                    onChange={(cents) => update(row._key, { amountCents: cents ?? 0 })}
                  />
                </TableCell>

                <TableCell className="align-top">
                  <div className="flex items-center gap-1.5">
                    <MoneyInput
                      key={`youth-${row._key}-${draft.epoch}`}
                      aria-label={`${row.label || "Item"} youth price`}
                      cents={row.youthAmountCents}
                      allowEmpty
                      placeholder="none"
                      onChange={(cents) =>
                        update(row._key, {
                          youthAmountCents: cents,
                          // A youth price with no cutoff can never be
                          // reached, so default the cutoff the moment one is
                          // typed rather than failing validation later.
                          youthMaxAge: cents == null ? undefined : (row.youthMaxAge ?? 15),
                        })
                      }
                      className="w-24"
                    />
                    {row.youthAmountCents != null && (
                      <div className="flex items-center gap-1">
                        <span className="text-xs text-muted-foreground">≤</span>
                        <Input
                          aria-label={`${row.label || "Item"} youth age cutoff`}
                          inputMode="numeric"
                          value={row.youthMaxAge ?? ""}
                          onChange={(e) => {
                            const n = Number(e.target.value.replace(/\D/g, ""));
                            update(row._key, { youthMaxAge: n > 0 ? n : undefined });
                          }}
                          className="h-8 w-12 px-1 text-center tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                </TableCell>

                <TableCell className="align-top">
                  <ChipToggles
                    options={dayOptions}
                    selected={row.dayIds}
                    onChange={(dayIds) => update(row._key, { dayIds })}
                  />
                  {/*
                    Which of a day's items is the one somebody gets if they
                    say nothing. It became load-bearing with a day
                    may now sell a full day and an afternoon, and the default
                    is the lowest `order` — which is this list's own top-to-
                    bottom order. Saying so on the screen is the difference
                    between a rule and a coincidence, because dragging the
                    afternoon above the full day would change what every
                    registration with no explicit choice re-prices as.
                  */}
                  {dayDefaultNote(row)}
                </TableCell>

                <TableCell className="align-top">
                  <OptionsInput
                    key={`${row._key}-${draft.epoch}`}
                    value={row.options}
                    onChange={(options) =>
                      update(row._key, { options: options.length ? options : undefined })
                    }
                  />
                </TableCell>

                <TableCell className="align-top">
                  <div className="flex items-center justify-end gap-1">
                    <Switch
                      aria-label={`${row.label || "Item"} on sale`}
                      checked={row.active}
                      onCheckedChange={(active) => update(row._key, { active })}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${row.label || "item"}`}
                      onClick={() =>
                        draft.set((rows) => rows.filter((r) => r._key !== row._key))
                      }
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <div className="flex items-center justify-between gap-3">
          <Button variant="outline" size="sm" onClick={addItem}>
            <Plus className="size-3.5" />
            Add item
          </Button>
          <p className="text-xs text-muted-foreground">
            Switching an item off keeps its record and its history — it just stops being sold.
            Removing it is for things that never existed.
          </p>
        </div>

      </CardContent>
    </Card>

    {/* Outside the Card: `Card` sets `overflow-hidden`, which stops sticky
        positioning working on anything inside it. */}
    <Problems problems={draft.problems} />
    <SaveBar draft={draft} label="Save prices" sticky />
    </div>
  );
}

/**
 * The comma-separated options box.
 *
 * Keeps its own text because the round trip through `parseOptions` is lossy
 * while you are mid-word: "Chicken, " formats back to "Chicken", and a
 * controlled input would eat the comma the instant it was typed.
 */
function OptionsInput({
  value,
  onChange,
}: {
  value: PriceItem["options"];
  onChange: (options: NonNullable<PriceItem["options"]>) => void;
}) {
  const [text, setText] = React.useState(() => formatOptions(value));
  const existing = React.useRef(value ?? []);

  return (
    <Input
      aria-label="Options"
      value={text}
      placeholder="Chicken, Beef, Salmon"
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseOptions(e.target.value, existing.current));
      }}
      className="h-8"
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Worked examples
// ─────────────────────────────────────────────────────────────────────────────

function WorkedExamplesCard({
  examples,
  dirty,
}: {
  examples: ReturnType<typeof workedExamples>;
  dirty: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Worked examples
          {dirty && (
            <Badge variant="outline" className="font-normal">
              showing unsaved prices
            </Badge>
          )}
        </CardTitle>
        <CardDescription>
          Computed by the same function the checkout uses, from the table above as it stands right
          now. These are what people will actually be charged.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {examples.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing to price yet — add an event day and a registration window.
          </p>
        )}
        {examples.map((e) => (
          <div
            key={e.id}
            className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-border/60 pb-3 last:border-0 last:pb-0"
          >
            <div>
              <p className="text-sm font-medium">{e.who}</p>
              <p className="text-xs text-muted-foreground">{e.note}</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold tabular-nums">
                {formatCents(e.priced.subtotalCents)}
              </p>
              <p className="text-xs text-muted-foreground">
                {e.priced.lineItems.map((l) => l.label).join(" + ") || "nothing"}
              </p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// What the processor keeps
// ─────────────────────────────────────────────────────────────────────────────
