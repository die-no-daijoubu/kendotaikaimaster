import { CheckInBoard } from "@/components/check-in-board";
import { getCheckInBoard } from "@/lib/check-in-admin";
import { getTournamentYear } from "@/lib/config";

import { recordCheckInAtDoorAction } from "../../actions";

export const metadata = { title: "Check-in" };
export const dynamic = "force-dynamic";

/**
 * One door, for a volunteer holding a pass.
 *
 * Identical to `/admin/check-in/[checkpointId]` except for the guard and where
 * "back" goes, which is the point: the mode is a property of the checkpoint, so
 * there is one board and no branch on who is looking at it. `getCheckInBoard`
 * calls `requireDoorAccess`, which refuses a pass that does not cover this
 * particular door — a lunch-table pass cannot read Sunday's roster.
 */
export default async function DoorCheckpointPage({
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
      onRecord={recordCheckInAtDoorAction}
      backHref="/door/shift"
      backLabel="Your doors"
    />
  );
}
