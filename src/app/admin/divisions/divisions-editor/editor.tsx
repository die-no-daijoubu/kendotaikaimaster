"use client";

/**
 * The list, its sections, and the card for one division.
 *
 * Split out of `divisions-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import { AlertTriangle, ChevronDown, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { courtClass } from "@/lib/courts";
import { formatEligibility, formatFormat, formatShiai, isStranded, missingForBrackets, shiaiWarnings } from "@/lib/divisions";
import { ReassignDialog } from "../reassign-dialog";
import { cn } from "@/lib/utils";
import type { Division, DivisionKind } from "@/types";
import { deleteDivisionAction, saveDivisionAction } from "../actions";
import { Basics, Eligibility, Format, Timing, courtsOf, pruneEligibility } from "./fields";
import { blankDivision, nextSeq, type DivisionRow } from "./options";

export function DivisionsEditor({
  divisions,
  registrationsOpen,
}: {
  divisions: DivisionRow[];
  registrationsOpen: boolean;
}) {
  // Divisions being created, which have no Firestore document yet.
  const [pending, setPending] = React.useState<{ key: string; draft: Division }[]>([]);

  const nextOrder = Math.max(0, ...divisions.map((d) => d.order)) + 10;

  const add = (kind: DivisionKind) =>
    setPending((current) => [
      ...current,
      {
        key: `new-${nextSeq()}`,
        draft: blankDivision(kind, nextOrder + current.length * 10),
      },
    ]);

  const individual = divisions.filter((d) => d.kind === "individual");
  const teams = divisions.filter((d) => d.kind === "team");
  const incomplete = divisions.filter((d) => missingForBrackets(d).length > 0);
  const stranded = divisions.filter((d) => isStranded(d, d.entrants));
  const strandedPeople = stranded.reduce((n, d) => n + d.entrants, 0);

  return (
    <div className="space-y-6">
      {stranded.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
          <p>
            <strong>
              {strandedPeople} {strandedPeople === 1 ? "person is" : "people are"} entered in{" "}
              {stranded.length === 1 ? "a division" : `${stranded.length} divisions`} that will not
              run
            </strong>{" "}
            — {stranded.map((d) => d.name).join(", ")}. They keep their entry until somebody moves
            them, and the only way they would find out otherwise is by not appearing on a bracket
            sheet. Open the division and use <em>Move entrants</em>.
          </p>
        </div>
      )}

      {incomplete.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            {incomplete.length} of {divisions.length} division
            {divisions.length === 1 ? "" : "s"} still {incomplete.length === 1 ? "has" : "have"} no
            format or match times. That does not hold up registration — a competitor picks a
            division long before anyone decides how it will be run — but brackets cannot be
            generated until it is filled in.
          </p>
        </div>
      )}

      <Section
        title="Individual"
        rows={individual}
        pending={pending.filter((p) => p.draft.kind === "individual")}
        divisions={divisions}
        registrationsOpen={registrationsOpen}
        onAdd={() => add("individual")}
        onDiscardPending={(key) => setPending((c) => c.filter((p) => p.key !== key))}
      />

      <Section
        title="Teams"
        rows={teams}
        pending={pending.filter((p) => p.draft.kind === "team")}
        divisions={divisions}
        registrationsOpen={registrationsOpen}
        onAdd={() => add("team")}
        onDiscardPending={(key) => setPending((c) => c.filter((p) => p.key !== key))}
      />
    </div>
  );
}

function Section({
  title,
  rows,
  pending,
  divisions,
  registrationsOpen,
  onAdd,
  onDiscardPending,
}: {
  title: string;
  rows: DivisionRow[];
  pending: { key: string; draft: Division }[];
  divisions: DivisionRow[];
  registrationsOpen: boolean;
  onAdd: () => void;
  onDiscardPending: (key: string) => void;
}) {
  const entrants = rows.reduce((n, d) => n + d.entrants, 0);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {title}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {rows.length} division{rows.length === 1 ? "" : "s"}
            {entrants > 0 && ` · ${entrants} entered`}
          </span>
        </h2>
        <Button variant="outline" size="sm" onClick={onAdd}>
          <Plus className="size-3.5" />
          Add {title.toLowerCase().replace(/s$/, "")} division
        </Button>
      </div>

      {rows.length === 0 && pending.length === 0 && (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          None yet.
        </p>
      )}

      <div className="space-y-3">
        {rows.map((division) => (
          <DivisionCard
            key={division.id}
            division={division}
            counts={{ entrants: division.entrants, teams: division.teams }}
            siblings={divisions}
            registrationsOpen={registrationsOpen}
          />
        ))}
        {pending.map((p) => (
          <DivisionCard
            key={p.key}
            division={p.draft}
            counts={{ entrants: 0, teams: 0 }}
            siblings={divisions}
            registrationsOpen={registrationsOpen}
            isNew
            onCreated={() => onDiscardPending(p.key)}
            onCancelNew={() => onDiscardPending(p.key)}
          />
        ))}
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// One division
// ─────────────────────────────────────────────────────────────────────────────

function DivisionCard({
  division,
  counts,
  siblings,
  registrationsOpen,
  isNew = false,
  onCreated,
  onCancelNew,
}: {
  division: Division;
  counts: { entrants: number; teams: number };
  siblings: Division[];
  registrationsOpen: boolean;
  isNew?: boolean;
  onCreated?: (id: string) => void;
  onCancelNew?: () => void;
}) {
  const [open, setOpen] = React.useState(isNew);

  const draft = useDraft<Division>(
    division,
    async (value) => {
      const payload = {
        name: value.name.trim(),
        ...(value.shortName?.trim() ? { shortName: value.shortName.trim() } : {}),
        kind: value.kind,
        order: value.order,
        status: value.status,
        ...(value.mergedIntoId ? { mergedIntoId: value.mergedIntoId } : {}),
        eligibility: pruneEligibility(value.eligibility),
        ...(value.teamSize ? { teamSize: value.teamSize } : {}),
        ...(value.format ? { format: value.format } : {}),
        ...(value.shiai ? { shiai: value.shiai } : {}),
        specialRules: value.specialRules ?? [],
      };
      const result = await saveDivisionAction(isNew ? null : division.id, payload);
      if (result.ok && isNew) onCreated?.(result.id);
      return result;
    },
    { successMessage: isNew ? "Division created" : "Division saved" }
  );

  const d = draft.value;
  const missing = missingForBrackets(d);
  const warnings = shiaiWarnings(d);

  return (
    <div className="space-y-3">
    <Card className={cn(d.status !== "active" && "opacity-75")}>
      <CardHeader className="gap-3 space-y-0">
        {/* A grid item, so `min-w-0` again: `CardHeader` is a grid, and without
            it this row sizes to its own max-content and hangs 90px off the
            side of a phone — where the card, being `overflow-hidden`, cuts it
            off rather than scrolling to it. */}
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            // `min-w-0` on both this and the column inside it: without it the
            // eligibility and format lines set the width, the header grows
            // past the card, and the card — `overflow-hidden` — cuts the end
            // off on a phone instead of wrapping it.
            // `basis-64` is what makes the row wrap instead of squeezing. A
            // `flex-1` item starts from zero, so it never triggers the
            // `flex-wrap` above it — it just gets thinner, and a division name
            // in an 89px column on a phone is not readable. Given a basis, the
            // entrant count drops to its own line and the name gets the width.
            className="group flex min-w-0 flex-1 basis-64 items-start gap-2 text-left"
            aria-expanded={open}
          >
            <ChevronDown
              className={cn(
                "mt-1 size-4 shrink-0 text-muted-foreground transition-transform",
                open && "rotate-180"
              )}
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium group-hover:underline">
                  {d.name || <span className="text-muted-foreground">Untitled division</span>}
                </span>
                {d.teamSize && (
                  <Badge variant="outline" className="font-normal">
                    {d.teamSize}-person
                  </Badge>
                )}
                {d.status !== "active" && (
                  <Badge variant="secondary" className="font-normal">
                    {d.status}
                  </Badge>
                )}
                {/*
                  Read-only here. Taking a division off the public pages is a
                  day-of act done from Brackets, next to the other switch that
                  decides what the outside world sees — and it is deliberately
                  not a field this form owns, so that saving a match time at
                  2pm cannot put a division on paper back on the public page.
                */}
                {d.offline && (
                  <Badge variant="outline" className="font-normal">
                    on paper — set on Brackets
                  </Badge>
                )}
                {d.specialRules?.length > 0 && (
                  <Badge className="gap-1 font-normal">
                    <AlertTriangle className="size-3" />
                    special rule
                  </Badge>
                )}
                {missing.length > 0 && !isNew && (
                  // A sentence, not a word: let it wrap on a phone rather than
                  // run off the card. Same for the shiai warnings below.
                  <Badge
                    variant="outline"
                    className="h-auto font-normal whitespace-normal text-muted-foreground"
                  >
                    no {missing.join(" or ")}
                  </Badge>
                )}
                {/* A knockout stage with neither encho nor hantei has no way to
                    break a draw. Better decided here than at 4pm with two
                    people standing on the floor. */}
                {warnings.map((warning) => (
                  <Badge
                    key={warning}
                    variant="outline"
                    className="h-auto gap-1 font-normal whitespace-normal text-destructive"
                  >
                    <AlertTriangle className="size-3 shrink-0" />
                    {warning}
                  </Badge>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                {formatEligibility(d.eligibility)}
                {d.eligibility.note ? ` — ${d.eligibility.note}` : ""}
              </p>
              {!open && (
                <p className="font-mono text-xs text-muted-foreground">
                  {formatShiai(d.shiai)} · {formatFormat(d.format)}
                </p>
              )}
            </div>
          </button>

          <div className="flex items-center gap-2">
            {!isNew && <EntryCount kind={d.kind} counts={counts} />}
            {isNew ? (
              <Button variant="ghost" size="sm" onClick={onCancelNew}>
                Cancel
              </Button>
            ) : (
              <DeleteButton division={division} counts={counts} />
            )}
          </div>
        </div>

        {!open && d.format && (
          <div className="flex flex-wrap items-center gap-1 pl-6">
            {courtsOf(d.format).map((court) => (
              <span
                key={court}
                className={cn("rounded px-1.5 py-0.5 text-xs font-medium", courtClass(court))}
              >
                Court {court}
              </span>
            ))}
          </div>
        )}

        {!isNew && isStranded(division, counts.entrants) && (
          <StrandedNotice division={division} siblings={siblings} counts={counts} />
        )}
      </CardHeader>

      {open && (
        <CardContent className="space-y-6 border-t pt-6">
          <Basics draft={draft} siblings={siblings} />
          <Eligibility draft={draft} registrationsOpen={registrationsOpen} counts={counts} />
          <Timing draft={draft} />
          <Format draft={draft} />
          <Problems problems={draft.problems} />
        </CardContent>
      )}
    </Card>

    {/*
      Outside the Card, because `Card` sets `overflow-hidden` and that stops
      sticky positioning dead. An expanded division is four sections tall —
      basics, eligibility, timing, format — so the button was regularly off
      screen while it was being used.
    */}
    {open && (
      <SaveBar draft={draft} label={isNew ? "Create division" : "Save division"} sticky />
    )}
    </div>
  );
}

/**
 * Shown on a division that is cancelled or merged but still has people in it.
 *
 * Deliberately part of the card rather than a modal that fires on save: the
 * decision to cancel and the conversation about where twenty competitors go
 * are days apart, and blocking the first on the second means the status never
 * gets set at all.
 */
function StrandedNotice({
  division,
  siblings,
  counts,
}: {
  division: Division;
  siblings: Division[];
  counts: { entrants: number; teams: number };
}) {
  const [open, setOpen] = React.useState(false);
  const mergedInto = siblings.find((s) => s.id === division.mergedIntoId);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warn/40 bg-warn/5 p-2.5">
        <AlertTriangle className="size-4 shrink-0 text-warn" />
        <p className="flex-1 text-sm">
          {counts.entrants} {counts.entrants === 1 ? "person is" : "people are"} still entered in
          this {division.status} division
          {counts.teams > 0 && `, in ${counts.teams} team${counts.teams === 1 ? "" : "s"}`}.
          {mergedInto && ` It was merged into ${mergedInto.name}.`}
        </p>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Move entrants
        </Button>
      </div>

      <ReassignDialog
        division={division}
        siblings={siblings}
        entrants={counts.entrants}
        teams={counts.teams}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

function EntryCount({
  kind,
  counts,
}: {
  kind: DivisionKind;
  counts: { entrants: number; teams: number };
}) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs text-muted-foreground">
      <Users className="size-3.5" />
      <span className="tabular-nums">
        {counts.entrants} entered
        {kind === "team" && (
          <>
            {" · "}
            <span className={counts.teams === 0 && counts.entrants > 0 ? "text-warn" : ""}>
              {counts.teams} team{counts.teams === 1 ? "" : "s"}
            </span>
          </>
        )}
      </span>
    </div>
  );
}

