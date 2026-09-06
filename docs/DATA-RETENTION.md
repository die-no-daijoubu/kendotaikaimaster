# Personal data, and getting rid of it

This is the file for the question that arrives about three weeks after your
event: *the tournament is over — what are we still holding, and what should we
still be holding?*

**It is not legal advice, and it cannot be.** This software is self-hosted.
Every deployment is a separate Firebase project run by a different organisation
in a different place, and nobody here knows what your club has promised its
members, what your insurer requires of you, or which laws you are under. What
this file can do is say exactly what the software stores, where it stores it,
what leaves the building, and which of it the tooling can and cannot remove — so
that whoever *does* answer the legal question is answering it about the real
system.

Read [.github/SECURITY.md](../.github/SECURITY.md) alongside it. That file
covers keeping the data safe. This one covers not keeping it at all.

## The short version

- The most sensitive collection by a distance is
  `tournaments/{year}/registrations`. It holds home addresses, dates of birth,
  phone numbers, guardians' contact details for minors, and a signed waiver.
- **Deleting a year does not delete the people.** Firebase Auth accounts,
  `registrants/{uid}` and `users/{email}` live outside the year and survive it.
- **The append-only audit log holds personal data on purpose.** Correcting
  somebody's email address writes the old address and the new one into a log
  nothing in this app can delete. That is a deliberate trade, and it is the
  hardest thing here to reconcile with an erasure request.
- **Three third parties receive registrants' data** in ordinary operation: the
  mail provider, PayPal, and a geocoder. Their retention is theirs, not yours,
  and wiping your Firestore does not touch it.
- **An event can stop asking in the first place.** `settings.collect`, asked in
  the setup wizard, turns the home address and the phone number off across the
  public form, the desk, the door and the dojo portal at once. This is the only
  measure here with no downside: a field never collected cannot leak, needs no
  retention policy, and nobody can ask you to delete it.
- **Sign-in accounts can now be cleared out.** `npm run auth:cleanup` removes
  the Firebase Auth accounts that no longer belong to anybody. This used to be
  the one place where "we deleted that year" was not true.
- **A finished year can be shrunk without being deleted.** `npm run year:reduce`
  drops the home addresses, dates of birth, phone numbers and free-text notes
  from a closed year and leaves the waivers, names, results and payment records
  untouched. It is a command somebody runs, never a timer.
