/**
 * Finding one person's next match, past matches and shinpan duties.
 *
 * Split out of `program-search.ts`, which had grown past the point where it
 * could be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { getBrackets, getMatches } from "@/lib/brackets-admin";
import { getDojos } from "@/lib/dojos";
import { getNameIndex, type ProgramContext } from "@/lib/program";
import { SEARCH_MIN_LENGTH, afternoonDuty, forPublic, mayMatchFullName, publicMatches, publicMatchesPerson, searchKey, whereToStand, type PublicNotice } from "@/lib/publication";
import { courtOrder } from "@/lib/schedule";
import { shinpanName } from "@/lib/shinpan";
import { getShinpan } from "@/lib/shinpan-admin";
import { getSchedule } from "@/lib/tournament";
import type { BracketEntrant, CourtId, Division, Match, Shinpan, TeamPosition } from "@/types";


import { buildCard, refereeCard, teamByRegistration, type Hit } from "./options";

/** The one thing somebody opened the page to read. */
export interface PublicNextMatch {
  /** The number printed on the bracket sheet. */
  code: string;
  opponent: string;
  court: CourtId;
  /** From `whereToStand`, and only when the sheet and the court disagree. */
  moveNotice?: string;
  /**
   * Nobody is in the other seat yet — "winner of 3", "A1", or a plain sentence
   * when the draw does not say. Set instead of `opponent`, never beside it.
   *
   * A knockout slot carries `label: "—"` until the match feeding it is fought,
   * which reads as *against —* on a card and as a broken page to the person
   * holding it. Saying what the seat is waiting for is both true and the more
   * useful thing: it names the match to go and watch.
   */
  opponentPending?: string;
  /** The court is fighting it now. */
  live: boolean;
  /**
   * Matches still to be fought on that court before this one.
   *
   * Deliberately a count and not a clock. See `queuePosition`.
   */
  ahead: number;
  /**
   * Other divisions still to play on that court first.
   *
   * Present only while their own division has not begun on this court, and
   * only when it is more than none. Thirty-three matches is a number nobody can
   * picture; "two divisions before yours" is the same wait in the unit the hall
   * announces in.
   */
  divisionsAhead?: number;
}

export interface PublicPastMatch {
  code: string;
  opponent: string;
  outcome: "won" | "lost" | "drew";
  /** "2–1", from this competitor's side. Absent for a walkover. */
  score?: string;
  walkover: boolean;
}

/** One competitor or team, in one division. */
export interface PublicCard {
  /** `divisionId:entrantId` — unique across the result set. */
  key: string;
  /** The published label, and the only form of the name this file ever holds. */
  name: string;
  dojoAbbrev: string;
  divisionId: string;
  divisionName: string;
  kind: "individual" | "team";
  next?: PublicNextMatch;
  /** Newest last, as the sheet reads. */
  done: PublicPastMatch[];
  /** Matches drawn and not yet fought, including `next`. */
  remaining: number;
  /** Drawn and did not fight. The sheet strikes them through; so does the card. */
  withdrawn: boolean;
  /**
   * On a panel today. Absent when they are not, and when `published.shinpan`
   * is off — this is that switch's data on a different page, never a new
   * disclosure, so it answers to that switch and not to `brackets`.
   */
  shinpan?: PublicShinpanDuty;
  /**
   * They referee and do not compete, so the card is the duty and nothing else.
   *
   * Seventy-two people are on a panel and some of them enter
   * nothing — a guest sensei who came to referee is the clearest case — so
   * without this the page invites everybody to look themselves up and then
   * silently fails for the seniors most likely to be asked where to stand.
   */
  refereeOnly?: boolean;
  /**
   * Set when this card was reached from a person's name rather than by naming
   * the team — only possible when the rosters are confirmed. Carries the
   * person's published name, so the card can say why it is here.
   */
  viaCompetitor?: string;
  /**
   * The position this person fights on that team.
   *
   * Set only alongside `viaCompetitor`, and only once a court table has typed
   * a lineup, which is optional and usually not done. It carries no name of its
   * own, so the minor-naming rule has nothing new to protect here: the person
   * is already named by `viaCompetitor`, through `publishedName`.
   */
  position?: TeamPosition;
}

