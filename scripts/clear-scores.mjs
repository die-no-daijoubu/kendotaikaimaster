/**
 * Take a rehearsal's scores back off a year, leaving the draw intact.
 *
 *   npm run clear:scores -- 2026            # dry run, writes nothing
 *   npm run clear:scores -- 2026 --write
 *
 * **Dry run by default**, because this is not reversible: the marks a court
 * table entered are not kept anywhere else, and the audit log records that a
 * match was scored rather than what the sheet said.
 *
 * ## What it takes off
 *
 * Everything a *day* writes onto a match that was already drawn — the score and
 * its bouts, the state and its timestamps, an organizer's override or forfeit,
 * a stale editing lock, and a team's lineup. The match goes back to `upcoming`
 * with both names on it, exactly as `drawDivision` left it.
 *
 * It also removes what a rehearsal *added*: tiebreak matches, which are created
 * on the day and are no part of any printed draw, and the shunin's stated
 * orders on a bracket's groups.
 *
 * ## What it never touches, and why
 *
 * - **The draws.** Entrants, seeds, groups, match order, courts, sequence.
 *   The sample's ten adult draws are transcribed rather than generated, so
 *   reproducible by any rule (`scripts/data/printed-sample.mjs`); a script that
 *   cleared scores by regenerating would silently discard them.
 * - **`meta/archive`.** The archived results, imported from the results
 *   spreadsheet. They are history, not rehearsal.
 * - **`audit`.** Append-only by design and the only record of who did what
 *   during the rehearsal. A clean slate that erases its own explanation is
 *   worse than a dirty one.
 * - **Registrations, carts, teams, dojos, check-ins, mail.** None of them are
 *   scores.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";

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
    privateKey: env.FIREBASE_PRIVATE_KEY.split(String.fromCharCode(92) + "n").join(
      String.fromCharCode(10)
    ),
  }),
});
const db = getFirestore();

const write = process.argv.includes("--write");
const year = process.argv.find((a) => /^\d{4}$/.test(a));
if (!year) {
  console.error("Which year? e.g. npm run clear:scores -- 2025");
  process.exit(1);
}
const root = db.collection("tournaments").doc(year);
if (!(await root.get()).exists) {
  console.error(`tournaments/${year} does not exist.`);
  process.exit(1);
}

console.log(`${write ? "CLEARING" : "DRY RUN"} — tournaments/${year}\n`);

/** Every field a day writes onto a drawn match. */
const DAY_FIELDS = [
  "score",
  "override",
  "forfeit",
  "organizerScored",
  "editing",
  "startedAt",
  "completedAt",
  "rosters",
  "movedFrom",
];

const matches = (await root.collection("matches").get()).docs;
const toReset = [];
const toDelete = [];

for (const doc of matches) {
  const m = doc.data();
  if (m.stage === "tiebreak") {
    toDelete.push({ ref: doc.ref, id: doc.id, why: "created on the day, not part of the draw" });
    continue;
  }
  const carried = DAY_FIELDS.filter((f) => m[f] !== undefined);
  if (!carried.length && m.state === "upcoming") continue;
  toReset.push({
    ref: doc.ref,
    id: doc.id,
    divisionId: m.divisionId,
    state: m.state,
    carried,
    ...(m.movedFrom ? { movedFrom: m.movedFrom } : {}),
  });
}

console.log(`matches: ${matches.length}`);
console.log(`  to reset  ${toReset.length}`);
console.log(`  to delete ${toDelete.length}  (tiebreak matches)`);

const byDivision = new Map();
for (const r of toReset) byDivision.set(r.divisionId, (byDivision.get(r.divisionId) ?? 0) + 1);
if (byDivision.size) {
  console.log("\nreset, by division:");
  for (const [id, n] of [...byDivision].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${id.padEnd(28)} ${n}`);
  }
}
for (const r of toReset.filter((x) => x.movedFrom)) {
  console.log(`move back ${r.id} — to court ${r.movedFrom.court}, where it was drawn`);
}
for (const d of toDelete) console.log(`\ndelete ${d.id} — ${d.why}`);

// Stated orders live on the bracket's groups.
const brackets = (await root.collection("brackets").get()).docs;
const bracketWrites = [];
for (const doc of brackets) {
  const b = doc.data();
  if (!(b.groups ?? []).some((g) => g.statedOrders?.length)) continue;
  bracketWrites.push({
    ref: doc.ref,
    id: doc.id,
    // Rebuilt without the key rather than set to `undefined`: Firestore
    // rejects that, and a stored `null` would be a third state to read for.
    groups: b.groups.map((g) => {
      const kept = { ...g };
      delete kept.statedOrders;
      return kept;
    }),
    count: b.groups.reduce((n, g) => n + (g.statedOrders?.length ?? 0), 0),
  });
}
console.log(`\nbrackets carrying a stated order: ${bracketWrites.length}`);
for (const b of bracketWrites) console.log(`  ${b.id} — ${b.count} order(s)`);

console.log("\nnot touched: draws, entrants, meta/archive, audit, registrations, carts, teams");

if (!write) {
  console.log("\nDry run. Nothing was written. Add --write to do it.");
  process.exit(0);
}

const now = new Date().toISOString();
let batch = db.batch();
let queued = 0;
const commit = async () => {
  if (!queued) return;
  await batch.commit();
  batch = db.batch();
  queued = 0;
};

for (const r of toReset) {
  const patch = { state: "upcoming", updatedAt: now };
  for (const f of DAY_FIELDS) patch[f] = FieldValue.delete();
  /**
   * **A moved match goes back to the court it was drawn on.**
   *
   * `movedFrom` is half of a pair: the other half is `court`, which the move
   * overwrote. Dropping the record and keeping the destination would leave a
   * match sitting on a court its division does not have, with nothing left to
   * say why — which `/admin/brackets` reports as a mismatch and the schedule
   * screen lists as "not projected". No archived match carries one today; the guard
   * is here because next year's rehearsal is where it would bite.
   */
  if (r.movedFrom?.court) patch.court = r.movedFrom.court;
  batch.set(r.ref, patch, { merge: true });
  queued += 1;
  if (queued >= 400) await commit();
}
for (const d of toDelete) {
  batch.delete(d.ref);
  queued += 1;
  if (queued >= 400) await commit();
}
for (const b of bracketWrites) {
  batch.set(b.ref, { groups: b.groups }, { merge: true });
  queued += 1;
  if (queued >= 400) await commit();
}
await commit();

// Read it back rather than trusting the writes.
const after = (await root.collection("matches").get()).docs;
const dirty = after.filter((doc) => {
  const m = doc.data();
  return m.stage === "tiebreak" || m.state !== "upcoming" || DAY_FIELDS.some((f) => m[f] !== undefined);
});
const ordersLeft = (await root.collection("brackets").get()).docs.reduce(
  (n, doc) => n + (doc.data().groups ?? []).reduce((k, g) => k + (g.statedOrders?.length ?? 0), 0),
  0
);

console.log(`\ndone. matches now: ${after.length}`);
console.log(`  still carrying a mark: ${dirty.length}`);
console.log(`  stated orders left:    ${ordersLeft}`);
console.log(
  `  meta/archive still there: ${(await root.collection("meta").doc("archive").get()).exists}`
);
