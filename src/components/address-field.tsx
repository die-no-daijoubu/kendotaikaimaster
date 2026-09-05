"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { AddressCandidate } from "@/types";

/**
 * A single-line address that suggests real ones as you type.
 *
 * **A plain controlled input, deliberately — not a combobox.** The first
 * version wrapped Base UI's `Combobox`, and it lost text in both directions:
 * a combobox's input is a *search box* for a selected item, so on close it
 * resets to the selected value's label — which, with free text and no
 * selection, means blank. Base UI's `Autocomplete` is no better here because it
 * omits `inputValue`/`onInputValueChange` entirely and insists on owning the
 * text.
 *
 * Neither is wrong; they answer a different question. This field's value *is*
 * the typed string, and a suggestion is an optional shortcut for producing it.
 * An organizer must be able to type an address no geocoder has heard of — a new
 * hall, a rural route, a venue known only by name — and have it stick. So the
 * input is controlled by the caller and nothing else ever writes to it except
 * a click on a suggestion.
 *
 * Keyboard handling is hand-rolled for the same reason: ↑/↓ to move, Enter to
 * take the highlighted one, Escape to dismiss the list and keep what is typed.
 */
export function AddressField({
  value,
  onChange,
  onResolved,
  placeholder,
  id,
  className,
  bias = "none",
  ariaLabel = "Address",
}: {
  value: string;
  onChange: (value: string) => void;
  /** Fires with the structured parts when a suggestion is taken. */
  onResolved?: (candidate: AddressCandidate) => void;
  placeholder?: string;
  id?: string;
  className?: string;
  /**
   * `local` prefers results near the tournament — right for venues and hotels,
   * wrong for a competitor's home address. See `lib/geocode.ts`.
   */
  bias?: "local" | "none";
  ariaLabel?: string;
}) {
  const [results, setResults] = React.useState<AddressCandidate[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [highlighted, setHighlighted] = React.useState(-1);

  const listId = React.useId();

  /**
   * The text the suggestions belong to.
   *
   * Without this the list from a previous query stays on screen under a newly
   * typed one, and clicking it silently replaces what was just typed with an
   * answer to an older question.
   */
  const [resultsFor, setResultsFor] = React.useState("");

  /** Newest request wins, so a slow early one cannot land on a later query. */
  const latest = React.useRef(0);
  const rootRef = React.useRef<HTMLDivElement>(null);

  const query = value.trim();
  const longEnough = query.length >= 4;
  const visible = open && longEnough && resultsFor === query ? results : [];

  React.useEffect(() => {
    if (!longEnough) return;

    const ticket = ++latest.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(
          `/api/geo/address?q=${encodeURIComponent(query)}&bias=${bias}`
        );
        if (!response.ok) return;
        const data = (await response.json()) as { results: AddressCandidate[] };
        if (ticket !== latest.current) return;
        setResults(data.results ?? []);
        setResultsFor(query);
        setHighlighted(-1);
      } catch {
        // Offline, or the provider is down. Keep whatever is typed.
      } finally {
        if (ticket === latest.current) setLoading(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query, longEnough, bias]);

  // A click outside closes the list without touching the text.
  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function take(candidate: AddressCandidate) {
    onChange(candidate.formatted);
    onResolved?.(candidate);
    setOpen(false);
    setHighlighted(-1);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!visible.length) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlighted((i) => (i + step + visible.length) % visible.length);
      return;
    }
    // Enter only commits when something is actually highlighted. Otherwise it
    // submits the form with what was typed, which is the whole point.
    if (event.key === "Enter" && highlighted >= 0) {
      event.preventDefault();
      take(visible[highlighted]);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <Input
        id={id}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={visible.length > 0}
        aria-controls={visible.length > 0 ? listId : undefined}
        autoComplete="off"
        role="combobox"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className={cn("pr-8", className)}
      />

      {loading && (
        <Loader2 className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
      )}

      {visible.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
        >
          {visible.map((candidate, i) => (
            <li key={`${candidate.formatted}-${i}`}>
              <button
                type="button"
                role="option"
                aria-selected={i === highlighted}
                // `onPointerDown`, not `onClick`: the input's blur fires first
                // on a click and would close the list out from under it.
                onPointerDown={(e) => {
                  e.preventDefault();
                  take(candidate);
                }}
                onMouseEnter={() => setHighlighted(i)}
                className={cn(
                  "w-full rounded-md px-2 py-1.5 text-left text-sm",
                  i === highlighted && "bg-accent text-accent-foreground"
                )}
              >
                {candidate.formatted}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
