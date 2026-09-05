/**
 * Divisions: rules, offline state, deletion and reassignment.
 *
 * Split out of `mutations.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { diff, recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { divisionId } from "@/lib/divisions";
import { divisionOfflineSchema, divisionRulesSchema, divisionSchema, officialSchema, priceItemsReferenceRealDays, reassignmentSchema, settingsSchema, shinpanMinRankValueSchema, windowsReferenceRealDays } from "@/lib/schemas";
import { getPricing, getSettings } from "@/lib/tournament";
import type { Division, TournamentSettings } from "@/types";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";


import { adminSave, fail, invalid, now, type SaveResult } from "./shared";

/**
 * Set a division's shape and match times from the schedule screen.
 *
 * The same two fields the division editor writes, reachable from where their
 * effect is visible: changing Men's Kyu from a matrix to a knockout moves the
 * end of court C by an hour, and that is a thing to see while deciding it.
 *
 * Deliberately cannot touch anything else — see `divisionRulesSchema`.
 */
export async function saveDivisionRules(id: unknown, input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;
  if (typeof id !== "string" || !id.trim()) return fail("Missing division");

  const parsed = divisionRulesSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const ref = tournamentRef(auth.year).collection("divisions").doc(id);
  const snap = await ref.get();
  if (!snap.exists) return fail("That division could not be found.");
  const before = snap.data() as Division;

  const patch = {
    ...(parsed.data.format ? { format: parsed.data.format } : {}),
    ...(parsed.data.shiai ? { shiai: parsed.data.shiai } : {}),
    updatedAt: now(),
  };
  await ref.set(patch, { merge: true });

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "division.rules.update",
    target: `divisions/${id}`,
    changes: diff(
      { format: before.format, shiai: before.shiai } as unknown as Record<string, unknown>,
      patch as unknown as Record<string, unknown>
    ),
    note: "from the schedule",
  });

  return { ok: true, value: undefined };
}

// ─────────────────────────────────────────────────────────────────────────────
// Event settings
// ─────────────────────────────────────────────────────────────────────────────

export async function saveSettings(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const before = await getSettings(auth.year);
  const dayIds = parsed.data.days.map((d) => d.id);

  // Removing a day is the one destructive edit on this screen. Prices and
  // windows point at day ids by hand, so a removed day leaves both dangling —
  // and a window with no sellable days silently closes registration.
  const stranded: string[] = [];
  const pricing = await getPricing(auth.year);
  if (pricing) stranded.push(...priceItemsReferenceRealDays(pricing.items, dayIds));
  if (before) stranded.push(...windowsReferenceRealDays(before.registrationWindows, dayIds));
  if (stranded.length) {
    return fail(
      ...stranded,
      "Remove those references first, or keep the day."
    );
  }

  const doc: Partial<TournamentSettings> = {
    ...parsed.data,
    year: auth.year,
    updatedAt: now(),
    ...(before ? {} : { createdAt: now() }),
  };

  await tournamentRef(auth.year).collection("meta").doc("settings").set(doc, { merge: true });

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "settings.update",
    target: "meta/settings",
    changes: diff(
      before as unknown as Record<string, unknown> | undefined,
      doc as unknown as Record<string, unknown>
    ),
  });

  return { ok: true, value: undefined };
}

/**
 * The rank bar the shinpan list is derived from.
 *
 * Moved here from Configuration to `/admin/shinpan`, next to the panel that
 * shows what each bar would yield — the two were on different screens, which
 * meant checking the effect of a change meant checking it after the fact.
 */
export async function saveShinpanMinRankValue(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  // `null` clears it, turning the shinpan list off rather than assuming a bar.
  const parsed = shinpanMinRankValueSchema.nullable().safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const before = await getSettings(auth.year);

  await tournamentRef(auth.year)
    .collection("meta")
    .doc("settings")
    .set(
      { shinpanMinRankValue: parsed.data ?? FieldValue.delete(), updatedAt: now() },
      { merge: true }
    );

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "settings.shinpanMinRankValue.update",
    target: "meta/settings",
    changes: diff(
      { shinpanMinRankValue: before?.shinpanMinRankValue },
      { shinpanMinRankValue: parsed.data ?? undefined }
    ),
  });

  return { ok: true, value: undefined };
}

// ─────────────────────────────────────────────────────────────────────────────
// Divisions
// ─────────────────────────────────────────────────────────────────────────────

