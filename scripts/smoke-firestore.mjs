/**
 * Prove two things at once:
 *   1. the Admin SDK can read and write Firestore
 *   2. the deployed rules refuse the same read from a browser-equivalent client
 *
 * Run after provisioning, and again after any change to firestore.rules.
 *
 *   node scripts/smoke-firestore.mjs
 *
 * Reads config from .env.local. Writes and then deletes one throwaway document.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { initializeApp as initClient } from "firebase/app";
import { getFirestore as getClientDb, doc, getDoc } from "firebase/firestore";

// Minimal .env.local reader — dotenv isn't a dependency and this is the only
// script that needs it.
const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  env[m[1]] = v;
}

// ── 1. Admin SDK ────────────────────────────────────────────────────────────

initializeApp({
  credential: cert({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore();

const ref = db.collection("_smoke").doc("probe");
await ref.set({ at: new Date().toISOString(), note: "scripts/smoke-firestore.mjs" });
const back = await ref.get();
console.log(`admin write+read   ok   (${JSON.stringify(back.data())})`);
await ref.delete();
console.log("admin delete       ok");

// ── 2. Client SDK, which must be refused ────────────────────────────────────

const client = initClient({
  apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
});

let denied = false;
try {
  await getDoc(doc(getClientDb(client), "tournaments", "2026"));
} catch (err) {
  denied = /permission|insufficient/i.test(String(err?.message ?? err));
  if (!denied) throw err;
}

console.log(
  denied
    ? "client read        DENIED  (rules are doing their job)"
    : "client read        ALLOWED — firestore.rules is not locked down!"
);

process.exit(denied ? 0 : 1);
