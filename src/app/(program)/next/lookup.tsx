"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { Combobox } from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import type {
  PublicCard,
  PublicOption,
  PublicSearchOptions,
  PublicSearchResult,
  PublicSelection,
} from "@/lib/program-search";
import { CourtBadge, Empty, Notices } from "../program-chrome";

/** an earlier tournament app's interval, and the same reason: under the time it takes to cross a hall. */
const POLL_MS = 30_000;

/**
 * Three lists, and what the one they chose from is doing next.
 *
 * the reason it replaced a single search box: *"when I search
 * kim right now it gives me a bunch of different ppl which isn't useful"*.
 * Seven entrants in the sample draw are published as some form of "Kim" across
 * six divisions and five clubs, and three of those are youth entries reading
 * "R. Kim", "W. Kim" and "A. Kim". **No spelling of a query separates those** —
 * the abbreviation is doing exactly the job asked it to do. What
 * separates them is being shown the seven and choosing, which is a list rather
 * than a search.
 *
 * So each control is a combobox — a text box you type into that filters a list
 * you pick from — rather than either a plain select (two hundred names on a
 * phone wheel) or a plain search (what was there, and what did not work). The
 * typing is not lost; it is what filters the list.
 *
 * The only client component under `(program)`. Every other public page is
 * server-rendered with no JavaScript, which is right for a page whose content
 * changes twice a year and wrong for one somebody leaves open in a hall.
 */
