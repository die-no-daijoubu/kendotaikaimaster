"use client";

/**
 * The waiver, at the desk: what was signed, or a way to record what was.
 *
 * Two things live here and the second is new.
 *
 * **Saying whether an entry is signed at all.** The desk showed nothing about
 * the waiver, so the one screen an organizer opens when somebody is standing in
 * front of them could not answer the question the door actually asks.
 *
 * **Recording a paper signature against an entry that has none.** Until now the
 * only route from unsigned to signed was the person clicking their own emailed
 * link — `signWaiver` requires the registrant themselves. The door desk writes a
 * paper waiver, but only while *creating* a walk-up; it cannot resolve an entry
 * that already exists. So a competitor entered by their club in October, who
 * ignored three emails and turns up on the Saturday, had exactly one path: sign
 * it on their phone, at the desk, with a queue behind them.
 *
 * This is the alternative, and it is deliberately not a shortcut. What it writes
 * is a *transcription* — `method: "paper"`, no consent to electronic records, no
 * IP, no browser, and `recordedBy` naming the organizer. The paper is the
 * record; this is the index to it.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, PenLine } from "lucide-react";
import { toast } from "sonner";

import { Problems } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { Registration } from "@/types";
import { recordPaperWaiverAction } from "../actions";

export function WaiverPanel({ registration }: { registration: Registration }) {
  const router = useRouter();
  const [signedName, setSignedName] = React.useState("");
  const [guardianName, setGuardianName] = React.useState("");
  const [collected, setCollected] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problems, setProblems] = React.useState<string[]>([]);

  const ended = registration.status === "cancelled" || registration.status === "withdrawn";
  const waiver = registration.waiver;
  const minor = registration.isMinor;

  if (waiver) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <PenLine className="size-4" aria-hidden />
            Waiver signed
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          <p>
            Signed as <span className="font-medium text-foreground">{waiver.signedName}</span> on{" "}
            {waiver.signedDate}
            {waiver.signedByGuardian && waiver.guardianName
              ? `, by ${waiver.guardianName} as guardian`
              : ""}
            .
          </p>
          <p>
            {/*
              The method is the whole difference between the two records, and a
              screen that showed only "signed" would hide it. An electronic
              signature carries a verified address, an IP and a browser; a paper
              one carries an organizer's name and a form in a folder.
            */}
            {waiver.method === "paper"
              ? `Recorded from a paper form${waiver.recordedBy ? ` by ${waiver.recordedBy}` : ""}. The signed form is the record; this is the index to it.`
              : "Signed electronically, in their own browser, against an address they had proved they control."}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (ended) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">No waiver</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          This entry ended before it was signed, so there is nothing to record.
        </CardContent>
      </Card>
    );
  }

  const ready = collected && signedName.trim() && (!minor || guardianName.trim());

  const submit = async () => {
    setBusy(true);
    setProblems([]);
    const result = await recordPaperWaiverAction(registration.id, {
      collected: true,
      signedName: signedName.trim(),
      signedByGuardian: minor,
      ...(guardianName.trim() ? { guardianName: guardianName.trim() } : {}),
    });
    setBusy(false);
    if (result.ok) {
      toast.success("Paper waiver recorded");
      router.refresh();
    } else {
      setProblems(result.problems);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PenLine className="size-4" aria-hidden />
          Not signed yet
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          They can still sign from the link they were emailed. If they have signed
          a paper form at the desk instead, record it here — type the name as it
          is written on the form.
        </p>

        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="waiver-signed-name">
            Name as signed
          </label>
          <Input
            id="waiver-signed-name"
            value={signedName}
            onChange={(e) => setSignedName(e.target.value)}
            placeholder={`${registration.firstName} ${registration.lastName}`.trim()}
            autoComplete="off"
          />
        </div>

        {minor && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="waiver-guardian-name">
              Guardian who signed
            </label>
            <Input
              id="waiver-guardian-name"
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
              placeholder={
                registration.guardian
                  ? `${registration.guardian.firstName} ${registration.guardian.lastName}`.trim()
                  : undefined
              }
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">
              Under 18, so the form has to carry a guardian&rsquo;s signature.
            </p>
          </div>
        )}

        {/*
          Ticked deliberately rather than implied by the name being filled in —
          `paperWaiverSchema.collected` is a `literal(true)` for the same reason,
          and this is the sentence an organizer is actually attesting to.
        */}
        <label className="flex cursor-pointer gap-3 text-sm">
          <Checkbox
            className="mt-0.5 shrink-0"
            checked={collected}
            onCheckedChange={(v) => setCollected(v === true)}
          />
          <span>I have their signed paper form.</span>
        </label>

        <Problems problems={problems} />

        <Button disabled={!ready || busy} onClick={submit}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Record the paper waiver
        </Button>
      </CardContent>
    </Card>
  );
}
