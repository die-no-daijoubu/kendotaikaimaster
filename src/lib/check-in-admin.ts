import "server-only";

import { recordAudit } from "@/lib/audit";
import {
  checkInRecordProblems,
  checkpointProgress,
  deriveCheckpoints,
  expectedAt,
  foldCheckIns,
  handoutTotals,
  registrationSubjectKey,
  subjectState,
  tallyByDojo,
  type Checkpoint,
  type CheckInRegistration,
  type CheckpointProgress,
  type DojoTally,
  type ExpectedEntry,
  type HandoutTotal,
  type SubjectState,
} from "@/lib/check-in";
import { tournamentRef } from "@/lib/config";
import { requireDoorAccess } from "@/lib/door-session";
import { getDojos } from "@/lib/dojos";
import { requireStaff, requireAdmin } from "@/lib/roles";
import { checkInConfigSchema, checkInRecordSchema, problems } from "@/lib/schemas";
import { getPricing, getSettings } from "@/lib/tournament";
import type {
  CheckInConfig,
  CheckInHandout,
  CheckInRecord,
  LineItem,
  MealSelection,
  Registration,
  RegistrationStatus,
} from "@/types";

/**
 * The door, read from and written to Firestore.
 *
 * A thin wrapper, like `meals-admin.ts`: everything that decides what a number
 * means is in the pure `lib/check-in.ts`, which `npm run verify:check-in`
 * checks against a printed sheet. This file turns stored documents into the
 * narrow shapes those functions want, and owns the two things they cannot —
 * the guard and the write.
 *
 * ## The write is one document, and it is a `create`
 *
 * `recordCheckIn` appends **one** `CheckInRecord` on an id the client chose. It
 * never reads the collection, never writes another document, and never
 * rewrites anything — see for what the teams board's whole-board
 * save costs when two people are working at once. Two volunteers ticking the
 * same name on two phones therefore produce two records that fold to the same
 * answer, rather than one overwriting the other.
 *
 * And `create()` on a client-supplied id is what makes a **retry** idempotent.
 * Venue wifi drops writes and, worse, drops *responses* to writes that
 * succeeded; the phone cannot tell those apart, so it resends the same id. The
 * second attempt fails with `ALREADY_EXISTS`, which is treated as success —
 * one press of the button, one record, however many times it had to be sent.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Reads
// ─────────────────────────────────────────────────────────────────────────────

export type CheckInMutation = { ok: true } | { ok: false; problems: string[] };

const fail = (...messages: string[]): CheckInMutation => ({ ok: false, problems: messages });

export async function getCheckInConfig(year: string): Promise<CheckInConfig | null> {
  try {
    const snap = await tournamentRef(year).collection("meta").doc("checkIn").get();
    return snap.exists ? (snap.data() as CheckInConfig) : null;
  } catch {
    return null;
  }
}

async function getRecords(year: string, checkpointId?: string): Promise<CheckInRecord[]> {
  try {
    const collection = tournamentRef(year).collection("checkIns");
    const query = checkpointId
      ? collection.where("checkpointId", "==", checkpointId)
      : collection;
    const snap = await query.get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CheckInRecord);
  } catch {
    // Before anybody has ticked anything the collection does not exist.
    return [];
  }
}

/**
 * `.select()`-projected, like `meals-admin.ts`: a door has no business pulling
 * home addresses and waiver snapshots to draw a list of names.
 */
