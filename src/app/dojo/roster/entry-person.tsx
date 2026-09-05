"use client";

import * as React from "react";
import { Check, ChevronDown, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CheckField, TextField } from "@/app/register/fields";
import {
  displayName,
  draftIsMinor,
  type ParticipantDraft,
  type PaperWaiverDraft,
} from "@/app/register/form-model";
import {
  ParticipantForm,
  type ParticipantFormConfig,
} from "@/app/register/participant-form";
import { cn } from "@/lib/utils";
import type { DojoEntryWaiver } from "@/types";

/**
 * One person in a dojo's batch.
 *
 * `ParticipantForm` in `mode="edit"` is the body, unchanged and unwrapped —
 * that mode drops the signature block and keeps the per-person meal picker,
 * which is exactly the shape a rep needs. Nothing about a person's answers
 * differs because a rep is the one typing them, so nothing here re-asks them.
 *
 * What this file adds is the one thing that *is* different: on an event that
 * collects paper waivers, the name as written on the signed form. On an
 * electronic event it adds nothing at all, and says why in one line rather than
 * leaving a rep to wonder where the waiver went.
 */
export function EntryPersonCard({
  draft,
  index,
  config,
  waiverMode,
  paper,
  open,
  missing,
  removable,
  onOpenChange,
  onChange,
  onPaperChange,
  onRemove,
}: {
  draft: ParticipantDraft;
  index: number;
  config: ParticipantFormConfig;
  waiverMode: DojoEntryWaiver;
  paper: PaperWaiverDraft;
  open: boolean;
  missing: string[];
  removable: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (next: ParticipantDraft) => void;
  onPaperChange: (next: PaperWaiverDraft) => void;
  onRemove: () => void;
}) {
  const openRef = React.useRef<HTMLDivElement | null>(null);
  const minor = draftIsMinor(config.ageOptions, draft);

  React.useEffect(() => {
    if (open) openRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [open]);

  return (
    <Card ref={open ? openRef : null} className={cn("scroll-mt-4", open && "ring-1 ring-primary/20")}>
      <CardContent className="p-0">
        <div className="flex items-center gap-2 p-4">
          <button
            type="button"
            onClick={() => onOpenChange(!open)}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
          >
            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform",
                open && "rotate-180"
              )}
            />
            <span className="min-w-0">
              <span className="block truncate font-medium">{displayName(draft, index)}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {missing.length === 0 ? (
                  <span className="inline-flex items-center gap-1 text-primary">
                    <Check className="size-3" /> Ready
                  </span>
                ) : (
                  `${missing.length} thing${missing.length === 1 ? "" : "s"} still needed`
                )}
              </span>
            </span>
          </button>

          {removable && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${displayName(draft, index)}`}
              onClick={onRemove}
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>

        {open && (
          <div className="space-y-6 border-t p-4 sm:p-6">
            <ParticipantForm draft={draft} config={config} onChange={onChange} mode="edit" />

            {waiverMode === "paper" ? (
              <section className="space-y-4 rounded-lg border p-4">
                <header>
                  <h4 className="text-sm font-medium">Their signed waiver</h4>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {minor
                      ? "Under 18, so the form has to be signed by a parent or guardian. Type both names as they are written on it."
                      : "Type the name as it is written on the signed form."}
                  </p>
                </header>

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Name as signed"
                    required
                    value={paper.signedName}
                    onChange={(signedName) => onPaperChange({ ...paper, signedName })}
                  />
                  {minor && (
                    <TextField
                      label="Parent or guardian's name (the signer)"
                      required
                      value={paper.guardianName}
                      onChange={(guardianName) => onPaperChange({ ...paper, guardianName })}
                    />
                  )}
                </div>

                {/*
                  An explicit confirmation rather than an inference from the
                  name being filled in. `paperWaiverSchema.collected` is a
                  `literal(true)` precisely so that there is no path through
                  this that stores a registration with no waiver behind it —
                  and what the rep is confirming is that the paper exists and
                  is coming, which is a different claim from having typed a
                  name into a box.
                */}
                <CheckField
                  checked={paper.collected}
                  onChange={(collected) => onPaperChange({ ...paper, collected })}
                  label="I have their signed waiver"
                  detail="The signed forms go to the organizers. This record is the index to them, not a substitute."
                />
              </section>
            ) : (
              <p className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                No signature is collected here.{" "}
                {minor
                  ? "Their parent or guardian will be emailed a link to read and sign the waiver."
                  : "They will be emailed a link to read and sign the waiver themselves."}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
