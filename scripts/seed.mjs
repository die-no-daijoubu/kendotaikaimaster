/**
 * Seed the tournament year with divisions, dojos, settings and prices.
 *
 *   npm run seed              # create only what is missing
 *   npm run seed -- --force   # overwrite existing documents
 *
 * Reads `taikai.config.json` if it is there, and the sample data in
 * `src/lib/seed/` if it is not. The config is an overlay: anything it omits
 * keeps the sample value. See `src/lib/seed/config.ts`.
 *
 * Idempotent by default: existing documents are left alone, so running this
 * against a year that already has real edits in it will not undo them. Nothing
 * here touches registrations.
 */
import { existsSync, readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

import { SEED_DOJOS } from "@/lib/seed/dojos";
import { SEED_DIVISIONS } from "@/lib/seed/divisions";
import {
  SEED_YEAR,
  SEED_SETTINGS,
  SEED_PRICE_ITEMS,
  SEED_FEE_WAIVER,
} from "@/lib/seed/event";
import { applyConfig, configProblems, taikaiConfigSchema } from "@/lib/seed/config";

const FORCE = process.argv.includes("--force");

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  env[m[1]] = v;
}

// ── Config, resolved before Firebase so a typo costs nothing ────────────────

const CONFIG_FILE = "taikai.config.json";
let config = {};

if (existsSync(CONFIG_FILE)) {
  const parsed = taikaiConfigSchema.safeParse(JSON.parse(readFileSync(CONFIG_FILE, "utf8")));
  if (!parsed.success) {
    console.error(`\n${CONFIG_FILE} is not valid:\n`);
    for (const issue of parsed.error.issues) {
      const where = issue.path.length ? issue.path.join(".") : "(root)";
      console.error(`  ${where}: ${issue.message}`);
    }
    console.error("");
    process.exit(1);
  }
  config = parsed.data;
}

const seed = applyConfig(
  {
    year: SEED_YEAR,
    settings: SEED_SETTINGS,
    prices: SEED_PRICE_ITEMS,
    feeWaiver: SEED_FEE_WAIVER,
    dojos: SEED_DOJOS,
    divisions: SEED_DIVISIONS,
  },
  config
);

const problems = configProblems(seed, config);
if (problems.length) {
  console.error(`\n${problems.length} problem(s) with the tournament this would seed:\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error("\nNothing was written.\n");
  process.exit(1);
}

initializeApp({
  credential: cert({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

const year = seed.year;
const root = db.collection("tournaments").doc(year);
const now = new Date().toISOString();

let created = 0;
let skipped = 0;

async function put(ref, data, label) {
  const snap = await ref.get();
  if (snap.exists && !FORCE) {
    skipped += 1;
    return;
  }
  await ref.set({ ...data, updatedAt: now, ...(snap.exists ? {} : { createdAt: now }) }, { merge: true });
  created += 1;
  if (label) console.log(`  ${snap.exists ? "updated" : "created"}  ${label}`);
}

console.log(`\nSeeding tournaments/${year}${FORCE ? " (force)" : ""}`);
console.log(
  existsSync(CONFIG_FILE)
    ? `  from ${CONFIG_FILE}\n`
    : `  from the sample data in src/lib/seed/ — no ${CONFIG_FILE} found\n`
);

// ── Active year ─────────────────────────────────────────────────────────────
await db
  .collection("settings")
  .doc("global")
  .set({ currentYear: year, updatedAt: now }, { merge: true });
console.log(`  settings/global.currentYear = ${year}`);

// ── Event settings and pricing ──────────────────────────────────────────────
await put(root.collection("meta").doc("settings"), seed.settings, "meta/settings");
await put(
  root.collection("meta").doc("pricing"),
  { year, currency: "USD", items: seed.prices, feeWaiver: seed.feeWaiver },
  "meta/pricing"
);

// ── Dojos ───────────────────────────────────────────────────────────────────
console.log("\nDojos");
// `sample` marks a club nobody invited.
//
// The sample roster exists so a fresh install has something to click, and it is
// invented — Bayside Kenyukai does not exist. Without a flag there is no way to
// tell those apart from real clubs later, and the setup wizard would either
// leave twenty-one fictional dojos in somebody's registration form or delete a
// roster they had typed by hand. Only dojos that came from the sample set carry
// it; a config that supplies its own does not.
const dojosAreSamples = !config.dojos;

for (const d of seed.dojos) {
  await put(
    root.collection("dojos").doc(d.abbrev),
    {
      year,
      name: d.name,
      abbrev: d.abbrev,
      contacts: [],
      provisional: false,
      ...(dojosAreSamples ? { sample: true } : {}),
      ...(d.note ? { seedNote: d.note } : {}),
    },
    null
  );
}
console.log(`  ${seed.dojos.length} dojos processed`);

// ── Divisions ───────────────────────────────────────────────────────────────
console.log("\nDivisions");
for (const d of seed.divisions) {
  // Stable, readable ids: "mens-4-dan-and-above". Bracket and match ids
  // reference these, so they must not change between runs.
  const id = d.name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  await put(root.collection("divisions").doc(id), { ...d, year }, `${id}  (${d.name})`);
}

// ── Root document, so the year is visible in the console ───────────────────
/*
 * The root document, which is the events index.
 *
 * It used to exist only so the year was visible in the Firestore console. It is
 * load-bearing now: `listEvents()` reads this collection in one go to answer
 * "which event came before this one", so an event missing `year` is invisible
 * to prior placings, and one missing `startDate` can only be ordered by its
 * year — which is not enough once a year holds two events.
 */
const firstDay = [...(seed.settings.days ?? [])]
  .map((d) => d.date)
  .sort()[0];

await root.set(
  {
    year,
    // From the config, not from settings: `TournamentSettings` carries no
    // name at all — the event's name lives in `taikai.config.json` and in
    // BRAND. Omitted when there is none rather than written as undefined.
    ...(config.event?.name ? { name: config.event.name } : {}),
    ...(firstDay ? { startDate: firstDay } : {}),
    seededAt: FieldValue.serverTimestamp(),
  },
  { merge: true }
);

console.log(
  `\n${created} document(s) written, ${skipped} left alone.` +
    (skipped && !FORCE ? " Use --force to overwrite." : "")
);
