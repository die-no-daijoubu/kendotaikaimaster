import type { IsoTimestamp, RegistrationStatus } from "@/types";

/**
 * How the registrations list is narrowed and ordered — the one filter
 * predicate behind both `/admin/registrations` and its CSV export, and the
 * comparators the screen offers.
 *
 * The filter used to live only inside the table's browser component. Splitting
 * it out is what lets the export route apply *the same* "money outstanding" and
 * "flagged" definitions the screen shows, from a URL query string, without a
 * second implementation that can quietly disagree with the first. The sort
 * followed it here for the weaker but real reason that a comparator with a
 * tie-break rule is a decision, and one in a `"use client"` file is a decision
 * the pure checks cannot reach.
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

// ─────────────────────────────────────────────────────────────────────────────
// Order
// ─────────────────────────────────────────────────────────────────────────────

export type SortOrder = "newest" | "oldest" | "name";

/** What ordering needs. `name` is the whole displayed name, surname included. */
export interface SortableRegistrationRow {
  /**
   * When the entry was **first submitted**, never when it was last edited. An
   * edit weeks later must not move somebody back to the top of a list whose
   * whole purpose is "what has arrived since I last looked".
   */
  createdAt: IsoTimestamp;
  lastName: string;
  name: string;
}

/**
 * The orders `/admin/registrations` offers, and what happens when they tie.
 *
 * `newest` is the screen's default. What an organizer opens it to see while
 * registration is open is what has just come in; a particular name is found
 * through the search box, which does not need the table sorted to work.
 *
 * A family registers in one submission, so several rows share a `createdAt` to
 * the millisecond. Falling back to the surname keeps those together and in a
 * fixed order rather than leaving them to whatever order the database returned,
 * which is what would otherwise let a row appear to move between reloads.
 * ISO-8601 timestamps compare correctly as strings, so no `Date` is parsed here.
 */
export const REGISTRATION_SORTS: Record<
  SortOrder,
  (a: SortableRegistrationRow, b: SortableRegistrationRow) => number
> = {
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt) || byName(a, b),
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt) || byName(a, b),
  name: byName,
};

function byName(a: SortableRegistrationRow, b: SortableRegistrationRow): number {
  return a.lastName.localeCompare(b.lastName) || a.name.localeCompare(b.name);
}

/** Sorted into a new array, so a caller's rows are never reordered underneath it. */
export function sortRegistrationRows<T extends SortableRegistrationRow>(
  rows: T[],
  order: SortOrder
): T[] {
  return [...rows].sort(REGISTRATION_SORTS[order]);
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
