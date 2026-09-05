# Setting this up with an AI

You do not have to write any code to run a tournament on this. You do have to
answer questions about your event, and something has to turn those answers into
configuration.

This page is that something. Open [Claude Code](https://claude.com/claude-code)
(or another coding agent) in a clone of this repository, paste the prompt below,
and answer as you would answer a co-organizer.

**What it will produce:** a `taikai.config.json` describing your event, applied
to the app, with a working local site you can click through. What it will *not*
do is create your Firebase project or spend your money — those steps are yours,
and [DEPLOY.md](DEPLOY.md) walks them.

---

## The prompt

Copy everything in the box.

```
I want to run my kendo tournament on this software. Please set it up for me.

Read README.md, docs/DEPLOY.md, and src/lib/seed/config.ts first so you know
what is configurable and what is not.

Then interview me. Ask a few questions at a time, in plain language, and do not
assume I know the codebase — I am an organizer, not a developer. Cover:

  - the event: its name, who organises it, a contact email, the website
  - which numbered seminar and tournament this is, if you count them
  - where it is, and the time zone the hall keeps — every printed time is
    rendered in it, and a wrong one is wrong on paper with nothing to warn you
  - the dates, and what happens on each day (seminar? tournament? both?)
  - the venues, with addresses, and which day is at which
  - doors-open and start/finish times per day, if known
  - how many courts you will run
  - when registration opens and closes, whether there is a late window, and
    whether meals can still be ordered in it
  - what things cost: per day, bundles, meals, youth rates, late fees
  - whether high grades are guests — from which rank, and whether meals are
    included
  - the dojos you expect, with the short codes you print on bracket sheets
  - which of those are hosts or co-organisers
  - two brand colours: a dark one for the header panel, a lighter one for
    buttons and highlights

Where I say "I don't know yet", use the sample value and keep a list of what is
still open. Do not invent a price or a date — an unconfirmed number that looks
confirmed is worse than a gap.

Then:

  1. Write taikai.config.json. Start from taikai.config.example.json so the
     shape is right.
  2. Run `npm run apply -- --write` and then `npm run seed`. If either reports
     problems, fix the config and run it again — do not work around the
     validation, it is checking things that break a live event.
  3. Run `npm run verify` and `npm run build`. Both must pass.
  4. Start `npm run dev`, look at the site yourself, and tell me what to check.
  5. Give me the list of what is still open, and what I have to do in the
     Firebase console that you cannot do for me.

Two things to tell me plainly rather than quietly working around:

  - Divisions are not in the config file. They carry match formats, shiai
    timing and eligibility rules, and they are edited in /admin/divisions or in
    src/lib/seed/divisions.ts. Tell me which of the sample divisions do not
    match my event so I can change them.
  - Anything that needs my card, my Google account, or a decision that costs
    money is mine to do. Tell me; do not do it.
```

---

## What happens next

The agent will produce `taikai.config.json`. It is plain JSON, it carries no
secrets, and you can read and edit it yourself afterwards — that is the point of
it existing rather than the settings being buried in TypeScript.

Two commands apply it, and they go to different places because the app reads
them at different times:

| | |
|---|---|
| `npm run apply -- --write` | Event names into `.env.local`, brand colours into `globals.css`. Build-time values — they appear in page titles, print headings and email, all rendered before any database read. |
| `npm run seed` | Everything that is the tournament itself: dates, venues, courts, registration windows, prices, dojos. |

Both are safe to re-run. `apply` is idempotent and tells you when there is
nothing to do; `seed` creates only what is missing unless you pass `--force`.

## What the validation will stop you doing

`npm run seed` refuses to write a tournament that does not hold together, and
says why. The checks that catch real mistakes:

- a day pointing at a venue you deleted
- a price or a registration window selling a day that no longer exists
- a host dojo that is not in your dojo list
- a registration window that closes before it opens
- a date that is not in the year you set
- a youth price higher than the adult price
- duplicate ids anywhere

None of these are syntax errors. All of them produce a tournament that looks
fine until somebody tries to enter it.

## Where the limits are

- **Divisions are not in the config.** They are the most intricate object in the
  app — formats, shiai timing, eligibility bands, per-division special rules —
  and a half-specified one writes data the app then has to cope with. Edit them
  in `/admin/divisions`, which validates as you go.
- **The colours set the header panel and the call-to-action**, not the whole
  palette. `npm run apply` runs the contrast check afterwards and will tell you
  if your two colours are not legible together.
- **Nothing here creates your Firebase project**, enables billing, or sets up
  Google sign-in. Those need your card and your console. [DEPLOY.md](DEPLOY.md)
  is the walkthrough, and it names the three places it is normal to get stuck.
