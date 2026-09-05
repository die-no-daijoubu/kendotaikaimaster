/**
 * The dojo portal, end to end.
 *
 *   npm run smoke:dojo
 *   SMOKE_BASE_URL=https://…hosted.app npm run smoke:dojo
 *
 * What this exists to prove: **the contact list is the access control.** Since
 * a rep signs in with their own verified address and is admitted if
 * that address appears in their dojo's `contacts` — so the only thing between
 * one dojo and another's roster (home addresses, minors' guardians, who has
 * paid) is that membership is re-derived on every request and that nothing
 * downstream accepts a dojo id from the caller.
 *
 * So it checks the good path, and then the ones that matter more: a signed-in
 * stranger, one dojo's rep against another's data, an anonymous visitor, the
 * deleted token route, and — the property the old bearer link could not offer
 * at all — **removing a contact locking them out on their very next request.**
 *
 * **It creates its own dojos, users and registrations, and deletes them.** It
 * must never touch a real one: an earlier version borrowed the first two dojos
 * in the collection and overwrote their `repTokenHash`, which — run against
 * production — silently revoked two clubs' live roster links.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { recordSmoke } from "./record-smoke.mjs";
import { getAuth } from "firebase-admin/auth";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";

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
const auth = getAuth();

/**
 * The year the app is actually operating on, read the same way the app reads
 * it.
 *
 * `NEXT_PUBLIC_TOURNAMENT_YEAR` is the *fallback* for when Firestore is
 * unreachable — it is not the answer to "which year is live", and using it here
 * meant this script tested a year nobody was looking at.
 */
const year =
  (await db.collection("settings").doc("global").get()).data()?.currentYear ??
  env.NEXT_PUBLIC_TOURNAMENT_YEAR ??
  "2026";
console.log(`\nchecking tournaments/${year}`);
const dojos = db.collection("tournaments").doc(year).collection("dojos");

/**
 * The two dojos and three people this script owns. Prefixed so they are
 * obviously not real, and `@taikai.invalid` because Resend rejects
 * `@example.com` with a 422.
 */
const MINE = "ZZA";
const THEIRS = "ZZB";
const PEOPLE = {
  mine: { uid: "zz-smoke-rep-a", email: "zza-rep@taikai.invalid", name: "Smoke Rep A" },
  theirs: { uid: "zz-smoke-rep-b", email: "zzb-rep@taikai.invalid", name: "Smoke Rep B" },
  stranger: { uid: "zz-smoke-stranger", email: "zz-stranger@taikai.invalid", name: "Nobody" },
};

