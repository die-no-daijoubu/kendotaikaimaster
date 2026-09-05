/**
 * Clear what a rehearsal *walk* produced, and keep the year it was walked in.
 *
 *   npm run rehearsal:clear            # dry run — counts what would go
 *   npm run rehearsal:clear -- --yes
 *
 * `rehearsal:reset` is the documented path and this is not a replacement for
 * it. That one drops `tournaments/2099` entirely, on the argument in its header:
 * a rehearsal that keeps its own copy of the live year's prices and windows goes
 * stale against the year it exists to rehearse. That argument is right when the
 * next walk is days away.
 *
 * This exists for the other case — clearing the entries between two walks in the
 * same sitting, when the pricing window has just been dragged onto today by hand
 * and re-copying the year would mean dragging it again for no gain. So it empties
 * only what a walk writes and leaves the setup a copy brought: divisions, dojos,
 * `meta/settings`, `meta/pricing`.
 *
 * **The year is not an argument**, for the same reason it is not one in
 * `rehearsal-reset.mjs`: a wipe script that takes a year can be given the wrong
 * one. `REHEARSAL_YEAR` is imported rather than retyped, the live year is
 * refused by construction, and any collection this file has not been told about
 * is reported and left alone rather than guessed at.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

import { REHEARSAL_YEAR } from "@/lib/rehearsal";

/** What a walk writes. Emptied. */
const CLEAR = ["registrations", "carts", "teams", "brackets", "matches", "mailLog", "audit"];

/** What a copy from the live year brings. Left standing — that is the point. */
const KEEP = ["meta", "divisions", "dojos", "content", "shinpan", "officials", "courts"];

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

const CONFIRMED = process.argv.includes("--yes");

const liveYear = (await db.doc("settings/global").get()).data()?.currentYear;
if (liveYear === REHEARSAL_YEAR) {
  console.error(
    `\nRefusing: settings/global.currentYear is ${REHEARSAL_YEAR}.\n` +
      `The public site is being served the rehearsal year right now. Point it at a\n` +
      `real year on /admin/settings before doing anything else.`
  );
  process.exit(1);
}

const root = db.collection("tournaments").doc(REHEARSAL_YEAR);
const collections = await root.listCollections();
if (!collections.length) {
  console.log(`\ntournaments/${REHEARSAL_YEAR} holds no collections. Nothing to do.`);
  process.exit(0);
}

console.log(`\nrehearsal year ${REHEARSAL_YEAR} — live year is ${liveYear}\n`);

const going = [];
const staying = [];
const unknown = [];
for (const c of collections) {
  const n = (await c.count().get()).data().count;
  if (CLEAR.includes(c.id)) going.push([c, n]);
  else if (KEEP.includes(c.id)) staying.push([c.id, n]);
  else unknown.push([c.id, n]);
}

const total = going.reduce((sum, [, n]) => sum + n, 0);
console.log("  clearing");
for (const [c, n] of going) console.log(`    ${c.id.padEnd(16)} ${n}`);
console.log("\n  keeping");
for (const [id, n] of staying) console.log(`    ${id.padEnd(16)} ${n}`);
if (unknown.length) {
  console.log("\n  not in either list — left alone, decide by hand");
  for (const [id, n] of unknown) console.log(`    ${id.padEnd(16)} ${n}`);
}
console.log(`\n${total} document(s) would be deleted.`);

if (!CONFIRMED) {
  console.log("\nDry run. Add --yes to do it.");
  process.exit(0);
}

for (const [c] of going) {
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

console.log(
  `\nDone. ${total} document(s) removed; tournaments/${REHEARSAL_YEAR} still stands with its\n` +
    `divisions, dojos and pricing as they were.\n`
);
console.log(`What this could not reach, and did not try to:`);
console.log(`  · registrants/{uid} — root-scoped, written on every registrant sign-in`);
console.log(`  · the Firebase Auth accounts behind those`);
console.log(`  · PayPal's own sandbox records`);
