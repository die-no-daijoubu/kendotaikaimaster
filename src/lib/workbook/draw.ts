/**
 * Every division in a workbook, drawn.
 *
 * Pure, and the same `drawDivision` the organizer app calls — this file adds
 * nothing to how a bracket is made. What it decides is how a workbook's rows
 * become that function's input:
 *
 * - **A team is seeded on its club, not on who stands on it**, exactly as
 *   `brackets-admin.ts` does: the club's grades sliced by letter, so "AKC A"
 *   is assumed stronger than "AKC B". The sheet of teams does not ask who is on a
 *   team because composition is decided on the day, after the draw.
 * - **A format left blank is proposed from the entry**, by the same rule the
 *   schedule screen uses, and the proposal's reason is written on the Draw
 *   sheet so the organizer can disagree with it.
 * - **A draw already made on paper is honoured line for line.** Split and Line
 *   columns become `placement`, and the tree, the stages and the running order
 *   are then the same code as a generated draw.
 */
import { assumedTeamStrengths, drawDivision, nextPowerOfTwo, type DrawEntrant, type DrawResult } from "@/lib/brackets";
import { codesFor, teamCap } from "@/lib/divisions";
import { proposeFormat } from "@/lib/schedule-plan";
import type { BracketFormat, CourtId, Division, IsoTimestamp } from "@/types";
import type { WorkbookDivision, WorkbookRead } from "./read";

export interface DrawnDivision {
  division: Division;
  entrants: DrawEntrant[];
  /** Absent when there was nothing to draw — one entrant, or none. */
  result?: DrawResult;
  /** Match id → the code printed on the sheet, "MK-A3". */
  codes: Map<string, string>;
  /** The reason a proposed format was chosen, when the sheet named none. */
  proposal?: string;
  problems: string[];
}

export interface WorkbookDraw {
  divisions: DrawnDivision[];
}

function withCourts(format: BracketFormat, courts: CourtId[]): BracketFormat {
  const remap = (court: CourtId): CourtId => courts["ABCDEF".indexOf(court)] ?? courts[0] ?? court;
  if (format.type === "single-elim") {
    return { ...format, splits: format.splits.map((s) => ({ ...s, court: remap(s.court) })) };
  }
  return { ...format, court: remap(format.court) };
}

function individualEntrants(read: WorkbookRead, division: WorkbookDivision): DrawEntrant[] {
  return read.entrants
    .filter((e) => e.divisionId === division.id)
    .map((e) => ({
      kind: "individual" as const,
      registrationId: `row-${e.row}`,
      label: e.label,
      dojoAbbrev: e.club,
      rankValue: e.rankValue,
      ...(e.priorPlace ? { priorPlace: e.priorPlace } : {}),
    }));
}

function teamEntrants(read: WorkbookRead, division: WorkbookDivision, problems: string[]): DrawEntrant[] {
  const teams = read.teams.filter((t) => t.divisionId === division.id);
  const cap = teamCap(division);

  const byClub = new Map<string, typeof teams>();
  for (const team of teams) byClub.set(team.club, [...(byClub.get(team.club) ?? []), team]);

  const strengthByRow = new Map<number, number>();
  for (const [club, own] of byClub) {
    const composite = club.includes("/");
    // The club's whole entry, any division: what the club has to build teams
    // from. A composite team has no one club to assume from and seeds at the
    // floor, which `assumedTeamStrengths` returns for an empty list.
    const grades = composite ? [] : read.entrants.filter((e) => e.club === club).map((e) => e.rankValue);
    if (composite) problems.push(`${own.map((t) => t.label).join(", ")}: a composite team is seeded at the floor.`);
    const strengths = assumedTeamStrengths(grades, cap, own.length);
    [...own].sort((a, b) => a.label.localeCompare(b.label)).forEach((t, i) => strengthByRow.set(t.row, strengths[i] ?? strengths[0] ?? 0));
  }

  return teams.map((t) => ({
    kind: "team" as const,
    teamId: `row-${t.row}`,
    label: t.label,
    dojoAbbrev: t.club,
    rankValue: strengthByRow.get(t.row) ?? 0,
    ...(t.priorPlace ? { priorPlace: t.priorPlace } : {}),
  }));
}

