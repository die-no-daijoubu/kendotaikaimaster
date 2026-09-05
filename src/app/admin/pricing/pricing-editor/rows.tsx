"use client";

/**
 * A price row, and turning one into a stored item.
 *
 * Split out of `pricing-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { LABELS } from "@/lib/branding";
import type { PriceItem, PriceItemKind } from "@/types";

/**
 * The Prices screen.
 *
 * Both editors live under one component so the worked examples can price the
 * *unsaved* draft of both — change the Sunday rate and the totals underneath
 * move before anything is written. That is the whole argument for the examples
 * existing: a number in a table is an opinion, a total is a fact.
 */

export const KINDS: { value: PriceItemKind; label: string }[] = [
  { value: "event-day", label: "Event day" },
  { value: "bundle", label: "Bundle" },
  { value: "meal", label: "Meal" },
  { value: "shinsa", label: `${LABELS.Shinsa} fee` },
  { value: "other", label: "Other" },
];

/** Client-side row identity, so a row survives its id changing as it is named. */
export type Row = PriceItem & { _key: string };

let seq = 0;

/**
 * A key for a row that has not been saved yet.
 *
 * A function rather than an exported `let`: the counter used to be mutated
 * across module boundaries, which a bundler is entitled to refuse, and did once
 * this file was split from the editor that increments it.
 */
export function nextRowSeq(): number {
  return (seq += 1);
}
export const withKeys = (items: PriceItem[]): Row[] =>
  items.map((item) => ({ ...item, _key: `r${nextRowSeq()}` }));

/**
 * A row back to a price item.
 *
 * Rebuilt field by field rather than by spreading and dropping `_key`, because
 * the optional fields have to be *absent* and not `undefined` — Firestore
 * rejects undefined at any depth, and "no youth rate" and "youth rate not set"
 * must not be two different things in the stored document.
 */
export const toItem = (row: Row): PriceItem => ({
  id: row.id,
  label: row.label.trim(),
  kind: row.kind,
  amountCents: row.amountCents,
  dayIds: row.dayIds,
  active: row.active,
  order: row.order,
  ...(row.options?.length ? { options: row.options } : {}),
  ...(row.venueId ? { venueId: row.venueId } : {}),
  ...(row.servedAt ? { servedAt: row.servedAt } : {}),
  ...(row.youthAmountCents != null ? { youthAmountCents: row.youthAmountCents } : {}),
  ...(row.youthMaxAge != null ? { youthMaxAge: row.youthMaxAge } : {}),
});

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
