"use client";

import * as React from "react";

import {
  ELECTRONIC_CONSENT_TEXT,
  GUARDIAN_PREAMBLE,
  WAIVER_TEXT,
} from "@/lib/waiver";

import { CheckField, TextField } from "./fields";
import { Problems, StepHeading, StepNav } from "@/components/step-chrome";
import { displayName, type ParticipantDraft } from "./form-model";

/**
 * Step 4 — the waiver, once, signed once per person.
 *
 * **The consolidation is presentational and the record is not.** Every
 * participant still gets their own `WaiverRecord`, with their own signature,
 * their own consent and their own snapshot of this exact text — that is what
 * makes it defensible, and none of it changes here. What changed is that a
 * family of three no longer scrolls the same 400 words three times.
 *
 * The three acts stay separate per person: consent to transact electronically,
 * the intent to sign, and the signature. ESIGN and UETA want them distinct, and
 * rolling them into one box is what makes a typed signature contestable. Two
 * adults registering together are two signers and give two consents; a parent
 * signing for two children is one person consenting twice, which is honest —
 * they are signing two documents.
 *
 * The rule the form states rather than assumes:
 *
 *   - An **adult** signs their own name. Nobody may sign for another adult.
 *   - A **minor's** line is signed by their parent or guardian, in the
 *     guardian's own name, carried from that participant's guardian fields.
 *   - A parent competing alongside a child signs **twice** — once as
 *     themselves, once as guardian. That is correct and is not optimised away.
 *
 * Enforced by `signatureNames()` in `lib/waiver.ts`, which is forgiving about
 * form and strict about identity.
 */

export interface WaiverStepProps {
  participants: ParticipantDraft[];
  /** Whether each participant needs a guardian to sign for them. */
  isMinor: (draft: ParticipantDraft) => boolean;
  onChange: (key: string, next: ParticipantDraft) => void;
  problems: string[];
  onBack: () => void;
  backLabel: string;
  onContinue: () => void;
}

export function WaiverStep(props: WaiverStepProps) {
  const anyMinor = props.participants.some(props.isMinor);

  return (
    <div className="space-y-6">
      <StepHeading title="Waiver" />

      {/* Scrollable rather than collapsed. A waiver behind a "read more" link
          is a waiver nobody has been shown. */}
      <div className="max-h-72 overflow-y-auto rounded-lg border bg-muted/30 p-4 text-xs leading-relaxed whitespace-pre-line">
        {WAIVER_TEXT}
        {anyMinor && `\n\n${GUARDIAN_PREAMBLE}`}
      </div>

      <div className="space-y-4">
        {props.participants.map((participant, index) => (
          <SignatureBlock
            key={participant.key}
            draft={participant}
            label={displayName(participant, index)}
            minor={props.isMinor(participant)}
            onChange={(next) => props.onChange(participant.key, next)}
          />
        ))}
      </div>


      <Problems problems={props.problems} />

      <StepNav
        back={props.onBack}
        backLabel={props.backLabel}
        forward={props.onContinue}
        forwardLabel="Review and pay"
      />
    </div>
  );
}

function SignatureBlock({
  draft,
  label,
  minor,
  onChange,
}: {
  draft: ParticipantDraft;
  label: string;
  minor: boolean;
  onChange: (next: ParticipantDraft) => void;
}) {
  const setWaiver = (patch: Partial<ParticipantDraft["waiver"]>) =>
    onChange({ ...draft, waiver: { ...draft.waiver, ...patch } });

  const guardian = `${draft.guardianFirstName} ${draft.guardianLastName}`.trim();

  return (
    <section className="space-y-4 rounded-lg border p-4">
      <header>
        <h3 className="font-medium">{label}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {minor
            ? guardian
              ? `Signed by ${guardian}, as parent or guardian.`
              : "Signed by their parent or guardian."
            : "Signed by this person, in their own name."}
        </p>
      </header>

      <CheckField
        checked={draft.waiver.consentToElectronicRecords}
        onChange={(v) => setWaiver({ consentToElectronicRecords: v })}
        label="I agree to sign electronically"
        detail={ELECTRONIC_CONSENT_TEXT}
      />

      <CheckField
        checked={draft.waiver.intentToSign}
        onChange={(v) => setWaiver({ intentToSign: v })}
        label={
          minor
            ? "I have read the waiver above and intend my typed name to be my signature on behalf of my child"
            : "I have read the waiver above and intend my typed name to be my signature"
        }
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={minor ? "Participant's full name" : "Type your full name to sign"}
          required
          value={draft.waiver.signedName}
          onChange={(v) => setWaiver({ signedName: v })}
        />
        {minor && (
          <TextField
            label="Parent or guardian's full name (the signer)"
            required
            value={draft.waiver.guardianName}
            onChange={(v) => setWaiver({ guardianName: v })}
          />
        )}
      </div>
    </section>
  );
}
