"use client";

/**
 * The editor: assigning shinpan to courts across the day.
 *
 * Split out of `shinpan-editor.tsx`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */

import * as React from "react";
import Link from "next/link";
import { ArrowLeftRight, Footprints, Search, UserPlus, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Problems, SaveBar, useDraft } from "@/components/admin/editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { autoAssignCourts, awayFromTheirCourt, courtBalance, shinpanName, sortShinpan, type CompetingCourts, type RankBand } from "@/lib/shinpan";
import { cn } from "@/lib/utils";
import { type CourtId, type Shinpan } from "@/types";
import { saveShinpanAction, saveShinpanMinRankValueAction } from "../actions";
import { Balance } from "./balance";
import { Bands, Bench } from "./bench";
import { CourtColumn } from "./court";

/**
 * The shinpan board — one column per court, laid out the way the program prints
 * it, because that is the shape an organizer can actually review.
 *
 * **Dojo conflicts are not shown.** At most events a shinpan judging their own club
 * is normal and expected; the tournament is not big enough for anything else.
 * The check still exists in `lib/shinpan.ts` for tournaments where it matters,
 * and a permanent warning about something nobody intends to fix is a warning
 * everybody learns to scroll past.
 *
 * What is worth seeing is **balance**: whether one court has twelve referees and
 * four 7 Dans while another has eight and nothing above 4 Dan. That is invisible
 * in a list of seventy-eight names and obvious in four columns.
 */

export interface ShinpanEditorProps {
  shinpan: Shinpan[];
  courts: CourtId[];
  bands: RankBand[];
  /** Courts each referee competes on in the morning individuals. */
  morning: CompetingCourts;
  /** Courts their team plays on — where they referee in the afternoon. */
  afternoon: CompetingCourts;
  bar?: number;
}

