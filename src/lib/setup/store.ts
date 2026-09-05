import "server-only";

import { db } from "@/lib/firebase/admin";
import { clearBrandCache } from "@/lib/brand-runtime";
import { getEventId, tournamentRef } from "@/lib/config";
import { eventYear } from "@/lib/events-store";
import { requireAdmin } from "@/lib/roles";
import { divisionSchema } from "@/lib/schemas";
import { applyConfig, taikaiConfigSchema, type SeedInputs } from "@/lib/seed/config";
import { SEED_DOJOS } from "@/lib/seed/dojos";
import { SEED_DIVISIONS } from "@/lib/seed/divisions";
import { SEED_PRICE_ITEMS, SEED_FEE_WAIVER, SEED_SETTINGS } from "@/lib/seed/event";
import {
  draftDivisions,
  planDivisions,
  planSampleDojos,
  reviewProblems,
  type ExistingDivision,
  type ExistingDojo,
  type SetupDraft,
} from "@/lib/setup/model";

/**
 * Reading and writing the setup wizard's draft — the request-bound half.
 *
 * `model.ts` next door is pure and decides everything; this file only talks to
 * Firestore. That split is what lets `npm run verify:setup-model` check the
 * rules with no server, and it is the same shape as `lib/config.ts` beside
 * `lib/tournament.ts`.
 */

/** Where a half-finished interview lives between sittings. */
const DRAFT_DOC = "setupDraft";

export interface SetupState {
  year: string;
  draft: SetupDraft;
  /** Divisions already in Firestore, for the reconciliation plan. */
  existing: ExistingDivision[];
  /** Dojos already in Firestore, so the invented ones can be cleared. */
  dojos: ExistingDojo[];
  /**
   * Whether anybody has entered.
   *
   * The wizard refuses to write once they have. A setup flow that can rewrite a
   * running tournament's divisions and prices is one that eventually will, and
   * the people it would hurt have already paid.
   */
  locked: boolean;
}

/** The sample data every unanswered question falls back to. */
export function setupDefaults(year: string): SeedInputs {
  return {
    year,
    settings: { ...SEED_SETTINGS, year },
    prices: SEED_PRICE_ITEMS,
    feeWaiver: SEED_FEE_WAIVER,
    dojos: SEED_DOJOS,
    divisions: SEED_DIVISIONS,
  };
}

/**
 * Whether the wizard is closed because somebody has entered.
 *
 * **One definition, because three screens ask it.** The page refuses on it,
 * `loadSetupState` reports it, and `/admin/config` decides whether to offer a
 * link with it — and a link that disagreed with the guard behind it would send
 * an organizer to a refusal, which the dashboard card's own note calls worse
 * than no link at all.
 *
 * One document is enough to answer a yes/no question; counting them all would
 * read the whole collection to learn nothing more.
 */
export async function setupLocked(year: string): Promise<boolean> {
  const snap = await tournamentRef(year).collection("registrations").limit(1).get();
  return !snap.empty;
}

export async function loadSetupState(year: string): Promise<SetupState> {
  const root = tournamentRef(year);

  const [draftSnap, divisionsSnap, dojosSnap, locked] = await Promise.all([
    root.collection("meta").doc(DRAFT_DOC).get(),
    root.collection("divisions").get(),
    root.collection("dojos").get(),
    setupLocked(year),
  ]);

  const stored = draftSnap.exists ? draftSnap.data()?.draft : undefined;
  // A draft that no longer parses — because the schema moved under it — is
  // dropped rather than half-loaded. Half-loaded is how somebody ends up
  // finishing an interview whose earlier answers silently vanished.
  const parsed = stored ? taikaiConfigSchema.safeParse(stored) : null;

  const existing: ExistingDivision[] = [];
  divisionsSnap.forEach((d) => {
    const data = d.data();
    existing.push({ id: d.id, name: data.name, setupKey: data.setupKey });
  });

  const dojos: ExistingDojo[] = [];
  dojosSnap.forEach((d) => {
    const data = d.data();
    dojos.push({ id: d.id, abbrev: data.abbrev ?? d.id, sample: data.sample === true });
  });

  /*
   * The draft's `year` is a **year**, not the event id this state was loaded
   * for, and for an event whose id is not its year those differ.
   *
   * `taikaiConfigSchema` requires four digits, so seeding the draft with
   * an event id made every autosave fail the schema — silently, because
   * the wizard reports a save failure nowhere and the page says "answers are
   * kept as you go". A visitor filled in the first step, came back, and found
   * it empty.
   */
  return {
    year,
    draft: parsed?.success ? parsed.data : { year: await eventYear(year) },
    existing,
    dojos,
    locked,
  };
}

export interface SetupResult {
  ok: boolean;
  problems?: string[];
}

/**
 * What the wizard is allowed to say when the schema refuses a draft.
 *
 * A zod message on its own is written for whoever wrote the schema: the logo
 * field left blank produced the single word pair "Invalid URL", on the last
 * step, with six steps of answers above it and nothing to say which one was
 * wrong. Naming the field costs one line and is the difference between a
 * fixable refusal and a dead end.
 *
 * The path is used rather than a lookup table of labels: a field added later
 * gets a usable message without anybody remembering to register it here.
 */
const FIELD_LABEL: Record<string, string> = {
  "event.name": "Event name",
  "event.longName": "Full event name",
  "event.organiser": "Host",
  "event.contactEmail": "Contact email",
  "event.siteUrl": "Website address",
  "event.logoUrl": "Logo address",
};

