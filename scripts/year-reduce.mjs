/**
 * Shrink a finished year to the parts that still have a job.
 *
 *   npm run year:reduce -- 2026          # dry run — says exactly what it would take
 *   npm run year:reduce -- 2026 --yes
 *
 * The counterpart to `year:delete`, and deliberately far less drastic. That one
 * takes the whole tournament; this takes the home addresses, the dates of birth,
 * the phone numbers and the free-text notes, and leaves the roster, the results,
 * the money and — above all — the waivers exactly where they were.
 *
 * **Why this is a command and not a timer.** Everything it does is
 * irreversible, and an irreversible thing that runs on its own is the shape of
 * every data-loss story worth telling: nobody is watching, a date is misread,
 * and the fact that it went wrong surfaces years later when somebody needs a
 * record that is no longer there. Run deliberately, three weeks after an event,
 * a person sees the dry run, approves it, and knows it happened. That is worth
 * more than the convenience of forgetting about it.
 *
 * Three refusals, each a thing somebody could otherwise do by accident:
 *
 *   1. **Never the active year.** Its registrations are still being read,
 *      edited and mailed. Switch away first, deliberately.
 *   2. **Never a year that is not finished**, unless `--even-if-unfinished` is
 *      passed. "Finished" means `meta/settings.phase` is `complete`. A year
 *      still in progress is one whose addresses are still in use.
 *   3. **Nothing at all without `--yes`.** The dry run prints the counts.
 *
 * What it takes and what it keeps is decided in `src/lib/year-reduction.ts`, not
 * here, so `npm run verify:year-reduction` can check every rule without a
 * network and this file cannot drift from it.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

import {
  REDUCED_SUMMARY,
  RETAINED_SUMMARY,
  planRegistrationReduction,
  tallyReduction,
} from "@/lib/year-reduction";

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
  console.error("Give a year: npm run year:reduce -- 2026");
  process.exit(1);
}

const currentYear = (await db.doc("settings/global").get()).data()?.currentYear;
if (year === currentYear) {
  console.error(
    `${year} is the active year (settings/global.currentYear). Its registrations are still\n` +
      `being read, edited and mailed. Switch to another year first.`
  );
  process.exit(1);
}

const root = db.collection("tournaments").doc(year);
const snap = await root.collection("registrations").get();
if (snap.empty) {
  console.log(`tournaments/${year} holds no registrations. Nothing to do.`);
  process.exit(0);
}

const registrations = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const tally = tallyReduction(registrations);

const phase = (await root.collection("meta").doc("settings").get()).data()?.phase;
const finished = phase === "complete";

console.log(`tournaments/${year} — ${registrations.length} registration(s)`);
console.log(`Phase: ${phase ?? "unknown"}${finished ? "" : "  ← not finished"}\n`);

console.log("Would remove:");
for (const line of REDUCED_SUMMARY) console.log(`  - ${line}`);
console.log("\nWould keep:");
for (const line of RETAINED_SUMMARY) console.log(`  - ${line}`);

console.log("\nStill holding, across this year:");
console.log(`  home addresses      ${tally.holding.addresses}`);
console.log(`  phone numbers       ${tally.holding.phones}`);
console.log(`  dates of birth      ${tally.holding.datesOfBirth}`);
console.log(`  guardian contacts   ${tally.holding.guardians}`);
console.log(`  free-text notes     ${tally.holding.notes}`);

console.log(`\n${tally.reducible} entr${tally.reducible === 1 ? "y" : "ies"} would be reduced.`);
if (tally.alreadyReduced) console.log(`${tally.alreadyReduced} already reduced by an earlier run.`);
if (tally.alreadyRedacted) {
  console.log(`${tally.alreadyRedacted} already redacted at that person's request — left alone.`);
}

if (!finished && !args.includes("--even-if-unfinished")) {
  console.error(
    `\n${year} is not marked complete (phase: ${phase ?? "unknown"}). A year still in progress\n` +
      `is one whose addresses are still being used. Close it out on /admin/settings first,\n` +
      `or add --even-if-unfinished if you are certain.`
  );
  process.exit(1);
}

if (!tally.reducible) {
  console.log("\nNothing left to take.");
  process.exit(0);
}

if (!args.includes("--yes")) {
  console.log("\nDry run. Add --yes to apply it. This cannot be undone.");
  process.exit(0);
}

const now = new Date().toISOString();
let batch = db.batch();
let pending = 0;
let written = 0;

for (const registration of registrations) {
  const plan = planRegistrationReduction(registration, now);
  if (plan.empty) continue;

  batch.update(root.collection("registrations").doc(registration.id), {
    ...plan.set,
    ...Object.fromEntries(plan.clear.map((path) => [path, FieldValue.delete()])),
  });
  written += 1;
  pending += 1;

  if (pending >= 400) {
    await batch.commit();
    batch = db.batch();
    pending = 0;
  }
}
if (pending) await batch.commit();

/*
 * One entry in the year's own log, so that a blank address a year from now has
 * an explanation sitting next to it. Written here rather than through
 * `lib/audit.ts` because that module is `server-only` and this is a script —
 * the shape is the same and `actorKind: "system"` is what the log already uses
 * for something no person clicked.
 */
await root.collection("audit").add({
  actor: "year:reduce",
  actorKind: "system",
  action: "year.reduced",
  target: `tournaments/${year}`,
  note:
    `Closed-year reduction: ${written} registration(s). Removed home addresses, ` +
    `phone numbers, dates of birth, gender, guardian contact details and notes. ` +
    `Waivers, names, email addresses, results and payment records untouched.`,
  createdAt: now,
});

console.log(`\nReduced ${written} registration(s) in ${year}.`);
console.log("Waivers, names, results and payment records were not touched.");
process.exit(0);
