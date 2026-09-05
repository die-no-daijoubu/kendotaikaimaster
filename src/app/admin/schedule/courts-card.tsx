"use client";

import { ChipToggles, Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { COURT_IDS, MIN_COURTS } from "@/types";
import type { CourtId } from "@/types";
import { saveCourtsAction } from "./actions";

/**
 * Which courts exist this year.
 *
 * Moved here from Configuration: which court a division runs on is decided on
 * this grid, so the set of courts available to assign belongs beside it
 * rather than a screen away.
 */
export function CourtsCard({ courts }: { courts: CourtId[] }) {
  const draft = useDraft<CourtId[]>(courts, (value) => saveCourtsAction(value), {
    successMessage: "Courts saved",
  });

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <ChipToggles
        label="Courts in use"
        options={COURT_IDS.map((c) => ({ value: c, label: `Court ${c}` }))}
        selected={draft.value}
        onChange={(value) => draft.set(() => value)}
        hint={`At least ${MIN_COURTS}. Removing one that has divisions on it leaves them unassigned below.`}
      />
      <Problems problems={draft.problems} />
      <SaveBar draft={draft} label="Save courts" />
    </div>
  );
}
