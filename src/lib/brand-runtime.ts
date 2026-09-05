import "server-only";

import { formatOklch, hexToOklch } from "@/lib/color";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import type { TournamentSettings } from "@/types";

/**
 * The brand colours a deployment has chosen, as a CSS override.
 *
 * `globals.css` holds the defaults and is still the whole palette; this only
 * replaces the four tokens the setup wizard sets. A deployment that never picks
 * colours reads nothing extra and renders exactly as before.
 *
 * **Why runtime at all.** They used to be build-time tokens, written into
 * `globals.css` by `npm run apply` and shipped by a deploy. A colour picker in
 * the setup wizard that needs a rebuild before anything changes is not worth
 * having, so the value moved into settings and the stylesheet became the
 * fallback rather than the source.
 */

const CACHE_MS = 60_000;
let cached: { css: string | null; at: number } | null = null;

/**
 * `:root` **and** `.dark`, in one rule.
 *
 * `--highlight` is redefined inside `.dark`, so an override at `:root` alone
 * would apply in light mode and be silently ignored in dark — the exact
 * half-applied re-skin that `apply-config.mjs` already had to be fixed for.
 * `--brand-*` are never redefined, so listing both selectors is harmless for
 * them and necessary for the other two.
 */
function rule(primary: string, accent: string): string {
  const p = formatOklch(hexToOklch(primary));
  const a = formatOklch(hexToOklch(accent));
  return (
    `:root,:root.dark{` +
    `--brand-primary:${p};` +
    `--brand-accent:${a};` +
    `--brand-accent-foreground:${p};` +
    `--highlight:${a};` +
    `--highlight-foreground:${p};` +
    `}`
  );
}

/**
 * The override for the live year, or `null`.
 *
 * Cached for a minute, like `getTournamentYear()`, because every page render
 * asks and the answer changes about once a year. A bad hex is ignored rather
 * than thrown: a colour somebody typed wrong should not take the site down,
 * and the default palette is a perfectly good fallback.
 */
export async function brandOverrideCss(): Promise<string | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.css;

  let css: string | null = null;
  try {
    const year = await getTournamentYear();
    const snap = await tournamentRef(year).collection("meta").doc("settings").get();
    const brand = (snap.data() as TournamentSettings | undefined)?.brand;
    if (brand?.primary && brand?.accent) css = rule(brand.primary, brand.accent);
  } catch {
    // Firestore unreachable, or a colour that will not parse. Either way the
    // stylesheet's own palette stands.
    css = null;
  }

  cached = { css, at: Date.now() };
  return css;
}

/** Drop the cache, so a wizard write shows up without waiting a minute. */
export function clearBrandCache(): void {
  cached = null;
}