function describe(issues: { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((i) => {
    const path = i.path.map(String).join(".");
    if (!path) return i.message;
    return `${FIELD_LABEL[path] ?? path}: ${i.message}`;
  });
}

/**
 * The event these writes act on — **from the session, never from the payload.**
 *
 * This replaced `parsed.data.year ?? FALLBACK_YEAR` in both writers below, and
 * the reason is a hole rather than a tidy-up. `config.year` arrives inside a
 * document a browser posted, and it was being used to *locate* the tournament
 * that gets written. So the wizard wrote to whatever event the client named,
 * behind nothing but `requireAdmin()`. Naming somebody else's event was one
 * field away, and an admin of one event is not automatically an admin of the
 * next one: the event a write lands in has to come from the request, not from
 * the request body.
 *
 * The same shape of mistake as an entry point that chose a *collection* from
 * its payload: whatever a write is scoped to must be resolved server-side.
 *
 * `config.year` survives as what it always should have been: **content** — the
 * year the organizer says their event is, written into settings. It no longer
 * decides where anything lands.
 */
async function writeTarget(): Promise<string> {
  return getEventId();
}

/** Keep a half-finished interview. Never validated: a draft may be incomplete. */
export async function saveSetupDraft(draft: unknown): Promise<SetupResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const parsed = taikaiConfigSchema.safeParse(draft);
  if (!parsed.success) {
    return { ok: false, problems: describe(parsed.error.issues) };
  }

  await tournamentRef(await writeTarget())
    .collection("meta")
    .doc(DRAFT_DOC)
    .set({ draft: parsed.data, updatedAt: new Date().toISOString() }, { merge: true });

  return { ok: true };
}

/**
 * Write the tournament the draft describes.
 *
 * **Reconciles divisions rather than merging them.** `npm run seed` is additive
 * — it creates what is missing and updates what matches and never removes,
 * which is right for a hand-edited set and wrong for a generated one. Seeding a
 * preset over a different set left five divisions behind on a real project and
 * the public page would have listed all of them. So the wizard writes a
 * `setupKey` on everything it creates and only removes rows carrying one; a
 * division somebody added in `/admin/divisions` has no key and is untouched.
 */
export async function applySetup(draft: unknown): Promise<SetupResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const parsed = taikaiConfigSchema.safeParse(draft);
  if (!parsed.success) {
    return { ok: false, problems: describe(parsed.error.issues) };
  }

  const config = parsed.data;
  /*
   * Where it lands, and what it says, are two different values.
   *
   * `eventId` locates the tournament and comes from the session — see
   * `writeTarget`. `year` is content: the four-digit year written into
   * `settings.year`, which is the *event's* year rather than its id, because
   * an id is not a year and `taikaiConfigSchema` rightly refuses one.
   */
  const eventId = await writeTarget();
  const year = config.year ?? (await eventYear(eventId));
  const state = await loadSetupState(eventId);

  if (state.locked) {
    return {
      ok: false,
      problems: [
        "Somebody has already registered for this year, so setup will not overwrite it. " +
          "Change things in the admin screens instead.",
      ],
    };
  }

  const defaults = setupDefaults(year);
  const problems = reviewProblems(config, defaults);
  if (problems.length) return { ok: false, problems };

  const seed = applyConfig(defaults, config);
  const generated = draftDivisions(config);
  if (!generated) return { ok: false, problems: ["No divisions have been chosen."] };

  /**
   * The same schema `/admin/divisions` writes through.
   *
   * The wizard generates divisions rather than accepting them from a form, so
   * it is tempting to trust them — but "generated" is not "valid", and two
   * paths into one collection that disagree about what a division is will
   * disagree silently. `verify:setup` asserts every preset satisfies this; the
   * check here is what stops a hand-edited rule set in `taikai.config.json`
   * writing something the editor would have refused.
   */
  for (const { division } of generated) {
    const parsed = divisionSchema.safeParse(division);
    if (!parsed.success) {
      return {
        ok: false,
        problems: [
          `The division "${division.name}" is not valid: ${parsed.error.issues[0]?.message ?? "unknown"}.`,
        ],
      };
    }
  }

  const plan = planDivisions(generated, state.existing);
  // `eventId`, not `year` — this is the *location* half of the split above.
  const root = tournamentRef(eventId);
  const now = new Date().toISOString();
  const batch = db().batch();

  // The invented starting roster goes, and hostDojoIds stops pointing at it.
  const dojoPlan = planSampleDojos(
    state.dojos,
    (seed.settings.hostDojoIds as string[] | undefined) ?? []
  );

  batch.set(
    root.collection("meta").doc("settings"),
    { ...seed.settings, hostDojoIds: dojoPlan.hostDojoIds, updatedAt: now },
    { merge: true }
  );
  batch.set(
    root.collection("meta").doc("pricing"),
    { year, currency: "USD", items: seed.prices, feeWaiver: seed.feeWaiver, updatedAt: now },
    { merge: true }
  );

  for (const { id, setupKey, division } of [...plan.create, ...plan.update]) {
    batch.set(
      root.collection("divisions").doc(id),
      { ...division, year, setupKey, updatedAt: now },
      { merge: true }
    );
  }
  for (const id of plan.remove) {
    batch.delete(root.collection("divisions").doc(id));
  }
  for (const id of dojoPlan.remove) {
    batch.delete(root.collection("dojos").doc(id));
  }

  // The interview is over; a stale draft would reopen it half-answered.
  batch.delete(root.collection("meta").doc(DRAFT_DOC));

  await batch.commit();
  // Otherwise the colours somebody just picked take up to a minute to appear,
  // which reads as the setting not having worked.
  clearBrandCache();
  return { ok: true };
}
