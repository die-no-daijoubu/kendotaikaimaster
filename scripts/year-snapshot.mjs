/**
 * Copy a whole tournament year to a file, and put it back.
 *
 *   npm run year:snapshot                       # snapshot the current year
 *   npm run year:snapshot -- 2026
 *   npm run year:snapshot -- --restore <file>   # put it back
 *
 * Written alongside the rollover, whose plan says in its own words that the snapshot is
 * "the way back from any step below". `migrate:half-day` already dumped
 * registrations, carts and the price list; this dumps **the year**, because the
 * walk about to happen writes check-ins, brackets, matches, results and the
 * archive entry, and a partial snapshot is a restore that silently leaves half
 * a tournament behind.
 *
 * **`--restore` deletes documents the snapshot does not contain.** That is the
 * point — a walk that created 40 check-ins has to be undone by removing them,
 * not by writing the old ones over the top. It says what it will delete and
 * needs `--yes` to do it.
 *
 * Subcollections are not walked. Nothing in this year's shape has any; if that
 * changes, this needs to change with it, and the count printed per collection
 * is what would show the discrepancy.
 */
import { readFileSync, writeFileSync } from "node:fs";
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
const restoreAt = args.indexOf("--restore");

// ── Restore ─────────────────────────────────────────────────────────────────
if (restoreAt !== -1) {
  const file = args[restoreAt + 1];
  if (!file) {
    console.error("Give the snapshot file: --restore <file>");
    process.exit(1);
  }
  const snap = JSON.parse(readFileSync(file, "utf8"));
  const year = snap.year;
  const root = db.collection("tournaments").doc(year);
  console.log(`Restoring tournaments/${year} from ${file}`);
  console.log(`  taken ${snap.takenAt}\n`);

  let writes = 0;
  let deletes = 0;
  const plan = [];

  for (const [name, docs] of Object.entries(snap.collections)) {
    const live = await root.collection(name).get();
    const inSnapshot = new Set(docs.map((d) => d.id));
    const extra = live.docs.filter((d) => !inSnapshot.has(d.id));
    plan.push({ name, restore: docs.length, remove: extra.length, extra });
    writes += docs.length;
    deletes += extra.length;
  }

  for (const p of plan) {
    console.log(
      `  ${p.name.padEnd(16)} restore ${String(p.restore).padStart(4)}   delete ${String(p.remove).padStart(4)}`
    );
  }
  console.log(`\n${writes} document(s) written, ${deletes} deleted.`);

  if (!args.includes("--yes")) {
    console.log("\nDry run. Add --yes to actually restore.");
    process.exit(0);
  }

  for (const [name, docs] of Object.entries(snap.collections)) {
    let batch = db.batch();
    let n = 0;
    const flush = async () => {
      if (n) await batch.commit();
      batch = db.batch();
      n = 0;
    };
    for (const d of docs) {
      batch.set(root.collection(name).doc(d.id), d.data);
      if (++n >= 400) await flush();
    }
    await flush();

    const live = await root.collection(name).get();
    const inSnapshot = new Set(docs.map((d) => d.id));
    for (const d of live.docs) {
      if (!inSnapshot.has(d.id)) {
        batch.delete(d.ref);
        if (++n >= 400) await flush();
      }
    }
    await flush();
  }

  if (snap.globalSettings) {
    await db.doc("settings/global").set(snap.globalSettings);
    console.log("settings/global restored too.");
  }
  console.log("\nRestored.");
  process.exit(0);
}

// ── Snapshot ────────────────────────────────────────────────────────────────
const globalSnap = await db.doc("settings/global").get();
const year = args.find((a) => /^\d{4}$/.test(a)) ?? globalSnap.data()?.currentYear;
const root = db.collection("tournaments").doc(year);

const names = new Set(["meta"]);
for (const c of await root.listCollections()) names.add(c.id);

const collections = {};
for (const name of [...names].sort()) {
  const snap = await root.collection(name).get();
  collections[name] = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  console.log(`  ${name.padEnd(16)} ${snap.docs.length}`);
}

const out = {
  year,
  takenAt: new Date().toISOString(),
  globalSettings: globalSnap.data() ?? null,
  collections,
};

const file = `year-snapshot-${year}-${out.takenAt.replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify(out, null, 2));
const mb = (Buffer.byteLength(JSON.stringify(out)) / 1024 / 1024).toFixed(1);
console.log(`\nWrote ${file} (${mb} MB)`);
console.log(`Restore with: npm run year:snapshot -- --restore ${file} --yes`);
process.exit(0);
