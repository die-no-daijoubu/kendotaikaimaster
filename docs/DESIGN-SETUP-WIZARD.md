# Design: the setup wizard

> **Status: built.** `/admin/setup` exists, is admin-only, refuses to run
> once anybody has registered, and is covered by `npm run smoke`. The pure
> layer is `src/lib/setup/` with 42 assertions across `verify:setup` and
> `verify:setup-model`.
>
> **Dojo-creates-registrations was scoped out of this work and has since been
> built** — see [DESIGN-DOJO-ENTRY.md](DESIGN-DOJO-ENTRY.md). The registration
> mode section below is kept
> because the reasoning for splitting it out still stands; what it says about
> the state of the app no longer does, and says so.

## The problem

Configuring a tournament currently means editing `taikai.config.json` and
running two commands, or handing the job to a coding agent
([SETUP-PROMPT.md](SETUP-PROMPT.md)). Both assume a terminal.

The people who run tournaments mostly do not have one. They have a laptop, a
list of dates, and a spreadsheet from last year.

## What it is

`/admin/setup` — a multi-step interview that takes a fresh install from seeded
sample data to a tournament that is actually theirs.

**First-run only.** The existing editors — `/admin/config`, `/admin/pricing`,
`/admin/divisions`, `/admin/dojos` — stay exactly as they are and remain the way
to change one thing later. A wizard is good at "set up an event" and bad at
"change one price", and rebuilding working editors to prove a point would be a
poor trade.

**It refuses to run over a live event.** Once a year has registrations, the
wizard becomes read-only and links to the editors. A setup flow that can
overwrite a running tournament is a setup flow that eventually will.

## Shape

Deliberately the same shape as the registration interview, because that is the
one flow in this app that has already survived contact with real users.

```
src/lib/setup/model.ts        PURE. SetupDraft, per-step problems, toSettings()
src/lib/setup/presets.ts      PURE. Division presets and rule-based generation
src/lib/color.ts              PURE. Moved from scripts/color.mjs — see below
src/app/admin/setup/page.tsx        server: loads state, applies the guard
src/app/admin/setup/setup-form.tsx  client shell: draft state, step navigation
src/app/admin/setup/step-*.tsx      one component per step
src/app/admin/setup/actions.ts      server action: validate, then write
scripts/verify-setup.mjs            assertions over model.ts and presets.ts
```

**Reused rather than rebuilt:**

- `src/app/register/form-chrome.tsx` — the progress rail, the error list, the
  heading and the back/next pair. Its own comment already says it "knows nothing
  about registration"; the only thing standing in the way is `StepId`, a
  hardcoded union of registration step ids. Generalise that and the wizard gets
  all of it. Move it to `src/components/` at that point.
- `configProblems()` from `src/lib/seed/config.ts` — the cross-reference checks
  (a day pointing at a deleted venue, a price selling a day that no longer
  exists, a host dojo missing from the roster). **The wizard validates with the
  same function the CLI does**, so the two paths cannot drift into disagreeing
  about what a valid tournament is.

**Where it writes.** Firestore, directly, through a server action — not to
`taikai.config.json`. A deployed app cannot write its own source. The config
file is the pre-deploy path; the wizard is the post-deploy path. They share the
model and the validation, and nothing else.

**Resumable.** Nobody fills this in one sitting. The draft lives at
`tournaments/{year}/meta/setupDraft` and is cleared on completion.

## The steps

Six, for the same reason registration has six: past that, the progress rail
stops reassuring and starts intimidating.

1. **Your event** — name, long name, organiser, contact address, site URL, which
   numbered seminar and tournament this is, brand colours, logo.
2. **The weekend** — how many days; for each: date, label, what happens
   (seminar / tournament), which venue, doors and hours. Venues are collected
   here rather than in their own step, because nobody thinks about a venue
   except as "where Saturday is".
3. **Competition** — how many courts; the division set (see below); team
   formation — sizes, whether youth and adult teams both run.
4. **Entry** — who registers (see below); the registration windows, late fees,
   and whether meals can still be ordered in each.
5. **Money** — per-day prices, bundles, youth rates, meals, and the fee waiver
   (from which grade are guests comped, and does it include meals).
6. **Review** — what will be written, and a list of everything still unanswered.
   The last one matters: an organizer needs to leave knowing what is not decided
   yet, not believing they are finished.

## Divisions: presets, then rules

The hard part, and the reason divisions are absent from `taikai.config.json`
today. They carry match formats, shiai timing, eligibility bands and
per-division special rules, and a half-specified one writes data the rest of the
app then has to cope with.

**Both halves, in order.** Start from a preset — a standard kendo taikai set,
youth-only, teams-only — because organizers think in terms of "the usual, minus
Women's Senior" rather than in cross-products. Then expose the *rules* behind
the preset: age bands, grade bands, whether the gender split applies, which
divisions are teams. Changing a rule regenerates the set; individual divisions
can still be removed by hand.

The preset is the starting point and the rules are the adjustment. Generating
purely from rules produces division sets nobody asked for; offering only presets
means anyone whose event differs slightly is stuck.

