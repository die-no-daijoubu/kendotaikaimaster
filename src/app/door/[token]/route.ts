import { NextResponse, type NextRequest } from "next/server";

import { getTournamentYear } from "@/lib/config";
import { DOOR_COOKIE, DOOR_COOKIE_OPTIONS, verifyDoorToken } from "@/lib/door-session";
import { createDoorCookie } from "@/lib/door-token";
import { absoluteUrl } from "@/lib/urls";

/**
 * Where a door pass link lands.
 *
 * A **Route Handler**, not a page, for the reason `/dojo/[token]` is one: Next
 * only permits setting a cookie from a Route Handler or a Server Action, and a
 * page that calls `cookies().set()` throws at request time — a 500 on the first
 * link a volunteer ever opens, five minutes before doors.
 *
 * Trading the token for a session also gets it out of the address bar, which
 * matters more here than it does for a roster link: a door pass is opened on a
 * borrowed phone, in a hall, and screenshotted by whoever is asked for help.
 *
 * A malformed, unknown, revoked and expired token all fail identically.
 *
 * **Both redirects are built from `absoluteUrl`, never `request.url`.** On App
 * Hosting the container is behind a proxy and `request.url` is the address it is
 * listening on, so `new URL("/door/shift", request.url)` produces a `Location`
 * of `https://0.0.0.0:8080/…` and the link dies on `ERR_ADDRESS_INVALID`. That
 * cost a deploy cycle once already on `/dojo/[token]`.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const year = await getTournamentYear();

  const verified = await verifyDoorToken(year, decodeURIComponent(token));

  if (!verified) {
    return NextResponse.redirect(await absoluteUrl("/door?pass=invalid"));
  }

  const response = NextResponse.redirect(await absoluteUrl("/door/shift"));
  response.cookies.set(
    DOOR_COOKIE,
    createDoorCookie(verified.pass.id, year, new Date(verified.pass.expiresAt).getTime()),
    DOOR_COOKIE_OPTIONS
  );
  return response;
}
