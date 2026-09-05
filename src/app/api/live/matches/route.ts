import { getProgramContext } from "@/lib/program";
import { searchPublicMatches } from "@/lib/program-search";

/**
 * What `/next` polls every thirty seconds.
 *
 * **Open, unlike every other route under `/api`.** It is the only endpoint the
 * public program has, and guarding it would be guarding a page a stranger can
 * already read: everything it returns is `searchPublicMatches`' projection of
 * what `published.brackets` has already made public, and none of it is a stored
 * document. What keeps it safe is the reader, not a session — see the note on
 * `publicMatches` in `lib/publication.ts`.
 *
 * **The gate is re-read on every request, not captured at page load.** That is
 * the whole reason this is a route rather than data serialised into the client
 * component: an organizer who turns the brackets switch off at 11am, or takes a
 * division offline because it has reverted to paper, has to be obeyed by pages
 * that are already open in a hall. `searchPublicMatches` re-checks both, so the
 * worst case is thirty seconds of staleness rather than until somebody reloads.
 * A version of this that trusted a snapshot taken at first render would
 * reintroduce exactly the staleness `force-dynamic` was chosen to avoid on the
 * other public pages.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;

  // One of three, never a mixture — `pick` and `dojo` are identities chosen off
  // a list, `q` is free text. Reading them in this order means a caller cannot
  // widen its own request by sending two: the most precise one wins and the
  // rest are ignored.
  const selection = params.get("pick")
    ? { pick: params.get("pick") as string }
    : params.get("dojo")
      ? { dojo: params.get("dojo") as string }
      : { q: params.get("q") ?? "" };

  const context = await getProgramContext();
  const result = await searchPublicMatches(context, selection);

  return Response.json(result, {
    headers: {
      // Never cached, by anybody. A shared cache would keep serving after a
      // switch is thrown, and a private one would hold a live match's state
      // past the point it changed — which is the one thing a reader standing at
      // a court must not be shown.
      "Cache-Control": "no-store",
    },
  });
}
