# A club's roster, from a spreadsheet

What is built, why each decision went the way it did, and the one concern that
shaped the whole thing. [DESIGN-DOJO-ENTRY.md](DESIGN-DOJO-ENTRY.md) is where a
club entering its own members was built; this is the file it arrives in.

Everything below is built and covered by `npm run verify:roster-csv` (42 checks)
and by the source-level assertions in `verify:dojo-entry` and
`verify:rehearsal`.

---

## The problem it solves

A representative with thirty members has them in a spreadsheet already. Retyping
that into a form one card at a time is the real cost of the dojo-entry path, and
it is why a club secretary emails the organizers a file instead — which is how a
roster full of names and grades ends up in an inbox, and then in three
volunteers' download folders.

So the file is read *into* the app rather than around it.

---

## 1. The event chooses one, not both

`TournamentSettings.dojoEntryMethod` — asked in the setup wizard beside "who
enters", editable afterwards on `/admin/config`. **Absent means `"form"`**,
which is the screen every event has had.

| | |
|---|---|
| `"form"` | A representative adds one card at a time. No upload, no template. |
| `"spreadsheet"` | Hand-adding is closed. A file is uploaded instead. |

**They are exclusive because a club that does both has entered somebody twice**,
and nothing here can tell which copy is real — the names match, the grades
match, and only the club knows. Reviewing and correcting imported rows stays open
in both, because a row that cannot be fixed is a row that cannot be entered.

On a spreadsheet event the screen starts with **no** cards. A starting card
there is one nobody can add to and nobody can complete; it only blocks the
submit until it is deleted, which is a puzzle rather than a prompt.

## 2. Two absences that keep it a shortcut

The import fills in *typing*. It is not a second way in, and two things are
missing on purpose — both asserted by `verify:roster-csv`, so neither can
reappear quietly:

- **No dojo column.** `createDojoEntry` stamps the club from the session. A
  column would be an invitation to enter another club's people by editing a
  spreadsheet.
- **No waiver field.** Whatever `dojoEntryWaiver` the event chose runs
  afterwards, unchanged.

That second absence is also the answer to the obvious worry — that bulk import
makes it too easy to enter people carelessly. **In paper mode every card still
requires the name as signed, a guardian's name for a minor, and a ticked "I have
their signed paper form", per person.** The import fills in none of them.
Sixty rows is still sixty attestations. It removes the typing and leaves the
undertaking.

## 3. It never guesses a grade

`parseRank` reads `3 dan`, `3dan`, `3-dan`, `3D`, `sandan`, `ikkyu`, `sankyu`,
`Kyoshi 7 Dan`, `mudansha` — and returns **`null`** for anything else, including
an empty cell.

The refusal is the important half. A grade that cannot be read must never
quietly become `"none"`: mudansha is a real answer, it seeds last, and a 5 Dan
dropped into a beginners' division by a silent default is discovered at the
draw, when the bracket is wrong and nobody knows why. An empty cell is `null`
for the same reason — *"they left it blank"* and *"they are ungraded"* are
different facts and a file cannot tell them apart.

**Nothing is refused for being unreadable.** A bad row still arrives carrying a
sentence, because a file rejected at the door tells a representative nothing
about which of their thirty rows was wrong. Same position `DrawResult.problems`
takes.

Surnames are never split: everything after the first token is the surname, so
`Oda-Watanabe` and `van der Oda` survive whole. The cost is a two-word given name —
`Aya Yuki Oda` reads as Aya / Yuki Oda — and `Oda, Aya Yuki` is the exact form. A
surname cut in half is a wrong name on a bracket sheet; a given name is visible
on the card in front of the representative.

## 4. The template is generated from the event

`rosterTemplate` builds a CSV carrying **this event's own** days, ages, meals and
divisions, and the columns this event actually collects.

It exists because of a real failure rather than as a nicety. A file saying
`18 and over` in its age column, against an event whose age options are
individual years, flags every single row — and no amount of forgiving matching
fixes that, because the app cannot know that "Adult" means 18 through 99 here
and something else elsewhere.

Three things it gets right, each learned the hard way:

