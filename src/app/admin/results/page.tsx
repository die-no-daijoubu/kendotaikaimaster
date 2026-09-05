import { getTournamentYear } from "@/lib/config";
import { getResults, proposeResults } from "@/lib/results-admin";
import { requireAdmin } from "@/lib/roles";
import { getSettings } from "@/lib/tournament";
import { ResultsEditor, type ProposalRow } from "./results-editor";

export const metadata = { title: "Results" };
export const dynamic = "force-dynamic";

export default async function ResultsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [results, proposed, settings] = await Promise.all([
    getResults(year),
    proposeResults(year),
    getSettings(year),
  ]);

  const proposals: ProposalRow[] = proposed.map((p) => ({
    divisionId: p.divisionId ?? "",
    divisionName: p.divisionName,
    ...(p.first ? { first: p.first } : {}),
    ...(p.second ? { second: p.second } : {}),
    third: p.third,
    reasons: p.reasons,
    complete: p.complete,
  }));

  const decided = proposals.filter((p) => p.complete).length;

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Results</h1>
        <p className="text-sm text-muted-foreground">
          {proposals.length === 0
            ? "No brackets have been drawn, so there is nothing to propose — you can still record results by hand."
            : `${decided} of ${proposals.length} drawn division${proposals.length === 1 ? "" : "s"} have been decided on the floor.`}{" "}
          Every field is editable: the brackets propose, an organizer decides.
        </p>
      </header>

      <ResultsEditor
        results={results}
        proposals={proposals}
        published={settings?.published?.results ?? false}
      />
    </main>
  );
}
