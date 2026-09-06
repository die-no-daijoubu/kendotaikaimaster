"use client";

import * as React from "react";

import { collectionPolicy } from "@/lib/collection-policy";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { Division, EventDay, PriceItem, RegistrationWindow, TournamentSettings } from "@/types";
import type { Registration } from "@/types";

import {
  editProblems,
  fromRegistration,
  toEdit,
  type ParticipantDraft,
} from "../../form-model";
import { shinsaOffer } from "@/lib/shinsa";

import { ParticipantForm, type ParticipantFormConfig } from "../../participant-form";
import { saveRegistrationAction } from "../actions";

/**
 * Editing one registration.
 *
 * Reuses the registration form's own participant block rather than a
 * lookalike, so a field that appears when creating appears when editing and a
 * rule that fires on one fires on the other. The waiver is the single
 * exception, and it is dropped by `mode="edit"` rather than by a second copy of
 * the component.
 *
 * Nothing here computes money. Whether a change costs more or less is decided
 * by `updateRegistration` against the window the registration was made in, and
 * the answer comes back with the save.
 */
export function EditRegistrationForm({
  registration,
  settings,
  divisions,
  dayItems,
  mealItems,
  shinsaItems,
  window: activeWindow,
  isHostDojo,
}: {
  registration: Registration;
  settings: TournamentSettings;
  divisions: Division[];
  dayItems: PriceItem[];
  mealItems: PriceItem[];
  /** The exam fees. Absent where the event examines nothing. */
  shinsaItems?: PriceItem[];
  window: RegistrationWindow;
  isHostDojo: boolean;
}) {
  const router = useRouter();
  // One answer to "is there an exam", shared with the public form and the desk.
  const shinsa = React.useMemo(() => shinsaOffer(settings), [settings]);
  const [draft, setDraft] = React.useState<ParticipantDraft>(() => fromRegistration(registration));
  const [problems, setProblems] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);

  /**
   * The days on offer are the ones this registration *already has*, plus the
   * ones the current window still sells.
   *
   * Without the first half, a day bought in February would vanish from the
   * form in April and be silently dropped on the next save — the registrant
   * would lose a day they had paid for by editing their phone number.
   */
  const days: EventDay[] = React.useMemo(
    () =>
      settings.days.filter(
        (d) => activeWindow.allowedDayIds.includes(d.id) || registration.dayIds.includes(d.id)
      ),
    [activeWindow.allowedDayIds, registration.dayIds, settings.days]
  );

  const config: ParticipantFormConfig = React.useMemo(
    () => ({
      collect: collectionPolicy(settings),
      ageOptions: settings.ageOptions,
      ageCutoffDate: settings.ageCutoffDate,
      days,
      dayItems,
      mealItems,
      // Same reasoning: meals already ordered stay visible and removable even
      // after catering closes. Adding one is refused by the server.
      mealsEnabled: activeWindow.mealsEnabled || registration.meals.length > 0,
      divisions,
      isHostDojo,
      ...(shinsa
        ? {
            shinsa: {
              day: shinsa.day,
              grades: shinsa.grades,
              requirements: shinsa.requirements,
              rules: shinsa.rules,
              feeItems: shinsaItems ?? [],
            },
          }
        : {}),
    }),
    [
      activeWindow.mealsEnabled,
      dayItems,
      days,
      // As above: the collection policy is derived from the whole document.
      settings,
      divisions,
      isHostDojo,
      mealItems,
      registration.meals.length,
      shinsa,
      shinsaItems,
    ]
  );

  const options = React.useMemo(
    () => ({
      ageOptions: settings.ageOptions,
      ageCutoffDate: settings.ageCutoffDate,
      ...(shinsa ? { shinsaCheck: { rules: shinsa.rules, examDate: shinsa.day.date } } : {}),
      isHostDojo,
      entersTournament: days.some((d) => d.kind === "tournament" && draft.dayIds.includes(d.id)),
      shinsaOffered: Boolean(shinsa && draft.dayIds.includes(shinsa.day.id)),
    }),
    [days, draft.dayIds, isHostDojo, settings.ageCutoffDate, settings.ageOptions, shinsa]
  );

  /**
   * Compared as payloads, not as drafts.
   *
   * Two drafts are never reference-equal — the form rebuilds one on every
   * keystroke — and comparing them structurally would report the react key as a
   * difference. What matters is whether the thing that would be *sent* differs
   * from what is already stored, which is exactly what `toEdit` produces.
   */
  const baseline = React.useMemo(
    () => JSON.stringify(toEdit(fromRegistration(registration), options)),
    [registration, options]
  );
  const dirty = JSON.stringify(toEdit(draft, options)) !== baseline;

  async function save() {
    const missing = editProblems(draft, options);
    if (missing.length) {
      setProblems([`Still needed: ${missing.join(", ")}.`]);
      return;
    }

    setBusy(true);
    setProblems([]);
    try {
      const result = await saveRegistrationAction(registration.id, toEdit(draft, options));

      if (!result.ok) {
        setProblems(result.problems);
        setBusy(false);
        return;
      }

      if (!result.changed) {
        toast("Nothing had changed");
        setBusy(false);
        return;
      }

      if (result.topUpCartId) {
        // Straight to payment. The change is already applied — this is the
        // difference it created, and burying it behind a link is how it goes
        // unpaid.
        router.push(`/register/checkout/${result.topUpCartId}`);
        return;
      }

      toast.success(
        result.refundDueCents > 0
          ? "Saved. An organizer will arrange your refund."
          : "Saved. A summary is on its way to your email."
      );
      router.push("/register/manage");
      router.refresh();
    } catch (err) {
      setProblems([err instanceof Error ? err.message : String(err)]);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <ParticipantForm draft={draft} config={config} onChange={setDraft} mode="edit" />

      {problems.length > 0 && (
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
      )}

      <div className="flex items-center justify-between gap-3 border-t pt-6">
        <Button
          variant="ghost"
          nativeButton={false}
          render={<Link href="/register/manage" />}
          disabled={busy}
        >
          <ArrowLeft className="size-4" />
          Back
        </Button>
        <Button onClick={save} disabled={busy || !dirty}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {dirty ? "Save changes" : "No changes"}
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        {/* Said before they save, not after. Somebody dropping a day should know
            the money is a request rather than an automatic reversal. */}
        A change that costs more is paid for straight away. A change that costs less is passed to
        an organizer, who makes the refund by hand and confirms by email. Either way you get a
        summary of exactly what changed.
      </p>
    </div>
  );
}
