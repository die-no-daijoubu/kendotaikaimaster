# Traps that have already cost time

Every one of these cost somebody real time on this codebase. They are kept whole
and unsummarised on purpose: the reason a decision looks arbitrary later is
usually that its reasoning got trimmed.

If you are pointing an AI agent at this repository, this is the highest-value
file in it — most of what follows is invisible from the code alone.

---

- **A worktree's copy of a shared doc goes stale, and copying the file whole
  reverts it.** Finishing the `matches-admin.ts` split on 2026-08-28 meant
  moving five files out of a worktree branched four days earlier. Four were new
  or wholly rewritten and copied cleanly; `ARCHITECTURE.md` was neither, and
  master had gained 118 lines in it since — the `/admin/brackets` split, the
  five-step registration form, the `event-details/` breakdown. `cp` put the old
  file back and the working tree looked fine, because a revert is a valid file.
  **`git show --stat` on the commit is what caught it**, at 140 changed lines
  where 6 were intended. Take the *hunk* out of a stale worktree, never the
  file, and read the stat of every commit that moves work between trees. The
  same session found the other half of this: the draft's `setMatchState`
  predated `c95e01e` and had no `bothSidesNamed` guard, so taking the split
  whole would have silently reverted a fix found on a live court.
- **PowerShell treats `[token]` as a wildcard character class.** `Remove-Item
  ".\src\app\dojo\[token]\page.tsx"` matches nothing and reports success. Use
  `-LiteralPath` for every Next dynamic segment.
- **Cookies can only be set from a Route Handler or Server Action.** A page
  calling `cookies().set()` throws at request time. It is why `/dojo/[token]` was
  a `route.ts` rather than a `page.tsx`, and why the dojo *preference* cookie
  that replaced it is written from a Server Action.
- **`FIREBASE_`-prefixed env vars do not reach the App Hosting runtime.** The
  project id falls back to `NEXT_PUBLIC_FIREBASE_PROJECT_ID`. `verifyIdToken`
  fails identically for a missing project id and a bad token — two deploy cycles
  went into learning that.
- **`APP_BASE_URL` must match an Auth authorized domain.** Moving to
  `example.org` means changing it in `apphosting.yaml` *and* running
  `node scripts/auth-domains.mjs <service-account.json> --add example.org`.
  Miss the second and every sign-in link is refused.
- **Resend rejects `@example.com`** with a 422. Use `@taikai.invalid` or a real
  address when testing mail; the failure is logged to `mailLog`, not thrown.
- **`npm run seed -- --force` overwrites browser edits.** `src/lib/seed/*` is only
  the starting shape for a fresh year; anything edited in `/admin` is
  authoritative.
- **Base UI composes with `render={<Link/>}`, not Radix's `asChild`.** ~~And its
  `Select` does not respond to synthetic clicks from browser automation — that is
  a harness limitation, not a bug. Drive it with dispatched pointer events.~~
  **Wrong, twice over.** A `Select` or `Combobox` that
  will not open is almost always the *tab-visibility* trap in ARCHITECTURE.md —
  check `document.visibilityState` first — and once the pane is genuinely
  visible, every popup opens normally.

  What is true is narrower and is a real time sink if you do not know it, so:
  **click a popup option by `ref`, never by screenshot coordinate.**
  `computer{action:"left_click", ref:"ref_N"}` is reliable; blind coordinates
  silently select the wrong row or nothing at all, and arrow keys do not move
  the highlight. `read_page` only returns what is near the viewport, so the
  working pattern is *click the trigger* → *`read_page` (with the popup's
  `ref_id` if the options come back unlabelled)* → *click the option ref in the
  **next** call*, because a ref's coordinates go stale within a batch. For a
  list longer than the popup — the 38-dojo picker — **hover its own down-chevron
  and wait**; an ordinary scroll closes the popup instead of scrolling it.
- **A stale `.next/dev/types/validator.ts` fails `npm run build`** with
  `Cannot find name 'RouteHandlerConfig'`. It is left behind by a dev server and
  then type-checked by the production build. `rm -rf .next` and rebuild; nothing
  is wrong with the source.
- **The reverse also happens: running `npm run build` while a `next dev` server
  is pointed at the same `.next` folder makes every dynamic route 404** on that
  dev server, including ones untouched by whatever you just built — not a
  regression, just two processes fighting over one directory. `curl -i` a route
  directly to check: a 404 from `curl` with no cookies is real; one that
  vanishes after `preview_stop`, `rm -rf .next`, and a fresh `preview_start`
  was this. Costs the least time when caught early — a smoke run that fails
  every page at once is this, not a broken build.
