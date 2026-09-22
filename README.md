# KendoTaikai Master

An open-source tournament manager for kendo — registration and payment through
brackets, live scoring, and the printed program.

It is not a demo. It is the software a real seminar and tournament of ~200
competitors was run on, with the organisation's name, data and credentials taken
out. Everything below is built and checked: `npm run verify` is **1,641
assertions** over the pure decision-making code, and it runs with no server, no
network and no Firebase project.

## Three ways to use this

**Run it yourself.** Clone it and follow [docs/DEPLOY.md](docs/DEPLOY.md).
It is yours under Apache-2.0, free, with no strings and nothing to sign up for.
Budget about an hour with a terminal and the Firebase console. You will need a
Google account with a card on it — Firebase bills pay-as-you-go, and a
tournament of a few hundred people costs very little, but it is not zero.

**Have an AI set it up for you.** There is a prompt for this:
[docs/SETUP-PROMPT.md](docs/SETUP-PROMPT.md). Paste it into Claude Code in a
clone of this repository and answer questions about your event — dates, venues,
divisions, what things cost, which dojos you expect. It writes a
`taikai.config.json`, applies it, and checks the result. You never edit
TypeScript, and the setup is validated rather than hoped at: seeding refuses a
tournament whose prices sell a day that does not exist, or whose host club is
not in the roster.

The repository is written to be handed to a coding agent — `CLAUDE.md` states
the constraints, `ARCHITECTURE.md` maps which module owns which decision, and
`docs/TRAPS.md` records the mistakes that have already cost somebody a day.

**Have someone run it for you.** If you would rather not touch any of it, the
author runs tournaments on this software and sets it up for other clubs —
configuration, your dojos and divisions, a rehearsal before you open, and being
reachable on the day. You keep your own Firebase project and your own PayPal
account, so your registrants' data and your registration money stay yours; what
you are buying is the setup and someone who has done it before.
Open an issue using the **Running this for your club** template to start that
conversation. If you would rather not ask in public, write to
<kendotaikaimaster@gmail.com>.

**Use one piece of it.** The draw does not need any of the above. A whole
tournament can be drawn from one spreadsheet — a sheet of divisions, a sheet
of entrants with a paid column, a sheet of teams — and handed back with every
bracket, every match by court with a Winner column to fill in, and a Problems
sheet for anything it could not read. No account, no Firebase, nothing stored.
Try it at `/modules` on a running deployment, or from a clone:

```bash
npm run workbook -- sample try-it.xlsx
npm run workbook -- draw try-it.xlsx
```

For a developer, `src/lib/engine-day.ts` and `src/lib/engine-entry.ts` are the
two front doors on the pure engine, and `npm run verify:engine` proves nothing
behind them needs a server. [docs/DESIGN-WORKBOOK.md](docs/DESIGN-WORKBOOK.md)
is the design.

## What it does

**Before the event**

- Multi-step public registration — people, divisions, meals, volunteering, and a
  versioned liability waiver that snapshots the exact text each person agreed to
- PayPal checkout (Orders v2), with append-only financial records: carts are
  never rewritten, and an edit becomes a top-up or a refund *request*
- A **dojo portal** — a club representative gets a signed link, no account, and
  confirms their whole roster and team line-ups in one page
- Pricing with per-division fees, guest and host comps, fee waivers, and
  early/late windows
- Duplicate detection, an organiser review queue, and a door-entry desk for
  same-day sign-ups

**Running the day**

- Seeding from grade, from prior-year placings, or by hand — and bracket
  generation for single-elimination and round-robin, including split-court
  divisions and the red/white side rule
- Round-robin standings with the full tiebreak ladder, and a tie-settler for
  when it genuinely cannot be resolved
- Live scoring per court, with forfeits, no-shows and withdrawals handled as
  first-class cases rather than edits
- A schedule grid across courts and days, check-in checkpoints, meal
  allocation, and shinpan (referee) assignment with conflict rules

**Around it**

- A public program: divisions, participants, schedule, brackets, live scores,
  results, and a "when do I fight next?" lookup built for hall wifi
- Print layouts for the paper that still gets handed out
- Per-year archives and placings
- An audit log, a **rehearsal mode** that runs a whole fake tournament without
  touching live data, and a "view as" for checking what each role can see

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · shadcn/ui on
**Base UI** · Firebase Auth + Firestore via `firebase-admin` · Firebase App
Hosting · Resend · PayPal Orders v2.

