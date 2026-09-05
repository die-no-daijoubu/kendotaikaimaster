# Design: shinsa

> **Status: built, 3 Sep 2026.** All four decisions stand as written. Two
> details of the *model* below were changed while building, and both are
> recorded at the end under "What was built differently".
>
> Four decisions were taken by the organizer on 3 Sep 2026 and are recorded as
> answers, not options: registration only, refuse-with-grace-and-exception,
> per-grade fees with a non-member surcharge, and both a day kind and a
> per-day flag.

## The problem

A weekend is often three things, not two: a seminar, a **shinsa** — the
promotion examination — and a tournament. The app knows about two of them. A
club running the common shape has nowhere to put the exam, nowhere to collect
the candidates, and no way to charge for it.

The registration list a shinsa needs is not the one a tournament needs. It
carries a candidate's name, sex, date of birth, AUSKF ID, the rank they hold,
**when and where they were granted it**, the rank they are testing for, whether
this is a kata-only retest, whether they are a member of the hosting federation,
and the fee that follows from those answers.

## What was researched, and what it settled

Two things were checked against real federations rather than assumed.

**Waiting periods are real, published, and per grade.** US regional
federations state them plainly, in this shape:

| Testing for | Required since the current grade | Minimum age |
|---|---|---|
| 6–1 Kyu | none | none |
| 1 Dan | 3 months after 1 Kyu | 13 |
| 2 Dan | 1 year after 1 Dan | — |
| 3 Dan | 2 years after 2 Dan | — |
| 4 Dan | 3 years after 3 Dan | — |

**Which grade you may sit for follows from the one you hold.** Added
2026-09-03, and it is a separate rule from the waiting periods above — a
candidate can satisfy every waiting period and still be asking for the wrong
grade.

- **At or below 2 Kyu**, any kyu grade above what is held, up to and including
  2 Kyu. Somebody with no rank at all may sit for 6 Kyu or for 2 Kyu; a 5 Kyu
  may sit for 4, 3 or 2. The kyu grades are a dojo's own business, and a
  candidate who has trained two years without ever being formally graded should
  not have to sit four exams to catch up.
- **From 2 Kyu upward**, exactly the next grade. 2 Kyu tests for 1 Kyu, 1 Kyu
  for 1 Dan, 1 Dan for 2 Dan. Dan grades are not skipped.

### An exception is a name, and now it can be a claim

Added 2026-09-04, and it is the one place a candidate touches a rule.

A candidate the rules refuse is shown the refusal on the registration form —
`checkShinsaEligibility` run in the browser, the same pure function the server
runs — and under it, two boxes: **the name of the sensei who granted an
exception, and the federation that sensei grades under.** Both or neither. A
name on its own is not a trace anybody can follow, because kendo has more than
one Tanaka Sensei and an organizer checking a stranger's claim needs to know
which body to ask.

**It is a claim, not a grant, and the data says so.** `admitToShinsa` stamps
anything arriving from the public form `selfDeclared`; the panel's printed list
prints it as *"Exception claimed: K. Tanaka (their federation)"* rather than
*"Exception:"*; and an organizer saving the same entry from the desk replaces
it with their own decision, unstamped. Nobody's approval is forged by a
candidate typing a name.

Before this the public schema had no such field at all, on the rule that a
registrant does not get to grant themselves one. That rule is intact. What
changed is that the refusal is no longer a dead end: a candidate with genuine
permission used to meet it, write to the organizers, and have the exception
typed in at the desk days later — off-record in between. Recording the claim
where it is made is the smaller lie, and the only one of the two that leaves a
trace.

`candidateGrades` in `lib/shinsa.ts` is the only definition of it. The form
draws its picker from that function and `checkShinsaEligibility` enforces it, so
the list somebody is offered and the list the server accepts cannot drift apart
— and the picker disappears entirely where there is one answer, which is every
candidate at 1 Kyu or above. Like every other rule here it is exceptable by a
**name**: an examiner who decides somebody may double-grade can record that,
and what is refused is skipping a grade silently.

Before this, the only check was "higher than what is held", so a 1 Kyu could be
offered 4 Dan and the entry would be taken — the waiting period being measured
from a 1 Kyu certificate that says nothing about 4 Dan.

5 Dan and above are not in that table because they are normally examined by
AUSKF rather than at a local event. The app must therefore treat the table as
**configuration, not law** — see below.

**Fees rise with the grade, and differ between federations.** One charges $30
for a youth kyu, $40 for an adult kyu, then $50 / $60 / $70 / $80 for 1st
through 4th Dan. Another event charges **$40 for a 3 Dan test**
at a different event — where another would charge $70. So there is no such
thing as *the* shinsa fee, and hard-coding one would be wrong everywhere.

Menjo — the certificate fee a successful candidate pays afterwards — is
deliberately out of scope. AUSKF collects it separately, after the result, at
their own payment address. It is not this app's money to handle.

## The decisions

### 1. Registration only

The app collects candidates, prints the panel's list and takes the fee. It does
**not** record pass or fail, and does not track menjo.

That boundary is worth stating rather than assuming. A grading record is a
different kind of document from an entry list: it is the basis of somebody's
rank, it is corrected by examiners rather than by an organizer, and holding it
raises questions about who may read and amend it that an entry list does not.
The federation already runs that system.

### 2. Eligibility is enforced, with a grace period and a recorded exception

The one decision that had a caveat attached, and the caveat is the design.

