"use client";

import { Choice, Field, TextField } from "@/components/admin/editor";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { LABELS } from "@/lib/branding";
import { formatLong } from "@/lib/dates";
import type { DeskDraft } from "@/lib/desk-form";
import { checkShinsaEligibility, type ShinsaOffer } from "@/lib/shinsa";
import { RANK_LABEL, type EventDay } from "@/types";

/**
 * The promotion exam, from the desk.
 *
 * Two things this has that no other screen does, and both are the same
 * decision: an organizer sits here, so this is where an entry short of the
 * waiting period can be admitted, and where the name of whoever admitted it is
 * typed.
 *
 * **The verdict is shown before it is saved.** `checkShinsaEligibility` is pure
 * and takes the table and the exam's date, so the desk can run it as the fields
 * are typed and say which of the four answers this candidate is getting — clear,
 * inside the fortnight's grace, needing an exception, or refused. That is not a
 * second implementation of the rule: it is the same function the server runs,
 * and the server runs it again on save. What it buys is an organizer finding
 * out *why* while somebody is standing in front of them, rather than after a
 * refusal with no explanation attached.
 *
 * The exception box appears only when it would do something. A name typed
 * against a candidate who is eligible anyway is stored by nothing —
 * `admitToShinsa` records one only where the rules refused without it — and a
 * field that is usually inert teaches people to fill it in as a habit.
 */
