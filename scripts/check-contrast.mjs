/**
 * Verify every foreground/background token pair clears WCAG AA, in both themes.
 *
 *   node scripts/check-contrast.mjs
 *
 * Parses the OKLCH values straight out of src/app/globals.css, so it catches a
 * regression the moment a token changes — no browser, no dev server. Exits
 * non-zero on a failure so it can gate a build.
 *
 * This exists because "never put text on a similarly-valued background" is
 * easy to agree with and easy to break: the failure mode is a token that
 * looks fine in the theme you were working in and vanishes in the other one.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { oklchToLinearRgb } from "@/lib/color";

const CSS = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

/** WCAG 1.4.11: the visual boundary of a UI component, as opposed to text. */
const NON_TEXT = 3;

/**
 * Pairs that must be legible. Add a line whenever a new token pairing ships.
 *
 * A third element lowers the bar to WCAG's **non-text** threshold, 3:1. That is
 * the right number for the outline of a control rather than for words: 1.4.11
 * asks that you can see a text box is there, not that you can read its border.
 * Everything without a third element is text and stays at 4.5:1.
 */
const PAIRS = [
  ["--background", "--foreground"],
  ["--card", "--card-foreground"],
  ["--card", "--muted-foreground"],
  ["--popover", "--popover-foreground"],
  ["--primary", "--primary-foreground"],
  ["--secondary", "--secondary-foreground"],
  ["--accent", "--accent-foreground"],
  ["--highlight", "--highlight-foreground"],
  // The committed dark panel, in both themes. It carries white body text and a
  // bamboo accent, and neither was tested until the accent disappeared in dark
  // mode. --brand-* are deliberately not theme-aware, so these rows must read
  // identically under light and dark; a difference means one was overridden,
  // which is the mistake a theme-aware brand token already made.
  ["--brand-primary", "--brand-primary-foreground"],
  ["--brand-primary", "--brand-accent"],
  ["--brand-accent", "--brand-accent-foreground"],
  // The alternating section band. It carries ordinary body text and muted
  // helper text, exactly as --background does, so it is held to the same bar —
  // a band is a page ground with a different value, not a decorative box, and
  // "one step off the ground" is precisely the kind of small change that gets
  // nudged again later until the muted text on it stops being readable.
  ["--band-quiet", "--band-quiet-foreground"],
  ["--band-quiet", "--muted-foreground"],
  ["--warn", "--warn-foreground"],
  ["--success", "--success-foreground"],
  ["--sidebar", "--sidebar-foreground"],
  ["--sidebar", "--sidebar-primary"],
  ["--sidebar-primary", "--sidebar-primary-foreground"],
  ["--sidebar-accent", "--sidebar-accent-foreground"],
  ["--background", "--destructive"],
  ["--background", "--court-a"],
  ["--background", "--court-b"],
  ["--background", "--court-c"],
  ["--background", "--court-d"],
  ["--background", "--court-e"],
  ["--background", "--court-f"],
  // Dish coding on the sensei table, drawn the same way a court chip is: the
  // token as text on a 12% wash of itself. Checked against the card, which is
  // the surface it actually sits on.
  ["--card", "--dish-1"],
  ["--card", "--dish-2"],
  ["--card", "--dish-3"],
  ["--card", "--dish-4"],
  ["--card", "--dish-5"],
  // Aka, as the label text beside a competitor's name. `--side-white` is not
  // here on purpose: it is only ever a fill with a border, never text, because
  // white text on a white page is exactly the thing this script exists to catch.
  ["--background", "--side-red"],

  /*
   * The outline of every form control, on both surfaces one can sit on.
   *
   * Untested at first, and failing in both themes when it was — 1.35:1
   * on light, 1.58:1 on dark — because `--input` was doing duty as a fill as
   * well as a border and had been set for the fill. `--field` took the fill,
   * `--input` kept the border, and only the border is checked here. `--border`
   * is deliberately absent: it draws card outlines and separators, which are
   * decoration, and holding those to 3:1 would make every card shout.
   */
  ["--card", "--input", NON_TEXT],
  ["--background", "--input", NON_TEXT],
];

const AA = 4.5;

// ── Extract each theme's token block ────────────────────────────────────────