- **A refusal an organizer cannot get past has to say who can get past it.** The desk's
  bypass took a reason and then refused anyway, because two different rules were producing
  refusals and only one of them had an override. Rule 2 waived what the *current*
  window will not sell; `priceCart` then refused what the *original* window would not have
  sold, with no override at all. If you add a refusal to either path, decide which of the two
  it is and give it a `PricingGate` — `deskLatitude(role)` is the one statement of who may
  waive which, and `"no-price"` is the one nobody may. An override that asks for a reason and
  then says no teaches an organizer the app cannot be trusted at the moment they most need it.
- **A server-only module cannot be imported by a throwaway script under `tsnode`** if anything
  it pulls in reaches `next/headers` — `lib/roles.ts` does, so `matches-admin.ts` does. A second
  `--import` hook that resolves `next/headers` to a stub which throws if called is enough, and it
  is what let the desk's bracket cascade be exercised against real Firestore before it shipped.
  Worth ten minutes: the pure checks cannot see a walkover being written, a placeholder match
  being left alone, or a hand mark surviving a reinstatement. Create and delete scratch documents
  — never borrow a real division.
- **`Card` sets `overflow-hidden`, which silently kills `position: sticky` on
  anything inside it.** No warning, no error — the element just stops following
  the scroll. A sticky save bar has to be a sibling of the cards, not a child.
- **A one-off script that needs `node_modules` cannot live in the scratchpad.**
  Node resolves packages by walking up from the *file*, so a throwaway script in
  a temp directory outside the repo fails with `ERR_MODULE_NOT_FOUND:
  firebase-admin` however correct it is. Drop it in the project root, run it,
  delete it — and it is worth doing: measuring the audit collection before
  designing a page for it is what turned up the 116 autosaves and the `diff()`
  bug.
- **A ref read during render is a lint error, and the lint is right.**
  `react-hooks/refs` refuses `someRef.current` in a render body. The door form
  wanted "is this quote still valid for what is in the boxes", and a ref would
  have shown a stale total without re-rendering to say so. The fix is to store the
  value and the key it was computed for as *one* piece of state — which is also
  the more honest model.
- **A "known-good answer to check against" in a source spreadsheet can itself be stale — read
  the live cells, not the cached formula result.** named a spreadsheet's
  `Summary` sheet as the number to match (193). Its per-dojo rows were empty and its grand total
  a leftover formula result from an earlier version of the file; recomputing the same formula
  against the sheet's own current inputs did not reproduce 193. `Sat Lunch` and `Sun Lunch` had
  live, self-consistent per-dojo subtotals instead and were used as the actual fixtures. Worth
  fifteen minutes of reading raw cell values before trusting a sheet's displayed number, on any
  future request that names one of these workbooks as ground truth. See.

  **And read the *formula*, not only the value.** The same two lunch sheets carry
  hand-typed deductions: seven of `Sun Lunch`'s twenty-four dojo blocks total
  `=sum(...)-1`, always where a row reads *"(lunch @ sensei tbl)"* — that person's
  bento is counted on `sensei_lunches` instead. So NY Kenshinkai's printed
  10 / 9 / 11 = 30 is 31 from its own rows, and this app is right to say 31,
  because it has no second sensei list to deduct for. An hour went into deciding
  whether that was an off-by-one.
- **`Match.court` means "where is this being fought", not "where was it drawn" —
  and exactly one reader wants the other.** A match can be sent to another court
  on the day; `court` is overwritten and `movedFrom` records the exception, which
  is what keeps the score screens, the live board, the projection and the
  per-court median right without any of them knowing a move happened. `codesFor`
  is the exception: it numbers from `movedFrom.court ?? court`, because the code
  is printed on the bracket sheet and called over a radio, and renumbering would
  rename a match under the people looking for it *and* shift that court's other
  numbers. Anything new that derives an identity from a court needs the same
  treatment; anything that answers "where do I stand" does not.

  The related rule: `formatForCourts` reads **blocks, never matches**, so a
  day-of move cannot become a permanent court assignment. `verify:schedule`
  asserts it, because the tempting fix for a match the projection calls
  unscheduled is to start feeding matches into that function.
- **Two switches now decide what the public sees, and they are not the same
  switch.** `settings.published` is five booleans for the whole year, on
  `/admin/settings`. `Division.offline` takes **one** division off the day-of
  pages and says "running on paper", on `/admin/brackets`. Neither is
  `DivisionStatus` — an offline division still draws, scores, prints and places,
  and adding a fourth status would have made `generateBracket` refuse it and
  `isStranded` call its entrants stranded. `lib/publication.ts` is the one place
  that resolves all three (plus `Bracket.status`) into an answer, and **since
  2026-08-12 the pages that read it exist** — `src/app/(program)`.
  Every one of them calls `forPublic()` for its two lists and restates none of
  the rules, so a new public surface belongs in that file rather than in a page.

  The trap it already caused: `saveDivision` writes without merge, so `offline`
  had to be carried forward explicitly. Without that line, an organizer opening
  Divisions to fix a match time would silently put a division running on paper
  back on the public page. Any other field added outside `divisionSchema` needs
  the same treatment.