export function ShinsaPanel({
  draft,
  offer,
  set,
}: {
  draft: DeskDraft;
  offer: ShinsaOffer<EventDay>;
  set: <K extends keyof DeskDraft>(key: K, value: DeskDraft[K]) => void;
}) {
  const dayName = offer.day.label.split("—")[0].trim();
  const attending = draft.dayIds.includes(offer.day.id);
  // `"none"` is a real answer — a beginner sitting their first kyu grading —
  // and it means there is no certificate to ask two questions about.
  const holdsAGrade = draft.rankGrade !== "none";

  // Only once there is enough typed to have an opinion. A verdict about a blank
  // form is a refusal for not having been filled in, which the Save button
  // already says more usefully.
  const verdict =
    draft.shinsaEntering && draft.shinsaTestingFor && draft.shinsaRankDate && draft.dateOfBirth
      ? checkShinsaEligibility(
          {
            currentRank: draft.rankGrade,
            rankDate: draft.shinsaRankDate,
            testingFor: draft.shinsaTestingFor,
            dateOfBirth: draft.dateOfBirth,
            ...(draft.shinsaExceptionGrantedBy.trim()
              ? { exceptionGrantedBy: draft.shinsaExceptionGrantedBy }
              : {}),
          },
          offer.rules,
          offer.day.date
        )
      : null;

  // What the box would be *for*: the rules refuse this candidate, and a name
  // would change that. Computed without the typed name so the box does not
  // vanish the moment somebody starts filling it in.
  const wouldNeedException =
    draft.shinsaEntering && draft.shinsaTestingFor && draft.shinsaRankDate && draft.dateOfBirth
      ? !checkShinsaEligibility(
          {
            currentRank: draft.rankGrade,
            rankDate: draft.shinsaRankDate,
            testingFor: draft.shinsaTestingFor,
            dateOfBirth: draft.dateOfBirth,
          },
          offer.rules,
          offer.day.date
        ).ok
      : false;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{LABELS.Shinsa}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.shinsaEntering}
            onChange={(e) => set("shinsaEntering", e.target.checked)}
          />
          Sitting the {LABELS.shinsa} on {dayName} ({formatLong(offer.day.date)})
        </label>

        {draft.shinsaEntering && !attending && (
          // Said here rather than left to the save. The entry is refused by
          // `admitToShinsa` either way; this is the sentence that says what to
          // do about it, next to the day list that fixes it.
          <p className="rounded-md border border-warn/40 bg-warn/10 p-2 text-xs">
            They are not down for {dayName}, so this entry will be refused. Add the day above.
          </p>
        )}

        {draft.shinsaEntering && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Choice
                label="Testing for"
                value={draft.shinsaTestingFor || undefined}
                options={offer.grades.map((grade) => ({ value: grade, label: RANK_LABEL[grade] }))}
                onChange={(grade) => set("shinsaTestingFor", grade)}
                // Native, because this field decides whether the entry is taken
                // and what it costs — the same reasoning as the participation
                // picker. See `Choice`'s own note on `native`.
                native
                {...(draft.shinsaTestingFor && offer.requirements[draft.shinsaTestingFor]
                  ? { hint: offer.requirements[draft.shinsaTestingFor] }
                  : {})}
              />
              {/* Hidden for a candidate holding no rank — there is no
                  certificate, so there is no date on one. Same rule as the
                  registrant's own form; see `ShinsaEntry.rankDate`. */}
              {holdsAGrade && (
                <TextField
                  label="Current grade granted"
                  type="date"
                  value={draft.shinsaRankDate}
                  onChange={(v) => set("shinsaRankDate", v)}
                  hint={`Held now: ${RANK_LABEL[draft.rankGrade]}`}
                />
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {holdsAGrade && (
                <TextField
                  label="Where it was granted"
                  value={draft.shinsaRankLocation}
                  onChange={(v) => set("shinsaRankLocation", v)}
                  placeholder="Spring Shinsa, Chicago"
                />
              )}
              <TextField
                label="Date of birth"
                type="date"
                value={draft.dateOfBirth}
                onChange={(v) => set("dateOfBirth", v)}
                hint="On the panel's list and the certificate."
              />
            </div>

            <TextField
              label={LABELS.federationId}
              value={draft.shinsaFederationId}
              onChange={(v) => set("shinsaFederationId", v)}
              hint="Required — the federation files the grading against it."
            />

            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.shinsaKataOnly}
                  onChange={(e) => set("shinsaKataOnly", e.target.checked)}
                />
                Kata-only retest
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.shinsaFederationMember}
                  onChange={(e) => set("shinsaFederationMember", e.target.checked)}
                />
                Member of the hosting federation
              </label>
            </div>

            {verdict && (
              <p
                className={
                  verdict.ok
                    ? "rounded-md border bg-muted/40 p-2 text-xs text-muted-foreground"
                    : "rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs"
                }
              >
                {verdict.state === "clear"
                  ? "Eligible. Nothing to record."
                  : verdict.state === "within-grace"
                    ? `Taken: ${verdict.note}`
                    : verdict.state === "exception"
                      ? `Taken on ${verdict.grantedBy}'s exception. ${verdict.because}`
                      : verdict.because}
              </p>
            )}

            {wouldNeedException && (
              <div className="space-y-3 rounded-lg border border-warn/40 bg-warn/5 p-3">
                <p className="text-xs">
                  The rules refuse this candidate. It can be taken anyway, and the name of whoever
                  said so is recorded with the entry — an exception with nobody attached is not an
                  exception.
                </p>
                {/*
                  A candidate may have declared one on the registration form —
                  those arrive here pre-filled and marked as *claimed* on the
                  panel's list until an organizer saves over them. Saving from
                  this screen is what turns a claim into a decision, because
                  `admitToShinsa` takes the desk's exception over the
                  candidate's whenever both are present.
                */}
                {draft.shinsaExceptionGrantedBy.trim() && (
                  <p className="text-xs text-muted-foreground">
                    If this came from the candidate&apos;s own registration it is recorded as a
                    claim. Saving it here records it as your decision.
                  </p>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Exception granted by"
                    value={draft.shinsaExceptionGrantedBy}
                    onChange={(v) => set("shinsaExceptionGrantedBy", v)}
                    placeholder="K. Tanaka"
                  />
                  <TextField
                    label="Their federation (optional)"
                    value={draft.shinsaExceptionFederation}
                    onChange={(v) => set("shinsaExceptionFederation", v)}
                    placeholder="Your federation"
                  />
                </div>
                <Field label="Note (optional)">
                  {(id) => (
                    <Textarea
                      id={id}
                      rows={2}
                      value={draft.shinsaExceptionNote}
                      onChange={(e) => set("shinsaExceptionNote", e.target.value)}
                    />
                  )}
                </Field>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