- **One person can now be removed without removing the year.** `/admin` has a
  redaction action per registration. It is not a delete: the entry stays, the
  audit log keeps every line, and what goes is the identifying content. See
  [Redacting one person](#redacting-one-person).

## What is stored, and where

Sensitivity below is about the harm if it leaked, not about how any law grades
it. "Survives a year delete" means `npm run year:delete -- <year> --yes` leaves
it standing.

### Inside the year — `tournaments/{year}/…`

| Collection | Personal data in it | Sensitivity | Survives a year delete |
|---|---|---|---|
| `registrations` | Full name, email, phone, home address, date of birth, gender, rank, dojo, free-text notes, meal choices, a minor's guardian by name/email/phone/relationship, the waiver with its typed signature, and a promotion-exam candidate's federation ID | **Highest** | No |
| `carts` | Payer name and email, amounts in cents, refund requests, PayPal order ids | High — financial | No |
| `audit` | The actor's email, and field-level `from`/`to` values for every change — which is to say old copies of anything above that was ever corrected | **Highest**, and append-only | No |
| `mailLog` | Recipient address, subject, flow, failure reason. Message bodies **only** while mail is paused | Medium | No |
| `dojos` | Club contacts — names, emails, phones — and the SHA-256 of the roster-portal token | Medium | No |
| `checkIns` | Who was ticked in, for which day or meal, by whom | Low | No |
| `teams`, `brackets`, `matches`, `shinpan`, `officials`, `courts` | Names, dojo affiliation, ranks, results | Low — most of it is published anyway | No |
| `meta/settings`, `meta/pricing`, `content` | None | — | No |

### Outside the year — root collections

| Path | Personal data in it | Survives a year delete |
|---|---|---|
| `registrants/{uid}` | Everyone who has ever submitted a registration, keyed by auth uid | **Yes** |
| `users/{email}` | Organizers who can sign in, keyed by lowercased email | **Yes** |
| `settings/global` | None | Yes |
| `tournaments/{year}/meta/archive` | Published placings for a finished year, as initialled names — "K. Oda" | It is inside the year, so no — but it is the record you most likely want to keep |

### Outside of Firestore entirely

These are the ones people forget, and they are why "we deleted the year" is not
the same sentence as "we deleted the data".

- **Firebase Auth accounts.** Every registrant who used an email sign-in link,
  and every organizer, exists as an Auth user with an email address and sign-in
  timestamps. They live outside every year and no year delete touches them.
  `npm run auth:cleanup` is what removes the ones nobody needs any more; the
  Firebase console is still the way to remove a specific person's on demand.
- **Firestore backups.** If point-in-time recovery or scheduled exports are
  enabled on your project — a good idea for every reason except this one — a
  document deleted today stays readable in the backup until it ages out. Know
  your retention window before telling somebody their data is gone.
- **`npm run year:snapshot` files.** The snapshot is a plain JSON file holding
  the entire year, addresses and waivers included, sitting wherever it was
  written. Usually somebody's laptop. It is not encrypted and it is not tracked,
  so nothing knows it exists to remind you about it.
- **CSV exports and `/print/*` pages.** The registrations export and the printed
  program are the normal, intended way this data leaves the system, and once a
  spreadsheet is in a group chat it is out of your control permanently. The
  print pages list every participant with their dojo; the CSV holds far more.
- **Your mail provider.** The app sends through an API (Resend, in the
  configuration this ships with). Recipient addresses and rendered messages sit
  in that provider's logs under that provider's retention policy.
- **PayPal.** Holds the payer's name, email and often a billing address per
  transaction, for as long as PayPal keeps transaction records. This is also why
  the app never sees a card number: nothing in this repository stores, transmits
  or logs card data, so a deployment is not handling cardholder data itself.
- **The geocoder.** `/register` offers address autocomplete, which sends what
  the registrant is typing — a partial home address — to Google Places if a key
  is configured, and otherwise to the US Census geocoder and then to Nominatim.
  The call is server-side, so the browser is not talking to them directly, but
  the address does reach a third party. If that is unacceptable to you, leave
  `GOOGLE_MAPS_API_KEY` unset and disable the fallbacks: the field is a plain
  text input underneath, and typing always wins.

## What the software does today

**`archiveYear` — closing a year out.** Writes `meta/archive`: the placings, the
venue, the participant and dojo counts, as a standing snapshot with names in
their published "K. Oda" form. It marks the year complete. It **deletes
nothing** — registrations, carts, waivers and the audit log all stay where they
were.

**`npm run year:delete -- <year>`** deletes a whole year and everything under
it. It is a dry run until you add `--yes`, it refuses the active year, and it
refuses a year holding registrations unless you also pass `--even-with-people`.
It is all-or-nothing: the results and the archive entry go with the addresses.

**`node scripts/delete-year.mjs <year> --confirm`** is the narrow one. It refuses
outright if the year holds a single registration or cart, and exists for
clearing a year that is nothing but seeded configuration.

### Not collecting it at all

`settings.collect` — asked on the setup wizard's **Entry** step, beside "who
enters", because it is the other half of the same question.

| | |
|---|---|
| **Always asked** | Name, email, grade, dojo, age band. These are what an entry *is*, and what a division is drawn from |
| **Your choice** | Home address, phone number |

Turning one off removes it from the public form, the organizer's desk, the door,
the dojo portal, the client-side and server-side validation, and the published
privacy notice — in one switch. `lib/collection-policy.ts` is what all of them
read, and `verify:collection-policy` asserts that every switch in the policy is
a question somebody is actually asked, so a rule cannot be enforced invisibly.

**Absent means asked.** A stored registration carries no record of which policy
was in force when it was made, so reading an absence as "not collected" would
make every year before this setting existed look as though it had never asked
for an address it plainly did ask for.

Two details that are the difference between this working and merely appearing to:

- **A switched-off field is dropped on the way to storage**, not just left
  unvalidated. Refusing to *require* an address achieves nothing if a stale
  browser that still posts one has it written to the database anyway.
- **Editing an existing entry removes it.** `after` is spread from `before`, so
  without an explicit deletion an address collected last season would survive
  every later edit precisely because nobody was editing it.

**The home address is the field to look at.** Nobody involved in this codebase
has been able to say what it is used for, and it is simultaneously the most
dangerous thing on the form — an address beside a date of birth is the raw
material for impersonating somebody. `/privacy` says so in public, on the page,
until somebody either writes down the use or turns it off.

### Redacting one person

`/admin/registrations/{id}` → **Remove personal data**. Admin only, one entry at
a time, no undo — and no copy kept to undo it from, because that copy would be
the thing the request was about.

**It redacts; it does not delete.** The registration stays, the audit log keeps
every line it had, and what changes is the content:

| | |
|---|---|
| **Removed** | Email, phone, home address, date of birth, gender, the guardian's name/email/phone, the waiver's typed signature and its IP and browser, free-text notes, flag messages, the federation ID, and the link to their sign-in account |
| **Reduced** | The name, to the `"K. Oda"` form `/participants` already prints |
| **Kept** | Dojo, rank, age band, divisions, teams, days, meals, status, withdrawal, amounts owed and paid, and the fact that a waiver was signed, by which method, on what date |

It reaches three places at once, which is the point — a hand-edit in the console
reaches one:

1. **The registration**, per the table above.
2. **The audit log.** Every entry stays exactly where it was; the *values* inside
   it are tombstoned. A correction that once read `1 Sample Street → 2 Example Road`
   becomes `[redacted] → [redacted]`, and a name change is reduced rather than
   erased — `K. Oda → K. Ota` still says a correction happened, which is the
   reason anybody reads the log. Entries elsewhere in the log that merely
   *mention* the person in a typed note are scrubbed too, matching only on full
   names, emails, phone numbers and streets: things a coincidence cannot
   produce.
3. **The mail log.** Recipient addresses become an unroutable `@invalid` address
   and any held body is dropped. The flow, the status and the timestamp stay, so
   the log can still answer "she says she never got the link".

**`registrants/{uid}` is handled, with one condition.** It is the root sign-in
record — a *verified* email tied to an auth account, the most identifying
document in the database, and the one a year delete has never touched. Redaction
empties it. But it is keyed by uid rather than by year, so if the same person has
a live entry in another event, the record is **left standing and the screen says
which years are holding it**. Redact those entries too and the last one clears
it. The app will not guess that you meant all of them.

**What it deliberately does not touch:** the cart, and the Firebase Auth account.
Both are covered under [What the software does not do](#what-the-software-does-not-do).

Every redaction writes its own audit entry — actor, timestamp, and counts of what
was rewritten. An erasure nobody can see having happened is indistinguishable
from data loss.

### Reducing a finished year

`npm run year:reduce -- 2026` — a dry run until you add `--yes`. The middle
setting between keeping everything and deleting the year.

| | |
|---|---|
| **Removed** | Home address, phone number, date of birth, gender, the guardian's email and phone, free-text notes |
| **Kept** | **The waiver, complete and untouched.** Full names. Email addresses. Dojo, rank, age band, divisions, teams, days, meals, results, and every payment record |

**The waiver and the name are one rule, not two.** A waiver is only worth
keeping while it is still attached to the person who signed it, so a pass that
kept the waivers and took the names would leave you holding a folder of
documents that prove nothing. For a minor that folder may need to stand for a
decade. So reduction does not go near either, and
`npm run verify:year-reduction` asserts it — the first two checks in the file
exist to fail loudly if somebody ever widens this.

A guardian keeps their name for the same reason and loses their phone number,
which existed so somebody could be rung on the day.

**Three refusals**, each a thing somebody could otherwise do by accident:

1. **Never the active year.** Its registrations are still being read, edited
   and mailed.
2. **Never a year that is not `complete`**, unless `--even-if-unfinished` is
   passed.
3. **Nothing without `--yes`.** The dry run prints what is still held —
   addresses, phones, dates of birth, guardian contacts, notes — so the number
   you are about to act on is in front of you.

Safe to run twice: an entry that has been reduced is skipped, and one that was
*redacted* at that person's request is left alone, because strictly more was
already taken from it. It writes one entry into the year's own audit log, so a
blank address a year from now has an explanation next to it.

**Why it is a command and not a timer.** Everything it does is irreversible, and
an irreversible thing that runs unattended is the shape of every data-loss story
worth telling: nobody is watching, a date is misread, and it surfaces years
later when somebody needs a record that is no longer there. The realistic
practice is a checklist item — three weeks after the event, somebody runs it,
reads the dry run, and approves it. `npm run smoke:year-reduce` builds a
throwaway year, reduces it, and asserts all of the above against a real
Firestore.

### Clearing out sign-in accounts

`npm run auth:cleanup` — a dry run until you add `--yes`.

A registrant gets a Firebase Auth account the first time they follow an email
sign-in link, so they can come back and read their own entry. That account lives
outside every tournament year, and until this existed **nothing removed one** —
not `year:delete`, not `year:reduce`, not redaction. A few events in, that is a
permanent list of the email address of everybody who has ever entered anything,
sitting in the one place nobody looks. It was the single place where "we deleted
that year" was not a true statement.

**Three reasons to keep, and an account is deleted only when none of them
applies.** An unknown fact always argues for keeping:

1. **They are an organizer** — named in `users/{email}` or in `ALLOWED_EMAILS`.
   Checked first and never overridden; deleting one locks a person out of the
   admin app.
2. **They still hold a registration**, in any year — sandboxes included. A
   throwaway copy of an event is a poor reason to keep an account and a worse
   reason to delete one.
3. **The account is under 180 days old** (`--older-than` to change it). This
   exists for one specific person: somebody who followed a sign-in link ten
   minutes ago and has no registration yet *because they are still filling the
   form in*. To a naive sweep they look exactly like an account from 2019. An
   unreadable or future-dated creation time counts as new for the same reason.

It **finishes a redaction**. Redacting somebody severs their registration's link
to the account, which is what later makes that account an orphan here — so the
last piece of a "please forget me" request comes out on the next run. The
matching `registrants/{uid}` record goes with it.

`npm run verify:auth-cleanup` checks the judgement without touching an account;
`npm run smoke:auth-cleanup` proves the facts are gathered correctly out of a
real Firestore, by creating a scratch account, a scratch registration and a
scratch organizer and watching each one be protected for the right reason.

### Answering "what do you hold about me"

`/admin/registrations/{id}` → **Download everything held about this person**.
An organizer tool, not a self-service one — which is deliberate, because
"delete my data" arriving from an address nobody has verified is exactly the
request that should pass through a human first.

It produces a plain-text file carrying every field in words, and two things the
CSV export does not:

- **Who else received the data** — the mail provider always, PayPal where there
  is a cart, and the geocoder *as this deployment is actually configured*
  rather than as intended.
- **What the report cannot see** — backups, the Firebase Auth account, and any
  export already taken. A document that omits these looks complete and is not.

It distinguishes a field that was never collected from one deliberately
removed, and reading it writes its own audit entry: somebody's complete record
is the most concentrated view of a person this system can produce, and asking
for it should leave the same trace as editing them.

**There is deliberately no delete button in the admin UI**, and
`lib/system-admin.ts` says so where a `deleteYear` would otherwise sit. Removing
signed waivers and payment records is a decision with a legal answer behind it,
not an affordance on a settings screen.

### The published privacy notice

`/privacy`, and it is **not gated on `settings.published`** — a notice visible
only once somebody remembers to switch it on is not a notice. It is linked from
the last step of the registration form, next to the submit button, because the
point of one is that it can be read *before* handing over an address and a
child's date of birth.

**Half of it is generated and half is configured**, and the split is the design.
What is collected, who receives it, and what can be removed are facts about this
software, so `lib/privacy-notice.ts` produces them from the same knowledge the
form has and they cannot drift from it. Who is legally answerable and how long
waivers are kept are decisions no program can make; they live in
`settings.privacy`.

**Both decisions are asked for in the setup wizard**, on the "Your event" step —
directly below "Organised by", which is where the distinction between them is
easiest to see. `taikai.config.example.json` carries the same two fields with
`REPLACE ME` prompts, so a deployment copying it starts with a question in front
of it rather than a blank.

**An unreplaced placeholder counts as unanswered.** A prompt nobody acted on must
never be published *as the answer* — that would be worse than the blank it
replaced, because it reads as a considered decision. `answered()` in
`lib/privacy-notice.ts` treats anything containing `REPLACE ME` as missing, the
wizard warns about it, and the page reports it as a gap.

**Where a decision is unanswered the page says so, in place.** It does not fall
back to a plausible period. A notice quietly stating a retention period nobody
chose is a promise made on the organisers' behalf, in public, that nothing in
the building is keeping — worse than no notice, because it reads as considered.
`verify:privacy-notice` pins that the waiver row is never given a default.

Two things worth knowing about the content:

- **The retention schedule is rendered into the page rather than linked.** The
  amended COPPA rule requires an operator collecting children's information to
  publish what it collects, why it must keep it and when it is deleted *inside*
  the online notice, and says a link to a separate document does not satisfy
  that. This file is not that document, and cannot be.
- **The home address is listed as unjustified**, on purpose, and the page says
  so where a registrant can read it. It is the one field on the form nobody has
  been able to give a use for. Either write the use into
  `COLLECTED_FIELDS`, or stop asking for it — the second is the better answer
  and costs nothing to hold.

## What the software does not do

Stated plainly, because a retention policy written against features that do not
exist is worse than no policy:

- **Redaction does not reach the cart.** A cart keeps the payer's name and
  email, because financial records here are append-only by design and their
  clock is set by your accounts rather than by this request. PayPal holds the
  same name and email regardless of what you do in Firestore. If your policy
  needs the cart reduced too, that is a deliberate change to a rule this
  codebase treats as load-bearing — decide it on purpose, not in passing.
- **Nothing expires on its own.** `year:reduce` exists and nothing runs it for
  you; neither does anything else. Data stays until a person runs a command.
  That is a deliberate trade — see
  [Reducing a finished year](#reducing-a-finished-year) for why an
  irreversible operation on a timer is the wrong shape.
- **Auth accounts are removed by script, never by the app.** `npm run
  auth:cleanup` deletes sign-in accounts that no longer belong to anybody — see
  [Clearing out sign-in accounts](#clearing-out-sign-in-accounts). Nothing in
  the running app deletes an Auth user, and nothing does it on a schedule.
- **No consent record beyond the waiver.** The waiver captures intent to sign
  electronically and the signature itself. It is not a record of consent to a
  privacy notice, and the two are not the same document. `/privacy` is
  *published* and linked from the last step of the form; nothing records that a
  given registrant read it.
- **The published notice is only as finished as its configuration.** Until
  `settings.privacy.entityName` and `settings.privacy.waiverRetention` are
  answered, `/privacy` renders with those gaps stated on the page. That is
  deliberate — see below — but it does mean an unconfigured deployment is
  publishing an incomplete notice rather than no notice.
- **Reduction leaves email addresses standing**, on both the registration and
  the year's `mailLog`. An address is the only channel left for answering a
  dispute or a question, and it is far less dangerous held on its own than the
  home address and date of birth it used to sit beside. If your policy wants
  those gone too, that is a change to `lib/year-reduction.ts` and a decision to
  make on purpose.

If your policy needs any of these, they are buildable and the data model is
ready for them — but today they are work, not settings.

## A retention schedule you could actually adopt

Nothing enforces this. It is a starting point to argue with, and the reasoning
matters more than the numbers, because the numbers are the part your local law
settles for you.

| What | Suggested | Why that long |
|---|---|---|
| Published results and the archive entry | Indefinitely | Already public, only initialled names, and it is the reason a club keeps records at all |
| Full registration detail — address, DOB, phone, guardian | Through the event and its refund and chargeback window, then reduce | PayPal disputes run to 180 days. After that the address has no job left |
| Waivers | **Ask a lawyer, and ask specifically about minors** | An adult's injury claim is usually limited to a few years. For a minor, in many places the clock does not start until they turn 18 — so a waiver signed for a nine-year-old may need keeping for a decade or more. This is the longest-lived record in the system and the one most likely to be wanted |
| Carts and payment records | Whatever your accounts require, commonly around seven years | Tax and audit, not tournament administration. You need the amounts; you rarely need the address attached to them |
| Mail log | 12–24 months | It exists to answer "she says she never got the link" in October. After a year it has answered every question it will be asked |
| Check-ins, brackets, matches, teams | With the year | Operational. Useful until the results are archived, then not |
| Audit log | With the year, or longer | It records who changed what, and its value is that it cannot be edited. Keeping it is defensible — just know it holds personal data while you keep it |
| Firebase Auth accounts | With the registration data they belong to | Otherwise you are holding a list of everyone who ever entered, forever, by accident |

The general shape: **the roster shrinks to the program, and the program is
public anyway.** Almost everything else has a defined end.

## Requirements that come up almost everywhere

Which law applies to you depends on where your registrants live, not only where
you are. A US club that takes one entry from someone in the EU has, on the plain
reading, processed EU personal data. Small clubs usually fall under the size and
revenue thresholds of laws like the CCPA, and usually do not fall under the
GDPR, which has no size threshold at all. Sort that out with someone qualified.

Independent of which, these come up every time:

1. **Say who you are.** One named organisation and one working contact address
   for data questions. The app has `settings.contactEmail`; use it.
2. **Say what you collect and why, where you collect it.** The registration form
   is where the address, the date of birth and the guardian's phone number are
   asked for, and it is where the answer to "why do you need this" belongs. If
   you cannot say why a field is needed, stop collecting it — that is both the
   legal principle and the cheapest compliance measure available.
3. **Say how long you keep it.** The table above, or your version of it,
   published where a registrant can read it.
4. **Minors need more.** Guardian consent, not only guardian contact details.
   Keep the published form to an initial and a surname, which is what this app
   does by default, and think hard before printing anything more about a child
   in a public program.
5. **Somebody must be able to answer a request.** Access, correction, deletion.
   Today that is a person with Firebase console access and this document. Decide
   who before you are asked.
6. **Have a breach plan.** Most US states and the GDPR both require
   notification, and the GDPR's clock is 72 hours. The plan can be one page. It
   cannot be written afterwards.
7. **Keep exports out of chat apps.** The realistic way this data escapes is not
   an attacker. It is a CSV forwarded to a volunteer who forwards it again.

## After the event: a checklist

None of this is automated. It is the list to work through in the week after the
tournament, or whenever your policy says.

- [ ] Close the year out — `/admin/settings` → archive. Confirm `/archive/{year}`
      renders what you want the public to keep.
- [ ] Take a snapshot before removing anything: `npm run year:snapshot -- <year>`.
      Then decide where that file lives, who has it, and when it is destroyed.
- [ ] Delete or securely store every CSV export and printed roster that left the
      system, and ask the volunteers who received them to do the same.
- [ ] Rotate `DOJO_TOKEN_SECRET` if a roster link went anywhere it should not
      have. It invalidates every outstanding link, which is the point.
- [ ] Remove organizers from `users/{email}` who no longer need access, and clear
      any addresses left in `ALLOWED_EMAILS` — anyone listed there gets `admin`
      on first sign-in.
- [ ] Decide, in writing, what happens to the year's registrations and when.
      "We keep everything" is a legitimate answer if it is a decision.
- [ ] **Once the refund and chargeback window has closed** — commonly around six
      months, because that is roughly how long a PayPal dispute can arrive — do
      both of these, in this order. They are the whole of the routine and it is
      worth putting a calendar reminder on it:

      1. `npm run year:reduce -- <year>` — takes the addresses, dates of birth
         and phone numbers; leaves the waivers, names, results and payment
         records alone. The single biggest reduction available in what you hold,
         and the one with the least downside.
      2. `npm run auth:cleanup` — removes the sign-in accounts that no longer
         belong to anybody, including those left behind by anyone you redacted
         since the last run.

      Both print a dry run first. Read it, then run it again with `--yes`.
- [ ] If the answer is deletion: check your backup retention window, delete the
      year, and delete the corresponding Firebase Auth accounts separately.
- [ ] Check the mail provider's dashboard. Its log is not yours to forget about.

## If you extend this

Two things to hold onto, because both are load-bearing:

- **The audit log has no delete path anywhere in the app, on purpose.** An
  organizer who can erase the record of what they changed leaves a record worth
  nothing. If you build redaction, redact the *values* inside an entry and leave
  the entry standing — do not add a way to remove entries.
- **`meta/archive` carries names rather than ids**, so a year's public page keeps
  working after the registrations behind it are gone. A redaction tool that
  respects that boundary can remove a great deal and break nothing.
