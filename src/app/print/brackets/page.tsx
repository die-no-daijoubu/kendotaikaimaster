import * as React from "react";

import { BracketSheet, type SheetMatch } from "@/components/bracket-sheet";
import { getBrackets, getMatches } from "@/lib/brackets-admin";
import { getTournamentYear } from "@/lib/config";
import { codesFor, formatShiai } from "@/lib/divisions";
import { requireAdmin } from "@/lib/roles";
import { boutKeys } from "@/lib/scoring";
import { getAllDivisions } from "@/lib/tournament";
import type { Bracket, Division, Match } from "@/types";
import { PrintButton } from "../print-chrome";

export const metadata = { title: "Brackets — print" };
export const dynamic = "force-dynamic";

/**
 * One sheet per drawn division, in a printed program's layout.
 *
 * Round-robin divisions get the matrix — rows are players, the cell holds the
 * match number, and Total Wins / Total Points are the last two columns — with
 * the match order printed underneath. Single elimination gets the bracket
 * **drawn**: names down the left, lines joining them, exactly as the program has
 * always printed it. It used to print a flat numbered list of pairings, which is
 * a shape no competitor can read themselves out of — finding who you meet in
 * round two meant working out who wins the match above yours, from a list.
 *
 * Both are printed **blank**, because that is the point: these go to the court
 * tables to be filled in by hand.
 *
 * The drawing is `BracketSheet` and the matrix is `RoundRobinMatrix`, both
 * shared with `/admin/brackets` — the same rule `ScoreSheet` follows, and for
 * the same reason. The paper and the screen have to agree about who meets whom.
 */
export default async function PrintBracketsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [divisions, brackets, matches] = await Promise.all([
    getAllDivisions(year),
    getBrackets(year),
    getMatches(year),
  ]);

  const divisionById = new Map(divisions.map((d) => [d.id, d]));
  const sheets = brackets
    .map((bracket) => ({
      bracket,
      division: divisionById.get(bracket.divisionId),
      matches: matches.filter((m) => m.divisionId === bracket.divisionId),
    }))
    .filter(
      (sheet): sheet is { bracket: Bracket; division: Division; matches: Match[] } =>
        Boolean(sheet.division) && sheet.matches.length > 0
    )
    .sort((a, b) => a.division.order - b.division.order);

  return (
    <main className="mx-auto w-fit p-6">
      <div className="no-print mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {sheets.length} drawn division{sheets.length === 1 ? "" : "s"}, packed onto as few
          pages as they fit — a team division&rsquo;s score tables take their own
        </p>
        <PrintButton label="Print brackets" />
      </div>

      {sheets.length === 0 ? (
        <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
          No brackets have been drawn yet.
        </p>
      ) : (
        <div className="space-y-6">
          {sheets.map(({ bracket, division, matches: divisionMatches }) => (
            <DivisionSheet
              key={bracket.id}
              bracket={bracket}
              division={division}
              matches={divisionMatches}
            />
          ))}
        </div>
      )}
    </main>
  );
}

/** One division's page: the draw, then the blank score table it is filled in on. */
function DivisionSheet({
  bracket,
  division,
  matches,
}: {
  bracket: Bracket;
  division: Division;
  matches: Match[];
}) {
  const positions = boutKeys(division);
  const courts = [...new Set(matches.map((m) => m.court))].join(", ");

  // Derived, never stored: a regenerated draw must not leave a stale code. The
  // screen derives them the same way, so both sheets number a match alike.
  const codes = codesFor(division, matches);
  const seeded = division.format?.type === "seeded";
  /**
   * A seeding stage is a list of matches, not a draw and not a matrix.
   *
   * `15.png` prints them as a numbered table — Match #, RED, two score boxes,
   * WHITE — and then a Seeding Results table underneath, because what those
   * matches produce is a table rather than a winner. The matrix the screen
   * draws for them shows five pairings of a possible ten, which is honest on
   * screen and wrong on paper: nobody fills in a matrix at a court table.
   */
  const seedingMatches = seeded ? matches.filter((m) => m.stage === "seeding") : [];
  const drawnMatches = seeded ? matches.filter((m) => m.stage !== "seeding") : matches;
  const sheetMatches: SheetMatch[] = drawnMatches.map((m) => ({
    id: m.id,
    sequence: m.sequence,
    code: codes.get(m.id) ?? String(m.sequence),
    stage: m.stage,
    court: m.court,
    redLabel: m.red.label,
    whiteLabel: m.white.label,
    ...(m.red.sourceRef ? { redSourceRef: m.red.sourceRef } : {}),
    ...(m.white.sourceRef ? { whiteSourceRef: m.white.sourceRef } : {}),
    ...(m.splitLabel ? { splitLabel: m.splitLabel } : {}),
  }));

  return (
    <>
      <div className="print-sheet print-flow mb-6 w-[8.5in] rounded-lg border bg-white p-[0.5in] text-black shadow-sm">
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-lg font-bold">{division.name}</h1>
        <span className="text-2xl font-bold">{courts}</span>
      </div>
      <p className="mb-4 text-center text-sm">({formatShiai(division.shiai)})</p>

      <div className="mb-5">
        <BracketSheet
          divisionId={division.id}
          matches={sheetMatches}
          entrants={bracket.entrants}
          print
          {...(bracket.groups?.length && !seeded ? { groups: bracket.groups } : {})}
        />
      </div>

      {/*
        Single elimination is scored on the tree itself. A team
        match still needs its own table regardless of format, because a
        SENPO/CHUKEN/TAISHO result is not something a tree junction or a
        round-robin matrix cell has room for; a seeded division's table is its
        seeding stage, which the matrix inside BracketSheet does not cover
        either. Individual round-robin and individual single-elim are the two
        cases that already have everything they need above.
      */}
      {seeded && (
        <>
          <ScoreTable matches={seedingMatches} positions={positions} isTeam={false} />
          <SeedingResults entrants={bracket.entrants} />
        </>
      )}

      {division.specialRules.some((r) => r.kind === "short-team-handicap") && (
        <p className="mt-3 text-xs">
          <span className="font-bold">Table scoring note:</span> an undersized team may field one
          player twice, handicapped{" "}
          {division.specialRules.find((r) => r.kind === "short-team-handicap")?.penalty} points.
          Shinpan call as a regular match; the handicap is applied at the table.
        </p>
      )}
      </div>

      {/*
        A team division's score tables, one page per court.

        They were under the bracket, which put a court's blank Senpo/Chuken/
        Taisho tables on the same sheet as three other courts' draws — so the
        person filling them in carried the whole division's paperwork to write
        on a fifth of it. A court table is given their court's page and nothing
        else. The bracket page stays whole and stays first.
      */}
      {division.kind === "team" &&
        courtPages(matches).map(([court, its]) => (
          <div
            key={court}
            className="print-sheet print-page-before mb-6 w-[8.5in] rounded-lg border bg-white p-[0.5in] text-black shadow-sm"
          >
            <div className="mb-4 flex items-baseline justify-between">
              <h1 className="text-lg font-bold">
                {division.name} <span className="font-normal">— score sheet</span>
              </h1>
              <span className="text-2xl font-bold">{court}</span>
            </div>
            <ScoreTable matches={its} positions={positions} isTeam />
          </div>
        ))}
    </>
  );
}