export async function saveDivision(
  id: string | null,
  input: unknown
): Promise<SaveResult<{ id: string }>> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = divisionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const collection = tournamentRef(auth.year).collection("divisions");

  /**
   * Ids are derived from the name on creation and then **frozen**. Brackets,
   * matches and results all reference a division by id; regenerating it when
   * somebody fixes a typo in the name would orphan every one of them. An imported
   * results sheets are the cautionary tale — they identify divisions by name,
   * and the name drifted.
   */
  const docId = id ?? divisionId(parsed.data.name);
  if (!docId) return fail("That name does not produce a usable id.");

  const ref = collection.doc(docId);
  const existing = await ref.get();

  if (!id && existing.exists) {
    return fail(`A division called “${parsed.data.name}” already exists.`);
  }
  if (id && !existing.exists) {
    return fail("That division no longer exists — someone may have deleted it.");
  }

  if (parsed.data.mergedIntoId) {
    const target = await collection.doc(parsed.data.mergedIntoId).get();
    if (!target.exists) return fail("The division this was merged into does not exist.");
    if (parsed.data.mergedIntoId === docId) return fail("A division cannot merge into itself.");
  }

  const before = existing.exists ? (existing.data() as Division) : undefined;
  const doc = {
    ...parsed.data,
    year: auth.year,
    /**
     * Carried forward explicitly, because this write is not a merge.
     *
     * `offline` is a day-of act set from `/admin/brackets`, not a setup field
     * this form owns — so it is not in `divisionSchema` and not in the payload
     * the editor posts. Without this line, an organizer opening Divisions to
     * fix a match time at 2pm would silently put a division that is running on
     * paper back on the public page.
     */
    ...(before?.offline ? { offline: before.offline } : {}),
    updatedAt: now(),
    ...(existing.exists ? {} : { createdAt: now() }),
  };

  // `set` without merge, so clearing the format or the shiai rules actually
  // removes them. A merge would leave last week's format sitting under a
  // division an organizer had just blanked.
  await ref.set(doc);

  await recordAudit(auth.year, {
    actor: auth.email,
    action: existing.exists ? "division.update" : "division.create",
    target: `divisions/${docId}`,
    changes: diff(
      before as unknown as Record<string, unknown> | undefined,
      doc as unknown as Record<string, unknown>
    ),
  });

  return { ok: true, value: { id: docId } };
}

/**
 * Take one division off the public pages, or put it back.
 *
 * The day-of half of publishing. `settings.published` is five switches for the
 * whole year and is the wrong instrument at two in the afternoon: turning the
 * brackets page off because one court has gone wrong hides fifteen divisions
 * that are running perfectly well. This hides one, and says *why* — a page
 * that has quietly lost a division tells a competitor nothing, and "running on
 * paper" tells them where to go.
 *
 * It changes nothing inside the organizer app. The division still draws, still
 * scores, still prints, still places. See `DivisionOffline` for why this is
 * not a fourth `DivisionStatus`, and `lib/publication.ts` for what a public
 * page does with it.
 */
export async function setDivisionOffline(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = divisionOfflineSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const ref = tournamentRef(auth.year).collection("divisions").doc(parsed.data.divisionId);
  const snap = await ref.get();
  if (!snap.exists) return fail("That division could not be found.");
  const division = snap.data() as Division;

  await ref.set(
    {
      offline: parsed.data.offline
        ? {
            at: now(),
            byEmail: auth.email,
            ...(parsed.data.note ? { note: parsed.data.note } : {}),
          }
        : FieldValue.delete(),
      updatedAt: now(),
    },
    { merge: true }
  );

  await recordAudit(auth.year, {
    actor: auth.email,
    action: parsed.data.offline ? "division.offline" : "division.online",
    target: `divisions/${parsed.data.divisionId}`,
    note: parsed.data.offline
      ? `${division.name} taken off the public pages${parsed.data.note ? ` — ${parsed.data.note}` : ""}`
      : `${division.name} back on the public pages`,
  });

  return { ok: true, value: undefined };
}

/**
 * Deleting is only allowed while nobody has entered.
 *
 * Once a registration names a division, removing the document leaves that
 * registration pointing at nothing — the participant's own confirmation page
 * would show a blank where their division was. Cancelling (status
 * `cancelled`) or merging is the right move at that point, and both are
 * reversible.
 */
export async function deleteDivision(id: string): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const root = tournamentRef(auth.year);
  const ref = root.collection("divisions").doc(id);
  const snap = await ref.get();
  if (!snap.exists) return fail("That division has already been deleted.");

  const division = snap.data() as Division;
  const field = division.kind === "team" ? "teamDivisionId" : "individualDivisionId";

  const [entered, teams, mergedIn] = await Promise.all([
    root.collection("registrations").where(field, "==", id).count().get(),
    root.collection("teams").where("divisionId", "==", id).count().get(),
    root.collection("divisions").where("mergedIntoId", "==", id).count().get(),
  ]);

  const entrants = entered.data().count + teams.data().count;
  if (entrants > 0) {
    return fail(
      `${entrants} ${entrants === 1 ? "entry has" : "entries have"} already chosen ${division.name}.`,
      "Cancel or merge it instead — deleting would leave those registrations pointing at nothing."
    );
  }
  if (mergedIn.data().count > 0) {
    return fail(`Another division has been merged into ${division.name}.`);
  }

  await ref.delete();

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "division.delete",
    target: `divisions/${id}`,
    note: `Deleted “${division.name}” with no entries.`,
  });

  return { ok: true, value: undefined };
}

