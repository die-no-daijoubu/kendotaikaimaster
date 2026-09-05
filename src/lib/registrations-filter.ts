import type { RegistrationStatus } from "@/types";

/**
 * The one filter predicate behind both `/admin/registrations` and its CSV
 * export.
 *
 * It used to live only inside the table's browser component. Splitting it out
 * is what lets the export route apply *the same* "money outstanding" and
 * "flagged" definitions the screen shows, from a URL query string, without a
 * second implementation that can quietly disagree with the first.
 */

export type StatusFilter =
  | "all"
  | "confirmed"
  | "awaiting-payment"
  | "owing"
  // Entered by a club on an event that has each person sign for themselves,
  // and nobody has yet. Its own filter rather than a sort, because it is a
  // chase list: these are the people to email in the last week.
  | "unsigned"
  | "flagged"
  | "inactive";

export interface RegistrationFilterParams {
  search: string;
  status: StatusFilter;
  dojo: string;
  division: string;
  day: string;
}

export const ALL_REGISTRATION_FILTERS: RegistrationFilterParams = {
  search: "",
  status: "all",
  dojo: "",
  division: "",
  day: "",
};

/** The subset of a registration row that filtering needs. */
export interface FilterableRegistrationRow {
  name: string;
  email: string;
  dojoId: string;
  dojoLabel: string;
  divisionLabel: string;
  divisionIds: string[];
  dayIds: string[];
  status: RegistrationStatus;
  owedCents: number;
  flagCount: number;
  /** `needsWaiver` in `lib/dojo-entry.ts`, computed by the caller. */
  waiverOutstanding: boolean;
}

export function matchesRegistrationFilter(
  row: FilterableRegistrationRow,
  params: RegistrationFilterParams
): boolean {
  const needle = params.search.trim().toLowerCase();
  if (needle) {
    const haystack = `${row.name} ${row.email} ${row.dojoLabel} ${row.divisionLabel}`.toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  if (params.dojo && row.dojoId !== params.dojo) return false;
  if (params.division && !row.divisionIds.includes(params.division)) return false;
  if (params.day && !row.dayIds.includes(params.day)) return false;

  switch (params.status) {
    case "confirmed":
      return row.status === "confirmed";
    case "awaiting-payment":
      return row.status === "awaiting-payment";
    // Money outstanding is not the same as an unconfirmed registration: an
    // edit that added a day leaves a confirmed entrant owing a top-up, and
    // that is exactly the list somebody needs to chase.
    case "owing":
      return row.owedCents > 0;
    case "unsigned":
      return row.waiverOutstanding;
    case "flagged":
      return row.flagCount > 0;
    case "inactive":
      return row.status === "cancelled" || row.status === "withdrawn";
    default:
      return true;
  }
}

export function filterRegistrationRows<T extends FilterableRegistrationRow>(
  rows: T[],
  params: RegistrationFilterParams
): T[] {
  return rows.filter((row) => matchesRegistrationFilter(row, params));
}

const VALID_STATUS_FILTERS: readonly StatusFilter[] = [
  "all",
  "confirmed",
  "awaiting-payment",
  "owing",
  "flagged",
  "inactive",
];

/** Reads filter params off a URL query string, defaulting anything absent or malformed. */
export function parseRegistrationFilterParams(
  searchParams: URLSearchParams | Record<string, string | string[] | undefined>
): RegistrationFilterParams {
  const get = (key: string): string => {
    if (searchParams instanceof URLSearchParams) return searchParams.get(key) ?? "";
    const v = searchParams[key];
    return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
  };

  const status = get("status");
  return {
    search: get("search"),
    status: (VALID_STATUS_FILTERS as readonly string[]).includes(status)
      ? (status as StatusFilter)
      : "all",
    dojo: get("dojo"),
    division: get("division"),
    day: get("day"),
  };
}
