"use client";

import * as React from "react";
import { AlertTriangle, Plus, Trash2, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Choice, Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { nameKey } from "@/lib/names";
import { RANK_LABEL, RANK_VALUE } from "@/types";
import type { FeeWaiverRule, Official, RankGrade, WaivedGuest } from "@/types";
import { saveFeeWaiverAction } from "./actions";

/**
 * Who the tournament treats as a guest.
 *
 * Lives here rather than on the Prices screen because it is a rule about
 * people, decided by the same conversation that decides who is invited to
 * teach. The Prices screen shows it read-only and links here.
 */

const GRADES = Object.keys(RANK_VALUE) as RankGrade[];

/** Only dan grades. Comping a 1 Kyu is not a rule anybody means to write. */
const GRADE_OPTIONS = GRADES.filter((g) => RANK_VALUE[g] > 0).map((g) => ({
  value: String(RANK_VALUE[g]),
  label: RANK_LABEL[g],
}));

export function FeeWaiverEditor({
  waiver,
  officials,
}: {
  waiver: FeeWaiverRule;
  /** So the guest list can be filled from names already typed on this page. */
  officials: Official[];
}) {
  const draft = useDraft<FeeWaiverRule>(waiver, (value) => saveFeeWaiverAction(value), {
    successMessage: "Fee waiver saved",
  });

  const w = draft.value;
  const patch = (next: Partial<FeeWaiverRule>) => draft.set((c) => ({ ...c, ...next }));
  const gradeName = (value: number) =>
    RANK_LABEL[GRADES.find((g) => RANK_VALUE[g] === value) ?? "none"];

  return (
    <div className="space-y-3">
    <Card id="fee-waiver" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>Fee waiver</CardTitle>
        <CardDescription>
          Senior grades are guests of the tournament and are not charged. A waiver clears entry
          fees, and meals too unless you switch that off below.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={w.enabled} onCheckedChange={(enabled) => patch({ enabled })} />
          <span>{w.enabled ? "In effect" : "Off — everybody pays"}</span>
        </label>

        {w.enabled && (
          <>
            {/*
              Absent means yes, so `!== false` rather than a truthiness check —
              every waiver saved before this switch existed has no value at all
              and must read as "meals included".
            */}
            <label className="flex items-start gap-2 text-sm">
              <Switch
                checked={w.includesMeals !== false}
                onCheckedChange={(includesMeals) => patch({ includesMeals })}
                className="mt-0.5"
              />
              <span>
                {w.includesMeals !== false ? "Meals are covered too" : "Meals are still charged"}
                <span className="block text-xs text-muted-foreground">
                  An invited guest is normally not handed a lunch bill. Switch this off for a
                  waiver that only covers entry — comping a volunteer&rsquo;s registration
                  without also buying them dinner.
                </span>
              </span>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <Choice
                label="Waived from"
                value={String(w.minRankValue)}
                options={GRADE_OPTIONS}
                onChange={(value) => patch({ minRankValue: Number(value) })}
                hint="And above, whatever title they hold."
              />
              <Choice
                label="Shogo holders waived from"
                value={w.titledMinRankValue == null ? "" : String(w.titledMinRankValue)}
                options={[
                  { value: "", label: "No separate rule" },
                  ...GRADE_OPTIONS.filter((o) => Number(o.value) < w.minRankValue),
                ]}
                onChange={(value) =>
                  patch({ titledMinRankValue: value === "" ? undefined : Number(value) })
                }
                hint="An optional lower grade for holders of a shogo title."
              />
            </div>

            <p className="rounded-lg border bg-muted/40 p-3 text-sm">
              As it stands: <strong>{gradeName(w.minRankValue)}</strong> and above are guests.{" "}
              {w.titledMinRankValue == null ? (
                <>
                  A shogo title changes nothing — a Renshi{" "}
                  {gradeName(w.minRankValue - 1)} pays like any other{" "}
                  {gradeName(w.minRankValue - 1)}.
                </>
              ) : (
                <>
                  A shogo holder is a guest from{" "}
                  <strong>{gradeName(w.titledMinRankValue)}</strong> up, so a Renshi{" "}
                  {gradeName(w.titledMinRankValue)} is comped while a plain{" "}
                  {gradeName(w.titledMinRankValue)} pays.
                </>
              )}
            </p>

            <NamedGuests
              guests={w.guests ?? []}
              officials={officials}
              onChange={(guests) => patch({ guests })}
            />

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Note</p>
              <Textarea
                value={w.note ?? ""}
                onChange={(e) => patch({ note: e.target.value || undefined })}
                placeholder="Why this is the rule — read by whoever inherits this next year."
                rows={2}
              />
            </div>
          </>
        )}

      </CardContent>
    </Card>

    {/* Outside the Card: `Card` sets `overflow-hidden`, which stops sticky
        positioning working on anything inside it. */}
    <Problems problems={draft.problems} />
    <SaveBar draft={draft} label="Save waiver" sticky />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// People comped by name
// ─────────────────────────────────────────────────────────────────────────────

let guestSeq = 0;

function NamedGuests({
  guests,
  officials,
  onChange,
}: {
  guests: WaivedGuest[];
  officials: Official[];
  onChange: (guests: WaivedGuest[]) => void;
}) {
  const update = (id: string, patch: Partial<WaivedGuest>) =>
    onChange(guests.map((g) => (g.id === id ? { ...g, ...patch } : g)));

  const add = (name = "", note?: string) =>
    onChange([
      ...guests,
      { id: `g-${Date.now().toString(36)}-${(guestSeq += 1)}`, name, ...(note ? { note } : {}) },
    ]);

  /**
   * Everyone on the officials list who is not already comped by name. Nearly
   * every named waiver is somebody already typed into the section below this
   * one, and retyping the name is how the two lists drift apart.
   */
  const alreadyNamed = new Set(guests.map((g) => nameKey(g.name)));
  const candidates = officials.filter(
    (o) => o.name.trim() && !alreadyNamed.has(nameKey(o.name))
  );

  return (
    <div className="space-y-2">
      <div>
        <p className="text-xs font-medium text-muted-foreground">Comped by name</p>
        <p className="text-xs text-muted-foreground">
          For the people no threshold describes — an invited 5 Dan, the Consul General. Applied
          whatever their grade.
        </p>
      </div>

      {guests.map((guest) => (
        <div key={guest.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
          <Input
            aria-label="Guest name"
            value={guest.name}
            placeholder="Full name, as they will register it"
            onChange={(e) => update(guest.id, { name: e.target.value })}
            className="h-8 min-w-48 flex-[2]"
          />
          <Input
            aria-label={`${guest.name || "Guest"} email`}
            type="email"
            value={guest.email ?? ""}
            placeholder="Email (recommended)"
            onChange={(e) => update(guest.id, { email: e.target.value.trim() || undefined })}
            className="h-8 min-w-48 flex-[2]"
          />
          <Input
            aria-label={`${guest.name || "Guest"} note`}
            value={guest.note ?? ""}
            placeholder="Why"
            onChange={(e) => update(guest.id, { note: e.target.value || undefined })}
            className="h-8 min-w-36 flex-1"
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${guest.name || "guest"}`}
            onClick={() => onChange(guests.filter((g) => g.id !== guest.id))}
          >
            <Trash2 className="size-3.5 text-muted-foreground" />
          </Button>
        </div>
      ))}

      {guests.some((g) => g.name.trim() && !g.email) && (
        <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn/5 p-2.5 text-xs">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" />
          <p>
            Entries without an email are matched on the exact full name. Kendo rosters are full of
            shared surnames, so add an address where you have one — it is the only key that cannot
            comp the wrong person.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => add()}>
          <Plus className="size-3.5" />
          Add a guest
        </Button>
        {candidates.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              onChange([
                ...guests,
                ...candidates.map((o, i) => ({
                  id: `g-${Date.now().toString(36)}-${(guestSeq += 1)}-${i}`,
                  name: o.name.trim(),
                  ...(o.role.trim() ? { note: o.role.trim() } : {}),
                })),
              ])
            }
          >
            <UserPlus className="size-3.5" />
            Add all {candidates.length} from the officials list
          </Button>
        )}
      </div>
    </div>
  );
}
