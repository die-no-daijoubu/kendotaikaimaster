import type { MetadataRoute } from "next";

import { BRAND } from "@/lib/branding";

/**
 * The web app manifest, so a competitor can put this on a home screen.
 *
 * **Why this app needs one at all.** It is not an admin tool. On the Sunday,
 * two hundred people are reading `/next`, `/brackets` and `/scores` on phones,
 * on hall wifi shared between all of them. An icon on the home screen and a
 * standalone window is the difference between finding your court in two taps
 * and hunting through browser tabs with cold hands in bogu.
 *
 * **Named from `BRAND`**, so a fork gets its own name on the home screen
 * without editing this file — the same reason every other identity value comes
 * from there.
 *
 * **The SVG mark, with `sizes: "any"`.** Chrome treats a scalable icon as
 * satisfying the installability minimum, and one file that renders correctly at
 * every size beats a set of PNGs that have to be regenerated whenever somebody
 * changes their mark. iOS ignores manifest icons entirely and uses
 * `apple-icon.tsx` next door, which is a real PNG because Safari requires one.
 *
 * `start_url` is the program rather than `/`, because somebody who installed
 * this during a tournament wants the event, not the marketing page.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.longName,
    short_name: BRAND.name,
    description: `${BRAND.longName} — schedule, brackets, live scores and results.`,
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    // Matches --brand-primary's default. A deployment that overrides its
    // colours at runtime does not update this; the browser chrome tint being a
    // shade out is worth less than a Firestore read on every manifest request.
    background_color: "#1b2a5e",
    theme_color: "#1b2a5e",
    icons: [
      {
        src: BRAND.markDark || "/brand-mark-dark.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
