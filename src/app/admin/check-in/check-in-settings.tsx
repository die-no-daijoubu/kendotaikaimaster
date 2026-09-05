"use client";

import * as React from "react";
import { Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DOOR_PASS_DEFAULT_HOURS, DOOR_PASS_MAX_HOURS } from "@/lib/door-token";
import type { Checkpoint } from "@/lib/check-in";
import { cn } from "@/lib/utils";
import type { CheckInHandout, CheckInMode } from "@/types";

import { issueDoorPassAction, revokeDoorPassAction, saveCheckInConfigAction } from "./actions";

/**
 * What the doors are, and who may work one.
 *
 * Two things live here and they are genuinely separate acts, which is why they
 * are two cards and not one form: **the shape of the day** — which doors run,
 * one at a time or by dojo, and what is handed out at each — and **the passes**,
 * which are credentials and are issued one at a time.
 *
 * The mode buttons are plain `<button>`s rather than a `Select`, and that is
 * not a style choice: Base UI's `Select` does not respond to synthetic clicks,
 * so a screen built out of them cannot be driven in a browser by anything but
 * a human. This one gets driven.
 */

export interface PassRow {
  id: string;
  label: string;
  checkpointIds: string[];
  expiresAt: string;
  issuedBy: string;
  revokedAt?: string;
}

interface ConfigDraft {
  handouts: CheckInHandout[];
  checkpoints: { id: string; mode: CheckInMode; enabled: boolean; handoutIds: string[] }[];
}

/** `"handout-3"` from whatever is already taken. Ids are ours; labels are theirs. */
function nextHandoutId(existing: CheckInHandout[]): string {
  for (let n = existing.length + 1; ; n += 1) {
    const id = `handout-${n}`;
    if (!existing.some((h) => h.id === id)) return id;
  }
}

