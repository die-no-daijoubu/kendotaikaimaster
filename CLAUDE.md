@AGENTS.md

Read [README.md](README.md) to get running, [ARCHITECTURE.md](ARCHITECTURE.md)
for which module owns which decision, and [docs/TRAPS.md](docs/TRAPS.md) before
assuming anything surprising is a mistake.

# Hard constraints — wrong in any file, not just discouraged

- **`src/lib` is pure.** No React, no Firebase, no DOM. Request-bound wrappers go
  in separate files. This is what makes `npm run verify` possible without a
  server.
- **The server draws conclusions; the client sends answers.** No price, subtotal,
  waiver or eligibility decision is ever accepted from a browser.
- **Money is integer cents. Dates are `"YYYY-MM-DD"` strings**, never `Date`.
- **Financial records are append-only.** Carts are never rewritten; edits create
  top-ups and refund *requests*.
- **Firestore rejects `undefined`** — omit optional fields rather than setting
  them.
- **`BRAND` and `LABELS` in `lib/branding.ts` are presentation only.** Never
  compare, key on, or persist a label. A deployment that renames `dojo` to
  `club` must behave identically.
- **Documentation is descriptive, never aspirational.** If it is written down as
  built, it is built and has been checked.
- **A smoke script creates its own records and never borrows a real one** — and
  restores anything it must touch in a real Firestore document or browser
  session.

# Before you finish

`npm run verify` must pass, and `npm run build` must type-check. Neither needs a
network. If you changed a decision rule, add the assertion that would have
caught the old behaviour.
