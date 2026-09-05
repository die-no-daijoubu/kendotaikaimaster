import { BRAND } from "@/lib/branding";
import "server-only";

/**
 * Address lookup, behind one interface.
 *
 * **Server-side on purpose.** A geocoding key in the browser is a key anybody
 * can lift out of the network tab and spend, and Places is billed per request.
 * The browser calls `/api/geo/address`; only this file talks to a provider.
 *
 * Two providers, chosen by what is configured:
 *
 *   - **Google Places**, when `GOOGLE_MAPS_API_KEY` is set. The right answer:
 *     the project already lives on Google Cloud, the data is good for US
 *     addresses, and it is what the venues and hotels here actually are.
 *   - **US Census** then **Nominatim** otherwise, so the feature works properly
 *     today without anybody buying anything.
 *
 * The Census geocoder is the important half of that fallback, and it is tried
 * first. It is a free US government API with no key, and its US street-level
 * coverage is far better than OpenStreetMap's: given a complete street
 * address, Census returns it exactly where Nominatim returns nothing at all,
 * and given a partial one whose town name exists in several states it answers
 * with the wrong state's town of that name. It only knows the United States
 * and only matches reasonably complete addresses, which is why Nominatim still
 * runs when Census finds nothing: partial queries, venue names and anywhere
 * outside the US.
 *
 * Running Nominatim only on a Census miss is also what keeps this inside its
 * usage policy — it asks for at most one request a second and specifically
 * discourages autocomplete, and most US lookups now never reach it.
 *
 * **Typing always wins.** `AddressField` is a plain controlled input; a
 * suggestion overwrites it and nothing else does. Nobody is ever blocked from
 * entering an address a provider has not heard of.
 */

import type { AddressCandidate } from "@/types";

export type { AddressCandidate };

const KEY = process.env.GOOGLE_MAPS_API_KEY;

export const geocodeProvider = KEY ? "google" : "census+nominatim";

/**
 * A tiny in-process cache and a floor on how often Nominatim is called.
 *
 * Both exist to keep the fallback provider inside its usage policy. The cache
 * is per-instance and unbounded-ish by design — an admin types the same
 * half-address repeatedly as they correct it, and those repeats are most of the
 * traffic.
 */
const cache = new Map<string, { at: number; results: AddressCandidate[] }>();
const CACHE_MS = 10 * 60_000;
const MIN_GAP_MS = 1_100;
let lastCall = 0;

/**
 * Whether to prefer results near the tournament.
 *
 * `local` for venues and hotels, which are always within an hour of the hall —
 * without it a street name that exists in more than one nearby town comes back
 * as the wrong town's, which is a real address and not the one meant.
 *
 * `none` for a competitor's home address. Entrants travel from across the
 * region and from abroad; biasing those toward the host city would bury the
 * correct answer under the streets of the same name near the hall. A bias, not
 * a filter, either way — nothing is excluded.
 */
export type GeoBias = "local" | "none";

/**
 * The box `local` prefers. Used to prefer, never to restrict.
 *
 * **Change this if your event is not in the north-eastern United States.** It
 * is a default, and a wrong one costs ranking rather than correctness: with
 * `bounded=0` a correct address outside the box still comes back, just lower
 * down the list. Nothing warns you — the suggestions simply get worse.
 */
const LOCAL_BOX = { west: -74.5, south: 40.5, east: -69.0, north: 45.5 };
const LOCAL_CENTRE = { latitude: 42.2, longitude: -71.1 };

