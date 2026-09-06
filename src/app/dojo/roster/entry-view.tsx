"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Problems, StepHeading } from "@/components/step-chrome";
import {
  blankParticipant,
  detailProblems,
  displayName,
  draftIsMinor,
  toDojoEntry,
  toQuote,
  type ParticipantDraft,
  type PaperWaiverDraft,
  type SubmissionOptions,
} from "@/app/register/form-model";
import type { ParticipantFormConfig } from "@/app/register/participant-form";
import { evaluateDivisions } from "@/lib/eligibility";
import { formatCents } from "@/lib/pricing";
import { waiverModeNote } from "@/lib/dojo-entry";
import type { DojoEntryResult } from "@/lib/dojo-portal-writes/entries";
import type { DojoEntryMethod, DojoEntryWaiver } from "@/types";
import { ImportRoster } from "./import-roster";

import { EntryPersonCard } from "./entry-person";
import { quoteDojoEntryAction, submitDojoEntryAction } from "./entry-actions";

/**
 * The rep's Enter-people screen.
 *
 * ## What it is not
 *
 * It is not the registration form with a different guard, and the difference is
 * not cosmetic. The public form asks one adult for their own answers and takes
 * their signature; this asks one person for twenty other people's answers and
 * takes nobody's. `lib/dojo-entry.ts` has the whole argument.
 *
 * ## Three things it deliberately keeps from the public form
 *
 *   - **`ParticipantForm` itself**, in edit mode. Every rule about which
 *     questions apply to whom — the guardian block, the youth bands, which
 *     divisions a rank and an age make available, whether the exam is offered —
 *     already lives there and in `evaluateDivisions`. A second copy for reps
 *     would be a second set of answers to the same questions.
 *   - **A quote from the server.** The running total is `quoteRegistrationCart`,
 *     the same call the review step makes, and never arithmetic in this file.
 *     A rep committing a club to twenty entries has to see the figure that will
 *     actually be charged.
 *   - **`detailProblems`.** What is still missing per person, in the order
 *     somebody reads a form, and it is the same function the public form gates
 *     step 2 on. The server checks everything again regardless.
 *
 * ## And one it drops
 *
 * `signatureProblems`. There is no signature to check, which is the entire
 * reason this screen exists — see `waiverModeNote` for what a rep is told
 * instead, and it is the same sentence the server enforces.
 */
export interface EntryViewConfig extends Omit<ParticipantFormConfig, "hidePrices"> {
  ageCutoffDate: string;
  shinsaOffered: boolean;
}

