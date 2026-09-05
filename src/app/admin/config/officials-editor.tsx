"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Choice, Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { RankSelect } from "@/components/admin/rank-select";
import { OFFICIAL_GROUP_LABEL } from "@/lib/officials";
import { formatRank, RANK_OPTIONS, rankFromOptionId } from "@/lib/ranks";
import { COURT_IDS } from "@/types";
import type { CourtId, Official, OfficialGroup, Rank } from "@/types";
import { saveOfficialsAction } from "./actions";

/**
 * Guest sensei, committee, court managers and the rest.
 *
 * This used to be its own screen. It is here because in practice the guest list
 * is settled in the same conversation as the venue and the dates — who is
 * teaching is *why* there is a seminar — and a separate page meant it got
 * filled in the week the program went to print.
 *
 * **Every group asks for different things**, and that is the whole design of
 * this editor. A shared three-box row asking name / role / detail of everybody
 * was quicker to build and wrong in both directions: it demanded a rank from a
 * consul general and a role from a court manager whose role is "court manager",
 * while never asking a committee member which dojo they are from. What gets
 * printed beside each of these names in the program is genuinely different, so
 * the form asks for exactly that and nothing else.
 *
 * All of it still maps onto the same four stored fields — `name`, `role`,
 * `detail`, `court` — because these are seven flavours of one list, not seven
 * entities. `detail` carries a rank for a guest sensei and a dojo for a
 * committee member; which one it means is a property of the group.
 */

/** A field on the row, and which stored field it writes to. */
type FieldKey = "role" | "rank" | "dojo" | "court" | "mediaKind" | "title";

/**
 * `label` is not on here.
 *
 * It comes from `OFFICIAL_GROUP_LABEL` in `lib/officials.ts`, which the public
 * `/officials` page reads too. A second copy is this screen and the page it
 * fills in disagreeing about what a group is called — and the disagreement only
 * shows up once somebody prints the program from one and reads the site for the
 * other. The *hints* stay here: they are advice to an organizer typing a row,
 * and no reader of the program ever sees one.
 */
interface GroupSpec {
  value: OfficialGroup;
  hint: string;
  fields: FieldKey[];
  /**
   * Ask for the name in two parts. True only for guest sensei — they are the
   * group the program sorts and addresses by surname. A media credit is often
   * a company and a consulate line is a title, and forcing either into
   * first/last would produce a blank box nobody can fill in correctly.
   */
  splitName?: boolean;
  /**
   * Groups whose role is the group. Set on every row and never editable —
   * asking somebody to type "Court Manager" into the court managers section is
   * a box that can only be got wrong.
   */
  fixedRole?: string;
}

const GROUPS: GroupSpec[] = [
  {
    value: "guest-sensei",
    hint: "Who is teaching. Printed first in the program and named on the public page. Their rank is the thing that goes beside the name.",
    fields: ["rank"],
    fixedRole: "Guest Sensei",
    splitName: true,
  },
  {
    value: "leadership",
    hint: "President, vice-president, and so on. The office is what identifies them; the rank is printed alongside it.",
    fields: ["role", "rank"],
  },
  {
    value: "committee",
    hint: "The organizing committee. Dojo is what identifies them; a role only if they hold one.",
    fields: ["dojo", "role"],
  },
  {
    value: "organizers",
    hint: "Who is running the weekend. Dojo is what identifies them; a role only if they hold one.",
    fields: ["dojo", "role"],
  },
  {
    value: "court-managers",
    hint: "One per court. Give each a court so the boards and the printed sheets can name them.",
    fields: ["court"],
    fixedRole: "Court Manager",
  },
  {
    value: "media",
    hint: "Photography and video. A court only if they are assigned to one.",
    fields: ["mediaKind", "court"],
  },
  {
    value: "consulate",
    hint: "Consul General and attending officials. Their title, not a kendo grade.",
    fields: ["title"],
  },
];

const MEDIA_KINDS = [
  { value: "Photography", label: "Photography" },
  { value: "Video", label: "Video" },
] as const;

/**
 * An official's rank is stored as the printed string — "Kyoshi 7 Dan" — because
 * that is what goes in the program, and because a guest sensei's grade is
 * copied off an invitation rather than held in a member record. Reading it back
 * into the picker means matching that string against the canonical list; a
 * value from before this was a picker simply starts at "No rank".
 */
function rankFromLabel(detail: string | undefined): Rank | undefined {
  if (!detail) return undefined;
  const match = RANK_OPTIONS.find((o) => o.label.toLowerCase() === detail.trim().toLowerCase());
  return match ? rankFromOptionId(match.id) : undefined;
}

let seq = 0;

