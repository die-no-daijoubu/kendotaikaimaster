"use client";

import * as React from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * The pieces every admin editor is built from.
 *
 * Three rules they exist to enforce, all learned from configuration screens
 * that did the opposite:
 *
 * 1. **Nothing saves until Save is pressed.** These forms are edited over
 *    weeks with half-finished thoughts in them; an autosaving price list would
 *    publish a mid-typing "$5" to the public site.
 * 2. **A failed save keeps what you typed.** Server validation returns a list
 *    of problems, not an exception, and the draft state is untouched.
 * 3. **Leaving with unsaved changes warns you.** A tab closed on a rewritten
 *    division set is an hour lost.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Draft state
// ─────────────────────────────────────────────────────────────────────────────

export type SaveOutcome = { ok: true } | { ok: false; problems: string[] };

export interface Draft<T> {
  value: T;
  set: (next: T | ((current: T) => T)) => void;
  dirty: boolean;
  saving: boolean;
  problems: string[];
  save: () => Promise<void>;
  reset: () => void;
  /**
   * Bumped whenever the draft is replaced wholesale rather than edited.
   *
   * Inputs that hold their own half-typed text — a price box mid-keystroke, a
   * comma-separated option list — key off this to remount and re-read from the
   * draft. Without it, Discard would restore the underlying data and leave the
   * discarded text sitting in the boxes.
   */
  epoch: number;
}

/**
 * A local copy of a server document, plus what it takes to push it back.
 *
 * Comparison is structural rather than by reference — these are plain config
 * objects rebuilt on every keystroke, so nothing is ever reference-equal, and
 * a dirty flag that is always true makes the unsaved-changes warning useless.
 */
export function useDraft<T>(
  initial: T,
  onSave: (value: T) => Promise<SaveOutcome>,
  options: {
    successMessage?: string;
    /**
     * Say nothing on success.
     *
     * For an editor that saves itself: a toast every time somebody stops
     * dragging for a second and a half is noise, and the screen already shows
     * "Saved". Failures still speak up — that is the case nobody can afford to
     * miss.
     */
    quiet?: boolean;
  } = {}
): Draft<T> {
  const [value, setValue] = React.useState<T>(initial);
  const [baseline, setBaseline] = React.useState<T>(initial);
  const [saving, setSaving] = React.useState(false);
  const [problems, setProblems] = React.useState<string[]>([]);
  const [epoch, setEpoch] = React.useState(0);

  const initialKey = JSON.stringify(initial);
  const baselineKey = JSON.stringify(baseline);
  const valueKey = JSON.stringify(value);
  const dirty = valueKey !== baselineKey;

  /**
   * The server is the authority. When a save elsewhere on the page revalidates
   * the route, adopt the new document — but only while this editor is clean,
   * or a background refresh would eat what somebody is halfway through typing.
   *
   * Done during render rather than in an effect, which is React's documented
   * way to adjust state when a prop changes: no extra pass, and no window in
   * which the editor is showing last week's prices.
   *
   * Compared by *content*, never by identity. Callers rebuild the `initial`
   * object on every render, so an identity check would fire every render — and
   * something that sets state on every render is a loop that takes the tab
   * down with it. It did, once.
   */
  const [seenKey, setSeenKey] = React.useState(initialKey);
  if (initialKey !== seenKey) {
    setSeenKey(initialKey);
    if (initialKey !== baselineKey) {
      if (!dirty) {
        setValue(initial);
        setEpoch((n) => n + 1);
      }
      setBaseline(initial);
    }
  }

  const save = React.useCallback(async () => {
    setSaving(true);
    setProblems([]);
    try {
      const result = await onSave(value);
      if (result.ok) {
        setBaseline(value);
        if (!options.quiet) toast.success(options.successMessage ?? "Saved");
      } else {
        setProblems(result.problems);
        toast.error(result.problems[0] ?? "That could not be saved");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setProblems([message]);
      toast.error("That could not be saved");
    } finally {
      setSaving(false);
    }
  }, [onSave, options.successMessage, options.quiet, value]);

  const reset = React.useCallback(() => {
    setValue(baseline);
    setProblems([]);
    setEpoch((n) => n + 1);
  }, [baseline]);

  useUnsavedWarning(dirty);

  return { value, set: setValue, dirty, saving, problems, save, reset, epoch };
}

/** The browser's own "leave site?" prompt. The only one that works reliably. */
function useUnsavedWarning(dirty: boolean) {
  React.useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Chrome
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Save, discard, and the unsaved-changes marker.
 *
 * `sticky` pins it to the bottom of the viewport **while there are unsaved
 * changes**, and is the right choice for any editor longer than a screen.
 * Configuration is five cards deep — event, venues, days, ages, running — and a
 * Save button only at the bottom of that is a button nobody finds. An organizer
 * typed the real March dates into the day list, scrolled past it, and left
 * believing the app had ignored them.
 *
 * Pinned only when dirty, so a page being read rather than edited is not
 * wearing a permanent toolbar, and two clean editors on one page do not stack
 * two bars over the content.
 */
export function SaveBar<T>({
  draft,
  label = "Save",
  sticky = false,
}: {
  draft: Draft<T>;
  label?: string;
  sticky?: boolean;
}) {
  const pinned = sticky && draft.dirty;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end gap-3",
        pinned &&
          "sticky bottom-4 z-20 rounded-lg border bg-background/95 p-3 shadow-lg backdrop-blur"
      )}
    >
      {draft.dirty && (
        <span className="mr-auto text-xs text-muted-foreground">Unsaved changes</span>
      )}
      {draft.dirty && (
        <Button variant="ghost" size="sm" onClick={draft.reset} disabled={draft.saving}>
          Discard
        </Button>
      )}
      <Button size="sm" onClick={draft.save} disabled={!draft.dirty || draft.saving}>
        {draft.saving && <Loader2 className="size-3.5 animate-spin" />}
        {label}
      </Button>
    </div>
  );
}