> shadcn here is the Base UI variant, which composes with a `render` prop rather
> than Radix's `asChild`. Snippets from the Radix-based docs will not compile.

> Next 16 renamed `middleware.ts` to `proxy.ts`, and `cookies()` / route
> `params` are async.

## Getting started

```bash
npm install
cp .env.example .env.local
npm run dev
```

You need a Firebase project to do anything past the landing page.
**[docs/DEPLOY.md](docs/DEPLOY.md) walks the whole setup**, from an empty Google
account to a running site, including the steps that fail and why. `.env.example`
documents every variable.

Then seed a starting event:

```bash
npm run seed
```

`npm run verify` needs none of this and is the fastest way to confirm a change
is sound.

## Making it yours

Two files, and neither of them is a search-and-replace through the codebase.

**`src/lib/branding.ts`** holds `BRAND` — event name, organiser, contact
address, logo — all overridable from `NEXT_PUBLIC_*` environment variables. Set
those, drop your mark in `public/`, and the app is yours.

The same file holds **`LABELS`**, which is every user-visible kendo noun: `dojo`,
`shinpan`, `sensei`, `court`, `division`. The data model stays kendo's — the
Firestore collections really are `dojos` and `shinpan` — but nobody at a
tournament reads a collection name. Change `LABELS` and a fencing club, a judo
club or a BJJ gym gets its own vocabulary without a migration.

Nothing in `branding.ts` is ever compared, keyed on, or persisted. **If a label
starts deciding something, that is a bug.**

Everything else an organizer changes lives in **`taikai.config.json`** — dates,
venues, courts, registration windows, prices, dojos, and the two brand colours.
Copy `taikai.config.example.json`, edit it, and run:

```bash
npm run apply -- --write   # event names into .env.local, colours into globals.css
npm run seed               # the tournament itself, into Firestore
```

It is an overlay: anything you leave out keeps the sample value, so the file can
start as a name and some dates. Arrays replace wholesale rather than merging by
id — giving `venues` means giving all of them, because a sample venue surviving
into a real tournament is a competitor driving to the wrong building.

**Divisions are deliberately not in that file.** They carry match formats, shiai
timing and eligibility bands, and a half-specified one writes data the app has to
cope with. Edit them in `/admin/divisions`, or in `src/lib/seed/divisions.ts`.

**You do not have to delete the sample data by hand.** Supplying your own
`dojos`, `prices` or `divisions.rules` means the sample is never written at all;
and if you seeded first, the setup wizard sweeps the invented clubs for you —
they carry a `sample` flag that a roster you supplied never gets. Divisions you
add yourself are left alone for the same reason.

`src/app/(program)/history/page.tsx` is a placeholder meant to be rewritten. Red
and white are deliberately not available as brand colours: they mean which side
of a shiai somebody is on.

## Two things that exist and are off until you ask

**A promotion exam.** The app can run a shinsa alongside the tournament —
grade ladder, waiting periods, a fee per grade, the panel's printed list. It is
**off in a fresh install**: `TournamentSettings.shinsa` is absent, which means
"this event does not run one", and every shinsa screen is simply not there. Set
the rules on the event to turn it on. The waiting periods that ship are a sample
with the common published shape, not any federation's law — edit them.

**A rehearsal.** `/admin/settings` will make you a whole separate tournament,
copied from the shape of your real one, that only you can reach. Open its
registration window without telling anybody, walk the form, the cart, the
payment and an edit afterwards — on the real pages, against real Firestore,
while the public keeps seeing your live event. Payments there always use
PayPal's sandbox, and **mail is held**: a rehearsal sends nothing unless you
deliberately except a flow for it, so you cannot email two hundred people by
practising.

## Checking a draw against your own program

`scripts/data/printed-sample.mjs` holds a real tournament's printed brackets,
transcribed line by line and anonymised — the names are invented, the shapes are
not. `verify:brackets` asserts that the lines on each sheet produce the numbered
matches printed at its junctions, which is what catches a mis-read bye.

It is there because a generator checked only against its own output is checked
against nothing. **Replace it with your own year's sheets** if you want the same
guarantee against your own draws, or delete it and its checks if you do not.

## Architecture

