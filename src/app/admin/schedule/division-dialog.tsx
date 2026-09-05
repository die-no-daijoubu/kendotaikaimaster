"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";

import { Choice } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { poolCountFor } from "@/lib/brackets";
import { formatShiai } from "@/lib/divisions";
import { expectedMatchMinutes, type PaceInput } from "@/lib/match-time";
import { formatDuration } from "@/lib/schedule";
import {
  alternativeFormat,
  estimatedMatches,
  FORMAT_THRESHOLDS_LONG,
  FORMAT_THRESHOLDS_SHORT,
  matchesPerCourt,
  proposeFormat,
  type FormatProposal,
} from "@/lib/schedule-plan";
import type { BracketFormat, CourtId, ShiaiRules } from "@/types";
import type { ScheduleDivision } from "./schedule-editor";
import { saveDivisionRulesAction } from "./actions";

/**
 * A division, from the grid: the arithmetic behind its card, and the two things
 * that change it.
 *
 * **It shows the working.** A card that says "1h 48m" and nothing else is a
 * number to be argued with; the same number with "22 entered, 21 matches, 11
 * on this court, 4.8 minutes each" behind it is a number to be checked. Every
 * one of those figures is the same call the projection makes, not a second
 * implementation for display.
 */

const KNOCKOUT_OPTIONS = [
  { value: "none", label: "None — the table decides" },
  { value: "final", label: "A final" },
  { value: "semis-and-final", label: "Semifinals and a final" },
] as const;

