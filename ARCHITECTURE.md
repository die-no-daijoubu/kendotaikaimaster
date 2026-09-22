# Architecture

A map of the repository: what is pure and what is request-bound, which module
owns which decision, and the handful of predicates that are deliberately
single-sourced. This is the file meant to stop you writing a second `teamCap` because you did
not know the first one existed. Read [README.md](README.md) to get running and
[docs/TRAPS.md](docs/TRAPS.md) for the mistakes that have already cost someone a
day; this file does not repeat either.

---

## A note on what the comments do not cite

Comments throughout explain *why* a rule exists. None of them points at a
ticket, a numbered request or a planning document, and that is deliberate.

The argument for a citation is that the same marker appearing in five files is
the cheapest way to say that five decisions are one decision. It only holds for
a reader who can look the marker up, and a reader of this repository cannot.
What it produces instead is prose gesturing at an authority nobody outside has
access to. So the reasoning is written out instead, which was always the part
worth having.

**Do not add one.** If a decision needs justifying, the justification goes in
the comment. If two decisions are the same decision, say so and name the other
file. `npm run verify:clean` fails on a citation, so this is checked rather
than asked for.

---

## The shape of the app

```
src/app/               Next.js App Router — every route
  (program)/            the public pages: /divisions, /officials, /schedule,
                         /archive(+[year]), /participants, /shinpan, /next,
                         /brackets(+[divisionId]), /results. A route group, so
                         they share one header/menu. `/` is app/page.tsx and
                         sits outside it — it keeps its own hero and renders the
                         same menu components. `/about` is a redirect to `/`:
                         the two pages merged, and the sections live in
                         components/event-details/. Server components, with
                         one exception — program-menu.tsx is "use client" for
                         usePathname. No page passes anything to it but link
                         labels, so a stored document still cannot reach a
                         browser as serialized props
    modules/             the modules demo — one piece of the app working on
                         its own. Inside the route group for its header and
                         deliberately absent from its menu. page.tsx,
                         modules-form.tsx (client), actions.ts (the one Server
                         Function in the app with no guard, because it reads
                         and writes nothing) and template/route.ts, which
                         hands out the empty workbook and the filled sample
  admin/                 the organizer app — dashboard, config, pricing,
                         divisions, dojos, teams, registrations(+[id], new,
                         export), brackets, schedule, matches, shinpan,
                         meals, check-in(+[checkpointId]), results, settings,
                         users, changelog, info, mail-preview
    brackets/            the one screen split across files rather than one
                         component, because it outgrew the 800-line ceiling:
                         page.tsx (server: builds every BracketRow) →
                         brackets-board.tsx (the division list) →
                         division-draw.tsx (the opened panel) →
                         seeding-list.tsx + bracket-tree.tsx (its two views).
                         board-types.ts holds what the server hands over and
                         imports no component, which is what lets the server
                         page and tie-settler.tsx share `BracketRow` and
                         `BoardGroupTie` without a cycle. row-actions.tsx,
                         on-paper.tsx, withdraw-entrant.tsx, tie-settler.tsx
                         and board-pills.tsx are the pieces hung off those
  api/                   auth/session, geo/address, payments/{create-order,
                         capture,webhook} — Server Functions are public POST
                         endpoints routed to wherever they are declared, which
                         is why every one re-checks its own guard
  register/               the public form, checkout/[cartId],
                         confirmation/[cartId], manage(+[id]), sign-in(+continue).
                         The form is five steps since 2026-08-27
                         and is split the way /admin/brackets is:
                         registration-form.tsx is the shell — state, the step
                         machine, the submit — and step-dojo, step-people,
                         step-food, step-waiver and step-review are the steps.
                         form-chrome.tsx holds the progress rail, the error list
                         and the back/forward pair; participant-form.tsx is one
                         person's answers and is shared with the edit screen
                         (mode="edit" keeps the per-person meal picker, which
                         create mode replaces with the party-wide food step);
                         division-picker.tsx and fields.tsx hang off it, and
                         form-model.ts is the draft/submission boundary
                         (`toSubmission`, and `toEdit`/`toDojoEntry` defined in
                         terms of it, so the field a rep must never send stays
                         dropped in one place). manage/[id]/waiver/ is where
                         somebody their club entered reads and signs for
                         themselves — its own page rather than a panel, because
                         it is the one thing the email asked them to do
  dojo/                  the roster portal: /dojo (permanent URL, email
                         sign-in) and /dojo/roster. Six tabs now — Roster,
                         Lunch and, on an event whose registrationMode admits
                         it, Enter, plus the three secondary links. entry-view
                         .tsx is the club's own entry screen and reuses
                         register/participant-form.tsx in edit mode rather than
                         asking the same twenty questions a second way;
                         entry-person.tsx is one card, and the only thing it
                         adds is the paper waiver
  door/                  /door (issue), /door/[token] (claim),
                         /door/shift(+[checkpointId]) — link-authenticated,
                         no Firebase account, expires with the shift
  score/                 /score/[court] — the staff scorekeeper screen
  print/                 participants, shinpan, schedule, brackets — the
                         program's printed layout
  login/                 staff Google sign-in

src/lib/                domain logic — see the pure/request-bound split below
src/components/         ui/ (design-system primitives), admin/, and the two
                         components shared across both match screens:
                         score-sheet.tsx and match-forfeit.tsx
  event-details/         the landing page's body, one file per section —
                         index.tsx composes and decides the order, section.tsx
                         holds the shared Section/Prose, and weekend, divisions,
                         costs, venues, hotels, before-you-come, registering
                         and questions each decide on their own whether they
                         have anything to say. Was one file until 2026-08-26;
                         split before prices were added to it rather than after
src/hooks/               use-mobile.ts — useIsMobile(), a useSyncExternalStore
                         over matchMedia. First used by the sidebar, second by
                         the roster portal's table-vs-cards switch
src/types/                the shared type vocabulary — Division, Match,
                         Registration, Cart, TournamentSettings (whose five
                         rules-and-instructions fields — `bringNote`,
                         `entryRules`, `teamRulesNote`, `changesNote`,
                         `dojoReviewNote` — are all optional and unseeded:
                         absent means the section does not render, never
                         invented copy; edited on `/admin/config` and rendered
                         by the landing page's Before-you-come and Entering
                         sections since 2026-08-26), and the narrow
                         string-literal unions (RankGrade, CourtId,
                         BracketStatus, StaffRole…) everything else is built from.
                         `EventDay` carries `doorsOpen`, `startsAt` and
                         `endsAt` — the advertised hours, typed, not derived;
                         `ScheduleBlock` deliberately carries no clock times
                         because the running order is read off what the courts
                         have done
src/lib/setup/            the setup interview's brain, and only its brain.
                         presets.ts turns age/grade/gender/team rules into
                         divisions; model.ts says when a step may be left,
                         what writing it changes and which rows the wizard
                         owns; store.ts is the only part that touches
                         Firestore. Checked by verify:setup and
                         verify:setup-model
src/lib/color.ts          sRGB <-> OKLCH, and the contrast ratio the wizard
                         shows while somebody picks two colours. In src/
                         rather than scripts/ because both the build tooling
                         and the app need it, and two implementations would
                         eventually disagree
src/lib/branding.ts       BRAND (this deployment's identity, from env) and
                         LABELS (every kendo noun a re-skinner would change).
                         Presentation only — nothing compares, keys on or
                         persists a label
src/lib/brand-runtime.ts  the colour override a deployment chose, read from
                         settings and emitted by the root layout. Request-
                         bound, so it sits beside branding.ts rather than in
                         it
src/lib/seed/             invented sample dojos, divisions and prices — the
                         starting shape for a fresh year, nothing more.
                         `npm run seed -- --force` overwrites browser edits
scripts/                 verify-* (pure, no server), smoke-* (needs a server,
                         self-cleaning), seed, setup-firebase, make-env-local,
                         deploy, record-smoke, auth-domains, push-secrets, and
                         workbook — a whole tournament drawn from one
                         spreadsheet, no server
```

