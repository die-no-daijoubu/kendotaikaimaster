<!--
Thanks for this. Two things make a PR easy to accept:
a clear "why", and the checks below actually run.
See CONTRIBUTING.md.
-->

## What and why

<!-- What changes, and what situation at a real tournament it comes from. -->

## Checks

- [ ] `npm run verify` passes
- [ ] `npm run build` type-checks
- [ ] If a decision rule changed — pricing, eligibility, seeding, scoring,
      tiebreaks — I added the assertion that would have caught the old behaviour
- [ ] No registrant data, real names or credentials in the diff

## House rules this touches

<!-- Delete any that do not apply. -->

- [ ] `src/lib` stays pure — no React, Firebase or DOM
- [ ] No price, waiver or eligibility decision is accepted from the browser
- [ ] Money is integer cents; dates are `"YYYY-MM-DD"` strings
- [ ] Financial records stay append-only
- [ ] `BRAND` / `LABELS` are still presentation only — nothing compares, keys on
      or persists a label