export function OfficialsEditor({ officials }: { officials: Official[] }) {
  const draft = useDraft<Official[]>(
    officials,
    (value) =>
      saveOfficialsAction(
        value.map((official) => {
          const spec = GROUPS.find((g) => g.value === official.group);
          const detail = official.detail?.trim();
          const firstName = official.firstName?.trim();
          const lastName = official.lastName?.trim();
          return {
            id: official.id,
            // Composed from the parts where the editor collects them, so every
            // reader — the program, the public page — keeps working off one
            // field and cannot disagree with the other two.
            name: spec?.splitName
              ? [firstName, lastName].filter(Boolean).join(" ")
              : official.name.trim(),
            ...(spec?.splitName && firstName ? { firstName } : {}),
            ...(spec?.splitName && lastName ? { lastName } : {}),
            // The fixed role wins on save, so a row that predates this rule —
            // or arrived from a copied year — is corrected rather than left
            // holding a value the form no longer shows.
            role: spec?.fixedRole ?? official.role.trim(),
            // Omitted, not blanked. Firestore rejects `undefined`, and the
            // `ignoreUndefinedProperties` setting is the net rather than the
            // plan.
            ...(detail ? { detail } : {}),
            ...(official.court ? { court: official.court } : {}),
            group: official.group,
            order: official.order,
          };
        })
      ),
    { successMessage: "Officials saved" }
  );

  const update = (id: string, patch: Partial<Official>) =>
    draft.set((list) => list.map((o) => (o.id === id ? { ...o, ...patch } : o)));

  const addTo = (spec: GroupSpec) =>
    draft.set((list) => [
      ...list,
      {
        // Ids are internal and never shown; a timestamped one is stable and
        // cannot collide with a name someone edits later.
        id: `o-${Date.now().toString(36)}-${(seq += 1)}`,
        year: "",
        name: "",
        role: spec.fixedRole ?? "",
        group: spec.value,
        order: Math.max(0, ...list.map((o) => o.order)) + 10,
      },
    ]);

  return (
    <div className="space-y-3">
      <Card>
        <CardHeader>
          <CardTitle>Officials and guest sensei</CardTitle>
          <CardDescription>
            Everyone named in the program who is not competing. The order within each group is
            the order they are printed.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {GROUPS.map((spec) => {
            const rows = draft.value
              .filter((o) => o.group === spec.value)
              .sort((a, b) => a.order - b.order);

            return (
              <section key={spec.value} className="space-y-2">
                <div>
                  <h3 className="text-sm font-medium">
                    {OFFICIAL_GROUP_LABEL[spec.value]}
                    {rows.length > 0 && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {rows.length}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-muted-foreground">{spec.hint}</p>
                </div>

                {rows.map((official) => (
                  <OfficialRow
                    key={official.id}
                    official={official}
                    spec={spec}
                    onChange={(patch) => update(official.id, patch)}
                    onRemove={() =>
                      draft.set((list) => list.filter((o) => o.id !== official.id))
                    }
                  />
                ))}

                <Button variant="outline" size="sm" onClick={() => addTo(spec)}>
                  <Plus className="size-3.5" />
                  Add to {OFFICIAL_GROUP_LABEL[spec.value].toLowerCase()}
                </Button>
              </section>
            );
          })}
        </CardContent>
      </Card>

      {/* Outside the Card: `Card` sets `overflow-hidden`, which stops sticky
          positioning working on anything inside it. */}
      <Problems problems={draft.problems} />
      <SaveBar draft={draft} label="Save officials" sticky />
    </div>
  );
}

function OfficialRow({
  official,
  spec,
  onChange,
  onRemove,
}: {
  official: Official;
  spec: GroupSpec;
  onChange: (patch: Partial<Official>) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
      {spec.splitName ? (
        <>
          <Input
            aria-label="First name"
            value={official.firstName ?? ""}
            placeholder="First name"
            onChange={(e) => onChange({ firstName: e.target.value })}
            className="h-8 min-w-36 flex-1"
          />
          <Input
            aria-label="Last name"
            value={official.lastName ?? ""}
            placeholder="Last name"
            onChange={(e) => onChange({ lastName: e.target.value })}
            className="h-8 min-w-36 flex-1"
          />
        </>
      ) : (
        <Input
          aria-label="Name"
          value={official.name}
          placeholder="Name"
          onChange={(e) => onChange({ name: e.target.value })}
          className="h-8 min-w-44 flex-[2]"
        />
      )}

      {spec.fields.map((field) => {
        switch (field) {
          case "role":
            return (
              <Input
                key={field}
                aria-label="Role"
                value={official.role}
                // Optional wherever it appears next to a dojo — a committee
                // member is identified by their club, not by holding an office.
                placeholder="Role — optional"
                onChange={(e) => onChange({ role: e.target.value })}
                className="h-8 min-w-40 flex-[2]"
              />
            );

          case "title":
            return (
              <Input
                key={field}
                aria-label="Title"
                value={official.role}
                placeholder="Title — Consul General of Japan"
                onChange={(e) => onChange({ role: e.target.value })}
                className="h-8 min-w-56 flex-[3]"
              />
            );

          case "rank":
            return (
              // The same list a competitor and a shinpan pick from, stored as
              // the printed string. `detail` is text because that is what goes
              // in the program; the picker is what stops it saying "Hanshi 3
              // Dan".
              <RankSelect
                key={field}
                value={rankFromLabel(official.detail)}
                onChange={(rank) => onChange({ detail: formatRank(rank) })}
                className="min-w-44 flex-[2]"
              />
            );

          case "dojo":
            return (
              <Input
                key={field}
                aria-label="Dojo"
                value={official.detail ?? ""}
                placeholder="Dojo"
                onChange={(e) => onChange({ detail: e.target.value || undefined })}
                className="h-8 min-w-36 flex-1"
              />
            );

          case "mediaKind":
            return (
              <Choice
                key={field}
                value={official.role || undefined}
                placeholder="Photo or video"
                options={[...MEDIA_KINDS]}
                onChange={(value) => onChange({ role: value })}
                className="w-40"
              />
            );

          case "court":
            return (
              <Choice
                key={field}
                value={official.court ?? ""}
                placeholder="No court"
                options={[
                  { value: "", label: "No court" },
                  ...COURT_IDS.map((c) => ({ value: c, label: `Court ${c}` })),
                ]}
                onChange={(value) =>
                  onChange({ court: value === "" ? undefined : (value as CourtId) })
                }
                className="w-32"
              />
            );
        }
      })}

      <Button
        variant="ghost"
        size="icon"
        aria-label={`Remove ${official.name || "official"}`}
        onClick={onRemove}
      >
        <Trash2 className="size-3.5 text-muted-foreground" />
      </Button>
    </div>
  );
}