### A file that became a directory

Nineteen modules passed the 800-line ceiling and became a directory of domain
files behind a barrel: `types/`, `lib/brackets/`, `lib/schemas/`,
`lib/scoring/`, `lib/pricing/`, `lib/schedule/`, `lib/schedule-plan/`,
`lib/program-day/`, `lib/program-search/`, `lib/mutations/`,
`lib/dojo-portal-writes/`, `components/bracket-sheet/`, and the seven admin
editors — `desk/`, `matches-board/`, `grid/`, `shinpan-editor/`,
`divisions-editor/`, `pricing-editor/` and `event-editor/`.

Two rules make this safe to keep doing:

- **The barrel re-exports exactly what the file exported, and nothing more.**
  Helpers that were private and only became `export`ed so the pieces could see
  each other stay out of it. Widening a module's API as a side effect of tidying
  its file layout is a change nobody asked for, and it is the one that quietly
  turns an internal detail into something a fork depends on.
- **Every importer is unchanged.** `./desk` still resolves, to `desk/index.tsx`.
  If a split needs its importers edited, the seam is in the wrong place.

Two files are deliberately still over the ceiling — `door-entry.tsx` (1,125) and
`score-sheet.tsx` (932). Each is mostly one component, so the only available cut
runs through the middle of it and pushes that component's state across a module
boundary. One long file that can be read start to finish beats two that cannot
be read apart.

---

## The pure/request-bound split

