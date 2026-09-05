/**
 * Draws and bracket sheets, projected for the public.
 *
 * Split out of `program-day.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { getBrackets, getMatches } from "@/lib/brackets-admin";
import { codesFor, divisionCourts, formatShiai } from "@/lib/divisions";
import { getNameIndex, type ProgramContext } from "@/lib/program";
import { forPublic, junctionNames, whereToStand, type PublicNotice } from "@/lib/publication";
import { effectiveWinner } from "@/lib/scoring";
import { applyStatedOrder, groupStandings, poolMatchesOf, tiebreakMatchesOf } from "@/lib/standings";
import type { Bracket, BracketStatus, CourtId, MatchStage, RoundRobinGroup } from "@/types";


import type { PublicMove, RunState } from "./schedule";
import { scoreLinesFor, type PublicScoreLine } from "./scores";

/** Structurally what `BracketSheet` wants, built without importing a component. */
export interface PublicSheetEntrant {
  id: string;
  label: string;
  dojoAbbrev: string;
  /**
   * Individual or team — and **the sheet needs it to leave a name alone.**
   * "BAY A" shortened to "G. A" on the deployed page because this was missing
   * and the shortener could only ask whether the entrant was *not* a team.
   */
  kind: "individual" | "team";
  rankLabel?: string;
  withdrawn?: { reason: string };
  /**
   * Always true here, and the reason is `SheetEntrant.labelIsFinal`: `label`
   * has been through the tournament-wide index and must not be shortened a
   * second time by the component.
   */
  labelIsFinal?: boolean;
  /**
   * What to write along the line this entrant advances on — `junctionNames`'
   * answer, which is the surname alone until two entrants in this draw share
   * one and both fall back to their published short form.
   *
   * **Carried rather than derived in the component**, because only the server
   * has the tournament-wide index that decides what "their published short
   * form" is. `BracketSheet` falls back to `surnameOf` when this is absent,
   * which is what `/admin/brackets` and `/print/brackets` still do.
   */
  lineLabel?: string;
}

export interface PublicSheetMatch {
  id: string;
  sequence: number;
  code: string;
  stage: MatchStage;
  court: CourtId;
  redLabel: string;
  whiteLabel: string;
  redSourceRef?: string;
  whiteSourceRef?: string;
  splitLabel?: string;
  winner?: "red" | "white" | "draw";
  /** Being fought right now. The junction says so; the banner says it in words. */
  live?: boolean;
  /**
   * Where it was drawn, when that is not where it is being fought.
   *
   * `court` above is always `whereToStand`'s answer — where to go. This is the
   * other half, and it is why a move is drawn as a *change* rather than as a
   * different letter: somebody standing at court C holding a sheet that says
   * court C has to be told the match went to B, not quietly shown a B.
   */
  movedFrom?: CourtId;
}

export interface PublicDraw {
  divisionId: string;
  divisionName: string;
  kind: "individual" | "team";
  courts: CourtId[];
  shiai: string;
  entrantCount: number;
  entrants: PublicSheetEntrant[];
  matches: PublicSheetMatch[];
  groups?: RoundRobinGroup[];
  /**
   * Wins and points per entrant, for the matrix's two right-hand columns.
   *
   * **`groupStandings`, not a sum done in the component.** Those columns are
   * what a reader adds up to see who is advancing, and the same function
   * decides who *actually* advances — a second piece of arithmetic that agreed
   * with it most of the time would be the worst possible bug to have on this
   * page. Keyed by entrant id, flattened across groups because ids are unique.
   */
  standings?: Record<string, { wins: number; points: number; place?: number; tied: boolean }>;
  /**
   * The shunin's order for a group the pool could not separate, by group label.
   *
   * Both lists come from `applyStatedOrder` itself, so the line the public
   * reads and the slot the app filled cannot disagree. `settled` is each dead
   * heat an order decided, in the order it gave; `stale` is one a corrected pool
   * result has moved out from under, where the record has taken over again.
   * **No `byEmail` and no timestamp** — who decided is in the audit log, which
   * is not a public page.
   */
  statedOrders?: Record<
    string,
    { settled: string[][]; decided: { order: string[]; codes: string[] }[]; stale: string[][] }
  >;
  /**
   * Every match, in the same shape `/scores` uses — one builder, so the modal
   * on this page and the row on that one cannot say different things about the
   * same match. Withholds the score entirely when the scores switch is off; see
   * `scoreLinesFor`.
   */
  lines: PublicScoreLine[];
  /**
   * This division's court moves, in the shared shape `/schedule` uses.
   *
   * Derived from the same `lines` the page counts, so a move cannot appear in
   * one place and not the other. Empty on an ordinary day, which is most of
   * them — `Changes` renders nothing at all then.
   */
  moves: PublicMove[];
}