- **It carries the columns the event requires**, driven by `settings.collect`.
  Without that it produced a file that could never make a complete entry: every
  imported card arrived needing an email and an address the file had nowhere to
  put. A template that cannot be filled in correctly is worse than none, because
  it looks official.
- **Every column it offers is one the importer maps.** Asserted, because a
  template that teaches a spelling the reader then ignores is the same failure
  wearing a different hat.
- **The example row invents nothing it cannot be sure of.** Meals and divisions
  are left blank and the guidance lines carry their accepted values. Filling them
  produced rows that were internally incoherent — a meal on a day the row does
  not attend, refused by the server with *"you are not attending that day"* — and
  an example that teaches the format and then fails leaves the reader unable to
  tell which half was wrong.

**Lines beginning `#` are skipped by the reader.** That is what lets the template
carry worked examples and the accepted spelling of every column *inside the file*
where somebody filling it in will read them, without those lines arriving as
competitors when nobody deletes them. A template that must be cleaned up before
it is safe is one that will eventually enter a person called "Example".

## 5. An organizer can do it for a club

`/admin/dojos` → **Import a club's roster from a file**, for the club that would
rather email it.

**This is not `view-as-dojo`.** That preview is deliberately read-only and
`requireDojoWrite()` refuses it, so that an impersonation cannot write — an
organizer wearing a club's session would file the club's entries as the club,
and the log would say the club did it. The import is the opposite: the organizer
is plainly themselves, `actorKind: "staff"`, and the club is named in the audit
entry rather than impersonated.

### Where the write lives, and why it moved

`lib/dojo-portal-writes/` has one rule: **no function in it accepts a dojo id.**
Every write there re-derives the club from the representative's session, which
is what stops a representative entering another club's people by posting one,
and `verify:dojo-entry` asserts it against the source text.

A shared function that takes a `dojoId` cannot live there without hollowing that
rule out. So the batch write is `lib/dojo-batch.ts`, and the portal keeps its
guarantee exactly. Two thin callers:

| | |
|---|---|
| `createDojoEntry` | `requireDojoWrite()` — dojo from the session |
| `enterDojoBatchAsOrganizer` | `requireAdmin()` — dojo chosen deliberately, named in the log |

**Nothing about what is written differs between them.** Same schema, same
pricing, same waiver rules, same single commit. One `EntryView` serves both
screens, because "what a complete entry looks like" is one rule and a second
implementation of it is how the two come to disagree.

## 6. Signing on the day

Closing a gap that predates all of this: `signWaiver` requires the registrant
themselves, and the door desk writes a paper waiver only while *creating* a
walk-up. So a competitor entered by their club in October, who ignored three
emails and turns up on the Saturday, had exactly one route — sign it on their
phone, at the desk, with a queue behind them.

`/admin/registrations/{id}` now shows the waiver, which it did not before, and
`recordPaperWaiver` lets an organizer record a signature against an entry that
has none. It is shaped like the door's paper path rather than like `signWaiver`:
`method: "paper"`, `consentToElectronicRecords: false`, **no IP and no user
agent** because there was no browser, and `recordedBy` naming the organizer. The
paper is the record; this is the index to it, and the index says who filed it.

It cannot overwrite a signature — `needsWaiver` is the same predicate
`signWaiver` uses, checked against what is stored, so a replayed request writes
nothing. A minor's form is refused until a guardian is named.

**This is why there is no third waiver mode.** "Electronic" now genuinely covers
both ways of signing on the day: the person signs their own link, or they sign
paper at the desk and an organizer records it. A mode is a promise about what
the *club* does before the event; what happens on the day is orthogonal.

---

## If you extend this

- `lib/roster-csv.ts` is pure and returns its own `ImportedPerson`, never a
  `ParticipantDraft`. A module under `lib/` importing from `app/` would invert
  the layering; the map lives in `import-roster.tsx` and is a dozen lines.
- The parser, the template and the review screen assume nothing about who is
  using them, which is why the organizer's screen is thirty lines. Keep it that
  way: a second card list is a second definition of a complete entry.
- If bulk entry ever needs more friction than it has, the honest levers are
  requiring each imported card to be opened once, or capping an import below
  `MAX_DOJO_ENTRY_BATCH`. Neither is built, and neither should be added without
  a reason more specific than unease.