/** A division's matches grouped by the court they are drawn on, in order. */
function courtPages(matches: Match[]): [string, Match[]][] {
  const byCourt = new Map<string, Match[]>();
  for (const match of matches) {
    byCourt.set(match.court, [...(byCourt.get(match.court) ?? []), match]);
  }
  return [...byCourt.entries()]
    .map(([court, its]) => [court, [...its].sort((a, b) => a.sequence - b.sequence)] as [string, Match[]])
    .sort((a, b) => a[0].localeCompare(b[0]));
}

/**
 * The Seeding Results table — names down the left, two blank columns.
 *
 * What a seeding stage produces: not a winner but an order, worked out at the
 * table from wins and then points. `15.png` prints exactly this under its
 * five matches, and the knockout above it reads "Seed 1" through "Seed 4"
 * because this is where those come from.
 */
function SeedingResults({ entrants }: { entrants: Bracket["entrants"] }) {
  return (
    <table className="print-keep mt-4 w-full border-collapse border border-black text-xs">
      <thead>
        <tr>
          <th className="border border-black px-1 py-0.5 text-left text-[10px] font-bold italic">
            Seeding Results
          </th>
          <th className="border border-black px-1 py-0.5 text-center text-[10px] font-bold">
            Total Wins
          </th>
          <th className="border border-black px-1 py-0.5 text-center text-[10px] font-bold">
            Total Points
          </th>
        </tr>
      </thead>
      <tbody>
        {entrants.map((entrant) => (
          <tr key={entrant.id}>
            <td className="border border-black px-1 py-1">
              {entrant.label}
              {entrant.dojoAbbrev && (
                <span className="ml-2 text-[10px]">{entrant.dojoAbbrev}</span>
              )}
            </td>
            <td className="border border-black px-1 py-1" />
            <td className="border border-black px-1 py-1" />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ScoreTable({
  matches,
  positions,
  isTeam,
}: {
  matches: Match[];
  positions: string[];
  isTeam: boolean;
}) {
  const columns = isTeam ? positions : ["Score"];

  return (
    <table className="print-keep w-full border-collapse border border-black text-xs">
      <thead>
        <tr>
          <th className="border border-black px-1 py-0.5" />
          <th className="border border-black px-1 py-0.5" />
          {columns.map((column) => (
            <th key={column} className="border border-black px-1 py-0.5 text-center font-normal">
              {column.toUpperCase()}
            </th>
          ))}
          <th className="border-l-2 border-black border-y border-r px-1 py-0.5 text-center text-[10px] font-bold">
            Total Wins
          </th>
          <th className="border border-black px-1 py-0.5 text-center text-[10px] font-bold">
            Total Points
          </th>
        </tr>
      </thead>
      <tbody>
        {matches.map((match) => (
          <React.Fragment key={match.id}>
            {(["red", "white"] as const).map((side, i) => (
              <tr key={side}>
                {i === 0 && (
                  <td
                    rowSpan={2}
                    className="border border-black px-1 py-1 text-center font-bold tabular-nums"
                  >
                    {match.stage === "final"
                      ? "Final"
                      : match.stage === "third-place"
                        ? "3rd"
                        : match.sequence}
                  </td>
                )}
                <td className="border border-black px-1 py-1 whitespace-nowrap">
                  {match[side].label}
                </td>
                {columns.map((column) => (
                  <td key={column} className="border border-black px-1 py-2" />
                ))}
                <td className="border-l-2 border-black border-y border-r px-1 py-2" />
                <td className="border border-black px-1 py-2" />
              </tr>
            ))}
          </React.Fragment>
        ))}
      </tbody>
    </table>
  );
}