- **A rule a verify script needs cannot live behind `import "server-only"` — so
  move the constant, never copy it.** `LIVE_REGISTRATION_STATUSES` was declared in
  the server-only `lib/tournament.ts` and needed by the new pure predicates; it now
  lives in `lib/participation.ts` and `tournament.ts` re-exports it for its dozens
  of callers. The tempting shortcut is a second copy in the pure file, and the two
  lists then disagree about whether a `draft` registration counts — which is
  invisible until a division's entrant count is wrong. Same reasoning applies to
  `additionProblems`, which moved out of `registration-edit.ts` for exactly this.
- **A server component's numbers do not follow a client component's writes, and on
  the check-in board that is a visible lie.** `getCheckInBoard` returns `progress`,
  `tallies` and `issued` already computed; the first version of the board rendered
  them, so a volunteer's own tick left "0 / 51" sitting at the top of the screen and
  every by-dojo card unticked. The fix is not to revalidate — that is two hundred page
  payloads over venue wifi — it is to run the same **pure** functions in the browser
  over the state it is holding. Anything new that folds a write locally has to
  recompute everything derived from it, not just the row that was tapped.
- **Cookies are shared across every tab in the preview browser, so "a second tab with
  no session" is not a thing.** Testing the door pass meant proving a volunteer with
  no `__session` could work a door — and re-minting the admin cookie in the *other*
  tab silently handed it back, so a write that should have been refused succeeded and
  was attributed to the organizer. Check `document.cookie` in the tab under test
  immediately before the action, and check the attribution afterwards (`by` /
  `byKind` on the record), not just whether the write landed.
- **Python rewriting a file on Windows silently converts every line ending**
  unless it is opened with `newline=''`, which turns a five-line edit into a
  whole-file diff. `git diff --numstat` after any scripted edit catches it in a
  second. This is not only a diff-noise problem: the same conversion applied to
  `.env.local` made every script read it as empty (see the CRLF entry below),
  and the error it produced pointed at the private key rather than the file.
  `.gitattributes` now pins the repository to LF, but a file written outside git
  can still arrive as CRLF, so read with `newline=''` and write with it too.
- **Two organizers typing the same printed page use different formats, and
  neither can be assumed for a year not yet seen.** One year writes a placing
  cell as `"K Oda CDK"` (name, space, club); the next writes `"K. Oda - CDK"`
  (name, space-hyphen-space, club). Both are real conventions from real people.
  Anything parsing a results sheet should try the delimited form first and fall
  back to "last token is the club" — and drop what it cannot resolve rather than
  guessing, which is what `lib/prior-placings.ts` does and why it matches on
  surname, initial and club all three.
- **A price item's option ids can drift away from every order already placed,
  and nothing notices.** Every stored Saturday-lunch selection read
  `grilled-beef` / `grilled-chicken` — the ids the seed and the importer
  use — while that year's price item was later edited on `/admin/pricing` to
  `beef` / `chicken`. Revenue stayed right (it is matched from `lineItems`,
  which carry the same stale ids), the item's own totals stayed right, and every
  option beneath it read zero. It looks exactly like a bug in whatever screen you
  are on. `MealItemTotal.unmatchedOptions` now reports it rather than absorbing
  it; is the data fix. **Renaming an option id after anybody has
  ordered is a migration, not an edit.**
- **Run a new pure function against real Firestore before believing it.** The
  above was found in ten minutes by a throwaway script in the project root that
  fed a real year into `aggregateMeals` and printed the answer — after
  four sessions of pure checks had not seen it, because a fixture never
  disagrees with itself. The same script is what proved the sensei split
  reproduces `Lunch_Sun`'s printed 30 with nothing marked by hand. Drop it in the
  project root (Node resolves `node_modules` by walking up from the *file*), run
  it, delete it.
- **Every `Input` in this app is `w-full min-w-0`, so a box in a table cell
  shrinks to nothing rather than making the table scroll.** The Adult column on
  `/admin/pricing` rendered 35px wide holding `$100.00` and read as `$ 1`. It was
  the only column headed `w-28` instead of `min-w-28`, and **a plain `w-` on a
  table column is a suggestion the table drops the moment it runs out of room** —
  only `min-w-` is a floor. Youth survived beside it purely because its
  `MoneyInput` happened to carry `w-24`. `MoneyInput` now has `min-w-24` of its
  own. If a control can end up in a table cell, give it a floor, not a width.