let passed = 0;
const failures = [];
function check(name, ok, detail = "") {
  if (ok) {
    passed += 1;
    console.log(`  ok    ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/**
 * A real session cookie for one of this script's own people.
 *
 * `emailVerified: true` on the user is not a detail — `canActAsRegistrant`
 * requires it, so an unverified account reaches nothing, and a run that forgot
 * it would fail everywhere at once and look like a broken deploy.
 */
async function sessionFor(person) {
  await auth
    .createUser({ uid: person.uid, email: person.email, emailVerified: true })
    .catch((err) => {
      if (err.code !== "auth/uid-already-exists" && err.code !== "auth/email-already-exists") throw err;
    });

  const custom = await auth.createCustomToken(person.uid);
  const exchange = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    }
  );
  const tokens = await exchange.json();
  if (!exchange.ok) throw new Error(`custom-token exchange failed: ${JSON.stringify(tokens)}`);

  return `__session=${await auth.createSessionCookie(tokens.idToken, { expiresIn: 60 * 60 * 1000 })}`;
}

const get = (path, cookie) =>
  fetch(`${BASE}${path}`, { redirect: "manual", ...(cookie ? { headers: { cookie } } : {}) });

const touched = [];
/** Registration docs this script creates. Removed in the `finally`. */
const temporaryRegistrations = [];

try {
  try {
    await fetch(`${BASE}/dojo`);
  } catch {
    console.error(`\nNo server at ${BASE}. Start it with: npm run dev\n`);
    process.exit(2);
  }

  /**
   * Two dojos of this script's own, created and deleted here.
   *
   * A smoke test may create and destroy its own records. It may not borrow
   * somebody's credentials to do it — see the note at the top.
   */
  const stamp = new Date().toISOString();
  await dojos.doc(MINE).set({
    year,
    name: `Smoke test dojo ${MINE}`,
    abbrev: MINE,
    contacts: [{ name: PEOPLE.mine.name, email: PEOPLE.mine.email, primary: true }],
    provisional: false,
    createdAt: stamp,
    updatedAt: stamp,
  });
  await dojos.doc(THEIRS).set({
    year,
    name: `Smoke test dojo ${THEIRS}`,
    abbrev: THEIRS,
    contacts: [{ name: PEOPLE.theirs.name, email: PEOPLE.theirs.email, primary: true }],
    provisional: false,
    createdAt: stamp,
    updatedAt: stamp,
  });
  touched.push(MINE, THEIRS);

  const mine = await sessionFor(PEOPLE.mine);
  const theirs = await sessionFor(PEOPLE.theirs);
  const stranger = await sessionFor(PEOPLE.stranger);

  console.log("\na contact reaches their own roster");
  const landing = await get("/dojo", mine);
  check(
    "/dojo sends a signed-in contact straight to the roster",
    landing.status >= 300 && landing.status < 400 && (landing.headers.get("location") ?? "").includes("/dojo/roster"),
    `status ${landing.status}, location ${landing.headers.get("location")}`
  );

  const rosterRes = await get("/dojo/roster", mine);
  const roster = await rosterRes.text();
  check("the roster renders", rosterRes.status === 200, `status ${rosterRes.status}`);
  check("and it is this dojo's roster", roster.includes(`Smoke test dojo ${MINE}`));
  check("it does not name another dojo", !roster.includes(`Smoke test dojo ${THEIRS}`));
  check("it says who is signed in", roster.includes(PEOPLE.mine.name));
  check("no stack trace", !/at \w+ \(.*\.tsx?:/.test(roster));

  // A roster that renders with nobody on it proves very little. Put one real
  // entrant in each dojo, confirm the rep sees theirs and not the other's.
  console.log("\nthe roster shows this dojo's people and no others");
  const registrations = db.collection("tournaments").doc(year).collection("registrations");
  const mineDoc = registrations.doc();
  const theirsDoc = registrations.doc();
  temporaryRegistrations.push(mineDoc, theirsDoc);

  const skeleton = (dojoId, firstName) => ({
    year,
    cartId: "smoke-cart",
    registrantUid: "smoke",
    firstName,
    lastName: "Smoketest",
    email: "smoke@taikai.invalid",
    phone: "000",
    address: { street1: "1", city: "x", state: "x", postalCode: "1" },
    age: { optionId: "30", label: "30", minYears: 30, maxYears: 30 },
    rank: { grade: "3-dan" },
    dojoId,
    isMinor: false,
    dayIds: [],
    meals: [],
    teamPreference: "none",
    waiver: {
      version: "smoke",
      textSnapshot: "",
      consentToElectronicRecords: true,
      intentToSign: true,
      signedName: "x",
      signedByGuardian: false,
      signedDate: "2026-01-01",
      signedAt: new Date().toISOString(),
      ipAddress: "0.0.0.0",
      userAgent: "smoke",
    },
    lineItems: [],
    subtotalCents: 0,
    feeWaived: false,
    windowId: "regular",
    status: "confirmed",
    flags: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  await mineDoc.set(skeleton(MINE, "Ourperson"));
  await theirsDoc.set(skeleton(THEIRS, "Theirperson"));

  const withPeople = await (await get("/dojo/roster", mine)).text();
  check("our own entrant is listed", withPeople.includes("Ourperson"));
  check("the other dojo's entrant is not", !withPeople.includes("Theirperson"));

  // The same request, from the other dojo's rep. One session, two answers —
  // which is the assertion that nothing accepts a dojo id from the caller.
  const otherSide = await (await get("/dojo/roster", theirs)).text();
  check("the other rep sees their own dojo", otherSide.includes("Theirperson"));
  check("and not ours", !otherSide.includes("Ourperson"));

  console.log("\nanybody else is refused");
  const anon = await get("/dojo/roster");
  check(
    "the roster refuses an anonymous visitor",
    anon.status >= 300 && anon.status < 400 && (anon.headers.get("location") ?? "").includes("/dojo"),
    `status ${anon.status}`
  );

  const outsider = await get("/dojo/roster", stranger);
  check(
    "a signed-in stranger is refused",
    outsider.status >= 300 && outsider.status < 400,
    `status ${outsider.status}`
  );
  const outsiderLanding = await (await get("/dojo", stranger)).text();
  check(
    "and is told plainly that their address is not a contact",
    outsiderLanding.includes(PEOPLE.stranger.email) && /not a contact/i.test(outsiderLanding)
  );

  /**
   * The old bearer route is gone, not merely unused.
   *
   * Cutting the links already issued was the organizer's decision on
   * 2026-08-11. A route left in place "for the transition" is the whole hole
   * this change closed, so its absence is worth asserting rather than assuming.
   */
  const oldRoute = await get(`/dojo/${MINE}.some-token-that-should-not-work`);
  check("the old token link is gone", oldRoute.status === 404, `status ${oldRoute.status}`);

  console.log("\nremoving a contact revokes at once");
  await dojos.doc(MINE).set({ contacts: [] }, { merge: true });
  const revoked = await get("/dojo/roster", mine);
  check(
    "the same session stops working on the next request",
    revoked.status >= 300 && revoked.status < 400,
    `status ${revoked.status}`
  );
  // Nothing was signed out and no cookie expired: membership is recomputed on
  // every request, which is the property a shared link could never have.
  await dojos.doc(MINE).set(
    { contacts: [{ name: PEOPLE.mine.name, email: PEOPLE.mine.email, primary: true }] },
    { merge: true }
  );
  const restored = await get("/dojo/roster", mine);
  check("and works again the moment they are re-listed", restored.status === 200, `status ${restored.status}`);
} finally {
  // Deleted outright, not stripped of a field: these documents are this
  // script's own and nothing else refers to them.
  for (const id of [...new Set(touched)]) {
    await dojos.doc(id).delete().catch(() => {});
  }
  for (const doc of temporaryRegistrations) {
    await doc.delete().catch(() => {});
  }
  for (const person of Object.values(PEOPLE)) {
    await auth.deleteUser(person.uid).catch(() => {});
  }

  const leftover = [];
  for (const id of [...new Set(touched)]) {
    if ((await dojos.doc(id).get().catch(() => null))?.exists) leftover.push(id);
  }
  const users = [];
  for (const person of Object.values(PEOPLE)) {
    if (await auth.getUser(person.uid).catch(() => null)) users.push(person.email);
  }
  console.log(
    `\ncleaned up — ${[...new Set(touched)].length} test dojo(s) deleted` +
      `, ${temporaryRegistrations.length} test registration(s) deleted` +
      `, ${Object.keys(PEOPLE).length} test account(s) deleted` +
      (leftover.length ? `  !! DOJOS STILL PRESENT: ${leftover.join(", ")}` : "") +
      (users.length ? `  !! ACCOUNTS STILL PRESENT: ${users.join(", ")}` : "")
  );
}

if (failures.length) {
  console.error(`\n${passed} passed, ${failures.length} failed\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

recordSmoke("dojo", passed);
console.log(`\nsmoke-dojo: ${passed} checks passed`);