/**
 * Deleting is refused server-side once anybody has entered, but saying so
 * before the click is better than saying so after it.
 */
function DeleteButton({
  division,
  counts,
}: {
  division: Division;
  counts: { entrants: number; teams: number };
}) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const entered = counts.entrants + counts.teams;

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Delete ${division.name}`}
        onClick={() => setOpen(true)}
      >
        <Trash2 className="size-3.5 text-muted-foreground" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {division.name}?</DialogTitle>
            <DialogDescription>
              {entered > 0
                ? `${entered} ${entered === 1 ? "entry has" : "entries have"} already chosen this division, so it cannot be deleted. Set its status to cancelled or merge it into another instead — both keep those registrations pointing at something real.`
                : "Nobody has entered it, so nothing else refers to it. This cannot be undone."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" size="sm" />}>Keep it</DialogClose>
            <Button
              variant="destructive"
              size="sm"
              disabled={entered > 0 || busy}
              onClick={async () => {
                setBusy(true);
                const result = await deleteDivisionAction(division.id);
                setBusy(false);
                if (result.ok) {
                  toast.success(`${division.name} deleted`);
                  setOpen(false);
                } else {
                  toast.error(result.problems[0] ?? "That could not be deleted");
                }
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Form sections
// ─────────────────────────────────────────────────────────────────────────────

export function Group({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}
