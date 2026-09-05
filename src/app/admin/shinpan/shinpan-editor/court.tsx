"use client";

/**
 * One court's panel of shinpan, and one person in it.
 *
 * Split out of `shinpan-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import { Star } from "lucide-react";
import { courtClass } from "@/lib/courts";
import { tightRankLabel } from "@/lib/ranks";
import { courtBalance, courtFit, shinpanName, type CompetingCourts, type CourtFit } from "@/lib/shinpan";
import { cn } from "@/lib/utils";
import { RANK_VALUE, type CourtId, type Shinpan } from "@/types";

export function CourtColumn({
  court,
  balance,
  people,
  picked,
  highlight,
  afternoon,
  morning,
  onPick,
  onMoveHere,
  onUpdate,
  onToggleShunin,
}: {
  court: CourtId;
  balance?: ReturnType<typeof courtBalance>["courts"][number];
  people: Shinpan[];
  picked: string[];
  highlight: (s: Shinpan) => boolean;
  afternoon: CompetingCourts;
  morning: CompetingCourts;
  onPick: (id: string) => void;
  onMoveHere: () => void;
  onUpdate: (id: string, patch: Partial<Shinpan>) => void;
  onToggleShunin: (id: string) => void;
}) {
  const short = (balance?.short ?? 0) > 0;
  const shunin = people.find((s) => s.role === "shinpan-shunin" || s.role === "shinpan-cho");

  return (
    <section className={cn("rounded-lg border", short && "border-warn/50")}>
      <button
        type="button"
        onClick={onMoveHere}
        disabled={!picked.length}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-t-lg px-3 py-2 text-left",
          picked.length > 0 && "hover:bg-accent"
        )}
      >
        <span className="flex items-baseline gap-2">
          <span className={cn("rounded px-2 py-0.5 text-sm font-semibold", courtClass(court))}>
            {court}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {people.length}
            {short && <span className="text-warn"> · {balance?.short} short</span>}
          </span>
        </span>
        {picked.length > 0 && (
          <span className="text-xs text-muted-foreground">
            move {picked.length === 1 ? "here" : picked.length + " here"}
          </span>
        )}
      </button>

      {/*
        Who runs this court, said in words. The star on a row is the control;
        this is the answer, and without it "which one is the shunin" means
        reading twelve rows looking for a filled star.
      */}
      <p className="border-t px-3 py-1 text-xs">
        {shunin ? (
          <span className="text-muted-foreground">
            Shunin: <span className="font-medium text-foreground">{shinpanName(shunin)}</span>
          </span>
        ) : people.length > 0 ? (
          <span className="text-warn">No shunin — star somebody to put them in charge</span>
        ) : (
          <span className="text-muted-foreground">No shunin</span>
        )}
      </p>

      <div className="divide-y border-t">
        {people.length === 0 ? (
          <p className="px-3 py-4 text-center text-xs text-muted-foreground">Nobody yet.</p>
        ) : (
          people.map((s) => (
            <PersonRow
              key={s.id}
              person={s}
              picked={picked.includes(s.id)}
              dimmed={!highlight(s)}
              afternoon={afternoon[s.id] ?? []}
              competing={morning[s.id] ?? []}
              fit={courtFit(s, morning)}
              onPick={() => onPick(s.id)}
              onUpdate={(patch) => onUpdate(s.id, patch)}
              onToggleShunin={() => onToggleShunin(s.id)}
            />
          ))
        )}
      </div>
    </section>
  );
}

/**
 * One line: first name, last name, rank — the program's own three columns.
 *
 * Nothing here is editable text. Identity comes from the registration; what an
 * organizer changes on this screen is which court somebody is on and who runs
 * it, and both are a click.
 */
export function PersonRow({
  person,
  picked,
  dimmed,
  afternoon,
  competing,
  fit,
  onPick,
  onUpdate,
  onToggleShunin,
}: {
  person: Shinpan;
  picked: boolean;
  dimmed: boolean;
  afternoon: CourtId[];
  /** Courts they fight their own individual division on. */
  competing: CourtId[];
  fit: CourtFit;
  onPick: () => void;
  onUpdate: (patch: Partial<Shinpan>) => void;
  onToggleShunin?: () => void;
}) {
  const shunin = person.role === "shinpan-shunin" || person.role === "shinpan-cho";
  const senior = (RANK_VALUE[person.rank.grade] ?? 0) >= 6;

  return (
    <div
      className={cn(
        "flex items-center gap-1.5 px-2 py-1 text-sm",
        picked && "bg-primary/10",
        dimmed && "opacity-35"
      )}
    >
      <button
        type="button"
        onClick={onPick}
        className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left"
        title={
          afternoon.length
            ? `Afternoon: court ${afternoon.join("/")} with their team`
            : "Afternoon: not in a team, stays here"
        }
      >
        {/*
          The surname gets the room. Four courts side by side is four narrow
          columns, and a row that truncates evenly turns "Briar Ravenscroft"
          into "Bria… Ravensc…" — losing the half that identifies them. The
          given name shrinks first and to nothing; the surname only truncates
          when it alone is too long.
        */}
        <span className="min-w-0 shrink truncate text-muted-foreground">{person.firstName}</span>
        <span className="min-w-0 shrink-0 grow basis-1/2 truncate font-medium">
          {person.lastName}
        </span>
        <span
          className={cn(
            "shrink-0 text-xs tabular-nums",
            senior ? "font-medium text-foreground" : "text-muted-foreground"
          )}
        >
          {tightRankLabel(person.rank)}
        </span>

        {/*
          Where they are fighting, when it is not where they are standing.
          Loud for "away" and quiet for the rest: the organizer asked to see
          the people refereeing a court they do not compete on, and a badge on
          all seventy-eight would be a badge on nobody. Somebody not competing
          at all gets nothing — there is no court for them to be away from.
        */}
        {competing.length > 0 && fit !== "own" && (
          <span
            className={cn(
              "shrink-0 rounded px-1 text-[0.65rem] tabular-nums",
              fit === "away"
                ? "bg-warn/15 font-medium text-warn"
                : "bg-muted font-medium text-muted-foreground"
            )}
            title={
              fit === "away"
                ? `Fights on court ${competing.join("/")} — this is not that court`
                : `Fights on court ${competing.join("/")}`
            }
          >
            fights {competing.join("/")}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onToggleShunin?.()}
        aria-label={shunin ? `${shinpanName(person)} is shunin` : `Make ${shinpanName(person)} shunin`}
        title={
          shunin
            ? `${shinpanName(person)} runs this court — click to unset`
            : `Make ${shinpanName(person)} the shunin for this court`
        }
        className="shrink-0 rounded p-0.5 hover:bg-accent"
      >
        <Star
          className={cn(
            "size-3.5",
            shunin ? "fill-highlight text-highlight" : "text-muted-foreground/40"
          )}
        />
      </button>

      <button
        type="button"
        onClick={() => onUpdate({ excluded: true, court: undefined })}
        aria-label={`${shinpanName(person)} is not refereeing`}
        title="Not refereeing"
        className="shrink-0 rounded px-1 text-xs text-muted-foreground/50 hover:bg-accent hover:text-foreground"
      >
        ×
      </button>
    </div>
  );
}