export function CheckInSettings({
  checkpoints,
  handouts,
  passes,
}: {
  checkpoints: Checkpoint[];
  handouts: CheckInHandout[];
  passes: PassRow[];
}) {
  /**
   * Every derived checkpoint is written out, including the ones sitting on
   * their default. Storing only the overrides would mean a default changing in
   * a later version silently moved a door somebody had already looked at and
   * agreed with.
   */
  const draft = useDraft<ConfigDraft>(
    {
      handouts,
      checkpoints: checkpoints.map((c) => ({
        id: c.id,
        mode: c.mode,
        enabled: c.enabled,
        handoutIds: c.handoutIds,
      })),
    },
    async (value) => saveCheckInConfigAction(value),
    { successMessage: "Check-in settings saved" }
  );

  const setCheckpoint = (
    id: string,
    patch: Partial<ConfigDraft["checkpoints"][number]>
  ) =>
    draft.set((current) => ({
      ...current,
      checkpoints: current.checkpoints.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>What is handed out</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Anything listed here can be switched on for a door below, ticked off against a
            person, and counted per club.
          </p>
          {draft.value.handouts.map((handout, index) => (
            <div key={handout.id} className="flex items-center gap-2">
              <Input
                value={handout.label}
                placeholder="Tenugui"
                onChange={(event) =>
                  draft.set((current) => ({
                    ...current,
                    handouts: current.handouts.map((h, i) =>
                      i === index ? { ...h, label: event.target.value } : h
                    ),
                  }))
                }
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${handout.label || "handout"}`}
                onClick={() =>
                  draft.set((current) => ({
                    ...current,
                    handouts: current.handouts.filter((_, i) => i !== index),
                    // Taken off every door too, or the save is refused for
                    // handing out something that no longer has a name.
                    checkpoints: current.checkpoints.map((c) => ({
                      ...c,
                      handoutIds: c.handoutIds.filter((id) => id !== handout.id),
                    })),
                  }))
                }
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              draft.set((current) => ({
                ...current,
                handouts: [
                  ...current.handouts,
                  {
                    id: nextHandoutId(current.handouts),
                    label: "",
                    order: (current.handouts.length + 1) * 10,
                  },
                ],
              }))
            }
          >
            <Plus className="size-4" /> Add a handout
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How each door runs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {checkpoints.map((checkpoint) => {
            const value = draft.value.checkpoints.find((c) => c.id === checkpoint.id);
            if (!value) return null;
            return (
              <div key={checkpoint.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{checkpoint.label}</p>
                    <p className="text-xs text-muted-foreground">{checkpoint.dayLabel}</p>
                  </div>
                  <Button
                    variant={value.enabled ? "ghost" : "outline"}
                    size="sm"
                    onClick={() => setCheckpoint(checkpoint.id, { enabled: !value.enabled })}
                  >
                    {value.enabled ? "Being run" : "Not run this year"}
                  </Button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(["individual", "dojo"] as CheckInMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setCheckpoint(checkpoint.id, { mode })}
                      className={cn(
                        "rounded-full border px-3 py-1 text-sm",
                        value.mode === mode
                          ? "border-primary bg-primary text-primary-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {mode === "dojo" ? "By dojo" : "One at a time"}
                    </button>
                  ))}
                </div>

                {draft.value.handouts.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {draft.value.handouts.map((handout) => {
                      const on = value.handoutIds.includes(handout.id);
                      return (
                        <button
                          key={handout.id}
                          type="button"
                          onClick={() =>
                            setCheckpoint(checkpoint.id, {
                              handoutIds: on
                                ? value.handoutIds.filter((id) => id !== handout.id)
                                : [...value.handoutIds, handout.id],
                            })
                          }
                          className={cn(
                            "rounded-full border px-3 py-1 text-xs",
                            on ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground"
                          )}
                        >
                          {handout.label || "Unnamed"}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          <Problems problems={draft.problems} />
          <SaveBar draft={draft} sticky />
        </CardContent>
      </Card>

      <DoorPasses checkpoints={checkpoints} passes={passes} />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Passes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A shift pass for somebody who is not an organizer.
 *
 * The link is shown **once**, on issue, and never again — only its hash is
 * stored, exactly as for a dojo's roster link. So the copy button matters, and
 * the screen says plainly that closing the box loses the link. Replacing a lost
 * pass is issuing a new one, which is also how a pass is revoked in a hurry.
 */
function DoorPasses({ checkpoints, passes }: { checkpoints: Checkpoint[]; passes: PassRow[] }) {
  const [label, setLabel] = React.useState("");
  const [hours, setHours] = React.useState(String(DOOR_PASS_DEFAULT_HOURS));
  const [selected, setSelected] = React.useState<string[]>([]);
  const [issuing, setIssuing] = React.useState(false);
  const [issued, setIssued] = React.useState<{ label: string; url: string } | null>(null);

  const open = checkpoints.filter((c) => c.enabled);
  const labelFor = new Map(checkpoints.map((c) => [c.id, c.label]));

  const issue = async () => {
    setIssuing(true);
    const result = await issueDoorPassAction({
      label: label.trim(),
      checkpointIds: selected,
      hours: Number.parseInt(hours, 10) || DOOR_PASS_DEFAULT_HOURS,
    });
    setIssuing(false);
    if (!result.ok) {
      toast.error(result.problems.join(" "));
      return;
    }
    setIssued({ label: result.pass.label, url: result.url });
    setLabel("");
    setSelected([]);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Door passes</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          A pass opens the doors you name, on a phone, with no account and no password — the same
          idea as a dojo&apos;s roster link. Organizers do not need one; they already reach every
          door from here. Name it after the shift, because the name is what shows against every
          tick it makes.
        </p>

        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Name</span>
            <Input
              value={label}
              placeholder="Saturday front desk"
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">Hours (max {DOOR_PASS_MAX_HOURS})</span>
            <Input
              inputMode="numeric"
              value={hours}
              onChange={(event) => setHours(event.target.value)}
            />
          </label>
        </div>

        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            Which doors — none selected means every door, which is the right pass for whoever is
            running the desk and the wrong one for a lunch table.
          </p>
          <div className="flex flex-wrap gap-2">
            {open.map((checkpoint) => {
              const on = selected.includes(checkpoint.id);
              return (
                <button
                  key={checkpoint.id}
                  type="button"
                  onClick={() =>
                    setSelected((current) =>
                      on ? current.filter((id) => id !== checkpoint.id) : [...current, checkpoint.id]
                    )
                  }
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs",
                    on ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground"
                  )}
                >
                  {checkpoint.label}
                </button>
              );
            })}
          </div>
        </div>

        <Button onClick={issue} disabled={issuing || !label.trim()}>
          {issuing && <Loader2 className="size-4 animate-spin" />}
          Issue a pass
        </Button>

        {issued && (
          <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <p className="text-sm font-medium">{issued.label}</p>
            <p className="text-xs text-muted-foreground">
              This link is shown once. Only its fingerprint is stored, so it cannot be shown again
              — copy it now, and issue a replacement if it is lost.
            </p>
            <div className="flex gap-2">
              <Input readOnly value={issued.url} className="font-mono text-xs" />
              <Button
                variant="outline"
                size="icon"
                aria-label="Copy the link"
                onClick={() => {
                  void navigator.clipboard.writeText(issued.url);
                  toast.success("Link copied");
                }}
              >
                <Copy className="size-4" />
              </Button>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setIssued(null)}>
              Done
            </Button>
          </div>
        )}

        {passes.length > 0 && (
          <ul className="space-y-2 pt-2">
            {passes.map((pass) => {
              const dead = Boolean(pass.revokedAt) || new Date(pass.expiresAt) <= new Date();
              return (
                <li
                  key={pass.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-medium">
                      {pass.label}
                      {dead && (
                        <Badge variant="secondary" className="text-[10px]">
                          {pass.revokedAt ? "Revoked" : "Expired"}
                        </Badge>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {pass.checkpointIds.length
                        ? pass.checkpointIds.map((id) => labelFor.get(id) ?? id).join(", ")
                        : "Every door"}{" "}
                      · until {new Date(pass.expiresAt).toLocaleString()} · {pass.issuedBy}
                    </p>
                  </div>
                  {!dead && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        const result = await revokeDoorPassAction({ passId: pass.id });
                        if (result.ok) toast.success(`${pass.label} revoked`);
                        else toast.error(result.problems.join(" "));
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
