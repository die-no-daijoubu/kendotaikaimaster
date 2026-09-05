"use client";

import * as React from "react";
import { AlertTriangle, ChevronRight, Loader2, Lock, MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { PortalEntrant } from "@/lib/dojo-portal";
import { frozenColumn } from "@/components/ui/frozen-column";
import { cn } from "@/lib/utils";
import type { RegistrationFlag } from "@/types";

import { raiseFlagAction } from "./actions";
import { choiceValue, type EntrantChoice, type RosterState } from "./roster-state";

/**
 * One entrant, as a table row and as a card.
 *
 * Both live here because they are two layouts over **identical capability**,
 * and the moment they are in different files somebody adds a control to one of
 * them. What a rep may do is the same on a phone as on a laptop; only the
 * shape changes.
 */

export const FLAG_OPTIONS: { value: string; label: string }[] = [
  { value: "should-be-on-team", label: "Should be on a team but isn't" },
  { value: "wrong-division", label: "In the wrong division" },
  { value: "not-attending", label: "No longer coming" },
  { value: "other", label: "Something else" },
];

export const TABLE_COLUMNS = 5;

// ─────────────────────────────────────────────────────────────────────────────
// Reporting an issue
// ─────────────────────────────────────────────────────────────────────────────

function useFlagState(entrant: PortalEntrant, onRaised: (id: string) => void) {
  const [flagging, setFlagging] = React.useState(false);
  const [kind, setKind] = React.useState(FLAG_OPTIONS[0].value);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [flags, setFlags] = React.useState<RegistrationFlag[]>(entrant.openFlags);

  async function submit() {
    setBusy(true);
    try {
      const result = await raiseFlagAction(entrant.registrationId, kind, message);
      if (result.ok) {
        // The server returns the flag it actually wrote, attribution included,
        // so the row shows the same record an organizer will read rather than a
        // hopeful copy of it.
        setFlags((current) => [...current, result.value.flag]);
        setMessage("");
        setFlagging(false);
        onRaised(entrant.registrationId);
        toast.success("Reported — an organizer will pick this up.");
      } else {
        toast.error(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  return { flagging, setFlagging, kind, setKind, message, setMessage, busy, flags, submit };
}

type FlagState = ReturnType<typeof useFlagState>;

function FlagList({ flags }: { flags: RegistrationFlag[] }) {
  if (!flags.length) return null;
  return (
    <ul className="space-y-1">
      {flags.map((flag) => (
        <li key={flag.id} className="flex gap-1.5 text-xs">
          <AlertTriangle className="mt-0.5 size-3 shrink-0 text-accent-foreground" />
          <span>
            <span className="font-medium">
              {FLAG_OPTIONS.find((o) => o.value === flag.kind)?.label ?? flag.kind}
            </span>
            {flag.message && ` — ${flag.message}`}
            {/* Who raised it, now that the portal knows. A dojo with three
                contacts is three people leaving notes for each other as much as
                for the organizers. */}
            {flag.raisedByName && (
              <span className="text-muted-foreground"> · {flag.raisedByName}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function FlagForm({ state, onCancel }: { state: FlagState; onCancel: () => void }) {
  return (
    <div className="space-y-2 rounded-md border bg-background p-2">
      <select
        value={state.kind}
        onChange={(e) => state.setKind(e.target.value)}
        aria-label="What kind of issue"
        className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
      >
        {FLAG_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Textarea
        value={state.message}
        onChange={(e) => state.setMessage(e.target.value)}
        rows={2}
        placeholder="What's wrong?"
      />
      <div className="flex gap-2">
        <Button size="sm" onClick={state.submit} disabled={state.busy || !state.message.trim()}>
          {state.busy && <Loader2 className="size-3.5 animate-spin" />}
          Report it
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={state.busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ReportButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline"
    >
      <MessageSquarePlus className="size-3" />
      Something wrong with this entry?
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The team control
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Their dojo's teams, no team, or an open team.
 *
 * The three preferences are always offered; the teams are whichever of this
 * dojo's own teams sit in the division this person entered. A full team stays
 * visible and unselectable rather than disappearing, because "AKC A is full" is
 * the answer to the question a rep is asking, and a vanished option looks like
 * a bug.
 *
 * Youth teams carry Junior or Senior, adult teams carry nothing but their
 * letter — the organizer's rule, and the letters are explained once at the top
 * of the screen rather than beside every row.
 */
function TeamSelect({
  entrant,
  state,
  className,
}: {
  entrant: PortalEntrant;
  state: RosterState;
  className?: string;
}) {
  const choice: EntrantChoice | undefined = state.choices[entrant.registrationId];
  if (!choice) return null;

  // A team the organizers built across clubs. Shown, never editable here — the
  // rep can see only their own half of it.
  if (choice.shared) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Lock className="size-3 shrink-0" />
        {choice.teamName} · organizers&apos;
      </span>
    );
  }

  return (
    <select
      value={choiceValue(choice)}
      disabled={state.busy === entrant.registrationId}
      onChange={(e) => void state.choose(entrant, e.target.value)}
      aria-label={`Team for ${entrant.name}`}
      className={cn(
        "h-9 max-w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-60 sm:h-7",
        className
      )}
    >
      {/*
        Three answers, and no list of team names.

        The dropdown used to carry every team this dojo had made, so a rep chose
        a *person's team* here. The organizers no longer hold that and do not
        want it: composition is decided on the day, and a team sheet they did
        not need is a thing to be accused of rigging with. What is left is the
        only thing they act on — is this person on one of yours, or is it ours
        to place them.

        The wording says who does the work, because that is the question a rep
        is actually answering about each name.
      */}
      <option value="own-dojo">On one of our teams</option>
      <option value="looking-for-open-team">Needs a team</option>
      <option value="none">Not doing teams</option>
    </select>
  );
}

/**
 * Shown **only when somebody has not paid**, on the card and on the row alike.
 *
 * It used to say "Paid" two hundred times and "Not yet paid" nearly never.
 * Registration is pay-upfront, so the interesting state is the rare one, and a
 * badge that is almost always the same word is a badge nobody reads by the
 * third row — which is also how the one that matters gets missed.
 *
 * Taking these people off the roster entirely and replacing this with a
 * banner naming them would be better. Until that exists, a rep who would
 * otherwise lose the fact still has it.
 */
function UnpaidNote({ paid }: { paid: boolean }) {
  if (paid) return null;
  return (
    <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs whitespace-nowrap text-destructive">
      Not yet paid
    </span>
  );
}

/**
 * Shown only while somebody the club entered has still not signed.
 *
 * The same argument as `UnpaidNote` above and the same shape: the interesting
 * state is the rare one, so there is no "signed" badge to read past two hundred
 * times. On an event that collects paper waivers this never renders at all —
 * the signature exists at the moment the rep types the name.
 *
 * `--warn` rather than `--destructive`. Nothing has gone wrong: somebody has
 * been asked and has not got round to it, which is an ordinary state for the
 * first fortnight and a problem only in the last week. Red for that from the
 * day of entry would be an alarm nobody could act on.
 */
function UnsignedNote({ outstanding }: { outstanding: boolean }) {
  if (!outstanding) return null;
  return (
    <span className="rounded-full bg-warn px-2 py-0.5 text-xs whitespace-nowrap text-warn-foreground">
      Waiver unsigned
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Mobile: one card each
// ─────────────────────────────────────────────────────────────────────────────

export function EntrantCard({
  entrant,
  state,
}: {
  entrant: PortalEntrant;
  state: RosterState;
}) {
  const flag = useFlagState(entrant, state.noteFlagRaised);

  return (
    <li className={cn("rounded-lg border p-3", flag.flags.length > 0 && "border-accent/60 bg-accent/5")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {entrant.name}
            {entrant.isMinor && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">under 18</span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[entrant.rank, entrant.dayLabels.join(", ")].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <UnpaidNote paid={entrant.paid} />
          <UnsignedNote outstanding={entrant.waiverOutstanding} />
        </div>
      </div>

      {/*
        Individual and team on their own lines, labelled. On the table these are
        two columns; on a phone they are two rows — either way they are two
        facts, and running them together is what made the old card unreadable
        for anyone entered in both.
      */}
      <dl className="mt-2 space-y-0.5 text-xs">
        {entrant.individualDivision && (
          <div className="flex gap-1.5">
            <dt className="shrink-0 text-muted-foreground">Individual</dt>
            <dd>{entrant.individualDivision}</dd>
          </div>
        )}
        {entrant.teamDivision && (
          <div className="flex gap-1.5">
            <dt className="shrink-0 text-muted-foreground">Team</dt>
            <dd>{entrant.teamDivision}</dd>
          </div>
        )}
      </dl>

      {entrant.teamDivisionId && (
        <div className="mt-2">
          <TeamSelect entrant={entrant} state={state} className="w-full" />
        </div>
      )}

      <div className="mt-2">
        <FlagList flags={flag.flags} />
      </div>

      {flag.flagging ? (
        <div className="mt-3">
          <FlagForm state={flag} onCancel={() => flag.setFlagging(false)} />
        </div>
      ) : (
        <div className="mt-2">
          <ReportButton onClick={() => flag.setFlagging(true)} />
        </div>
      )}

    </li>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Desktop: one dense row each
// ─────────────────────────────────────────────────────────────────────────────

export function EntrantTableRow({
  entrant,
  state,
}: {
  entrant: PortalEntrant;
  state: RosterState;
}) {
  const flag = useFlagState(entrant, state.noteFlagRaised);
  // The detail row shows itself once there is something to show — an existing
  // flag to read, or the report form being filled in. A rep who never has a
  // problem to report never sees it.
  const showDetail = flag.flags.length > 0 || flag.flagging;

  return (
    <>
      <tr className={cn(flag.flags.length > 0 && "bg-accent/5")}>
        {/*
          The name is the row's control now that "Issue" is not a column of its
          own — tap a person, get that person. An icon in an eighth column was a
          tap target the width of a fingernail explaining itself with a symbol,
          on a screen whose readers use it twice a year.

          A flag still announces itself without being opened: the row is tinted
          and the name carries a marker. Nobody has to go looking.
        */}
        <td className={cn("px-0 py-0", frozenColumn, flag.flags.length > 0 && "bg-accent/5")}>
          <button
            type="button"
            onClick={() => flag.setFlagging((v) => !v)}
            aria-expanded={showDetail}
            className="flex w-full items-center gap-1.5 px-3 py-2 text-left hover:bg-muted/60"
          >
            <ChevronRight
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform",
                showDetail && "rotate-90"
              )}
              aria-hidden
            />
            <span className="min-w-0 truncate font-medium">{entrant.name}</span>
            {flag.flags.length > 0 && (
              <AlertTriangle className="size-3 shrink-0 text-accent-foreground" aria-hidden />
            )}
            {/*
              Not a column any more (these people belong off the roster
              altogether). Until then it is a word on the row rather
              than a badge in a column of its own: everybody has paid, so a column
              spends 12% of the table's width to say "yes" two hundred times.
            */}
            {!entrant.paid && (
              <span className="shrink-0 text-xs font-normal text-destructive">not paid</span>
            )}
            {/* A word on the row for the same reason "not paid" is one. */}
            {entrant.waiverOutstanding && (
              <span className="shrink-0 text-xs font-normal text-warn">unsigned</span>
            )}
            {entrant.isMinor && (
              <span className="shrink-0 text-xs font-normal text-muted-foreground">under 18</span>
            )}
          </button>
        </td>
        <td className="px-3 py-2">
          <span className="block truncate">{entrant.rank}</span>
        </td>
        <td className="px-3 py-2 text-xs">
          <span className="block truncate">{entrant.dayShortLabels.join(" ") || "—"}</span>
        </td>
        <td className="px-3 py-2 text-xs">
          <span className="block truncate">{entrant.individualDivision || "—"}</span>
        </td>
        {/*
          The team division folded in here rather than holding a column. It was
          its own column until 2026-08-23, and it earned the
          width only for the minority of people in a team division at all — for
          everybody else it was a dash. What a rep acts on is the choice; the
          division is the label on it.
        */}
        <td className="px-3 py-2">
          {entrant.teamDivisionId ? (
            <TeamSelect entrant={entrant} state={state} className="w-full" />
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </td>
      </tr>
      {showDetail && (
        <tr>
          <td colSpan={TABLE_COLUMNS} className="border-t bg-muted/20 px-3 py-2.5">
            <FlagList flags={flag.flags} />
            {flag.flagging ? (
              <div className={cn(flag.flags.length > 0 && "mt-2")}>
                <FlagForm state={flag} onCancel={() => flag.setFlagging(false)} />
              </div>
            ) : (
              <div className={cn(flag.flags.length > 0 && "mt-1")}>
                <ReportButton onClick={() => flag.setFlagging(true)} />
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
