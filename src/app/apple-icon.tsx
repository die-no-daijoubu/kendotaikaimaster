import { ImageResponse } from "next/og";

/**
 * The home-screen icon on iOS.
 *
 * A real PNG, because Safari ignores both the manifest and SVG touch icons —
 * an installed shortcut with no `apple-icon` gets a screenshot of the page,
 * which at a tournament is a screenshot of somebody else's bracket.
 *
 * Rendered rather than committed as a binary: `next/og` is already in the
 * framework, so this needs no image tooling and no checked-in asset that
 * silently stops matching `public/brand-mark-*.svg` when somebody re-skins.
 * Replace the drawing below with your own mark.
 */
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          // Deliberately the compiled default rather than the runtime brand
          // colour: this is generated at build time and cannot read Firestore.
          background: "#1b2a5e",
        }}
      >
        <svg width="180" height="180" viewBox="0 0 64 64">
          <g fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round">
            <path d="M21 43 L43 21" />
            <path d="M21 21 L43 43" />
          </g>
          <circle cx="32" cy="32" r="5" fill="#dbc184" />
        </svg>
      </div>
    ),
    size
  );
}
