"use client";

/**
 * The desk itself: what one registration looks like to the people at the door.
 *
 * Split out of `desk.tsx`, which had grown past the point where it could be
 * read or edited cheaply. `index.ts` next door is a barrel, so every importer
 * is unchanged.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { ChipToggles, Choice, Field, Problems, SaveBar, TextField, useDraft } from "@/components/admin/editor";
import { RankSelect } from "@/components/admin/rank-select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CheckInHistoryRow } from "@/lib/check-in-admin";
import { deskAgeAnswer, deskDraftFrom, deskIsMinor, deskProblems, toDeskInput, type DeskDraft } from "@/lib/desk-form";
import { DayVariants } from "@/components/admin/day-variants";
import { divisionHold, PARTICIPATION_OPTIONS, participationWarnings } from "@/lib/participation";
import { formatCents } from "@/lib/pricing";
import { ADMIN_LATITUDE_NOTE } from "@/lib/registration-changes";
import { collectionPolicy } from "@/lib/collection-policy";
import { shinsaOffer } from "@/lib/shinsa";
import type { DeskContext } from "@/lib/registration-desk";
import { ROLE_LABEL } from "@/lib/roles-client";
import type { Division, PriceItem, Registration, StaffRole, TournamentSettings } from "@/types";
import { saveDeskRegistrationAction } from "../actions";
import { EndedPanel, WithdrawPanel } from "./ended";
import { DivisionPicker, MealsField, TeamAssignment } from "./fields";
import { MoneyPanel } from "./money";
import { ShinsaPanel } from "./shinsa-panel";
import { Header, HistoryPanel } from "./panels";
import { RedactionPanel } from "./redaction-panel";
import { WaiverPanel } from "./waiver-panel";

/**
 * The organizer's desk for one person.
 *
 * Everything on it is an organizer's decision rather than a registrant's, and
 * three of them cost money — so the screen's job is to say what a change will do
 * *before* it is made. Specifically:
 *
 *   - **Days and meals that are no longer on sale are shown, and marked.** They
 *     have to be visible: something already paid for that vanished from the form
 *     would be dropped on the next save, and somebody would lose a day they
 *     bought by having their phone number corrected. Adding one back needs a
 *     reason, which the screen asks for only when the server says it is needed.
 *   - **Nothing here computes money.** Whether a change costs more or less is
 *     decided by the server against the window the registration was made in, and
 *     the answer arrives with the save. A total calculated in the browser would
 *     be a second pricing implementation and would be wrong first.
 *   - **Cancelling and dropping are one button with two answers**, and which one
 *     is proposed comes from the date. The other is available with a reason.
 *
 * The save bar is a sibling of the cards, never a child: `Card` sets
 * `overflow-hidden`, which silently disables `position: sticky` on anything
 * inside it.
 */

export interface DeskDojo {
  id: string;
  name: string;
  abbrev: string;
}

export interface DeskWindow {
  id: string;
  label: string;
  allowedDayIds: string[];
  mealsEnabled: boolean;
}

