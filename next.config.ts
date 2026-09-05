import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A stray package-lock.json in the user's home directory makes Turbopack's
  // root inference pick that directory instead of this project. Pin it.
  turbopack: { root: path.resolve(".") },

  async headers() {
    return [
      {
        // Required for the Google sign-in popup to post back to its opener.
        // Without this the popup completes but `signInWithPopup` never resolves.
        source: "/:path*",
        headers: [
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