export function Lookup({
  options,
  initialSelection,
  initialResult,
}: {
  options: PublicSearchOptions;
  initialSelection: PublicSelection;
  initialResult: PublicSearchResult;
}) {
  const router = useRouter();
  const [result, setResult] = React.useState(initialResult);
  const [loading, setLoading] = React.useState(false);

  const [dojo, setDojo] = React.useState<string | null>(initialSelection.dojo ?? null);
  const [pick, setPick] = React.useState<string | null>(initialSelection.pick ?? null);
  /**
   * Free text, and only ever from a `?q=` link.
   *
   * A shared URL and a printed QR code both outlive a redesign, so `/next?q=oda`
   * still has to answer. It seeds nothing and is cleared by the first pick —
   * the controls are the way in now, and this is the door that was already open.
   */
  const [freeText, setFreeText] = React.useState(initialSelection.q ?? "");

  const selection: PublicSelection = React.useMemo(
    () => (pick ? { pick } : dojo ? { dojo } : freeText ? { q: freeText } : {}),
    [pick, dojo, freeText]
  );

  // What `result` is an answer to. Without this a slow reply for one selection
  // overwrites a fast one for the next, and the reader watches their own card
  // disappear a second after it arrives.
  const answering = React.useRef(JSON.stringify(selection));

  const fetchFor = React.useCallback(async (asked: PublicSelection) => {
    const token = JSON.stringify(asked);
    answering.current = token;

    const params = new URLSearchParams();
    if (asked.pick) params.set("pick", asked.pick);
    else if (asked.dojo) params.set("dojo", asked.dojo);
    else if (asked.q) params.set("q", asked.q);
    else {
      setResult((prev) => ({ ...prev, cards: [], tooShort: true, truncated: false }));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/live/matches?${params}`);
      if (!res.ok) return;
      const json = (await res.json()) as PublicSearchResult;
      if (answering.current === token) setResult(json);
    } catch {
      // Wifi in a hall. Keep what is on screen and try again on the next tick —
      // a stale card with a court on it beats an error message.
    } finally {
      if (answering.current === token) setLoading(false);
    }
  }, []);

  const first = React.useRef(true);

  // A choice: fetch it, and put it in the address bar so the page can be
  // shared, reloaded, or opened again from history.
  React.useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }

    void fetchFor(selection);

    const params = new URLSearchParams();
    if (selection.pick) params.set("pick", selection.pick);
    else if (selection.dojo) params.set("dojo", selection.dojo);
    else if (selection.q) params.set("q", selection.q);
    router.replace(params.toString() ? `/next?${params}` : "/next", { scroll: false });
  }, [selection, fetchFor, router]);

  // Polling: the same selection, again, forever. Rescheduled after each reply
  // rather than on an interval, so a slow response cannot stack requests up
  // behind itself.
  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (cancelled) return;
      if (selection.pick || selection.dojo || selection.q) await fetchFor(selection);
      if (!cancelled) timer = setTimeout(tick, POLL_MS);
    };

    timer = setTimeout(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selection, fetchFor]);

  /**
   * The club narrows the other two lists.
   *
   * This is the actual answer to the seven Kims: a competitor always knows
   * their own club, and choosing it leaves two. Nothing is *hidden* by it —
   * clearing the club puts everybody back — so it is a shortcut rather than a
   * gate, which is why it does not need explaining on the page.
   */
  const people = React.useMemo(
    () => (dojo ? options.people.filter((p) => p.dojoAbbrev === dojo) : options.people),
    [options.people, dojo]
  );
  const teams = React.useMemo(
    () => (dojo ? options.teams.filter((t) => t.dojoAbbrev === dojo) : options.teams),
    [options.teams, dojo]
  );

  const optionByKey = React.useMemo(
    () => new Map([...options.people, ...options.teams].map((o) => [o.key, o])),
    [options.people, options.teams]
  );
  const picked = pick ? (optionByKey.get(pick) ?? null) : null;
  const pickedPerson = picked && people.some((p) => p.key === picked.key) ? picked : null;
  const pickedTeam = picked && teams.some((t) => t.key === picked.key) ? picked : null;

  const dojoRow = options.dojos.find((d) => d.abbrev === dojo) ?? null;
  const chosen = Boolean(pick || dojo || freeText);

  /**
   * Choose one entrant — from either dropdown, or by tapping their card.
   *
   * The card and the dropdown are the same act and must stay the same act, so
   * both come through here rather than each calling `setPick`.
   *
   * The club is cleared when it would hide what was just chosen. That only
   * happens from a card: a team like "AKC/BAY" is listed under one club's
   * search by its printed name while carrying another's abbreviation, so
   * tapping it while filtered to the first would leave the team box unable to
   * show what the page is plainly displaying. Clearing the filter that excluded
   * them is the honest resolution — they have already said who they are, and
   * the narrowing has done its job.
   */
  const selectEntrant = React.useCallback(
    (key: string | null) => {
      setPick(key);
      // The link that brought them here has been superseded by a choice. Left
      // set, it would be what "Start again" fell back to — which is not what
      // starting again means.
      setFreeText("");
      if (!key) return;
      const option = optionByKey.get(key);
      if (option && dojo && option.dojoAbbrev !== dojo) setDojo(null);
    },
    [optionByKey, dojo]
  );

  /**
   * Whether a card stands for a choice still to be made.
   *
   * A club's seventeen cards are a list to pick from; the one card you get
   * after picking is an answer, and an answer that reloads itself when tapped
   * is a page that feels broken.
   */
  const browsing = !pick && result.cards.length > 1;

  return (
    <div className="space-y-5">
      {/*
        Two steps, not three fields.

        Three equal boxes in a row read as a form to be filled in, and this one
        must not be: the dojo is optional and narrows, and then it is name *or*
        team — never both, because one `pick` cannot be two people. Laid out as
        a numbered narrowing step above a numbered either/or, with the word "or"
        between the two boxes rather than only implied by them.
      */}
      <div className="space-y-4 rounded-lg border bg-card p-4">
        <div className="space-y-1.5">
          <Step n={1} label="Your dojo" hint="Optional — narrows the lists below" />
          <Combobox
            aria-label="Your dojo"
            className="h-12 max-w-sm text-base"
            placeholder="Any dojo"
            emptyMessage="No dojo matches"
            value={dojoRow}
            items={options.dojos}
            itemToStringLabel={(d) => `${d.name} (${d.abbrev})`}
            onValueChange={(next) => {
              setDojo(next?.abbrev ?? null);
              // A pick from another club would contradict the club now chosen.
              if (next && picked && picked.dojoAbbrev !== next.abbrev) setPick(null);
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Step n={2} label="A name, or a team" hint="Either one" />

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            <div className="flex-1">
              <Combobox
                aria-label="Your name"
                className="h-12 w-full text-base"
                placeholder={dojo ? `Anyone from ${dojo}` : "Your name"}
                emptyMessage="Nobody matches"
                value={pickedPerson}
                items={people}
                itemToStringLabel={labelOf}
                onValueChange={(next) => selectEntrant(next?.key ?? null)}
              />
            </div>

            <span className="shrink-0 text-center text-xs font-medium tracking-wide text-muted-foreground uppercase">
              or
            </span>

            <div className="flex-1">
              <Combobox
                aria-label="Your team"
                className="h-12 w-full text-base"
                placeholder={teams.length ? "Your team" : "No teams drawn"}
                emptyMessage="No team matches"
                disabled={teams.length === 0}
                value={pickedTeam}
                items={teams}
                itemToStringLabel={labelOf}
                onValueChange={(next) => selectEntrant(next?.key ?? null)}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        {loading && (
          <span className="flex items-center gap-1.5">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            Checking
          </span>
        )}
        {chosen && (
          <button
            type="button"
            onClick={() => {
              setPick(null);
              setDojo(null);
              setFreeText("");
              router.replace("/next", { scroll: false });
            }}
            className="underline underline-offset-4 hover:text-foreground"
          >
            Start again
          </button>
        )}
      </div>

      <Notices notices={result.notices} />

      {!chosen ? (
        <Prompt />
      ) : result.cards.length === 0 ? (
        <NoneFound />
      ) : (
        <div className="space-y-4">
          {browsing && (
            <p className="text-sm text-muted-foreground">
              {result.cards.length} from {dojoRow?.name ?? "that search"}.{" "}
              <span className="text-foreground">Tap whichever one is you</span> to see just theirs.
            </p>
          )}
          {result.cards.map((card) => (
            <Card
              key={card.key}
              card={card}
              {...(browsing ? { onSelect: selectEntrant } : {})}
            />
          ))}
          {result.truncated && (
            <p className="text-sm text-muted-foreground">
              Only the first {result.cards.length} are shown. Pick your own name to see just yours.
            </p>
          )}
          {!result.rostersConfirmed && (
            <p className="text-xs text-muted-foreground">
              Team matches are not listed under a person&rsquo;s name yet. Pick your team above to
              find them.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * `"R. Kim · BAY · Freshman Youth"`.
 *
 * The club and the division are not decoration. Three of those seven Kims are
 * published as an initial and a surname, so the name alone puts the reader back
 * where started; the club is what tells them apart and the division
 * confirms it. Folded into the one string the combobox filters on, which has a
 * useful second effect — typing "bay" narrows the name list too.
 */
function labelOf(option: PublicOption): string {
  return [option.name, option.dojoAbbrev, option.divisionName].filter(Boolean).join(" · ");
}

/**
 * A numbered heading over a control.
 *
 * Numbered because the two steps are not equal and the old three-in-a-row
 * layout said they were: the club narrows, and then you choose. Not a `<label>`
 * — the comboboxes carry their own `aria-label`, and wrapping two of them in
 * one label would tell a screen reader they are the same field.
 */
function Step({ n, label, hint }: { n: number; label: string; hint: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="flex size-5 shrink-0 translate-y-0.5 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
        {n}
      </span>
      <span className="min-w-0">
        <span className="text-sm font-medium">{label}</span>{" "}
        <span className="text-xs text-muted-foreground">— {hint}</span>
      </span>
    </div>
  );
}

/**
 * What the page says before anybody has chosen.
 *
 * **The surname line is load-bearing, and it was wrong once.** It read *"Youth
 * competitors are listed by surname and a first initial"*, which says two
 * false things at once. `nameIndex()` abbreviates **everybody** — — so that is
 * not a youth rule, it is the rule. And it implied that the abbreviation is
 * why you must search a surname, which is only true for children:
 * `publicMatchesPerson` compares the published string *and* the full name
 * behind it, and `mayMatchFullName` supplies that second string for adults and
 * teams but never for a minor.
 *
 * So the accurate pair of facts is: everyone is *displayed* short, and only a
 * child is *searchable* short. The distinction matters to the person reading
 * it — an adult who types "Kenji" will find themselves, and a parent who types
 * it will not, and the old sentence told both of them the wrong thing.
 *
 * The reason for the second half is unchanged: matching a child's hidden given
 * name would turn this page into a way to confirm which children are entered
 * to anyone who guesses one. See `publicMatches`.
 */
function Prompt() {
  return (
    <div className="border border-dashed p-8 text-center">
      <p className="font-medium">Who are you looking for?</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
        Pick your dojo, then a name or a team.
      </p>
      <p className="mx-auto mt-3 max-w-md text-xs text-muted-foreground">
        Everyone is listed by surname and an initial — &ldquo;K. Oda&rdquo;. Adults can also be
        found by their full first name; children can only be found by surname.
      </p>
    </div>
  );
}

function NoneFound() {
  return (
    <Empty>
      Nothing to show for that yet. A draw only appears here once the organizers have published it —{" "}
      <Link href="/brackets" className="underline underline-offset-4">
        the published divisions are here
      </Link>
      .
    </Empty>
  );
}

/**
 * One competitor or team, in one division.
 *
 * **Its header is a button while a choice is still open**, so tapping a card in
 * a club's list does exactly what choosing that person from the dropdown does —
 * the two are one act, routed through `selectEntrant`. Only the header, not the
 * whole card: the match rows underneath carry their own meaning and a button
 * wrapping the lot would announce the entire card as one control.
 *
 * The division link becomes plain text in that state. A link inside a button is
 * invalid, and the choice matters more than the shortcut while there is still a
 * choice to make — once one card is left, the link comes back.
 */
function Card({ card, onSelect }: { card: PublicCard; onSelect?: (key: string) => void }) {
  const identity = (
    <>
      <div className="min-w-0">
        <p className={cn("font-semibold", card.withdrawn && "line-through opacity-70")}>
          {card.name}
        </p>
        {/*
          A referee who entered nothing carries "Refereeing" where a competitor
          carries a division — which is right in the dropdown, where it says why
          they are on the list, and repetition on the card, where the block below
          is headed the same word. So here they get their club or nothing, and
          the duty block does the talking.
        */}
        {card.refereeOnly ? (
          card.dojoAbbrev ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{card.dojoAbbrev}</p>
          ) : null
        ) : (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {card.dojoAbbrev ? `${card.dojoAbbrev} · ` : ""}
            {onSelect || !card.divisionId ? (
              card.divisionName
            ) : (
              <Link href={`/brackets/${card.divisionId}`} className="underline underline-offset-4">
                {card.divisionName}
              </Link>
            )}
          </p>
        )}
        {card.viaCompetitor && (
          <p className="mt-1 text-xs text-muted-foreground">
            Your team, from {card.viaCompetitor}.
            {/*
              Which bout is theirs, once a court table has transcribed the
              lineup. Usually absent, because typing one
              is optional and a busy court will skip it; the card has always
              read correctly without it and still does.

              Worth the line when it is there: "your team is on court C" leaves
              somebody watching four bouts to find out whether the fifth is
              theirs, and this answers it.
            */}
            {card.position && (
              <>
                {" "}
                <span className="font-medium text-foreground">
                  You fight {card.position}.
                </span>
              </>
            )}
          </p>
        )}
      </div>
      {!card.refereeOnly && (
        <p className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
          {card.done.length} played · {card.remaining} to go
        </p>
      )}
    </>
  );

  const headerLayout = "flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-1 p-4";

  return (
    <article className="overflow-hidden rounded-lg border bg-card">
      {onSelect ? (
        <button
          type="button"
          onClick={() => onSelect(card.key)}
          aria-label={`Show only ${card.name}, ${card.dojoAbbrev}, ${card.divisionName}`}
          className={cn(
            headerLayout,
            "border-b bg-muted/40 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          )}
        >
          {identity}
        </button>
      ) : (
        <header className={cn(headerLayout, "border-b bg-muted/40")}>{identity}</header>
      )}

      {card.refereeOnly ? null : card.withdrawn ? (
        <p className="p-4 text-sm text-muted-foreground">Not fighting.</p>
      ) : card.next ? (
        <Next next={card.next} />
      ) : (
        <p className="p-4 text-sm text-muted-foreground">
          {card.done.length
            ? "Nothing left to fight in this division."
            : "Drawn, but no match has been scheduled yet."}
        </p>
      )}

      {card.shinpan && <Duty duty={card.shinpan} />}

      {card.done.length > 0 && <Done done={card.done} />}
    </article>
  );
}

/**
 * The callout the page exists for.
 *
 * A count of matches ahead rather than a clock time — a wrong minute sends
 * somebody for coffee, and "4 matches ahead" stays true when the hall runs
 * late. The move notice names both courts, because somebody holding a sheet
 * that says C must be told it went to B rather than quietly shown a different
 * letter.
 */
function Next({ next }: { next: NonNullable<PublicCard["next"]> }) {
  return (
    <div className={cn("space-y-1.5 border-b p-4", next.live ? "bg-primary/10" : "bg-background")}>
      <div className="flex flex-wrap items-center gap-2">
        {next.live ? (
          <span className="flex items-center gap-1.5 text-sm font-semibold text-primary">
            <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden />
            On court now
          </span>
        ) : (
          <span className="text-sm font-semibold">Next match</span>
        )}
        <CourtBadge court={next.court} />
        <span className="font-mono text-xs text-muted-foreground">{next.code}</span>
      </div>

      {next.opponentPending ? (
        // Nobody is in the other seat yet. Naming what fills it is more use than
        // an em dash: it is the match to go and watch.
        <p className="text-sm text-muted-foreground">
          waiting on <strong className="font-medium text-foreground">{next.opponentPending}</strong>
        </p>
      ) : (
        <p className="text-sm">
          against <strong className="font-semibold">{next.opponent}</strong>
        </p>
      )}

      {!next.live && (
        <p className="text-xs text-muted-foreground">
          {next.ahead === 0
            ? "You are next on this court."
            : `${next.ahead} ${next.ahead === 1 ? "match" : "matches"} ahead of you on this court.`}
          {/* A match count is exact and hard to picture; the
              division count is the same wait in the unit the hall announces
              in. Only present before their own division has begun. */}
          {next.divisionsAhead
            ? ` ${next.divisionsAhead} ${
                next.divisionsAhead === 1 ? "division" : "divisions"
              } still to play before yours.`
            : ""}
        </p>
      )}

      {next.moveNotice && <p className="text-xs font-medium text-primary">{next.moveNotice}</p>}
    </div>
  );
}

/**
 * Where they are refereeing, and the sentence that stops an argument.
 *
 * **The caveat is the point, not politeness.** The organizer's reason for
 * asking for this: *"you'll be surprised by how often ppl push back on court
 * managers"*. So the afternoon line always ends by saying who decides, and it
 * says it whether or not a court could be named — a printed court that somebody
 * treats as outranking the person running the court is worse than no line.
 *
 * The morning court is `Shinpan.court`, an assignment. The afternoon is a
 * convention `shinpan-admin.ts` already states — whoever is in a team referees
 * where their team plays — and is named only when the rosters are confirmed.
 */
function Duty({ duty }: { duty: NonNullable<PublicCard["shinpan"]> }) {
  return (
    <div className="space-y-1.5 border-t bg-muted/30 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Shinpan</span>
        <CourtBadge court={duty.court} />
        {duty.shunin && (
          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-xs font-medium text-primary">
            shunin
          </span>
        )}
      </div>

      {duty.afternoon ? (
        <p className="text-sm">
          In the afternoon, on{" "}
          <strong className="font-semibold">court {duty.afternoon.court}</strong> — where{" "}
          {duty.afternoon.teamName} plays.
        </p>
      ) : duty.afternoonGeneral ? (
        <p className="text-sm text-muted-foreground">
          If you are on a team, you referee on your team&rsquo;s court in the afternoon.
        </p>
      ) : null}

      {/*
        Softened on 2026-08-23: this read "— they have the final say", which the
        organizer found too aggressive. The instruction survives; the assertion
        of authority over the reader does not.
      */}
      <p className="text-xs text-muted-foreground">Unless a court manager asks you otherwise.</p>
    </div>
  );
}

function Done({ done }: { done: PublicCard["done"] }) {
  return (
    <ul className="divide-y">
      {done.map((match) => (
        <li key={match.code} className="flex items-center gap-3 p-3 text-sm">
          <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">
            {match.code}
          </span>
          <span className="min-w-0 flex-1 break-words">{match.opponent}</span>
          {match.walkover && (
            <span className="shrink-0 text-xs text-muted-foreground">walkover</span>
          )}
          <span
            className={cn(
              "shrink-0 text-xs font-semibold tabular-nums",
              match.outcome === "won" && "text-primary",
              match.outcome !== "won" && "text-muted-foreground"
            )}
          >
            {match.outcome === "won" ? "Won" : match.outcome === "lost" ? "Lost" : "Draw"}
            {match.score ? ` ${match.score}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
