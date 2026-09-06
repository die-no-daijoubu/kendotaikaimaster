import { contrastRatio } from "@/lib/color";
import { divisionId } from "@/lib/divisions";
import {
  applyConfig,
  configProblems,
  type SeedInputs,
  type TaikaiConfig,
} from "@/lib/seed/config";
import { unansweredQuestions } from "@/lib/privacy-notice";
import {
  generateDivisions,
  presetById,
  ruleProblems,
  type SeedDivision,
} from "@/lib/setup/presets";

/**
 * The setup wizard's model: what a draft is, when a step is answerable, and
 * what writing it actually changes.
 *
 * Pure. `npm run verify:setup` exercises all of it with no server, no Firestore
 * and no browser, which is the only reason the rules below can be trusted — a
 * wizard's logic is otherwise only ever tested by clicking through it.
 *
 * **A draft is a `TaikaiConfig`.** Not a parallel shape that has to be mapped
 * onto one. The CLI writes that file and the wizard builds the same object in
 * memory, so both paths reach `applyConfig` and `configProblems` and cannot
 * drift into disagreeing about what a valid tournament is. Everything the
 * wizard adds — which step you are on, what is still blank — is derived, never
 * stored alongside it.
 */

export type SetupDraft = TaikaiConfig;

type DraftPrice = NonNullable<SetupDraft["prices"]>[number];

/**
 * Whether this price belongs to one day, and so to the weekend step.
 *
 * The two screens divide the price list between them and must not disagree:
 * a row neither claims is a row nobody can edit, and a row both claim is one
 * that appears to change by itself. One predicate, read by both.
 *
 * Deliberately narrow. An `event-day` row naming *two* days is a bundle
 * however it is labelled, and belongs to the money step — which is also what
 * keeps an older draft's rows visible somewhere rather than nowhere.
 */
export function isDayPrice(price: DraftPrice, dayId?: string): boolean {
  const days = price.dayIds ?? [];
  if (price.kind !== "event-day" || days.length !== 1) return false;
  return dayId === undefined || days[0] === dayId;
}

export type SetupStepId = "event" | "weekend" | "competition" | "entry" | "money" | "review";

export interface SetupStep {
  id: SetupStepId;
  label: string;
  /** The question the step is really asking, shown under the heading. */
  lead: string;
}

/**
 * Six, for the same reason registration has six: past that a progress rail
 * stops reassuring and starts intimidating.
 *
 * Venues sit inside "weekend" rather than having their own step, because nobody
 * thinks about a venue except as "where Saturday is".
 */
export const SETUP_STEPS: SetupStep[] = [
  { id: "event", label: "Your event", lead: "What it is called and who runs it." },
  { id: "weekend", label: "The weekend", lead: "Which days, where, and what happens on each." },
  { id: "competition", label: "Competition", lead: "Courts, divisions and teams." },
  { id: "entry", label: "Entry", lead: "Who enters, and when registration is open." },
  { id: "money", label: "Money", lead: "What it costs, and who is a guest." },
  { id: "review", label: "Review", lead: "What will be written, and what is still open." },
];

/** "The name of…" → "the name of…", so it reads on after a colon. */
function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** AA for body text. The brand pair carries headings and a button label. */
export const CONTRAST_AA = 4.5;

export interface StepState {
  /** Blocks the step. Answer these before moving on. */
  problems: string[];
  /** Worth saying, but the organizer may proceed. It is their event. */
  warnings: string[];
}

const EMPTY: StepState = { problems: [], warnings: [] };

function required(value: string | undefined | null, label: string, problems: string[]) {
  if (!value || !value.trim()) problems.push(`${label} is needed.`);
}

/**
 * Whether a step can be left, and what to say about it.
 *
 * **Per step, not the whole draft.** Running the full cross-reference check on
 * step two would report that prices name a day that does not exist yet, which is
 * true and useless — the organizer has not reached prices. The complete check
 * runs once, on review, where every answer exists.
 */