async function getCheckInRegistrations(year: string): Promise<CheckInRegistration[]> {
  const snap = await tournamentRef(year)
    .collection("registrations")
    .select(
      "firstName",
      "lastName",
      "dojoId",
      "status",
      "rank",
      "dayIds",
      "meals",
      "lineItems",
      "feeWaived",
      "participation",
      "atSenseiTable"
    )
    .get();

  return snap.docs.map((doc) => {
    const d = doc.data() as Partial<Registration>;
    return {
      id: doc.id,
      firstName: d.firstName ?? "",
      lastName: d.lastName ?? "",
      dojoId: d.dojoId ?? "",
      status: (d.status ?? "confirmed") as RegistrationStatus,
      ...(d.rank ? { rank: d.rank } : {}),
      dayIds: d.dayIds ?? [],
      meals: (d.meals ?? []) as MealSelection[],
      lineItems: (d.lineItems ?? []) as LineItem[],
      feeWaived: Boolean(d.feeWaived),
      ...(d.participation ? { participation: d.participation } : {}),
      // Absent is not false — it means "decide from the grade". Coercing it
      // with `Boolean()` here would pin every 8 Dan to their dojo.
      ...(typeof d.atSenseiTable === "boolean" ? { atSenseiTable: d.atSenseiTable } : {}),
    };
  });
}

export interface CheckpointSummary extends CheckpointProgress {
  checkpoint: Checkpoint;
}

export interface CheckInOverview {
  year: string;
  handouts: CheckInHandout[];
  summaries: CheckpointSummary[];
}

/**
 * Every door and how far through it is.
 *
 * One read of the registrations and one of the records, then every checkpoint
 * computed from them in memory. Seven queries for seven doors would be seven
 * round trips to produce fourteen small numbers, and the whole year's records
 * are a few hundred documents of five fields.
 */
export async function getCheckInOverview(year: string): Promise<CheckInOverview | null> {
  const [settings, pricing, config] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getCheckInConfig(year),
  ]);
  if (!settings || !pricing) return null;

  const checkpoints = deriveCheckpoints({
    days: settings.days,
    priceItems: pricing.items,
    config,
  });

  const [registrations, records] = await Promise.all([
    getCheckInRegistrations(year).catch(() => [] as CheckInRegistration[]),
    getRecords(year),
  ]);

  const byCheckpoint = new Map<string, CheckInRecord[]>();
  for (const record of records) {
    const list = byCheckpoint.get(record.checkpointId) ?? [];
    list.push(record);
    byCheckpoint.set(record.checkpointId, list);
  }

  const dojoLabel = new Map<string, string>();

  return {
    year,
    handouts: config?.handouts ?? [],
    summaries: checkpoints.map((checkpoint) => {
      const expected = expectedAt(checkpoint, registrations, pricing.items);
      const states = foldCheckIns(byCheckpoint.get(checkpoint.id) ?? []);
      return {
        checkpoint,
        ...checkpointProgress(
          checkpoint,
          expected,
          tallyByDojo(checkpoint, expected, states, dojoLabel),
          states
        ),
      };
    }),
  };
}

export interface CheckInBoard {
  year: string;
  checkpoint: Checkpoint;
  handouts: CheckInHandout[];
  expected: ExpectedEntry[];
  /** Folded from the log. A plain object because a `Map` cannot cross to a client component. */
  states: Record<string, SubjectState>;
  tallies: DojoTally[];
  progress: CheckpointProgress;
  issued: HandoutTotal[];
  dojoLabel: Record<string, string>;
}

