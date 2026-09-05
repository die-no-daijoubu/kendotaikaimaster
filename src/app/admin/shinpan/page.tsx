import { getTournamentYear } from "@/lib/config";
import { GRADE_OPTIONS } from "@/lib/ranks";
import { requireAdmin } from "@/lib/roles";
import { rankBands } from "@/lib/shinpan";
import { getCourtDojos, getShinpan, getShinpanContext } from "@/lib/shinpan-admin";
import { getSettings } from "@/lib/tournament";
import { ShinpanEditor } from "./shinpan-editor";

export const metadata = { title: "Shinpan" };
export const dynamic = "force-dynamic";

export default async function ShinpanPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [shinpan, settings, courtDojos, context] = await Promise.all([
    getShinpan(year),
    getSettings(year),
    getCourtDojos(year),
    getShinpanContext(year),
  ]);

  const courts = settings?.courts ?? ["A", "B", "C", "D"];

  const scheduled = Object.values(courtDojos).filter((list) => list?.length).length;
  const bar = settings?.shinpanMinRankValue;
  const barLabel = GRADE_OPTIONS.find((o) => o.value === bar)?.label ?? "the set grade";

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Shinpan</h1>
        <p className="text-sm text-muted-foreground">
          {bar == null ? (
            <>
              No rank has been set for shinpan, so this list is empty. Choose one below — everyone
              registered at that grade or above appears here.
            </>
          ) : (
            <>
              Everyone registered at <strong>{barLabel}</strong> and above:{" "}
              {shinpan.length === 0
                ? `nobody in ${year} qualifies yet.`
                : `${shinpan.length} ${shinpan.length === 1 ? "person" : "people"}.`}{" "}
              Names and ranks come from their registration and are edited there.{" "}
              {scheduled === 0
                ? "No division has a court yet, so nobody can be placed by where they compete — set formats on Divisions first."
                : "What matters here is balance: even numbers and an even spread of rank across the courts."}
            </>
          )}
        </p>
      </header>

      <ShinpanEditor
        shinpan={shinpan}
        courts={courts}
        bands={rankBands(context.rankValues, courts)}
        morning={context.morning}
        afternoon={context.afternoon}
        bar={bar}
      />
    </main>
  );
}
