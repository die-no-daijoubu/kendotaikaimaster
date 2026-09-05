/**
 * Delete a tournament year, and everything under it.
 *
 *   node scripts/delete-year.mjs 2026 --confirm
 *
 * A script rather than a button, on purpose. `lib/system-admin.ts` says there
 * is deliberately no `deleteYear`, and that stands: a year normally holds
 * signed waivers and payment records, and removing those is a data-retention
 * question with a legal answer rather than a settings screen affordance.
 *
 * This exists for the one case that is *not* that — a year that is nothing but
 * seeded configuration, being cleared so the archive-and-roll-over path can be
 * tested for real. So it refuses to run if it finds a single registration or
 * cart, refuses to delete the active year, and prints everything it is about to
 * remove before it removes any of it.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const year = process.argv[2];
const CONFIRMED = process.argv.includes("--confirm");

if (!/^\d{4}$/.test(year ?? "")) {
  console.error("Usage: node scripts/delete-year.mjs <year> --confirm");
  process.exit(1);
}

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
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
const root = db.collection("tournaments").doc(year);

// ── Refuse the cases this script is not for ─────────────────────────────────

const active = (await db.collection("settings").doc("global").get()).data()?.currentYear;
if (active === year) {
  console.error(
    `\nRefusing: ${year} is the active year (settings/global.currentYear).\n` +
      `Switch the app to another year on /admin/settings first.`
  );
  process.exit(1);
}

const collections = await root.listCollections();
if (!collections.length && !(await root.get()).exists) {
  console.log(`\ntournaments/${year} does not exist. Nothing to do.`);
  process.exit(0);
}

console.log(`\ntournaments/${year} — active year is ${active}\n`);

let total = 0;
const counts = [];
for (const sub of collections) {
  const count = (await sub.count().get()).data().count;
  counts.push([sub.id, count]);
  total += count;
  console.log(`  ${String(count).padStart(4)}  ${sub.id}`);
}
console.log(`  ${String(total).padStart(4)}  TOTAL\n`);

const blocking = counts.filter(([name, n]) => ["registrations", "carts"].includes(name) && n > 0);
if (blocking.length) {
  console.error(
    "Refusing: this year holds records that are not just configuration —\n" +
      blocking.map(([name, n]) => `  ${n} ${name}`).join("\n") +
      "\n\nSigned waivers and payment records are a retention decision, not a cleanup.\n" +
      "Do it in the Firebase console, having thought about it first."
  );
  process.exit(1);
}

if (!CONFIRMED) {
  console.log("Dry run. Add --confirm to delete.");
  process.exit(0);
}

// ── Delete ──────────────────────────────────────────────────────────────────

for (const sub of collections) {
  // `recursiveDelete` on each subcollection rather than on the year document,
  // so the output says what went and in what order.
  await db.recursiveDelete(sub);
  console.log(`  deleted  ${sub.id}`);
}
await root.delete();
console.log(`  deleted  tournaments/${year} (root document)`);

const left = await root.listCollections();
console.log(
  `\nDone. ${total} document(s) removed. ` +
    (left.length ? `${left.length} collection(s) REMAIN.` : "Nothing remains under this year.")
);
