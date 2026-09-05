/**
 * Courts, the schedule and the settings document.
 *
 * Split out of `mutations.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { diff, recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { courtsByDivision, formatForCourts, labelBlocks } from "@/lib/schedule-plan";
import { courtsSchema, scheduleSchema } from "@/lib/schemas";
import { getSchedule, getSettings } from "@/lib/tournament";
import type { Division, ScheduleBlock, TournamentSchedule } from "@/types";


import { adminSave, invalid, now, type SaveResult } from "./shared";

/**
 * Which courts exist this year.
 *
 * Moved here from Configuration: which court a division runs on is decided on
 * the grid, so which courts are available to assign in the first place should
 * be too, rather than living one screen away from the thing it sizes.
 */
export async function saveCourts(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = courtsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const before = await getSettings(auth.year);

  await tournamentRef(auth.year)
    .collection("meta")
    .doc("settings")
    .set({ courts: parsed.data, updatedAt: now() }, { merge: true });

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "settings.courts.update",
    target: "meta/settings",
    changes: diff({ courts: before?.courts }, { courts: parsed.data }),
  });

  return { ok: true, value: undefined };
}

/**
 * Save the grid and the two estimating numbers.
 *
 * Deliberately saves an incomplete schedule. A grid is half-built for weeks
 * before the draw is final, and an editor that refuses to save until every
 * division has a court is an editor that gets replaced by a spreadsheet. What
 * is missing is *reported*, by `scheduleProblems`, next to the thing that is
 * missing it.
 */
export async function saveSchedule(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = scheduleSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const before = await getSchedule(auth.year);

  // Split labels are positional, not chosen: A is the leftmost court the
  // division occupies. Stamped here so what is stored says the same thing the
  // grid showed.
  const blocks = labelBlocks(parsed.data.blocks);

  const doc: Partial<TournamentSchedule> = {
    ...parsed.data,
    blocks,
    year: auth.year,
    updatedAt: now(),
    ...(before ? {} : { createdAt: now() }),
  };

  const root = tournamentRef(auth.year);
  await root.collection("meta").doc("schedule").set(doc, { merge: true });

  const moved = await applyCourtsToDivisions(auth.year, blocks);

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "schedule.update",
    target: "meta/schedule",
    changes: diff(
      before as unknown as Record<string, unknown> | undefined,
      doc as unknown as Record<string, unknown>
    ),
    ...(moved.length ? { note: `courts updated: ${moved.join(", ")}` } : {}),
    // The grid saves itself a second and a half after the last drag, so an
    // afternoon of laying out a day wrote 116 of a real log's 221 entries.
    // One entry per sitting, holding what they left it as.
    coalesce: true,
  });

  return { ok: true, value: undefined };
}

/**
 * Write the grid's court assignment into each division's format.
 *
 * The single most important line in this file, and the reason the schedule is
 * a setup screen: **which court a division runs on is decided once, on the
 * grid, and the draw reads it from the division.** It used to be typed into
 * the division editor as well, which meant the printed grid and the bracket
 * sheets could disagree about where to stand — and the only way to find out
 * was to be standing in the wrong place.
 *
 * Only formats that actually changed are written, so saving a schedule nobody
 * moved does not touch sixteen documents and does not fill the audit log.
 *
 * A bracket already drawn is **not** redrawn. Moving a division after its draw
 * is a real thing to do — a court runs long and the afternoon is rearranged —
 * and silently regenerating would discard scored matches. `/admin/brackets`
 * reports the mismatch and an organizer decides.
 */
async function applyCourtsToDivisions(year: string, blocks: ScheduleBlock[]): Promise<string[]> {
  const courts = courtsByDivision(blocks);
  if (!courts.size) return [];

  const root = tournamentRef(year);
  const batch = root.firestore.batch();
  const moved: string[] = [];

  for (const [divisionId, on] of courts) {
    const snap = await root.collection("divisions").doc(divisionId).get();
    if (!snap.exists) continue;
    const division = { id: snap.id, ...snap.data() } as Division;

    const format = formatForCourts(division.format, on);
    if (!format) continue;

    batch.set(
      root.collection("divisions").doc(divisionId),
      { format, updatedAt: now() },
      { merge: true }
    );
    moved.push(`${division.name} → ${on.join("/")}`);
  }

  if (moved.length) await batch.commit();
  return moved;
}
