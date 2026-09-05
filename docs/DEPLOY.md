# Setting up your own instance

From an empty Google account to a working tournament site.

Steps 1–8 get you running locally against a real Firebase project, and were
walked end to end on a fresh project while this document was written — including
the parts that fail. Step 9 puts it on the internet.

Budget an hour the first time. Most of it is waiting for Google.

> **You do not have to do this yourself.** [SETUP-PROMPT.md](SETUP-PROMPT.md)
> hands the configuration to a coding agent that interviews you instead, and
> if you would rather someone else did the whole thing, see *Three ways to use
> this* in the [README](../README.md).

---

## 1. Create the Firebase project

<https://console.firebase.google.com> → **Add project**. The project id becomes
part of URLs and **cannot be changed**, so pick something you can live with.

## 2. Upgrade to the Blaze plan

**Project settings → Usage and billing → Modify plan → Blaze.**

Not optional, and worth knowing why before you put a card in: the app signs
registrants in with emailed links, which needs **Identity Platform**, and
Identity Platform is not available on the free Spark plan. Firebase App Hosting
needs Blaze too. Attempting setup without it fails with
`BILLING_NOT_ENABLED : Identity Platform feature requires billing to be enabled`.

Blaze is pay-as-you-go with a free monthly allowance, not a subscription. A
tournament of a few hundred people is a rounding error against that allowance —
but it is a real card on a real account, so set a **budget alert** while you are
in there.

## 3. Create the Firestore database

**Firestore Database → Create database.**

Three choices, and two of them are permanent:

- **Edition: Standard.** Not Enterprise. Enterprise uses *self-managed*
  indexing; this app relies on Firestore's automatic single-field indexes plus
  the two composite indexes in `firestore.indexes.json`. On Enterprise, queries
  that work here would start failing until you declared each one by hand — and
  it costs more for a query engine the app never calls.
- **Location: permanent, and cannot be changed later.** Pick the region closest
  to where your competitors are. Every server-rendered page makes several
  sequential Firestore reads, so this is the single biggest lever on how fast
  the site feels in the hall.
- **Rules: Production mode (locked).** Correct, and it will not break anything:
  every read goes server-side through the Admin SDK, which bypasses rules
  entirely. `firestore.rules` denies all client access on purpose.

## 4. Turn on sign-in methods

**Authentication → Get started**, then under **Sign-in method** enable:

- **Email/Password**, and inside it **Email link (passwordless sign-in)** —
  this is how registrants get in. They never make a password.
- **Google** — this is how organizers get in.

Google must be done in the console. It mints an OAuth client for you, and the
API cannot create one that does not already exist.

While you are here, check **Settings → Authorized domains** contains
`localhost`. Sign-in is refused from any origin not on that list. You can list
and add domains later with
`node scripts/auth-domains.mjs <key.json> --add <domain>`.

## 5. Register a web app

**Project settings → Your apps → Web.** Any nickname. You do not need Firebase
Hosting.

Skip this and step 7 stops with `No web app registered in <project>` — the
config it needs does not exist until an app is registered.

## 6. Download a service account key

**Project settings → Service accounts → Generate new private key.** A `.json`
file downloads.

**Treat it like a password.** It grants full admin access to your data,
bypassing every rule. Keep it outside the repository — `/credentials/` and
`*serviceAccount*.json` are gitignored, but the safest place is not in the
project folder at all.

## 7. Generate `.env.local`

```bash
npm install
node scripts/make-env-local.mjs /path/to/service-account.json
```

This reads the admin credentials out of the key file and pulls the public web
config from the Firebase Management API, so the private key is never pasted into
a terminal. It prints a redacted summary and never echoes the key. Re-running is
safe: it preserves values it does not own.

Then open `.env.local` and set **`ALLOWED_EMAILS`** to your own address.

> **Do this before you sign in for the first time.** It is the bootstrap escape
> hatch: an address listed there gets an `admin` record created on first
> sign-in. With nobody listed, nobody can get in, and there is no way to fix it
> from the UI. Comma-separate two people — you and a co-organizer — so a lost
> account is not a locked door.

Leave the `NEXT_PUBLIC_EVENT_*` values alone for now — `npm run apply` writes
them from `taikai.config.json` in the next step.

## 8. Seed, run, check

```bash
npm run seed
npm run dev
```

Open <http://localhost:3000> and sign in at `/login`.

`npm run seed` is idempotent — it creates only what is missing, so it will not
undo edits you have made in the app.

**To make it your tournament rather than the sample one**, copy
`taikai.config.example.json` to `taikai.config.json`, edit it, and run:

