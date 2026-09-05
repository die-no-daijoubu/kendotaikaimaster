"use client";

import * as React from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The furniture a multi-step interview shares: a progress rail, an error list,
 * a heading and a pair of buttons.
 *
 * Split out of `registration-form.tsx` when that became a five-step flow rather
 * than a three-stage one — the same reason `/admin/brackets` is five files. It
 * lived in `app/register/` while registration was the only interview, and its
 * comment claimed even then that it knew nothing about registration. That was
 * almost true: `StepId` was a hardcoded union of registration's own step names,
 * which is what stopped the setup wizard reusing any of it.
 *
 * **Generic over the step id**, so each flow keeps its own exhaustive union and
 * still gets a compile error for a step it forgot to render.
 */

export interface StepDefinition<Id extends string = string> {
  id: Id;
  label: string;
}

/**
 * The rail across the top.
 *
 * **Scrolls rather than wraps on a phone**, because five steps at readable size
 * do not fit in 360px and a rail that wraps to two lines pushes the first
 * question below the fold. The current step is scrolled into view, so the thing
 * somebody is doing is always the thing they can see.
 */
export function Stepper<Id extends string>({
  steps,
  current,
}: {
  steps: StepDefinition<Id>[];
  current: Id;
}) {
  const index = steps.findIndex((s) => s.id === current);
  const currentRef = React.useRef<HTMLLIElement | null>(null);

  React.useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current]);

  return (
    <nav aria-label="Progress" className="mb-8 -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ol className="flex w-max items-center gap-2 text-xs sm:w-auto">
        {steps.map((step, i) => (
          <li
            key={step.id}
            ref={step.id === current ? currentRef : null}
            className="flex items-center gap-2"
            {...(step.id === current ? { "aria-current": "step" as const } : {})}
          >
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border font-medium",
                i < index && "border-primary bg-primary text-primary-foreground",
                i === index && "border-primary text-primary",
                i > index && "text-muted-foreground"
              )}
            >
              {i < index ? <Check className="size-3" /> : i + 1}
            </span>
            <span className={cn("whitespace-nowrap", i === index ? "font-medium" : "text-muted-foreground")}>
              {step.label}
            </span>
            {i < steps.length - 1 && <span className="mx-1 h-px w-4 shrink-0 bg-border" />}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Problems({ problems }: { problems: string[] }) {
  if (!problems.length) return null;
  return (
    <div
      role="alert"
      className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <ul className="space-y-1">
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
  );
}

/** The heading each step opens with, so every step is introduced the same way. */
export function StepHeading({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children && <p className="mt-1 text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

/** Back on the left, forward on the right, on every step that has both. */
export function StepNav({
  back,
  backLabel,
  forward,
  forwardLabel,
  busy,
}: {
  back?: () => void;
  backLabel?: string;
  forward: () => void;
  forwardLabel: string;
  busy?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 pt-2">
      {back ? (
        <Button variant="ghost" onClick={back} disabled={busy}>
          <ArrowLeft className="size-4" />
          {backLabel ?? "Back"}
        </Button>
      ) : (
        <span />
      )}
      <Button onClick={forward} disabled={busy}>
        {busy && <Loader2 className="size-4 animate-spin" />}
        {forwardLabel}
        {!busy && <ArrowRight className="size-4" />}
      </Button>
    </div>
  );
}
