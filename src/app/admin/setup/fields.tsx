"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * The small furniture the setup steps share.
 *
 * Local to `/admin/setup` rather than in `components/ui`: these are a label, an
 * input and a hint stacked the way this one interview wants them, not a design
 * system decision. The moment a second flow wants the same stack it should
 * move, and not before.
 */

let uid = 0;
function useId(prefix: string) {
  return React.useMemo(() => `${prefix}-${++uid}`, [prefix]);
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  children: (id: string) => React.ReactNode;
  className?: string;
}) {
  const id = useId("f");
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function TextField({
  label,
  hint,
  value,
  onChange,
  type = "text",
  placeholder,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Field label={label} hint={hint} className={className}>
      {(id) => (
        <Input
          id={id}
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/**
 * A number that is really money.
 *
 * The app stores integer cents and the organizer types dollars, and that
 * conversion is the single most common place a price list goes wrong by a
 * factor of a hundred. It happens here, once, rather than in five steps.
 */
export function MoneyField({
  label,
  hint,
  cents,
  onChange,
}: {
  label: string;
  hint?: React.ReactNode;
  cents: number;
  onChange: (cents: number) => void;
}) {
  const [text, setText] = React.useState(() => (cents / 100).toFixed(2));
  const [lastCents, setLastCents] = React.useState(cents);

  /**
   * Adjusted during render rather than in an effect.
   *
   * The field has to hold what is typed — "5." on the way to "5.50" must not be
   * rewritten under the cursor — while still following the model when it
   * changes for some other reason. React's answer to that is to compare against
   * the previous prop during render; an effect would set state after paint and
   * flash the old value.
   */
  if (cents !== lastCents) {
    setLastCents(cents);
    if (Math.round(parseFloat(text || "0") * 100) !== cents) setText((cents / 100).toFixed(2));
  }

  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">$</span>
          <Input
            id={id}
            inputMode="decimal"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              const parsed = Math.round(parseFloat(e.target.value) * 100);
              if (Number.isFinite(parsed) && parsed >= 0) onChange(parsed);
            }}
          />
        </div>
      )}
    </Field>
  );
}

/** A card per item, with a remove button, and an add button underneath. */
export function RepeatingList<T>({
  items,
  onAdd,
  onRemove,
  addLabel,
  empty,
  children,
}: {
  items: T[];
  onAdd: () => void;
  onRemove: (index: number) => void;
  addLabel: string;
  empty?: string;
  children: (item: T, index: number) => React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      {items.length === 0 && empty && (
        <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
          {empty}
        </p>
      )}
      {items.map((item, i) => (
        <div key={i} className="relative rounded-lg border bg-card p-4 pr-12">
          {children(item, i)}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remove"
            className="absolute right-2 top-2"
            onClick={() => onRemove(i)}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={onAdd}>
        <Plus className="size-4" />
        {addLabel}
      </Button>
    </div>
  );
}
