"use client";

import * as React from "react";
import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { CheckIcon, ChevronDownIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * A select you can type into.
 *
 * Exists because the rank list is twenty entries long and ordered by kendo
 * convention rather than alphabetically, so scrolling it to find "Kyoshi 7 Dan"
 * means reading past nineteen near-identical strings. Typing "kyo" is the
 * whole point.
 *
 * Styling mirrors `select.tsx` deliberately — a combobox that does not look
 * like the selects beside it reads as a different kind of control.
 */

function Combobox<Value>({
  value,
  onValueChange,
  items,
  itemToStringLabel,
  placeholder,
  emptyMessage = "Nothing matches",
  className,
  id,
  disabled,
  inputValue,
  onInputValueChange,
  "aria-label": ariaLabel,
}: {
  value: Value | null;
  onValueChange: (value: Value | null) => void;
  items: Value[];
  itemToStringLabel: (item: Value) => string;
  placeholder?: string;
  emptyMessage?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  /**
   * Drive the text box yourself. Passing this also turns off the built-in
   * filtering — the caller owns which items are shown, which is what a
   * server-backed lookup needs: the results already match the query, and
   * filtering them again against the same string drops the ones whose display
   * form differs from what was typed.
   */
  inputValue?: string;
  onInputValueChange?: (value: string) => void;
  "aria-label"?: string;
}) {
  const serverDriven = inputValue !== undefined;

  return (
    <ComboboxPrimitive.Root
      items={items}
      value={value}
      onValueChange={onValueChange}
      itemToStringLabel={itemToStringLabel}
      disabled={disabled}
      {...(serverDriven
        ? {
            inputValue,
            onInputValueChange: (next: string) => onInputValueChange?.(next),
            filter: null,
          }
        : {})}
    >
      <ComboboxPrimitive.InputGroup
        className={cn(
          "flex h-8 items-center gap-1.5 rounded-lg border border-input bg-transparent pr-1 pl-2.5 text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-50 dark:bg-field/30",
          className
        )}
      >
        <ComboboxPrimitive.Input
          id={id}
          aria-label={ariaLabel}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
        <ComboboxPrimitive.Icon
          render={
            <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
          }
        />
      </ComboboxPrimitive.InputGroup>

      <ComboboxPrimitive.Portal>
        <ComboboxPrimitive.Positioner sideOffset={4} className="isolate z-50">
          <ComboboxPrimitive.Popup className="max-h-72 w-(--anchor-width) min-w-48 origin-(--transform-origin) overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <ComboboxPrimitive.Empty className="px-2 py-3 text-sm text-muted-foreground">
              {emptyMessage}
            </ComboboxPrimitive.Empty>
            <ComboboxPrimitive.List>
              {(item: Value, index: number) => (
                <ComboboxPrimitive.Item
                  /*
                   * The index, not the label.
                   *
                   * A label is not unique and React needs a key that is: two
                   * dojos really can share a name, and the demo has a pair —
                   * `HAR` from the seed and `demo-harborview` from the demo
                   * generator are the same club under two ids. The duplicate
                   * key made React drop one of them from the list, so the
                   * registrant saw one entry where the data held two and could
                   * not pick the other at all.
                   *
                   * An index is stable here because the list is rendered whole
                   * and re-rendered whole on every filter change — there is no
                   * insertion or reordering within a render for a positional
                   * key to get wrong. The alternative, an id accessor, would
                   * put a second required prop on every caller of a generic
                   * component to solve a problem only the dojo list has.
                   */
                  key={index}
                  value={item}
                  className="relative flex w-full cursor-default items-center rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  <span className="flex-1">{itemToStringLabel(item)}</span>
                  <ComboboxPrimitive.ItemIndicator
                    render={
                      <span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center" />
                    }
                  >
                    <CheckIcon className="size-4" />
                  </ComboboxPrimitive.ItemIndicator>
                </ComboboxPrimitive.Item>
              )}
            </ComboboxPrimitive.List>
          </ComboboxPrimitive.Popup>
        </ComboboxPrimitive.Positioner>
      </ComboboxPrimitive.Portal>
    </ComboboxPrimitive.Root>
  );
}

export { Combobox };