/**
 * Move entrants out of a division that is no longer running.
 *
 * The counterpart to refusing to delete a division that people have entered.
 * Cancelling or merging is allowed at any time — it is a decision about the
 * division — but it leaves competitors entered in something that will not take
 * place, and this is how they get somewhere else.
 *
 * Three things it is careful about:
 *
 *   - **Targets are checked, not trusted.** A destination has to exist, be
 *     active, and be the same kind. Moving an individual into a team division
 *     would produce a bracket entry with nobody to fight.
 *   - **Teams move as units.** A three-person youth team split across two
 *     divisions is not two-thirds of a team, it is a scratch.
 *   - **Nothing is deleted.** "None" clears the division and raises a flag for
 *     the admin queue rather than withdrawing the registration, because the
 *     entry may be paid for and that is a refund decision, not this one.
 */
export async function reassignEntrants(
  fromDivisionId: string,
  input: unknown
): Promise<SaveResult<{ moved: number }>> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = reassignmentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const root = tournamentRef(auth.year);
  const fromSnap = await root.collection("divisions").doc(fromDivisionId).get();
  if (!fromSnap.exists) return fail("That division no longer exists.");
  const from = fromSnap.data() as Division;

  // Resolve every distinct destination once, and check it properly.
  const targetIds = [
    ...new Set(
      [...parsed.data.registrations, ...parsed.data.teams].map((a) => a.to).filter((t) => t !== "none")
    ),
  ];
  const targets = new Map<string, Division>();
  for (const id of targetIds) {
    const snap = await root.collection("divisions").doc(id).get();
    if (!snap.exists) return fail(`The division “${id}” does not exist.`);
    const target = snap.data() as Division;
    if (target.status !== "active") return fail(`“${target.name}” is not running either.`);
    if (target.kind !== from.kind) {
      return fail(
        `“${target.name}” is a ${target.kind} division and ${from.name} is a ${from.kind} one.`
      );
    }
    targets.set(id, target);
  }

  const field = from.kind === "team" ? "teamDivisionId" : "individualDivisionId";
  const batch = root.firestore.batch();
  const at = now();
  let moved = 0;

  for (const assignment of parsed.data.registrations) {
    const ref = root.collection("registrations").doc(assignment.id);
    if (assignment.to === "none") {
      const flag = {
        id: `flag-${assignment.id}-${Date.now().toString(36)}`,
        kind: "other" as const,
        message: `${from.name} is ${from.status}, and no replacement division was chosen. Confirm what this entry should be.`,
        raisedBy: auth.email,
        raisedAt: at,
      };
      batch.update(ref, {
        [field]: FieldValue.delete(),
        flags: FieldValue.arrayUnion(flag),
        updatedAt: at,
      });
    } else {
      batch.update(ref, { [field]: assignment.to, updatedAt: at });
    }
    moved += 1;
  }

  for (const assignment of parsed.data.teams) {
    const ref = root.collection("teams").doc(assignment.id);
    if (assignment.to === "none") {
      // A team with no division cannot be drawn into anything, so it is left
      // pointing at the dead division rather than being silently orphaned.
      // Its members' registrations carry the flag instead.
      continue;
    }
    batch.update(ref, { divisionId: assignment.to, updatedAt: at });
    moved += 1;
  }

  await batch.commit();

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "division.reassign",
    target: `divisions/${fromDivisionId}`,
    note:
      `Moved ${moved} out of “${from.name}” (${from.status}): ` +
      [...parsed.data.registrations, ...parsed.data.teams]
        .map((a) => (a.to === "none" ? "unassigned" : (targets.get(a.to)?.name ?? a.to)))
        .join(", "),
  });

  return { ok: true, value: { moved } };
}

// ─────────────────────────────────────────────────────────────────────────────
// Officials
//
// Guest sensei, committee, court managers and the rest — everything that used
// to have its own screen. They live in Configuration now, because in practice
// they are decided in the same conversation as the venue and the dates.
// ─────────────────────────────────────────────────────────────────────────────

const officialsSchema = z
  .array(officialSchema)
  .max(120)
  .refine((list) => new Set(list.map((o) => o.id)).size === list.length, "Two officials share an id");

export async function saveOfficials(input: unknown): Promise<SaveResult> {
  const auth = await adminSave();
  if (!auth.ok) return auth;

  const parsed = officialsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const root = tournamentRef(auth.year);
  const existing = await root.collection("officials").get();

  // Rewritten wholesale: the editor is a list, and reconciling adds, edits,
  // reorders and deletes one document at a time would be a lot of machinery
  // for at most a hundred rows.
  const batch = root.firestore.batch();
  const keep = new Set(parsed.data.map((o) => o.id));
  for (const doc of existing.docs) {
    if (!keep.has(doc.id)) batch.delete(doc.ref);
  }
  for (const official of parsed.data) {
    batch.set(root.collection("officials").doc(official.id), { ...official, year: auth.year });
  }
  await batch.commit();

  await recordAudit(auth.year, {
    actor: auth.email,
    action: "officials.update",
    target: "officials",
    note: `${parsed.data.length} on the list.`,
  });

  return { ok: true, value: undefined };
}
