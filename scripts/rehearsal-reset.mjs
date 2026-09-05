/**
 * Throw the rehearsal year away, so a fresh one can be made from the live year.
 *
 *   npm run rehearsal:reset            # dry run — counts what would go
 *   npm run rehearsal:reset -- --yes
 *   npm run rehearsal:reset -- --yes --no-recreate
 *
 * **It deletes; it does not re-create.** The note this was designed from called
 * it "drop and re-copy", and the delete half is here while the copy half stays
 * on `/admin/settings` — see the long comment at the bottom for why splitting it
 * that way is right rather than merely convenient. The flags say `--no-recreate`
 * because the *workflow* has two halves even though this file only owns one.
 *
 * **Drop and re-copy rather than clear in place**, and that is why this exists
 * rather than being `year:delete` with a shorter name. The live year's
 * configuration is still being decided — prices, the flyer's rules, the windows
 * — so a rehearsal that kept its own copy of them would quietly go stale against
 * the year it exists to rehearse, and the second run would be testing August's
 * price list in March.
 *
 * **The year is not an argument.** A wipe script that takes a year is a wipe
 * script that can be given the wrong one. It is imported from `lib/rehearsal.ts`
 * rather than retyped, so it cannot drift from what the app means by "the
 * rehearsal" either. `scripts/year-delete.mjs` stays for real years, with its
 * three refusals intact and its `--even-with-people` guard unsoftened.
 *
 * Written 2026-08-26. Designed in
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

// Run through `tsnode` for this one import: the alias resolver is what lets a
// script reach `src/lib`. See the header for why it is not a literal.
import { REHEARSAL_YEAR } from "@/lib/rehearsal";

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

const args = process.argv.slice(2);
const CONFIRMED = args.includes("--yes");
const KEEP_EMPTY = args.includes("--no-recreate");

const globalRef = db.doc("settings/global");
const globalSnap = await globalRef.get();
const liveYear = globalSnap.data()?.currentYear;

/**
 * The one refusal, and it should be unreachable.
 *
 * `setActiveYear` will not make the rehearsal year active, so this can only be
 * true if somebody edited `settings/global` by hand — in which case the public
 * site is currently serving the rehearsal and that is the emergency, not this.
 */
if (liveYear === REHEARSAL_YEAR) {
  console.error(
    `\nRefusing: settings/global.currentYear is ${REHEARSAL_YEAR}.\n` +
      `The public site is being served the rehearsal year right now. Point it at a\n` +
      `real year on /admin/settings before doing anything else.`
  );
  process.exit(1);
}
if (!liveYear) {
  console.error("\nsettings/global.currentYear is not set. Nothing to copy from.");
  process.exit(1);
}

const root = db.collection("tournaments").doc(REHEARSAL_YEAR);
const collections = await root.listCollections();
const exists = collections.length > 0 || (await root.get()).exists;

console.log(`\nrehearsal year ${REHEARSAL_YEAR} — live year is ${liveYear}\n`);

if (!exists) {
  console.log(`tournaments/${REHEARSAL_YEAR} does not exist.`);
} else {
  let total = 0;
  for (const c of collections) {
    const n = (await c.count().get()).data().count;
    console.log(`  ${c.id.padEnd(16)} ${n}`);
    total += n;
  }
  console.log(`\n${total} document(s) in ${collections.length} collection(s) would be deleted.`);
}

console.log(
  KEEP_EMPTY
    ? `\nThen: nothing. --no-recreate says you are done after the delete.`
    : `\nThen: how to re-create it from ${liveYear} on /admin/settings — this script` +
        `\ndeletes and prints the next step; the copy itself belongs to the app.` +
        `\nA copy brings divisions, dojos, prices and the event shape, and its` +
        `\nregistration windows arrive shifted and have to be dragged open again.`
);

if (!CONFIRMED) {
  console.log("\nDry run. Add --yes to do it.");
  process.exit(0);
}

// ── Delete ──────────────────────────────────────────────────────────────────

for (const c of collections) {
  const snap = await c.get();
  let batch = db.batch();
  let n = 0;
  for (const d of snap.docs) {
    batch.delete(d.ref);
    if (++n >= 400) {
      await batch.commit();
      batch = db.batch();
      n = 0;
    }
  }
  if (n) await batch.commit();
  console.log(`  cleared ${c.id}`);
}
if (exists) await root.delete();

/**
 * The one thing outside `tournaments/` that a reset must reach.
 *
 * A year-scoped mail exception left standing is the residue that matters most:
 * it is the only piece of rehearsal state that can still cause an email to be
 * sent after the rehearsal is gone. Cleared unconditionally, and only when it
 * names the rehearsal year — a pause exception for a real year is somebody
 * else's decision.
 */
const pause = globalSnap.data()?.mailPaused;
if (pause?.exceptYear === REHEARSAL_YEAR) {
  await globalRef.set(
    { mailPaused: { ...pause, exceptYear: FieldValue.delete() } },
    { merge: true }
  );
  console.log(`  cleared the mail exception for ${REHEARSAL_YEAR}`);
}

console.log(`\nDeleted tournaments/${REHEARSAL_YEAR}.`);

// ── Re-create ───────────────────────────────────────────────────────────────

if (KEEP_EMPTY) {
  console.log(`\nNot rebuilding — --no-recreate. Make it again from /admin/settings.`);
  process.exit(0);
}

/**
 * Rebuilt through the app, not here.
 *
 * `createYear` is 150 lines of decisions — which fields a copy drops, why a
 * dojo's roster token and a hotel's rate do not come across, that `phase` lands
 * on `setup` and every publish switch on `false`. Reimplementing any of it in a
 * script would be a second copier, and the first thing a second copier does is
 * disagree with the first.
 *
 * It needs an admin session, which a script does not have. So the honest split
 * is: this script owns the delete, and the settings screen owns the create.
 */
console.log(
  `\nNow re-create it: /admin/settings → create year ${REHEARSAL_YEAR}, copying from ${liveYear}.\n` +
    `That is the same "Create a year" control the organizer app already has, and it is\n` +
    `deliberately not reimplemented here — it carries the rules about what a copy drops.`
);

console.log(`\nThen: open its registration window on /admin/pricing, and enter it from`);
console.log(`/admin/settings → Rehearsal.\n`);

console.log(`What this could not reach, and did not try to:`);
console.log(`  · registrants/{uid} — root-scoped, written on every registrant sign-in`);
console.log(`  · the Firebase Auth account behind it`);
console.log(`  · PayPal's own sandbox records`);
process.exit(0);
