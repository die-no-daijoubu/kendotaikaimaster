import { getLiveTournamentYear, getTournamentYear } from "@/lib/config";
import { isRehearsalYear, REHEARSAL_YEAR } from "@/lib/rehearsal";
import { today } from "@/lib/dates";
import { getResults } from "@/lib/results-admin";
import { requireAdmin } from "@/lib/roles";
import { listYears } from "@/lib/system-admin";
import { getSettings } from "@/lib/tournament";
import { previewSwitches } from "@/lib/view-as-session";
import { previewDate } from "@/lib/rehearsal-session";
import { PreviewDatePanel } from "./preview-date-panel";
import { PreviewPicker } from "./preview-picker";
import { RehearsalPanel } from "./rehearsal-panel";
import { SettingsEditor, type YearRow } from "./settings-editor";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const liveYear = await getLiveTournamentYear();
  const previewedDate = await previewDate();
  const [years, settings, results, previewing] = await Promise.all([
    listYears(),
    getSettings(year),
    getResults(year),
    previewSwitches(),
  ]);

  const rows: YearRow[] = years.map((y) => ({
    year: y.year,
    isActive: y.isActive,
    ...(y.phase ? { phase: y.phase } : {}),
    divisionCount: y.divisionCount,
    registrationCount: y.registrationCount,
    archived: y.archived,
    // Rebuilt field by field, so a new one has to be added here by hand — and
    // a missing optional is invisible to `tsc`. See docs/TRAPS.md.
    ...(y.archiveImported ? { archiveImported: true } : {}),
  }));

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Which year the app is working on, what the public can see, and closing a year out.
        </p>
      </header>

      {(
        <RehearsalPanel
          liveYear={liveYear}
          inRehearsal={isRehearsalYear(year)}
          exists={rows.some((r) => r.year === REHEARSAL_YEAR)}
        />
      )}

      {settings && (
        <PreviewDatePanel
          windows={settings.registrationWindows}
          active={previewedDate}
          today={today()}
        />
      )}

      <SettingsEditor
        year={year}
        years={rows}
        published={{
          participants: false,
          shinpan: false,
          schedule: false,
          brackets: false,
          scores: false,
          results: false,
          // Spread over the defaults rather than substituted for them: a
          // settings document written has no
          // `teamRostersConfirmed`, and a checkbox bound to `undefined` is an
          // uncontrolled input that React will complain about the moment it is
          // clicked. The same is true of `scores`.
          teamRostersConfirmed: false,
          ...settings?.published,
          // Flattened into the same draft as the switches because one control
          // sets both — `savePublishToggles` splits it out again. Defaulted
          // here for the same reason as the booleans above.
          scoresDetail: settings?.scoresDetail ?? "results",
        }}
        hasResults={results.divisionResults.length > 0}
        preview={
          <PreviewPicker
            published={{
              participants: false,
              shinpan: false,
              schedule: false,
              brackets: false,
              scores: false,
              results: false,
              ...settings?.published,
            }}
            previewing={previewing}
          />
        }
      />
    </main>
  );
}