[ARCHITECTURE.md](ARCHITECTURE.md) is the map — what is pure, what is
request-bound, and which module owns which decision. The app also documents
itself at **`/admin/info`**, rendered from the same modules it enforces with, so
it cannot describe rules that differ from the real ones.

Three points shape everything else:

1. **No client-side Firestore reads.** All data access is server-side through
   the Admin SDK; the client SDK exists only to get an ID token at sign-in.
   `firestore.rules` denies everything.
2. **Route guards are UX; API guards are security.** `src/proxy.ts` only checks
   that a cookie exists. Every route re-checks with a `require*()` guard from
   `lib/roles.ts`.
3. **Pure modules stay pure.** Anything decision-making — token crypto,
   eligibility, pricing, bracket seeding — has no React, Firebase or DOM
   imports. That is the only reason `npm run verify` can check it.

Calendar dates are `"YYYY-MM-DD"` strings and never pass through `new Date()`.
Money is integer cents.

**[docs/TRAPS.md](docs/TRAPS.md) is the highest-value file here** if you are
extending this, and especially if you are pointing an AI coding agent at it.
Most of what it records is invisible from the code alone.

**The sample data is invented, and that is checked rather than trusted.** Every
person, club, venue and address in this repository is made up; `npm run
verify:clean` enumerates the identifiers actually present and fails on anything
the sample roster cannot account for. It runs as part of `npm run verify`. If
you fork this for your own event, that check will start failing the moment you
add your own dojos — which is the point at which you should stop running it,
not the point at which you should widen it.

## Commands

| | |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build (type-checks) |
| `npm run verify` | 1,641 pure-logic assertions — no server, no network |
| `npm run verify:clean` | Refuses a real person, club or event named anywhere in the tree |
| `npm run smoke` | HTTP + Firestore checks against a **running** dev server |
| `npm run apply` | Event names and brand colours from `taikai.config.json` |
| `npm run seed` | Seed an event, divisions and a starting dojo roster |
| `npm run workbook` | Draw a whole tournament from one spreadsheet: `template`, `sample`, `draw` — no Firebase |
| `npm run deploy` | Build check, then roll out to App Hosting |

## Deployment

Firebase App Hosting. Copy `apphosting.yaml.example` to `apphosting.yaml`, fill
it in, and push the four secrets with `node scripts/push-secrets.mjs`.

Production authenticates with **application default credentials** — the App
Hosting container already runs as a service account, so no key material is
deployed anywhere. Local development uses the key in `.env.local` instead.

`apphosting.yaml` is gitignored here on purpose. It holds your Firebase web
config and PayPal *client* id — values a browser receives anyway, but tied to
your merchant account, and there is no reason for them to be in a public repo.

### The `@emnapi/*` devDependencies

`@emnapi/core` and `@emnapi/runtime` are never imported. They are declared so
`npm ci` works in the Linux build container: `@tailwindcss/oxide` has an
optional `wasm32-wasi` variant whose dependencies npm does not materialise into
`package-lock.json` when the lockfile is generated on Windows. **Do not remove
them as unused** without regenerating the lockfile on Linux and confirming a
deploy still builds.

## Personal data

Running this means holding home addresses, dates of birth, guardians' contact
details for minors, and signed waivers. Because every deployment is a separate
Firebase project, that data is yours alone — and so is the responsibility for it.

**[docs/DATA-RETENTION.md](docs/DATA-RETENTION.md)** is the inventory: what is
stored and where, what survives deleting a year (Firebase Auth accounts and the
root collections do), what leaves for a third party (the mail provider, PayPal
and the address geocoder), what the tooling can and cannot remove, a suggested
retention schedule, and a checklist for the week after the event. It is not
legal advice. It is the facts your legal advice needs.

## Status and scope

This runs one real tournament a year. It is shared because that problem is the
same everywhere and the software for it is usually a spreadsheet.

It has **no multi-tenancy**: one deployment is one organisation, and the year is
a field, not a tenant. That is deliberate — it is what keeps the data model and
the permissions legible — and it means running it for someone else means giving
them their own Firebase project, not a row in yours.

Issues and pull requests welcome. If you run a tournament on it, say so.

## License

[Apache License 2.0](LICENSE). Use it, change it, run it commercially, keep your
changes private — the only requirements are that you keep the copyright notice
and state what you changed.

Contributions are welcome under the same license; see
[CONTRIBUTING.md](CONTRIBUTING.md).