export function EntryView({
  config,
  audience = "rep",
  submitBatch,
  method,
  eventName,
  waiverMode,
  windowLabel,
  maxPerBatch,
  problems: blocking,
}: {
  config: EntryViewConfig;
  /**
   * Who is looking at this screen.
   *
   * Only wording. Both audiences submit the same batch through the same
   * `enterDojoBatch`, and an organizer is doing the club's action openly rather
   * than a privileged version of it — so a second component would have been two
   * implementations of one rule, which is how the two would come to disagree
   * about what a complete entry is.
   */
  audience?: "rep" | "organizer";
  /**
   * How the batch is sent. Absent means the rep's own action.
   *
   * The organizer's differs only in its guard and in whose name lands in the
   * audit entry; everything it writes is identical.
   */
  submitBatch?: (
    payload: unknown[]
  ) => Promise<{ ok: true; value: DojoEntryResult } | { ok: false; error: string }>;
  /** Whether this event takes a file or typed cards — never both. */
  method: DojoEntryMethod;
  /** Named in the template, so a rep with two events' files can tell them apart. */
  eventName: string;
  waiverMode: DojoEntryWaiver;
  /** Null when nothing is open — the screen reads, and refuses to submit. */
  windowLabel: string | null;
  maxPerBatch: number;
  /** Why nothing can be entered at all, before a name has been typed. */
  problems: string[];
}) {
  const router = useRouter();
  /*
   * Empty on a spreadsheet event, one blank card otherwise.
   *
   * Hand-adding is closed there, so a starting card is one nobody can add to
   * and nobody can complete — it simply blocks the submit until it is deleted,
   * which is a puzzle rather than a prompt. The file is the way people arrive.
   */
  const [people, setPeople] = React.useState<ParticipantDraft[]>(() =>
    method === "spreadsheet" ? [] : [blankParticipant()]
  );
  const [papers, setPapers] = React.useState<Record<string, PaperWaiverDraft>>({});
  const [openKey, setOpenKey] = React.useState<string | null>(() => people[0]?.key ?? null);
  /**
   * The quote, **stamped with the answers it was priced against**.
   *
   * Carried as one piece of state rather than two, the same way `step-review`
   * does it and for the same reason: "this figure is out of date" becomes
   * *derived* — editing anybody makes `priced.for` disagree with `quoteKey`,
   * so the total goes back to a spinner on the next render with no `setState`
   * inside the effect and no frame showing the old figure under new answers.
   * On this screen the stale frame would be worse than on the review step: a
   * rep watching a running total for twenty people has no way to tell a figure
   * that is one keystroke behind from one that is right.
   */
  const [priced, setPriced] = React.useState<
    { for: string; totalCents: number; label: string } | null
  >(null);
  const [problems, setProblems] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [done, setDone] = React.useState<{
    count: number;
    totalCents: number;
    cartId: string;
    unsignedCount: number;
    waiverRequestsSent: number;
  } | null>(null);

  const paperFor = (key: string): PaperWaiverDraft =>
    papers[key] ?? { collected: false, signedName: "", guardianName: "" };

  /**
   * The per-person options `detailProblems` and `toDojoEntry` both take.
   *
   * `entersTournament` and `teamDivisionsOffered` are computed here from the
   * same `evaluateDivisions` call the picker makes, rather than re-derived,
   * because the question asked and the question enforced disagreeing is the
   * failure this argument exists to prevent — the public form makes the same
   * note for the same reason.
   */
  /**
   * What the file's words are resolved against — the event's own days, ages,
   * meals and divisions.
   *
   * Built from `config`, so a file saying "Saturday lunch" or "18 and over"
   * matches what this event actually offers rather than a list the importer
   * carries around separately.
   */
  const importVocabulary = React.useMemo(
    () => ({
      ageOptions: config.ageOptions.map((a) => ({ id: a.id, label: a.label })),
      days: config.days.map((d) => ({ id: d.id, label: d.label || d.id })),
      meals: config.mealItems.map((item) => ({
        priceItemId: item.id,
        label: item.label,
        options: (item.options ?? []).map((o) => ({ id: o.id, label: o.label })),
      })),
      divisions: config.divisions.map((d) => ({ id: d.id, name: d.name })),
    }),
    [config.ageOptions, config.days, config.mealItems, config.divisions]
  );

  const optionsFor = (draft: ParticipantDraft): SubmissionOptions => {
    const selected = config.days.filter((d) => draft.dayIds.includes(d.id));
    const entersTournament = selected.some((d) => d.kind === "tournament");
    const participant = {
      ...(draft.ageOptionId
        ? { age: config.ageOptions.find((a) => a.id === draft.ageOptionId) }
        : {}),
      rank: {
        grade: draft.rankGrade || "none",
        ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
      },
      ...(draft.gender ? { gender: draft.gender } : {}),
    } as Parameters<typeof evaluateDivisions>[1];

    return {
      // The rep is held to what the event asks for, exactly as a registrant is.
      collect: config.collect,
      ageOptions: config.ageOptions,
      ageCutoffDate: config.ageCutoffDate,
      // A rep is not answering the host dojo's volunteer questions on somebody
      // else's behalf. Those are asked of the person, on the public form.
      isHostDojo: false,
      entersTournament,
      teamDivisionsOffered: evaluateDivisions(config.divisions, participant, "team").some(
        (r) => r.eligible
      ),
      shinsaOffered: config.shinsa != null,
    };
  };

  const missingFor = (draft: ParticipantDraft): string[] => {
    const missing = detailProblems(draft, optionsFor(draft));
    if (waiverMode === "paper") {
      const paper = paperFor(draft.key);
      if (!paper.signedName.trim()) missing.push("the name as signed on their waiver");
      if (draftIsMinor(config.ageOptions, draft) && !paper.guardianName.trim()) {
        missing.push("the guardian's name as signer");
      }
      if (!paper.collected) missing.push("confirmation that you have their signed waiver");
    }
    return missing;
  };

  const incomplete = people.filter((p) => missingFor(p).length > 0);
  // `people.length` is not redundant: a spreadsheet event starts with no cards,
  // and an empty list has nothing incomplete in it — so without this the submit
  // would be enabled with nobody to enter.
  const ready = people.length > 0 && blocking.length === 0 && incomplete.length === 0;

  /**
   * Re-price whenever an answer that moves the total changes.
   *
   * Keyed on `toQuote`'s own output rather than on the whole draft, so typing a
   * phone number does not fetch a price. Cleared while a fetch is in flight and
   * ignored if a newer one has started — a stale total arriving late is the one
   * failure mode worth guarding, because it reads as authoritative.
   */
  const quoteKey = JSON.stringify(
    // No meal override: a rep picks food per person on each card, so the draft's
    // own record is the answer. The party-wide food step is the public form's,
    // where one person is ordering for a family.
    people.map((p) => toQuote(p, undefined, { shinsaOffered: config.shinsa != null }))
  );

  React.useEffect(() => {
    if (blocking.length) return;
    let cancelled = false;
    void quoteDojoEntryAction(JSON.parse(quoteKey)).then((result) => {
      if (cancelled) return;
      // A refusal is stamped too, so an unpriceable batch settles on "—"
      // rather than spinning for ever against a key that will never resolve.
      setPriced({
        for: quoteKey,
        totalCents: result.ok ? result.totalCents : -1,
        label: result.ok ? result.windowLabel : "",
      });
    });
    return () => {
      cancelled = true;
    };
  }, [quoteKey, blocking.length]);

  /**
   * A total is shown only once every person is complete.
   *
   * A half-filled batch prices perfectly happily — somebody with no days
   * selected costs nothing — so the panel was reading a confident **$0.00**
   * over a list that still said "7 things still needed". That is the worst
   * shape a money figure can be in: not missing, not wrong, but true of a cart
   * nobody is going to submit, and it reads as "entering is free".
   *
   * So it is withheld rather than shown, and the line underneath says what is
   * still needed before there is a figure. The quote is still fetched
   * throughout, so the number appears the instant the last field is filled in.
   */
  const quote =
    priced && priced.for === quoteKey && priced.totalCents >= 0 && incomplete.length === 0
      ? { totalCents: priced.totalCents, label: priced.label }
      : null;
  const quoting = incomplete.length === 0 && (!priced || priced.for !== quoteKey);

  const submit = async () => {
    setSaving(true);
    setProblems([]);
    const payload = people.map((p) =>
      toDojoEntry(p, optionsFor(p), waiverMode === "paper" ? paperFor(p.key) : undefined)
    );
    const result = submitBatch
      ? await submitBatch(payload)
      : await submitDojoEntryAction(payload);
    setSaving(false);

    if (!result.ok) {
      setProblems([result.error]);
      return;
    }
    setDone({
      count: payload.length,
      totalCents: result.value.totalCents,
      cartId: result.value.cartId,
      unsignedCount: result.value.unsignedCount,
      waiverRequestsSent: result.value.waiverRequestsSent,
    });
    // The roster behind this tab now holds these people.
    router.refresh();
  };

  if (done) {
    return (
      <Confirmation
        {...done}
        onAgain={() => {
          setDone(null);
          const fresh = blankParticipant();
          setPeople([fresh]);
          setPapers({});
          setOpenKey(fresh.key);
          setPriced(null);
          setProblems([]);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <StepHeading
        title={audience === "organizer" ? "Enter this club's members" : "Enter your members"}
      >
        {waiverModeNote(waiverMode)}
        {audience === "organizer" && (
          <>
            {" "}
            You are entering these on the club&rsquo;s behalf; the changelog will
            record that it was you.
          </>
        )}
      </StepHeading>

      {blocking.length > 0 && (
        <div className="rounded-lg border border-warn/50 bg-warn/10 p-4 text-sm">
          <p className="flex gap-2 font-medium">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            Nothing can be entered right now
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {blocking.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}

      {people.map((draft, index) => (
        <EntryPersonCard
          key={draft.key}
          draft={draft}
          index={index}
          config={config}
          waiverMode={waiverMode}
          paper={paperFor(draft.key)}
          open={openKey === draft.key}
          missing={missingFor(draft)}
          /*
           * The last card can go on a spreadsheet event: re-importing is always
           * available there, so nothing is lost. On a form event it stays, since
           * removing the only card would leave nothing to type into and no way
           * back except reloading.
           */
          removable={people.length > 1 || method === "spreadsheet"}
          onOpenChange={(open) => setOpenKey(open ? draft.key : null)}
          onChange={(next) =>
            setPeople((list) => list.map((p) => (p.key === draft.key ? next : p)))
          }
          onPaperChange={(next) => setPapers((all) => ({ ...all, [draft.key]: next }))}
          onRemove={() => {
            setPeople((list) => list.filter((p) => p.key !== draft.key));
            setPapers((all) =>
              Object.fromEntries(Object.entries(all).filter(([key]) => key !== draft.key))
            );
            if (openKey === draft.key) setOpenKey(null);
          }}
        />
      ))}

      <div className="space-y-4 rounded-lg border border-dashed p-4 text-center">
        {/*
          Below the cards rather than above them, so the screen still opens on
          "enter a person" — importing is the shortcut for a rep who has a file,
          not the thing every rep is asked to do first.
        */}
        {method === "spreadsheet" && (
        <ImportRoster
          vocabulary={importVocabulary}
          eventName={eventName}
          collect={config.collect}
          room={maxPerBatch - people.length}
          onImport={({ drafts, dropped, needingAttention }) => {
            if (!drafts.length) {
              toast.error("No rows in that file could be read as a person.");
              return;
            }
            // Appended. A rep who typed four people and then remembered the
            // file must not lose the four.
            setPeople((list) => [...list, ...drafts]);
            // Opened on the first imported card, because the first thing to do
            // with an import is look at one.
            setOpenKey(drafts[0].key);

            const parts = [`${drafts.length} added from the file`];
            if (needingAttention) parts.push(`${needingAttention} needs checking`);
            if (dropped) parts.push(`${dropped} did not fit this batch of ${maxPerBatch}`);
            const message = parts.join(" — ");
            if (needingAttention || dropped) toast.warning(message, { duration: 10_000 });
            else toast.success(message);
          }}
        />
        )}

        {/*
          Hand-adding is closed on a spreadsheet event, which is the whole point
          of the setting: a club that both types people in and sends a file has
          entered somebody twice, and nothing here can tell which copy is real.
          Correcting an imported card stays open — a row that cannot be fixed is
          a row that cannot be entered.
        */}
        {method === "spreadsheet" ? (
          <p className="text-xs text-muted-foreground">
            This event takes a file rather than typed entries. Upload yours above,
            then check the cards it makes before entering them.
          </p>
        ) : people.length >= maxPerBatch ? (
          <p className="text-xs text-muted-foreground">
            {maxPerBatch} people at a time. Submit these and enter the rest in a second batch —
            each one is its own cart, so nothing is lost.
          </p>
        ) : (
          <Button
            variant="outline"
            className="w-full sm:w-auto"
            onClick={() => {
              const fresh = blankParticipant();
              setPeople((list) => [...list, fresh]);
              setOpenKey(fresh.key);
            }}
          >
            <Plus className="size-4" />
            Add another person
          </Button>
        )}
      </div>

      <div className="rounded-lg border bg-muted/30 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">
            {people.length} {people.length === 1 ? "person" : "people"}
          </span>
          <span className="text-lg font-semibold tabular-nums">
            {quoting ? "…" : quote ? formatCents(quote.totalCents) : "—"}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {quote
            ? `Priced at ${quote.label}. The organizers will send an invoice, or you can pay the whole batch by card once it is submitted.`
            : !windowLabel
              ? "Registration is not open, so nothing can be priced."
              : incomplete.length > 0
                ? `Prices are ${windowLabel}'s. The total appears once everybody below is finished.`
                : `Pricing at ${windowLabel}'s rates…`}
        </p>
        {incomplete.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Still to finish:{" "}
            {incomplete.map((p) => displayName(p, people.indexOf(p))).join(", ")}
          </p>
        )}
      </div>

      <Problems problems={problems} />

      <Button onClick={submit} disabled={!ready || saving} className="w-full">
        {saving
          ? "Submitting…"
          : `Enter ${people.length} ${people.length === 1 ? "person" : "people"}`}
      </Button>
    </div>
  );
}

function Confirmation({
  count,
  totalCents,
  cartId,
  unsignedCount,
  waiverRequestsSent,
  onAgain,
}: {
  count: number;
  totalCents: number;
  cartId: string;
  unsignedCount: number;
  waiverRequestsSent: number;
  onAgain: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-primary/60 bg-primary/5 p-4">
        <p className="flex gap-2 font-medium">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
          {count} {count === 1 ? "person is" : "people are"} entered
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          They are on your roster now. {formatCents(totalCents)} is owed for this batch.
        </p>
      </div>

      {unsignedCount > 0 && (
        <div className="rounded-lg border p-4 text-sm">
          <p className="font-medium">
            {unsignedCount === 1
              ? "One waiver is still unsigned"
              : `${unsignedCount} waivers are still unsigned`}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {/*
              The count of messages actually sent, not the count of people.
              Mail is paused or unconfigured on plenty of deployments, and
              telling a rep that twenty emails went out when none did is how
              somebody finds out on the morning of the event.
            */}
            {waiverRequestsSent === count
              ? "Everyone has been emailed a link to read and sign it."
              : waiverRequestsSent > 0
                ? `${waiverRequestsSent} of ${count} have been emailed a link. Ask the organizers about the rest.`
                : "No email could be sent — ask the organizers to chase these, or send everyone to the registration page to sign in and sign."}{" "}
            Your roster shows who is still outstanding.
          </p>
        </div>
      )}

      {totalCents > 0 && (
        <Link
          href={`/register/checkout/${cartId}`}
          className="flex w-full items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground"
        >
          Pay {formatCents(totalCents)} for this batch
        </Link>
      )}

      <Button variant="outline" onClick={onAgain} className="w-full">
        Enter more people
      </Button>
    </div>
  );
}
