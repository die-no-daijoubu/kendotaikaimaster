/**
 * The draw, written back as sheets.
 *
 * Three sheets go into a copy of the organizer's file, beside the sheets they wrote:
 *
 * - **Draw** — every division as the printed sheet lists it: the lines top to
 *   bottom per split, then the numbered matches. Laid out by `bracketDiagram`,
 *   the same geometry the organizer app prints, so a competitor who drew a
 *   bye is one name in the left-hand column like everybody else.
 * - **Matches** — every match in the tournament, by court and in calling
 *   order, with a Winner column left blank. This is the sheet a court table
 *   writes results into.
 * - **Problems** — everything the reader and the draw had to say, with the
 *   row it was about.
 *
 * Pure: rows of cells out, and `lib/workbook-file.ts` puts them in a file.
 */
import { bracketBlocks, bracketDiagram, knockoutMatches, type DrawMatch, type TreeMatch } from "@/lib/brackets";
import { gradeLabelFor } from "@/lib/ranks";
import type { BracketEntrant, BracketFormat, MatchSide } from "@/types";
import type { CellRows, CellValue } from "./cells";
import { allProblems, type DrawnDivision, type WorkbookDraw } from "./draw";
import type { WorkbookRead } from "./read";

export interface SheetRows {
  name: string;
  rows: CellRows;
}

export const OUTPUT_SHEETS = {
  draw: "Draw",
  matches: "Matches",
  problems: "Problems",
} as const;

export const MATCHES_HEADER = ["Court", "Seq", "Code", "Division", "Stage", "Red", "White", "Winner", "Notes"];

/** "Single elimination on A, B" — the format in words, for the Draw sheet. */
export function formatSummary(format: BracketFormat | undefined): string {
  if (!format) return "No format";
  const held = format.finalStage === "end-of-tournament" ? ", final held to the end" : "";
  switch (format.type) {
    case "single-elim":
      return `Single elimination on ${format.splits.map((s) => s.court).join(", ")}${format.thirdPlace ? ", with third place" : ""}${held}`;
    case "round-robin":
      return `Round robin on ${format.court}, ${format.groups} group${format.groups === 1 ? "" : "s"}, top ${format.advancePerGroup} advance, ${
        format.knockout === "none" ? "no knockout" : format.knockout === "final" ? "then a final" : "then semis and a final"
      }${held}`;
    case "seeded-pools":
      return `Pools of ${format.poolSize} on ${format.court}, top ${format.advancePerPool} advance to a knockout${format.thirdPlace ? " with third place" : ""}${held}`;
    case "seeded":
      return `Seeding matches on ${format.court}, top ${format.seedCount} into a knockout${held}`;
    case "double-elim":
      return `Double elimination on ${format.court}${held}`;
  }
}