export async function lookupAddress(
  query: string,
  bias: GeoBias = "none"
): Promise<AddressCandidate[]> {
  const q = query.trim();
  // Below four characters every provider returns the whole country, which is
  // requests spent to show somebody a list they cannot use.
  if (q.length < 4) return [];

  const key = `${geocodeProvider}:${bias}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.results;

  try {
    let results: AddressCandidate[];
    if (KEY) {
      results = await google(q, KEY, bias);
    } else {
      // Census first: better US data, no key, no rate limit worth worrying
      // about. Nominatim only when it comes back empty — a partial query, a
      // venue by name, or an address outside the United States.
      results = await census(q);
      if (!results.length) results = await nominatim(q, bias);
    }
    cache.set(key, { at: Date.now(), results });
    if (cache.size > 500) cache.clear();
    return results;
  } catch {
    // An address field that stops accepting typing because a third party is
    // down is worse than one with no suggestions. The caller keeps whatever
    // was typed.
    return [];
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Google Places
// ─────────────────────────────────────────────────────────────────────────────

interface GooglePlace {
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  addressComponents?: { longText?: string; shortText?: string; types?: string[] }[];
}

async function google(
  query: string,
  key: string,
  bias: GeoBias
): Promise<AddressCandidate[]> {
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      // Field mask is required, and it is also the bill: asking for fewer
      // fields moves the request to a cheaper tier.
      "X-Goog-FieldMask":
        "places.formattedAddress,places.location,places.addressComponents",
    },
    body: JSON.stringify({
      textQuery: query,
      maxResultCount: 6,
      languageCode: "en",
      // `locationBias`, not `locationRestriction` — a competitor from Montreal
      // must still be findable.
      ...(bias === "local"
        ? { locationBias: { circle: { center: LOCAL_CENTRE, radius: 120_000 } } }
        : {}),
    }),
    signal: AbortSignal.timeout(5_000),
  });

  if (!response.ok) throw new Error(`Places ${response.status}`);
  const data = (await response.json()) as { places?: GooglePlace[] };

  return (data.places ?? []).map((place) => {
    const part = (type: string, short = false) => {
      const c = place.addressComponents?.find((component) => component.types?.includes(type));
      return (short ? c?.shortText : c?.longText) ?? undefined;
    };
    const number = part("street_number");
    const route = part("route");

    return {
      formatted: place.formattedAddress ?? "",
      ...(route ? { street: [number, route].filter(Boolean).join(" ") } : {}),
      ...(part("locality") ? { city: part("locality") } : {}),
      ...(part("administrative_area_level_1", true)
        ? { state: part("administrative_area_level_1", true) }
        : {}),
      ...(part("postal_code") ? { postalCode: part("postal_code") } : {}),
      ...(part("country", true) ? { country: part("country", true) } : {}),
      ...(place.location?.latitude != null
        ? { lat: place.location.latitude, lon: place.location.longitude }
        : {}),
    } satisfies AddressCandidate;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// US Census geocoder
// ─────────────────────────────────────────────────────────────────────────────

interface CensusMatch {
  matchedAddress?: string;
  coordinates?: { x?: number; y?: number };
  addressComponents?: Record<string, string>;
}

/**
 * Census returns everything in capitals — "100 EXAMPLE RD, SPRINGFIELD, MA" — and
 * a receipt that shouts at the reader is a receipt somebody retypes. Lowercased
 * and re-capitalised per word, leaving short all-caps tokens alone so MA stays
 * MA and NW stays NW.
 */
function titleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(Nw|Ne|Sw|Se)\b/g, (s) => s.toUpperCase());
}

async function census(query: string): Promise<AddressCandidate[]> {
  const url = new URL(
    "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
  );
  url.searchParams.set("address", query);
  // "Current" rather than a dated vintage: this is the live address file.
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("format", "json");

  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`Census ${response.status}`);
  const data = (await response.json()) as { result?: { addressMatches?: CensusMatch[] } };

  return (data.result?.addressMatches ?? []).slice(0, 6).map((match) => {
    const c = match.addressComponents ?? {};
    // The street is everything before the first comma of `matchedAddress`.
    // Rebuilding it from the components means reassembling six optional parts
    // (pre-direction, pre-type, suffix qualifier…) in the right order, which is
    // exactly what `matchedAddress` has already done.
    const street = titleCase((match.matchedAddress ?? "").split(",")[0] ?? "");
    const city = c.city ? titleCase(c.city) : undefined;
    const state = c.state?.toUpperCase();
    const zip = c.zip;

    return {
      formatted: [street, city, [state, zip].filter(Boolean).join(" ")]
        .filter(Boolean)
        .join(", "),
      ...(street ? { street } : {}),
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      ...(zip ? { postalCode: zip } : {}),
      country: "US",
      ...(match.coordinates?.y != null
        ? { lat: match.coordinates.y, lon: match.coordinates.x }
        : {}),
    } satisfies AddressCandidate;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Nominatim (OpenStreetMap)
// ─────────────────────────────────────────────────────────────────────────────

interface NominatimResult {
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: Record<string, string>;
}

async function nominatim(query: string, bias: GeoBias): Promise<AddressCandidate[]> {
  // Serialised to at most one call every 1.1s, per the usage policy. Requests
  // that arrive inside the gap wait rather than being dropped — an organizer
  // typing sees a beat of latency, which is the correct trade against getting
  // the whole app blocked.
  const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastCall));
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "6");
  if (bias === "local") {
    // `bounded=0` makes the viewbox a preference rather than a filter, so a
    // correct address outside the box still comes back — just lower down.
    url.searchParams.set(
      "viewbox",
      `${LOCAL_BOX.west},${LOCAL_BOX.north},${LOCAL_BOX.east},${LOCAL_BOX.south}`
    );
    url.searchParams.set("bounded", "0");
  }

  const response = await fetch(url, {
    headers: {
      // The policy requires a real identifying User-Agent with a way to make
      // contact. A default fetch UA is what gets an app banned.
      "User-Agent": `${BRAND.name}/1.0 (${process.env.APP_BASE_URL ?? "https://example.org"})`,
      "Accept-Language": "en",
    },
    signal: AbortSignal.timeout(5_000),
  });

  if (!response.ok) throw new Error(`Nominatim ${response.status}`);
  const data = (await response.json()) as NominatimResult[];

  return data.map((result) => {
    const a = result.address ?? {};
    const street = [a.house_number, a.road].filter(Boolean).join(" ");
    const city = a.city ?? a.town ?? a.village ?? a.hamlet;

    return {
      formatted: result.display_name ?? "",
      ...(street ? { street } : {}),
      ...(city ? { city } : {}),
      ...(a.state ? { state: a.state } : {}),
      ...(a.postcode ? { postalCode: a.postcode } : {}),
      ...(a.country_code ? { country: a.country_code.toUpperCase() } : {}),
      ...(result.lat ? { lat: Number(result.lat), lon: Number(result.lon) } : {}),
    } satisfies AddressCandidate;
  });
}
