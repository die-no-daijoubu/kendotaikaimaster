import Link from "next/link";

import { byeEntrantIds, dojoCollisions, poolCollisions } from "@/lib/brackets";
import { getBracketOverview, getMatches } from "@/lib/brackets-admin";
import { getTournamentYear } from "@/lib/config";
import { codesFor, formatFormat } from "@/lib/divisions";
import { offlineEffect } from "@/lib/publication";
import { gradeLabelFor } from "@/lib/ranks";
import { requireAdmin } from "@/lib/roles";
import { effectiveWinner } from "@/lib/scoring";
import {
  applyStatedOrder,
  groupStandings,
  poolMatchesOf,
  tiebreakMatchesOf,
} from "@/lib/standings";
import type { BracketRow } from "./board-types";
import { BracketsBoard } from "./brackets-board";

export const metadata = { title: "Brackets" };
export const dynamic = "force-dynamic";

export default async function BracketsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [overview, allMatches] = await Promise.all([
    getBracketOverview(year),
    getMatches(year),
  ]);

  const matchesByDivision = new Map<string, typeof allMatches>();
  for (const match of allMatches) {
    const list = matchesByDivision.get(match.divisionId) ?? [];
    list.push(match);
    matchesByDivision.set(match.divisionId, list);
  }

  const rows: BracketRow[] = overview.map((summary) => {
    const matches = matchesByDivision.get(summary.division.id) ?? [];
    const entrants = summary.bracket?.entrants ?? [];

    // Derived, never stored: a regenerated draw must not leave a stale code.
    const codes = codesFor(summary.division, matches);
    const codeOf = (id: string) => codes.get(id) ?? "";

    // Likewise derived. A bye is what an odd draw *did*, not a fact somebody
    // recorded, and a swap changes who has one.
    const byes = new Set(byeEntrantIds(entrants, matches));

    return {
      divisionId: summary.division.id,
      divisionName: summary.division.name,
      kind: summary.division.kind,
      formatLabel: formatFormat(summary.division.format),
      entrantCount: summary.entrantCount,
      missing: summary.missing,
      status: !summary.bracket ? "none" : summary.bracket.status === "published" ? "published" : "draft",
      matchCount: summary.matchCount,
      scoredCount: summary.scoredCount,
      manualEdits: summary.bracket?.manualEdits ?? 0,
      ...(summary.bracket?.generatedAt ? { generatedAt: summary.bracket.generatedAt } : {}),
      ...(summary.division.offline
        ? {
            offline: {
              at: summary.division.offline.at,
              byEmail: summary.division.offline.byEmail,
              ...(summary.division.offline.note ? { note: summary.division.offline.note } : {}),
            },
          }
        : {}),
      entrants: entrants.map((e) => ({
        id: e.id,
        label: e.label,
        dojoAbbrev: e.dojoAbbrev,
        rankValue: e.rankValue,
        rankLabel: gradeLabelFor(e.rankValue),
        // The sheet shortens a person's name and never a team's, so it has to
        // be told which this is — see `shortName`.
        kind: summary.division.kind,
        ...(e.priorPlace ? { priorPlace: e.priorPlace } : {}),
        ...(e.seed != null ? { seed: e.seed } : {}),
        ...(e.splitLabel ? { splitLabel: e.splitLabel } : {}),
        ...(e.groupLabel ? { groupLabel: e.groupLabel } : {}),
        ...(byes.has(e.id) ? { bye: true } : {}),
        ...(e.withdrawn ? { withdrawn: e.withdrawn } : {}),
        // A team seat has none, which is what keeps the desk's cascade off it.
        ...(e.registrationId ? { registrationId: e.registrationId } : {}),
      })),
      matches: matches.map((m) => ({
        id: m.id,
        court: m.court,
        code: codeOf(m.id),
        sequence: m.sequence,
        stage: m.stage,
        redLabel: m.red.label,
        whiteLabel: m.white.label,
        ...(m.splitLabel ? { splitLabel: m.splitLabel } : {}),
        ...(m.groupLabel ? { groupLabel: m.groupLabel } : {}),
        ...(m.red.sourceRef ? { redSourceRef: m.red.sourceRef } : {}),
        ...(m.white.sourceRef ? { whiteSourceRef: m.white.sourceRef } : {}),
        ...(m.red.entrantId ? { redEntrantId: m.red.entrantId } : {}),
        ...(m.white.entrantId ? { whiteEntrantId: m.white.entrantId } : {}),
        // A hand-kept sheet has the same blind spot the public one did
        // — it is the same component — so it gains the winners for free.
        ...(effectiveWinner(m) ? { winner: effectiveWinner(m) as "red" | "white" | "draw" } : {}),
        scored: m.state === "completed" || Boolean(m.override) || Boolean(m.forfeit),
      })),
      ...(summary.bracket?.groups?.length ? { groups: summary.bracket.groups } : {}),
      /*
        **A hand-drawn matrix has no Total columns and no tie line.**
        Step 2 of shipped the call-out into `RoundRobinMatrix`, and
        the public page passes `standings` so it appeared there — this screen
        never has, so the person who actually has to settle a tie was the one
        person not being told there was one. Same function, same flag; the
        matrix is the same component on both pages.
      */
      ...(summary.bracket?.groups?.length
        ? {
            standings: Object.fromEntries(
              summary.bracket.groups.flatMap((group) =>
                groupStandings(
                  entrants,
                  group.entrantIds,
                  poolMatchesOf(group.entrantIds, matches)
                ).map((row) => [
                  row.entrantId,
                  { wins: row.wins, points: row.points, tied: row.tied },
                ])
              )
            ),
            /*
              **One row per dead heat, not per group.** A group of four can be
              level at the top and level at the bottom as well, and those are
              two separate decisions for the shunin — a single control over
              "the tied entrants" would have offered an order spanning both.
            */
            groupTies: summary.bracket.groups.flatMap((group) => {
              const own = poolMatchesOf(group.entrantIds, matches);
              const table = groupStandings(entrants, group.entrantIds, own);
              const settled = applyStatedOrder(table, group.statedOrders, {
                entrants,
                matches,
              });
              // A tie with matches outstanding is a table halfway through.
              const finished =
                own.length > 0 && own.every((m) => m.state === "completed" || m.override);
              // The whole group, for name lookup: an order can outlive the tie
              // it was given for and still has to name people.
              const names = table.map((row) => ({ id: row.entrantId, label: row.label }));
              const stated = group.statedOrders ?? [];
              const codes = codesFor(summary.division, matches);
              /**
               * The daihyosen already added for a run, so the panel can list
               * them and offer the pairings that have none. A three-way has
               * three possible pairings and the organizer adds however many the
               * situation deserves — this is what tells them which are left.
               */
              const tiebreaksFor = (ids: string[]) =>
                tiebreakMatchesOf(ids, matches).map((m) => ({
                  id: m.id,
                  code: codes.get(m.id) ?? "",
                  redLabel: m.red.label,
                  whiteLabel: m.white.label,
                  redEntrantId: m.red.entrantId ?? "",
                  whiteEntrantId: m.white.entrantId ?? "",
                  // Anything written on the sheet at all — the line between a
                  // plan that can be removed and a record that cannot.
                  scored:
                    m.state === "completed" ||
                    Boolean(m.override) ||
                    Boolean(m.forfeit) ||
                    Object.values(m.score?.bouts ?? {}).some((b) => b.events.length > 0),
                  ...(effectiveWinner(m)
                    ? { winner: effectiveWinner(m) as "red" | "white" | "draw" }
                    : {}),
                }));
              const forRun = (ids: string[]) =>
                stated.find(
                  (o) =>
                    o.entrantIds.length === ids.length &&
                    o.entrantIds.every((id) => ids.includes(id))
                );

              return [
                ...settled.settled.map((run) => ({
                  label: group.label,
                  entrants: names,
                  tiebreaks: tiebreaksFor(run.entrantIds),
                  tiedIds: run.entrantIds,
                  finished,
                  state: "settled" as const,
                  ...(forRun(run.entrantIds)
                    ? {
                        by: {
                          byEmail: forRun(run.entrantIds)!.byEmail,
                          at: forRun(run.entrantIds)!.at,
                        },
                      }
                    : {}),
                })),
                ...settled.decided.map((run) => ({
                  label: group.label,
                  entrants: names,
                  tiebreaks: tiebreaksFor(run.entrantIds),
                  tiedIds: run.entrantIds,
                  finished,
                  state: "fought" as const,
                })),
                ...settled.stale.map((run) => ({
                  label: group.label,
                  entrants: names,
                  tiebreaks: tiebreaksFor(run.entrantIds),
                  tiedIds: run.entrantIds,
                  finished,
                  state: "stale" as const,
                })),
                ...settled.unsettled.map((run) => ({
                  label: group.label,
                  entrants: names,
                  tiebreaks: tiebreaksFor(run.entrantIds),
                  tiedIds: run.entrantIds,
                  finished,
                  state: "open" as const,
                })),
              ];
            }),
          }
        : {}),
      poolCollisions: poolCollisions(entrants, summary.bracket?.groups),
      collisions: dojoCollisions(entrants, matches).map((c) => ({
        matchId: c.matchId,
        court: c.court,
        sequence: c.sequence,
        redLabel: c.redLabel,
        whiteLabel: c.whiteLabel,
        dojo: c.dojo,
      })),
    };
  });

  const published = rows.filter((r) => r.status === "published").length;
  const offline = rows.filter((r) => r.offline).length;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Brackets</h1>
        <p className="text-sm text-muted-foreground">
          Generate a seeded draft, read the collision list, adjust, then publish.{" "}
          {published > 0
            ? `${published} ${published === 1 ? "bracket is" : "brackets are"} live on the public page.`
            : "Nothing is published yet, so nothing is public."}
          {offline > 0 &&
            ` ${offline} ${offline === 1 ? "division is" : "divisions are"} running on paper.`}
        </p>
        <p className="text-sm text-muted-foreground">
          {/* second half, from this side. The same answer is on the
              desk, and the two sentences have to agree. */}
          Marking a seat here says <strong className="font-medium">did not turn up</strong> — it
          settles the walkovers and changes nothing about their registration.{" "}
          <strong className="font-medium">
            Withdrawing and reinstating somebody happens on their entry
          </strong>{" "}
          under{" "}
          <Link href="/admin/registrations" className="underline underline-offset-4">
            Registrations
          </Link>
          , and the seat here follows.
        </p>
      </header>

      <BracketsBoard rows={rows} offlineEffect={offlineEffect()} />
    </main>
  );
}