export function Problems({ problems }: { problems: string[] }) {
  if (!problems.length) return null;
  return (
    <div
      role="alert"
      className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <ul className="space-y-1">
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Fields
// ─────────────────────────────────────────────────────────────────────────────

export function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: (id: string) => React.ReactNode;
}) {
  // `useId`, not a module counter: these ids are rendered into `id` and
  // `htmlFor`, and a counter starts from a different number on the server than
  // in the browser, so every label on the page mismatches at hydration.
  const id = React.useId();
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>
      {children(id)}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  hint,
  placeholder,
  type = "text",
  className,
  inputClassName,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  type?: "text" | "date" | "time" | "email" | "number";
  className?: string;
  inputClassName?: string;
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
          className={cn("h-8", inputClassName)}
        />
      )}
    </Field>
  );
}

/**
 * A price box, in dollars, storing integer cents.
 *
 * Holds its own text while it is being typed. Half a number is not a price —
 * "5." parses to nothing and "1" on the way to "15" is a real number that is
 * simply wrong — so the draft is updated only when the text parses, and an
 * unparseable box snaps back to the stored value when it loses focus. The
 * alternative, writing on every keystroke, briefly sets a $150 dinner to $1.
 */
export function MoneyInput({
  cents,
  onChange,
  placeholder = "—",
  allowEmpty = false,
  className,
  "aria-label": ariaLabel,
}: {
  cents: number | undefined;
  onChange: (cents: number | undefined) => void;
  placeholder?: string;
  /** For optional prices — a cleared box means "no youth rate", not "free". */
  allowEmpty?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  const stored = cents == null ? "" : (cents / 100).toFixed(2);
  const [text, setText] = React.useState(stored);

  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-xs text-muted-foreground">
        $
      </span>
      <Input
        aria-label={ariaLabel}
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (allowEmpty && next.trim() === "") {
            onChange(undefined);
            return;
          }
          const cleaned = next.trim().replace(/[$,\s]/g, "");
          if (/^\d+(\.\d{1,2})?$/.test(cleaned)) onChange(Math.round(Number(cleaned) * 100));
        }}
        onBlur={() => setText(cents == null ? "" : (cents / 100).toFixed(2))}
        // `min-w-24` is a floor, not a width. `Input` is `w-full min-w-0`, so a
        // price box in a table cell will shrink to nothing before the table
        // agrees to scroll — the Adult column on /admin/pricing collapsed to
        // 35px and showed "$ 1" where $100.00 was stored. 24 is what the
        // widest price plus the `$` needs, and is under the natural width
        // everywhere else this is used, so it changes nothing there.
        className={cn("h-8 min-w-24 pl-5 text-right tabular-nums", className)}
      />
    </div>
  );
}

