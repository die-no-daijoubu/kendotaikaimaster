/**
 * What a year actually holds, for planning a test pass against it.
 *
 *   npm run year:state           # the current year
 *   npm run year:state -- 2026
 *
 * Read-only. Written 2026-08-13 because "walk 2025 end to end" needs to start
 * from what the year *is*, not from what anybody remembers it being — and the last
 * three audits of this repo all found documents that had drifted from the data
 * they described.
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

const globalSnap = await db.doc("settings/global").get();
const currentYear = globalSnap.data()?.currentYear;
const year = process.argv.find((a) => /^\d{4}$/.test(a)) ?? currentYear;

console.log(`settings/global.currentYear = ${currentYear}`);
console.log(`reading tournaments/${year}\n`);

const root = db.collection("tournaments").doc(year);
const settings = (await root.collection("meta").doc("settings").get()).data();
if (!settings) {
  console.log(`tournaments/${year} does not exist.`);
  process.exit(0);
}

const count = async (name) => (await root.collection(name).count().get()).data().count;
const [regs, carts, teams, divisions, dojos, matches, checkIns, audit, mailLog] = await Promise.all(
  [
    "registrations",
    "carts",
    "teams",
    "divisions",
    "dojos",
    "matches",
    "checkIns",
    "audit",
    "mailLog",
  ].map((c) => count(c).catch(() => 0))
);

console.log("collections");
console.log(`  registrations ${regs}   carts ${carts}   teams ${teams}`);
console.log(`  divisions ${divisions}   dojos ${dojos}   matches ${matches}`);
console.log(`  checkIns ${checkIns}   auditLog ${audit}   mailLog ${mailLog}`);

console.log("\nsettings");
console.log(`  phase ${settings.phase}   activeDayId ${settings.activeDayId ?? "none"}`);
console.log(
  `  days ${settings.days.map((d) => `${d.id}(${d.kind}) ${d.date}`).join("  ")}`
);
console.log(
  `  windows ${settings.registrationWindows
    .map((w) => `${w.id} ${w.opensAt}..${w.closesAt}`)
    .join("  ")}`
);
console.log(
  `  published ${Object.entries(settings.published)
    .map(([k, v]) => `${k}:${v ? "on" : "off"}`)
    .join("  ")}`
);

// Registration statuses and how much money is recorded.
const regSnap = await root.collection("registrations").get();
const byStatus = {};
let owed = 0;
for (const d of regSnap.docs) {
  const x = d.data();
  byStatus[x.status] = (byStatus[x.status] ?? 0) + 1;
  owed += x.subtotalCents ?? 0;
}
console.log(
  `\nregistrations by status  ${Object.entries(byStatus)
    .map(([k, v]) => `${k} ${v}`)
    .join("  ")}`
);
console.log(`  billed $${(owed / 100).toFixed(2)}`);

const cartSnap = await root.collection("carts").get();
const cartStatus = {};
for (const d of cartSnap.docs) {
  const x = d.data();
  cartStatus[x.status] = (cartStatus[x.status] ?? 0) + 1;
}
console.log(
  `carts by status  ${Object.entries(cartStatus)
    .map(([k, v]) => `${k} ${v}`)
    .join("  ")}`
);

// Brackets and matches — what the day would have to walk.
const bracketSnap = await root.collection("brackets").get().catch(() => ({ docs: [] }));
console.log(`\nbrackets ${bracketSnap.docs.length}`);
for (const d of bracketSnap.docs.slice(0, 40)) {
  const b = d.data();
  console.log(`  ${d.id.padEnd(28)} status ${b.status ?? "?"}`);
}

/**
 * **`score`, `override` and `forfeit` — not `result`, which no match has ever
 * had.** This counted a field that is not in the `Match` shape, so the script
 * every test pass is told to start from reported "0 have a result" while
 * thirty-three matches carried marks. Found 2026-08-26, clearing a rehearsal.
 */
const matchSnap = await root.collection("matches").get();
let fought = 0;
let started = 0;
for (const d of matchSnap.docs) {
  const m = d.data();
  if (m.score || m.override || m.forfeit) fought += 1;
  if (m.state !== "upcoming") started += 1;
}
console.log(
  `\nmatches ${matchSnap.docs.length}, of which ${fought} carry a score and ${started} are not upcoming`
);

// Results, which is what `archiveYear` refuses to proceed without.
const results = (await root.collection("meta").doc("results").get()).data();
console.log(
  `\nmeta/results  ${
    results
      ? `${(results.divisionResults ?? []).length} division results, ${(results.specialAwards ?? []).length} special awards`
      : "ABSENT — archiveYear refuses a year with no results"
  }`
);

const archive = (await root.collection("meta").doc("archive").get()).data();
console.log(
  `meta/archive  ${
    archive
      ? `present — ${archive.imported ? "IMPORTED from a spreadsheet" : "run by archiveYear in this app"}, ${(archive.divisionResults ?? []).length} division results`
      : "absent"
  }`
);

// Every year that exists, so the rollover target is not a guess.
const years = await db.collection("tournaments").listDocuments();
console.log(`\nyears present: ${years.map((d) => d.id).join(", ")}`);
process.exit(0);
