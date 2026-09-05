"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Problems } from "@/components/step-chrome";
import { CheckField, TextField } from "@/app/register/fields";
import {
  ELECTRONIC_CONSENT_TEXT,
  GUARDIAN_PREAMBLE,
  WAIVER_TEXT,
} from "@/lib/waiver";

import { signWaiverAction } from "./actions";

/**
 * Signing a waiver your club left for you.
 *
 * Deliberately the same three separate acts `step-waiver.tsx` collects — the
 * consent, the intent, and the typed name — in the same order and the same
 * words. Not shared as a component, because the two screens differ in the one
 * thing that would have to be a prop on every line: this one signs **one**
 * person who already exists, from stored values, while the step signs everybody
 * in a draft cart. What must not diverge is the *record*, and that is single-
 * sourced in `lib/registration-waiver.ts`, which is the only writer.
 *
 * The waiver text is shown scrolled rather than collapsed, for the reason the
 * step gives: a waiver behind a "read more" link is a waiver nobody has been
 * shown.
 */
export function SignWaiverForm({
  registrationId,
  participantName,
  minor,
  guardianName,
}: {
  registrationId: string;
  participantName: string;
  minor: boolean;
  /** Prefilled from the entry, so the guardian is not made to retype it. */
  guardianName: string;
}) {
  const router = useRouter();
  const [consent, setConsent] = React.useState(false);
  const [intent, setIntent] = React.useState(false);
  const [signedName, setSignedName] = React.useState("");
  const [signedGuardianName, setSignedGuardianName] = React.useState(guardianName);
  const [problems, setProblems] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);

  const submit = async () => {
    setSaving(true);
    setProblems([]);
    const result = await signWaiverAction(registrationId, {
      consentToElectronicRecords: consent,
      intentToSign: intent,
      signedName,
      signedByGuardian: minor,
      ...(minor ? { guardianName: signedGuardianName } : {}),
    });
    setSaving(false);

    if (!result.ok) {
      setProblems(result.problems);
      return;
    }
    // Back to the list, where the entry now reads as signed. `refresh` first so
    // the server component re-renders against the write that just landed.
    router.refresh();
    router.push("/register/manage");
  };

  return (
    <div className="space-y-6">
      <div className="max-h-72 overflow-y-auto rounded-lg border bg-muted/30 p-4 text-xs leading-relaxed whitespace-pre-line">
        {WAIVER_TEXT}
        {minor && `\n\n${GUARDIAN_PREAMBLE}`}
      </div>

      <section className="space-y-4 rounded-lg border p-4">
        <header>
          <h2 className="font-medium">{participantName}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {minor
              ? "Signed by their parent or guardian, in the guardian's own name."
              : "Signed by this person, in their own name."}
          </p>
        </header>

        <CheckField
          checked={consent}
          onChange={setConsent}
          label="I agree to sign electronically"
          detail={ELECTRONIC_CONSENT_TEXT}
        />

        <CheckField
          checked={intent}
          onChange={setIntent}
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
            value={signedName}
            onChange={setSignedName}
          />
          {minor && (
            <TextField
              label="Parent or guardian's full name (the signer)"
              required
              value={signedGuardianName}
              onChange={setSignedGuardianName}
            />
          )}
        </div>
      </section>

      <Problems problems={problems} />

      <Button onClick={submit} disabled={saving} className="w-full sm:w-auto">
        {saving ? "Signing…" : "Sign the waiver"}
      </Button>
    </div>
  );
}