**`src/lib/*` is pure by default: no React, no Firebase, no DOM.** This is
what makes `npm run verify` possible — 1,623 assertions, 35 scripts, no server,
fast enough to run constantly. A module that needs request context (cookies,
headers, Firestore, an external API) is request-bound instead, and says so
explicitly: `import "server-only"` at the top, or an import from
`next/headers` or `firebase-admin`. Request-bound wrappers live in their own
file rather than inside a pure one — `dojo-session.ts` wraps `dojo-access.ts`,
`door-session.ts` wraps `door-token.ts` — because the moment a pure file picks
up one Firebase import, every pure function beside it stops being checkable
without a server.

That split is not incidental to two modules: `brackets.ts` and `scoring.ts`
import nothing but `@/types`, which is why `verify:brackets` can check a draw
against a printed program with no database, and why a browser can run
the same conflict and tally functions the server does (the check-in board's
own recompute, the door form's live quote).

### Pure (64 modules) — no server needed to check them

| Module | Owns |
|---|---|
| `eligibility.ts` | which divisions to offer, minor status, youth pricing qualification, and whether a stated date of birth agrees with the age answered (`ageMismatch`) |
| `pricing.ts` | the only place a total is computed — `priceCart`, `chooseDayItems` (one item per day), `defaultDayItem`, `dayItemsFor` |
| `meal-allocation.ts` | where a party's food order lands — `allocateMeals`, `bandsAvailable`, `candidatesFor`. Pure, and it exists because `unitPrice` reads the youth rate off the person a meal is attached to, so *which* participant carries a portion decides what it costs. Two rules: a band's portions go to people in that band, and a chargeable person is preferred to a fee-waived one |
| `pricing-examples.ts` | worked examples used by the pricing screen and docs |
| `price-list.ts` | what the **public** page may say about money — what is on sale (active only; a `kind: "other"` item is not sellable and is not advertised), in the organizer's order, which windows add a per-day fee, when meal orders stop, and the fee waiver narrowed to `PublicFeeWaiver`, which has no `guests` field so a named exemption has nothing to leak through. No formatting: cents out, formatted at the edge |
| `brackets.ts` | the draw: seeding, splits, round-robin order, small pools and the knockout they feed, collisions, byes |
| `scoring.ts` | who won: bouts, team matches, standings, placings, who scored first |
| `standings.ts` | derived placement tables from scoring output — and the two predicates a pool table rests on: `poolMatchesOf` (a group's table reads its own pool and never the knockout it feeds) `tiebreakOrder` (what the daihyosen decided, with whoever fought none placed last), `tiebreakConstraints` (what a fought pairing forbids a stated order from saying) and `applyStatedOrder` (the whole ladder: pool table, tiebreaker matches, stated order, nothing) |
| `publication.ts` | what the public may see, division by division — `forPublic()`, `whereToStand` — plus how a person is *named* there: `nameIndex()` abbreviates everybody to an initial and a surname and extends only as far as it takes to separate two of them. What a public search may *ask about* is here too: `publicMatchesPerson()` compares the published string, and an adult's full name behind it, and never a child's |
| `officials.ts` | how the officials list is grouped |
| `schedule.ts` | the projection; `byCourtOrder`, `matchMoveProblems` |
| `schedule-grid.ts`, `schedule-plan.ts`, `schedule-rules.ts` | the half-hour grid, the format proposal per division, the referee-availability and other placement rules |
| `schedule-day.ts` | a whole day laid out from an empty hall — the schedule screen's own three buttons (fill, lunch, finals) in one call, for the demo seed — and the block-order primitives (`onCourt`, `insertBlock`, `renumberCourt`, `nextBlockId`) the screen's `useGrid` shares with it |
| `court-queue.ts` | shared row-ordering for both match screens |
| `courts.ts` | court-id helpers |
| `board-clock.ts` | the day's clock, reduced to what a board shows |
| `match-time.ts` | projected time for one match |
| `score-sheet.ts` | the event-list model shared by `/admin/matches` and `/score` |
| `shinpan.ts` | conflict and coverage checks |
| `shinsa.ts` | the promotion exam: the grade ladder (`candidateGrades` — any kyu up to 2 Kyu from below it, exactly one grade at a time above), waiting periods, the 14-day grace, the named exception, and `admitToShinsa` — the one place an exam entry is admitted, by every path that can create or change a registration. The table is **configuration**, on `TournamentSettings.shinsa`; a published table's shape ships as the sample |
| `participation.ts` | who is competing; `derivesShinpan`; `divisionHold`; `chargedForDay`; `LIVE_REGISTRATION_STATUSES` |
| `registration-changes.ts` | what may still be added; cancel vs drop; refund plans; `deskLatitude` |
| `registration-window.ts` | which window is open, and what it sells |
| `registration-claim.ts` | `claimUnclaimedRegistrations`' pure matching rule — which entries belong to nobody yet (`door:`, `dojo:`), who may take one, and whether the cart goes with them |
| `dojo-entry.ts` | a club entering its own members: what `registrationMode` and `dojoEntryWaiver` mean when absent, `dojoEntryUid`, `needsWaiver` and `mayWaiveFor`, and what refuses a batch before it is priced |
| `registration-build.ts` | one person's answers → one priced registration. **The single copy of that rule**, shared by the public form and dojo entry — the age band, the guardian, the division hold, the exam admission and the money |
| `registration-duplicates.ts` | the desk's duplicate check |
| `registrations-export.ts`, `registrations-filter.ts` | CSV shaping and the registrations-screen filter predicate |
| `desk-form.ts` | the organizer desk's draft ↔ payload boundary |
| `divisions.ts` | division formatting, `isYouthDivision`, `teamCap` |
| `dojo-access.ts` | who may open a dojo's roster — pure despite the name; the request-bound wrapper is `dojo-session.ts` |
| `dojo-teams.ts` | team-membership rules as they apply inside a dojo |
| `team-fill.ts`, `team-name.ts`, `team-version.ts` | drawing teams from entrants, naming convention, optimistic-save versioning |
| `door-token.ts` | door-pass crypto, domain-separated from the dojo cookie — pure despite the name |
| `audit-render.ts` | the log in words: labels, value summaries, folding runs, `diff()` |
| `roster-csv.ts` | reading a club's spreadsheet, and writing the template for it. **Refuses to guess a grade** — `parseRank` returns `null` for anything it is not sure of, including a blank cell, because a 5 Dan silently recorded as mudansha seeds last and is found at the draw. Rows are never refused for being unreadable, only annotated. `#` lines are skipped, which is what lets the template carry its own instructions without them arriving as competitors |
| `workbook/` | your workbook is the database: a whole tournament read from four sheets (Event, Divisions, Entrants, Teams), drawn with `drawDivision`, and written back as three (Draw, Matches, Problems). `read.ts` holds the reader to the roster import's rules — nothing refused, only annotated; a grade never guessed; `#` lines skipped — and the template dictates the columns with generous spellings for each. `draw.ts` seeds a team on its club exactly as `brackets-admin.ts` does, proposes a format from the entry by the schedule's rule when the sheet leaves it blank, and turns Split and Line columns into `placement` so a draw made on paper is honoured line for line. `write.ts` lays the Draw sheet out with `bracketDiagram`, the same geometry the app prints. The file itself is `workbook-file.ts`; the callers are `scripts/workbook.mjs` and `/modules`. `verify:workbook` replays the transcribed sample sheets through the reader |
| `engine-day.ts`, `engine-entry.ts` | the two front doors on the pure code, for a developer who wants the engine and not the app: the tournament-day cluster (draw, scoring, standings, schedule, referees, publication, and reading a workbook) and the entry cluster (eligibility, pricing, what a complete entry is). Re-exports only, exactly what each module exports. `verify:engine` walks every import from them and fails on the first that needs a server |
| `collection-policy.ts` | which questions an event asks at all — `settings.collect`, resolved with **absent meaning asked** so an older year is unchanged. `collectionProblems` is the requirement (kept out of the schema for the same reason money and eligibility are: it depends on configuration a static schema cannot see) and `omitUncollected` is the half that makes it real, dropping a switched-off field on the way to storage. Read by all five paths that write a registration; the quote deliberately does not, because no price depends on an address |
| `redaction.ts` | what removing one person takes and what it leaves — the plan for the registration, the rewrite for an audit entry, and the free-text scrub. Names are *reduced* to `publicName`'s form rather than blanked; the audit log's entries are never removed, only emptied. `verify:redaction` cross-checks its sensitive-field list against the labels `registration-edit.ts` actually writes, so a new field on the edit form cannot silently start logging an address |
| `subject-access.ts` | "tell me everything you hold about me", as a document: every field in words, who else received the data, and — the part a working file never carries — what the report cannot see. Distinguishes a field never collected from one deliberately removed |
| `year-reduction.ts` | what closing a finished year out takes — the address, the date of birth, the phone numbers, the free text — and the two things it must never take. **The waiver and the name are one rule**: a waiver is only worth keeping while it is attached to the person who signed it, so a pass that kept the waivers and took the names would leave a folder of documents proving nothing. `verify:year-reduction` fails loudly if either is ever widened |
| `collection-policy.ts` | which questions an event asks at all — `settings.collect`, resolved with **absent meaning asked** so an older year is unchanged. `collectionProblems` is the requirement (kept out of the schema for the same reason money and eligibility are: it depends on configuration a static schema cannot see) and `omitUncollected` is the half that makes it real, dropping a switched-off field on the way to storage. Read by all five paths that write a registration; the quote deliberately does not, because no price depends on an address |
| `redaction.ts` | what removing one person takes and what it leaves — the plan for the registration, the rewrite for an audit entry, and the free-text scrub. Names are *reduced* to `publicName`'s form rather than blanked; the audit log's entries are never removed, only emptied. `verify:redaction` cross-checks its sensitive-field list against the labels `registration-edit.ts` actually writes, so a new field on the edit form cannot silently start logging an address |
| `subject-access.ts` | "tell me everything you hold about me", as a document: every field in words, who else received the data, and — the part a working file never carries — what the report cannot see. Distinguishes a field never collected from one deliberately removed |
| `year-reduction.ts` | what closing a finished year out takes — the address, the date of birth, the phone numbers, the free text — and the two things it must never take. **The waiver and the name are one rule**: a waiver is only worth keeping while it is attached to the person who signed it, so a pass that kept the waivers and took the names would leave a folder of documents proving nothing. `verify:year-reduction` fails loudly if either is ever widened |
| `auth-cleanup.ts` | which Firebase Auth sign-in accounts still do a job. **Every rule in it is a reason to keep**, and an unknown fact argues for keeping — a wrongly deleted account cannot be restored and takes somebody's access to their own registration with it. Staff is checked first and never overridden; an account under 180 days old is kept because somebody part-way through registering has an account and no registration yet |
| `privacy-notice.ts` | the published notice, assembled rather than typed out. Half fact about the software — what is collected, who receives it — generated from the same knowledge the form has; half decision by the organisation, from `settings.privacy` — asked in the setup wizard's event step and seeded with `REPLACE ME` prompts in `taikai.config.example.json`, which `answered()` treats as missing so a copied-but-unedited example cannot publish itself as a policy. **Where a decision is unanswered it says so rather than defaulting**: publishing a retention period nobody chose is a promise made on the organisers' behalf in public. `verify:privacy-notice` pins that the waiver row never gets a default, and that its recipient list matches `subject-access.ts` |
| `meals.ts` | totals per item/option/day/dojo/sensei-table; `sitsAtSenseiTable`; `optionIndex` (a choice's place on the price list — the one key the dish colours use, on all three screens that draw them); `itemsWithChoices` (does anybody have to pick something — the one predicate behind the caterer's recap, the sensei table and the printed sheet) and `orderedSenseiPeople` (seating order, where an absent `senseiOrder` means "not placed" and sorts last) |
| `meals-ui.ts` | dish colour coding, keyed to a choice's position on the price list and never to the food's name — the same shape as `courts.ts` |
| `venues.ts` | what each venue is *for* (`venuesWithUses`, ordered by the days rather than by how they were typed), and `townOf` — the town out of a free-text address, **`null` when it cannot be told**, which is why the hero says nothing rather than printing a street |
| `dashboard.ts` | the dashboard's counting |
| `check-in.ts` | the door: checkpoints, expected-per-checkpoint, append-only log folded into state, tallies, search |
| `system-info.ts` | the settings/info screen's pure summaries |
| `waiver.ts` | waiver version and text; `waiverProblems`; and `signatureNames` — whether a typed name is *that person's*, which is what stops a rep signing for the adults they entered. Moved here from `app/register/form-model.ts` when the server needed it too |
| `dates.ts`, `names.ts`, `ranks.ts`, `nav.ts`, `csv.ts`, `utils.ts`, `roles-client.ts`, `schemas.ts` | date formatting, plus `formatClock` — the one twelve-hour wall clock, shared after `venues.ts` and `mail-templates.ts` had each written a private copy — and `formatClockRange`, which collapses a shared meridiem ("6:45 – 8:45 PM") and returns `null` rather than rendering an end with no start; name-key matching for duplicate detection, plus `termsMatch()`, the one word-prefix comparison shared by the check-in desk and the public search; `RANK_VALUE` and grade helpers; sidebar nav; CSV escaping; small shared helpers; the client-side half of role checks; every Zod schema in the app |
| `prior-placings.ts` | seeds a draw from a prior year's archive |
| `roster-sort.ts` | the order a dojo's roster is read in — surname first, and it is pure because an ordering is a decision with three wrong answers that all look plausible on screen |
| `dojo-changes.ts` | what has happened to a dojo's people since the rep last looked. The roster answers *what are my people doing*; this answers *what changed* |
| `lineups.ts` | who fights in which position, and what to print when nobody has said |
| `view-as.ts` | previews — which role may be drawn as which, and which publish switches a preview forces **on and never off**. Every function takes the *real* role first and returns a preview only when the real one already outranks it |
| `rehearsal.ts` | `REHEARSAL_YEAR`, who may enter one, `paypalEnvForYear` (a rehearsal cart is sandbox whatever `PAYPAL_ENV` says) and `resolvePreviewDate`. **The one rule it exists to hold: a rehearsal cookie may change *which year is read*, never *who you are* or *what you may do*.** |

### Request-bound (49 modules) — need a server, a session, or an external API

| Module | Owns |
|---|---|
| `registration.ts` | creates carts, quotes them, marks them paid |
| `registration-edit.ts` | the shared edit core; the registrant's entry to it |
| `registration-desk.ts` | the organizer's edit, cancel, drop, reinstate |
| `registration-door.ts` | at-the-door entry: quote, take cash, paper waiver |
| `registration-admin.ts`, `registration-mail.ts` | admin reads/writes over registrations; the mail side-effects for them |
| `registrant-auth.ts` | generates and mails the sign-in link |
| `cart-access.ts` | loads a cart only for someone entitled to see it — its owner, an organizer, or a current contact of the dojo that created it |
| `registration-waiver.ts` | signing a waiver that was left unsigned. The **only** way an absent `Registration.waiver` becomes a present one, and it writes nothing else |
| `view-as-session.ts` | the only place preview cookies are read. **Not a guard** — `lib/roles.ts` and `lib/dojo-portal-guard.ts` do not import it, and `verify:view-as` checks that at source |
| `rehearsal-session.ts` | the only place the rehearsal and preview-date cookies are read, plus `displayDate()` — the one call presentation makes instead of `today()`. **Not a guard either**, and no write path may import it; `verify:rehearsal` checks both |
| `paypal.ts` | PayPal order/capture/webhook client |
| `mail.ts`, `mail-templates.ts` (pure), `mail-policy.ts` (pure) | Resend send + summary; the templates it sends are pure text-building; `heldByPause()` — whether a pause covers *this* flow, single-sourced so `verify:mail` can check the branch that `server-only` puts out of reach |
| `brackets-admin.ts` | generate, publish, swap — and the refusal to discard results |
| `tiebreak-admin.ts` | adding a daihyosen to a published bracket and removing an unfought one — the first thing in the app that adds a match after generation. Sequences it after every pool match, which is safe only because the knockout stages are *named* rather than numbered |
| `group-order.ts` | recording and clearing a shunin's order for a tied group. Its own module because it writes the bracket *and* re-derives the placeholders, and `placeholders.ts` already imports `brackets-admin.ts` — the same reason `withdrawEntrant` lives in `matches-admin.ts` |
| `matches-admin.ts` | the door onto the four `matches-*` modules below. Re-exports only — it passed the 800-line ceiling and became a barrel, so every caller that imported it still does |
| `matches-core.ts` | what the other three share: `loadMatch`, `teamRosters`, `matchTimestamps`, the edit hold, `MutationResult`. They import from here and never from each other, which is what keeps the barrel free of a cycle |
| `matches-board.ts` | the board read (`getMatchBoard`), match state, the edit-hold claim, moving a match. None of these may write `updatedAt` — it is the score sheet's concurrency token, and `verify:scoring` reads this file to check that |
| `matches-scoring.ts` | scoring, team lineups, overrides, whole-match forfeits — every write that changes what a match scored, each re-deriving its division's placeholders |
| `matches-withdrawal.ts` | dropout settlement from the bracket screen and from the desk (`withdrawSeatsFromDesk`), reinstatement, `refreshPlaceholders` |
| `results-admin.ts`, `shinpan-admin.ts`, `system-admin.ts`, `users-admin.ts` | admin reads/writes for each of those screens |
| `dashboard-admin.ts`, `meals-admin.ts` | fetch-only wrappers feeding the pure `dashboard.ts` / `meals.ts` |
| `audit.ts`, `audit-admin.ts` | writes to the log; reads it back with projected summaries |
| `redaction-admin.ts` | applies `redaction.ts` across the registration, the whole audit collection, the mail log and the root `registrants/{uid}` sign-in record. `requireGlobalAdmin` rather than `requireAdmin` — it is the one desk action with no undo, and a sandbox visitor holds their role from a cookie. The registration is written **last**, so a failure halfway leaves an entry that is not yet marked redacted and can simply be run again |
| `dojos.ts`, `dojo-admin.ts` | the dojo list; provisional dojos from "Other, not listed" |
| `dojo-session.ts` | wraps `dojo-access.ts` with the actual session/cookie |
| `dojo-portal-guard.ts` | the two checks both portal halves start with: session, and that a registration belongs to it |
| `dojo-batch.ts` | entering a batch of a club's members — the write itself, whoever makes it. It lives here rather than in `dojo-portal-writes/` because that directory's rule is that **no function in it accepts a dojo id**, and a shared write that takes one would hollow the rule out. Two callers: `createDojoEntry` behind `requireDojoWrite`, and `enterDojoBatchAsOrganizer` behind `requireAdmin`. Nothing about what is written differs between them |
| `dojo-portal.ts`, `dojo-portal-writes.ts` | what a rep may read; what a rep may change (every write re-derives the dojo from the session — none takes one as an argument). `dojo-portal-writes/entries.ts` is where a club enters its own members: one batch, one cart, priced by the shared builder |
| `check-in-admin.ts` | the door's reads, and its one append-only write |
| `door-session.ts`, `door-admin.ts` | who may work a door (staff, or a pass that covers it); issuing/revoking passes |
| `program-nav.ts` | the public menu — which links exist, in what order, in which of the three groups, and which of Register / Find your match is the one gold button. Pure and switch-driven, shared by `(program)/layout.tsx` and `/`, which used to hold a hand-maintained array each and had drifted to two names for `/about`. `verify:nav` |
| `program.ts`, `program-day.ts`, `program-search.ts` | the only readers the public program pages have — purpose-built public shapes, no stored document ever returned whole. `program.ts` is what does not change during the day, `program-day.ts` is schedule/brackets/results, `program-search.ts` is the one read that starts from a **name** rather than a division (`/next`) and the only one with an open `/api` route in front of it |
| `session.ts`, `roles.ts` | session read; `requireViewer/Staff/Admin/SuperAdmin`, `requireRegistrant` |
| `config.ts` | live config read, with `NEXT_PUBLIC_TOURNAMENT_YEAR` as the Firestore-unreachable fallback only |
| `tournament.ts` | the active year, re-exports `LIVE_REGISTRATION_STATUSES` for its many callers |
| `teams.ts` | admin team read/write |
| `setup-status.ts` | the `/admin` checklist |
| `bootstrap.ts`, `placeholders.ts`, `mutations.ts` | app-start plumbing; placeholder-entrant bookkeeping; small Firestore write helpers |
| `geocode.ts` | address → lat/lng for the map |
| `urls.ts` | `APP_BASE_URL` resolution |
| `workbook-file.ts` | the one place any spreadsheet library is touched: a file to rows of plain cells, and sheets back into a copy of the organizer's file. Beside `workbook/` rather than in it for the reason `dojo-session.ts` sits beside `dojo-access.ts`. A date cell goes back to its serial by arithmetic and on to a `"YYYY-MM-DD"` string, never through a time zone |

---

## Single-sourced predicates

Places where a rule is deliberately answered in exactly one function.
Copying the logic instead of importing it is the specific mistake this section
exists to prevent — the two copies always agree until the day they don't, and
the disagreement is invisible until someone notices a wrong number.

| Predicate | Lives in | Answers |
|---|---|---|
| `teamCap(division)` | `divisions.ts` | How many players a team may hold. Read by `/admin/teams` and the dojo portal's team panel — a rep and an organizer have to agree what a valid team is |
| `divisionHold(...)` | `participation.ts` | Whether somebody is still in a division at all, once withdrawal, cancellation and day-attendance are accounted for |
| `derivesShinpan(...)` | `participation.ts` | Who referees — shared by `/admin/shinpan` and the schedule's referee-availability check |
| `chargedForDay(...)` | `participation.ts` | Whether somebody pays for being here on a day of this kind. A seminar is attended and a tournament is entered, so a non-competitor is not charged the entry fee — derived from `EventDay.kind`, the same fact `divisionHold` reads, rather than from a second flag that could disagree with it |
| `defaultDayItem(...)` | `pricing.ts` | Which product a day sells when nobody picks — the lowest `order`. Load-bearing since a day may sell a full day and an afternoon; read by `priceCart`, the desk, the door and the Prices screen |
| `deskLatitude(role)` | `registration-changes.ts` | What an admin may waive that staff may not, paired with the `PricingGate` set. A refusal a staff member cannot get past has to say who can |
| `needsWaiver(entry)` | `dojo-entry.ts` | Whether an entry is still waiting for somebody to sign. An absent `waiver` is the only thing that means it; read by the rep's roster, the organizer's queue and filter, the CSV, `/register/manage` and the signing page, so a bare `!r.waiver` anywhere is a rule that lands in five places out of six. `verify:dojo-entry` checks that at source |
| `forPublic(...)` | `publication.ts` | What a stranger may see, resolving all three publish signals — `settings.published` (five booleans, whole year), `Division.offline` (one division, "running on paper"), and `Bracket.status` — into one answer. Every page under `(program)` calls this and restates none of the rules |

`LIVE_REGISTRATION_STATUSES` is the same discipline one level down: it lives in
the pure `participation.ts` (because a verify script needs it and cannot
import anything behind `server-only`) and `tournament.ts` re-exports it for
its request-bound callers, rather than the two files each keeping a copy that
can silently disagree about whether a `draft` registration counts.

`getLiveTournamentYear()` and `getTournamentYear()` are the same discipline
applied to the year. The first is what `settings/global` says and
owns the sixty-second cache; the second resolves a rehearsal **first** and
delegates. Because the cache lives inside the *live* reader, a rehearsal year
cannot be written into a slot every request shares — which would have served
the rehearsal to the next anonymous visitor for up to a minute. Anything that
means "which tournament is actually happening" — the year list's active marker,
the year switch itself — asks for the live one **by name**.

---

## Request lifecycle conventions

- **Route guards are UX; the `require*()` guard inside each Server Function is
  security.** A Server Function is a public POST endpoint routed to whatever
  path it was declared on — the page around it proves nothing on its own, so
  every one re-checks with `requireViewer`, `requireStaff`, `requireAdmin`,
  `requireSuperAdmin` (`roles.ts`) or `requireRegistrant`, `requireDojo`
  (`dojo-portal-guard.ts`), `requireDoorAccess` (`door-session.ts`).
- **The server draws conclusions; the client sends answers.** No price,
  subtotal, waiver or eligibility decision is ever accepted from a browser —
  see [CLAUDE.md](CLAUDE.md).
- **`Match.court` means "where is this being fought," not "where was it
  drawn."** `movedFrom` records the exception; `codesFor` is the one reader
  that wants the original court instead, because that is what is printed on
  the bracket sheet. Full reasoning in docs/TRAPS.md's traps.
- **Two switches decide what the public sees, and `publication.ts` is where
  they are reconciled** — see `forPublic` above. **Three, on `/next`**: a
  competitor's own name resolves to their *team* only when
  `published.teamRostersConfirmed` says the team sheets carry the people who
  registered. It is the one flag on that object which publishes no page.
- **One published name per person, tournament-wide.** `nameIndex` is built from
  the whole roster once per request, so "Tat. Kasai" is the same string on
  `/brackets`, `/scores`, `/participants`, `/results` and `/next` — which
  matters because a search compares against the published string.
  The organizer's screen and the printed sheet use the un-indexed `shortName`,
  and paper keeps full names.
- **A public search may never find a child's given name.** `publicMatchesPerson`
  compares the published string, so a minor published as "K. Oda" is reachable
  by their surname and not by "Kenji": matching the hidden half would confirm
  which children are entered to anyone who guesses a first name, and the page
  says so in words instead. **An adult's full name *is* matched** though it is
  no longer printed abbreviated the display and must not delete a
  search that already worked. `mayMatchFullName` is the whole of the
  distinction, and it is the only thing left that asks whether somebody is a
  child.
- **Financial records are append-only.** Carts are never rewritten; edits
  create top-ups and refund *requests*, handled in `registration-edit.ts` and
  its two callers (`registration-desk.ts` for the organizer,
  `register/manage` for the registrant).

---

## Testing layers

- **`npm run verify`** — 32 domain scripts against `src/lib`'s pure half. No
  server, no network, no Firebase project. Includes `verify:config` (the
  overlay `taikai.config.json` applies and its cross-reference rules),
  `verify:setup` (the division generator) and `verify:setup-model` (when a
  wizard step may be left, and what its write reconciles). `verify:workbook`
  reads a workbook transcribed from the sample program's printed sheets and checks it
  produces the matches the program printed; `verify:engine` never imports the
  engine at all — it walks every import statement reachable from the two
  barrels and fails on the first `server-only`, Firebase, Next or React.
- **`npm run smoke`** — `smoke:firestore`, `smoke:auth`, `smoke:admin`,
  `smoke:dojo`. Needs a running server (dev or production via
  `SMOKE_BASE_URL`). Each is self-cleaning: creates its own records, restores
  or deletes them in a `finally`, and prints what remains as proof.
- **The rehearsal year** — `tournaments/2099`, entered from `/admin/settings`
  and thrown away with `npm run rehearsal:reset` — or, between two walks in one
  sitting, emptied of entries alone with `npm run rehearsal:clear`, which keeps
  the divisions, dojos and pricing a copy brought so a dragged-open window does
  not have to be dragged again. The layer above the other two:
  it exercises the paths that *write money and people* against the real code,
  the real configuration and the real Firestore, without any of it reaching the
  live year. This is the only way to run registration at all, because
  `createRegistrationCart` refuses when no window is open and there is no staff
  exemption. Designed in `/admin/info`; driven end to
  end on 2026-08-26 — three carts, the wipe, and a before/after reading of five
  live-year screens, written up in [README.md](README.md).

All three layers, and the traps that have already cost a session, are in
[docs/TRAPS.md](docs/TRAPS.md).

**What none of them covers: the form widgets.** Every layer above reaches the
Server Functions *behind* the registration form and none reaches the form
itself — and that gap held a registration-blocking bug for as long as it
existed. `set` in `participant-form.tsx` spread a stale `draft` prop, so two
calls in one handler collapsed to the last and **rank could never be set**;
`verify` passes, `smoke` passes, and rehearsal passed, because all
three reach `createRegistrationCart` with a payload that is already correct.
Only driving the form in a browser found it. `patch()` is now the only writer,
but the *testing* gap is still there and is the thing to remember.

**Driving that form needs a visible tab.** A tab whose
`document.visibilityState` is `"hidden"` — a headless pane, a background tab, a
minimized window — takes clicks on plain buttons and typing into text inputs,
while every Base UI select and combobox silently refuses to open and renders no
option list at all. It reads exactly like a broken component. Check
`visibilityState` before believing anything else about an unresponsive control.
