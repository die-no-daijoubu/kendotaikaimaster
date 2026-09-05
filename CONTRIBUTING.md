# Contributing

Thanks for looking. This runs real tournaments, so the bar is "would I want this
running at 8am on the day" rather than "does it compile".

## Before you start

Read [ARCHITECTURE.md](ARCHITECTURE.md) for which module owns which decision,
and [docs/TRAPS.md](docs/TRAPS.md) for the mistakes that have already cost
someone a day. Most of what is in TRAPS is invisible from the code alone — if
something looks arbitrary, check there before changing it.

## The two checks

```bash
npm run verify   # 1,349 pure-logic assertions. No server, no network.
npm run build    # type-checks everything.
```

Both must pass. Neither needs a Firebase project, so there is no excuse for
skipping them.

If you changed a decision rule — pricing, eligibility, seeding, scoring,
tiebreaks — **add the assertion that would have caught the old behaviour.** That
is the whole reason `src/lib` is kept pure.

## House rules

These are enforced by review, and a few by `npm run verify`:

- **`src/lib` is pure.** No React, no Firebase, no DOM. Request-bound wrappers
  live in separate files.
- **The server draws conclusions; the client sends answers.** No price, waiver
  or eligibility decision is ever accepted from a browser.
- **Money is integer cents. Dates are `"YYYY-MM-DD"` strings**, never `Date`.
- **Financial records are append-only.** Carts are never rewritten; an edit
  becomes a top-up or a refund *request*.
- **`BRAND` and `LABELS` in `lib/branding.ts` are presentation only.** Never
  compare, key on, or persist a label — a deployment that renames `dojo` to
  `club` must behave identically.
- **Documentation is descriptive, never aspirational.** If it is written down as
  built, it is built and has been checked.

## Vocabulary and scope

The data model is kendo's and stays kendo's: the Firestore collections really
are `dojos` and `shinpan`. If you want different words in the UI, that is what
`LABELS` is for — please do not send a PR renaming collections.

Features that only make sense for one organisation belong in a fork or behind a
setting, not in `main`.

## Licensing of contributions

By opening a pull request you agree your contribution is licensed under the
[Apache License 2.0](LICENSE), the same as the rest of the project. There is no
separate CLA.

## Reporting something

Bugs and questions: open an issue. If it is a security problem — anything
touching auth, the dojo-portal token, payments or the audit log — please report
it privately rather than in a public issue.