export function stepState(step: SetupStepId, draft: SetupDraft): StepState {
  const problems: string[] = [];
  const warnings: string[] = [];

  switch (step) {
    case "event": {
      const e = draft.event ?? {};
      required(e.name, "A short name", problems);
      required(e.longName, "A full name", problems);
      required(e.organiser, "Who organises it", problems);
      required(e.contactEmail, "A contact address", problems);
      required(e.timeZone, "A time zone for the hall", problems);

      const brand = draft.brand ?? {};
      if (brand.primary && brand.accent) {
        const ratio = contrastRatio(brand.primary, brand.accent);
        if (ratio < CONTRAST_AA) {
          // Warned rather than blocked: it is their event, and a refusal with
          // no number on it teaches nothing.
          warnings.push(
            `Those two colours are close — ${ratio.toFixed(1)}:1, below the ${CONTRAST_AA}:1 ` +
              `that keeps text readable. The accent is used for button labels on the dark panel.`
          );
        }
      }
      if (draft.event?.logoUrl && !/^https?:\/\//i.test(draft.event.logoUrl)) {
        problems.push("A logo address must start with http:// or https://.");
      }

      /*
       * Warned, never blocked — and this is the one warning here that is not
       * about taste.
       *
       * Blocking would be wrong: an organizer setting the app up in July cannot
       * be expected to have their insurer's answer on waiver retention that
       * afternoon, and a wizard that refuses to continue until they do is a
       * wizard nobody finishes. But `/privacy` publishes either way, so an
       * unanswered question is *already visible to registrants* — saying so
       * here is only telling the organizer what their own site says.
       *
       * `unansweredQuestions` is the same function the page calls, so the
       * warning and the page cannot disagree about what is still open.
       */
      for (const question of unansweredQuestions(draft.privacy, e.contactEmail)) {
        warnings.push(`Your privacy notice is unfinished: ${lowerFirst(question)}`);
      }
      break;
    }

    case "weekend": {
      const days = draft.days ?? [];
      const venues = draft.venues ?? [];
      if (!days.length) problems.push("At least one day is needed.");

      const venueIds = new Set(venues.map((v) => v.id));
      for (const d of days) {
        if (!d.label?.trim()) problems.push(`A day on ${d.date} has no name.`);
        if (d.venueId && !venueIds.has(d.venueId)) {
          problems.push(`"${d.label}" is at a venue that is not in the list.`);
        }
        if (draft.year && !d.date.startsWith(`${draft.year}-`)) {
          problems.push(`"${d.label}" is dated ${d.date}, which is not in ${draft.year}.`);
        }
        if (d.startsAt && d.endsAt && d.endsAt <= d.startsAt) {
          problems.push(`"${d.label}" finishes before it starts.`);
        }
      }
      for (const v of venues) {
        if (!v.name?.trim() || !v.address?.trim()) {
          problems.push("Every venue needs a name and an address.");
          break;
        }
      }
      if (days.length && !days.some((d) => d.kind === "tournament")) {
        warnings.push("No day is marked as a tournament, so there is nothing to draw brackets for.");
      }
      break;
    }

    case "competition": {
      if (!draft.courts?.length) problems.push("At least one court is needed.");

      const spec = draft.divisions;
      const rules = spec?.rules ?? presetById(spec?.preset ?? "")?.rules;
      if (!spec || !rules) {
        problems.push("Choose a starting set of divisions.");
      } else {
        for (const p of ruleProblems(rules)) problems.push(p);
        const generated = generateDivisions(rules, spec.exclude ?? []);
        if (!generated.length) problems.push("That leaves no divisions at all — nobody could enter.");

        const courts = draft.courts?.length ?? 0;
        if (courts && generated.length > courts * 6) {
          warnings.push(
            `${generated.length} divisions across ${courts} court${courts === 1 ? "" : "s"} is a long day. ` +
              `The schedule grid will tell you whether it fits.`
          );
        }
      }
      break;
    }

    case "entry": {
      if (!draft.registrationMode) problems.push("Say who may enter.");

      const windows = draft.registrationWindows ?? [];
      const dayIds = new Set((draft.days ?? []).map((d) => d.id));
      if (!windows.length) problems.push("At least one registration window is needed, or nobody can enter.");

      for (const w of windows) {
        if (!w.label?.trim()) problems.push("Every registration window needs a name.");
        if (w.closesAt < w.opensAt) problems.push(`"${w.label}" closes before it opens.`);
        for (const id of w.allowedDayIds) {
          if (!dayIds.has(id)) problems.push(`"${w.label}" sells a day that is not in your weekend.`);
        }
        if (!w.allowedDayIds.length) problems.push(`"${w.label}" sells no days.`);
      }
      break;
    }

    case "money": {
      const prices = draft.prices ?? [];
      const dayIds = new Set((draft.days ?? []).map((d) => d.id));
      if (!prices.length) problems.push("At least one price is needed.");

      for (const p of prices) {
        if (!p.label?.trim()) problems.push("Every price needs a label.");
        for (const id of p.dayIds ?? []) {
          if (!dayIds.has(id)) problems.push(`"${p.label}" sells a day that is not in your weekend.`);
        }
        if (p.youthAmountCents != null && p.youthAmountCents > p.amountCents) {
          problems.push(`"${p.label}": the youth price is higher than the adult one.`);
        }
      }
      if (prices.length && prices.every((p) => !p.active)) {
        problems.push("Every price is switched off, so nothing can be bought.");
      }
      break;
    }

    case "review":
      // The whole thing, now that every answer exists.
      return EMPTY;
  }

  return { problems, warnings };
}

