/**
 * Save a dojo's `contacts` array before touching it, and put it back after.
 *
 *   npm run dojo:contacts                    # list every dojo and its contacts
 *   npm run dojo:contacts -- save AKC        # write AKC's contacts to a file
 *   npm run dojo:contacts -- restore <file>  # put them back, and print what is there
 *
 * `CLAUDE.md`'s rule, made runnable: *"driving the portal against a real dojo
 * means adding a throwaway address to a real `contacts` array. Save the
 * original array to a file first, put it back afterwards, and **print what the
 * document holds at the end** — a confirmation left behind by a test account
 * tells an organizer a club signed off a roster it has never seen."*
 *
 * The printing is not decoration. The failure this guards against is a restore
 * that silently did nothing.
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

const year = (await db.doc("settings/global").get()).data()?.currentYear;
const dojos = db.collection(`tournaments/${year}/dojos`);
const [mode, arg] = process.argv.slice(2);

const show = (id, data) => {
  console.log(`\n${id} — ${data.name}`);
  console.log(`  rosterConfirmedAt ${data.rosterConfirmedAt ?? "never"}`);
  console.log(`  rosterConfirmedBy ${data.rosterConfirmedBy ?? "—"}`);
  const contacts = data.contacts ?? [];
  if (!contacts.length) console.log("  contacts: (none)");
  for (const c of contacts) {
    console.log(`  contact: ${c.name ?? "(no name)"} <${c.email ?? "no address"}> ${c.phone ?? ""}`);
  }
};

if (mode === "save") {
  const snap = await dojos.doc(arg).get();
  if (!snap.exists) {
    console.error(`No dojo ${arg}.`);
    process.exit(1);
  }
  const data = snap.data();
  const file = `dojo-contacts-${arg}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(
    file,
    JSON.stringify({ year, dojoId: arg, savedAt: new Date().toISOString(), data }, null, 2)
  );
  show(arg, data);
  console.log(`\nSaved to ${file}`);
  console.log(`Restore with: npm run dojo:contacts -- restore ${file}`);
  process.exit(0);
}

if (mode === "restore") {
  const saved = JSON.parse(readFileSync(arg, "utf8"));
  const ref = dojos.doc(saved.dojoId);

  // The whole document, not just `contacts` — the walk also confirms a roster,
  // which writes `rosterConfirmedAt` and `rosterConfirmedBy`, and leaving those
  // behind is precisely the lie `CLAUDE.md` warns about.
  await ref.set(saved.data);
  const after = (await ref.get()).data();
  console.log(`Restored ${saved.dojoId} from ${arg}. It now holds:`);
  show(saved.dojoId, after);

  const same =
    JSON.stringify(after.contacts ?? []) === JSON.stringify(saved.data.contacts ?? []) &&
    (after.rosterConfirmedAt ?? null) === (saved.data.rosterConfirmedAt ?? null) &&
    (after.rosterConfirmedBy ?? null) === (saved.data.rosterConfirmedBy ?? null);
  console.log(same ? "\nMatches the saved copy." : "\nDOES NOT match the saved copy — look at it.");
  process.exit(same ? 0 : 1);
}

// Default: list, so a dojo can be chosen on evidence rather than at random.
const snap = await dojos.get();
const regs = await db.collection(`tournaments/${year}/registrations`).get();
const counts = {};
for (const d of regs.docs) {
  const id = d.data().dojoId;
  counts[id] = (counts[id] ?? 0) + 1;
}

const rows = snap.docs
  .map((d) => ({ id: d.id, data: d.data(), n: counts[d.id] ?? 0 }))
  .sort((a, b) => b.n - a.n);

console.log(`${rows.length} dojos in ${year}\n`);
console.log("  id    entrants  contacts  confirmed  name");
for (const r of rows) {
  console.log(
    `  ${r.id.padEnd(6)} ${String(r.n).padStart(6)}   ${String((r.data.contacts ?? []).length).padStart(6)}   ${
      r.data.rosterConfirmedAt ? "yes" : "no "
    }        ${r.data.name}`
  );
}
process.exit(0);