export function ShinpanEditor({
  shinpan,
  courts,
  bands,
  morning,
  afternoon,
  bar,
}: ShinpanEditorProps) {
  const [search, setSearch] = React.useState("");
  /**
   * Everybody selected, in the order they were clicked.
   *
   * An array rather than a set because two of them mean something: a selection
   * of exactly two can be swapped, and "the first one clicked" is the one the
   * organizer thinks of as the person they are moving.
   */
  const [picked, setPicked] = React.useState<string[]>([]);
  /** Show only the people refereeing a court they do not compete on. */
  const [onlyAway, setOnlyAway] = React.useState(false);
  const [barValue, setBarValue] = React.useState(bar);
  const [savingBar, setSavingBar] = React.useState(false);

  async function chooseBar(value: number | null) {
    const previous = barValue;
    setBarValue(value ?? undefined);
    setSavingBar(true);
    try {
      const result = await saveShinpanMinRankValueAction(value);
      if (!result.ok) {
        setBarValue(previous);
        toast.error(result.problems[0] ?? "Could not save the rank bar");
      }
    } finally {
      setSavingBar(false);
    }
  }

  const draft = useDraft<Shinpan[]>(
    shinpan,
    async (value) =>
      saveShinpanAction(
        value.map((s, index) => ({
          id: s.id,
          ...(s.excluded ? { excluded: true } : {}),
          ...(s.court ? { court: s.court } : {}),
          role: s.role,
          availableDayIds: s.availableDayIds ?? [],
          order: (index + 1) * 10,
        }))
      ),
    { successMessage: "Shinpan saved" }
  );

  const update = (id: string, patch: Partial<Shinpan>) =>
    draft.set((current) => current.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const active = React.useMemo(() => draft.value.filter((s) => !s.excluded), [draft.value]);
  const balance = React.useMemo(() => courtBalance(draft.value, courts), [draft.value, courts]);
  const unplaced = active.filter((s) => !s.court).length;

  /** Everybody refereeing a court they are not competing on, by id. */
  const away = React.useMemo(
    () => new Set(awayFromTheirCourt(draft.value, morning).map((s) => s.id)),
    [draft.value, morning]
  );

  const needle = search.trim().toLowerCase();
  const matches = (s: Shinpan) =>
    (!needle || `${shinpanName(s)} ${s.dojoAffiliation ?? ""}`.toLowerCase().includes(needle)) &&
    (!onlyAway || away.has(s.id));

  /**
   * Click to select, click again to deselect; the court headers move everybody
   * selected, and two selected people can be swapped.
   *
   * It used to be that clicking a second person swapped the two immediately,
   * which made a swap one gesture and made moving four people onto a court
   * sixteen. The organizer asked for the second (2026-08-15), and one gesture
   * that accumulates beats a modifier key nobody can press on a phone at a
   * venue. **Swapping is still a first-class act** — it is the button that
   * lights up when the selection is exactly two — because the balance this
   * screen protects is zero-sum: pulling a 7 Dan onto the youth court without
   * sending anybody back is how a court that was fine becomes short.
   */
  function pick(id: string) {
    setPicked((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    );
  }

  /** Exchange the courts of exactly two selected people. */
  function swap() {
    if (picked.length !== 2) return;
    const [first, second] = picked;
    draft.set((current) => {
      const a = current.find((s) => s.id === first);
      const b = current.find((s) => s.id === second);
      if (!a || !b) return current;
      return current.map((s) =>
        s.id === a.id
          ? { ...s, ...(b.court ? { court: b.court } : { court: undefined }) }
          : s.id === b.id
            ? { ...s, ...(a.court ? { court: a.court } : { court: undefined }) }
            : s
      );
    });
    setPicked([]);
  }

  /** Everybody selected off the list, or back onto it. */
  function setExcluded(excluded: boolean) {
    if (!picked.length) return;
    const ids = new Set(picked);
    draft.set((current) =>
      current.map((s) =>
        ids.has(s.id)
          ? { ...s, ...(excluded ? { excluded: true, court: undefined } : { excluded: undefined }) }
          : s
      )
    );
    setPicked([]);
  }

  /**
   * One shunin per court.
   *
   * Setting a second would leave the court with two people in charge, which is
   * nobody in charge — and the title is printed in the program, so it has to be
   * one name. The previous holder drops back to shinpan rather than being
   * cleared off the court.
   *
   * Shinpan-cho is left alone: that is the whole tournament's head referee, not
   * a court's, and demoting them by starring somebody on their court would be
   * an odd way to lose that.
   */
  function toggleShunin(id: string) {
    draft.set((current) => {
      const person = current.find((s) => s.id === id);
      if (!person) return current;
      const on = person.role === "shinpan-shunin" || person.role === "shinpan-cho";

      return current.map((s) => {
        if (s.id === id) return { ...s, role: on ? "shinpan" : "shinpan-shunin" };
        if (on) return s;
        if (s.court !== person.court || s.role !== "shinpan-shunin") return s;
        return { ...s, role: "shinpan" };
      });
    });
  }

  function moveTo(court: CourtId | undefined) {
    if (!picked.length) return;
    const ids = new Set(picked);
    // Somebody who was not refereeing is refereeing again the moment they are
    // put on a court: leaving `excluded` set would drop them straight back off
    // the board and look like the move silently failed.
    draft.set((current) =>
      current.map((s) =>
        ids.has(s.id) ? { ...s, court, ...(court ? { excluded: undefined } : {}) } : s
      )
    );
    setPicked([]);
  }

  return (
    <div className="space-y-4">
      <Bands
        bands={bands}
        bar={barValue}
        courts={courts.length}
        saving={savingBar}
        onChoose={chooseBar}
      />

      <Balance report={balance} />

      {courts.length > 0 && active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
          <Wand2 className="size-4 shrink-0 text-muted-foreground" />
          <p className="mr-auto text-sm text-muted-foreground">
            First pass for the <strong>morning individuals</strong>: put each referee on a court
            they are already competing on. The afternoon looks after itself — whoever is in a team
            referees where their team plays.
            {unplaced > 0
              ? ` ${unplaced} ${unplaced === 1 ? "person has" : "people have"} no court yet.`
              : " Everybody already has one."}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={unplaced === 0}
            onClick={() => draft.set((current) => autoAssignCourts(current, courts, morning))}
          >
            Fill the gaps
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              draft.set((current) =>
                autoAssignCourts(current, courts, morning, { reassign: true })
              )
            }
          >
            Redo all
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a shinpan"
            className="h-8 pl-8"
          />
        </div>
        {/*
          The count of people refereeing a court they are not competing on, and
          the way to see only them. Quiet when it is nobody, like Balance — a
          number that is always on screen is a number nobody reads.
        */}
        {away.size > 0 && (
          <button
            type="button"
            onClick={() => setOnlyAway((on) => !on)}
            title="Refereeing a court they are not competing on in the morning"
            className={cn(
              "flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors",
              onlyAway
                ? "border-warn bg-warn/10 text-warn"
                : "border-input text-muted-foreground hover:bg-accent"
            )}
          >
            <Footprints className="size-3.5" />
            {away.size} away from their own court
            {onlyAway && <span className="underline underline-offset-2">showing only these</span>}
          </button>
        )}

        {picked.length > 0 ? (
          <span className="flex flex-wrap items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs">
            <strong className="tabular-nums">{picked.length}</strong> selected — click a court to
            move them
            {picked.length === 2 && (
              <button
                type="button"
                onClick={swap}
                className="flex items-center gap-1 rounded border border-input bg-background px-1.5 py-0.5 hover:bg-accent"
              >
                <ArrowLeftRight className="size-3" />
                swap the two
              </button>
            )}
            <button
              type="button"
              onClick={() => setExcluded(true)}
              className="rounded border border-input bg-background px-1.5 py-0.5 hover:bg-accent"
            >
              not refereeing
            </button>
            <button
              type="button"
              onClick={() => setExcluded(false)}
              className="rounded border border-input bg-background px-1.5 py-0.5 hover:bg-accent"
            >
              put back
            </button>
            <button
              type="button"
              onClick={() => setPicked([])}
              className="ml-1 underline underline-offset-2"
            >
              clear
            </button>
          </span>
        ) : (
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href="/admin/registrations" />}
          >
            <UserPlus className="size-3.5" />
            Add on Registrations
          </Button>
        )}
      </div>

      <Problems problems={draft.problems} />

      <div
        className={cn(
          "grid gap-3",
          courts.length <= 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-4"
        )}
      >
        {courts.map((court) => (
          <CourtColumn
            key={court}
            court={court}
            balance={balance.courts.find((b) => b.court === court)}
            people={sortShinpan(draft.value.filter((s) => s.court === court && !s.excluded))}
            picked={picked}
            highlight={matches}
            afternoon={afternoon}
            morning={morning}
            onPick={pick}
            onMoveHere={() => moveTo(court)}
            onUpdate={update}
            onToggleShunin={toggleShunin}
          />
        ))}
      </div>

      <Bench
        people={sortShinpan(draft.value.filter((s) => !s.court && !s.excluded))}
        off={sortShinpan(draft.value.filter((s) => s.excluded))}
        picked={picked}
        highlight={matches}
        morning={morning}
        onPick={pick}
        onMoveHere={() => moveTo(undefined)}
        onUpdate={update}
      />

      <SaveBar draft={draft} label="Save shinpan" sticky />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