/** One door, everything it needs. Guarded — see `requireDoorAccess`. */
export async function getCheckInBoard(
  year: string,
  checkpointId: string
): Promise<{ ok: true; board: CheckInBoard } | { ok: false; error: string }> {
  const access = await requireDoorAccess(year, checkpointId);
  if (!access.ok) return { ok: false, error: access.error };

  const [settings, pricing, config] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getCheckInConfig(year),
  ]);
  if (!settings || !pricing) return { ok: false, error: `${year} has no settings or price list yet.` };

  const checkpoint = deriveCheckpoints({
    days: settings.days,
    priceItems: pricing.items,
    config,
  }).find((c) => c.id === checkpointId);
  if (!checkpoint) return { ok: false, error: "That door is not part of this year." };

  const [registrations, records, dojos] = await Promise.all([
    getCheckInRegistrations(year).catch(() => [] as CheckInRegistration[]),
    getRecords(year, checkpointId),
    getDojos(year),
  ]);

  const dojoLabel = new Map(dojos.map((d) => [d.id, d.name]));
  const expected = expectedAt(checkpoint, registrations, pricing.items, dojoLabel);
  const states = foldCheckIns(records);
  const tallies = tallyByDojo(checkpoint, expected, states, dojoLabel);
  const handouts = config?.handouts ?? [];

  return {
    ok: true,
    board: {
      year,
      checkpoint,
      handouts,
      expected,
      states: Object.fromEntries(states),
      tallies,
      progress: checkpointProgress(checkpoint, expected, tallies, states),
      issued: handoutTotals(checkpoint, handouts, states),
      dojoLabel: Object.fromEntries(dojoLabel),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// The write
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Append one record.
 *
 * Returns the record it wrote so the caller can fold it into what is already on
 * screen without re-reading the collection — and so a screen never shows a tick
 * that only exists in a browser. **Nothing here is optimistic**: the button
 * stays in its pending state until this resolves, and a failure leaves the row
 * visibly unsaved with the same id ready to send again. An optimistic tick that
 * silently did not save is the failure this whole design is arranged against —
 * it is discovered in April, by a treasurer, from a number that is wrong.
 */
export async function recordCheckIn(
  year: string,
  input: unknown
): Promise<{ ok: true; record: CheckInRecord } | { ok: false; problems: string[] }> {
  const parsed = checkInRecordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };
  const value = parsed.data;

  const access = await requireDoorAccess(year, value.checkpointId);
  if (!access.ok) return { ok: false, problems: [access.error] };

  const [settings, pricing, config] = await Promise.all([
    getSettings(year),
    getPricing(year),
    getCheckInConfig(year),
  ]);
  if (!settings || !pricing) return { ok: false, problems: [`${year} is not set up.`] };

  const checkpoint = deriveCheckpoints({
    days: settings.days,
    priceItems: pricing.items,
    config,
  }).find((c) => c.id === value.checkpointId);

  const refusals = checkInRecordProblems({
    recordId: value.id,
    checkpoint,
    mode: checkpoint?.mode ?? "individual",
    registrationId: value.registrationId,
    dojoId: value.dojoId,
  });
  if (refusals.length) return { ok: false, problems: refusals };

  // Built without the id, because the id *is* the document path — storing it
  // in the body too would be a second copy that a rename could disagree with.
  const body: Omit<CheckInRecord, "id"> = {
    year,
    checkpointId: value.checkpointId,
    action: value.action,
    ...(value.registrationId ? { registrationId: value.registrationId } : {}),
    dojoId: value.dojoId,
    ...(value.handouts?.length ? { handouts: value.handouts } : {}),
    ...(value.arrivedCount !== undefined ? { arrivedCount: value.arrivedCount } : {}),
    ...(value.fixesNeeded !== undefined ? { fixesNeeded: value.fixesNeeded } : {}),
    ...(value.pointPerson !== undefined ? { pointPerson: value.pointPerson } : {}),
    by: access.actor,
    byKind: access.actorKind,
    at: new Date().toISOString(),
  };

  const record: CheckInRecord = { id: value.id, ...body };

  try {
    await tournamentRef(year).collection("checkIns").doc(record.id).create(body);
  } catch (err) {
    // `ALREADY_EXISTS` is a retry of a write that landed — the response was
    // lost, not the record. Anything else is a real failure and the screen has
    // to say so rather than draw a tick.
    if (!isAlreadyExists(err)) {
      return {
        ok: false,
        problems: [
          err instanceof Error ? err.message : String(err),
          "Nothing was saved. Tap again — sending it twice cannot double-count.",
        ],
      };
    }
  }

  // Deliberately *not* one audit entry per tick. Two hundred people through a
  // door in twenty minutes is two hundred entries in a log whose whole value is
  // that somebody reads it, and the check-in collection is already the
  // append-only record of who ticked whom in and when — `/admin/check-in` is
  // its reader. What the changelog gets is the shape of the day: configuration,
  // and passes issued and revoked. See `saveCheckInConfig` and `door-admin.ts`.

  return { ok: true, record };
}

function isAlreadyExists(err: unknown): boolean {
  const code = (err as { code?: number | string } | null)?.code;
  return code === 6 || code === "already-exists";
}

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The modes, the handouts and which doors are run at all.
 *
 * Admin, not staff: a volunteer must not be able to turn Sunday from by-dojo to
 * individual halfway through a queue. Written to its own `meta/checkIn`
 * document rather than onto `TournamentSettings`, so the configuration form
 * cannot quietly drop a field it has never heard of — the trap `Division.offline`
 * already cost once.
 */
export async function saveCheckInConfig(year: string, input: unknown): Promise<CheckInMutation> {
  const guard = await requireAdmin();
  if (!guard.ok) return fail(guard.error);

  const parsed = checkInConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const now = new Date().toISOString();
  const config: CheckInConfig = {
    year,
    handouts: parsed.data.handouts,
    checkpoints: parsed.data.checkpoints,
    updatedAt: now,
  };

  try {
    await tournamentRef(year).collection("meta").doc("checkIn").set(config);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "checkIn.config",
    target: "meta/checkIn",
    note: `${config.checkpoints.filter((c) => c.enabled).length} door(s) open, ${config.handouts.length} handout(s).`,
  });

  return { ok: true };
}

