/**
 * Delete a tournament year, wholly.
 *
 *   npm run year:delete -- 2026          # dry run — counts what would go
 *   npm run year:delete -- 2026 --yes
 *
 * Written 2026-08-13, after the rollover was run for
 * the first time and the year it produced had to be taken back out.
 * will run that rollover again and want the same undo, which is why this is a
 * script with guards rather than something typed into a console once.
 *
 * **`year:snapshot --restore` cannot do this.** A restore only reaches years the
 * snapshot contains; a year created *after* it is invisible to it, and would sit
 * there looking like real data.
 *
 * Three refusals, and each is a thing somebody could otherwise do by accident:
 *
 *   1. **Never the active year.** `settings/global.currentYear` is what every
 *      screen reads; deleting it points the whole app at nothing. Switch away
 *      first, deliberately.
 *   2. **Never a year holding registrations**, unless `--even-with-people` is
 *      passed as well. A year with entrants in it is somebody's tournament, not
 *      a mistake.
 *   3. **Nothing at all without `--yes`.** The dry run prints the counts.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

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
const year = args.find((a) => /^\d{4}$/.test(a));
if (!year) {
  console.error("Give a year: npm run year:delete -- 2026");
  process.exit(1);
}

const currentYear = (await db.doc("settings/global").get()).data()?.currentYear;
if (year === currentYear) {
  console.error(
    `${year} is the active year (settings/global.currentYear). Switch to another year first — deleting it would point every screen at nothing.`
  );
  process.exit(1);
}

const root = db.collection("tournaments").doc(year);
const collections = await root.listCollections();
if (!collections.length && !(await root.get()).exists) {
  console.log(`tournaments/${year} does not exist. Nothing to do.`);
  process.exit(0);
}

let total = 0;
const counts = [];
for (const c of collections) {
  const snap = await c.get();
  counts.push([c.id, snap.size]);
  total += snap.size;
}

console.log(`tournaments/${year} (active year is ${currentYear})\n`);
for (const [name, n] of counts) console.log(`  ${name.padEnd(16)} ${n}`);
console.log(`\n${total} document(s) in ${counts.length} collection(s).`);

const registrations = counts.find(([n]) => n === "registrations")?.[1] ?? 0;
if (registrations > 0 && !args.includes("--even-with-people")) {
  console.error(
    `\n${year} holds ${registrations} registration(s). That is somebody's tournament, not a mistake.\n` +
      `If you are certain, add --even-with-people.`
  );
  process.exit(1);
}

if (!args.includes("--yes")) {
  console.log("\nDry run. Add --yes to delete it.");
  process.exit(0);
}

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
await root.delete();

const left = await db.collection("tournaments").listDocuments();
console.log(`\nDeleted tournaments/${year}.`);
console.log(`Years remaining: ${left.map((d) => d.id).join(", ")}`);
process.exit(0);
