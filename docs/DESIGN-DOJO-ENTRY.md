# A dojo entering its own members

What is built, why each decision went the way it did, and the two questions it
deliberately leaves to the organizers. Its *Registration mode* section in
[DESIGN-SETUP-WIZARD.md](DESIGN-SETUP-WIZARD.md) is where this was scoped out
and named as unbuilt; this replaces that paragraph.

Everything below is built and covered by `npm run verify` (`verify:dojo-entry`,
32 checks) and `npm run smoke:dojo-entry` (24 checks against a running server).

---

## The problem it actually solves

`registrationMode` had been stored since the setup wizard first asked for it,
and **nothing anywhere read it.** The wizard offered *"The dojo enters
everyone"*, the option's own hint admitted the screens did not exist, and the
design note said the app honoured the setting "where that is cheap". It did not
honour it at all. A setting that is written and ignored looks exactly like one
that works, which is why the smoke test checks the setting in both positions
against the same deployment rather than checking that the feature renders.

## Why it could not be the public form with a wider limit

The registration form was narrowed *against* this, on purpose. `step-people.tsx`
allows one adult and then their minors, and says outright that a rep cannot
enter their club from it — *"which is the point"*.

What enforces that is not the copy. It is `signatureNames`: a waiver has to
carry that participant's own name, so a rep entering five adults would have to
type five other people's signatures. Widening the form would have deleted the
one rule keeping its signatures honest. So a rep gets their own path, and that
path answers the signature question openly instead of routing around it.

---

## The three decisions

### 1. The waiver — the organizers choose, per event

`TournamentSettings.dojoEntryWaiver`, asked in the setup wizard and editable on
`/admin/config`. It is the **event's** policy and not a rep's preference,
because it is the organizers' liability and a rep offered the choice would take
whichever finishes the job today.

**`"electronic"`** — the rep supplies the answers and the entry is created with
**no waiver at all**. Each person is emailed a link; they sign in with the
address on their entry, which claims it, and sign from their own browser. The
record then carries their consent, their IP and their user agent — the strongest
signature this app can produce, and nothing about it is delegated. The price is
that an entry is not complete on the day it is submitted, so the rep's roster,
the organizer's queue and the CSV all say who is outstanding.

**`"paper"`** — the club collects signed forms and the rep transcribes the name
as written, in exactly the shape the door desk already uses: `method: "paper"`,
`consentToElectronicRecords: false`, and `recordedBy` naming the rep rather than
an organizer. Complete immediately, and it rests on trusting a rep the way the
desk already trusts an organizer. The paper is the record; what is stored is the
index to it.

**Absent means electronic**, and the direction is the decision. An event that
has never answered the question has not authorised anybody to assert a signature
on somebody else's behalf, and reading an absence as `"paper"` would grant
exactly that.

#### What made this cheap: `Registration.waiver` is optional

The whole electronic path needs one type change, and the blast radius was
measured rather than assumed: **one** reader of `registration.waiver` outside
creation, and it already spread conditionally. Optional rather than a
`WaiverRecord` with empty fields, because a record with `signedName: ""` is a
record *claiming* a signature was taken — and `method: "paper"` exists precisely
because this codebase does not fabricate one. An absence says the true thing.

`needsWaiver` in `lib/dojo-entry.ts` is the single predicate that reads it. Six
surfaces call it and none tests `!r.waiver` itself; `verify:dojo-entry` checks
that at source, because a later change — a second unsigned state, an event that
waives the waiver — would otherwise land in five places out of six.

### 2. The money — one batch, one cart

A submitted batch is one cart owned by the dojo. The rep can pay the whole thing
through the existing checkout page, or leave it for the organizers to invoice or
record a cheque against; both mechanisms already existed and neither is new
here. A second batch is a second cart and never an edit of the first, so the
append-only rule is untouched — a club adding three more people next week owes
three more people's money rather than a rewritten total.

`cart-access.ts` gained a third facet for it, alongside the owner and the
organizer: a current contact of the dojo the cart names. The dojo id is
**compared, never accepted** — `getDojoSession()` re-derives it from a verified
address on that club's contact list on every request, and there is no id in the
function's parameters to pass it.

**A dojo's cart never follows a claim**, and that is `isDoorEntry` inside
`cartMovesWith` rather than `isUnclaimed`. The every-registration rule would
already have held it back for any batch of two or more; relying on that would
have made a batch of *one* behave differently from a batch of two, which is the
kind of rule nobody discovers until a club enters a single member and loses its
receipt.

### 3. The public form — explained, not deleted

