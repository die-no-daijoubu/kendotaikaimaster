"use client";

import * as React from "react";
import { AlertCircle, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCents } from "@/lib/pricing";
import { blockingSteps, draftDivisions, type SetupDraft, type SetupStepId } from "@/lib/setup/model";

/**
 * What is about to be written, and what is still blank.
 *
 * **The unanswered list is the point of this step.** An organizer needs to
 * leave knowing what is not decided yet rather than believing they are
 * finished, so anything still blocking is listed with a link straight back to
 * the step that fixes it — not a message telling them to go and look.
 */
export function ReviewStep({
  draft,
  onJump,
}: {
  draft: SetupDraft;
  onJump: (step: SetupStepId) => void;
}) {
  const blocking = blockingSteps(draft);
  const divisions = draftDivisions(draft) ?? [];
  const days = draft.days ?? [];
  const prices = (draft.prices ?? []).filter((p) => p.active);

  return (
    <div className="space-y-6">
      {blocking.length > 0 && (
        <div className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <AlertCircle className="size-4 text-destructive" />
            Still to answer
          </div>
          <ul className="space-y-3">
            {blocking.map(({ step, problems }) => (
              <li key={step.id} className="text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{step.label}</span>
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={() => onJump(step.id)}>
                    Go there
                  </Button>
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}

      {blocking.length === 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/5 p-3 text-sm">
          <Check className="size-4 text-success" />
          Every question is answered.
        </div>
      )}

      <dl className="divide-y rounded-lg border bg-card text-sm">
        <Row label="Event">{draft.event?.longName || draft.event?.name || "—"}</Row>
        <Row label="Organised by">{draft.event?.organiser || "—"}</Row>
        <Row label="Contact">{draft.event?.contactEmail || "—"}</Row>
        <Row label="Days">
          {days.length
            ? days.map((d) => `${d.label || d.id} (${d.date})`).join(", ")
            : "—"}
        </Row>
        <Row label="Venues">
          {(draft.venues ?? []).map((v) => v.name).filter(Boolean).join(", ") || "—"}
        </Row>
        <Row label="Courts">{(draft.courts ?? []).join(", ") || "—"}</Row>
        <Row label="Divisions">
          {divisions.length ? `${divisions.length} — ${divisions.map((d) => d.division.name).join(", ")}` : "—"}
        </Row>
        <Row label="Who enters">{draft.registrationMode ?? "—"}</Row>
        {/* Only when it decides something — the same condition the step asks under. */}
        {(draft.registrationMode === "dojo" || draft.registrationMode === "both") && (
          <Row label="Dojo-entered waivers">
            {(draft.dojoEntryWaiver ?? "electronic") === "paper"
              ? "the club collects signed paper forms"
              : "each person signs for themselves"}
          </Row>
        )}
        <Row label="Registration">
          {(draft.registrationWindows ?? [])
            .map((w) => `${w.label} (${w.opensAt} → ${w.closesAt})`)
            .join(", ") || "—"}
        </Row>
        <Row label="Prices">
          {prices.length
            ? prices.map((p) => `${p.label} ${formatCents(p.amountCents)}`).join(", ")
            : "—"}
        </Row>
      </dl>

      <p className="text-xs text-muted-foreground">
        This writes the settings, the price list and the divisions, and{" "}
        <span className="font-medium">clears the sample dojos</span> — the invented clubs the app
        ships with so a fresh install has something to click. Anything you added yourself stays.
        Real clubs appear as they enter, or you can add them in{" "}
        <span className="font-medium">Dojos</span>. Everything here is editable afterwards in the
        admin screens.
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}
