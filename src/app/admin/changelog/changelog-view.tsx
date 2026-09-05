"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Filter, Layers, Loader2, Search, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ACTOR_KIND_LABEL,
  GROUP_LABEL,
  actionGroup,
  actionLabel,
  actionOptions,
  parseTarget,
  targetLabel,
  whenLabel,
  type AuditFilter,
  type AuditGroup,
  type AuditRow,
} from "@/lib/audit-render";
import { cn } from "@/lib/utils";

import { loadAuditEntryAction, type EntryDetail } from "./actions";

/**
 * The log, as a list somebody can work through.
 *
 * Two things this screen does that a naive list would not, both forced by what
 * the real collection turned out to contain:
 *
 * 1. **Runs of identical autosaves are folded into one row.** The schedule
 *    editor saves itself, and 116 of a real log's 221 entries are
 *    `schedule.update` — most of them seconds apart while somebody dragged
 *    divisions between courts. Unfolded, the one entry that matters is on page
 *    three. "Show every entry" turns it off.
 * 2. **A diff is fetched when a row is opened**, never with the list. `changes`
 *    is 2.8 KB per entry against 150 bytes for the summary.
 *
 * Filters live in the URL and are applied on the server, so a filtered view is a
 * link somebody can send — `?target=registrations/abc` is a permanent link to
 * everything that ever happened to one person. That is worth the round trip on a
 * screen nobody edits in.
 */

export interface Totals {
  all: number;
  matched: number;
  shown: number;
  capped: boolean;
}