/**
 * A dropdown over a fixed option list.
 *
 * Wraps Base UI's Select with an explicit value→label lookup, because
 * `Select.Value` on its own renders the raw stored value — a format dropdown
 * would read "single-elim" instead of "Single elimination".
 */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
  placeholder = "Not set",
  className,
  triggerClassName,
  native = false,
}: {
  label?: string;
  value: T | undefined;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  hint?: string;
  placeholder?: string;
  className?: string;
  triggerClassName?: string;
  /**
   * Render a plain `<select>` instead of the styled one.
   *
   * **For controls whose value has consequences worth testing.** The styled
   * `Select` is a Base UI listbox: it ignores synthetic clicks, and — found on
   * 2026-08-13 while walking 2025 — it ignores real CDP-dispatched clicks and
   * the keyboard too, so nothing but a hand on a mouse can change it. That is
   * an acceptable price for picking a venue. It is not an acceptable price for
   * the field that decides who referees, who is in a division and who pays the
   * entry fee, which is exactly the field that could not be exercised.
   *
   * A native select is also the more accessible control. The cost is that it
   * looks like the browser's rather than like the rest of the admin, which is
   * why this is opt-in rather than the default — the styled one stays
   * everywhere its value is a preference.
   */
  native?: boolean;
}) {
  const nativeControl = (id?: string) => (
    <select
      id={id}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn(
        "h-8 w-full rounded-md border border-input bg-background px-2 text-sm",
        "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        triggerClassName
      )}
    >
      {value == null && <option value="">{placeholder}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );

  const control = (id?: string) => (
    <Select
      value={value ?? null}
      onValueChange={(next) => next != null && onChange(next as T)}
    >
      <SelectTrigger id={id} size="sm" className={cn("h-8 w-full", triggerClassName)}>
        <SelectValue placeholder={placeholder}>
          {(current) => options.find((o) => o.value === current)?.label ?? placeholder}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const render = native ? nativeControl : control;

  if (!label) return <div className={className}>{render()}</div>;

  return (
    <Field label={label} hint={hint} className={className}>
      {(id) => render(id)}
    </Field>
  );
}

/**
 * A set of toggle chips — days on sale, which genders a division accepts.
 *
 * Chips rather than a multi-select popup because the whole set is small and
 * always worth seeing at once: "which days does this window sell" is a
 * question you answer by looking, not by opening something.
 */
export function ChipToggles<T extends string>({
  label,
  options,
  selected,
  onChange,
  hint,
  className,
}: {
  label?: string;
  options: readonly { value: T; label: string }[];
  selected: readonly T[];
  onChange: (next: T[]) => void;
  hint?: string;
  className?: string;
}) {
  const toggle = (value: T) =>
    onChange(
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : // Keep the caller's option order rather than click order, so the
          // stored list reads the same as the row of chips above it.
          options.filter((o) => o.value === value || selected.includes(o.value)).map((o) => o.value)
    );

  const chips = (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const on = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(option.value)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs transition-colors",
              "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );

  if (!label) return <div className={className}>{chips}</div>;

  return (
    <div className={cn("space-y-1.5", className)}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {chips}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