export function RegistrationDesk({
  registration,
  settings,
  mailPaused,
  dayItems,
  divisions,
  dojos,
  mealItems,
  context,
  currentWindow,
  originalWindowLabel,
  role,
  checkIns,
}: {
  registration: Registration;
  settings: TournamentSettings;
  divisions: Division[];
  dojos: DeskDojo[];
  dayItems: PriceItem[];
  mealItems: PriceItem[];
  /** So the save toast does not claim an email went out while mail is held. */
  mailPaused: boolean;
  context: DeskContext;
  currentWindow: DeskWindow | null;
  originalWindowLabel: string;
  role: StaffRole | undefined;
  checkIns: CheckInHistoryRow[];
}) {
  const router = useRouter();
  const ended = registration.status === "cancelled" || registration.status === "withdrawn";

  /**
   * The override reason, revealed only once the server has refused something.
   *
   * Asked for at the moment there is something to justify rather than sitting on
   * the screen permanently. A reason box that is always there is a box that
   * always says "fix".
   */
  const [overrideReason, setOverrideReason] = React.useState("");
  const [overridable, setOverridable] = React.useState(false);
  const [refused, setRefused] = React.useState<string[]>([]);
  /**
   * Set when a reason would work but not from this account.
   *
   * The dead end this replaces is the whole of the organizer gave a
   * reason, the app took it, and refused anyway. Either the box appears and
   * works, or the screen says who to ask.
   */
  const [needsRole, setNeedsRole] = React.useState<StaffRole | null>(null);

  /** One answer to "does this event examine", shared with the public form. */
  const shinsa = React.useMemo(() => shinsaOffer(settings), [settings]);
  /*
   * What this event asks for. The desk draws the same fields the public form
   * does — an organizer typing an entry must not be able to record less than a
   * registrant would have had to give, nor be shown a box for an address this
   * event stopped collecting.
   */
  const collect = React.useMemo(() => collectionPolicy(settings), [settings]);

  const options = React.useMemo(
    () => ({
      collect,
      ageOptions: settings.ageOptions,
      isHostDojo: settings.hostDojoIds.includes(registration.dojoId),
      shinsaOffered: Boolean(shinsa),
    }),
    [collect, registration.dojoId, settings.ageOptions, settings.hostDojoIds, shinsa]
  );

  const draft = useDraft<DeskDraft>(
    deskDraftFrom(registration),
    async (value) => {
      const missing = deskProblems(value, options);
      if (missing.length) return { ok: false as const, problems: [`Still needed: ${missing.join(", ")}.`] };

      const result = await saveDeskRegistrationAction(
        registration.id,
        toDeskInput(value, options),
        overrideReason.trim() ? { reason: overrideReason.trim() } : null
      );

      if (!result.ok) {
        setOverridable(Boolean(result.overridable));
        setRefused(result.overridable ? result.problems : []);
        setNeedsRole(result.needsRole ?? null);
        return { ok: false as const, problems: result.problems };
      }

      setOverridable(false);
      setRefused([]);
      setNeedsRole(null);
      setOverrideReason("");

      if (!result.changed) {
        toast("Nothing had changed");
        return { ok: true as const };
      }
      if (result.topUpCartId) {
        toast.success(`Saved. ${formatCents(result.amountDueCents)} is now owed — a top-up cart was created.`);
      } else if (result.refundDueCents > 0) {
        toast.success(`Saved. A refund of ${formatCents(result.refundDueCents)} is in the queue.`);
      }
      router.refresh();
      return { ok: true as const };
    },
    {
      successMessage: mailPaused
        ? "Saved. Mail is paused, so the diff is held rather than sent"
        : "Saved, and the registrant has been emailed the diff",
    }
  );

  const set = <K extends keyof DeskDraft>(key: K, value: DeskDraft[K]) =>
    draft.set((current) => ({ ...current, [key]: value }));

  const minor = deskIsMinor(options, draft.value);
  const competing = draft.value.participation === "competing";
  const isAdmin = role === "admin";

  /**
   * Whether this draft still leaves them in a division, and why not.
   *
   * The same pure rule the server applies, run over what is in the boxes — so
   * un-ticking Sunday says what it is about to do *before* the save rather than
   * reporting it in a diff afterwards.
   */
  const hold = divisionHold({
    participation: draft.value.participation,
    dayIds: draft.value.dayIds,
    days: settings.days,
  });

  // Only the seat the draw actually names them in. In a team division the
  // entrant is the team, so nothing here can scratch it.
  const drawnDivisionNames = context.drawnDivisions
    .filter((d) => d.entrantId && !d.seatWithdrawn)
    .filter((d) => d.id === registration.individualDivisionId || d.id === registration.teamDivisionId)
    .map((d) => divisions.find((x) => x.id === d.id)?.name ?? d.id);

  const warnings = participationWarnings(draft.value.participation, {
    drawnDivisionNames: hold.keepsDivisions ? [] : drawnDivisionNames,
    leavingBecause: hold.because,
    ...(context.currentTeamName ? { onTeamNamed: context.currentTeamName } : {}),
  });

  const rank = {
    grade: draft.value.rankGrade,
    ...(draft.value.rankTitle ? { title: draft.value.rankTitle } : {}),
  };

  return (
    <div className="space-y-5">
      <Header registration={registration} context={context} originalWindowLabel={originalWindowLabel} />

      <HistoryPanel
        registrationId={registration.id}
        checkIns={checkIns}
        mayReadChangelog={isAdmin}
      />

      <MoneyPanel registration={registration} context={context} />

      {/*
        Above the editable half, because it answers a question asked with
        somebody standing at the desk — and outside the ended/live branch, since
        "did this person ever sign" is worth seeing on a cancelled entry too.
      */}
      <WaiverPanel registration={registration} />

      {ended ? (
        <EndedPanel registration={registration} context={context} divisions={divisions} />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Taking part as</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {/*
                Native, deliberately — see `Choice`'s `native` prop. This is the
                field that decides who referees, who is in a division and who
                pays the entry fee, and as a styled listbox it was the one
                control in the app that no automated check could reach.
              */}
              <Choice
                native
                value={draft.value.participation}
                options={PARTICIPATION_OPTIONS}
                onChange={(next) => set("participation", next)}
                className="max-w-md"
              />
              <p className="text-xs text-muted-foreground">
                {/* The consequence, stated where the decision is made. The
                    referee list is derived, so this is the field that puts
                    somebody on it or takes them off. */}
                Shinpan-only puts them on the referee list whatever the rank bar is set to, and out
                of every division. Volunteer-only takes them off the referee list however senior
                they are. Both stay registered, expected at the door, and counted for meals.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Days and meals</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ChipToggles
                label="Event days"
                options={settings.days.map((d) => ({
                  value: d.id,
                  label:
                    d.label.split("—")[0].trim() +
                    (currentWindow && !currentWindow.allowedDayIds.includes(d.id) ? " ·" : ""),
                }))}
                selected={draft.value.dayIds}
                onChange={(next) => {
                  set("dayIds", next);
                  // A choice about a day they are no longer attending is
                  // refused by the schema; drop it with the day.
                  draft.set((current) => ({
                    ...current,
                    dayChoices: Object.fromEntries(
                      Object.entries(current.dayChoices).filter(([d]) => next.includes(d))
                    ),
                  }));
                }}
                hint={
                  currentWindow
                    ? `${currentWindow.label} sells ${currentWindow.allowedDayIds.length} of ${settings.days.length} days. A day marked · is not on sale and needs a reason to add.`
                    : "Registration has closed, so nothing is on sale. Removing a day is free; adding one needs a reason."
                }
              />

              <DayVariants
                days={settings.days}
                items={dayItems}
                dayIds={draft.value.dayIds}
                value={draft.value.dayChoices}
                age={deskAgeAnswer(options, draft.value)}
                onChange={(next) => set("dayChoices", next)}
              />

              <p className="text-xs text-muted-foreground">
                {/* The coupling the organizer found, now stated where it is
                    decided: the tournament day carries the divisions, and the
                    meals do not follow it anywhere. */}
                Taking away the tournament day takes them out of their divisions and off their team
                — they are a spectator. It does not touch their meals: somebody who has stopped
                competing can still stay for lunch.
              </p>

              <MealsField
                items={mealItems}
                draft={draft.value}
                days={settings.days}
                mealsEnabled={currentWindow?.mealsEnabled ?? false}
                onChange={(meals) => set("meals", meals)}
              />
            </CardContent>
          </Card>

          {/* The exam. Its own card because it is its own decision, and the
              only one on this screen an organizer can grant an exception to. */}
          {shinsa && <ShinsaPanel draft={draft.value} offer={shinsa} set={set} />}

          {competing && !hold.keepsDivisions && (
            <Card>
              <CardHeader>
                <CardTitle>Divisions and team</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  {hold.because} The pickers are hidden because there is nothing to choose — put
                  the day back to enter them again.
                </p>
              </CardContent>
            </Card>
          )}

          {competing && hold.keepsDivisions && (
            <Card>
              <CardHeader>
                <CardTitle>Divisions and team</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <DivisionPicker
                  label="Individual division"
                  kind="individual"
                  divisions={divisions}
                  value={draft.value.individualDivisionId}
                  onChange={(id) => set("individualDivisionId", id)}
                  participant={{ rank, ageOptionId: draft.value.ageOptionId, settings, gender: draft.value.gender }}
                />
                <DivisionPicker
                  label="Team division"
                  kind="team"
                  divisions={divisions}
                  value={draft.value.teamDivisionId}
                  onChange={(id) => set("teamDivisionId", id)}
                  participant={{ rank, ageOptionId: draft.value.ageOptionId, settings, gender: draft.value.gender }}
                />
                <Choice
                  label="Team preference"
                  value={draft.value.teamPreference}
                  options={[
                    { value: "own-dojo", label: "Has a team at their own dojo" },
                    { value: "looking-for-open-team", label: "Looking for an open team" },
                    { value: "none", label: "Not on a team" },
                  ]}
                  onChange={(next) => set("teamPreference", next)}
                />
                <TeamAssignment registration={registration} context={context} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Person</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="First name"
                value={draft.value.firstName}
                onChange={(v) => set("firstName", v)}
              />
              <TextField
                label="Last name"
                value={draft.value.lastName}
                onChange={(v) => set("lastName", v)}
              />
              <TextField label="Email" value={draft.value.email} onChange={(v) => set("email", v)} />
              {collect.phone && (
                <TextField label="Phone" value={draft.value.phone} onChange={(v) => set("phone", v)} />
              )}

              <Choice
                label="Dojo"
                value={draft.value.dojoId}
                options={dojos.map((d) => ({
                  value: d.id,
                  label: d.abbrev ? `${d.name} (${d.abbrev})` : d.name,
                }))}
                onChange={(next) => set("dojoId", next)}
                hint="Changes whose roster they appear on, and which rep can see their details."
              />
              <Choice
                label="Age"
                value={draft.value.ageOptionId}
                options={settings.ageOptions
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((a) => ({ value: a.id, label: a.label }))}
                onChange={(next) => set("ageOptionId", next)}
                hint={`As of ${settings.ageCutoffDate}.`}
              />

              <RankSelect
                label="Rank"
                value={rank}
                onChange={(next) => {
                  set("rankGrade", next.grade);
                  set("rankTitle", next.title ?? "");
                }}
              />
              <Choice
                label="Gender"
                value={draft.value.gender || undefined}
                options={[
                  { value: "man", label: "Man" },
                  { value: "woman", label: "Woman" },
                  { value: "nonbinary", label: "Non-binary" },
                  { value: "prefer-not-to-say", label: "Prefer not to say" },
                  { value: "other", label: "Other" },
                ]}
                onChange={(next) => set("gender", next)}
                placeholder="Not answered"
                hint="Demographic only — divisions are chosen directly, never filtered by this."
              />

              {/* The whole block or none of it — see `participant-form.tsx`. */}
              {collect.address && (
                <>
                  <TextField
                    label="Street"
                    value={draft.value.street1}
                    onChange={(v) => set("street1", v)}
                    className="sm:col-span-2"
                  />
                  <TextField label="City" value={draft.value.city} onChange={(v) => set("city", v)} />
                  <div className="grid grid-cols-2 gap-3">
                    <TextField label="State" value={draft.value.state} onChange={(v) => set("state", v)} />
                    <TextField
                      label="Postal code"
                      value={draft.value.postalCode}
                      onChange={(v) => set("postalCode", v)}
                    />
                  </div>
                </>
              )}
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
                  value={draft.value.guardianFirstName}
                  onChange={(v) => set("guardianFirstName", v)}
                />
                <TextField
                  label="Last name"
                  value={draft.value.guardianLastName}
                  onChange={(v) => set("guardianLastName", v)}
                />
                <TextField
                  label="Email"
                  value={draft.value.guardianEmail}
                  onChange={(v) => set("guardianEmail", v)}
                />
                <TextField
                  label="Phone"
                  value={draft.value.guardianPhone}
                  onChange={(v) => set("guardianPhone", v)}
                />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Notes</CardTitle>
            </CardHeader>
            <CardContent>
              <Field label="Organizer and registrant notes">
                {(id) => (
                  <Textarea
                    id={id}
                    rows={3}
                    value={draft.value.notes}
                    onChange={(e) => set("notes", e.target.value)}
                  />
                )}
              </Field>
            </CardContent>
          </Card>

          {warnings.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-warn/40 bg-warn/5 p-3">
              {/* Above the save bar rather than inside a card, because these are
                  consequences of the *save* and two different fields cause
                  them — participation and the tournament day. */}
              <p className="text-xs font-medium">What saving this will do</p>
              {warnings.map((warning) => (
                <p key={warning} className="flex gap-1.5 text-xs text-warn">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                  {warning}
                </p>
              ))}
            </div>
          )}

          <Problems problems={draft.problems} />

          {overridable && (
            <div className="space-y-2 rounded-lg border border-warn/40 bg-warn/5 p-3">
              <p className="flex gap-2 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
                <span>
                  {refused.length} of these are not on sale. You can allow it anyway — the reason is
                  recorded against the change and shown in the changelog.
                </span>
              </p>
              <Field label="Why this is being allowed">
                {(id) => (
                  <Input
                    id={id}
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Rang the caterer; they can take one more bento"
                    className="h-8"
                  />
                )}
              </Field>
              <p className="text-xs text-muted-foreground">
                Prices still come from {originalWindowLabel.toLowerCase()} — a reason changes what
                may be added, never what it costs.
                {isAdmin && ` ${ADMIN_LATITUDE_NOTE}`}
              </p>
            </div>
          )}

          {needsRole && (
            <div className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
              {/* The dead end reported: a reason box that takes a
                  reason and refuses anyway. Either the box works, or this
                  says who it would work for. Never both, never neither. */}
              <p className="flex gap-2 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <span>
                  A reason on its own will not get this through — so you are not being asked for
                  one. It goes against {originalWindowLabel.toLowerCase()}, which is what this entry
                  is priced at, and only a {ROLE_LABEL[needsRole].toLowerCase()} can add something
                  on those terms.
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                They would be charged {originalWindowLabel.toLowerCase()}&apos;s list price for it,
                so nothing is added free. You are signed in as {ROLE_LABEL[role ?? "viewer"]}.
              </p>
            </div>
          )}

          {/* Sibling of the cards, not a child. See the note at the top. */}
          <SaveBar
            draft={draft}
            sticky
            label={overridable && overrideReason.trim() ? "Save with the reason" : "Save changes"}
          />

          <WithdrawPanel registration={registration} context={context} divisions={divisions} />
        </>
      )}

      {/*
        Outside the ended/live branch on purpose. The person who asks to be
        forgotten has usually already cancelled, so putting this inside the
        "still competing" half would hide it from exactly the entries it is
        most often wanted on.

        Shown to admins only. The action's own guard is stricter still
        (`requireGlobalAdmin`), and re-checks server-side regardless of what
        rendered — this only avoids offering a button that would refuse.
      */}
      {isAdmin && <RedactionPanel registration={registration} />}
    </div>
  );
}