Under `registrationMode: "dojo"`, `/register` refuses to open the form and says
entries come through your dojo, with a link to `/dojo` and the organizers'
address for anybody whose club is not listed. A 404 would have been the cleanest
story and the least useful one: the person most likely to hit this is somebody
with no club to go through.

Organizers still get through, exactly as they do outside a window, because
previewing the form is how they check it. And the *submit* is unaffected either
way — `createRegistrationCart` has never consulted `registrationMode` and does
not now. The setting decides what the public is offered; an organizer taking an
entry at the desk on a dojo-mode event keeps working.

---

## How it is put together

### `dojo:<dojoId>`, the second unclaimed prefix

An entered registration carries `registrantUid: "dojo:<dojoId>"` — the same idea
as the door's `door:<organizer email>`, and the rules in
`lib/registration-claim.ts` held for it without change. It matches no Firebase
uid, so nobody else's session can edit it; the person it is about claims it by
signing in with the address on it, which happens inside authentication and is
idempotent by construction.

The **dojo id** rather than the rep's address is the one difference from the
door. A club's entries outlive the rep who typed them — a co-lead added next
week has to see the same batch — and `Registration.dojoId` is what the portal
filters on either way. Who typed it is in the audit log, where a fact that does
not decide access belongs.

### `registration-build.ts` — one copy of the rules, and it is pure

The per-person core of `createRegistrationCart` was extracted rather than
copied: the age band, the guardian rule, the division hold, the exam admission
and the money. Two callers, one answer. It is handed the settings, the price
list and the divisions instead of reading them, which is what lets
`verify:dojo-entry` assert the whole answers-to-record path with no server.

The waiver arrives **already made**, because the three paths make genuinely
different ones — electronic with an IP, paper with `recordedBy`, or absent.
Building it inside would mean that file knowing which path called it, which is
the thing it exists to stop mattering.

The door desk is deliberately **not** routed through it. It differs in ways that
are decisions rather than duplication — a named window instead of today, a
payment taken at the desk, an organizer's latitude to sell a day that is off
sale — and folding it in would mean four flags controlling which of its four
differences applied. That refactor has its own argument to make.

### The screen reuses the form rather than restating it

`entry-view.tsx` renders `ParticipantForm` in `mode="edit"`, which drops the
signature block and keeps the per-person meal picker — exactly the shape a rep
needs. Every rule about which questions apply to whom already lives there and in
`evaluateDivisions`. The running total is `quoteRegistrationCart`, the same call
the review step makes, and never arithmetic in the browser.

Two things it gets from the review step's own history: the quote is **stamped
with the answers it priced**, so staleness is derived rather than a `setState`
inside an effect; and the total is **withheld until every person is complete**,
because a half-filled batch prices perfectly happily and was reading a confident
`$0.00` over a list that still said "7 things still needed".

---

## Getting in: a fresh event could strand itself

A rep is somebody whose **verified** address is on a club's contact list, and a
from-scratch event has neither half. `applySetup` deletes every sample dojo, and
"Other — Not Listed" on the public form is the only path that creates one
automatically — so an event switched to `dojo` had no clubs, no contacts and a
closed form. Nothing errored. Registration simply could not happen, and the
organizer would find out when somebody told them.

Two screens now say so, and they read the same settings so they cannot
disagree. The **Who-enters card** warns while the choice is being made — the
moment it is cheapest to fix — and the **dashboard's Dojos row** reports
`blocked` with the same reason afterwards. Both name the fix, including the part
that is not obvious: *your own address works*, because Google sign-in sets
`email_verified` and that is all `canActAsRegistrant` asks for. No mail has to
be configured to try this.

The check counts contacts, not *deliverable* ones. Whether a mailbox actually
receives is not something this app can know, so what is on the list is what it
asks about.

## Left to the organizers, on purpose

- **Whether an unsigned entry may compete.** Nothing blocks it. Payment
  confirms an entry; the missing signature is surfaced on the rep's roster, in
  the organizer's queue and filter, and in the CSV's three-state `Waiver`
  column — and the decision on the day is a human one.
- **Chasing.** One email goes out per person when the batch is submitted, and
  nothing is sent again. The rep's banner says a word at practice is usually
  faster than another email, which is true and is also why there is no reminder
  scheduler here.

## Not built

- **A rep cannot edit an entry after submitting it.** That is unchanged and
  deliberate — `dojo-portal-writes` has always said a rep may not change
  somebody's registration, division or entry, because those affect money and
  eligibility. Corrections go to the registrant or an organizer.
- **No bulk import.** Fifty people at a time, typed. A CSV upload is a
  different feature with its own failure modes (a column meaning two things, a
  half-imported batch) and none of them are cheap.