export function ChangelogView({
  rows,
  names,
  filter,
  expanded,
  everyEntry,
  totals,
  actors,
  actions,
}: {
  rows: AuditRow[];
  names: Record<string, string>;
  filter: AuditFilter;
  expanded: string;
  everyEntry: boolean;
  totals: Totals;
  actors: { value: string; label: string; count: number }[];
  actions: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [search, setSearch] = React.useState(filter.search);

  /** One place that writes the URL, so every control behaves the same. */
  const go = React.useCallback(
    (patch: Record<string, string>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      // Opening a row is per-row state; changing a filter should not keep an id
      // from a list that no longer contains it.
      if (!("expand" in patch)) next.delete("expand");
      const qs = next.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname);
    },
    [params, pathname, router]
  );

  const groups = actionOptions(actions);
  const filtering = Boolean(
    filter.actor || filter.action || filter.group || filter.target || filter.search
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative min-w-56 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: search });
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="A name, an action, a reason — then Enter"
            className="h-8 pl-8"
            aria-label="Search the changelog"
          />
        </form>

        <Picker
          value={filter.group}
          onChange={(v) => go({ group: v, action: "" })}
          options={[
            { value: "", label: "Everything" },
            ...(Object.keys(GROUP_LABEL) as AuditGroup[]).map((g) => ({
              value: g,
              label: GROUP_LABEL[g],
            })),
          ]}
        />

        <select
          value={filter.action}
          onChange={(e) => go({ action: e.target.value, group: "" })}
          aria-label="Action"
          className="h-8 max-w-56 rounded-md border border-input bg-background px-2 text-xs focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <option value="">Any action</option>
          {groups.map((g) => (
            <optgroup key={g.group} label={GROUP_LABEL[g.group]}>
              {g.actions.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <Picker
          value={filter.actor}
          onChange={(v) => go({ actor: v })}
          options={[
            { value: "", label: "Anyone" },
            ...actors.map((a) => ({ value: a.value, label: `${a.label} (${a.count})` })),
          ]}
        />

        <Button
          variant={everyEntry ? "default" : "outline"}
          size="xs"
          onClick={() => go({ all: everyEntry ? "" : "1" })}
        >
          <Layers className="size-3" />
          {everyEntry ? "Folding autosaves" : "Show every entry"}
        </Button>

        {filtering && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              router.push(pathname);
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
          >
            <X className="size-3" />
            Clear
          </button>
        )}
      </div>

      {filter.target && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-2.5 text-xs">
          <Filter className="size-3.5 shrink-0" />
          <span>
            Only <strong>{targetLabel(filter.target, names)}</strong> — everything that has ever
            happened to it.
          </span>
          <button
            type="button"
            onClick={() => go({ target: "" })}
            className="underline underline-offset-4"
          >
            Show everything
          </button>
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        {totals.matched === totals.all
          ? `${totals.all} ${totals.all === 1 ? "entry" : "entries"}`
          : `${totals.matched} of ${totals.all} entries`}
        {!everyEntry && rows.length < totals.shown && (
          <> · {rows.length} rows, autosaves folded</>
        )}
        {totals.capped && <> · showing the newest 200 — narrow it to see further back</>}
      </p>

      {rows.length === 0 ? (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          {totals.all === 0
            ? "Nothing has been recorded for this year yet."
            : "Nothing matches those filters."}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((row) => (
            <EntryRow
              key={row.id}
              row={row}
              names={names}
              open={expanded === row.id}
              onToggle={() => go({ expand: expanded === row.id ? "" : row.id })}
              onFilterTarget={() => go({ target: row.target })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function EntryRow({
  row,
  names,
  open,
  onToggle,
  onFilterTarget,
}: {
  row: AuditRow;
  names: Record<string, string>;
  open: boolean;
  onToggle: () => void;
  onFilterTarget: () => void;
}) {
  const [detail, setDetail] = React.useState<EntryDetail | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [raw, setRaw] = React.useState(false);
  const asked = React.useRef(false);

  React.useEffect(() => {
    if (!open || asked.current) return;
    asked.current = true;
    setLoading(true);
    loadAuditEntryAction(row.id)
      .then(setDetail)
      .catch((err: unknown) =>
        setDetail({ ok: false, error: err instanceof Error ? err.message : String(err) })
      )
      .finally(() => setLoading(false));
  }, [open, row.id]);

  const { collection, id } = parseTarget(row.target);
  const label = targetLabel(row.target, names);
  const group = actionGroup(row.action);

  return (
    <li className="px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <button
          type="button"
          onClick={onToggle}
          className="flex min-w-60 flex-1 items-start gap-2 text-left"
          aria-expanded={open}
        >
          <ChevronDown
            className={cn(
              "mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180"
            )}
          />
          <span className="min-w-0">
            <span className="font-medium">{actionLabel(row.action)}</span>
            {row.count > 1 && (
              <Badge variant="outline" className="ml-2 font-normal">
                ×{row.count}
              </Badge>
            )}
            <span className="block text-xs text-muted-foreground">
              {row.actor}
              {row.actorKind !== "staff" && ` · ${ACTOR_KIND_LABEL[row.actorKind]}`}
            </span>
          </span>
        </button>

        <span className="min-w-40 text-xs">
          {/* A link to the thing itself where one exists, and a filter to its
              history either way. "What else happened to this person" is the
              question this screen gets opened with. */}
          {collection === "registrations" && id ? (
            <Link
              href={`/admin/registrations/${id}`}
              className="underline-offset-4 hover:underline"
            >
              {label}
            </Link>
          ) : (
            <span>{label}</span>
          )}
          <button
            type="button"
            onClick={onFilterTarget}
            className="block text-muted-foreground underline-offset-4 hover:underline"
          >
            just this
          </button>
        </span>

        <span className="shrink-0 text-right text-xs text-muted-foreground">
          <span title={row.createdAt}>{whenLabel(row.createdAt)}</span>
          {row.count > 1 && (
            <span className="block" title={row.oldestAt}>
              over {spanLabel(row.oldestAt, row.createdAt)}
            </span>
          )}
          <Badge variant="outline" className="mt-0.5 font-normal">
            {GROUP_LABEL[group]}
          </Badge>
        </span>
      </div>

      {row.note && (
        <p className="mt-1 pl-6 text-xs text-muted-foreground">{row.note}</p>
      )}

      {open && (
        <div className="mt-2 space-y-2 pl-6">
          {row.count > 1 && (
            <p className="text-xs text-muted-foreground">
              This row stands for {row.count} saves in a row. The detail below is the newest of
              them; &ldquo;Show every entry&rdquo; above lists them all.
            </p>
          )}

          {loading && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              Loading what changed…
            </p>
          )}

          {detail?.ok === false && <p className="text-xs text-destructive">{detail.error}</p>}

          {detail?.ok && detail.lines.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No field-level detail was recorded for this one — the note above is what there is.
            </p>
          )}

          {detail?.ok && detail.lines.length > 0 && (
            <table className="w-full text-xs">
              <tbody className="divide-y">
                {detail.lines.map((line) => (
                  <tr key={line.field}>
                    <td className="w-40 py-1 pr-3 align-top text-muted-foreground">
                      {line.label}
                    </td>
                    <td className="py-1">
                      {line.noop ? (
                        <span className="text-muted-foreground">
                          {/* Explained rather than hidden: the entry exists,
                              somebody pressed save, and showing nothing would
                              look like a rendering fault. */}
                          no visible change — the same value, stored differently
                        </span>
                      ) : (
                        <>
                          <span className="text-muted-foreground line-through">{line.from}</span>
                          <span aria-hidden> → </span>
                          <span className="sr-only"> changed to </span>
                          <strong>{line.to}</strong>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {detail?.ok && (
            <>
              <button
                type="button"
                onClick={() => setRaw((r) => !r)}
                className="text-xs text-muted-foreground underline underline-offset-4"
              >
                {raw ? "Hide the record as stored" : "Show the record as stored"}
              </button>
              {raw && (
                <pre className="max-h-80 overflow-auto rounded-md border bg-muted/40 p-2 text-[11px] leading-snug">
                  {detail.raw}
                </pre>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** "4 minutes", "2 hours" — how long a folded run of saves went on for. */
function spanLabel(from: string, to: string): string {
  const ms = Math.abs(Date.parse(to) - Date.parse(from));
  if (!Number.isFinite(ms)) return "a while";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/**
 * A plain `<select>`, not the Base UI one — the same reasoning as the
 * registrations table's filters: these are filters over a list, not form fields,
 * and a native control is keyboard-searchable and needs no portal.
 */
function Picker({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-48 rounded-md border border-input bg-background px-2 text-xs focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
