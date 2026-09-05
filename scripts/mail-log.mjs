/**
 * What the app has tried to send — and, while paused, what it would have sent.
 *
 *   npm run mail:log                 # the last 20, current year
 *   npm run mail:log -- --held       # only the ones held while paused
 *   npm run mail:log -- --body 3     # print the full text of entry 3
 *
 * The reason this exists rather than a screen: while mail is paused the log
 * holds the **body** of every held message, and the two sign-in flows are
 * delivered by email rather than announced by it. Reading a magic link out of
 * here is how `/register/manage` and `/dojo` get walked through during a test
 * pass with mail off.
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

const heldOnly = process.argv.includes("--held");
const bodyIndex = process.argv.includes("--body")
  ? Number(process.argv[process.argv.indexOf("--body") + 1])
  : null;

const year =
  process.argv.find((a) => /^\d{4}$/.test(a)) ??
  (await db.doc("settings/global").get()).data()?.currentYear;

let query = db.collection(`tournaments/${year}/mailLog`).orderBy("createdAt", "desc").limit(40);
const snap = await query.get();
const rows = snap.docs
  .map((d) => ({ id: d.id, ...d.data() }))
  .filter((r) => !heldOnly || r.status === "paused");

if (!rows.length) {
  console.log(`No mail log entries${heldOnly ? " held while paused" : ""} for ${year}.`);
  process.exit(0);
}

if (bodyIndex != null) {
  const row = rows[bodyIndex];
  if (!row) {
    console.log(`No entry ${bodyIndex}. There are ${rows.length}.`);
    process.exit(1);
  }
  console.log(`to      ${row.to}`);
  console.log(`subject ${row.subject}`);
  console.log(`flow    ${row.flow}   status ${row.status}   ${row.createdAt}`);
  console.log("");
  if (row.body?.text) console.log(row.body.text);
  else console.log("(no body stored — bodies are kept only on messages held while paused)");
  process.exit(0);
}

console.log(`mailLog for ${year}, newest first\n`);
rows.forEach((r, i) => {
  const mark = r.status === "sent" ? "sent  " : r.status === "paused" ? "HELD  " : "FAILED";
  console.log(`${String(i).padStart(3)} ${mark} ${r.createdAt.slice(0, 19)}  ${r.flow}`);
  console.log(`      to ${r.to}${r.bcc ? ` (bcc ${r.bcc})` : ""}`);
  console.log(`      ${r.subject}`);
  if (r.error) console.log(`      ${r.error}`);
  // The link is the message for the two sign-in flows, so surface it here
  // rather than making somebody ask for the body to find it.
  const link = r.body?.text?.match(/https?:\/\/\S+/)?.[0];
  if (link) console.log(`      link: ${link}`);
});
console.log(`\n${rows.length} shown. \`--body <n>\` prints one in full.`);
process.exit(0);
