import { requireAdmin } from "@/lib/roles";
import { getTournamentYear } from "@/lib/config";
import { getAllDivisions, getDivisionCounts, getSettings } from "@/lib/tournament";
import { missingForBrackets } from "@/lib/divisions";
import { DivisionsEditor, type DivisionRow } from "./divisions-editor";

export const metadata = { title: "Divisions" };

export default async function DivisionsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [divisions, settings] = await Promise.all([getAllDivisions(year), getSettings(year)]);
  const counts = await getDivisionCounts(year, divisions);

  const rows: DivisionRow[] = divisions.map((d) => ({
    ...d,
    entrants: counts[d.id]?.entrants ?? 0,
    teams: counts[d.id]?.teams ?? 0,
  }));

  const entered = rows.reduce((n, d) => n + d.entrants, 0);
  const ready = rows.filter((d) => missingForBrackets(d).length === 0).length;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Divisions</h1>
        <p className="text-sm text-muted-foreground">
          {rows.length} configured for {year}
          {entered > 0 && ` · ${entered} entered so far`}
          {rows.length > 0 && ` · ${ready} ready for a bracket`}.
        </p>
      </header>

      <DivisionsEditor
        divisions={rows}
        registrationsOpen={settings?.phase === "registration-open"}
      />
    </main>
  );
}
