import Link from "next/link";
import { getAuditSummaries, getTargetNames } from "@/lib/audit-admin";
import {
  collapseRuns,
  matchesAuditFilter,
  parseAuditFilter,
  type AuditSummary,
} from "@/lib/audit-render";
import { getTournamentYear } from "@/lib/config";
import { requireAdmin } from "@/lib/roles";
import { ChangelogView } from "./changelog-view";

export const metadata = { title: "Changelog" };
export const dynamic = "force-dynamic";

/** A page of matches. Beyond this, narrow it — that is what the filters are for. */
const PAGE = 200;

/**
 * Everything anybody has changed, newest first.
 *
 * The collection has been written to since the first commit and read by nothing
 * until now, so this page is the first sight anyone has had of nine
 * days of real history — 221 entries when it was built.
 *
 * **Filtering happens here, from the URL, not in the browser.** Two reasons
 * pulling the same way: the log is the one collection with no natural bound, and
 * a filtered audit view is exactly the sort of thing an organizer wants to send
 * somebody a link to. `?target=registrations/abc` is a permanent link to
 * everything that ever happened to one person.
 *
 * It is deliberately not a Firestore query either. Filtering by action *and*
 * ordering by date needs a composite index per combination and this project has
 * none; a single `orderBy("createdAt")` uses the automatic single-field index.
 * Reading the year and narrowing in memory costs one document read per entry and
 * no index at all — see the note on `matchesAuditFilter`.
 *
 * Admin, not viewer: the entries resolve to people's names and carry the reasons
 * an organizer typed for cancelling somebody.
 */
export default async function ChangelogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const params = await searchParams;
  const filter = parseAuditFilter(params);
  const expanded = typeof params.expand === "string" ? params.expand : "";
  const everyEntry = params.all === "1";

  const year = await getTournamentYear();
  const all = await getAuditSummaries(year);

  /**
   * Names are resolved *before* filtering, so a search for "Watanabe" finds the
   * entries whose target is her registration id. Only the targets that appear in
   * the log are fetched, and only their name fields.
   */
  const names = await getTargetNames(
    year,
    all.map((e) => e.target)
  );

  const matched = all.filter((e) => matchesAuditFilter(e, filter, names[e.target]));
  const rows = everyEntry
    ? matched.slice(0, PAGE).map((e) => ({ ...e, count: 1, oldestAt: e.createdAt, ids: [e.id] }))
    : collapseRuns(matched).slice(0, PAGE);

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Changelog</h1>
        <p className="text-sm text-muted-foreground">
          Every change anybody has made to {year} — what changed, who changed it and when. It has
          been recorded since the first day and nothing can delete from it. For what triggers an
          email, see{" "}
          <Link href="/admin/info" className="underline">
            System info
          </Link>
          .
        </p>
      </header>

      <ChangelogView
        rows={rows}
        names={names}
        filter={filter}
        expanded={expanded}
        everyEntry={everyEntry}
        totals={{
          all: all.length,
          matched: matched.length,
          shown: rows.reduce((sum, r) => sum + r.count, 0),
          capped: matched.length > PAGE,
        }}
        actors={actorsOf(all)}
        actions={all.map((e) => e.action)}
      />
    </main>
  );
}

/** Who has ever done anything, most active first. */
function actorsOf(entries: AuditSummary[]): { value: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.actor, (counts.get(entry.actor) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([actor, count]) => ({ value: actor, label: actor, count }));
}
