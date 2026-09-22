# Your workbook is the database

What is built, why each decision went the way it did, and what is deliberately
not built yet. This is the first of the modules — one piece of the app usable
on its own — and the reasoning that shaped it applies to the ones that follow.

Everything below is built and covered by `npm run verify:workbook` (30 checks,
including a replay of the sample program's printed sheets through the reader) and
`npm run verify:engine` (the two front doors reach 81 modules, none of which
needs a server).

---

## The problem it solves

Most tournaments run on a spreadsheet. A sheet of who entered, a sheet of
divisions, a column marking who has paid — and then a night of retyping the
roster into brackets by hand, and redoing the printed program each time somebody
withdraws. The value of this app was always the connection between the roster
and the draw, and that connection does not need the database the rest of the
app runs on. The draw is pure: it has never imported Firebase.

So your workbook is the database. It goes in with four sheets and comes out with
three more, and the app's own screens, data and menus are untouched. If the app
went away tomorrow, the draw would still run from a clone with no configuration.

---

## 1. What is built

**Four sheets in.** Event (name, year, courts), Divisions (one row per division
with its format), Entrants (one row per person, with Paid), Teams (one row per
team in a team division). The template writes its instructions inside the file,
on `#` lines the reader skips, because that is where somebody filling it in will
read them. A filled sample is a separate file: a template that has to be cleaned
up before it is safe will one day print a person called "Example".

**Three sheets out**, into a copy of the organizer's workbook beside their own
sheets. *Draw* is every division as the printed sheet lists it, laid out by
`bracketDiagram` — the same geometry the app prints, so a competitor who drew a
bye is one name in the left-hand column like everybody else. *Matches* is every
match by court, division by division in the order the Divisions sheet listed
them, in calling order, with a Winner column left blank for a pen. *Problems* is
everything the reader and the draw had to say, with the row it was about.

**Three callers of the same four functions.** `scripts/workbook.mjs` is the
command; `/modules` is the page; `lib/workbook-file.ts` is the only place any
spreadsheet library is touched, and both callers go through it. The pure module
`lib/workbook/` takes rows of cells and returns rows of cells, which is why
`verify:workbook` needs no file. The app's own import and export are meant to be
the next callers of the same reader and writer rather than a second definition
of what a complete workbook is — see the list of what is not built, below.

**Two front doors.** `lib/engine-day.ts` and `lib/engine-entry.ts` re-export,
and only re-export, the two pure clusters the codebase already had: the
tournament day (draw, scoring, standings, schedule, referees, publication, and reading a
workbook) and the entry (eligibility, pricing, what a complete entry is). They
exist so a developer has one thing to import and so `verify:engine` has one
place to start walking from.

## 2. The decisions

**The template dictates the columns.** Each accepts generous spellings — Dojo
for Club, Rank for Grade, a single Name column instead of First and Last — and
`verify:workbook` asserts every header the template writes is one the reader
maps, so it cannot teach a spelling that is then ignored. A mapping sheet for a
foreign workbook is not built until the first one arrives.

**Paid is a flag, and nothing is priced.** A blank is unpaid, because the column
is a mark somebody makes when money arrives; "maybe" is a problem, not a no.
Pricing belongs to a spreadsheet's own formulae if an organizer wants it there,
and a prices sheet in the template is the intended route. Not built.

**A grade is never guessed, and the person is still drawn.** `parseRank` is the
roster import's parser and says `null` for anything it is not sure of, including
a blank. The roster import stops there because a representative is looking at a
screen and can fix the card. Here there is no screen, so the person is drawn at
the floor and the Problems sheet says so in its first lines, in capitals. A sheet
with somebody missing is a worse draft than a sheet with somebody seeded low and
a loud note. What must never happen is the silent version.

**A team is seeded on its club, not on who stands on it.** The sheet of teams does
not ask who is on a team, because composition is decided on the day, after the
draw. A club's teams are seeded on the club's grades sliced by letter, A
strongest — the same `assumedTeamStrengths` rule `brackets-admin.ts` applies,
for the same reasons it gives. A composite team has no one club to assume from
and seeds at the floor, and the sheet says so.

**A blank format is proposed, and the reason is written down.** `proposeFormat`
is the schedule screen's rule, applied to how many entered, with its courts
remapped onto the ones the Event sheet actually has. The proposal's own sentence
goes on the Draw sheet so the organizer can disagree with it. Double elimination
is refused by name rather than drawn wrongly.

**A draw made on paper is honoured line for line.** Split and Line columns
become `DrawInput.placement`, and the tree, the stages and the running order are
then the same code as a generated draw. The sheet's size is the smallest power
of two that holds the highest line and every entrant, which is what a real sheet
is. Lines on a round robin are reported and ignored. This is also what makes the
golden test honest: the transcription of the sample program *is* a workbook with
those two columns, and it has to come out as the program printed it.

**The input is never written to.** The drawn workbook is a copy beside it, and
the command refuses `--out` pointing at the input unless `--in-place` is given
as well.

**No guard on the Server Function, deliberately.** Every other one in the app
starts with a `require*()` because it reads or writes the tournament. This one
reads nothing and writes nothing — the file is parsed in memory, drawn, and
handed back inside the result, and the page says so. What is bounded instead is
cost: a size cap, and the framework's own body limit behind it.

**A date cell never passes through a time zone.** The library hands a date cell
over as a `Date` built from a spreadsheet's serial number in UTC; the wrapper
takes the serial straight back out by arithmetic and `serialToDate` turns it
into a `"YYYY-MM-DD"` string by integer arithmetic, the phantom 1900-02-29
refused. No sheet in the first version carries a date, and the rule is there
before the first one does.

**The library's own `Buffer` type is cast in one place.** Its declaration names
a `Buffer` a current Node `Buffer` no longer satisfies on paper while satisfying
it in fact. The cast is confined to one alias in `workbook-file.ts` so the
mismatch has one address.

## 3. What is checked

`verify:workbook`: the date arithmetic against known serials; yes/no; loose
headers; comment lines; every refusal the reader makes; every format word; the
template's columns against the reader's; the sample reading and drawing clean;
club-seeded teams; a paper draw honoured; the transcribed sample reproducing
the printed matches; the Matches sheet's order and its blank Winner; the Draw
sheet listing every entrant exactly once; the same workbook drawn twice being
the same draw.

`verify:engine` never imports the engine. It reads source, follows every import
statement reachable from the two barrels, and fails on the first `server-only`,
Firebase, Next, React or anything under `app/` or `components/`. It also holds
the barrels to being barrels, and checks that a request-bound module of each kind
is *not* reachable.

## 4. Not built, and in what order it should be

- **Results read back.** The Matches sheet has a Winner column; nothing reads it
  yet. Standings and placings from a filled sheet are the next command, and the
  pure functions for them already exist in `standings.ts`.
- **The app's own export, through the same writer.** Every feature's data as
  sheets — entrants, draws, the running order, results, check-ins, meals,
  referees — is `drawSheets`' shape applied to Firestore data. The bus-factor
  answer to the question that started this.
- **The app's own import, through the same reader.** An entrant source that is
  not a registration, with the organizer declaring at first import whether a spreadsheet or the app is the truth afterwards.
- **A prices sheet with formulae** in the template, so money is decided in a
spreadsheet and never here.
- **A mapping sheet** for a workbook whose columns are somebody else's, when the
  first one arrives.
- **An offline page.** The `/modules` page parses on the server. A single file
  that works from a USB stick in the hall needs the reader and writer running in
  a browser, which is why they take rows and not files.
- **Live scoring.** The one thing that resists a file: the match record's update
  timestamp is the concurrency token, and two courts writing one file collide.
  Results go on the Matches sheet the way they always have.

## If you extend this

- `lib/workbook/` stays pure and returns its own types. The file is
  `workbook-file.ts`'s problem, and a browser's later.
- A column added to the template needs a spelling in the reader's column table;
  `verify:workbook` refuses a template column nobody reads.
- The app's import must call `readWorkbook`. A second parser is how two screens
  come to disagree about what a complete workbook is — the same rule the roster
  import and the organizer's club import already keep.
- A format the reader cannot express is a problem on the row and a proposal,
  never a silently different draw.
