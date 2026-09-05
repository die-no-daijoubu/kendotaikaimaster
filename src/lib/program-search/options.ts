/**
 * The pickable lists behind the search box.
 *
 * Split out of `program-search.ts`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { feederIdOf } from "@/lib/brackets";
import { getBrackets } from "@/lib/brackets-admin";
import { tournamentRef } from "@/lib/config";
import { queuePosition } from "@/lib/court-queue";
import { codesFor } from "@/lib/divisions";
import { getDojos } from "@/lib/dojos";
import { getNameIndex, type ProgramContext } from "@/lib/program";
import { forPublic, whereToStand, type NameIndex } from "@/lib/publication";
import { effectiveWinner } from "@/lib/scoring";
import { shinpanName } from "@/lib/shinpan";
import type { BracketEntrant, CourtId, Division, Match, Shinpan, TeamPosition } from "@/types";


import { shinpanByRegistration, type PublicCard, type PublicNextMatch, type PublicPastMatch, type PublicShinpanDuty } from "./search";

/** One row in a dropdown. `key` is what comes back as `PublicSelection.pick`. */
export interface PublicOption {
  key: string;
  /** The published label, and the only form of the name that leaves this file. */
  name: string;
  dojoAbbrev: string;
  divisionName: string;
}

export interface PublicSearchOptions {
  people: PublicOption[];
  teams: PublicOption[];
  /** `abbrev` is what comes back as `PublicSelection.dojo`. */
  dojos: { abbrev: string; name: string }[];
}

/**
 * Everything the three dropdowns offer, for the divisions a visitor may see.
 *
 * **This ships the entrant list to the browser, and that is not a reversal of
 * the rule beside `publicMatchesPerson`.** What was rejected there was sending
 * *full* names so the client could filter them; every string here has been
 * through `NameIndex.short` first, so a child is "K. Oda" in the payload
 * exactly as they are on `/brackets`, which already renders every published
 * name into its own page source. The client holds what is published and never
 * more — an adult's given name is matched on the server and is not in here.
 *
 * Sorted by surname, which is the leading word of a published name under the
 * rule settled — so the list reads the way a competitor scans it.
 *
 * Served from the page's own render rather than the polling route: two hundred
 * rows on a thirty-second loop is a lot of hall wifi to spend on a list that
 * changes when an organizer publishes a division, which is not something that
 * happens while somebody is staring at their card. The consequence is honest
 * and small — a division published after the page was opened is missing from
 * the dropdowns until it is reloaded, while the card already on screen keeps
 * updating.
 */
