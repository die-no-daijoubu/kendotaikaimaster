import { getTournamentYear } from "@/lib/config";
import { getDojosWithCounts } from "@/lib/dojos";
import { requireAdmin } from "@/lib/roles";
import { viewAsDojoId } from "@/lib/view-as-session";
import { DojosEditor, type DojoRow } from "./dojos-editor";
import { ViewAsDojoPicker } from "./view-as-dojo-picker";

export const metadata = { title: "Dojos" };
export const dynamic = "force-dynamic";

/**
 * Dojo records, contacts and the roster portal.
 *
 * The contacts are the interesting part, and they are not merely who
 * *receives* the link — they **are** the access list. A rep signs in with
 * their own address and is let in if it appears here. So this screen is an
 * access-control surface rather than an address book, and it is written to
 * make that visible rather than hide it behind a friendlier framing.
 */
export default async function DojosPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const dojos = await getDojosWithCounts(year);
  // Admin only — `viewAsDojoId()` resolves to null for everybody else, so
  // staff never see the control at all.
  const isAdmin = guard.session.staff!.role === "admin";
  const previewingDojo = isAdmin ? await viewAsDojoId() : null;

  const rows: DojoRow[] = dojos.map((dojo) => ({
    id: dojo.id,
    name: dojo.name,
    abbrev: dojo.abbrev,
    contacts: dojo.contacts ?? [],
    suggestedContacts: dojo.suggestedContacts ?? [],
    provisional: dojo.provisional ?? false,
    entrantCount: dojo.entrantCount,
    confirmedCount: dojo.confirmedCount,
    registrationCount: dojo.registrationCount,
    ...(dojo.rosterConfirmedAt ? { rosterConfirmedAt: dojo.rosterConfirmedAt } : {}),
    ...(dojo.rosterConfirmedByName
      ? { rosterConfirmedByName: dojo.rosterConfirmedByName }
      : // Rosters confirmed before 2026-08-11 have no name to show — the portal
        // was a shared link and recorded "dojo rep", which is what this falls
        // back to rather than inventing somebody.
        dojo.rosterConfirmedBy
        ? { rosterConfirmedByName: dojo.rosterConfirmedBy }
        : {}),
  }));

  const entered = rows.filter((r) => r.entrantCount > 0).length;
  const missingContact = rows.filter((r) => r.contacts.length === 0).length;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      {isAdmin && (
        <ViewAsDojoPicker
          dojos={rows.map((r) => ({ id: r.id, name: r.name }))}
          active={previewingDojo}
        />
      )}

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Dojos</h1>
          <p className="text-sm text-muted-foreground">
            {rows.length} on file, {entered} with entries for {year}
            {missingContact > 0 && (
              <span className="text-destructive"> · {missingContact} with no contact on file</span>
            )}
            . A dojo nobody has registered for can be removed; one with registrations cannot,
            cancelled ones included, because they would point at nothing.
          </p>
        </div>
        <a
          href="/admin/dojos/export"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted"
        >
          Export CSV
        </a>
      </header>

      <DojosEditor dojos={rows} />
    </main>
  );
}