function tokensIn(selector) {
  // Match `:root {` / `.dark {` up to the first closing brace at line start.
  const re = new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\n\\}`, "m");
  const block = CSS.match(re);
  if (!block) throw new Error(`No ${selector} block found in globals.css`);

  const tokens = {};
  for (const line of block[1].split("\n")) {
    const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*(.+?);/i);
    if (m) tokens[m[1]] = m[2].trim();
  }
  return tokens;
}

// ── OKLCH → linear sRGB → relative luminance ────────────────────────────────

function parseOklch(value) {
  const m = value.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
  if (!m) return null;
  return { L: +m[1], C: +m[2], h: +m[3] };
}

function luminance(value) {
  const parsed = parseOklch(value);
  if (!parsed) return null;
  const [r, g, b] = oklchToLinearRgb(parsed);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [a, b].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ── Run ─────────────────────────────────────────────────────────────────────

const ROOT = tokensIn(":root");
let failures = 0;
let skipped = 0;

for (const [selector, label] of [
  [":root", "light"],
  ["\\.dark", "dark"],
]) {
  // A token the dark block does not redefine keeps its `:root` value in the
  // browser, so dark has to be tested with those inherited values rather than
  // skipping them. That distinction is the whole subject of the --brand-*
  // tokens: they are deliberately never overridden, and reporting them as "not
  // defined in this theme" would say the opposite of what is being checked.
  const tokens = selector === ":root" ? ROOT : { ...ROOT, ...tokensIn(selector) };
  console.log(`\n${label}`);

  for (const [bgName, fgName, min = AA] of PAIRS) {
    const bg = tokens[bgName];
    const fg = tokens[fgName];

    if (!bg || !fg) {
      console.log(`  skip  ${bgName} / ${fgName} — not defined in this theme`);
      skipped += 1;
      continue;
    }

    const bgLum = luminance(bg);
    const fgLum = luminance(fg);
    if (bgLum === null || fgLum === null) {
      // Alpha colours like `oklch(1 0 0 / 12%)` are borders, not text.
      console.log(`  skip  ${bgName} / ${fgName} — not a plain oklch value`);
      skipped += 1;
      continue;
    }

    const ratio = contrast(bgLum, fgLum);
    const ok = ratio >= min;
    if (!ok) failures += 1;
    console.log(
      `  ${ok ? "pass" : "FAIL"}  ${ratio.toFixed(2).padStart(6)}  ${bgName} / ${fgName}` +
        (min !== AA ? `  (needs ${min})` : "")
    );
  }
}

/**
 * The mistake the token pairs above cannot catch: a `-foreground` on an **alpha
 * tint of its own background**.
 *
 * `bg-warn text-warn-foreground` is a checked pair and passes. `bg-warn/20
 * text-warn-foreground` is not that pair at all — at 20% the background stays
 * whatever is behind it, so in dark mode a `--warn-foreground` of 0.2 lightness
 * lands dark-on-dark and the badge disappears. Shipped twice, in the lunch
 * quantity badge and the tab count, and caught by an organizer looking
 * at a screenshot rather than by anything here.
 *
 * A source scan rather than a colour calculation, because the fault is the
 * *pairing* and the fix is always the same: use the full-strength background, or
 * drop the `-foreground` and colour the text with the token itself.
 */
const files = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(`${dir}/${entry.name}`);
    else if (entry.name.endsWith(".tsx")) files.push(`${dir}/${entry.name}`);
  }
}
walk(fileURLToPath(new URL("../src", import.meta.url)));

const pairingFaults = new Set();
for (const file of files) {
  const source = readFileSync(file, "utf8");
  for (const match of source.matchAll(/bg-([a-z][a-z-]*)\/(\d+)/g)) {
    const token = match[1];
    /*
      Only a *low* alpha loses the background. `hover:bg-primary/90` is a hover
      state on a full-strength surface and its `-foreground` is correct there;
      `bg-warn/20` is a tint over whatever is behind it and its `-foreground` is
      not. Sixty is the line: above it the token still dominates the blend.
    */
    if (Number(match[2]) >= 60) continue;
    // Same className, near enough: a 400-character window either side catches a
    // multi-line `cn(...)` without reaching into an unrelated element.
    const near = source.slice(Math.max(0, match.index - 400), match.index + 400);
    if (!near.includes(`text-${token}-foreground`)) continue;

    /*
      Only a fault when that foreground cannot stand on the page by itself.
      
      `--muted-foreground` is body text: it is legible on `--card` and on
      `--background`, so painting it over a 40% wash of `--muted` is fine and
      deliberate. `--warn-foreground` is an *inverse* — it exists to sit on
      full-strength `--warn` and is near-black in dark mode, so the same pattern
      makes it vanish. Computing which kind it is beats guessing, and it is the
      same luminance maths the pairs above already use.
    */
    const bad = ["", ".dark"].some((suffix) => {
      const theme = suffix ? tokensIn("\.dark") : tokensIn(":root");
      const fg = theme[`--${token}-foreground`];
      const page = theme["--background"];
      if (!fg || !page) return false;
      const fgLum = luminance(fg);
      const pageLum = luminance(page);
      if (fgLum === null || pageLum === null) return false;
      return contrast(fgLum, pageLum) < AA;
    });

    if (bad) {
      pairingFaults.add(`${file.split(/src[\/]/)[1]} — bg-${token}/N with text-${token}-foreground`);
    }
  }
}

if (pairingFaults.size) {
  console.log("\nforeground tokens on an alpha tint of their own background:");
  for (const fault of pairingFaults) console.log(`  FAIL  ${fault}`);
}

console.log(
  `\n${failures ? `${failures} pair(s) below their threshold` : "All pairs clear WCAG AA"}` +
    (skipped ? ` · ${skipped} skipped` : "") +
    (pairingFaults.size ? ` · ${pairingFaults.size} bad alpha pairing(s)` : "")
);
process.exit(failures || pairingFaults.size ? 1 : 0);
