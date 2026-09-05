"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Banknote,
  Calculator,
  Check,
  Loader2,
  UserSearch,
} from "lucide-react";
import { toast } from "sonner";

import {
  ChipToggles,
  Choice,
  Field,
  Problems,
  TextField,
} from "@/components/admin/editor";
import { RankSelect } from "@/components/admin/rank-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { deskIsMinor, type DeskDraft } from "@/lib/desk-form";
import { OTHER_DOJO } from "@/app/register/form-model";
import { checkEligibility } from "@/lib/eligibility";
import { DayVariants } from "@/components/admin/day-variants";
import { divisionHold, PARTICIPATION_OPTIONS } from "@/lib/participation";
import {
  estimatePaymentFee,
  formatCents,
  MANUAL_METHOD_LABEL,
  ZEROED_BECAUSE,
} from "@/lib/pricing";
import { duplicatesNeedingAcknowledgement } from "@/lib/registration-duplicates";
import type {
  Division,
  ManualPaymentMethod,
  PaymentFeeRate,
  PriceItem,
  TournamentSettings,
} from "@/types";

import { createDoorAction, quoteDoorAction } from "./actions";
import type { DoorQuote } from "@/lib/registration-door";

/**
 * The desk form: price it, take the money, save.
 *
 * **A quote step, which no other screen in this app has.** Everywhere else the
 * server prices a change and reports it afterwards, because there is nobody
 * standing there. Here there is: an organizer has to read a figure out loud
 * before they can take notes for it. So the total is fetched from the server —
 * the same `priceCart` the checkout uses, never arithmetic done in this file —
 * and the save button stays shut until it has been.
 *
 * Re-quoting is forced whenever anything that moves the price changes. A stale
 * total is the one failure this screen must not have: it is money in somebody's
 * hand.
 *
 * **It offers only what the chosen window can sell.** The day-of window is
 * seminar-only — by the door the Sunday roster is fixed and the brackets are
 * drawn — and this form used to list Sunday, the tournament divisions, competing
 * and teams anyway, then have the save refused by its own pricing rules. Days
 * come from `allowedDayIds` and the divisions from `divisionHold`, so the
 * refusals an organizer used to discover after taking the money are now choices
 * that were never presented.
 */

type Draft = Pick<
  DeskDraft,
  | "firstName"
  | "lastName"
  | "email"
  | "phone"
  | "street1"
  | "city"
  | "state"
  | "postalCode"
  | "gender"
  | "ageOptionId"
  | "rankGrade"
  | "rankTitle"
  | "guardianFirstName"
  | "guardianLastName"
  | "guardianEmail"
  | "guardianPhone"
  | "participation"
  | "dayIds"
  | "dayChoices"
  | "meals"
  | "individualDivisionId"
  | "teamDivisionId"
  | "teamPreference"
  | "notes"
>;

const BLANK: Draft = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  street1: "",
  city: "",
  state: "",
  postalCode: "",
  gender: "",
  ageOptionId: "",
  rankGrade: "none",
  rankTitle: "",
  guardianFirstName: "",
  guardianLastName: "",
  guardianEmail: "",
  guardianPhone: "",
  participation: "competing",
  dayIds: [],
  dayChoices: {},
  meals: {},
  individualDivisionId: "",
  teamDivisionId: "",
  teamPreference: "none",
  notes: "",
};

export interface DoorWindow {
  id: string;
  label: string;
  opensAt: string;
  closesAt: string;
  allowedDayIds: string[];
  mealsEnabled: boolean;
  lateFeePerEvent: number;
}