/**
 * Where somebody is refereeing, and the thing everyone argues about.
 *
 * **The afternoon is a convention, not an assignment.** `shinpan-admin.ts` says
 * it in as many words — *"the afternoon runs itself: whoever is competing in
 * teams referees on the court their team is playing on, so there is nothing to
 * allocate"* — which is why `Shinpan.court` is a morning fact and the afternoon
 * has to be worked out from where their team plays.
 *
 * Two ways of saying it, and which one depends on `teamRostersConfirmed`.
 * Confirmed, the team is known and its court can be named. Unconfirmed, the
 * registration does not reliably say which team anybody is in, so the
 * convention is stated in general and no court is printed — a court invented
 * from a placeholder roster would send somebody to the wrong side of the hall.
 */
export interface PublicShinpanDuty {
  /** The court they were assigned. A morning fact; see above. */
  court: CourtId;
  /** They lead the panel on it. */
  shunin: boolean;
  /** Their team's court, named, when the rosters are confirmed and they are on one. */
  afternoon?: { court: CourtId; teamName: string };
  /**
   * Say the convention in general rather than naming a court — the rosters are
   * not confirmed, so which team they are in is not reliably known.
   */
  afternoonGeneral: boolean;
}

export interface PublicSearchResult {
  cards: PublicCard[];
  /**
   * Divisions running on paper. **Only the offline ones**, where every other
   * public page lists every reason a division is missing. A searcher who typed
   * their own name and got nothing needs "check at the court" and is not served
   * by fifteen lines about divisions that were cancelled or not drawn — those
   * belong on `/brackets`, which is a list of divisions and where somebody is
   * looking for one.
   */
  notices: PublicNotice[];
  /** Fewer than two characters: the page shows its prompt rather than "none". */
  tooShort: boolean;
  /** More matched than are returned. */
  truncated: boolean;
  /**
   * Whether a person's own name may resolve to their team.
   *
   * Surfaced so the page can say *why* a team is absent from a person's results
   * rather than leaving them to conclude their team has no matches. Off is a
   * working state — team names and dojos still find team matches.
   */
  rostersConfirmed: boolean;
}

/** A dojo search can hit a whole club; a page cannot usefully render all of it. */
const MAX_CARDS = 40;

/**
 * The matching rule is `publicMatchesPerson` in `lib/publication.ts`,
 * deliberately.
 *
 * It sits beside `publicName` and `mayMatchFullName` because it is those rules
 * seen from the other side — they decide what a stranger may read, it decides
 * what a stranger may *ask about* — and because `lib/publication.ts` is pure,
 * so `npm run verify:publication` can assert that a **child's** hidden given
 * name is never matched. A private copy in this file would be a second opinion
 * about privacy that no verify script could reach.
 *
 * an adult's full name is matched though it is not printed,
 * and that asymmetry is the whole of the rule: abbreviating everybody for room
 * on a phone must not quietly delete a search that already worked, and a child
 * was never searchable by given name to begin with.
 */

/**
 * How far off the next match is, in matches and in divisions.
 *
 * **Counts, deliberately, where the schedule has a clock.** `projectSchedule`
 * can put a wall-clock estimate on any match and `/schedule` prints one, but
 * on a card whose only job is *am I up next* a wrong minute is worse than no
 * minute — somebody reads 11:20, goes to find coffee, and the hall is twenty
 * minutes ahead. A count degrades honestly: when the hall runs late it is
 * still true, and it is checkable by looking at the court. `/schedule` keeps
 * the clock and this page does not carry one.
 *
 * The arithmetic is `queuePosition` in the pure `lib/court-queue.ts`, which is
 * where a court's running order is already reasoned about and where
 * `verify:scoring` can reach it.
 *
 * Counted over *every* match on the court, not only the ones from divisions the
 * visitor may see. The court runs what the court runs, and a count that skipped
 * an unpublished division would send somebody to stand around too early. It
 * leaks nothing: these are numbers, never names.
 */

// ─────────────────────────────────────────────────────────────────────────────
// The read
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How the page asked. One of three, never a mixture.
 *
 * `pick` and `dojo` exist because free text could not answer seven
 * people in the sample draw are published as some form of "Kim", across six
 * divisions and five clubs, and three of them are youth entries reading "R.
 * Kim", "W. Kim" and "A. Kim". No spelling of a *query* separates those. Only
 * choosing one of them does, which is why the page now offers the list and
 * sends back an identity rather than a string.
 *
 * `q` stays because a URL is a thing people share and a QR code is a thing
 * people print. `/next?q=oda` still has to work in a year's time.
 */
