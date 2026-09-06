"use client";

/**
 * Reading a club's own spreadsheet into the entry form.
 *
 * The rep with thirty members has them in a file already, and retyping that one
 * card at a time is the real cost of entering a club. This removes the typing
 * and nothing else: what it produces is **draft cards the rep then reviews**,
 * identical to ones they typed, and the submit button is the one that was
 * already there.
 *
 * Three things it deliberately does not do, each of which would turn it into a
 * second entry path rather than a shortcut into the existing one:
 *
 *   - **It writes nothing.** The file is read in the browser, parsed in the
 *     browser, and turned into local state. Nothing reaches Firestore until the
 *     rep presses Enter, which runs `createDojoEntry` exactly as a hand-typed
 *     batch does.
 *   - **It carries no dojo.** `lib/roster-csv.ts` has no column for one and
 *     `verify:roster-csv` asserts so; the club is stamped from the session.
 *   - **It touches no waiver.** Whatever `dojoEntryWaiver` the event chose runs
 *     afterwards, unchanged.
 *
 * It appends rather than replaces. A rep who has typed four people and then
 * remembers the file must not lose the four.
 */

import * as React from "react";
import { FileDown, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { blankParticipant, type ParticipantDraft } from "@/app/register/form-model";
import {
  guessMapping,
  parseCsv,
  readRoster,
  rosterTemplate,
  rowsNeedingAttention,
  type ImportVocabulary,
  type ImportedPerson,
} from "@/lib/roster-csv";

export interface RosterImportResult {
  drafts: ParticipantDraft[];
  /** Rows the file described but the batch had no room for. */
  dropped: number;
  needingAttention: number;
}

/**
 * `ImportedPerson` → `ParticipantDraft`.
 *
 * The reason `lib/roster-csv.ts` returns its own shape rather than this one: a
 * module under `lib/` importing from `app/` would invert the layering the
 * repository depends on. So the mapping happens here, on the app side, and is
 * the dozen lines it looks like.
 *
 * **A field the file did not carry is left blank, never invented.** The card
 * then shows it as missing, which is what `missingFor` already draws, and the
 * rep fills it in — the same state a half-typed card is in.
 */
export function toDraft(person: ImportedPerson): ParticipantDraft {
  const draft = blankParticipant();
  return {
    ...draft,
    firstName: person.firstName,
    lastName: person.lastName,
    ...(person.email ? { email: person.email } : {}),
    ...(person.phone ? { phone: person.phone } : {}),
    ...(person.address
      ? {
          street1: person.address.street1,
          street2: person.address.street2 ?? "",
          city: person.address.city,
          state: person.address.state,
          postalCode: person.address.postalCode,
          country: person.address.country ?? "",
        }
      : {}),
    ...(person.rankGrade ? { rankGrade: person.rankGrade } : {}),
    ...(person.rankTitle ? { rankTitle: person.rankTitle } : {}),
    ...(person.ageOptionId ? { ageOptionId: person.ageOptionId } : {}),
    ...(person.individualDivisionId
      ? { individualDivisionId: person.individualDivisionId }
      : {}),
    ...(person.teamDivisionId ? { teamDivisionId: person.teamDivisionId } : {}),
    ...(person.notes ? { notes: person.notes } : {}),
    dayIds: person.dayIds,
    /*
     * The draft keys meals by price item — "so a checkbox toggle is a single
     * lookup" — while the file produces a list. Converted here rather than in
     * `lib/roster-csv.ts`, which has no business knowing the shape of a form's
     * state.
     *
     * An item with no choice still needs an `optionId` in the draft, and `""`
     * is what the form's own toggle writes for one.
     */
    meals: Object.fromEntries(
      person.meals.map((m) => [m.priceItemId, { optionId: m.optionId ?? "", quantity: m.quantity }])
    ),
  };
}

export function ImportRoster({
  vocabulary,
  eventName,
  collect,
  room,
  onImport,
}: {
  vocabulary: ImportVocabulary;
  /** Named in the template, so a rep with two events' files can tell them apart. */
  eventName: string;
  /** So the template carries the columns this event actually requires. */
  collect: { address: boolean; phone: boolean };
  /** How many more people this batch can take. Zero hides the control. */
  room: number;
  onImport: (result: RosterImportResult) => void;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);

  const read = async (file: File) => {
    setBusy(true);
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length < 2) {
        toast.error("That file has a header row and nothing under it.");
        return;
      }

      const result = readRoster(rows, guessMapping(rows[0], vocabulary), vocabulary);
      if (result.problems.length) {
        // A problem with the *file* — no name column, say — is the one case
        // nothing can be salvaged from, because there is nobody in it.
        toast.error(result.problems.join(" "));
        return;
      }

      // The batch cap is the server's rule, not this screen's. Importing past
      // it and letting the submit refuse would waste the rep's review.
      const taken = result.people.slice(0, room);
      const dropped = result.people.length - taken.length;

      onImport({
        drafts: taken.map(toDraft),
        dropped,
        needingAttention: rowsNeedingAttention(taken),
      });
    } catch {
      toast.error("That file could not be read. A CSV exported from your spreadsheet works.");
    } finally {
      setBusy(false);
      // Cleared so re-choosing the same file after a fix fires `change` again.
      if (input.current) input.current.value = "";
    }
  };

  /**
   * Built in the browser and handed straight to the download, rather than
   * fetched from a route.
   *
   * Everything it needs — the days, the ages, the meals, the divisions — is
   * already on this screen because the form is drawn from it. A route would be
   * a second place the same vocabulary is assembled, and the two would drift.
   */
  const downloadTemplate = () => {
    const blob = new Blob([rosterTemplate(vocabulary, eventName, collect)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `roster-template-${eventName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (room <= 0) return null;

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void read(file);
        }}
      />
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}
          Upload your roster
        </Button>
        <Button variant="ghost" onClick={downloadTemplate}>
          <FileDown className="size-4" />
          Download the template
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {/*
          The template first, and said plainly. The one failure this feature
          reliably produces is a file whose words are not this event's words —
          "Adult" against an event whose ages are individual years flags every
          single row, and nothing about that is obvious from the error.
        */}
        Start from the template: it carries this event&rsquo;s own days, ages,
        meals and divisions, so the words in your file are the words we expect.
        Your club comes from this login rather than the file, and lines starting
        with # are ignored. Everyone lands as a card you can check and change
        before entering them.
      </p>
    </div>
  );
}
