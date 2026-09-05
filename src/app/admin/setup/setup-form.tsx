"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Info } from "lucide-react";

import { Problems, StepHeading, StepNav, Stepper, type StepDefinition } from "@/components/step-chrome";
import {
  SETUP_STEPS,
  stepState,
  type SetupDraft,
  type SetupStepId,
} from "@/lib/setup/model";

import { applySetupAction, saveDraftAction } from "./actions";
import { EventStep } from "./step-event";
import { WeekendStep } from "./step-weekend";
import { CompetitionStep } from "./step-competition";
import { EntryStep } from "./step-entry";
import { MoneyStep } from "./step-money";
import { ReviewStep } from "./step-review";

/**
 * The setup interview's shell: which step, the draft, and the two writes.
 *
 * **It holds the draft and nothing else decides anything.** Every rule about
 * whether a step may be left lives in `lib/setup/model.ts`, which is pure and
 * checked by `npm run verify:setup-model`. This file's job is to render what
 * that says and to move between steps — a wizard whose logic is spread through
 * its components can only ever be tested by clicking, which finds the path
 * somebody happened to take and none of the others.
 *
 * **The draft is saved on every step change, not on a Save button.** Nobody
 * fills this in one sitting, and an afternoon of answers lost to a closed tab
 * is the sort of thing that stops somebody coming back.
 */
export function SetupForm({ year, initial }: { year: string; initial: SetupDraft }) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<SetupDraft>({ ...initial, year: initial.year ?? year });
  const [step, setStep] = React.useState<SetupStepId>("event");
  const [busy, setBusy] = React.useState(false);
  const [showProblems, setShowProblems] = React.useState(false);
  const [saveFailed, setSaveFailed] = React.useState<string[]>([]);
  const [done, setDone] = React.useState(false);

  const steps: StepDefinition<SetupStepId>[] = React.useMemo(
    () => SETUP_STEPS.map((s) => ({ id: s.id, label: s.label })),
    []
  );
  const current = SETUP_STEPS.find((s) => s.id === step)!;
  const { problems, warnings } = stepState(step, draft);

  const update = React.useCallback((patch: Partial<SetupDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setShowProblems(false);
  }, []);

  /**
   * Keeping the draft is best-effort on purpose.
   *
   * A failed save must not block somebody from carrying on answering — the
   * answers are still in the browser, and refusing to advance because Firestore
   * hiccuped would lose more than it protects. It is reported, not enforced.
   */
  const keep = React.useCallback(async (next: SetupDraft) => {
    const result = await saveDraftAction(next);
    setSaveFailed(result.ok ? [] : (result.problems ?? ["The draft could not be saved."]));
  }, []);

  const go = (to: SetupStepId) => {
    setStep(to);
    setShowProblems(false);
    void keep(draft);
    window.scrollTo({ top: 0 });
  };

  const index = SETUP_STEPS.findIndex((s) => s.id === step);
  const back = index > 0 ? () => go(SETUP_STEPS[index - 1].id) : undefined;

  const forward = async () => {
    if (problems.length) {
      setShowProblems(true);
      return;
    }
    if (step !== "review") {
      go(SETUP_STEPS[index + 1].id);
      return;
    }

    setBusy(true);
    const result = await applySetupAction(draft);
    setBusy(false);
    if (!result.ok) {
      setSaveFailed(result.problems ?? ["Setup could not be written."]);
      setShowProblems(true);
      return;
    }
    setDone(true);
    router.refresh();
  };

  if (done) {
    return (
      <main className="mx-auto max-w-2xl space-y-6 p-6">
        <div className="flex items-start gap-3 rounded-lg border bg-card p-6">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
          <div className="space-y-2 text-sm">
            <p className="text-base font-medium text-foreground">{year} is set up.</p>
            <p className="text-muted-foreground">
              Everything here is editable from the admin screens now, with your entries in front of
              you. The dashboard lists what is still outstanding before registration can open.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Set up {year}</h1>
        <p className="text-sm text-muted-foreground">
          Answers are kept as you go. You can leave and come back.
        </p>
      </header>

      <Stepper steps={steps} current={step} />

      <div className="space-y-6">
        <StepHeading title={current.label}>{current.lead}</StepHeading>

        {step === "event" && <EventStep draft={draft} onChange={update} />}
        {step === "weekend" && <WeekendStep draft={draft} onChange={update} />}
        {step === "competition" && <CompetitionStep draft={draft} onChange={update} />}
        {step === "entry" && <EntryStep draft={draft} onChange={update} />}
        {step === "money" && <MoneyStep draft={draft} onChange={update} />}
        {step === "review" && <ReviewStep draft={draft} onJump={go} />}

        {warnings.length > 0 && (
          <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-warn" />
            <ul className="space-y-1">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {showProblems && <Problems problems={[...problems, ...saveFailed]} />}
        {!showProblems && saveFailed.length > 0 && <Problems problems={saveFailed} />}

        <StepNav
          back={back}
          forward={forward}
          forwardLabel={step === "review" ? `Set up ${year}` : "Continue"}
          busy={busy}
        />
      </div>
    </main>
  );
}