/** A drawn division on the index, without loading its whole sheet. */
export interface PublicDrawSummary {
  divisionId: string;
  divisionName: string;
  courts: CourtId[];
  entrantCount: number;
  matchesDone: number;
  matchesTotal: number;
}

export function bracketStatusesOf(brackets: Bracket[]): Record<string, BracketStatus> {
  return Object.fromEntries(brackets.map((b) => [b.divisionId, b.status]));
}

/**
 * Every division whose draw a visitor may see, and the ones they may not with
 * the reason.
 *
 * Three switches decide it and `divisionVisibility` resolves all three — the
 * year's brackets switch, the division's own offline flag, and `Bracket.status`,
 * which holds a draw back until an organizer has reviewed it. A draw that has
 * been generated and not published is not a secret; it is a draft, and showing
 * it would have two hundred people reading pairings that are about to change.
 */
export async function getPublicDraws(
  context: ProgramContext
): Promise<{ draws: PublicDrawSummary[]; notices: PublicNotice[]; moves: PublicMove[] }> {
  const { year, divisions, published } = context;
  const [brackets, matches] = await Promise.all([getBrackets(year), getMatches(year)]);

  const { shown, notices } = forPublic({
    surface: "brackets",
    published,
    divisions,
    bracketStatuses: bracketStatusesOf(brackets),
  });

  const byDivision = new Map(brackets.map((b) => [b.divisionId, b]));
  const draws = shown
    .map((division) => {
      const bracket = byDivision.get(division.id);
      const own = matches.filter((m) => m.divisionId === division.id);
      return {
        divisionId: division.id,
        divisionName: division.name,
        courts: [...new Set(own.map((m) => m.court))].sort(),
        entrantCount: bracket?.entrants.length ?? 0,
        matchesDone: own.filter((m) => m.state === "completed").length,
        matchesTotal: own.length,
      } satisfies PublicDrawSummary;
    })
    .filter((d) => d.matchesTotal > 0);

  /**
   * Every court move on the card, across every division a visitor may see.
   *
   * Gathered here rather than per division because a reader who has been sent
   * to the wrong side of the hall does not know which division moved — and this
   * function has already loaded every match to count them, so the list is
   * nearly free. Divisions the gate is holding back contribute nothing, because
   * `shown` is what it iterates.
   */
  const moves: PublicMove[] = [];
  for (const division of shown) {
    const own = matches.filter((m) => m.divisionId === division.id);
    if (!own.length) continue;
    const codes = codesFor(division, own);
    for (const match of own.slice().sort((a, b) => a.sequence - b.sequence)) {
      const location = whereToStand(match);
      if (!location.notice) continue;
      moves.push({
        matchId: match.id,
        divisionId: division.id,
        divisionName: division.name,
        code: codes.get(match.id) ?? String(match.sequence),
        notice: location.notice,
        court: location.court,
        movedFrom: location.movedFrom ?? match.court,
        // No `start`: this reads the match, not a projection, so there is no
        // expected time to quote and none is invented.
        state:
          match.state === "completed" ? "done" : match.state === "active" ? "live" : "upcoming",
      });
    }
  }

  return { draws, notices, moves };
}

