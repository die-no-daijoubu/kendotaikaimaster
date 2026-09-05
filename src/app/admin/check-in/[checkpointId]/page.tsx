import { CheckInBoard } from "@/components/check-in-board";
import { getCheckInBoard } from "@/lib/check-in-admin";
import { getTournamentYear } from "@/lib/config";

import { recordCheckInAction } from "../actions";

export const metadata = { title: "Check-in" };
export const dynamic = "force-dynamic";

/**
 * One door, for an organizer.
 *
 * The same component `/door/shift/[checkpointId]` renders for a volunteer, with
 * the same server action behind it — `recordCheckIn` re-checks the caller with
 * `requireDoorAccess` either way, so there is one implementation of what may be
 * written and no chance of the two surfaces disagreeing about it.
 *
 * `params` is awaited: Next 16.
 */
export default async function CheckpointPage({
  params,
}: {
  params: Promise<{ checkpointId: string }>;
}) {
  const { checkpointId } = await params;
  const year = await getTournamentYear();
  const result = await getCheckInBoard(year, decodeURIComponent(checkpointId));

  if (!result.ok) {
    return (
      <main className="mx-auto max-w-3xl space-y-2 p-6">
        <h1 className="text-xl font-semibold tracking-tight">Check-in</h1>
        <p className="text-sm text-muted-foreground">{result.error}</p>
      </main>
    );
  }

  return (
    <CheckInBoard
      board={result.board}
      onRecord={recordCheckInAction}
      backHref="/admin/check-in"
      backLabel="All doors"
    />
  );
}