export async function getPublicSearchOptions(
  context: ProgramContext
): Promise<PublicSearchOptions> {
  const { year, divisions, published } = context;
  if (!published.brackets) return { people: [], teams: [], dojos: [] };

  const [brackets, dojos, panel, index] = await Promise.all([
    getBrackets(year),
    getDojos(year),
    shinpanByRegistration(context),
    getNameIndex(context),
  ]);

  const { shown } = forPublic({
    surface: "brackets",
    published,
    divisions,
    bracketStatuses: Object.fromEntries(brackets.map((b) => [b.divisionId, b.status])),
  });

  const bracketFor = new Map(brackets.map((b) => [b.divisionId, b]));
  const people: PublicOption[] = [];
  const teams: PublicOption[] = [];
  const clubs = new Set<string>();
  const drawn = new Set<string>();

  for (const division of shown) {
    const bracket = bracketFor.get(division.id);
    if (!bracket) continue;

    for (const entrant of bracket.entrants) {
      if (entrant.registrationId) drawn.add(entrant.registrationId);
      const row: PublicOption = {
        key: `${division.id}:${entrant.id}`,
        name: division.kind === "team" ? entrant.label : index.short(entrant.label),
        dojoAbbrev: entrant.dojoAbbrev,
        divisionName: division.name,
      };
      (division.kind === "team" ? teams : people).push(row);
      if (entrant.dojoAbbrev) clubs.add(entrant.dojoAbbrev);
    }
  }

  // Referees who entered nothing. Listed as people, because that
  // is what the reader is looking for themselves under — and labelled
  // "Refereeing" where a competitor's row carries a division, so the list says
  // plainly why they are on it.
  for (const [registrationId, duty] of panel) {
    if (drawn.has(registrationId)) continue;
    people.push({
      key: `shinpan:${registrationId}`,
      name: index.short(shinpanName(duty)),
      dojoAbbrev: duty.dojoAffiliation ?? "",
      divisionName: "Shinpan",
    });
    if (duty.dojoAffiliation) clubs.add(duty.dojoAffiliation);
  }

  const byName = (a: PublicOption, b: PublicOption) =>
    a.name.localeCompare(b.name) || a.divisionName.localeCompare(b.divisionName);

  return {
    people: people.sort(byName),
    teams: teams.sort(byName),
    // Only clubs with somebody in a published draw. A dropdown offering a club
    // that returns nothing is a dead end the reader has to discover by tapping.
    dojos: dojos
      .filter((d) => clubs.has(d.abbrev || d.name))
      .map((d) => ({ abbrev: d.abbrev || d.name, name: d.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Registration id → the team they stand on.
 *
 * `.select()`ed to two fields, and `members` holds registration ids and a
 * fighting position — no names, no contact details — so this read cannot carry
 * anything a public page must not print even by accident. Called only when
 * `teamRostersConfirmed` is on, which means the ordinary day does not pay for it.
 */
export async function teamByRegistration(
  year: string
): Promise<Map<string, { teamId: string; position?: TeamPosition }>> {
  const link = new Map<string, { teamId: string; position?: TeamPosition }>();
  try {
    const snap = await tournamentRef(year).collection("teams").select("members").get();
    for (const doc of snap.docs) {
      const members = (doc.data().members ?? []) as {
        registrationId?: string;
        position?: TeamPosition;
      }[];
      for (const member of members) {
        if (!member.registrationId) continue;
        // The position rides along with the link. Almost always absent,
        // and the card reads correctly without it.
        link.set(member.registrationId, {
          teamId: doc.id,
          ...(member.position ? { position: member.position } : {}),
        });
      }
    }
  } catch {
    // A failed read means no link, which is the same answer as an unconfirmed
    // roster and is already a state the page renders honestly.
    return link;
  }
  return link;
}

/**
 * What an empty seat is waiting for, in the words printed on the sheet.
 *
 * `MatchSide.sourceRef` is internal — "winner of r1m3" names a *slot*, and r1m3
 * is nothing a competitor has ever seen. `feederIdOf` turns it into the match it
 * points at and `codesFor` turns that into the number on the bracket, so the
 * card says "the winner of W3C3" and somebody can go and watch it.
 *
 * A ref that names no match — "A1", "seed 4", the pool-stage forms — is printed
 * as it stands, because that is exactly what the sheet prints in the same box.
 */
function waitingOn(
  divisionId: string,
  sourceRef: string | undefined,
  codes: Map<string, string>
): string {
  if (!sourceRef) return "still to be decided";
  const feeder = feederIdOf(divisionId, sourceRef);
  const code = feeder ? codes.get(feeder) : undefined;
  return code ? `the winner of ${code}` : sourceRef;
}

/** One matched entrant, and how the search reached them. */
export interface Hit {
  division: Division;
  entrant: BracketEntrant;
  /** Already through `NameIndex.short`; no other form of the name is ever held. */
  name: string;
  /** Matched on the name rather than only on the club. Gates the team link. */
  byName: boolean;
  /** The person whose name pulled this team card in, when one did. */
  viaCompetitor?: string;
}

export function buildCard(
  hit: Hit,
  matches: Match[],
  byCourt: Map<CourtId, Match[]>,
  dutyFor: (registrationId: string | undefined) => PublicShinpanDuty | undefined,
  index: NameIndex
): PublicCard {
  const { division, entrant } = hit;
  // The same abbreviator the search matched on, so an opponent named here is
  // the string that would find them if this reader typed it.
  const named = (label: string) => (division.kind === "team" ? label : index.short(label));

  const own = matches.filter((m) => m.divisionId === division.id);
  const codes = codesFor(division, own);

  const mine = own
    .filter((m) => m.red.entrantId === entrant.id || m.white.entrantId === entrant.id)
    // A bye is not a match anybody stands up for. Dropped here rather than in
    // each of the three places below, so "1 fought · 2 to go" cannot come to
    // mean something different from the list under it.
    .filter((m) => m.red.kind !== "bye" && m.white.kind !== "bye")
    .sort((a, b) => a.sequence - b.sequence);

  const otherSide = (match: Match) =>
    match.red.entrantId === entrant.id ? match.white : match.red;
  const opponentOf = (match: Match) => named(otherSide(match).label);
  const sideOf = (match: Match) => (match.red.entrantId === entrant.id ? "red" : "white");

  const done: PublicPastMatch[] = [];
  for (const match of mine) {
    if (match.state !== "completed") continue;
    const winner = effectiveWinner(match);
    if (!winner) continue;

    const side = sideOf(match);
    const mineScore = side === "red" ? match.score?.redPoints : match.score?.whitePoints;
    const theirs = side === "red" ? match.score?.whitePoints : match.score?.redPoints;

    done.push({
      code: codes.get(match.id) ?? String(match.sequence),
      opponent: opponentOf(match),
      outcome: winner === "draw" ? "drew" : winner === side ? "won" : "lost",
      // A forfeit writes no score on purpose. Printing "2–0" against somebody
      // who was not in the building is the one thing this must never do.
      ...(!match.forfeit && mineScore !== undefined && theirs !== undefined
        ? { score: `${mineScore}–${theirs}` }
        : {}),
      walkover: Boolean(match.forfeit),
    });
  }

  const upcoming = mine.filter((m) => m.state !== "completed");
  const nextMatch = upcoming.find((m) => m.state === "active") ?? upcoming[0];

  let next: PublicNextMatch | undefined;
  if (nextMatch) {
    const location = whereToStand(nextMatch);
    const other = otherSide(nextMatch);
    const pending = other.kind === "tbd";

    next = {
      code: codes.get(nextMatch.id) ?? String(nextMatch.sequence),
      opponent: pending ? "" : opponentOf(nextMatch),
      ...(pending ? { opponentPending: waitingOn(division.id, other.sourceRef, codes) } : {}),
      court: location.court,
      ...(location.notice ? { moveNotice: location.notice } : {}),
      live: nextMatch.state === "active",
      ...queuePosition(byCourt.get(location.court) ?? [], nextMatch.id, division.id),
    };
  }

  return {
    key: `${division.id}:${entrant.id}`,
    name: hit.name,
    dojoAbbrev: entrant.dojoAbbrev,
    divisionId: division.id,
    divisionName: division.name,
    kind: division.kind,
    ...(next ? { next } : {}),
    done,
    remaining: upcoming.length,
    withdrawn: Boolean(entrant.withdrawn),
    // A team has no registration and therefore no duty; only the people on it do.
    ...(() => {
      const duty = division.kind === "team" ? undefined : dutyFor(entrant.registrationId);
      return duty ? { shinpan: duty } : {};
    })(),
    ...(hit.viaCompetitor ? { viaCompetitor: hit.viaCompetitor } : {}),
  };
}

/**
 * A referee who is not competing: the duty, and no matches.
 *
 * Given the same card shape as everybody else so the page has one component
 * rather than two that drift apart, with `refereeOnly` telling it not to print
 * "no match has been scheduled yet" at somebody who never entered one.
 *
 * Abbreviated like every other row on this page, and named in full on
 * `/shinpan` — the organizer's decision of 2026-08-27, argued where the
 * referee sweep builds these. Nothing here is a privacy measure: the judging
 * floor is 3 Dan and binds absolutely, so there are no children on a panel.
 */
export function refereeCard(
  duty: Shinpan,
  dutyFor: (registrationId: string | undefined) => PublicShinpanDuty | undefined,
  index: NameIndex
): PublicCard {
  return {
    key: `shinpan:${duty.id}`,
    name: index.short(shinpanName(duty)),
    dojoAbbrev: duty.dojoAffiliation ?? "",
    divisionId: "",
    divisionName: "Shinpan",
    kind: "individual",
    done: [],
    remaining: 0,
    withdrawn: false,
    refereeOnly: true,
    ...(() => {
      const resolved = dutyFor(duty.id);
      return resolved ? { shinpan: resolved } : {};
    })(),
  };
}
