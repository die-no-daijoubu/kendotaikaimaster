"use client";

/**
 * The two things somebody can ask about their own record: show me, and remove
 * me.
 *
 * They share a panel because they arrive in the same email and are usually
 * answered in the same sitting — and because putting the report next to the
 * removal makes the difference between them obvious. One is safe to run
 * whenever; the other is the only action on this page with no undo.
 *
 * The removal is deliberately the plainest control here and the hardest to
 * fire by accident. Both follow from the same fact: this is the only action
 * here with no undo, and the organizer running it is usually doing it once,
 * months after the event, from an email they were forwarded.
 *
 * So it does not ask "are you sure". It *shows what it will do* — the two lists
 * come from `lib/redaction.ts`, so the screen cannot promise something the code
 * does not do — and then asks the organizer to type the surname on the record
 * in front of them. A confirmation you can satisfy without reading is a
 * confirmation that catches nothing, and the mistake worth catching here is
 * redacting the wrong row.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, ShieldOff } from "lucide-react";
import { toast } from "sonner";

import { Problems } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { REDACTED_FIELD_SUMMARY, RETAINED_FIELD_SUMMARY, isRedacted } from "@/lib/redaction";
import type { Registration } from "@/types";
import { redactRegistrationAction } from "../actions";

export function RedactionPanel({ registration }: { registration: Registration }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problems, setProblems] = React.useState<string[]>([]);

  const surname = (registration.lastName ?? "").trim();
  // Case-insensitive, because the check is "are you looking at this row", not
  // "can you type". Whitespace trimmed for the same reason.
  const confirmed = typed.trim().toLowerCase() === surname.toLowerCase() && surname.length > 0;

  if (isRedacted(registration)) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldOff className="size-4" aria-hidden />
            Personal data removed
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>
            Removed on {new Date(registration.redactedAt!).toLocaleDateString()}
            {registration.redactedBy ? ` by ${registration.redactedBy}` : ""}.
          </p>
          {/*
            Still offered after redaction, and deliberately so: "show me what
            you still hold" is a fair question to ask *after* being told the
            data is gone, and the report distinguishes a field that was removed
            from one that was never filled in.
          */}
          <ReportLink registrationId={registration.id} />
          {/*
            Said out loud rather than left to be inferred from empty fields. An
            organizer looking at a blank address months later needs to know the
            difference between "removed on request" and "never asked", and that
            distinction is the whole content of a subject-access answer.
          */}
          <p>
            The entry keeps its dojo, rank, divisions and money so the year still
            adds up. The audit log kept every entry and lost the values inside
            them.
          </p>
        </CardContent>
      </Card>
    );
  }

  const run = async () => {
    setBusy(true);
    setProblems([]);
    const result = await redactRegistrationAction(registration.id);
    setBusy(false);
    if (!result.ok) {
      setProblems(result.problems);
      return;
    }

    setOpen(false);
    setTyped("");

    // A held sign-in record means the job is *not* finished, and saying
    // "removed" would be the wrong answer to give somebody who has just told a
    // registrant their data is gone. It names the years still holding them, so
    // the next step is obvious rather than something to go and work out.
    if (result.summary.registrantRecord === "held") {
      toast.warning(
        `Removed from ${registration.year}. Their sign-in record is still in use by ` +
          `${result.summary.heldBy.join(", ")} — redact those entries too to finish.`,
        { duration: 12_000 }
      );
    } else {
      toast.success("Personal data removed");
    }
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldOff className="size-4" aria-hidden />
          Data requests
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          The two things somebody can ask for about their own record. The report
          is safe to run at any time; the removal is not reversible.
        </p>

        <ReportLink registrationId={registration.id} />

        <p className="text-sm text-muted-foreground">
          To be forgotten: their name is reduced to the form the printed program
          uses, and the contact details, date of birth, guardian and signature
          text are removed here and everywhere else they were copied. The entry
          stays, so the event still adds up.
        </p>

        <Button variant="outline" onClick={() => setOpen(true)}>
          Remove personal data…
        </Button>

        {/*
          The trigger sits outside `Dialog`, which wraps the content only —
          the pattern `ended.tsx` uses. A `Dialog` here is Base UI's root, and
          a plain button parented to it is not a trigger; it renders and does
          nothing, which is exactly how this was wrong the first time.
        */}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                Remove {registration.firstName} {registration.lastName}&rsquo;s personal data?
              </DialogTitle>
              <DialogDescription>
                This cannot be undone. There is no copy kept to undo it from — that
                copy would be the thing being asked about.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 text-sm sm:grid-cols-2">
              <Summary title="Removed" items={REDACTED_FIELD_SUMMARY} />
              <Summary title="Kept" items={RETAINED_FIELD_SUMMARY} />
            </div>

            <p className="text-sm text-muted-foreground">
              The audit log keeps every entry — who changed what, and when. What it
              loses is the old values inside them.
            </p>

            <div className="space-y-1.5">
              <label className="text-sm font-medium" htmlFor="redaction-confirm">
                Type <span className="font-mono">{surname}</span> to confirm
              </label>
              <Input
                id="redaction-confirm"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                placeholder={surname}
              />
            </div>

            <Problems problems={problems} />

            <DialogFooter>
              <DialogClose render={<Button variant="ghost" disabled={busy} />}>Cancel</DialogClose>
              <Button variant="destructive" disabled={!confirmed || busy} onClick={run}>
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                Remove personal data
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

/**
 * A plain link rather than a button, because it is a file download and the
 * route is a GET. It writes its own audit entry when fetched — reading
 * somebody's complete record is an event, not a page view.
 */
function ReportLink({ registrationId }: { registrationId: string }) {
  return (
    <a
      className="inline-flex items-center gap-2 text-sm underline underline-offset-4"
      href={`/admin/registrations/${registrationId}/data`}
      download
    >
      <FileText className="size-4" aria-hidden />
      Download everything held about this person
    </a>
  );
}

function Summary({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <div className="space-y-1.5">
      <p className="font-medium">{title}</p>
      <ul className="space-y-1 text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
