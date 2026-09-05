import type { AuditLogEntry, IsoTimestamp, Registration } from "@/types";

/**
 * What has happened to a dojo's people since the rep last looked.
 *
 * **Pure** — `scripts/verify-roster.mjs` checks it. The Firestore reads are in
 * `dojo-portal.ts`.
 *
 * The reason it exists is one sentence from an organizer:
 *
 * > someone dropped or changed their registration and therefore no longer
 * > appear on the main roster
 *
 * The roster answers *what are my people doing*. It cannot answer *what changed*,
 * and today somebody who withdraws simply vanishes from it with no trace — which
 * is the worst possible way for a rep to find out, because they do not find out
 * at all.
 *
 * **Deliberately narrower than the audit log.** Four kinds, agreed:
 * dropped, added, and day or meal changes. Division and rank changes were
 * offered and declined — those people are still on the roster and their row
 * already shows the current answer, so a second place saying it differently is
 * a second thing to keep in step.
 */

export type DojoChangeKind = "dropped" | "added" | "days" | "meals";

/**
 * Whether a change is one somebody has to act on.
 *
 * A drop takes a person off the roster and a registration change moves what
 * they entered; both alter what the dojo has told the organizers. A new
 * registration after a confirmation is worth seeing and is not a problem —
 * nobody has to do anything about somebody joining.
 */
export function isImportant(kind: DojoChangeKind): boolean {
  return kind !== "added";
}

export interface DojoChange {
  kind: DojoChangeKind;
  registrationId: string;
  name: string;
  at: IsoTimestamp;
  /** "Withdrawn", "now coming Saturday too", "switched to the vegetarian lunch". */
  detail?: string;
  /**
   * After the roster was last confirmed.
   *
   * The anchor is `rosterConfirmedAt` rather than a per-contact "last seen".
   * `DojoContact` has no such field and adding one means a write on every page
   * view, per contact, to answer a question the roster already answers better:
   * the rep told the organizers this list was right at a known moment, and what
   * matters is what moved after that. It also gives them a reason to confirm
   * again.
   */
  sinceConfirmed: boolean;
}

/** The fields whose movement is worth telling a rep about. */
const DAY_FIELDS = new Set(["dayIds", "days"]);
const MEAL_FIELDS = new Set(["meals"]);

export function isTrackedField(field: string): boolean {
  return DAY_FIELDS.has(field) || MEAL_FIELDS.has(field);
}

/**
 * Everything worth telling this dojo, newest first.
 *
 * `registrations` is every one of this dojo's, whatever its status — the ended
 * ones are the point. `audit` is a bounded recent slice; see the note on the
 * caller in `dojo-portal.ts` about what that bound means.
 */
export function collectDojoChanges(input: {
  registrations: readonly Registration[];
  audit: readonly AuditLogEntry[];
  confirmedAt?: string;
}): DojoChange[] {
  const { registrations, audit, confirmedAt } = input;
  const since = (at: string) => Boolean(confirmedAt && at > confirmedAt);
  const nameOf = (r: Registration) => `${r.firstName} ${r.lastName}`.trim() || "(no name)";
  const byId = new Map(registrations.map((r) => [r.id, r]));

  const out: DojoChange[] = [];

  for (const r of registrations) {
    if (r.status === "cancelled" || r.status === "withdrawn") {
      // `withdrawal.at` is when it was decided; `updatedAt` is the fallback for
      // an ended registration that predates the field — an import has
      // three of them.
      const at = r.withdrawal?.at ?? r.updatedAt ?? r.createdAt;
      out.push({
        kind: "dropped",
        registrationId: r.id,
        name: nameOf(r),
        at,
        detail: r.status === "cancelled" ? "Cancelled" : "Withdrawn",
        sinceConfirmed: since(at),
      });
      // An ended registration is *only* a drop. Reporting the day change that
      // happened before they withdrew is noise about somebody who is not coming.
      continue;
    }

    /**
     * A new registration is only news **after** the roster was confirmed.
     *
     * Before that it is already on the roster, in the list right next to this
     * page — the organizer: *"new registrations are already visible on the
     * roster so no need to call them out unless it happens AFTER they confirmed
     * — creates noise."* A club of sixteen was producing sixteen "registered"
     * rows and burying its one withdrawal under them.
     */
    if (r.status === "confirmed" && r.createdAt && since(r.createdAt)) {
      out.push({
        kind: "added",
        registrationId: r.id,
        name: nameOf(r),
        at: r.createdAt,
        sinceConfirmed: true,
      });
    }
  }

  const dropped = new Set(
    registrations.filter((r) => r.status === "cancelled" || r.status === "withdrawn").map((r) => r.id)
  );

  for (const entry of audit) {
    const registrationId = entry.target.split("/").pop() ?? "";
    const registration = byId.get(registrationId);
    if (!registration || dropped.has(registrationId)) continue;

    const fields = (entry.changes ?? []).map((c) => c.field).filter(isTrackedField);
    if (!fields.length) continue;

    // One row per entry per kind, not per field: a single save that moved both
    // days and meals is one thing that happened, and two rows for it reads as
    // two edits nobody made.
    for (const kind of ["days", "meals"] as const) {
      const set = kind === "days" ? DAY_FIELDS : MEAL_FIELDS;
      if (!fields.some((f) => set.has(f))) continue;
      out.push({
        kind,
        registrationId,
        name: nameOf(registration),
        at: entry.createdAt,
        detail: kind === "days" ? "Changed which days they are coming" : "Changed their meals",
        sinceConfirmed: since(entry.createdAt),
      });
    }
  }

  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * How many of these the rep has not seen, for the banner on the roster.
 *
 * A link nobody clicks is not a way of telling somebody something, so a
 * drop has to reach the roster itself. Counted rather than named there, because
 * the banner's job is to send somebody to the page that names them.
 *
 * Zero before the roster is ever confirmed: everything is new then, and
 * "16 changes" over a first visit is not news, it is the roster.
 */
export function unseenChangeCount(changes: readonly DojoChange[]): number {
  return changes.filter((c) => c.sinceConfirmed).length;
}
