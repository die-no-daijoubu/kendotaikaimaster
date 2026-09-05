import type { ActorKind, AuditLogEntry } from "@/types";

/**
 * Turning the audit log into words an organizer can read.
 *
 * Pure, and written against what the collection **actually holds** rather than
 * what its type suggests. One event's `audit` collection was 221 entries and
 * 619 KB of JSON — an average of 2.8 KB each — and reading it revealed four
 * things that every design decision below follows from:
 *
 * 1. **116 of the 221 are `schedule.update`.** The schedule editor saves itself,
 *    so a single afternoon of dragging divisions produced more than half the
 *    log. A newest-first list of raw entries is therefore useless: the one thing
 *    somebody is looking for sits under forty autosaves. Hence `collapseRuns`.
 * 2. **`changes[].from` and `.to` are frequently whole objects and arrays**, not
 *    scalars — the entire `blocks` array, both before and after. Rendering those
 *    verbatim is what makes the 2.8 KB average, and printing them would be a
 *    wall of JSON nobody reads. Hence `describeValue`, which summarises.
 * 3. **`to` is sometimes absent entirely.** `diff()` produces `to: undefined`
 *    for a field that was removed, and Firestore drops undefined on write. So
 *    "absent" is a real third state and must render as "removed", never as the
 *    string "undefined".
 * 4. **Some recorded changes are not changes.** `pace` going from
 *    `{enchoPct, fullPct, earlyPct}` to `{earlyPct, fullPct, enchoPct}` is the
 *    same three numbers in a different key order. `diff()` now compares
 *    order-insensitively so it stops happening, but a week of history already
 *    has them in it, so the renderer marks them rather than pretending.
 *
 * Nothing here reads or writes anything. The log is append-only and there is no
 * function in this file or anywhere else that removes an entry.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Comparing values
// ─────────────────────────────────────────────────────────────────────────────

/**
 * JSON with object keys sorted, recursively.
 *
 * Array order is left alone, because it is meaningful everywhere it appears in
 * this app — the order of schedule blocks on a court, of officials in the
 * program, of price items on the form.
 */