**Corrected 2026-09-02.** An earlier version of this note said divisions had no
schema and that one would have to be written. That was wrong: `divisionSchema`
has been in `src/lib/schemas.ts` all along and is what `saveDivision` writes
through. The real gap was the opposite of what was claimed — the wizard was
generating divisions and writing them *without* it, so two paths into the same
collection disagreed about what a division is. `applySetup` now validates
through the same schema, and `verify:setup` asserts every preset satisfies it.

## Model changes

The part worth arguing about before any code is written.

### 1. Brand colours become runtime values

Today they are build-time CSS tokens; `npm run apply` writes them into
`globals.css` and a deploy ships them. A wizard that sets a colour and shows no
change is not worth building.

- Add `TournamentSettings.brand?: { primary: string; accent: string }` (hex).
- The root layout emits a `<style>` overriding `--brand-primary`,
  `--brand-accent` and the two `--highlight` tokens when the setting is present.
- `globals.css` keeps its values as the default, so nothing changes for a
  deployment that never sets them.

**Contrast has to move with it.** `npm run verify:contrast` reads
`globals.css`, and it cannot check a value that only exists in Firestore. So
`scripts/color.mjs` moves to `src/lib/color.ts` (still pure, still round-trip
tested) and the wizard computes the contrast ratio of the pair as it is picked —
warning on the spot rather than letting somebody choose two pale colours and
discover it in a hall.

Open question: **warn, or block?** Leaning warn, with the failing ratio shown.
It is their event.

### 2. `registrationMode`

`"individual" | "dojo" | "both"`, stored on settings. The wizard asks it, and
the setup step also asks `dojoEntryWaiver` when the answer admits a club.

**Dojo-registers-everyone was not built by this work**, and the reason it was
split out is the reason it is worth recording: it is a second registration path,
a dojo-side permission model, and a payment story (who pays, and when, if a club
enters twenty people at once?) — plausibly larger than the wizard itself.

That prediction held. It was built afterwards, in the direction predicted here:
layered onto the dojo portal pages that already existed rather than as a
parallel flow. [DESIGN-DOJO-ENTRY.md](DESIGN-DOJO-ENTRY.md) is that design note,
including the answers to the payment and signature questions.

**One line above used to be wrong and is worth naming.** It said the app
"honours it only where that is cheap — hiding self-registration when the answer
is `dojo`". Nothing read the setting at all: it was stored by the wizard and
consulted by no code anywhere. A setting that is written and ignored is
indistinguishable from one that works, which is why `smoke:dojo-entry` now
checks it in both positions against the same deployment rather than checking
that a screen renders.

### 3. Godogeiko needs no model change

`EventDay` already carries a free-text `label` alongside `kind`. `kind` decides
behaviour — does this day have brackets — and `label` is what a competitor
reads. "Saturday — Kendo Seminar & Godogeiko" is already expressible. Adding a
third `kind` would mean auditing every switch on it for a case that behaves
identically to `seminar`.

### 4. Logo upload

The only step needing storage the app does not currently use. Options: Firebase
Storage (a new dependency and a new set of rules), a URL field, or leaving the
logo to `public/`. **Unresolved** — see below.

## Not in scope

- Waiver text. It is a legal document, versioned and snapshotted per signature;
  a wizard is the wrong place to draft one. Point at `src/lib/waiver.ts` and say
  a lawyer should read it.
- Currency. Hardcoded `USD`. A real gap for non-US clubs, and its own change.
- Time zone, refund policy, language.
- Publication policy — what is public and when — which belongs to the running of
  the event, not its setup.

## Decisions

1. **Logo is a URL field.** No Firebase Storage: it is a new service, a new
   set of security rules and an image-handling story, for a field most clubs
   can already answer with a link. Revisit if people cannot produce one.
2. **Contrast warns, and shows the ratio.** It is their event, and a refusal
   teaches nothing. `contrastRatio()` in `src/lib/color.ts` is what the step
   calls.
3. **Team questions are setup-level only** — do you run teams, three or five,
   and do youth and adult both have them. Lineup composition, ordering and
   tiebreaks stay in `/admin/divisions`, where they are edited after somebody
   has seen a draw rather than guessed at cold.
4. **The wizard does not seed a dojo roster.** The sample dojos exist so a
   fresh install is clickable, which is a different purpose from "who is
   coming to your event". Clubs are added as they enter, or in `/admin/dojos`.

## Found while building

- **`npm run seed` is additive, and that is a problem for generated
  divisions.** It creates what is missing and updates what matches, but never
  removes. Changing a rule so a division stops generating leaves the old one in
  Firestore: seeding the standard preset over the sample set left five orphans
  — `3-dan`, `4-dan-and-above`, `mens-senior-youth`, `womens-senior-youth`,
  `youth-teams` — and the public divisions page would have listed all of them.
  Additive is right for a hand-edited set, where deleting what the seed does
  not know about would destroy an organizer's work. It is wrong for a generated
  one, where the rules are the whole truth. **The wizard's write must reconcile
  rather than merge**: divisions it generated and no longer generates are
  removed, and anything created by hand in `/admin/divisions` is left alone.
  That means recording which divisions the wizard owns.

- **`Division.teamSize` is typed `3 | 5`.** Team size is not a free number —
  lineup, ordering and scoring all assume one of the two named kendo formats.
  The rules model and its validation say so.
- **`DivisionGender` is `"M" | "W" | "open"`.** An open division carries no
  gender bound at all rather than an explicit "open", and `generateDivisions`
  is asserted on that.