function stageWords(stage: string): string {
  return stage.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * A side as the sheet names it. A slot still waiting on a result is named by
 * the printed code of the match it waits on — "Winner of MKA1" — the way a
 * court table would say it, rather than by the slot id the tree uses.
 */
function sideText(side: MatchSide, d: DrawnDivision): string {
  if (side.kind === "bye") return "Bye";
  if (side.kind !== "tbd") return side.label;
  const ref = side.sourceRef ?? "TBD";
  const winnerOf = ref.match(/^winner of (.+)$/i);
  if (!winnerOf) return ref;
  const code = d.codes.get(`${d.division.id}__${winnerOf[1]}`);
  return `Winner of ${code ?? winnerOf[1]}`;
}

function toTree(m: DrawMatch): TreeMatch & { court: string; stage: string; groupLabel?: string } {
  return {
    id: m.id,
    sequence: m.sequence,
    redLabel: m.red.label,
    whiteLabel: m.white.label,
    ...(m.red.sourceRef ? { redSourceRef: m.red.sourceRef } : {}),
    ...(m.white.sourceRef ? { whiteSourceRef: m.white.sourceRef } : {}),
    ...(m.splitLabel ? { splitLabel: m.splitLabel } : {}),
    court: m.court,
    stage: m.stage,
    ...(m.groupLabel ? { groupLabel: m.groupLabel } : {}),
  };
}

function entrantCells(entrant: BracketEntrant | undefined): CellValue[] {
  if (!entrant) return ["", ""];
  return [entrant.dojoAbbrev, entrant.kind === "team" ? "" : gradeLabelFor(entrant.rankValue)];
}

function drawRowsFor(d: DrawnDivision): CellRows {
  const rows: CellRows = [];
  const entered = d.entrants.length;
  rows.push([d.division.name, formatSummary(d.division.format), `${entered} entered`]);
  if (d.proposal) rows.push(["", `Proposed: ${d.proposal}`]);
  for (const p of d.problems) rows.push(["", `Note: ${p}`]);
  if (!d.result) return rows;

  const { bracket, matches } = d.result;
  const byId = new Map(bracket.entrants.map((e) => [e.id, e]));
  const byMatch = new Map(matches.map((m) => [m.id, m]));

  for (const group of bracket.groups ?? []) {
    rows.push([`Group ${group.label}`]);
    rows.push(["#", "Entrant", "Club", "Grade"]);
    group.entrantIds.forEach((id, i) => {
      const e = byId.get(id);
      rows.push([i + 1, e?.label ?? id, ...entrantCells(e)]);
    });
    rows.push(["Match", "Red", "White"]);
    for (const m of group.matchOrder) {
      rows.push([m.matchNumber, byId.get(m.redEntrantId)?.label ?? m.redEntrantId, byId.get(m.whiteEntrantId)?.label ?? m.whiteEntrantId]);
    }
  }

  const tree = knockoutMatches(matches).map(toTree);
  for (const block of bracketBlocks(tree)) {
    const courts = [...new Set(block.matches.map((m) => m.court))];
    rows.push([block.splitLabel ? `Split ${block.splitLabel}` : bracket.groups?.length ? "Knockout" : "Bracket", `Court ${courts.join(", ")}`]);
    rows.push(["Line", "Entrant", "Club", "Grade"]);
    const diagram = bracketDiagram(d.division.id, block.matches);
    for (const slot of [...diagram.slots].sort((a, b) => a.row - b.row)) {
      const match = byMatch.get(slot.matchId);
      const side = match?.[slot.side];
      const entrant = side?.entrantId ? byId.get(side.entrantId) : undefined;
      rows.push([slot.row + 1, slot.label || slot.sourceRef || "", ...entrantCells(entrant)]);
    }
    rows.push(["Code", "Red", "White", "Stage", "Court"]);
    for (const m of [...block.matches].sort((a, b) => a.sequence - b.sequence)) {
      const full = byMatch.get(m.id);
      if (!full) continue;
      rows.push([d.codes.get(m.id) ?? m.id, sideText(full.red, d), sideText(full.white, d), stageWords(full.stage), full.court]);
    }
  }
  return rows;
}

/** The three output sheets. */
export function drawSheets(read: WorkbookRead, draw: WorkbookDraw): SheetRows[] {
  const drawRows: CellRows = [];
  for (const d of draw.divisions) {
    drawRows.push(...drawRowsFor(d));
    drawRows.push([]);
  }

  // By court, then division by division in the order the Divisions sheet
  // listed them, then in calling order. A sequence restarts on each court for
  // each division, so sorting on it alone would deal three divisions' first
  // matches out one after another. Which division a court runs first is the
  // schedule's decision, and the sheet's order is the one the organizer chose.
  const matchRows: CellRows = [MATCHES_HEADER];
  const all = draw.divisions.flatMap((d) => (d.result ? d.result.matches.map((m) => ({ d, m })) : []));
  all.sort(
    (a, b) => a.m.court.localeCompare(b.m.court) || a.d.division.order - b.d.division.order || a.m.sequence - b.m.sequence
  );
  for (const { d, m } of all) {
    matchRows.push([
      m.court,
      m.sequence,
      d.codes.get(m.id) ?? m.id,
      d.division.name,
      stageWords(m.stage),
      sideText(m.red, d),
      sideText(m.white, d),
      "",
      "",
    ]);
  }

  const problemRows: CellRows = [["Where", "Problem"]];
  for (const { where, problem } of allProblems(read, draw)) problemRows.push([where, problem]);
  if (problemRows.length === 1) problemRows.push(["", "Nothing to report."]);

  return [
    { name: OUTPUT_SHEETS.draw, rows: drawRows },
    { name: OUTPUT_SHEETS.matches, rows: matchRows },
    { name: OUTPUT_SHEETS.problems, rows: problemRows },
  ];
}