/**
 * One division's draw, drawn — or the reason there is nothing to draw.
 *
 * Every reason a visitor may not see this collapses into one return value, so
 * the page has one test rather than four and a division id typed into the
 * address bar cannot reach a draft draw or a division running on paper. The
 * *sentence* comes back with it, because "the draw for Men's Kyu is not
 * published yet" and "running on paper — check at the court" send somebody to
 * two different places, and a shared 404 sends them to neither.
 *
 * Names are put through `NameIndex.short` — every person alike now, and a
 * team never. The draw denormalised them at generation, so this is
 * the only place the rule can be applied to a bracket.
 */
export type PublicDrawResult =
  | { found: true; draw: PublicDraw }
  | { found: false; divisionName?: string; notice?: string };

export async function getPublicDraw(
  context: ProgramContext,
  divisionId: string
): Promise<PublicDrawResult> {
  const { year, divisions, published, scoresDetail } = context;
  const division = divisions.find((d) => d.id === divisionId);
  if (!division) return { found: false };

  const [brackets, matches] = await Promise.all([getBrackets(year), getMatches(year)]);

  const { shown, notices } = forPublic({
    surface: "brackets",
    published,
    divisions: [division],
    bracketStatuses: bracketStatusesOf(brackets),
  });
  if (!shown.length) {
    return {
      found: false,
      divisionName: division.name,
      ...(notices[0] ? { notice: notices[0].notice } : {}),
    };
  }

  const bracket = brackets.find((b) => b.divisionId === divisionId);
  const own = matches.filter((m) => m.divisionId === divisionId);
  if (!bracket || !own.length) {
    return {
      found: false,
      divisionName: division.name,
      notice: `${division.name} has not been drawn yet.`,
    };
  }

  // One rule for everybody on this page since a child and an adult
  // are both "T. Kasai", and a name is extended only far enough to separate it
  // from somebody else's. A team's name is never a person's and is left whole.
  const index = await getNameIndex(context);
  const named = (label: string) => (division.kind === "team" ? label : index.short(label));
  const codes = codesFor(division, own);

  // Junction forms are decided across this draw and no wider — see
  // `junctionNames`. Teams keep their whole name on the line, so they are not
  // in the map and the component's own fallback carries them.
  const lines =
    division.kind === "team"
      ? new Map<string, string>()
      : junctionNames(bracket.entrants.map((e) => named(e.label)));

  const draw: PublicDraw = {
    divisionId,
    divisionName: division.name,
    kind: division.kind,
    courts: divisionCourts(division.format),
    shiai: formatShiai(division.shiai),
    entrantCount: bracket.entrants.length,
    entrants: bracket.entrants.map((e) => ({
      id: e.id,
      label: named(e.label),
      dojoAbbrev: e.dojoAbbrev,
      kind: division.kind,
      // Both halves of answer for the sheet: the entry column
      // must not re-shorten a name this file has already settled, and the
      // advancing line needs the form `junctionNames` chose for it.
      labelIsFinal: true,
      ...(lines.get(named(e.label)) ? { lineLabel: lines.get(named(e.label))! } : {}),
      // No rank column. `SheetEntrant.rankLabel` is a screen-only aid for an
      // organizer seeding a draw; the printed sheet carries name and dojo, and
      // that is the rule a public page follows.
      //
      // The reason is an organizer's working note about a person — "injured in
      // the warm-up" — and it is theirs, not the internet's. The sheet still
      // strikes the name through, which is the part a reader needs.
      ...(e.withdrawn ? { withdrawn: { reason: "not fighting" } } : {}),
    })),
    matches: own.map((m) => ({
      id: m.id,
      sequence: m.sequence,
      code: codes.get(m.id) ?? String(m.sequence),
      stage: m.stage,
      court: m.court,
      redLabel: named(m.red.label),
      whiteLabel: named(m.white.label),
      ...(m.red.sourceRef ? { redSourceRef: m.red.sourceRef } : {}),
      ...(m.white.sourceRef ? { whiteSourceRef: m.white.sourceRef } : {}),
      ...(m.splitLabel ? { splitLabel: m.splitLabel } : {}),
      // Who advanced, so the sheet can write them along the line they left on.
      // `effectiveWinner`, the same answer `publicLine` gives the match list,
      // so a bracket and a scoreline can never disagree about who won.
      ...(effectiveWinner(m) ? { winner: effectiveWinner(m) as "red" | "white" | "draw" } : {}),
      ...(m.state === "active" ? { live: true } : {}),
      ...(m.movedFrom ? { movedFrom: m.movedFrom.court } : {}),
    })),
    // **Rebuilt field by field, never handed over whole.** A group used to be
    // three harmless fields and was passed straight through;
    // it can also carry a `StatedGroupOrder`, which holds the organizer's email
    // address. The public shape takes the three fields it prints and nothing
    // else — the same rule every other read on this page follows.
    ...(bracket.groups?.length
      ? {
          groups: bracket.groups.map((group) => ({
            label: group.label,
            entrantIds: group.entrantIds,
            matchOrder: group.matchOrder,
          })),
        }
      : {}),
    ...(bracket.groups?.length
      ? {
          standings: Object.fromEntries(
            bracket.groups.flatMap((group) =>
              // **`poolMatchesOf`, not every match in the division.** This read
              // handed `groupStandings` the lot, so a final between two people
              // out of the same group counted as a pool win — Freshman Youth's
              // Total Wins column said 2 for a pool somebody won once. The pool
              // table is the record of the pool.
              groupStandings(
                bracket.entrants,
                group.entrantIds,
                poolMatchesOf(group.entrantIds, own)
              ).map((row) => [
                row.entrantId,
                {
                  wins: row.wins,
                  points: row.points,
                  ...(row.place != null ? { place: row.place } : {}),
                  tied: row.tied,
                },
              ])
            )
          ),
        }
      : {}),
    // Who the shunin placed where, for the line under a tied matrix. The order
    // and whether it is the thing deciding — never who stated it or when.
    // A group needs a line when the shunin has placed it **or** when a
    // daihyosen has, so this is no longer conditional on a stored order.
    ...(bracket.groups?.length
      ? {
          statedOrders: Object.fromEntries(
            bracket.groups
              .map((group) => {
                const settled = applyStatedOrder(
                  groupStandings(
                    bracket.entrants,
                    group.entrantIds,
                    poolMatchesOf(group.entrantIds, own)
                  ),
                  group.statedOrders,
                  { entrants: bracket.entrants, matches: own }
                );
                return {
                  label: group.label,
                  settled: settled.settled.map((run) => run.entrantIds),
                  decided: settled.decided.map((run) => ({
                    order: run.entrantIds,
                    // The matches that answered it, by the code a court table
                    // called across the hall.
                    codes: tiebreakMatchesOf(run.entrantIds, own)
                      .filter((m) => m.state === "completed" || m.override)
                      .map((m) => codes.get(m.id) ?? ""),
                  })),
                  stale: settled.stale.map((run) => run.entrantIds),
                };
              })
              // A group with nothing to say about a tie carries no key at all.
              .filter((g) => g.settled.length || g.decided.length || g.stale.length)
              .map(({ label, ...lines }) => [label, lines] as const)
          ),
        }
      : {}),
    // `"none"` when the scores page is not published: both competitors, their
    // tasuki, the court and who won — everything the sheet beside it already
    // shows — and no scoreline, no first point, no marks.
    lines: scoreLinesFor(
      division,
      own.slice().sort((a, b) => a.sequence - b.sequence),
      published.scores && published.brackets ? scoresDetail : "none",
      index
    ),
    moves: own
      .slice()
      .sort((a, b) => a.sequence - b.sequence)
      .flatMap((m) => {
        const location = whereToStand(m);
        if (!location.notice) return [];
        return [
          {
            matchId: m.id,
            divisionId,
            divisionName: division.name,
            code: codes.get(m.id) ?? String(m.sequence),
            notice: location.notice,
            court: location.court,
            movedFrom: location.movedFrom ?? m.court,
            state: (m.state === "completed"
              ? "done"
              : m.state === "active"
                ? "live"
                : "upcoming") as RunState,
          } satisfies PublicMove,
        ];
      }),
  };

  return { found: true, draw };
}
