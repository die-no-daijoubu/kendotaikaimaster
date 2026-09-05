import Link from "next/link";

import { Button } from "@/components/ui/button";
import { getTournamentYear } from "@/lib/config";
import { requireAdmin } from "@/lib/roles";
import { getTeamBoard } from "@/lib/teams";
import { TeamsBoard } from "./teams-board";

export const metadata = { title: "Teams" };
export const dynamic = "force-dynamic";

export default async function TeamsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const divisions = await getTeamBoard(year);

  if (!divisions.length) {
    return (
      <main className="mx-auto max-w-6xl space-y-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Teams</h1>
        <div className="space-y-3 rounded-lg border p-8 text-center">
          <p className="text-sm text-muted-foreground">
            {year} has no active team divisions, so there is nothing to assemble.
          </p>
          <Button size="sm" nativeButton={false} render={<Link href="/admin/divisions" />}>
            Open Divisions
          </Button>
        </div>
      </main>
    );
  }

  const waiting = divisions.reduce(
    (n, d) => n + d.entrants.filter((e) => e.lookingForTeam && !e.teamId).length,
    0
  );

  // Wider than the configuration screens: thirty-three team cards three across
  // is the whole point of the layout, and 5xl only ever fits two.
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Teams</h1>
        <p className="text-sm text-muted-foreground">
          Membership only — fighting order is decided on the day.{" "}
          {waiting > 0
            ? `${waiting} competitor${waiting === 1 ? " has" : "s have"} asked to be placed on an open team.`
            : "Nobody is currently waiting to be placed."}
        </p>
      </header>

      <TeamsBoard divisions={divisions} />
    </main>
  );
}