/**
 * What one person's door history is, for the desk.
 *
 * Every record touching a registration, newest first, across every checkpoint.
 * This is the append-only log doing the job it exists for: "she says she
 * checked in on Saturday" has an answer, and it names who ticked her and when.
 */
export async function getCheckInHistory(
  year: string,
  registrationId: string
): Promise<CheckInRecord[]> {
  const guard = await requireStaff();
  if (!guard.ok) return [];
  try {
    const snap = await tournamentRef(year)
      .collection("checkIns")
      .where("registrationId", "==", registrationId)
      .get();
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as CheckInRecord)
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  } catch {
    return [];
  }
}

export interface CheckInHistoryRow {
  record: CheckInRecord;
  /** "Sunday tournament", "Saturday lunch" — falls back to the raw id if a checkpoint was since removed from the price list. */
  checkpointLabel: string;
  handoutLabels: { label: string; quantity: number }[];
}

/**
 * `getCheckInHistory` already existed, admin-guarded and correct,
 * and nothing called it — "she says she checked in on Saturday" had no answer
 * an organizer could reach. This is the same records with a checkpoint's
 * derived label and a handout's stored label resolved onto them, which is all
 * a desk needs and all `lib/check-in.ts` computes that a raw `CheckInRecord`
 * does not carry itself (a checkpoint is derived, never stored — see the note
 * at the top of that file).
 */
export async function getCheckInHistoryView(
  year: string,
  registrationId: string
): Promise<CheckInHistoryRow[]> {
  const guard = await requireStaff();
  if (!guard.ok) return [];

  const [records, settings, pricing, config] = await Promise.all([
    getCheckInHistory(year, registrationId),
    getSettings(year),
    getPricing(year),
    getCheckInConfig(year),
  ]);
  if (records.length === 0) return [];

  const checkpoints = deriveCheckpoints({
    days: settings?.days ?? [],
    priceItems: pricing?.items ?? [],
    config,
  });
  const checkpointLabel = new Map(
    checkpoints.map((c) => [c.id, c.dayLabel === c.label ? c.label : `${c.dayLabel} — ${c.label}`])
  );
  const handoutLabel = new Map((config?.handouts ?? []).map((h) => [h.id, h.label]));

  return records.map((record) => ({
    record,
    checkpointLabel: checkpointLabel.get(record.checkpointId) ?? record.checkpointId,
    handoutLabels: (record.handouts ?? []).map((h) => ({
      label: handoutLabel.get(h.id) ?? h.id,
      quantity: h.quantity,
    })),
  }));
}

export { registrationSubjectKey, subjectState };