export function DoorEntry({
  settings,
  divisions,
  dojos,
  dayItems,
  mealItems,
  windows,
  suggestedWindowId,
  registrationOpen,
  paymentFeeEstimate,
}: {
  settings: TournamentSettings;
  divisions: Division[];
  dojos: { id: string; name: string; abbrev: string }[];
  dayItems: PriceItem[];
  mealItems: PriceItem[];
  windows: DoorWindow[];
  suggestedWindowId: string;
  registrationOpen: boolean;
  /** For showing what PayPal will keep. Absent means fees are not estimated. */
  paymentFeeEstimate?: PaymentFeeRate;
}) {
  const router = useRouter();

  const [draft, setDraft] = React.useState<Draft>(BLANK);
  const [windowId, setWindowId] = React.useState(suggestedWindowId);
  const [dojoId, setDojoId] = React.useState("");
  const [newDojoName, setNewDojoName] = React.useState("");
  const [newDojoContact, setNewDojoContact] = React.useState({ name: "", email: "" });

  const [method, setMethod] = React.useState<ManualPaymentMethod>("cash");
  const [reference, setReference] = React.useState("");
  const [waiverCollected, setWaiverCollected] = React.useState(false);
  const [signedName, setSignedName] = React.useState("");
  const [guardianSigned, setGuardianSigned] = React.useState(false);
  const [guardianSigner, setGuardianSigner] = React.useState("");

  /**
   * The quote and the inputs it was fetched for, as one piece of state.
   *
   * They belong together: a total is only true of the form it was priced from,
   * and holding the key in a ref would let the screen show a figure that no
   * longer matches the boxes without re-rendering to say so. This is money in
   * somebody's hand — the total and its provenance are one value.
   */
  const [priced, setPriced] = React.useState<{ key: string; quote: DoorQuote } | null>(null);
  const [quoting, setQuoting] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [problems, setProblems] = React.useState<string[]>([]);
  /**
   * "Yes, I can see the other one — register them anyway."
   *
   * Reset by every new quote, because the quote is what carries the duplicates:
   * an organizer who ticked this, then corrected the surname, must be shown the
   * new answer rather than allowed through on the old one. The server re-checks
   * regardless; this is only what the browser is entitled to *ask* for.
   */
  const [acknowledgedDuplicate, setAcknowledgedDuplicate] = React.useState(false);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const options = React.useMemo(
    () => ({ ageOptions: settings.ageOptions, isHostDojo: settings.hostDojoIds.includes(dojoId) }),
    [dojoId, settings.ageOptions, settings.hostDojoIds]
  );
  const minor = deskIsMinor(options, draft as DeskDraft);
  const window = windows.find((w) => w.id === windowId);

  /**
   * The days this window actually sells, and nothing else.
   *
   * Not the whole list with the unsellable ones marked — that is what the desk
   * does, and the desk is right to, because there an organizer may add one with
   * a reason. Here there is no override: `createDoorRegistration` refuses
   * anything `priceCart` rejects, full stop. Offering a choice that the same
   * request will refuse is how a form teaches somebody not to trust it.
   */
  const sellableDays = settings.days.filter((d) => !window || window.allowedDayIds.includes(d.id));
  const unsellableDays = settings.days.filter((d) => window && !window.allowedDayIds.includes(d.id));

  /**
   * Whether this entry is in a division at all, run over what is in the boxes.
   *
   * The same pure rule the server applies, so the form stops offering divisions
   * at exactly the moment the save would stop storing them — and says which of
   * the two facts took them away.
   */
  const hold = divisionHold({
    participation: draft.participation,
    dayIds: draft.dayIds,
    days: settings.days,
  });
  const competing = hold.keepsDivisions;

  /**
   * A sitting nobody is there for is not on the menu — `priceCart` refuses a
   * meal for a day they are not attending, so offering it is the same mistake
   * as offering Sunday.
   */
  const offerableMeals = mealItems.filter((item) =>
    item.dayIds.some((d) => draft.dayIds.includes(d))
  );

  /** Meals belong to days. Dropping a day drops the meals bought for it. */
  /**
   * The age band chosen, resolved — so the day-variant chips can show a youth
   * price where one exists rather than the adult one for everybody.
   */
  const ageAnswer = React.useMemo(() => {
    const option = settings.ageOptions.find((a) => a.id === draft.ageOptionId);
    if (!option) return undefined;
    return {
      optionId: option.id,
      label: option.label,
      minYears: option.minYears,
      ...(option.maxYears != null ? { maxYears: option.maxYears } : {}),
    };
  }, [draft.ageOptionId, settings.ageOptions]);

  /** A choice about a day that is no longer selected is dropped, not sent. */
  const choicesFor = (choices: Draft["dayChoices"], dayIds: string[]) =>
    Object.fromEntries(Object.entries(choices).filter(([dayId]) => dayIds.includes(dayId)));

  const choiceArray = (d: Draft) =>
    Object.entries(choicesFor(d.dayChoices, d.dayIds)).map(([dayId, priceItemId]) => ({
      dayId,
      priceItemId,
    }));

  const mealsFor = (meals: Draft["meals"], dayIds: string[]) =>
    Object.fromEntries(
      Object.entries(meals).filter(([itemId]) =>
        mealItems.find((m) => m.id === itemId)?.dayIds.some((d) => dayIds.includes(d))
      )
    );

  /**
   * Changing window can take a day off sale under a selection already made.
   *
   * Typing up Saturday's walk-ups means picking the day-of window after filling
   * half the form in, and leaving Sunday ticked underneath would be a refusal at
   * the moment the money is being counted. Pruned here instead, where it is
   * still a choice rather than an error.
   */
  const chooseWindow = (nextId: string) => {
    setWindowId(nextId);
    const next = windows.find((w) => w.id === nextId);
    if (!next) return;
    setDraft((current) => {
      const dayIds = current.dayIds.filter((id) => next.allowedDayIds.includes(id));
      return {
        ...current,
        dayIds,
        dayChoices: choicesFor(current.dayChoices, dayIds),
        meals: next.mealsEnabled ? mealsFor(current.meals, dayIds) : {},
      };
    });
  };

  /**
   * Everything the price depends on, as one string.
   *
   * Any change to it drops the quote, which shuts the save button. A total that
   * lags behind the form is money counted wrong, and this is the cheapest way to
   * make that impossible rather than merely unlikely.
   */
  const priceKey = JSON.stringify({
    windowId,
    ageOptionId: draft.ageOptionId,
    rankGrade: draft.rankGrade,
    rankTitle: draft.rankTitle,
    participation: draft.participation,
    dayIds: [...draft.dayIds].sort(),
    dayChoices: draft.dayChoices,
    meals: draft.meals,
    email: draft.email.trim().toLowerCase(),
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
  });
  const quote = priced?.key === priceKey ? priced.quote : null;
  const stale = quote === null;

  /**
   * Who is already on file, from the quote — so it is true of the name and
   * address the total was computed for, and drops the moment either changes.
   */
  const duplicates = quote?.ok ? quote.duplicates : [];
  const mustAcknowledge = duplicatesNeedingAcknowledgement(duplicates).length > 0;

  const meals = Object.entries(draft.meals).map(([priceItemId, choice]) => ({
    priceItemId,
    ...(choice.optionId ? { optionId: choice.optionId } : {}),
    quantity: Math.max(1, Math.min(10, Math.round(choice.quantity || 1))),
  }));

  async function getQuote() {
    setQuoting(true);
    setProblems([]);
    setAcknowledgedDuplicate(false);
    const key = priceKey;
    const result = await quoteDoorAction({
      windowId,
      ageOptionId: draft.ageOptionId,
      rank: {
        grade: draft.rankGrade,
        ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
      },
      participation: draft.participation,
      dayIds: draft.dayIds,
      dayChoices: choiceArray(draft),
      meals,
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim(),
      email: draft.email.trim().toLowerCase(),
    });
    setQuoting(false);

    if (!result.ok) {
      setProblems(result.problems);
      setPriced(null);
      return;
    }
    // Keyed on the form as it was when the request went out, not as it is now:
    // somebody who ticked another day while the round trip was in flight must not
    // be shown the old total as though it were current.
    setPriced({ key, quote: result });
  }

  const missing = localProblems();

  function localProblems(): string[] {
    const out: string[] = [];
    if (!draft.firstName.trim() || !draft.lastName.trim()) out.push("a full name");
    if (!/^\S+@\S+\.\S+$/.test(draft.email.trim())) out.push("an email address for the receipt");
    if (!draft.phone.trim()) out.push("a phone number");
    if (!draft.street1.trim() || !draft.city.trim() || !draft.state.trim() || !draft.postalCode.trim()) {
      out.push("a full address");
    }
    if (!dojoId) out.push("a dojo");
    if (dojoId === OTHER_DOJO) {
      if (!newDojoName.trim()) out.push("the new dojo's name");
      if (!/^\S+@\S+\.\S+$/.test(newDojoContact.email.trim())) out.push("a contact for the new dojo");
    }
    if (!draft.ageOptionId) out.push("an age");
    if (!draft.dayIds.length) out.push("at least one day");
    if (minor) {
      if (!draft.guardianFirstName.trim() || !draft.guardianLastName.trim()) {
        out.push("a guardian's name");
      }
      if (!/^\S+@\S+\.\S+$/.test(draft.guardianEmail.trim())) out.push("a guardian's email");
      if (!draft.guardianPhone.trim()) out.push("a guardian's phone number");
      if (!guardianSigned) out.push("the guardian as the signer of the waiver");
    }
    if (competing && draft.teamDivisionId && draft.teamPreference === "none") {
      out.push("whether they have a team");
    }
    if (!waiverCollected) out.push("the signed paper waiver");
    if (!signedName.trim()) out.push("the name as signed on the waiver");
    if (guardianSigned && !guardianSigner.trim()) out.push("the guardian's own name as signer");
    if (mustAcknowledge && !acknowledgedDuplicate) {
      out.push("confirmation that this is not the entry already on file");
    }
    return out;
  }

  async function submit() {
    if (missing.length) {
      setProblems([`Still needed: ${missing.join(", ")}.`]);
      return;
    }
    setSaving(true);
    setProblems([]);

    const result = await createDoorAction({
      dojo:
        dojoId === OTHER_DOJO
          ? {
              kind: "other",
              newDojo: {
                name: newDojoName.trim(),
                contacts: [
                  { name: newDojoContact.name.trim(), email: newDojoContact.email.trim() },
                ],
              },
            }
          : { kind: "listed", dojoId },
      participant: {
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        email: draft.email.trim().toLowerCase(),
        phone: draft.phone.trim(),
        address: {
          street1: draft.street1.trim(),
          city: draft.city.trim(),
          state: draft.state.trim(),
          postalCode: draft.postalCode.trim(),
        },
        ...(draft.gender ? { gender: draft.gender } : {}),
        ageOptionId: draft.ageOptionId,
        rank: {
          grade: draft.rankGrade,
          ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
        },
        ...(minor
          ? {
              guardian: {
                firstName: draft.guardianFirstName.trim(),
                lastName: draft.guardianLastName.trim(),
                email: draft.guardianEmail.trim().toLowerCase(),
                phone: draft.guardianPhone.trim(),
              },
            }
          : {}),
        participation: draft.participation,
        windowId,
        dayIds: draft.dayIds,
        dayChoices: choiceArray(draft),
        meals,
        ...(competing && draft.individualDivisionId
          ? { individualDivisionId: draft.individualDivisionId }
          : {}),
        ...(competing && draft.teamDivisionId ? { teamDivisionId: draft.teamDivisionId } : {}),
        teamPreference: competing ? draft.teamPreference : "none",
        ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
        paperWaiver: {
          collected: true,
          signedName: signedName.trim(),
          signedByGuardian: guardianSigned,
          ...(guardianSigned ? { guardianName: guardianSigner.trim() } : {}),
        },
        payment: {
          method,
          ...(reference.trim() ? { reference: reference.trim() } : {}),
        },
        // An answer, not a finding. The server looks the duplicates up again.
        ...(acknowledgedDuplicate ? { acknowledgedDuplicate: true } : {}),
      },
    });

    setSaving(false);

    if (!result.ok) {
      setProblems(result.problems);
      return;
    }

    toast.success(
      method === "comped"
        ? "Registered, comped"
        : `Registered — ${formatCents(result.totalCents)} taken by ${method}`
    );
    router.push(`/admin/registrations/${result.registrationId}`);
  }

  const total = quote?.ok ? quote.subtotalCents : 0;
  // Shown, not stored. The server recomputes it from the same rate — nothing on
  // this screen is allowed to decide what a payment cost.
  const paypalFee =
    method === "paypal" ? estimatePaymentFee(total, paymentFeeEstimate) : 0;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Which prices</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Choice
            label="Registration window"
            value={windowId}
            options={windows.map((w) => ({
              value: w.id,
              label: `${w.label} · ${w.opensAt} to ${w.closesAt}`,
            }))}
            onChange={chooseWindow}
            className="max-w-lg"
            hint={
              window
                ? `Sells ${window.allowedDayIds.length} of ${settings.days.length} days${
                    window.mealsEnabled ? ", meals included" : ", no meals"
                  }${window.lateFeePerEvent > 0 ? `, ${formatCents(window.lateFeePerEvent)} per day surcharge` : ""}.`
                : undefined
            }
          />
          {unsellableDays.length > 0 && (
            <p className="flex gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {/* Named, not silently missing — and it says who *can*, because a
                  refusal an organizer cannot get past has to. */}
              {window?.label} does not sell{" "}
              {unsellableDays.map((d) => d.label.split("—")[0].trim()).join(" or ")}, so
              {unsellableDays.some((d) => d.kind === "tournament")
                ? " the tournament divisions are not offered either — by the door the roster is fixed and the brackets are drawn."
                : " those days are not offered."}{" "}
              If somebody really has to be added to one, take the entry for what this window sells and
              an admin can add the rest on their desk, with a reason that gets recorded.
            </p>
          )}
          {!registrationOpen && (
            <p className="flex gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {/* Not an error. Typing up Saturday's walk-ups on Monday evening is
                  the normal way this screen gets used. */}
              No window is open today, so this defaults to the last one that closed. Pick the window
              that was running when they actually turned up.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Who</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <TextField label="First name" value={draft.firstName} onChange={(v) => set("firstName", v)} />
          <TextField label="Last name" value={draft.lastName} onChange={(v) => set("lastName", v)} />
          <TextField
            label="Email"
            value={draft.email}
            onChange={(v) => set("email", v)}
            hint="The receipt and their copy of the waiver go here."
          />
          <TextField label="Phone" value={draft.phone} onChange={(v) => set("phone", v)} />

          <Choice
            label="Dojo"
            value={dojoId || undefined}
            options={[
              ...dojos.map((d) => ({
                value: d.id,
                label: d.abbrev ? `${d.name} (${d.abbrev})` : d.name,
              })),
              { value: OTHER_DOJO, label: "Other - Not Listed" },
            ]}
            onChange={setDojoId}
            placeholder="Choose a dojo"
          />
          <Choice
            label="Age"
            value={draft.ageOptionId || undefined}
            options={settings.ageOptions
              .slice()
              .sort((a, b) => a.order - b.order)
              .map((a) => ({ value: a.id, label: a.label }))}
            onChange={(v) => set("ageOptionId", v)}
            placeholder="Choose an age"
            hint={`As of ${settings.ageCutoffDate}.`}
          />

          {dojoId === OTHER_DOJO && (
            <div className="grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-3">
              <TextField
                label="New dojo's name"
                value={newDojoName}
                onChange={setNewDojoName}
                hint="Created as provisional — fix the three-letter abbreviation on Dojos before the program is printed."
                className="sm:col-span-3"
              />
              <TextField
                label="Contact name"
                value={newDojoContact.name}
                onChange={(v) => setNewDojoContact((c) => ({ ...c, name: v }))}
              />
              <TextField
                label="Contact email"
                value={newDojoContact.email}
                onChange={(v) => setNewDojoContact((c) => ({ ...c, email: v }))}
                className="sm:col-span-2"
              />
            </div>
          )}

          <RankSelect
            label="Rank"
            value={{
              grade: draft.rankGrade,
              ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
            }}
            onChange={(next) => {
              set("rankGrade", next.grade);
              set("rankTitle", next.title ?? "");
            }}
          />
          {/* Native, for the same reason as the desk's — see `Choice`'s `native`. */}
          <Choice
            native
            label="Taking part as"
            value={draft.participation}
            options={PARTICIPATION_OPTIONS}
            onChange={(v) => set("participation", v)}
            hint="Somebody turning up to referee on the day is what shinpan-only is for."
          />

          <TextField
            label="Street"
            value={draft.street1}
            onChange={(v) => set("street1", v)}
            className="sm:col-span-2"
          />
          <TextField label="City" value={draft.city} onChange={(v) => set("city", v)} />
          <div className="grid grid-cols-2 gap-3">
            <TextField label="State" value={draft.state} onChange={(v) => set("state", v)} />
            <TextField
              label="Postal code"
              value={draft.postalCode}
              onChange={(v) => set("postalCode", v)}
            />
          </div>
        </CardContent>
      </Card>

      {minor && (
        <Card>
          <CardHeader>
            <CardTitle>Parent or guardian</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="First name"
              value={draft.guardianFirstName}
              onChange={(v) => set("guardianFirstName", v)}
            />
            <TextField
              label="Last name"
              value={draft.guardianLastName}
              onChange={(v) => set("guardianLastName", v)}
            />
            <TextField
              label="Email"
              value={draft.guardianEmail}
              onChange={(v) => set("guardianEmail", v)}
            />
            <TextField
              label="Phone"
              value={draft.guardianPhone}
              onChange={(v) => set("guardianPhone", v)}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>What they are entering</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <ChipToggles
            label="Days"
            options={sellableDays.map((d) => ({
              value: d.id,
              label: d.label.split("—")[0].trim(),
            }))}
            selected={draft.dayIds}
            onChange={(next) =>
              setDraft((current) => ({
                ...current,
                dayIds: next,
                dayChoices: choicesFor(current.dayChoices, next),
                // A lunch on a day they are no longer attending is a catering
                // number that is wrong in a way nobody notices until the day —
                // and `priceCart` would refuse it at the till.
                meals: mealsFor(current.meals, next),
              }))
            }
            hint={
              window ? `Everything ${window.label.toLowerCase()} sells. Nothing else can be.` : undefined
            }
          />

          <DayVariants
            days={sellableDays}
            items={dayItems}
            dayIds={draft.dayIds}
            value={draft.dayChoices}
            age={ageAnswer}
            onChange={(next) => setDraft((current) => ({ ...current, dayChoices: next }))}
          />

          {mealItems.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Meals</p>
              {!window?.mealsEnabled && (
                <p className="text-xs text-muted-foreground">
                  {window?.label} does not sell meals — the caterer was given the numbers at the
                  regular deadline.
                </p>
              )}
              {window?.mealsEnabled && !offerableMeals.length && (
                <p className="text-xs text-muted-foreground">
                  Every sitting belongs to a day. Choose the days first.
                </p>
              )}
              {window?.mealsEnabled &&
                offerableMeals.map((item) => {
                  const chosen = draft.meals[item.id];
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center gap-3 rounded-lg border p-2.5"
                    >
                      <Checkbox
                        checked={Boolean(chosen)}
                        aria-label={item.label}
                        onCheckedChange={(on) => {
                          const next = { ...draft.meals };
                          if (on === true) {
                            next[item.id] = { optionId: item.options?.[0]?.id ?? "", quantity: 1 };
                          } else delete next[item.id];
                          set("meals", next);
                        }}
                      />
                      <div className="min-w-40 flex-1">
                        <p className="text-sm">{item.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatCents(item.amountCents)}
                        </p>
                      </div>
                      {chosen && item.options?.length ? (
                        <Choice
                          value={chosen.optionId || item.options[0].id}
                          options={item.options.map((o) => ({ value: o.id, label: o.label }))}
                          onChange={(next) =>
                            set("meals", {
                              ...draft.meals,
                              [item.id]: { ...chosen, optionId: next },
                            })
                          }
                          className="w-44"
                        />
                      ) : null}
                    </div>
                  );
                })}
            </div>
          )}

          {!competing && hold.because && (
            <p className="flex gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {/* The same sentence the desk shows, from the same function — so
                  an organizer who has seen one recognises the other. */}
              No divisions: {hold.because}
            </p>
          )}

          {competing && (
            <div className="grid gap-4 sm:grid-cols-2">
              <DivisionField
                label="Individual division"
                kind="individual"
                divisions={divisions}
                settings={settings}
                draft={draft}
                value={draft.individualDivisionId}
                onChange={(v) => set("individualDivisionId", v)}
              />
              <DivisionField
                label="Team division"
                kind="team"
                divisions={divisions}
                settings={settings}
                draft={draft}
                value={draft.teamDivisionId}
                onChange={(v) => set("teamDivisionId", v)}
              />
              {draft.teamDivisionId && (
                <Choice
                  label="Team preference"
                  value={draft.teamPreference}
                  options={[
                    { value: "own-dojo", label: "Has a team at their own dojo" },
                    { value: "looking-for-open-team", label: "Looking for an open team" },
                    { value: "none", label: "Not on a team" },
                  ]}
                  onChange={(v) => set("teamPreference", v)}
                />
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>The waiver</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-start gap-3 text-sm">
            <Checkbox
              checked={waiverCollected}
              onCheckedChange={(on) => setWaiverCollected(on === true)}
              className="mt-0.5"
            />
            <span>
              I have the signed paper waiver in my hand.
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {/* Recorded honestly rather than as an electronic signature: no
                    browser, no IP, and no consent to transact electronically,
                    because they did the opposite. See `WaiverRecord`. */}
                Recorded as a paper signature against you as the person who took it. The paper is
                the record — keep it.
              </span>
            </span>
          </label>

          <TextField
            label="Name as signed on the form"
            value={signedName}
            onChange={setSignedName}
            className="max-w-sm"
          />

          <label className="flex items-center gap-3 text-sm">
            <Checkbox
              checked={guardianSigned}
              onCheckedChange={(on) => setGuardianSigned(on === true)}
            />
            <span>A parent or guardian signed it{minor && " — required for anybody under 18"}</span>
          </label>

          {guardianSigned && (
            <TextField
              label="Guardian's own name"
              value={guardianSigner}
              onChange={setGuardianSigner}
              className="max-w-sm"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Money</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" size="sm" onClick={getQuote} disabled={quoting}>
              {quoting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Calculator className="size-3.5" />
              )}
              {stale ? "Work out the price" : "Price it again"}
            </Button>
            {quote?.ok && !stale && (
              <span className="text-lg font-semibold tabular-nums">{formatCents(total)}</span>
            )}
            {quote?.ok && !stale && quote.feeWaived && (
              <Badge variant="outline" className="font-normal">
                fees waived by rank
              </Badge>
            )}
            {priced && stale && (
              <span className="text-xs text-warn">
                Something changed — price it again before taking any money.
              </span>
            )}
          </div>

          {quote?.ok && !stale && (
            <>
              <table className="w-full max-w-lg text-sm">
                <tbody className="divide-y">
                  {quote.lineItems.map((l, i) => (
                    <tr key={`${l.priceItemId}-${i}`}>
                      <td className="py-1">
                        {l.label}
                        {l.optionLabel && (
                          <span className="text-muted-foreground"> ({l.optionLabel})</span>
                        )}
                        {l.quantity > 1 && <span> ×{l.quantity}</span>}
                        {l.zeroedBecause && (
                          <span className="text-muted-foreground">
                            {" "}
                            · {ZEROED_BECAUSE[l.zeroedBecause]}
                          </span>
                        )}
                      </td>
                      <td className="py-1 text-right tabular-nums">{formatCents(l.amountCents)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-1 font-medium">Total</td>
                    <td className="py-1 text-right font-medium tabular-nums">
                      {formatCents(total)}
                    </td>
                  </tr>
                </tbody>
              </table>
              {quote.rejected.length > 0 && (
                <div className="space-y-1">
                  {quote.rejected.map((r) => (
                    <p key={r.label} className="flex gap-1.5 text-xs text-warn">
                      <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                      {r.label} — {r.reason} Saving will be refused until it is removed.
                    </p>
                  ))}
                </div>
              )}
            </>
          )}

          {duplicates.length > 0 && (
            <div className="space-y-2 rounded-lg border border-warn/50 bg-warn/5 p-3">
              <p className="flex gap-1.5 text-sm font-medium">
                <UserSearch className="mt-0.5 size-4 shrink-0" />
                Already on file
              </p>
              <ul className="space-y-1.5 text-xs">
                {duplicates.map((d) => (
                  <li key={d.registrationId} className="flex flex-wrap items-baseline gap-2">
                    <span>{d.sentence}</span>
                    <Link
                      href={`/admin/registrations/${d.registrationId}`}
                      target="_blank"
                      className="underline underline-offset-4"
                    >
                      Open it
                    </Link>
                  </li>
                ))}
              </ul>
              {mustAcknowledge ? (
                <label className="flex items-start gap-3 text-xs">
                  <Checkbox
                    checked={acknowledgedDuplicate}
                    onCheckedChange={(on) => setAcknowledgedDuplicate(on === true)}
                    className="mt-0.5"
                  />
                  <span>
                    {/* Overridable on purpose. Two brothers at one address with
                        one mailbox is a normal Saturday, and only the person at
                        the desk can see which of the two this is. */}
                    I have looked, and this is a different entry — register them anyway. It is
                    recorded on the changelog either way.
                  </span>
                </label>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Nothing here stops the save. A family sharing an address is the normal case.
                </p>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Choice
              label="How they paid"
              value={method}
              options={(["cash", "check", "paypal", "comped"] as const).map((value) => ({
                value,
                label: MANUAL_METHOD_LABEL[value],
              }))}
              onChange={(v) => setMethod(v)}
              hint={
                method === "comped"
                  ? "The entry still records what it cost. Charged nothing is not the same as costing nothing."
                  : method === "paypal"
                    ? // Not a capture this app made — there is no order and no
                      // webhook — but the fee is real either way, so it is
                      // recorded rather than assumed to be zero like a cash box.
                      `Recorded as money that moved through PayPal, not as a payment this app took.${
                        !paymentFeeEstimate
                          ? " No fee rate is configured on Prices, so what it cost is left unknown rather than recorded as nothing."
                          : paypalFee > 0
                            ? ` PayPal keeps about ${formatCents(paypalFee)} of it — stored as an estimate.`
                            : " Price it to see what PayPal will keep."
                      }`
                    : "Recorded with no processor fee, because there was none."
              }
            />
            <Field
              label="Reference"
              hint={
                method === "paypal"
                  ? "The PayPal transaction id, or the address it came from — it is what matches this to the statement."
                  : "A cheque number, or a note for whoever counts the box."
              }
            >
              {(id) => (
                <Input
                  id={id}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  className="h-8"
                />
              )}
            </Field>
          </div>
        </CardContent>
      </Card>

      <Problems problems={problems} />

      {missing.length > 0 && (
        <p className="text-xs text-muted-foreground">Still needed: {missing.join(", ")}.</p>
      )}

      <div className="flex items-center justify-end gap-3 border-t pt-4">
        <Button
          onClick={submit}
          disabled={saving || stale || missing.length > 0 || (quote?.ok && quote.rejected.length > 0)}
        >
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Banknote className="size-4" />}
          {method === "comped"
            ? "Register, comped"
            : `Take ${formatCents(total)} and register`}
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        <Check className="mr-1 inline size-3" />
        Saving confirms the entry immediately and emails a receipt. Anything wrong afterwards is
        fixable on their desk — including cancelling with a refund.
      </p>
    </div>
  );
}

/**
 * A division picker with an eligibility warning.
 *
 * Warned, never blocked — the rule everywhere else in this app. An organizer at
 * the desk is looking at the person and knows something the age band does not.
 */
function DivisionField({
  label,
  kind,
  divisions,
  settings,
  draft,
  value,
  onChange,
}: {
  label: string;
  kind: "individual" | "team";
  divisions: Division[];
  settings: TournamentSettings;
  draft: Draft;
  value: string;
  onChange: (id: string) => void;
}) {
  const ofKind = divisions.filter((d) => d.kind === kind);
  const chosen = ofKind.find((d) => d.id === value);
  const age = settings.ageOptions.find((a) => a.id === draft.ageOptionId);

  const verdict =
    chosen && age
      ? checkEligibility(chosen, {
          age: {
            optionId: age.id,
            label: age.label,
            minYears: age.minYears,
            ...(age.maxYears != null ? { maxYears: age.maxYears } : {}),
          },
          rank: {
            grade: draft.rankGrade,
            ...(draft.rankTitle ? { title: draft.rankTitle } : {}),
          },
          ...(draft.gender ? { gender: draft.gender } : {}),
        })
      : null;

  return (
    <div className="space-y-1.5">
      <Choice
        label={label}
        value={value || "__none__"}
        options={[
          { value: "__none__", label: "None" },
          ...ofKind.map((d) => ({ value: d.id, label: d.name })),
        ]}
        onChange={(next) => onChange(next === "__none__" ? "" : next)}
      />
      {verdict && !verdict.eligible && (
        <p className="flex gap-1.5 text-xs text-warn">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
          {verdict.reasons.join(" ")} Entered anyway if you mean it.
        </p>
      )}
    </div>
  );
}
