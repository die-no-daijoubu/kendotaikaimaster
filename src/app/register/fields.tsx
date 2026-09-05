"use client";

import * as React from "react";

import { AddressField } from "@/components/address-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { AddressCandidate } from "@/lib/geocode";
import { RANK_OPTIONS, rankFromOptionId, rankOptionFor, type RankOption } from "@/lib/ranks";
import { cn } from "@/lib/utils";
import type { Rank } from "@/types";

/**
 * Form controls for the public registration form.
 *
 * Separate from the admin editor's controls rather than shared, because the two
 * are answering different needs and the shared version would end up serving
 * neither. The admin screens pack forty editable fields onto one page and use
 * 32px rows to do it; this form is filled in once, on a phone, by somebody who
 * has never seen it before, so the targets are full-size and every label is
 * visible rather than inferred from placement.
 */

export function TextField({
  label,
  value,
  onChange,
  hint,
  placeholder,
  type = "text",
  autoComplete,
  required,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  type?: "text" | "email" | "tel" | "date";
  autoComplete?: string;
  required?: boolean;
  className?: string;
}) {
  const id = React.useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-sm">
        {label}
        {required && <span className="text-muted-foreground"> *</span>}
      </Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        className="h-10"
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  hint,
  placeholder,
  rows = 3,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  rows?: number;
  className?: string;
}) {
  const id = React.useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-sm">
        {label}
      </Label>
      <Textarea
        id={id}
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * A dropdown.
 *
 * `SelectValue` renders the raw stored value on its own, so the label lookup is
 * explicit — otherwise a rank field reads "4-dan" instead of "4 Dan".
 */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
  placeholder = "Choose…",
  required,
  className,
}: {
  label: string;
  value: T | "";
  options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  hint?: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
}) {
  const id = React.useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-sm">
        {label}
        {required && <span className="text-muted-foreground"> *</span>}
      </Label>
      <Select
        value={value === "" ? null : value}
        onValueChange={(next) => next != null && onChange(next as T)}
      >
        <SelectTrigger id={id} className="h-10 w-full">
          <SelectValue placeholder={placeholder}>
            {(current) => options.find((o) => o.value === current)?.label ?? placeholder}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * A dropdown you can type into, for a list too long to scroll.
 *
 * The dojo picker is thirty-odd entries plus "Other", and finding your own in
 * it means reading past every club whose name starts the same way. Typing a
 * few letters of the middle of it is the whole point, and it is the same
 * `Combobox` the rank field uses so the two read as one kind of control.
 *
 * Filtering is Base UI's own, over `label`: there is no server round trip and
 * nothing is fetched, so this stays usable on a phone with one bar.
 */
export function SearchSelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
  placeholder = "Choose…",
  emptyMessage = "Nothing matches",
  required,
  className,
}: {
  label: string;
  value: T | "";
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  hint?: string;
  placeholder?: string;
  emptyMessage?: string;
  required?: boolean;
  className?: string;
}) {
  const id = React.useId();
  const selected = options.find((o) => o.value === value) ?? null;

  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-sm">
        {label}
        {required && <span className="text-muted-foreground"> *</span>}
      </Label>
      <Combobox<{ value: T; label: string }>
        id={id}
        aria-label={label}
        value={selected}
        onValueChange={(option) => option && onChange(option.value)}
        items={[...options]}
        itemToStringLabel={(option) => option.label}
        placeholder={placeholder}
        emptyMessage={emptyMessage}
        className="h-10"
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * Street address, with real addresses suggested as you type.
 *
 * Typing always wins — see `AddressField`. A competitor on a rural route or a
 * new-build the geocoder has never heard of must be able to register, so the
 * suggestions fill the fields below when one is chosen and are otherwise
 * ignored entirely.
 */
export function AddressLookupField({
  label,
  value,
  onChange,
  onResolved,
  required,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onResolved: (candidate: AddressCandidate) => void;
  required?: boolean;
  className?: string;
}) {
  const id = React.useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-sm">
        {label}
        {required && <span className="text-muted-foreground"> *</span>}
      </Label>
      <AddressField
        id={id}
        value={value}
        onChange={onChange}
        onResolved={onResolved}
        ariaLabel={label}
        // Never "pick your address": the lookup does not know every address,
        // and a placeholder that implies you must choose one leaves somebody on
        // a new-build street believing they cannot register.
        placeholder="Start typing — pick a suggestion, or just type it"
        className="h-10"
      />
    </div>
  );
}

/**
 * Rank, as one searchable list rather than a grade beside a title.
 *
 * Same `RANK_OPTIONS` the organizer app uses, so a competitor, a referee and
 * the printed program all describe a rank identically. Two independent
 * dropdowns accepted "Hanshi 3 Dan"; this cannot express it — see
 * `lib/ranks.ts`.
 */
export function RankField({
  value,
  onChange,
  required,
  className,
}: {
  /**
   * `null` is **unanswered**, and is drawn as an empty box with a placeholder.
   *
   * Distinct from `{ grade: "none" }`, which is somebody saying they hold no
   * rank. Showing "No rank" as the starting value made those two states look
   * identical, so a required field could be — and was — satisfied by never
   * touching it. See `ParticipantDraft.rankGrade`.
   */
  value: Rank | null;
  onChange: (rank: Rank) => void;
  required?: boolean;
  className?: string;
}) {
  const id = React.useId();
  const selected = value ? rankOptionFor(value) : null;
  // A legacy grade somebody already holds stays selectable for them; see
  // `rankOptionFor`. Nobody can newly pick one.
  const options =
    selected && !RANK_OPTIONS.some((o) => o.id === selected.id)
      ? [selected, ...RANK_OPTIONS]
      : RANK_OPTIONS;

  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-sm">
        Rank
        {required && <span className="text-muted-foreground"> *</span>}
      </Label>
      <Combobox<RankOption>
        id={id}
        aria-label="Rank"
        value={selected}
        onValueChange={(option) => {
          if (!option) return;
          onChange(rankFromOptionId(option.id));
        }}
        items={options}
        itemToStringLabel={(option) => option.label}
        // replaced a helper paragraph with a worked example in the placeholder
        // ("3 Dan, Kyoshi 7 Dan, No rank…"), to carry the hint that a shogo
        // title and a grade are picked together rather than separately. **An
        // organizer cut it back to plain "Choose…"**, to match Age sitting
        // beside it — two adjacent required fields that explain themselves
        // differently read as two different kinds of control. The hint is not
        // lost: the list itself only contains valid combinations, so "Hanshi 3
        // Dan" is unpickable whatever the placeholder says. Typing still
        // filters.
        placeholder="Choose or type…"
        emptyMessage="No rank matches"
        className="h-10"
      />
    </div>
  );
}

/**
 * A checkbox with a clickable label and optional supporting text.
 *
 * The whole row is the target. A 16px box is a miss on a phone, and the
 * consequence of a missed waiver checkbox is a form that refuses to submit
 * without saying which box.
 */
export function CheckField({
  checked,
  onChange,
  label,
  detail,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  detail?: React.ReactNode;
  className?: string;
}) {
  const id = React.useId();
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <Label htmlFor={id} className="text-sm font-normal leading-snug">
          {label}
        </Label>
        {detail && <div className="mt-1 text-xs text-muted-foreground">{detail}</div>}
      </div>
    </div>
  );
}

/** A bordered group with a heading, used for each block of the form. */
export function Fieldset({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-4", className)}>
      <div>
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
