/**
 * Frozen-column class names, for a table wide enough to scroll sideways.
 *
 * **A file of its own, with no `"use client"`, and that is the whole point.**
 * These began life in `table.tsx`, which is a client module — and every export
 * of a client module becomes a *client reference* when a Server Component
 * imports it, not the value itself. `cn()` silently drops the proxy, so
 * `/admin/meals`, `/admin/info` and the dashboard rendered with no frozen
 * column and no error, while the client screens beside them worked. Nothing
 * warns. Keep shared class strings out of client modules.
 */
const frozenEdge = "shadow-[1px_0_0_0_var(--border)]";
const frozenTint = "bg-[color-mix(in_oklab,var(--muted)_40%,var(--background))]";

/**
 * A frozen first column, for a table wide enough to scroll sideways.
 *
 * Two classes rather than one because the cell has to paint an *opaque*
 * background — the other columns slide underneath it — and the two rows it
 * goes on do not start from the same colour. `frozenHead` is the composite of
 * `bg-muted/40` over the page, which is what the raw `<thead>`s in this app
 * tint themselves with; painting `bg-muted/40` on the sticky cell instead
 * would tint it twice as each scrolling header passed behind.
 *
 * The separator is a `box-shadow`, not a `border`: Tailwind's preflight sets
 * `border-collapse: collapse`, under which a border on a sticky cell is owned
 * by the table grid and stays behind while the cell moves.
 *
 * Freeze the column that says *which row this is* — a name, a path, a
 * division. Scrolling right to read a number is fine; scrolling right and
 * losing whose number it is, is the thing this prevents.
 */
export const frozenColumn = `sticky left-0 z-10 bg-background ${frozenEdge}`;

/** The same, for a header row already tinted `bg-muted/40`. */
export const frozenHead = `sticky left-0 z-20 ${frozenTint} ${frozenEdge}`;

/**
 * For every frozen column *except the last one*, when more than one is held.
 *
 * The separator belongs on the outer edge of the frozen block; putting it on
 * each column draws a line down the middle of it. The column *after* it takes the plain
 * `frozenColumn` plus an explicit `left-*` matching the rendered width of the
 * one beside it: `left-*` offsets do not accumulate on their own, and `cn()`
 * runs `twMerge`, so the later `left-*` replaces the built-in `left-0`.
 */
export const frozenColumnInner = "sticky left-0 z-10 bg-background";
export const frozenHeadInner = `sticky left-0 z-20 ${frozenTint}`;