/** Every step that still blocks, in wizard order. Empty means ready to write. */
export function blockingSteps(draft: SetupDraft): { step: SetupStep; problems: string[] }[] {
  return SETUP_STEPS.filter((s) => s.id !== "review")
    .map((step) => ({ step, problems: stepState(step.id, draft).problems }))
    .filter((s) => s.problems.length > 0);
}

/**
 * The complete check, for the review step — the merged tournament, not the
 * draft, so a price selling a day removed two steps ago is caught.
 */
export function reviewProblems(draft: SetupDraft, defaults: SeedInputs): string[] {
  const blocking = blockingSteps(draft).flatMap(({ step, problems }) =>
    problems.map((p) => `${step.label}: ${p}`)
  );
  return [...blocking, ...configProblems(applyConfig(defaults, draft), draft)];
}

// ── Divisions the wizard owns ───────────────────────────────────────────────

/** A division already in Firestore, as much of it as reconciliation needs. */
export interface ExistingDivision {
  id: string;
  name: string;
  /** Set by the wizard on everything it writes. Absent means hand-made. */
  setupKey?: string;
}

export interface DivisionPlan {
  create: { id: string; setupKey: string; division: SeedDivision }[];
  update: { id: string; setupKey: string; division: SeedDivision }[];
  /** Ids to delete: the wizard wrote them, and the rules no longer produce them. */
  remove: string[];
  /** Ids left alone because the wizard did not write them. */
  untouched: string[];
}



/**
 * What to write so Firestore matches the rules — **reconcile, not merge**.
 *
 * `npm run seed` is additive: it creates what is missing and updates what
 * matches, and never removes. That is right for a hand-edited set, where
 * deleting what the seed does not recognise would destroy an organizer's work.
 * It is wrong for a generated one, where the rules are the whole truth —
 * seeding a preset over a different set left five divisions behind, and the
 * public divisions page would have listed all of them.
 *
 * So ownership is tracked. `setupKey` is written on everything the wizard
 * creates, and only rows carrying one are candidates for removal. A division
 * somebody added by hand in `/admin/divisions` has no key and is never touched.
 *
 * **Matching is by `setupKey`, not by id.** Ids are slugs of the name, so
 * renaming a band would otherwise orphan the old row and create a new one
 * instead of renaming it.
 */
export { divisionId };

export function planDivisions(
  generated: { key: string; division: SeedDivision }[],
  existing: readonly ExistingDivision[]
): DivisionPlan {
  const byKey = new Map<string, ExistingDivision>();
  const untouched: string[] = [];

  for (const row of existing) {
    if (row.setupKey) byKey.set(row.setupKey, row);
    else untouched.push(row.id);
  }

  const plan: DivisionPlan = { create: [], update: [], remove: [], untouched };
  const wanted = new Set<string>();

  for (const { key, division } of generated) {
    wanted.add(key);
    const id = divisionId(division.name);
    const found = byKey.get(key);
    if (found) plan.update.push({ id, setupKey: key, division });
    else plan.create.push({ id, setupKey: key, division });
  }

  for (const [key, row] of byKey) {
    if (!wanted.has(key)) plan.remove.push(row.id);
  }

  return plan;
}

