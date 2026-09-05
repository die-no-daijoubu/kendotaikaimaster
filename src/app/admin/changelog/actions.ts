"use server";

import { getAuditEntry } from "@/lib/audit-admin";
import { changeLines, type ChangeLine } from "@/lib/audit-render";
import { getTournamentYear } from "@/lib/config";
import { requireAdmin } from "@/lib/roles";

/**
 * One entry's diff, fetched when somebody opens a row.
 *
 * Separate from the page load because `changes` is where the weight is: the log
 * averages 2.8 KB per entry against about 150 bytes for the fields the list
 * needs, almost all of it schedule blocks recorded twice. Loading every diff to
 * render a list would ship 619 KB to draw two hundred rows, and nobody opens more
 * than a handful.
 *
 * There is deliberately no counterpart that writes or deletes. The log is
 * append-only: an organizer who can erase the record of what they changed has a
 * record worth nothing.
 */
export type EntryDetail =
  | { ok: true; lines: ChangeLine[]; raw: string }
  | { ok: false; error: string };

export async function loadAuditEntryAction(id: unknown): Promise<EntryDetail> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };
  if (typeof id !== "string" || !id) return { ok: false, error: "Missing entry" };

  const year = await getTournamentYear();
  const entry = await getAuditEntry(year, id);
  if (!entry) return { ok: false, error: "That entry could not be found." };

  return {
    ok: true,
    lines: changeLines(entry.changes),
    /**
     * The record as stored, offered behind a toggle.
     *
     * `describeValue` summarises a fifty-block schedule array as "50 items",
     * which is right for a table cell and wrong for the one person who needs to
     * know exactly what the fifth block's court was. Nothing is hidden by
     * folding it, only folded.
     */
    raw: JSON.stringify(entry, null, 2),
  };
}