- **`min-width: auto` is the default on every flex and grid item, and it means
  "grow to your widest child".** This is the single most common layout bug in
  this repo and it wore four different faces in one session:
  `SidebarInset` had no `min-w-0`, so a wide table dragged the whole organizer
  shell 1408px wide inside a 1265px window instead of scrolling inside the
  `overflow-x-auto` box `Table` wraps itself in; the Divisions card header hung
  90px off the side of a phone; the Match Board's wrapper spans had no `min-w-0`,
  so the `truncate` that `SideBadge` has always carried had no width to truncate
  *to* and names ran out over the court beside them. **`Card` is
  `overflow-hidden`, so every one of these was silently cut off rather than
  scrollable** — nothing looks broken, the content is simply not there. Suspect it
  whenever content is missing only at narrow widths.
- **A `flex-1` item never triggers the `flex-wrap` above it — it just gets
  thinner.** Its basis is zero, so there is always "room". The Divisions title
  shrank to an 89px column on a phone rather than pushing the entrant count onto
  its own line; `basis-64` on it is what makes the row wrap. Reach for a basis,
  not a `min-w-`, when the intent is "these two go on separate lines when it is
  tight".
- **Freeze the first column of any table wide enough to scroll sideways.**
  `frozenColumn` / `frozenHead` in `components/ui/table.tsx`, on the column that
  says *which row this is* — a name, a path, a division. Three things that are
  not obvious: the cell needs an **opaque** background because the other columns
  slide under it (`frozenHead` is the pre-mixed composite of the `bg-muted/40`
  the raw `<thead>`s tint themselves with, because painting `bg-muted/40` on a
  sticky cell tints it twice); the separator has to be a `box-shadow`, since
  Tailwind's preflight sets `border-collapse: collapse` and a border on a sticky
  cell stays behind with the table grid; and **`left-*` offsets do not
  accumulate**, so a second frozen column has to be told the *measured* width of
  the first — `/admin/dojos` freezes the expander and the name, and its `left-10`
  is 40px read off the browser, not the `w-8` the cell asks for.
- **Every export of a `"use client"` module arrives at a Server Component as a
  *client reference*, not as its value — and `cn()` drops it silently.** The
  frozen-column class strings were first declared in `components/ui/table.tsx`,
  which is a client module. The client screens that imported them worked;
  `/admin/meals`, `/admin/info` and the dashboard rendered with no frozen column,
  no warning, and no error, because `clsx` skips a non-string and carries on.
  The symptom looks exactly like a stale dev server — the utilities were in the
  stylesheet and applied correctly to a probe element, while the rendered `<td>`
  still carried its old `className` — and a restart does nothing, which is the
  tell. **A constant shared between server and client screens needs a module with
  no `"use client"` of its own**; `components/ui/frozen-column.ts` is that module
  and exists only for this reason.
- **`FieldValue.serverTimestamp()` reads back as a Firestore `Timestamp`, not a
  string**, whatever the type says — and a `Timestamp` handed from a Server
  Component to a Client Component takes the page down with "Only plain objects
  can be passed". `users/{email}.lastSignInAt` and `createdAt` are both written
  this way. Convert at the read boundary; `lib/users-admin.ts` has the helper.
- **Taking somebody out of a division forfeits their unfought matches, which
  then blocks the redraw that removal was performed to allow.** Moving an
  entrant out on `/admin/registrations` settles their drawn matches as forfeits
  — correctly, since on the Sunday that is somebody who did not turn up — and
  every script that redraws refuses a division holding a record. The symptom is
  a division you have just corrected reporting "2 forfeited match(es)" and
  skipping. `place:<year>` distinguishes a match holding a *score* from one
  holding only a *forfeit* and will replace the second under
  `--replace-forfeits`; a redraw on the screen is the other way through.
- **A stored `format` map keeps the keys of a format it used to be**, because a
  merge write only adds. A Women's Kyu and a Women's Senior both read
  `type: "round-robin"` with `seedingMatches`, `seedCount` *and* `groups` and
  `advancePerGroup` on the same document — and had recorded them as
  corrected to `seeded` months earlier, which is how a correction that never
  landed stayed written down as done. Write the whole map:
  `batch.update(ref, { format: {…} })` replaces a top-level map where
  `set(…, { merge: true })` merges into it.