export type PublicSelection = {
  /** Free text, matched as before. */
  q?: string;
  /** `divisionId:entrantId` — one entrant, chosen from the list. */
  pick?: string;
  /** A club's printed abbreviation, chosen from the list. */
  dojo?: string;
};

/**
 * Every competitor, team or club the page asked about, with what each of them
 * is doing next.
 *
 * Gated by `published.brackets` — the same switch as the draws it reads, and no
 * switch of its own. A page that cannot show anything the brackets switch is
 * not already showing does not need a second control an organizer has to
 * remember at seven in the morning.
 */
export async function searchPublicMatches(
  context: ProgramContext,
  selection: PublicSelection | string
): Promise<PublicSearchResult> {
  const { year, divisions, published } = context;
  const rostersConfirmed = Boolean(published.teamRostersConfirmed);
  const asked: PublicSelection = typeof selection === "string" ? { q: selection } : selection;
  const query = searchKey(asked.q ?? "");

  const empty = { cards: [], notices: [], truncated: false, rostersConfirmed };
  if (!published.brackets) return { ...empty, tooShort: false };
  // Only free text has a length floor. A pick and a club come off a list this
  // file produced, so they are either an identity it knows or nothing at all.
  if (!asked.pick && !asked.dojo && query.length < SEARCH_MIN_LENGTH) {
    return { ...empty, tooShort: true };
  }

  const [brackets, matches, schedule, dojos, index] = await Promise.all([
    getBrackets(year),
    getMatches(year),
    getSchedule(year),
    getDojos(year),
    getNameIndex(context),
  ]);

  const { shown, notices } = forPublic({
    surface: "brackets",
    published,
    divisions,
    bracketStatuses: Object.fromEntries(brackets.map((b) => [b.divisionId, b.status])),
  });

  // A club is searchable by its full name as well as by the three letters the
  // program prints — somebody who knows they are "Bayside Kenyukai" should not
  // have to know they are "AKC". Resolved to a name per abbreviation, because
  // the abbreviation is the only club field a bracket entrant carries.
  const clubName = new Map(dojos.map((d) => [d.abbrev || d.name, d.name]));

  const byCourt = new Map<CourtId, Match[]>();
  for (const match of matches) {
    const court = whereToStand(match).court;
    byCourt.set(court, [...(byCourt.get(court) ?? []), match]);
  }
  for (const [court, own] of byCourt) byCourt.set(court, own.sort(courtOrder(schedule, court)));

  const bracketFor = new Map(brackets.map((b) => [b.divisionId, b]));
  const publishedName = (division: Division, entrant: BracketEntrant) =>
    division.kind === "team" ? entrant.label : index.short(entrant.label);

  const hits: Hit[] = [];

  /** Everybody with a seat in a published draw, so the referee sweep can skip them. */
  const drawn = new Set<string>();

  for (const division of shown) {
    const bracket = bracketFor.get(division.id);
    if (!bracket) continue;

    for (const entrant of bracket.entrants) {
      if (entrant.registrationId) drawn.add(entrant.registrationId);
      const name = publishedName(division, entrant);

      // An identity, chosen off the list this file produced. Exact, and the
      // only mode that can tell three youth Kims apart.
      if (asked.pick) {
        if (asked.pick === `${division.id}:${entrant.id}`) {
          // A picked *person* has unambiguously been asked about by name, which
          // is what the team link is gated on. A picked team has not.
          hits.push({ division, entrant, name, byName: division.kind !== "team" });
        }
        continue;
      }

      // A club, chosen off the list. Exact on the abbreviation rather than
      // matched, so "RVS" cannot drag in a club whose code merely starts the
      // same way — and the club's own teams by their printed names, which is
      // how "AKC/BAY" belongs to both.
      if (asked.dojo) {
        const isMember = entrant.dojoAbbrev === asked.dojo;
        const isTheirTeam = division.kind === "team" && publicMatches(name, searchKey(asked.dojo));
        if (isMember || isTheirTeam) hits.push({ division, entrant, name, byName: false });
        continue;
      }

      // The given name this page no longer prints, for an adult only.
      // `mayMatchFullName` is the whole of that rule and it is false for a
      // child, whose hidden half stays unreachable.
      const full = mayMatchFullName({ kind: division.kind, division })
        ? entrant.label
        : undefined;

      // Name and club in one string, so "lee bay" and "kenyukai lee" both work
      // — `termsMatch` asks only that every word typed prefixes some word here,
      // in any order. Every part of the *published* form is on the card.
      const withClub = (person: string) =>
        `${person} ${entrant.dojoAbbrev} ${clubName.get(entrant.dojoAbbrev) ?? ""}`;

      // Kept apart from the combined test because only a *name* may pull in a
      // team: somebody who typed a club has not asked for every member's team,
      // and the club's teams are already reachable by their own printed names.
      const byName = publicMatchesPerson({ published: name, ...(full ? { full } : {}) }, query);
      const anywhere = publicMatchesPerson(
        { published: withClub(name), ...(full ? { full: withClub(full) } : {}) },
        query
      );
      if (byName || anywhere) {
        hits.push({ division, entrant, name, byName });
      }
    }
  }

  // The person→team link, and the only thing `teamRostersConfirmed` gates.
  //
  // Team sheets carry placeholder names until an organizer has checked them, so
  // resolving "K. Oda" to a team through `Team.members` is resolving it through
  // data that may not be about K. Oda at all — and sending somebody to the wrong
  // court is worse than sending them nowhere. Naming the team itself is never
  // gated: "AKC A" is a club and a letter, it is printed on the sheet, and it
  // does not depend on a roster being right.
  //
  // Note what is *not* used: `Team.dojoIds`, which is derived from membership
  // and is therefore exactly as unreliable as the link this guards. A club
  // search reaches a team through the team's own printed name instead, which is
  // trustworthy on any day.
  if (rostersConfirmed) {
    const named = hits.filter((h) => h.byName && h.entrant.registrationId);
    if (named.length) {
      const teamOf = await teamByRegistration(year);
      const already = new Set(hits.map((h) => `${h.division.id}:${h.entrant.id}`));

      for (const hit of named) {
        const link = teamOf.get(hit.entrant.registrationId as string);
        if (!link) continue;
        const { teamId, position } = link;

        for (const division of shown) {
          const entrant = bracketFor.get(division.id)?.entrants.find((e) => e.teamId === teamId);
          if (!entrant) continue;
          if (already.has(`${division.id}:${entrant.id}`)) continue;
          already.add(`${division.id}:${entrant.id}`);
          hits.push({
            division,
            entrant,
            name: publishedName(division, entrant),
            byName: false,
            // The person who put this card on the page, so it can say so. A team
            // found by its own name has nobody to name and carries nothing.
            viaCompetitor: hit.name,
            /**
             * Which position they fight, when a court table has transcribed
             * the lineup.
             *
             * Only ever on a card reached *by that person's name*: it says
             * "you fight Chuken", and a team card found by searching "AKC"
             * has no "you" to be about. Absent almost always, and the card is
             * complete without it.
             */
            ...(position ? { position } : {}),
          });
        }
      }
    }
  }

  // ── Refereeing ────────────────────────────────────────────────────────────

  const panel = await shinpanByRegistration(context);

  /**
   * Where a person's team plays, named — the afternoon convention made concrete.
   *
   * Only possible with the rosters confirmed, and only then is it printed. The
   * team's court is read off the team's own matches rather than its division's
   * court list, because a team division with splits runs on more than one and
   * "Court A or B" is not an answer somebody can walk to.
   */
  const teamCourtOf = new Map<string, { court: CourtId; teamName: string }>();
  if (rostersConfirmed && panel.size) {
    const teamOf = await teamByRegistration(year);
    const entrantOfTeam = new Map<string, { division: Division; entrant: BracketEntrant }>();
    for (const division of shown) {
      if (division.kind !== "team") continue;
      for (const entrant of bracketFor.get(division.id)?.entrants ?? []) {
        if (entrant.teamId) entrantOfTeam.set(entrant.teamId, { division, entrant });
      }
    }

    for (const registrationId of panel.keys()) {
      const teamId = teamOf.get(registrationId)?.teamId;
      const seat = teamId ? entrantOfTeam.get(teamId) : undefined;
      if (!seat) continue;
      const theirs = matches.find(
        (m) =>
          m.divisionId === seat.division.id &&
          (m.red.entrantId === seat.entrant.id || m.white.entrantId === seat.entrant.id)
      );
      if (!theirs) continue;
      teamCourtOf.set(registrationId, {
        court: whereToStand(theirs).court,
        teamName: publishedName(seat.division, seat.entrant),
      });
    }
  }

  const dutyFor = (registrationId: string | undefined): PublicShinpanDuty | undefined => {
    const duty = registrationId ? panel.get(registrationId) : undefined;
    if (!duty?.court) return undefined;
    // Which of the two sentences, decided by `afternoonDuty` in
    // `lib/publication.ts` rather than here — it is a publication rule, and it
    // is the only way the rosters-off branch gets checked without switching a
    // live setting off.
    const said = afternoonDuty(rostersConfirmed, teamCourtOf.get(registrationId ?? ""));
    return {
      court: duty.court,
      shunin: duty.role === "shinpan-shunin" || duty.role === "shinpan-cho",
      ...(said.kind === "named" ? { afternoon: said.team } : {}),
      afternoonGeneral: said.kind === "general",
    };
  };

  /**
   * Referees who are not in any published draw, added to the same result set.
   *
   * They are matched on the same published strings as everybody
   * else — their name and their club — and never on anything `/shinpan` does
   * not already print. Skipped entirely when `published.shinpan` is off,
   * because then `panel` is empty and there is nobody here to find.
   *
   * **Abbreviated here and named in full on `/shinpan`**, which is the
   * organizer's decision of 2026-08-27 rather than an inconsistency. A panel
   * list is read across a hall and has always carried a sensei's whole name;
   * this page is a list of people mixed in with competitors, and one form for
   * every row is what makes it scannable. A referee is an adult, so the full
   * name stays searchable either way.
   */
  const refereeHits: Shinpan[] = [];
  for (const [registrationId, duty] of panel) {
    if (drawn.has(registrationId)) continue;
    const full = shinpanName(duty);
    const name = index.short(full);
    const club = duty.dojoAffiliation ?? "";

    if (asked.pick) {
      if (asked.pick === `shinpan:${registrationId}`) refereeHits.push(duty);
      continue;
    }
    if (asked.dojo) {
      if (club === asked.dojo) refereeHits.push(duty);
      continue;
    }
    if (publicMatchesPerson({ published: `${name} ${club}`, full: `${full} ${club}` }, query)) {
      refereeHits.push(duty);
    }
  }

  const cards = [
    ...hits.map((hit) => buildCard(hit, matches, byCourt, dutyFor, index)),
    ...refereeHits.map((duty) => refereeCard(duty, dutyFor, index)),
  ].slice(0, MAX_CARDS);

  return {
    cards,
    // Offline only — see `PublicSearchResult.notices`.
    notices: notices.filter((n) => n.offline),
    tooShort: false,
    truncated: hits.length + refereeHits.length > MAX_CARDS,
    rostersConfirmed,
  };
}

/**
 * The referees a visitor may be told about, by registration id.
 *
 * Empty unless `published.shinpan` is on. That switch's entire job is
 * publishing who is refereeing and where, and `/shinpan` already prints exactly
 * these two facts for all seventy-two — so this is that page's data reaching a
 * second surface, and it must answer to the same switch. Tying it to `brackets`
 * instead would publish the panel through a side door.
 *
 * Excluded referees and anyone without a court are dropped here rather than
 * later: "you are on the panel" with no court to stand on is not an answer, and
 * somebody marked excluded is not refereeing at all.
 */
export async function shinpanByRegistration(
  context: ProgramContext
): Promise<Map<string, Shinpan>> {
  if (!context.published.shinpan) return new Map();
  try {
    const list = await getShinpan(context.year);
    return new Map(
      list.filter((s) => !s.excluded && s.court).map((s) => [s.id, s])
    );
  } catch {
    // A failed read means no duty shown, which is the same as not being on a
    // panel — a card without the line is still a correct card.
    return new Map();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// The lists the page offers
// ─────────────────────────────────────────────────────────────────────────────
