"use client";

import * as React from "react";

import { Combobox } from "@/components/ui/combobox";
import { Field } from "@/components/admin/editor";
import { RANK_OPTIONS, rankFromOptionId, rankOptionFor, type RankOption } from "@/lib/ranks";
import type { Rank } from "@/types";

/**
 * The one way a person's rank is entered, anywhere in the app.
 *
 * One control rather than a grade dropdown beside a title dropdown, because
 * shogo is not independent of grade — see the note in `lib/ranks.ts`. Two
 * dropdowns accept "Hanshi 3 Dan"; this cannot express it.
 *
 * Registration, shinpan and the officials list all use this, so a competitor,
 * a referee and a guest sensei are described by the same vocabulary and the
 * printed program cannot disagree with the entry form.
 */
export function RankSelect({
  value,
  onChange,
  label,
  hint,
  id,
  className,
  ariaLabel = "Rank",
}: {
  value: Rank | undefined;
  onChange: (rank: Rank) => void;
  /** Renders a labelled field. Omit inside a compact row. */
  label?: string;
  hint?: string;
  id?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const selected = rankOptionFor(value);
  /**
   * A grade the list does not offer — `below-1-kyu`, carried by 25 imported
   * registrations — is added to the options *for this field only*. Without it
   * the picker would display the nearest match and saving would silently
   * rewrite somebody's grade.
   */
  const options = RANK_OPTIONS.some((o) => o.id === selected.id)
    ? RANK_OPTIONS
    : [selected, ...RANK_OPTIONS];

  const control = (fieldId?: string) => (
    <Combobox<RankOption>
      id={fieldId ?? id}
      aria-label={ariaLabel}
      value={selected}
      // Clearing the input rather than picking something leaves the previous
      // rank in place. There is no "unset" rank — "no rank" is a rank, and it
      // is the first entry in the list.
      onValueChange={(option) => onChange(rankFromOptionId((option ?? selected).id))}
      items={options}
      itemToStringLabel={(option) => option.label}
      placeholder="Search ranks…"
      emptyMessage="No rank matches"
      className={className}
    />
  );

  if (!label) return control();
  return (
    <Field label={label} hint={hint}>
      {(fieldId) => control(fieldId)}
    </Field>
  );
}
