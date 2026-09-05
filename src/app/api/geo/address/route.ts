import { lookupAddress } from "@/lib/geocode";
import { requireSession } from "@/lib/roles";
import { guardResponse } from "@/lib/roles";

/**
 * Address suggestions for the address fields.
 *
 * Guarded by `requireSession` rather than `requireAdmin`, because the
 * registration form uses it too and a registrant is not staff. It is *not*
 * open: geocoding is billed per request, and an unauthenticated endpoint that
 * proxies a paid API is somebody else's free geocoder within a week.
 *
 * Nothing is written and nothing is logged. The query is a half-typed street
 * address — recording it would build a list of competitors' home addresses in
 * a second place, for no reason.
 */
export async function GET(request: Request) {
  const guard = await requireSession();
  if (!guard.ok) return guardResponse(guard);

  const params = new URL(request.url).searchParams;
  const query = params.get("q") ?? "";
  // Anything other than the exact string is "none" — a caller cannot widen its
  // own request into something unexpected.
  const bias = params.get("bias") === "local" ? "local" : "none";
  const results = await lookupAddress(query, bias);

  return Response.json(
    { results },
    {
      headers: {
        // Private: these are keyed to what one person is typing, and a shared
        // cache would serve one registrant's address to the next.
        "Cache-Control": "private, max-age=300",
      },
    }
  );
}