- The waiting period is measured from `rankDate` to the **date of the shinsa**.
- A candidate short by **14 days or less** is accepted without comment. Rank
  dates are transcribed from certificates and off-by-a-fortnight is a
  transcription artefact, not an ineligible candidate.
- A candidate short by more than that is **refused** — unless an exception is
  recorded, which names **who granted it**. An exception with no name attached
  is not an exception; it is somebody bypassing a rule and leaving no trace.

**The table is configuration.** Federations differ, they revise, and 5 Dan and
above are not covered by the one researched. Shipping one federation's numbers
as compiled-in law would make the app wrong for everybody else and unfixable
without a deploy.

### 3. Fees are per grade, with a non-member surcharge

A price item per testable grade, edited on the Prices screen like meals and day
passes, plus an optional surcharge when **FED. MEMBER** is no.

The youth/adult kyu split falls out of the age the registration already
collects, so it needs no separate switch.

### 4. Both a day kind and a per-day flag

`EventDay.kind` gains `"shinsa"`, for the three-day shape where the exam has a
day of its own.

A day also gains a flag saying a shinsa runs alongside it — because that is how
several real events do it: an exam on the same day as the divisions, where
forcing a separate day for a two-hour session would misdescribe it.

**The two are not alternatives and the distinction is not cosmetic:** a shinsa
day sells a day pass of its own, and a shinsa attached to a tournament day does
not.

## The model

```
EventDay
  kind: "seminar" | "tournament" | "shinsa"     ← third value
  hasShinsa?: boolean                            ← on any day

Registration
  shinsa?: {
    sex, dateOfBirth, federationId,
    currentRank, rankDate?, rankLocation?,
    testingFor,                 // the grade being examined
    kataOnly: boolean,
    federationMember: boolean,
    exception?: { grantedBy, federation?, note?, selfDeclared? }
  }
```

`shinsa` is nested rather than spread across the registration, because every
field in it is meaningless to somebody who is only competing — and a flat
record with eleven usually-empty columns is how a form starts asking everybody
for their date of birth.

**`dateOfBirth` deserves a note.** The registration already holds an age *band*
for eligibility; a shinsa needs the actual date, because it goes on the panel's
list and on the certificate. It is more personal than anything the app
currently stores about a competitor, which is a reason to collect it only from
shinsa candidates and to keep it off every public surface — the same rule
`/participants` already follows for email and phone.

## What breaks

Thirteen places compare `EventDay.kind`, and each has to say what it does with a
third value. That is the same exhaustive-union pressure the fourth bracket
format applied, and it is the argument for the union rather than a complaint
about it: the compiler names every screen that has an opinion about what kind of
day this is.

Nine more mention seminar numbering. A shinsa is not numbered — nobody runs
"the 37th shinsa" — so those stay as they are.

## Not in scope

- **Pass, fail, and menjo.** Decision 1.
- **SafeSport, essays and kodansha paperwork.** AUSKF requires those for 5 Dan
  and above, submitted to AUSKF rather than to the host, and they are not the
  host's to collect.
- **Deciding what a federation's waiting periods are.** The app enforces
  whatever it is configured with, and ships a published table's shape as the
  sample.

## What was built differently

Two changes, both to the record shape and both for the same reason: the
registration already held the fact.

**`sex`, `dateOfBirth` and `currentRank` are not inside `shinsa`.** They are
`gender`, `dateOfBirth` and `rank` on the registration, and have been all
along. A second copy is a copy that can disagree with the first, and the one
the panel's list prints would be the one nobody edits. What the note wanted
still holds: `dateOfBirth` is optional for a competitor and **required** for a
candidate, which `admitToShinsa` enforces, and the form asks for it only once
somebody says they are sitting the exam.

**`middleName` is gone and `federationId` is required** — both changed
2026-09-03. The middle name existed because a certificate carries a full legal
name and a registration carries the name somebody competes under; in practice
it was an optional box nobody filled in, and the panel's list reads fine
without it. The id went the other way for a concrete reason: the federation
files the grading against that number, so a candidate without one is a
candidate whose pass cannot be filed. Asking at registration is a minute;
chasing it afterwards is a week. Entries written before that date may carry
neither, so anything reading a stored registration still copes with an absent
id.

**`hasShinsa` is per day, and `kind: "shinsa"` is a day of its own** — as
designed — but the *thirteen sites* the note predicted did not materialise as a
compile error. `EventDay.kind` is compared with `===` rather than switched on,
so TypeScript named nothing. Each site was read instead. Almost all of them ask
"is this the tournament day", and a shinsa day is not, so almost all of them
were already right. The ones that changed are the two pickers, the public
weekend card, and the two schemas.

## Order of work

1. `EventDay.kind` gains `"shinsa"`, plus `hasShinsa`, and the thirteen sites.
2. The pure eligibility rule — waiting periods, grace, exception — with its
   own verify suite. No UI depends on it, and it is the part that must not be
   wrong.
3. The registration step and the `shinsa` record.
4. Per-grade fees and the non-member surcharge.
5. The panel's printed list.
6. The demo: a three-day December weekend with a shinsa day.

All six are done. The demo weekend is in `scripts/seed-demo.mjs` rather than
`src/lib/seed/` — the seed is the starting point for anybody's event, and
changing its shape to match one shop window broke twenty checks in
`verify:pricing` the first time it was tried.

## Sources

- [AUSKF promotion exam forms and instructions](https://www.auskf.org/forms/promotion-exams)
- [SCKF external shinsa application notes](https://www.eanet.com/sckf/doc/shinsa_ext_notes.htm)