- **`Match.sequence` restarts per division *and* per court.** One court
  holds five matches numbered 1. Anything that sorts a court's matches by the
  number alone therefore deals its divisions out round by round — which is what
  `/admin/matches` and `/score/[court]` did — and any code
  that treats "match 4" as identifying a match on a court is wrong twice over.
  The identifier is the *code*, `MKA4`, which carries the division and the
  court; the running order is `courtOrder(schedule, court)`, which is the grid's
  block order and then the number inside the block.
- **A match with no split label belongs to no block, and that is most of the
  "unscheduled" ones.** A division block claims matches on its court whose
  `splitLabel` matches its own, so the matches a split division fights *across*
  its courts — the cross-court semis and final, which carry no label — are
  claimed by nothing. Two cases come out of that, and only one of them is fine:

  - `finalStage: "end-of-tournament"` draws the final on court A wherever the
    division runs, and the row that announces it is a `ceremony`, which claims
    no matches at all. **Expected.** Eleven real matches and eight of the
    2027 demo's are exactly this: the finals are in the finals row, at 17:30,
    which is where the hall is told they are.
  - `finalStage: "inline"` on a division split across courts draws the final on
    the leftmost of them — a court that *does* have a block for the division,
    which still will not take it. **A real gap**, one match per such division
    (`mens-1-2-dan__final` in the demo). Claiming label-less matches would fix
    it and break the case above, which is why it has not simply been done.

  So the Matches board saying "8 matches on a court their division is not on the
  grid for" does not mean a division is missing from the grid — check
  `scheduleProblems`, which says that directly, before believing it.
- **An ignored `apphosting.yaml` deploys an app with no configuration at all,
  and neither symptom points at the file.** App Hosting uploads the source
  honouring ignore rules, so gitignoring `apphosting.yaml` — which looks
  prudent, since it holds your project values — silently strips every
  environment variable out of the build. What you then see is two unrelated-
  looking failures: `auth/invalid-api-key` in the browser, because
  `NEXT_PUBLIC_*` are inlined at BUILD time and there were none; and every
  Firestore read coming back empty on the server, because `FIREBASE_PROJECT_ID`
  was missing so the Admin SDK could not tell which project it was acting on.
  The landing page renders its "details will be announced shortly" fallback and
  looks like an un-seeded tournament. It is not — the data is there.
  **The tell is the client bundle**: fetch the deployed `/_next/static/chunks/`
  files and grep for the API key. If it is not inlined anywhere, the build had
  no config and nothing about IAM, seeding or Firestore rules is worth
  investigating yet. Found on this repository's first deploy, after an IAM
  grant that was needed but was not the cause.
- **A CRLF `.env.local` silently parses as empty, and every script blames the
  wrong thing.** The scripts read the file with a hand-rolled parser rather
  than a dotenv dependency, and it matched lines with `/^([A-Z0-9_]+)=(.*)$/`.
  In JavaScript `.` does not match `\r`, so on a CRLF file *no line matches at
  all* — `env` comes back empty and the first symptom is
  `Cannot read properties of undefined (reading 'replace')` on
  `FIREBASE_PRIVATE_KEY`, which reads like a missing or malformed key. It is
  not: the key is fine and the file is fine. Windows editors, and anything that
  rewrites the file in text mode, produce CRLF as a matter of course. Fixed in
  all 21 scripts by splitting on `/\r?\n/`. If you write another script that
  reads `.env.local`, copy the parser from `seed.mjs` rather than retyping it.