export function stableStringify(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

/** Deep equality that ignores object key order. See `stableStringify`. */
export function sameValue(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

/**
 * Field-level before/after, skipping anything that did not actually change.
 *
 * Structural comparison, and **order-insensitive about object keys**, which is
 * not a nicety. A real log holds 116 `schedule.update` entries, a good number
 * of which record `pace` changing from `{enchoPct, fullPct, earlyPct}` to
 * `{earlyPct, fullPct, enchoPct}` — the same three numbers, rebuilt by a React
 * component in a different key order. A raw `JSON.stringify` comparison calls
 * that a change, so the log filled up with entries recording nothing, and the
 * one real change in an afternoon was buried among forty that were not.
 *
 * Array order is still significant, because it is meaningful everywhere it
 * appears here — the order of schedule blocks, of officials, of price items.
 *
 * Lives in this pure file rather than beside `recordAudit`, which re-exports it,
 * so that `npm run verify:audit` can check the rule above without a Firestore.
 */
export function diff(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>
): AuditLogEntry["changes"] {
  const changes: NonNullable<AuditLogEntry["changes"]> = [];
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);

  for (const field of keys) {
    const from = before?.[field];
    const to = after[field];
    if (sameValue(from, to)) continue;
    changes.push({ field, from, to });
  }

  return changes;
}

/**
 * Two diffs from the same sitting, as one diff.
 *
 * A self-saving editor writes a diff against the state a second and a half ago.
 * Fold those together naively and the log says a nine-hour day was rearranged
 * by one block, which is worse than the 116 separate entries it replaces —
 * wrong rather than merely noisy. So the earliest `from` for a field wins and
 * the newest `to` does, which is what "one entry per sitting, holding the last
 * state" has to mean.
 *
 * A field that ends up back where it started drops out entirely: dragging a
 * division to court C and back again is not a change, however many saves it
 * took.
 */
export function mergeChanges(
  earlier: AuditLogEntry["changes"],
  later: AuditLogEntry["changes"]
): NonNullable<AuditLogEntry["changes"]> {
  const byField = new Map((earlier ?? []).map((change) => [change.field, change]));

  for (const change of later ?? []) {
    const first = byField.get(change.field);
    byField.set(change.field, first ? { ...first, to: change.to } : change);
  }

  return [...byField.values()].filter((change) => !sameValue(change.from, change.to));
}

// ─────────────────────────────────────────────────────────────────────────────
// What happened
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Broad buckets, for the filter an organizer actually wants.
 *
 * Not one option per action: there are thirty-odd action strings and nobody
 * opens this screen thinking "settings.shinpanMinRankValue.update". They think
 * "what did we change about somebody's registration" or "what happened to the
 * money".
 */
export type AuditGroup = "registrations" | "money" | "day" | "setup" | "dojos" | "system";

export const GROUP_LABEL: Record<AuditGroup, string> = {
  registrations: "Registrations",
  money: "Money",
  day: "The day",
  setup: "Tournament setup",
  dojos: "Dojos and teams",
  system: "System",
};

/**
 * Every action this app writes, in the words an organizer would use.
 *
 * Kept as an explicit map rather than derived from the dotted string, because
 * "settings.published.update" is not "Settings published update" — it is
 * "Changed what the public can see". Anything missing falls back to a tidied
 * version of the path, so a new action added elsewhere never renders blank.
 */
const ACTIONS: Record<string, { label: string; group: AuditGroup }> = {
  // Registrations
  "registration.created": { label: "Registered", group: "registrations" },
  "registration.created.comped": { label: "Registered as a guest", group: "registrations" },
  "registration.created.door": { label: "Registered at the door", group: "registrations" },
  "registration.claimed": { label: "Entry claimed by its registrant", group: "registrations" },
  "registration.dojo-entered": { label: "Entered by their dojo", group: "registrations" },
  "registration.dojo-entered.comped": { label: "Entered by their dojo as a guest", group: "registrations" },
  "registration.waiver-signed": { label: "Waiver signed", group: "registrations" },
  "registration.edited": { label: "Registration changed", group: "registrations" },
  "registration.cancelled": { label: "Cancelled, refund owed", group: "registrations" },
  "registration.withdrawn": { label: "Dropped, no refund", group: "registrations" },
  "registration.reinstated": { label: "Reinstated", group: "registrations" },
  "registration.team-assigned": { label: "Put on a team", group: "dojos" },
  "registration.sensei-table": { label: "Moved between the sensei table and a dojo", group: "registrations" },
  "registration.sensei-order": { label: "Re-seated the sensei table", group: "registrations" },
  "registration.flagged": { label: "Flagged by a dojo", group: "registrations" },
  "registration.flag-resolved": { label: "Flag dealt with", group: "registrations" },
  "registration.team-preference": { label: "Team preference changed by a dojo", group: "dojos" },
  "registrations.exported": { label: "Registrations exported to CSV", group: "registrations" },

  // Money
  "payment.captured": { label: "Payment taken", group: "money" },
  "payment.manual": { label: "Payment taken by hand", group: "money" },
  "invoice.sent": { label: "Invoice sent", group: "money" },
  "refund.recorded": { label: "Refund sent and recorded", group: "money" },
  "pricing.items.update": { label: "Prices changed", group: "money" },
  "pricing.waiver.update": { label: "Fee waiver changed", group: "money" },
  "pricing.paymentFee.update": { label: "Processor fee estimate changed", group: "money" },

  // The day
  "bracket.generated": { label: "Bracket drawn", group: "day" },
  "brackets.generated-all": { label: "Every bracket drawn", group: "day" },
  "bracket.swapped": { label: "Bracket places swapped", group: "day" },
  "bracket.published": { label: "Bracket published", group: "day" },
  "bracket.withdrawn": { label: "Bracket unpublished", group: "day" },
  "bracket.group.orderStated": { label: "Shunin settled a tied group", group: "day" },
  "bracket.group.orderCleared": { label: "Shunin's order removed", group: "day" },
  "match.scored": { label: "Match scored", group: "day" },
  "match.override": { label: "Result declared by an organizer", group: "day" },
  "match.override.cleared": { label: "Declared result withdrawn", group: "day" },
  "results.saved": { label: "Results changed", group: "day" },
  "schedule.update": { label: "Schedule changed", group: "day" },
  "shinpan.saved": { label: "Shinpan assignments changed", group: "day" },

  // Setup
  "settings.update": { label: "Configuration changed", group: "setup" },
  "settings.windows.update": { label: "Registration windows changed", group: "setup" },
  "settings.courts.update": { label: "Courts in use changed", group: "setup" },
  "settings.shinpanMinRankValue.update": { label: "Shinpan rank bar changed", group: "setup" },
  "settings.published.update": { label: "Changed what the public can see", group: "setup" },
  "division.update": { label: "Division changed", group: "setup" },
  "division.rules.update": { label: "Division format or times changed", group: "setup" },
  "division.delete": { label: "Division deleted", group: "setup" },
  "division.reassign": { label: "Entrants moved out of a division", group: "setup" },
  "officials.update": { label: "Officials changed", group: "setup" },

  // Dojos and teams
  "dojos.saved": { label: "Dojo records changed", group: "dojos" },
  "dojo.contact.promoted": { label: "Suggested contact accepted", group: "dojos" },
  "dojo.roster-link.issued": { label: "Roster link issued", group: "dojos" },
  "dojo.roster-link.rotated": { label: "Roster link replaced", group: "dojos" },
  "dojos.exported": { label: "Dojos exported to CSV", group: "dojos" },
  "roster.confirmed": { label: "Roster confirmed by a dojo", group: "dojos" },
  "teams.saved": { label: "Teams changed", group: "dojos" },

  // System
  "year.created": { label: "Year created", group: "system" },
  "year.activated": { label: "Year made active", group: "system" },
  "year.archived": { label: "Year archived", group: "system" },
  "staff.saved": { label: "Staff and roles changed", group: "system" },
  "rehearsal.start": { label: "Rehearsal year entered", group: "system" },
  "rehearsal.end": { label: "Rehearsal year left", group: "system" },
};

export function actionLabel(action: string): string {
  const known = ACTIONS[action];
  if (known) return known.label;
  // A tidied fallback, never a blank cell: "thing.some-action" → "Thing some
  // action". An entry with no action at all is a data fault and says so, rather
  // than rendering an empty row that looks like a broken table.
  const words = action.replace(/[.]/g, " ").replace(/-/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Unknown action";
}

export function actionGroup(action: string): AuditGroup {
  return ACTIONS[action]?.group ?? "system";
}

/** Every action seen in the log, grouped, for the filter. */
export function actionOptions(
  actions: string[]
): { group: AuditGroup; actions: { value: string; label: string }[] }[] {
  const byGroup = new Map<AuditGroup, { value: string; label: string }[]>();
  for (const action of [...new Set(actions)].sort()) {
    const group = actionGroup(action);
    const list = byGroup.get(group) ?? [];
    list.push({ value: action, label: actionLabel(action) });
    byGroup.set(group, list);
  }
  return (Object.keys(GROUP_LABEL) as AuditGroup[])
    .filter((g) => byGroup.has(g))
    .map((group) => ({
      group,
      actions: (byGroup.get(group) ?? []).sort((a, b) => a.label.localeCompare(b.label)),
    }));
}

export const ACTOR_KIND_LABEL: Record<ActorKind, string> = {
  staff: "Organizer",
  registrant: "Registrant",
  dojo: "Dojo rep",
  system: "The app",
  door: "Door volunteer",
};

// ─────────────────────────────────────────────────────────────────────────────
// What it happened to
// ─────────────────────────────────────────────────────────────────────────────

/** `"registrations/abc123"` → `{ collection: "registrations", id: "abc123" }`. */
export function parseTarget(target: string): { collection: string; id: string } {
  const slash = target.indexOf("/");
  if (slash < 0) return { collection: target, id: "" };
  return { collection: target.slice(0, slash), id: target.slice(slash + 1) };
}

const COLLECTION_LABEL: Record<string, string> = {
  registrations: "Registration",
  carts: "Payment",
  divisions: "Division",
  dojos: "Dojo",
  teams: "Teams",
  brackets: "Bracket",
  matches: "Match",
  shinpan: "Shinpan",
  officials: "Officials",
  settings: "Settings",
  meta: "Configuration",
  results: "Results",
  users: "Staff",
  tournaments: "Year",
};

/**
 * The target in words, resolving an id to a name where one is known.
 *
 * An id nobody has ever seen cannot tell an organizer what was changed, which is
 * the same reasoning behind `describeChanges` resolving division ids to division
 * names. Where the name is not available — a deleted division, a document from a
 * year that has been archived — it falls back to the collection and a short id
 * rather than pretending.
 */
export function targetLabel(target: string, names: Record<string, string> = {}): string {
  const { collection, id } = parseTarget(target);
  const noun = COLLECTION_LABEL[collection] ?? collection;

  if (!id) return noun;
  const name = names[target];
  if (name) return name;

  // `meta/settings`, `meta/schedule` — the id *is* the meaningful part.
  if (collection === "meta" || collection === "settings") return `${noun} · ${id}`;
  return `${noun} ${id.slice(0, 6)}…`;
}

// ─────────────────────────────────────────────────────────────────────────────
// What changed
// ─────────────────────────────────────────────────────────────────────────────

/** Field labels for the paths that reach the log as raw property names. */
const FIELD_LABEL: Record<string, string> = {
  blocks: "Running order",
  pace: "How matches end",
  startsAt: "Day starts",
  turnaroundMinutes: "Turnaround",
  enchoAllowanceMinutes: "Encho allowance",
  items: "Price list",
  days: "Event days",
  venues: "Venues",
  hotels: "Hotels",
  ageOptions: "Age question",
  registrationWindows: "Registration windows",
  courts: "Courts",
  published: "What the public can see",
  contacts: "Contacts",
  eligibility: "Eligibility",
  shiai: "Match rules",
  format: "Bracket shape",
  specialRules: "Special rules",
  createdAt: "Created",
  updatedAt: "Updated",
};

export function fieldLabel(field: string): string {
  const known = FIELD_LABEL[field];
  if (known) return known;
  // Already a label if it was written by `describeChanges` — "Individual
  // division", "Taking part as". Only camelCase paths need splitting.
  if (/[A-Z]/.test(field) && !field.includes(" ")) {
    const spaced = field.replace(/([A-Z])/g, " $1").toLowerCase().trim();
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }
  return field.charAt(0).toUpperCase() + field.slice(1);
}

/**
 * One value, short enough to sit in a table cell.
 *
 * The log's `changes` carry whole `blocks` arrays and nested settings objects,
 * so this summarises rather than prints: a count for a collection, key/value
 * pairs for a small object, and the value itself for a scalar. The full record
 * is still available — the screen offers the raw JSON behind a toggle — so
 * nothing is hidden, only folded.
 */
export function describeValue(value: unknown, maxLength = 90): string {
  const text = renderValue(value);
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function renderValue(value: unknown): string {
  if (value === undefined) return "not set";
  if (value === null) return "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value.trim() || "empty";

  if (Array.isArray(value)) {
    if (value.length === 0) return "nothing";
    // A list of plain strings is worth printing; a list of objects is not.
    if (value.every((v) => typeof v === "string" || typeof v === "number")) {
      return value.join(", ");
    }
    return `${value.length} item${value.length === 1 ? "" : "s"}`;
  }

  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== undefined
  );
  if (!entries.length) return "nothing";
  return entries
    .slice(0, 4)
    .map(([k, v]) => `${k} ${renderValue(v)}`)
    .join(", ");
}

export interface ChangeLine {
  field: string;
  label: string;
  from: string;
  to: string;
  /**
   * True when `from` and `to` are the same value in a different shape. Marked
   * rather than dropped: the entry exists, somebody pressed save, and silently
   * showing nothing would look like a rendering fault. New entries cannot
   * contain these — `diff()` compares order-insensitively — but a week of real
   * history does.
   */
  noop: boolean;
}

export function changeLines(changes: AuditLogEntry["changes"]): ChangeLine[] {
  return (changes ?? []).map((change) => ({
    field: change.field,
    label: fieldLabel(change.field),
    from: describeValue(change.from),
    to: describeValue(change.to),
    noop: sameValue(change.from, change.to),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Collapsing the autosaves
// ─────────────────────────────────────────────────────────────────────────────

/** Just enough of an entry to list it. `changes` is fetched on demand. */
export interface AuditSummary {
  id: string;
  actor: string;
  actorKind: ActorKind;
  action: string;
  target: string;
  note?: string;
  createdAt: string;
  /** Whether this entry has a `changes` array worth expanding. */
  hasChanges?: boolean;
}

export interface AuditRow extends AuditSummary {
  /** How many entries this row stands for. 1 for an ordinary one. */
  count: number;
  /** The oldest in the run. Equal to `createdAt` when `count` is 1. */
  oldestAt: string;
  /** Every id in the run, newest first, so the row can be opened up. */
  ids: string[];
}

/** Ten minutes. Long enough to cover a drag-and-drop session, short enough that
 * two separate sittings stay two rows. */
export const RUN_WINDOW_MS = 10 * 60 * 1000;

/**
 * Fold consecutive identical actions by one person into a single row.
 *
 * The schedule editor saves itself, and a real log has 116 `schedule.update`
 * entries in it — more than half of everything ever recorded — most of them
 * seconds apart while somebody dragged divisions between courts. Listing them
 * raw means the one entry that matters is on page three.
 *
 * A run is: same actor, same action, same target, and each entry within
 * `RUN_WINDOW_MS` of the one before it. Nothing is discarded — the row carries
 * every id and the screen can open it — and a toggle shows the unfolded list.
 *
 * Expects newest-first input and preserves that order.
 */
export function collapseRuns(
  entries: AuditSummary[],
  windowMs = RUN_WINDOW_MS
): AuditRow[] {
  const rows: AuditRow[] = [];

  for (const entry of entries) {
    const open = rows[rows.length - 1];
    const sameThing =
      open &&
      open.actor === entry.actor &&
      open.action === entry.action &&
      open.target === entry.target;

    // Input is newest-first, so the open row's oldest is the *later* timestamp.
    const gap = open ? Date.parse(open.oldestAt) - Date.parse(entry.createdAt) : Infinity;

    if (sameThing && Number.isFinite(gap) && gap >= 0 && gap <= windowMs) {
      open.count += 1;
      open.oldestAt = entry.createdAt;
      open.ids.push(entry.id);
      // A run is worth expanding if any entry in it is.
      open.hasChanges = open.hasChanges || entry.hasChanges;
      continue;
    }

    rows.push({ ...entry, count: 1, oldestAt: entry.createdAt, ids: [entry.id] });
  }

  return rows;
}

// ─────────────────────────────────────────────────────────────────────────────
// Filtering
// ─────────────────────────────────────────────────────────────────────────────

export interface AuditFilter {
  actor: string;
  action: string;
  group: string;
  target: string;
  search: string;
}

export const NO_AUDIT_FILTER: AuditFilter = {
  actor: "",
  action: "",
  group: "",
  target: "",
  search: "",
};

/**
 * Applied on the server, from the URL.
 *
 * The whole year's summaries are read and filtered here rather than in the
 * browser, for two reasons that pull the same way: the log is the one collection
 * with no natural bound — 221 entries in nine days of setup — and a filtered
 * audit view is exactly the kind of thing an organizer wants to send somebody a
 * link to.
 *
 * Deliberately *not* a Firestore query. Filtering by action and ordering by date
 * needs a composite index per filter combination, and this app has none; a
 * single `orderBy("createdAt")` uses the automatic single-field index. Reading
 * the year and narrowing in memory costs one document read per entry and no
 * index at all, which at these volumes is the better trade. Revisit if a year
 * ever holds tens of thousands.
 */
export function matchesAuditFilter(
  entry: AuditSummary,
  filter: AuditFilter,
  targetName?: string
): boolean {
  if (filter.actor && entry.actor !== filter.actor) return false;
  if (filter.action && entry.action !== filter.action) return false;
  if (filter.group && actionGroup(entry.action) !== filter.group) return false;
  if (filter.target && entry.target !== filter.target) return false;

  const needle = filter.search.trim().toLowerCase();
  if (needle) {
    const haystack = [
      entry.actor,
      actionLabel(entry.action),
      entry.action,
      entry.target,
      targetName ?? "",
      entry.note ?? "",
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(needle)) return false;
  }

  return true;
}

export function parseAuditFilter(
  params: URLSearchParams | Record<string, string | string[] | undefined>
): AuditFilter {
  const get = (key: string): string => {
    if (params instanceof URLSearchParams) return params.get(key) ?? "";
    const v = params[key];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };

  const group = get("group");
  return {
    actor: get("actor"),
    action: get("action"),
    group: group in GROUP_LABEL ? group : "",
    target: get("target"),
    search: get("q"),
  };
}

/** "3 minutes ago", "yesterday", "12 Aug". Relative near, absolute far. */
export function whenLabel(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return iso;

  const seconds = Math.round((now - then) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  // Beyond a fortnight a date is more use than a count of days. Sliced off the
  // ISO string rather than parsed — a Date here would render the wrong day for
  // anybody east or west of the server. See `lib/dates.ts`.
  return iso.slice(0, 10);
}