export function DivisionDialog({
  division,
  schedule,
  courts,
  onClose,
}: {
  division: ScheduleDivision;
  schedule: PaceInput;
  courts: CourtId[];
  onClose: () => void;
}) {
  const [format, setFormat] = React.useState<BracketFormat | undefined>(division.format);
  const [shiai, setShiai] = React.useState<ShiaiRules | undefined>(division.shiai);
  const [saving, setSaving] = React.useState(false);

  const on = Math.max(1, division.courts.length);
  /**
   * Up to three, and never the same one twice.
   *
   * The first is what the long thresholds do at this size. The second is the
   * shorter-day answer, and only appears where it actually differs — offering
   * "or do exactly the same thing" is noise. The third is the seeded draw, for
   * the small-field case it exists for.
   */
  const proposals = React.useMemo(() => {
    const primary = proposeFormat(
      { kind: "individual", format },
      division.entrants,
      courts.length,
      FORMAT_THRESHOLDS_LONG
    );
    const shorter = proposeFormat(
      { kind: "individual", format },
      division.entrants,
      courts.length,
      FORMAT_THRESHOLDS_SHORT
    );
    const seeded = alternativeFormat({ kind: "individual", format }, division.entrants);

    const out: FormatProposal[] = [];
    for (const candidate of [primary, shorter, seeded]) {
      if (!candidate) continue;
      if (out.some((p) => p.format.type === candidate.format.type && sameShape(p.format, candidate.format))) {
        continue;
      }
      out.push(candidate);
    }
    return out;
  }, [format, division.entrants, courts.length]);

  const rule = shiai ?? undefined;
  const perMatch = expectedMatchMinutes(rule, schedule);
  const total = estimatedMatches({ format }, division.entrants);
  const perCourt = matchesPerCourt({ format }, division.entrants, on);

  const dirty =
    JSON.stringify(format) !== JSON.stringify(division.format) ||
    JSON.stringify(shiai) !== JSON.stringify(division.shiai);

  async function save(next?: { format?: BracketFormat; shiai?: ShiaiRules }) {
    setSaving(true);
    try {
      const result = await saveDivisionRulesAction(division.id, {
        ...(next?.format ?? format ? { format: next?.format ?? format } : {}),
        ...(next?.shiai ?? shiai ? { shiai: next?.shiai ?? shiai } : {}),
      });
      if (!result.ok) toast.error(result.problems[0] ?? "That could not be saved");
      else {
        toast.success(`${division.name} updated`);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  }

  const apply = (p: FormatProposal) => {
    // The courts stay whatever the grid says; a proposal is about the *shape*,
    // and the grid is the only thing that decides where a division runs.
    setFormat(p.format);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{division.name}</DialogTitle>
          <DialogDescription>
            {division.entrants} entered ·{" "}
            {division.courts.length
              ? `court ${division.courts.join(", ")}`
              : "not on the grid yet"}
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <p className="font-medium">Where the time comes from</p>
          <dl className="space-y-1 text-xs">
            <Row label="Matches in the division" value={`${total}`} note={explainMatches(format, division.entrants)} />
            <Row
              label={`On each of its ${on} court${on === 1 ? "" : "s"}`}
              value={`${perCourt}`}
              note={on === 1 ? "all of them" : "the rest are the rounds where the halves meet"}
            />
            <Row
              label="Minutes a match"
              value={perMatch.toFixed(1)}
              note={`${rule?.minutes ?? 3}′ bout · +${schedule.turnaroundMinutes}′ for the bowing, the mat change and the bouts that end early`}
            />
            <Row
              label="This court's share"
              value={formatDuration(perCourt * perMatch)}
              note={`${perCourt} × ${perMatch.toFixed(1)} minutes`}
            />
          </dl>
        </section>

        {proposals.length > 0 && (
          <section className="space-y-2">
            <p className="text-sm font-medium">Proposed shape</p>
            {proposals.map((p) => (
              <div key={p.because} className="flex items-start gap-2 rounded-lg border p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{describeFormat(p.format)}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{p.because}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => apply(p)}>
                  <Wand2 className="size-3.5" />
                  Use
                </Button>
              </div>
            ))}
          </section>
        )}

        <section className="space-y-3">
          <p className="text-sm font-medium">Quick edit</p>

          <div className="grid gap-3 sm:grid-cols-2">
            <Choice
              label="Bracket shape"
              value={format?.type ?? "none"}
              options={[
                { value: "none", label: "Not set" },
                { value: "single-elim", label: "Single elimination" },
                { value: "round-robin", label: "Round robin (matrix)" },
                { value: "seeded", label: "Seeding, then knockout" },
                { value: "seeded-pools", label: "Small pools, then a knockout" },
                { value: "double-elim", label: "Double elimination" },
              ]}
              onChange={(type) =>
                setFormat(type === "none" ? undefined : reshape(format, type as BracketFormat["type"]))
              }
            />
            {format?.type === "round-robin" && (
              <Choice
                label="Knockout after the table"
                value={format.knockout}
                options={[...KNOCKOUT_OPTIONS]}
                onChange={(knockout) =>
                  setFormat({ ...format, knockout: knockout as typeof format.knockout })
                }
              />
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Bout minutes</span>
              <Input
                type="number"
                value={String(shiai?.minutes ?? 3)}
                onChange={(e) =>
                  setShiai({
                    minutes: Number(e.target.value) || 0,
                    encho: shiai?.encho ?? false,
                    hantei: shiai?.hantei ?? false,
                    ...(shiai?.semifinal ? { semifinal: shiai.semifinal } : {}),
                    ...(shiai?.final ? { final: shiai.final } : {}),
                  })
                }
                className="h-8"
              />
            </label>
            <Toggle
              label="Encho"
              checked={Boolean(shiai?.encho)}
              onChange={(on) =>
                setShiai({
                  minutes: shiai?.minutes ?? 3,
                  encho: on ? {} : false,
                  hantei: shiai?.hantei ?? false,
                  ...(shiai?.semifinal ? { semifinal: shiai.semifinal } : {}),
                  ...(shiai?.final ? { final: shiai.final } : {}),
                })
              }
            />
            <Toggle
              label="Hantei"
              checked={Boolean(shiai?.hantei)}
              onChange={(on) =>
                setShiai({
                  minutes: shiai?.minutes ?? 3,
                  encho: shiai?.encho ?? false,
                  hantei: on,
                  ...(shiai?.semifinal ? { semifinal: shiai.semifinal } : {}),
                  ...(shiai?.final ? { final: shiai.final } : {}),
                })
              }
            />
          </div>

          <p className="text-xs text-muted-foreground">
            {formatShiai(shiai)}
            {shiai?.semifinal || shiai?.final ? " · per-stage overrides are kept" : ""}
          </p>
        </section>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <Link
            href={`/admin/divisions`}
            className="mr-auto text-xs text-muted-foreground underline underline-offset-2"
          >
            Everything else about this division
          </Link>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Close
          </Button>
          <Button size="sm" onClick={() => save()} disabled={!dirty || saving}>
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
      {note && <dd className="w-full text-muted-foreground">{note}</dd>}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 self-end pb-1.5 text-xs">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Two proposals that would produce the same bracket, so only one is shown. */
function sameShape(a: BracketFormat, b: BracketFormat): boolean {
  if (a.type !== b.type) return false;
  if (a.type === "round-robin" && b.type === "round-robin") {
    return a.groups === b.groups && a.knockout === b.knockout;
  }
  if (a.type === "single-elim" && b.type === "single-elim") {
    return a.splits.length === b.splits.length;
  }
  return true;
}

/** The arithmetic in words, so the count is checkable rather than trusted. */
function explainMatches(format: BracketFormat | undefined, entrants: number): string {
  if (!format) return "no shape set — nothing to count";
  switch (format.type) {
    case "single-elim":
      return `a knockout of ${entrants} is ${entrants - 1}: every match sends one home${
        format.thirdPlace ? ", plus a play-off for third" : ""
      }`;
    case "round-robin":
      return `${format.groups} group${format.groups === 1 ? "" : "s"}, every pair inside one, plus ${
        format.knockout === "semis-and-final" ? "3 knockout matches" : format.knockout === "final" ? "a final" : "no knockout"
      }`;
    case "seeded":
      return `seeding matches, then ${format.seedCount} into a knockout`;
    case "seeded-pools": {
      const pools = poolCountFor(entrants, format.poolSize);
      return `${pools} pools of about ${format.poolSize}, every pair inside one, then a knockout of ${Math.min(
        pools * format.advancePerPool,
        entrants
      )}`;
    }
    case "double-elim": {
      const pairs = Math.floor(entrants / 2);
      return `${pairs} qualifying and ${pairs} crossing matches — everybody fights twice — then a knockout of ${
        pairs + (entrants % 2)
      }`;
    }
  }
}

function describeFormat(format: BracketFormat): string {
  switch (format.type) {
    case "single-elim":
      return format.splits.length > 1
        ? `Single elimination, split ${format.splits.length} ways`
        : "Single elimination";
    case "round-robin":
      return format.groups > 1
        ? `Round robin, ${format.groups} groups`
        : "Round robin (matrix)";
    case "seeded":
      return "Seeding matches, then a knockout";
    case "seeded-pools":
      return `Pools of ${format.poolSize}, then a knockout`;
    case "double-elim":
      return "Double elimination";
  }
}

/** Change shape while keeping everything the new shape shares with the old. */
function reshape(
  format: BracketFormat | undefined,
  type: BracketFormat["type"]
): BracketFormat {
  const finalStage = format?.finalStage ?? "inline";
  const court = format && format.type !== "single-elim" ? format.court : "A";
  switch (type) {
    case "single-elim":
      return {
        type,
        splits: format?.type === "single-elim" ? format.splits : [{ label: "A", court }],
        finalStage,
        thirdPlace: format?.type === "single-elim" ? format.thirdPlace : false,
      };
    case "round-robin":
      return {
        type,
        court,
        groups: format?.type === "round-robin" ? format.groups : 1,
        advancePerGroup: format?.type === "round-robin" ? format.advancePerGroup : 2,
        knockout: format?.type === "round-robin" ? format.knockout : "final",
        finalStage,
      };
    case "seeded":
      return {
        type,
        court,
        seedingMatches: "round-robin",
        seedCount: 4,
        finalStage,
      };
    case "seeded-pools":
      return {
        type,
        court,
        poolSize: format?.type === "seeded-pools" ? format.poolSize : 3,
        advancePerPool: format?.type === "seeded-pools" ? format.advancePerPool : 2,
        finalStage,
        thirdPlace: keptThirdPlace(format),
      };
    case "double-elim":
      return {
        type,
        court,
        finalStage,
        thirdPlace: keptThirdPlace(format),
      };
  }
}

/** Third place is fought or it is not; the shape it hangs off does not change that. */
function keptThirdPlace(format: BracketFormat | undefined): boolean {
  return format?.type === "single-elim" ||
    format?.type === "double-elim" ||
    format?.type === "seeded-pools"
    ? format.thirdPlace
    : false;
}
