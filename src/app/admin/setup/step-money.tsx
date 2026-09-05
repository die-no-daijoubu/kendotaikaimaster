"use client";

import * as React from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RANK_LABEL, RANK_VALUE, type RankGrade } from "@/types";
import { isDayPrice } from "@/lib/setup/model";
import type { SetupDraft } from "@/lib/setup/model";

import { MoneyField, RepeatingList, TextField } from "./fields";

type Price = NonNullable<SetupDraft["prices"]>[number];

/** Grades a guest rule plausibly starts at. Nobody comps from 1 Dan. */
const WAIVER_GRADES: RankGrade[] = ["5-dan", "6-dan", "7-dan", "8-dan"];

/**
 * What it costs, and who does not pay.
 *
 * Money is entered in dollars and stored in integer cents — the conversion is
 * in `MoneyField`, once, because a price list wrong by a factor of a hundred is
 * the classic version of this mistake.
 */
export function MoneyStep({
  draft,
  onChange,
}: {
  draft: SetupDraft;
  onChange: (patch: Partial<SetupDraft>) => void;
}) {
  const prices = draft.prices ?? [];
  const days = draft.days ?? [];
  const waiver = draft.feeWaiver;

  /*
   * Everything that is not one day's own price. Those are edited beside the day
   * on the weekend step; showing them here as well would be two controls over
   * one number, which is how a price ends up looking as though it changed by
   * itself.
   */
  const extras = prices.filter((p) => !isDayPrice(p));

  /** By identity, because the list rendered is a filtered view of the real one. */
  const setPrice = (row: Price, patch: Partial<Price>) =>
    onChange({ prices: prices.map((p) => (p === row ? { ...p, ...patch } : p)) });

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-medium">Meals, merchandise and bundles</h3>
          <p className="text-xs text-muted-foreground">
            What the event sells alongside the days themselves. Each day&rsquo;s own price is set
            beside the day, back on <em>The weekend</em>. A line covering several days is a bundle;
            the registration form works out which is cheaper.
          </p>
        </div>
        <RepeatingList
          items={extras}
          empty="Nothing beyond the days themselves."
          addLabel="Add something to sell"
          onAdd={() =>
            onChange({
              prices: [
                ...prices,
                {
                  id: `price-${prices.length + 1}`,
                  label: "",
                  // A meal, because that is what almost every one of these is.
                  // It was `event-day`, which is the one thing this list is now
                  // *not* for — and `kind` is what the catering screens filter
                  // on, so a bento written as a day pass never reaches a sheet.
                  kind: "meal",
                  amountCents: 0,
                  dayIds: [],
                  active: true,
                  order: (prices.length + 1) * 10,
                },
              ],
            })
          }
          onRemove={(i) => {
            const row = extras[i];
            onChange({ prices: prices.filter((p) => p !== row) });
          }}
        >
          {(p) => (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="What it is"
                  value={p.label}
                  placeholder="Saturday lunch"
                  onChange={(label) => setPrice(p, { label })}
                />
                <div className="space-y-1.5">
                  <Label>What kind</Label>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    value={p.kind}
                    onChange={(e) => setPrice(p, { kind: e.target.value as Price["kind"] })}
                  >
                    <option value="meal">Meal — counted for catering</option>
                    <option value="bundle">Bundle — several days at once</option>
                    <option value="other">Something else</option>
                  </select>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <MoneyField
                  label="Price"
                  cents={p.amountCents}
                  onChange={(amountCents) => setPrice(p, { amountCents })}
                />
                <MoneyField
                  label="Youth price"
                  hint="Leave at zero if there is no youth rate."
                  cents={p.youthAmountCents ?? 0}
                  onChange={(v) => setPrice(p, { youthAmountCents: v > 0 ? v : undefined })}
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">
                  {p.kind === "bundle" ? "Days this bundle covers" : "Which day it belongs to"}
                </p>
                <div className="flex flex-wrap gap-3">
                  {days.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={(p.dayIds ?? []).includes(d.id)}
                        onCheckedChange={(v) =>
                          setPrice(p, {
                            dayIds:
                              v === true
                                ? [...(p.dayIds ?? []), d.id]
                                : (p.dayIds ?? []).filter((id) => id !== d.id),
                          })
                        }
                      />
                      {d.label || d.id}
                    </label>
                  ))}
                </div>
                {days.length === 0 && (
                  <p className="text-xs text-muted-foreground">Add days first.</p>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={p.active}
                  onCheckedChange={(v) => setPrice(p, { active: v === true })}
                />
                On sale
              </label>
            </div>
          )}
        </RepeatingList>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-medium">Guests</h3>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={!!waiver?.enabled}
            onCheckedChange={(v) =>
              onChange({
                feeWaiver: {
                  enabled: v === true,
                  includesMeals: waiver?.includesMeals ?? true,
                  minRankValue: waiver?.minRankValue ?? RANK_VALUE["7-dan"],
                  note: waiver?.note ?? "",
                },
              })
            }
          />
          High grades are guests of the tournament
        </label>

        {waiver?.enabled && (
          <div className="space-y-4 rounded-lg border bg-card p-4">
            <div className="space-y-1.5">
              <Label>From which grade</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground sm:w-56"
                value={String(waiver.minRankValue)}
                onChange={(e) =>
                  onChange({ feeWaiver: { ...waiver, minRankValue: Number(e.target.value) } })
                }
              >
                {WAIVER_GRADES.map((g) => (
                  <option key={g} value={RANK_VALUE[g]}>
                    {RANK_LABEL[g]} and above
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={waiver.includesMeals}
                onCheckedChange={(v) =>
                  onChange({ feeWaiver: { ...waiver, includesMeals: v === true } })
                }
              />
              Meals are included too
            </label>
            <TextField
              label="How to word it"
              hint="Shown to registrants who qualify, so they know why they were not charged."
              value={waiver.note}
              placeholder="7 Dan and above are guests of the tournament — entry and meals."
              onChange={(note) => onChange({ feeWaiver: { ...waiver, note } })}
            />
          </div>
        )}
      </section>
    </div>
  );
}
