import { NextResponse, type NextRequest } from "next/server";

/**
 * Route guards — UX only.
 *
 * This sends a signed-out visitor to the login page instead of a screen that
 * fails halfway through rendering. It is *not* the security boundary: it only
 * checks that a cookie exists, never that it is valid or what it grants. Every
 * API route and Server Function re-checks with a `require*()` guard from
 * `lib/roles.ts`, and that is what actually protects anything.
 *
 * Next 16 note: this file is `proxy.ts` exporting `proxy()` — `middleware.ts`
 * is deprecated. Server Functions are routed as POSTs to whatever route they
 * live on, so a path missing from the matcher below silently loses its
 * redirect. Another reason the real checks live server-side.
 */

const SESSION_COOKIE = "__session";
const DOJO_COOKIE = "dojo_session";
/** D. Not a credential — see the note where it is used. */
const VIEW_AS_DOJO_COOKIE = "view_as_dojo";
const DOOR_COOKIE = "door_session";

/** Firebase-authenticated surfaces. Anonymous visitors go to /login. */
const AUTHENTICATED_PREFIXES = [
  "/admin",
  "/api/admin",
  "/print",
  "/score",
  "/api/scoring",
  "/register/manage",
];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // The dojo portal has its own credential and its own cookie. Sending a rep
  // to a Google sign-in page would be a dead end — they have no account.
  if (pathname.startsWith("/dojo")) {
    // `/dojo` itself is the destination of the refusal below, and it explains
    // that the emailed link is the way in. Letting it fall through to that
    // redirect points it at itself — an infinite loop that a browser reports
    // as a broken site rather than as a missing session.
    const isLanding = pathname === "/dojo" || pathname === "/dojo/";
    // `/dojo/<token>` is how a session is established, so it must stay open.
    const isTokenEntry = /^\/dojo\/[^/]+\/?$/.test(pathname);
    /*
     * An admin previewing a dojo's portal has no `dojo_session`, so without
     * this they would be bounced to `/dojo` before the page could run.
     *
     * **Both cookies, and still only UX.** This asks whether a Firebase session
     * exists at all, not whether it belongs to an admin — as with every
     * other branch in this file, the real check is server-side, in
     * `requireDojo()`. Somebody who forges both cookies gets to a page that
     * then refuses them.
     */
    const previewingDojo =
      request.cookies.has(VIEW_AS_DOJO_COOKIE) && request.cookies.has(SESSION_COOKIE);
    if (isLanding || isTokenEntry || previewingDojo || request.cookies.has(DOJO_COOKIE)) {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL("/dojo", request.url));
  }

  /**
   * The door is the same shape: its own credential, its own cookie, and a
   * volunteer with no Firebase account who must never be sent to a Google
   * sign-in page. `/door` explains that the link is the way in, and
   * `/door/<token>` is how a session is established, so both stay open.
   *
   * An **organizer** reaching a door does it at `/admin/check-in`, which is
   * behind the ordinary staff guard below — this branch is only for passes.
   */
  if (pathname.startsWith("/door")) {
    const isLanding = pathname === "/door" || pathname === "/door/";
    const isTokenEntry = /^\/door\/[^/]+\/?$/.test(pathname);
    if (isLanding || isTokenEntry || request.cookies.has(DOOR_COOKIE)) {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL("/door", request.url));
  }

  const needsAuth = AUTHENTICATED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  if (!needsAuth) return NextResponse.next();

  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

  // An API caller wants a status code, not an HTML login page.
  if (pathname.startsWith("/api/")) {
    return Response.json({ error: "Not signed in" }, { status: 401 });
  }

  /**
   * Registrants and organizers have different front doors, and sending one to
   * the other's is a dead end rather than an inconvenience: `/login` is Google
   * sign-in for staff, and a competitor has no account there to sign in with.
   *
   * This is the path in the "view or change your registration" link at the
   * bottom of every confirmation email, followed weeks later by somebody whose
   * session cookie expired long ago — so it is the single most likely way for
   * anyone to arrive here signed out.
   */
  const registrant = pathname.startsWith("/register/");
  const login = new URL(registrant ? "/register/sign-in" : "/login", request.url);
  login.searchParams.set("from", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/api/admin/:path*",
    "/print/:path*",
    "/score/:path*",
    "/api/scoring/:path*",
    "/register/manage/:path*",
    "/dojo/:path*",
    "/door/:path*",
  ],
};
