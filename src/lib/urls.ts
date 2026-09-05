import "server-only";

import { headers } from "next/headers";

/**
 * The app's own origin, for links that leave the app and come back.
 *
 * Three things need this and none of them can use a relative path: the
 * email-link sign-in URL, PayPal's return and cancel URLs, and the "view your
 * registration" link in a confirmation email.
 *
 * `APP_BASE_URL` wins whenever it is set, and it is set in production. The
 * header fallback exists for local development, where the port moves — but it
 * is a fallback rather than the primary path on purpose. `Host` is supplied by
 * the caller, so a request carrying `Host: attacker.test` would otherwise mint
 * a sign-in link pointing at the attacker's domain and mail it to whichever
 * address they named. Pinning the origin in configuration is what closes that,
 * and it is why `APP_BASE_URL` belongs in `apphosting.yaml` rather than being
 * inferred.
 */

function normalize(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export async function baseUrl(): Promise<string> {
  const configured = process.env.APP_BASE_URL;
  if (configured) return normalize(configured);

  const jar = await headers();
  const host = jar.get("x-forwarded-host") ?? jar.get("host");
  if (!host) {
    // Nothing to build a URL from. Localhost is wrong in production, but
    // production sets APP_BASE_URL, so reaching here at all is the bug.
    return "http://localhost:3000";
  }

  const proto =
    jar.get("x-forwarded-proto")?.split(",")[0]?.trim() ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");

  return normalize(`${proto}://${host}`);
}

/** An absolute URL for a path within this app. `path` starts with a slash. */
export async function absoluteUrl(path: string): Promise<string> {
  return `${await baseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Whether a `?from=` value is safe to redirect to.
 *
 * Only same-site absolute paths. `//evil.test` is a protocol-relative URL that
 * `startsWith("/")` alone would wave through, and it navigates off-site.
 */
export function safeReturnPath(path: string | undefined, fallback: string): string {
  if (!path) return fallback;
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  return path;
}