// ── Offering the interview ──────────────────────────────────────────────────

/** As much of a `SetupCheck` as the decision below needs. */
export interface CheckLike {
  id: string;
  state: "ok" | "todo" | "blocked";
}

/**
 * Whether the dashboard should offer the setup interview.
 *
 * `/admin/setup` is deliberately absent from the sidebar: after the first run
 * it is the wrong tool, because the editors handle "change one price" and a
 * wizard does not. But a first-run wizard nobody can reach is not a feature,
 * and the person who most needs it has just deployed and does not know the URL.
 *
 * So it is offered exactly while it is the right answer, and two conditions
 * decide that:
 *
 *   - **admin**, because it writes settings, prices and the whole division set
 *     in one act;
 *   - **nobody has registered**, matching the guard on the page itself — a link
 *     that leads to a refusal is worse than no link.
 *
 * **A third condition was removed, and the removal is the point.**
 * It also required that something still be unconfigured, so that the card
 * "stops appearing once it has nothing left to offer". That reads as tidiness
 * and behaves as a trap: an organizer who has worked down the checklist but has
 * not opened registration is exactly the person who might want to start over —
 * they have just seen the shape of what they built and decided it is wrong —
 * and the tool for doing that had disappeared from the only screen offering it.
 * Nothing is lost by keeping it: the wizard is still refused the moment anybody
 * has entered, which is the condition that actually protects somebody's work.
 *
 * Here rather than inline in the page so it can be checked without a browser.
 */
export function offerSetupWizard(checks: readonly CheckLike[], isAdmin: boolean): boolean {
  if (!isAdmin) return false;

  const stateOf = (id: string) => checks.find((c) => c.id === id)?.state;
  // An absent check reads as "not offered": a checks array that could not be
  // built (Firestore unreachable) must not produce a link into a wizard that
  // would then write against a database nobody could read.
  return stateOf("registrations") === "todo";
}

// ── Sample dojos ────────────────────────────────────────────────────────────

/** A dojo already in Firestore, as much of it as the clear-out needs. */
export interface ExistingDojo {
  id: string;
  abbrev: string;
  /** Written by the seed on the invented starting roster. Absent means real. */
  sample?: boolean;
}

export interface DojoPlan {
  /** Ids to delete: invented clubs nobody invited. */
  remove: string[];
  /** Ids left alone because somebody entered them deliberately. */
  keep: string[];
  /** `hostDojoIds` with references to removed clubs dropped. */
  hostDojoIds: string[];
}

/**
 * What to do about the sample roster when setup finishes.
 *
 * The seed invents twenty-one clubs so a fresh install has something to click.
 * They are not real, and an organizer who finishes setup with them still in
 * place has a registration form offering Bayside Kenyukai to every competitor.
 *
 * **Only `sample` rows are removed.** A club typed in by hand, or created by
 * somebody entering under "Other, Not Listed", has no flag and is never
 * touched — the same ownership rule as `planDivisions`, for the same reason.
 *
 * **`hostDojoIds` is pruned to match.** It defaults to sample abbreviations, and
 * leaving them behind would point the volunteer page and the organizer dinner
 * at clubs that no longer exist.
 */
export function planSampleDojos(
  existing: readonly ExistingDojo[],
  hostDojoIds: readonly string[]
): DojoPlan {
  const remove: string[] = [];
  const keep: string[] = [];
  const removedAbbrevs = new Set<string>();

  for (const d of existing) {
    if (d.sample) {
      remove.push(d.id);
      removedAbbrevs.add(d.abbrev);
    } else {
      keep.push(d.id);
    }
  }

  return {
    remove,
    keep,
    hostDojoIds: hostDojoIds.filter((id) => !removedAbbrevs.has(id)),
  };
}

/**
 * The divisions a draft asks for, ready to plan against Firestore.
 *
 * Returns `null` when the draft names no division set at all, which is a step
 * the organizer has not reached rather than an empty tournament.
 */
export function draftDivisions(draft: SetupDraft): { key: string; division: SeedDivision }[] | null {
  const spec = draft.divisions;
  const rules = spec?.rules ?? presetById(spec?.preset ?? "")?.rules;
  if (!spec || !rules) return null;
  return generateDivisions(rules, spec.exclude ?? []);
}
