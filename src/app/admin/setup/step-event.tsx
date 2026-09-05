"use client";

import * as React from "react";

import { contrastRatio } from "@/lib/color";
import { CONTRAST_AA, type SetupDraft } from "@/lib/setup/model";

import { Field, TextField } from "./fields";

/**
 * Who the event is, and what colour it is.
 *
 * The colours are here rather than in a settings screen because this is the
 * step that makes the app feel like theirs, and an organizer who has just typed
 * their club's name is the person most likely to know the hex code.
 */
export function EventStep({
  draft,
  onChange,
}: {
  draft: SetupDraft;
  onChange: (patch: Partial<SetupDraft>) => void;
}) {
  const e = draft.event ?? {};
  const brand = draft.brand ?? {};
  const set = (patch: Partial<NonNullable<SetupDraft["event"]>>) =>
    onChange({ event: { ...e, ...patch } });

  const ratio =
    brand.primary && brand.accent ? contrastRatio(brand.primary, brand.accent) : null;

  return (
    <div className="space-y-5">
      <TextField
        label="Short name"
        hint="Headings, the sidebar, browser tabs. Two or three words."
        value={e.name ?? ""}
        placeholder="Springfield Taikai"
        onChange={(v) => set({ name: v })}
      />
      <TextField
        label="Full name"
        hint="The landing page and email subjects."
        value={e.longName ?? ""}
        placeholder="Springfield Kendo Seminar & Taikai"
        onChange={(v) => set({ longName: v })}
      />
      <TextField
        label="Organised by"
        hint="Shown in the footer and on the waiver."
        value={e.organiser ?? ""}
        placeholder="Springfield Kendo Federation"
        onChange={(v) => set({ organiser: v })}
      />
      <TextField
        label="Contact address"
        type="email"
        hint="Where registrants are told to write. Replies to automated mail come here."
        value={e.contactEmail ?? ""}
        placeholder="organiser@example.org"
        onChange={(v) => set({ contactEmail: v })}
      />
      <TextField
        label="Website"
        hint="Optional. Your club or federation site, if you have one."
        value={e.siteUrl ?? ""}
        placeholder="https://example.org"
        onChange={(v) => set({ siteUrl: v })}
      />
      {/*
        Required, and not a nicety. Every printed time — the schedule, the
        court grid, the confirmation email — is rendered in this zone. Get it
        wrong and the times are wrong on paper in a hall, with nothing on the
        day to make that obvious, because they still look like times.
      */}
      <TextField
        label="Time zone"
        hint={'The hall\'s own zone, as an IANA name — "America/New_York", "Europe/London", "Asia/Tokyo". Not an offset: an offset is wrong for half the year.'}
        value={e.timeZone ?? ""}
        placeholder="America/New_York"
        onChange={(v) => set({ timeZone: v })}
      />
      <TextField
        label="Logo address"
        hint="Optional. A link to an image — there is no upload, so it has to be hosted somewhere already."
        value={e.logoUrl ?? ""}
        placeholder="https://example.org/mark.png"
        onChange={(v) => set({ logoUrl: v })}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="Which seminar is this?"
          hint="Optional. Leave blank if you do not count them."
          type="number"
          value={e.seminarNumber != null ? String(e.seminarNumber) : ""}
          onChange={(v) => set({ seminarNumber: v ? Number(v) : undefined })}
        />
        <TextField
          label="Which tournament?"
          hint="Often a different number from the seminar."
          type="number"
          value={e.tournamentNumber != null ? String(e.tournamentNumber) : ""}
          onChange={(v) => set({ tournamentNumber: v ? Number(v) : undefined })}
        />
      </div>

      <div className="space-y-3 rounded-lg border bg-card p-4">
        <p className="text-sm font-medium">Colours</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dark" hint="The panel your name sits on.">
            {(id) => (
              <input
                id={id}
                type="color"
                className="h-10 w-full cursor-pointer rounded-md border bg-transparent"
                value={brand.primary ?? "#1b2a5e"}
                onChange={(ev) => onChange({ brand: { ...brand, primary: ev.target.value } })}
              />
            )}
          </Field>
          <Field label="Accent" hint="Buttons and highlights on that panel.">
            {(id) => (
              <input
                id={id}
                type="color"
                className="h-10 w-full cursor-pointer rounded-md border bg-transparent"
                value={brand.accent ?? "#dbc184"}
                onChange={(ev) => onChange({ brand: { ...brand, accent: ev.target.value } })}
              />
            )}
          </Field>
        </div>

        {/* A live preview, because two hex codes tell nobody anything. */}
        <div
          className="flex items-center justify-between gap-4 rounded-md p-4"
          style={{ background: brand.primary ?? "#1b2a5e" }}
        >
          <span className="text-lg font-semibold text-white">{e.name || "Your event"}</span>
          <span
            className="rounded-md px-3 py-1.5 text-sm font-medium"
            style={{ background: brand.accent ?? "#dbc184", color: brand.primary ?? "#1b2a5e" }}
          >
            Register
          </span>
        </div>

        {ratio != null && (
          <p className="text-xs text-muted-foreground">
            Contrast {ratio.toFixed(1)}:1{" "}
            {ratio >= CONTRAST_AA ? "— comfortable to read." : `— below ${CONTRAST_AA}:1.`}
          </p>
        )}
      </div>
    </div>
  );
}
