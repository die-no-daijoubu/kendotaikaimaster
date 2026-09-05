/**
 * sRGB ↔ OKLCH.
 *
 * Pure — no I/O — so `npm run verify` can round-trip it, and so both the build
 * tooling and the app itself can use one implementation.
 *
 * **It lives in `src/lib` rather than `scripts/` because the app needs it too.**
 * Brand colours are chosen in the setup wizard, which has to tell an organizer
 * whether the pair they picked is legible *as they pick it* — `verify:contrast`
 * reads `globals.css` and cannot see a value that only exists in Firestore.
 * Two implementations of this would eventually disagree, and the failure would
 * be a palette that passes its own check and is unreadable in a hall.
 *
 * Matrices are Björn Ottosson's OKLab, https://bottosson.github.io/posts/oklab/.
 */

export interface Oklch {
  L: number;
  C: number;
  h: number;
}

/** sRGB gamma decode, per IEC 61966-2-1. */
function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function toGamma(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

/** `"#2E3766"` → `{ L, C, h }`. Throws rather than guessing at bad input. */
export function hexToOklch(hex: string): Oklch {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Not a six-digit hex colour: ${hex}`);

  const int = parseInt(m[1], 16);
  const r = toLinear(((int >> 16) & 255) / 255);
  const g = toLinear(((int >> 8) & 255) / 255);
  const b = toLinear((int & 255) / 255);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const L = 0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s;

  const C = Math.sqrt(A * A + B * B);
  // atan2 returns (-180, 180]; CSS hue is [0, 360).
  const h = C < 1e-7 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;

  return { L, C, h };
}

/** `{ L, C, h }` → linear-light sRGB, clamped into gamut. */
export function oklchToLinearRgb({ L, C, h }: Oklch): number[] {
  const hr = (h * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);

  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, c)));
}

/** `{ L, C, h }` → `"#2E3766"`. Only exact for colours inside the sRGB gamut. */
export function oklchToHex(lch: Oklch): string {
  const hex = oklchToLinearRgb(lch)
    .map((c) => Math.round(toGamma(c) * 255))
    .map((c) => Math.min(255, Math.max(0, c)).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
}

/**
 * `{ L, C, h }` → `"oklch(0.305 0.095 268)"`.
 *
 * Three decimals on L and C, one on hue: enough that a round trip lands on the
 * same byte, short enough that a human can read the palette.
 */
export function formatOklch({ L, C, h }: Oklch): string {
  const trim = (n: number, places: number) => String(Number(n.toFixed(places)));
  return `oklch(${trim(L, 3)} ${trim(C, 3)} ${trim(h, 1)})`;
}

/** WCAG relative luminance of an OKLCH colour. */
export function luminance(lch: Oklch): number {
  const [r, g, b] = oklchToLinearRgb(lch);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG contrast ratio between two hex colours, 1–21.
 *
 * What the setup wizard shows an organizer while they are choosing. AA wants
 * 4.5 for body text; the brand pair carries headings and a button label, which
 * is why the wizard warns below that rather than blocking — it is their event,
 * and a warning with the number on it is more use than a refusal.
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const a = luminance(hexToOklch(hexA));
  const b = luminance(hexToOklch(hexB));
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}