- **Never drive an admin screen with a click sweep that matches buttons by their
  text.** On `/admin/shinpan` the rank-band buttons ("4 Dan and above", "7 Dan
  and above") save the moment they are clicked, with no confirmation and no
  dirty-state guard — and they look exactly like the person rows, which change
  only the draft. A `querySelectorAll("button")` filtered on `/Dan/` matched the
  bands rather than the people and set the tournament's shinpan rank bar three
  times in a second, emptying the board because the list is derived from the
  bar. Click by an element reference read from the page, having positively
  identified it, or not at all. The same hazard exists anywhere a screen mixes
  save-on-click controls with draft-only ones.
- **Read the audit log before restoring anything from a snapshot.** A snapshot
  is only as good as its timestamp, and this project's snapshots are taken by
  hand. Restoring `shinpan` from an eight-hour-old snapshot overwrote four saves
  the organizer had made since — and the audit log said so plainly:
  `shinpan.saved`, *"77 on the list, 29 assigned to a court"*, ninety minutes
  after the snapshot was written. Query it by **`createdAt`**, not `at`; the
  field is `createdAt` and an `orderBy("at")` silently returns nothing.
- **Firestore keeps about an hour of read-time history, and this project has
  nothing beyond it.** `gcloud firestore databases describe --project
  <your-project-id>` reports `POINT_IN_TIME_RECOVERY_DISABLED` and an
  `earliestVersionTime` roughly an hour old. Within that window a past state is
  readable — but only over the **REST API**, which takes a `readTime` query
  parameter on a document list; the Admin SDK's `get()` has no equivalent. Mint
  a token with `GoogleAuth` from the same service-account credentials, then
  `GET …/documents/tournaments/<year>/<collection>?readTime=<ISO>`. That is what
  recovered the shinpan board on 2026-08-15. After the hour, there is nothing —
  see.

## Found across (2026-08-25) — the public scores work

Each of these cost real time in one session, and none is visible from the code
that contains it.

- **A guard that asks "is this *not* a team" abbreviates whatever it has not
  been told about.** `PublicSheetEntrant` never carried `kind`, so `entrant.kind
  !== "team"` was true for every public entrant and "BAY A" shipped to the live
  sheet as "B. A". Both name shorteners now ask `kind === "individual"`, so a
  missing kind leaves a name whole. **Ask the positive question wherever the
  fallback is destructive.**
- **A component that rebuilds a row field by field drops new fields silently,
  and `tsc` cannot see it** — every extra field of `SheetMatch` is optional.
  `bracket-tree.tsx` swallowed `winner` and an organizer's own bracket showed
  nothing. Grep the rebuilders when you add a field to a shared shape.
- **`bg-inherit` does not carry a colour down.** `background-color: inherit`
  takes the *parent's computed value*, so it only works when every ancestor in
  between also inherits. It computed to `rgba(0,0,0,0)` for the frozen bracket
  column, which would have let the lines scroll through the names. `--card` and
  `--background` differ in both themes, so there is no one safe token: the sheet
  takes a named `surface` prop.
- **`auto` grid columns move the centre between rows.** A column sized to its
  own content is a column that changes width when a row carries the word
  "hantei" — and again between a collapsed team match and an open one. Every
  track that has to line up across rows is a **named width**. A `border-left`
  also sits on a cell's *edge* while a glyph sits in its *middle*; a rule that
  must align with something above it is a centred child, not a border.
- **`check-contrast` reads the source, not the stylesheet.** It flagged
  `bg-primary/N` beside `text-primary-foreground` twice: once for the class, and
  once more for a **comment naming the class**.
- **A layout renders once and is kept across every client-side navigation.**
  This is written down for the desk menu and it caught the phone
  bottom bar too. Anything that has to know the current path belongs in
  `program-menu.tsx`, not in `layout.tsx`.
- **`NavKey` and the path→key map are two lists.** `/scores` had a key and no
  map entry, so "you are here" silently missed it on every surface from the day
  it shipped. `verify:nav` now walks every link and asserts it marks itself.
- **Autosave means a score object exists before anything has been scored.** The
  court sheet saves a second after it is opened, so a sheet somebody merely
  looked at carries `0–0` with no events. Reading `state` alone is not enough
  either — an organizer can enter a whole team match on the Match Board without
  its bouts being called fought, and `state` stays `upcoming` with four real
  points on it. **Read the events.**
- **A rule change only reaches matches that are saved again.** `tallyMatch` runs
  on save, so changing it leaves every stored score untouched. Re-tally
  out-of-band from each match's own stored events with the shipped function, dry
  run first — and note that `fillPlaceholders` reaches `next/headers` and will
  not load outside the app, so advancement still needs **Refill blanks** on
  `/admin/matches`.

## Found across, step 3 (2026-08-25) — the stated order

- **A key built from two names is not unique when two people can meet twice.**
  The round-robin matrix keys a cell by `"<red>|<white>"`, and a group's final
  is the same two labels as their pool meeting — so the final silently
  overwrote the pool cell, and Freshman Youth's live sheet showed R. Kim
  beating A. Hotei where they had drawn 1–1. Anything keyed by a pairing needs
  the stage in the key or a filter before it.
- **The same root cause was also in the arithmetic, and had a copy that did not
  exist.** `standingAt` had always filtered to `pool | seeding` privately;
  `program-day.ts` handed `groupStandings` every match in the division, so a
  final counted as a pool win and Total Wins read 2 for a pool won once. **A
  filter that only one caller applies is a bug in every other caller** —
  `poolMatchesOf` is now the single-sourced predicate.
- **Spread props skip TypeScript's excess-property check.** Passing a new prop
  as `{...(row.standings ? { standings: row.standings } : {})}` to a component
  that does not declare it compiles clean and does nothing at runtime. `tsc`
  passed on a whole pass of UI wiring that was not connected. If a component is
  meant to receive something new, add it to the prop type first and let the
  compiler find the call sites.
- **A screen can be missing the very thing it is for.** Step 2 put the tie
  call-out in the shared matrix component and the public page passed the
  `standings` it reads — `/admin/brackets` never had. The organizer who has to
  settle a tie was the only person not being shown one, for a whole session,
  and the component looked correct from either end. Check every consumer of a
  shared component when the new behaviour depends on an optional prop.
- **A stored shape that gains a field can leak it through a public read.** A
  `RoundRobinGroup` was three harmless fields and `program-day.ts` passed it
  whole; the new `statedOrder` on it carries the organizer's email. **Rebuild a
  public shape field by field** — the rule the rest of that file already
  followed.
- **Two guards that look like one.** `standings` reaches the matrix only when
  `!print`, so the tie line cannot print. `groups` is passed to print as well,
  so anything hung off the *group* prints unless separately guarded. Inheriting
  a guard from a neighbouring prop is not inheriting it.
- **A fixture that agrees with the answer proves nothing.** The first
  end-to-end check of a discarded stated order passed while testing nothing:
  the order named Ben, Chie, Ayako and the corrected table happened to give the
  same three in the same order. Choose fixture data where the right answer and
  the wrong answer differ, or the assertion is decorative.

- **A leftover git worktree gets linted, and it is a whole second copy of the
  repo.** `eslint.config.mjs` ignores `".next/**"`, which is anchored at the
  root and does not match `.claude/worktrees/<name>/.next/`. One abandoned
  worktree took `npm run lint` from clean to 610 errors and 18,567 warnings,
  every one of them in generated or duplicated files. `.claude/**` is ignored
  now — but the general shape is worth remembering: **a root-anchored ignore
  does not cover a nested copy**, and a background task that runs in a worktree
  leaves one behind whenever it changed something.

- **A `set` on an archive is not a merge, and "no results" can mean "results
  somewhere else".** `archiveYear` wrote `meta/archive` with `set`, so closing
  out a year transcribed from a spreadsheet would have replaced real placings
  with an empty snapshot. What hid it was the guard in front: the "no results
  recorded" refusal fired first and read as a bug in the close-out, because the
  year visibly *has* results — on the imported entry the check does not look at.
  **A refusal that is right for the wrong reason is worse than no refusal**: it
  looks like something to work around.
- **The rebuilder trap caught itself, one session after being written down.**
  `YearRow` gained an optional `archiveImported`; `/admin/settings/page.tsx`
  rebuilds that row field by field and dropped it, compiling clean and doing
  nothing. It was found only because docs/TRAPS.md says to grep the rebuilders
  when a shared shape gains a field. Keep doing that.


## Found while splitting the last eight large files (2026-09-02)

- **An exported `let` is assignable in one file and not across two.**
  `pricing-editor.tsx` and `divisions-editor.tsx` each kept a module-level
  `export let rowSeq = 0` that another part of the same file incremented. That
  is legal while it is one file. The moment the incrementing half moves next
  door it is `TS2632: Cannot assign to 'rowSeq' because it is an import`, and
  the fix is not a workaround — a counter that hands out values should always
  have been `nextRowSeq()`. **A split does not create this bug; it reveals a
  module boundary the file never had.**

- **You cannot decide an import is unused by searching the file for its name.**
  A first attempt at pruning leftover imports asked "does this identifier appear
  outside the import block?" It gets `<Plus />` right and the sentence
  `Plus <strong>{n}</strong>` wrong — JSX prose is not code, and no amount of
  regex tells them apart. Worse, when the test itself was broken the answer was
  "no" for everything and it deleted **408 imports across 16 files** in one
  pass. Two lessons: **build the import list from what the file needs, not from
  what it appears not to need**, and when a mechanical edit reports an
  implausibly large number, read the number before reading the diff.

- **The heredoc ate the backslashes again, and this time it was silent.**
  `new RegExp(\`\\b${name}\\b\`)` written through `bash <<'EOF'` reached disk as
  `\b` — a literal backspace, which is a perfectly valid regex that matches
  nothing. No syntax error, no warning, just a function that always returns
  false. Quoted heredocs are supposed to prevent this and did not. **Write
  scripts with the Write tool.** The recovery worked only because the pre-split
  originals were still in `HEAD`; had that commit not existed, an hour of
  splitting would have been unrecoverable.

- **Working-tree line endings can disagree with what git stores.**
  `ARCHITECTURE.md` was CRLF on disk while git held LF, so `git status` was
  clean and a multi-line Python anchor silently failed to match. `.gitattributes`
  pins `eol=lf`; something had written the file in text mode since. When an
  anchor that is visibly present will not match, check the bytes before
  doubting the string.

---

## Found while building dojo entry (2026-09-05)

- **A setting that nothing reads is indistinguishable from one that works.**
  `registrationMode` was written by the setup wizard from the day it was added,
  and read by no code anywhere in the app. The design note claimed it was
  "honoured where that is cheap" and the wizard's own option hint described
  behaviour that did not exist. Nobody noticed for a month, because the only
  way to notice is to change the setting and check that *something else*
  changes. **A smoke test for a setting has to exercise both positions against
  one deployment** — `smoke:dojo-entry` flips it four times and asserts on what
  the other screens do, which is why it is 24 checks for one boolean-ish field.

- **A quote will happily price an unfinished cart, and the number looks real.**
  The entry screen showed a confident `$0.00` beside a list that still said
  "7 things still needed" — somebody with no days selected genuinely costs
  nothing, so the server was right and the screen was misleading. A partial
  total is the worst shape a money figure can take: not missing, not wrong,
  just true of a cart nobody is going to submit, and it reads as "entering is
  free". **Withhold the figure until the inputs are complete**; the fetch can
  carry on in the background so it appears the instant they are.

- **`check-contrast` reads a 400-character window, so a tint and a
  full-strength surface near each other trip it.** A banner using
  `bg-primary/5` with a `bg-primary text-primary-foreground` button inside it
  fails `foreground tokens on an alpha tint of their own background`, even
  though each half is individually fine. The heuristic is right about the thing
  that matters — `--primary-foreground` cannot stand on the page by itself, so
  a reader has to work out which of two backgrounds each piece of text is on.
  **Do not widen the check to make the pairing pass.** Put the emphasis in the
  border and leave the panel `bg-muted/40`, which is the pattern the rest of
  the app already uses.

- **A JSX comment cannot be the first thing inside `{cond && (`.** Moving an
  explanatory comment into a conditional block produced six cascading parse
  errors starting forty lines below the actual mistake. The comment goes
  *above* the `{cond && (`, not inside it.

- **Restoring a real document needs the absence recorded, not a default.**
  `smoke:dojo-entry` has to change two fields on the live settings document
  because there is no other way to exercise a setting that gates a whole
  surface. It captures `?? null` and restores with `FieldValue.delete()` for a
  null, so a field that was absent goes back to absent — writing the default
  instead would be a script quietly answering a question the organizers had
  not. A failed restore exits non-zero and prints the values to set by hand;
  it is a failure of the run, not a footnote to it. The same session proved why
  by running a throwaway fixture's `up` twice, overwriting its own backup with
  its own values — the fixture now refuses a second `up`.

## Found while adding pools of three (2026-09-05)

- **The pool crossing has a fixed point, and it only shows at odd pool counts.**
  The format places pool winners at seed slots 1…P and runners-up at P+1…2P, so
  the winner of pool 1 meets the runner-up from pool 8 and nobody meets somebody
  from their own pool. That holds exactly while P is a power of two. At 3, 7, 11,
  13 and 15 pools the arithmetic folds back on itself and one pool's winner is
  drawn against its own runner-up — a rematch of a match fought that morning,
  which is the one thing the crossing exists to prevent. It is repaired in
  `qualifierSlots` by exchanging that runner-up with another. **The trap is that
  eight pools is the example everybody works through**, and eight is a power of
  two, so the rule looks correct on the only case anybody checks by hand.
  `verify:brackets` walks every count from 2 to 16 for this reason.

- **A regex was a second, silent copy of a limit that lived somewhere else.**
  `placeholders-resolve.ts` matched a group placing with `/^([A-D])(\d)$/`,
  because a round-robin runs at most four groups. Pools of three run up to
  sixteen, so `"E1"` matched nothing, `resolveRef` returned `undefined`, and the
  slot stayed blank on the sheet — the same outcome as a group that has not
  finished yet, with nothing anywhere distinguishing the two. It now matches any
  letter and lets the group list be the only thing that knows which labels
  exist. **Look for range literals that restate a limit owned elsewhere**; they
  fail by resolving to nothing rather than by throwing.

- **The seeding this format asks for is inverted from the rest of the tool, and
  that is the organizer's call rather than a bug.** Snaking seeds 1–8 into pools
  A–H and 9–16 back across H–A puts seeds 8 and 9 in the same pool, so pool H's
  runner-up is usually the strongest runner-up in the field. Pairing H2 against
  A1 therefore hands the top seed the hardest first knockout match while seed 8
  draws seed 16. Every other format here works to keep the strongest apart for as
  long as possible. The crossing is doing its job — preventing a pool rematch —
  and the fairness falls out backwards as a side effect. Written down because it
  looks like an ordering mistake and is not one; changing it means changing which
  runner-up each winner meets, not the snake.
