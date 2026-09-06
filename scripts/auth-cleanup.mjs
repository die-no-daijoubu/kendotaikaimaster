/**
 * Remove sign-in accounts that no longer belong to anybody.
 *
 *   npm run auth:cleanup                     # dry run — lists what would go
 *   npm run auth:cleanup -- --yes
 *   npm run auth:cleanup -- --older-than 365 # only accounts over a year old
 *
 * The gap this closes is the one place where "we deleted that year" was not
 * true. A registrant gets a Firebase Auth account the first time they follow a
 * sign-in link, it lives outside every tournament year, and nothing — not
 * `year:delete`, not `year:reduce`, not redaction — has ever removed one. A few
 * events in, that is a permanent list of the email address of everybody who has
 * ever entered anything, sitting where nobody looks.
 *
 * It also finishes a redaction. Redacting somebody severs their registration's
 * link to the account, which is what makes the account an orphan here — so the
 * last piece of a "please forget me" request is removed by running this.
 *
 * **Every registration in every year is read first**, sandboxes included, and
 * the resulting set of uids is what an account is checked against. Reading a
 * sandbox is deliberate: a throwaway copy of an event is a poor reason to keep
 * an account, but it is a worse reason to delete one, and this errs toward
 * keeping every time.
 *
 * The judgement lives in `src/lib/auth-cleanup.ts` so `npm run
 * verify:auth-cleanup` can check it without touching a real account. This file
 * gathers facts and does what it is told.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

import {
  DEFAULT_MIN_AGE_DAYS,
  classifyAuthUser,
  removable,
  summarize,
} from "@/lib/auth-cleanup";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.replace(/\r$/, "").match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  env[m[1]] = v;
}
initializeApp({
  credential: cert({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore();
const auth = getAuth();

const args = process.argv.slice(2);
const olderThanIndex = args.indexOf("--older-than");
const minAgeDays =
  olderThanIndex >= 0 ? Number(args[olderThanIndex + 1]) : DEFAULT_MIN_AGE_DAYS;
if (!Number.isFinite(minAgeDays) || minAgeDays < 0) {
  console.error("--older-than needs a number of days.");
  process.exit(1);
}

// ── Who is staff ────────────────────────────────────────────────────────────
// Both sources, because either one grants access: a record in `users/`, and an
// address in `ALLOWED_EMAILS`, which hands out `admin` on first sign-in and is
// therefore a staff account that has not happened yet.
const staffEmails = new Set();
for (const doc of (await db.collection("users").get()).docs) {
  const email = (doc.data().email ?? doc.id ?? "").trim().toLowerCase();
  if (email) staffEmails.add(email);
}
for (const email of (env.ALLOWED_EMAILS ?? "").split(",")) {
  const trimmed = email.trim().toLowerCase();
  if (trimmed) staffEmails.add(trimmed);
}

// ── Who holds a registration, anywhere ──────────────────────────────────────
const years = await db.collection("tournaments").listDocuments();
const registeredUids = new Set();
let scanned = 0;
for (const year of years) {
  const snap = await year.collection("registrations").select("registrantUid").get();
  scanned += snap.size;
  for (const doc of snap.docs) {
    const uid = (doc.data().registrantUid ?? "").trim();
    // "[redacted]" is what redaction leaves behind. It is not a uid, and
    // treating it as one would keep an arbitrary account alive forever.
    if (uid && uid !== "[redacted]") registeredUids.add(uid);
  }
}

console.log(
  `Read ${scanned} registration(s) across ${years.length} year(s); ` +
    `${registeredUids.size} distinct sign-in account(s) still referenced.`
);
console.log(`${staffEmails.size} organizer address(es) protected.\n`);

// ── Classify every account ──────────────────────────────────────────────────
const now = new Date().toISOString();
const decisions = [];
let pageToken;
do {
  const page = await auth.listUsers(1000, pageToken);
  for (const user of page.users) {
    const email = (user.email ?? "").trim().toLowerCase();
    decisions.push(
      classifyAuthUser(
        {
          uid: user.uid,
          email: user.email ?? undefined,
          createdAt: user.metadata?.creationTime
            ? new Date(user.metadata.creationTime).toISOString()
            : "",
          isStaff: Boolean(email && staffEmails.has(email)),
          hasRegistration: registeredUids.has(user.uid),
        },
        { now, minAgeDays }
      )
    );
  }
  pageToken = page.pageToken;
} while (pageToken);

const summary = summarize(decisions);
const orphans = removable(decisions);

console.log(`${decisions.length} sign-in account(s):`);
console.log(`  organizers            ${summary.staff}   never touched`);
console.log(`  still registered      ${summary.registered}   keep — they can read their own entry`);
console.log(`  too recent            ${summary.tooRecent}   under ${minAgeDays} days old`);
console.log(`  no longer needed      ${summary.orphans}\n`);

if (!orphans.length) {
  console.log("Nothing to remove.");
  process.exit(0);
}

console.log("Would remove:");
for (const d of orphans) console.log(`  ${(d.email ?? "(no email)").padEnd(40)} ${d.reason}`);

if (!args.includes("--yes")) {
  console.log(
    `\nDry run. Add --yes to delete these ${orphans.length} account(s). This cannot be undone.`
  );
  process.exit(0);
}

/*
 * Deleted one at a time rather than through `deleteUsers()`.
 *
 * The batch call reports failures as a list to be correlated afterwards; this
 * loop can say which address failed at the moment it fails, and a partial run
 * leaves a log an operator can read. There are never enough of these for the
 * round trips to matter.
 */
let removed = 0;
const failed = [];
for (const d of orphans) {
  try {
    await auth.deleteUser(d.uid);
    // The root record that shadowed it. Orphaned the moment the account goes,
    // and it holds the same address, so leaving it would defeat the exercise.
    await db.collection("registrants").doc(d.uid).delete();
    removed += 1;
  } catch (err) {
    failed.push(`${d.email ?? d.uid}: ${err.message}`);
  }
}

console.log(`\nRemoved ${removed} sign-in account(s) and their registrant records.`);
if (failed.length) {
  console.error(`\n${failed.length} failed:`);
  for (const f of failed) console.error(`  ${f}`);
  process.exit(1);
}
process.exit(0);
