# Security

## Reporting

Please report privately rather than in a public issue if it touches:

- **Authentication** — the organizer session, or the registrant email-link flow
- **The dojo-portal token** — signed links that open a club's roster with no
  account behind them
- **Payments** — cart totals, the PayPal webhook, refunds
- **The audit log** — anything that could delete from it or forge an actor
- **Data exposure** — any route that returns a registrant's contact details,
  a minor's full name, or another club's roster

Use GitHub's **Report a vulnerability** button on the Security tab, which opens
a private advisory. If that is not available to you, open a normal issue saying
only that you have found something and asking for a private channel — no
details.

Everything else is fine as a public issue.

## What deployments should know

This software is self-hosted. Each deployment is a separate Firebase project run
by whoever installs it, so there is no central service to patch on your behalf,
and nobody else can see your data. That also means **the security of your
instance is yours**:

- **`ALLOWED_EMAILS` is a bootstrap escape hatch.** Any address listed there
  gets `admin` — the top role — on first sign-in. Remove people once real
  accounts exist.
- **`DOJO_TOKEN_SECRET` signs roster links.** Rotating it invalidates every
  outstanding link, which is the correct response if one leaks.
- **A service account key is full admin access**, bypassing every Firestore
  rule. Keep it out of the repository and off shared drives.
- **`firestore.rules` denies all client access on purpose.** Every read is
  server-side through the Admin SDK. If you find yourself loosening the rules to
  make something work, something else is wrong — `npm run smoke` asserts that a
  browser-equivalent client is refused, and that check failing is a real finding.
- **Registration data is personal data**, includes minors, and in most places is
  regulated. That responsibility sits with the organisation running the
  instance, not with this project.
  [docs/DATA-RETENTION.md](../docs/DATA-RETENTION.md) says exactly what is
  stored, what survives deleting a year, what leaves for a third party, and what
  the tooling cannot remove — so that whoever answers the legal question is
  answering it about the real system.

## Scope

Reports about the *sample* data in this repository — the invented dojos in
`src/lib/seed/`, the anonymised bracket fixtures in `scripts/data/` — are not
security issues. None of it refers to real people.