/**
 * The two placement columns, Split and Line, as `DrawInput.placement`: one array per split,
 * the sheet top to bottom, `null` where the page prints nothing.
 *
 * The sheet's size is the smallest power of two that holds the highest line
 * and every entrant, which is what a real sheet is. Only single elimination
 * has lines; on any other format the columns are reported and ignored.
 */
function placementFor(
  read: WorkbookRead,
  division: WorkbookDivision,
  format: BracketFormat,
  problems: string[]
): Record<string, (string | null)[]> | undefined {
  const placed = read.entrants.filter((e) => e.divisionId === division.id && e.line !== undefined);
  if (!placed.length) return undefined;
  if (format.type !== "single-elim") {
    problems.push(`Line numbers are only used for single elimination; ${placed.length} ignored.`);
    return undefined;
  }
  const labels = format.splits.map((s) => s.label);
  const placement: Record<string, (string | null)[]> = {};
  for (const label of labels) {
    const inSplit = read.entrants.filter(
      (e) => e.divisionId === division.id && (e.split ?? (labels.length === 1 ? label : undefined)) === label
    );
    const highest = Math.max(0, ...inSplit.map((e) => e.line ?? 0));
    const size = nextPowerOfTwo(Math.max(highest, inSplit.length, 2));
    const lines: (string | null)[] = Array.from({ length: size }, () => null);
    for (const e of inSplit) {
      if (e.line === undefined) continue;
      if (lines[e.line - 1]) problems.push(`Split ${label} line ${e.line} is given to both ${lines[e.line - 1]} and ${e.label}.`);
      lines[e.line - 1] = e.label;
    }
    placement[label] = lines;
  }
  for (const e of placed) {
    if (labels.length > 1 && !e.split) problems.push(`${e.label} has a line but no split; the division has ${labels.length}.`);
  }
  return placement;
}

export function drawWorkbook(read: WorkbookRead, now: IsoTimestamp): WorkbookDraw {
  const divisions: DrawnDivision[] = [];

  for (const wd of [...read.divisions].sort((a, b) => a.order - b.order)) {
    const problems = [...wd.problems];

    const entrants = wd.kind === "team" ? teamEntrants(read, wd, problems) : individualEntrants(read, wd);

    let format = wd.format;
    let proposal: string | undefined;
    if (!format) {
      const proposed = proposeFormat(wd, entrants.length, read.event.courts.length);
      if (proposed) {
        format = withCourts(proposed.format, read.event.courts);
        proposal = proposed.because;
      }
    }

    // Spelled out rather than spread, so the row number and the reader's own
    // bookkeeping cannot ride along into a Division.
    const division: Division = {
      id: wd.id,
      year: read.event.year,
      name: wd.name,
      ...(wd.shortName ? { shortName: wd.shortName } : {}),
      kind: wd.kind,
      order: wd.order,
      status: wd.status,
      eligibility: wd.eligibility,
      ...(wd.teamSize ? { teamSize: wd.teamSize } : {}),
      ...(format ? { format } : {}),
      specialRules: wd.specialRules,
      createdAt: now,
      updatedAt: now,
    };

    if (!format) {
      problems.push(
        entrants.length === 0
          ? `Nobody is entered.`
          : `${entrants.length} entered — nothing to draw. Give a format on the ${wd.name} row to force one.`
      );
      divisions.push({ division, entrants, codes: new Map(), problems });
      continue;
    }

    const placement = placementFor(read, wd, format, problems);
    const result = drawDivision({
      year: read.event.year,
      division,
      entrants,
      ...(placement ? { placement } : {}),
    });
    const codes = codesFor(division, result.matches);

    divisions.push({
      division,
      entrants,
      result,
      codes,
      ...(proposal ? { proposal } : {}),
      problems: [...problems, ...result.problems],
    });
  }

  return { divisions };
}

/** Every problem the reader and the draw produced, with where it came from. */
export function allProblems(read: WorkbookRead, draw: WorkbookDraw): { where: string; problem: string }[] {
  const out: { where: string; problem: string }[] = [];
  for (const p of read.problems) out.push({ where: "Workbook", problem: p });
  for (const d of draw.divisions) for (const p of d.problems) out.push({ where: `Division ${d.division.name}`, problem: p });
  for (const e of read.entrants) for (const p of e.problems) out.push({ where: `Entrants row ${e.row} (${e.label})`, problem: p });
  for (const t of read.teams) for (const p of t.problems) out.push({ where: `Teams row ${t.row} (${t.label})`, problem: p });
  return out;
}