```bash
npm run apply -- --write   # event names into .env.local, colours into globals.css
npm run seed               # dates, venues, courts, prices, dojos, into Firestore
```

Two commands because the app reads them at different times: the names and
colours are build-time values that appear in page titles, print headings and
email, all rendered before any database read.

`seed` will refuse a config that does not hold together — a price selling a day
you deleted, a host dojo that is not in your roster — and say which line to fix
rather than writing it. Divisions are not in that file; edit them in
`/admin/divisions`.

With the server running, prove it end to end:

```bash
npm run smoke
```

That checks the Admin SDK can read and write, that **Firestore rules refuse the
same read from a browser-equivalent client**, that every admin route redirects an
anonymous caller to `/login`, and that the role guards hold. It creates its own
records and deletes them afterwards. If your server is on another port, set
`SMOKE_BASE_URL=http://localhost:3001`.

`npm run verify` needs none of this — no server, no network, no Firebase — and
is the fastest way to know a change is sound.

### If something failed

- **`Cannot read properties of undefined (reading 'replace')`** on
  `FIREBASE_PRIVATE_KEY` — your `.env.local` has Windows line endings and the
  key itself is fine. Fixed in current versions; if you hit it, re-save the file
  with Unix line endings. See [TRAPS.md](TRAPS.md).
- **`403 Permission denied to enable service`** from
  `scripts/setup-firebase.mjs` — the default service account cannot enable APIs.
  You do not need it to: creating Firestore in the console (step 3) enables what
  local development requires. To use the script anyway, grant the service
  account **Editor** in the Google Cloud IAM console.
- **`auth/unauthorized-domain` on sign-in** — the origin is not in Authorized
  domains (step 4).

---

## 9. Deploying

Firebase App Hosting.

```bash
cp apphosting.yaml.example apphosting.yaml
```

Fill in the blanks — your project's Firebase web config, the PayPal *client* id,
and your addresses. Every `value:` in the example is deliberately empty.
Genuinely secret values are not in this file: they are referenced by name from
Secret Manager and pushed separately.

```bash
node scripts/push-secrets.mjs --dry-run
node scripts/push-secrets.mjs
npm run deploy
```

**Do not gitignore `apphosting.yaml`.** App Hosting uploads your source
honouring ignore rules, so an ignored one never reaches the build and the app
deploys with no environment at all — `auth/invalid-api-key` in the browser and
empty Firestore reads on the server. Keep it un-ignored. Whether you *commit*
it is a separate decision: it holds values the browser receives anyway, but
`ALLOWED_EMAILS` names real people, so leaving it untracked is reasonable.

**The App Hosting service account may need Firestore access.** Production uses
application default credentials — the `firebase-app-hosting-compute@` service
account — not the key from `.env.local`. If Firestore reads come back empty
*after* you have confirmed the config reached the build, grant that account
**Cloud Datastore User** and **Firebase Authentication Admin** in the Google
Cloud IAM console. Check the config first: the two failures look identical from
the outside, and only one of them is about permissions.

A few things that are easy to get wrong:

- **App Hosting and Firestore need not be in the same region, and often cannot
  be.** Put App Hosting in the region nearest your Firestore one. The latency
  that matters is between the server and the database, not between you and the
  server.
- **Production uses application default credentials.** The App Hosting container
  already runs as a service account, so no key material is deployed anywhere.
  The key from step 6 is for your machine only.
- **Add your custom domain to Authorized domains** before announcing it, or
  every sign-in fails:
  `node scripts/auth-domains.mjs <key.json> --add yourdomain.org`
- **Deploy rules and indexes too.** `node scripts/deploy-rules.mjs <key.json>`
  applies `firestore.rules`. Re-run it after any change to that file.
- **When a rollout fails**, `firebase deploy` prints a console URL and little
  else. Get the real error with `node scripts/build-log.mjs <buildId>`.

## 10. Before you open registration

- Set `NEXT_PUBLIC_EVENT_*` and replace the marks in `public/`.
- Rewrite `src/app/(program)/history/page.tsx` — it ships as a placeholder.
- Replace the sample dojos, divisions, venues and prices.
- Set up **Resend** for email (the sending domain must be DNS-verified first)
  and **PayPal** for checkout. Run PayPal in `sandbox` until you have taken a
  test payment end to end, then switch `PAYPAL_ENV` to `live`.
- Walk the whole event in **rehearsal mode** from `/admin/settings` — a
  throwaway year you can register into, draw brackets in, and score, without
  touching anything real.

That last one is the difference between finding a problem in March and finding
it in the hall.
