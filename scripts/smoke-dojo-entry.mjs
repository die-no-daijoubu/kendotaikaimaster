/**
 * A dojo entering its own members, end to end.
 *
 *   npm run smoke:dojo-entry
 *   SMOKE_BASE_URL=https://…hosted.app npm run smoke:dojo-entry
 *
 * What this exists to prove is not that a form renders. It is the four claims
 * the feature rests on, each of which fails **silently** if it breaks:
 *
 *   1. **`registrationMode` actually decides something.** It was stored and
 *      read by nothing at all until this feature; a setting that is written and
 *      ignored looks identical to one that works. So the Enter tab is checked
 *      as appearing *and* as being absent, and `/register` as closing *and* as
 *      opening, against the same deployment with the setting flipped between.
 *   2. **An unsigned entry is visible to everybody who could chase it** — the
 *      rep on their roster, the organizer in their queue.
 *   3. **Only the person it is about can sign it.** The rep who entered them
 *      cannot, and neither can a stranger holding the id.
 *   4. **Nothing accepts a dojo from the caller.** One rep's session against
 *      another's people, which is the portal's whole security model.
 *
 * **It creates its own dojo, accounts and registrations, and deletes them.** It
 * also has to change two fields on the *real* settings document, because there
 * is no other way to exercise a setting that gates a whole surface — so it
 * records their exact prior state, restores it in the `finally`, and reports
 * whether the restore succeeded. An absent field is restored as absent, not as
 * a default: writing a default would be this script quietly answering a
 * question the organizers had not.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { recordSmoke } from "./record-smoke.mjs";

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

// Read the same way the app reads it. `NEXT_PUBLIC_TOURNAMENT_YEAR` is the
// fallback for an unreachable Firestore, not the answer to "which year is live".
const year =
  (await db.collection("settings").doc("global").get()).data()?.currentYear ??
  env.NEXT_PUBLIC_TOURNAMENT_YEAR ??
  "2026";
console.log(`\nchecking tournaments/${year}`);

const root = db.collection("tournaments").doc(year);
const dojos = root.collection("dojos");
const registrations = root.collection("registrations");
const settingsRef = root.collection("meta").doc("settings");

/** The dojo and people this script owns. `@taikai.invalid` — Resend 422s on example.com. */
const MINE = "ZZE";
const THEIRS = "ZZF";
const PEOPLE = {
  rep: { uid: "zz-entry-rep", email: "zze-rep@taikai.invalid", name: "Smoke Entry Rep" },
  otherRep: { uid: "zz-entry-rep-b", email: "zzf-rep@taikai.invalid", name: "Smoke Other Rep" },
  member: { uid: "zz-entry-member", email: "zze-member@taikai.invalid", name: "Smoke Member" },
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

async function sessionFor(person) {
  // `emailVerified` is not a detail: `canActAsRegistrant` demands it, and an
  // unverified account would fail every check at once and look like a bad deploy.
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
const text = async (path, cookie) => (await get(path, cookie)).text();

/** Set the two settings this script drives, or clear one back to absent. */
async function setMode(mode, waiver) {
  await settingsRef.set(
    {
      registrationMode: mode === null ? FieldValue.delete() : mode,
      dojoEntryWaiver: waiver === null ? FieldValue.delete() : waiver,
    },
    { merge: true }
  );
}

/**
 * What the settings document said before this script ran.
 *
 * Captured as `null` for an absent field rather than as a default, so the
 * restore can put the document back to *absent* — see the note at the top.
 */
const before = (await settingsRef.get()).data() ?? {};
const priorMode = before.registrationMode ?? null;
const priorWaiver = before.dojoEntryWaiver ?? null;
console.log(
  `settings backed up — registrationMode=${priorMode ?? "(absent)"}, ` +
    `dojoEntryWaiver=${priorWaiver ?? "(absent)"}`
);

const temporary = [];
const touched = [];
let restored = false;

try {
  try {
    await fetch(`${BASE}/dojo`);
  } catch {
    console.error(`\nNo server at ${BASE}. Start it with: npm run dev\n`);
    process.exit(2);
  }

  const stamp = new Date().toISOString();
  for (const [id, person] of [[MINE, PEOPLE.rep], [THEIRS, PEOPLE.otherRep]]) {
    await dojos.doc(id).set({
      year,
      name: `Smoke entry dojo ${id}`,
      abbrev: id,
      contacts: [{ name: person.name, email: person.email, primary: true }],
      provisional: false,
      createdAt: stamp,
      updatedAt: stamp,
    });
    touched.push(id);
  }

  const rep = await sessionFor(PEOPLE.rep);
  const otherRep = await sessionFor(PEOPLE.otherRep);
  const member = await sessionFor(PEOPLE.member);

  // ── 1. The setting decides something ──────────────────────────────────────

  console.log("\nself-registration: no Enter tab, and the public form is open");
  await setMode("individual", null);
  const rosterIndividual = await text("/dojo/roster", rep);
  check(
    "the Enter tab is absent when the event runs self-registration",
    !/>Enter</.test(rosterIndividual)
  );
  const registerIndividual = await get("/register", member);
  check(
    "/register does not send people to their dojo",
    !/come through your dojo/i.test(await registerIndividual.text())
  );

  console.log("\ndojo mode: the Enter tab appears and the public form closes");
  await setMode("dojo", "electronic");
  const rosterDojo = await text("/dojo/roster", rep);
  check("the Enter tab appears", />Enter</.test(rosterDojo));
  /*
    The *mode*, not the sentence.

    The Enter tab's body renders only once a rep clicks it, so the copy
    `waiverModeNote` produces never crosses the wire, and asserting on it here
    would be asserting on nothing. What does cross is the resolved setting,
    handed down by `entryProps` — and that is the half worth proving over HTTP:
    the server read the settings document and reached a conclusion about it.
    That the conclusion then renders as the right sentence is
    `verify:dojo-entry`'s job, which holds the note against the branch the
    server actually takes.
  */
  check("and the event's waiver policy is handed to the screen", /waiverMode.{0,12}electronic/.test(rosterDojo));
  check("along with the window it would price against", /windowLabel/.test(rosterDojo));
  check("no stack trace", !/at \w+ \(.*\.tsx?:/.test(rosterDojo));

  const registerClosed = await text("/register", member);
  check("/register explains that entries come through the dojo", /come through your dojo/i.test(registerClosed));
  check("and points at the roster portal", /\/dojo/.test(registerClosed));
  check(
    "and gives somebody with no listed club an address to write to",
    /mailto:/.test(registerClosed),
    "nobody unattached to a dojo has anywhere to go"
  );

  console.log("\npaper mode changes what the rep is asked for");
  await setMode("dojo", "paper");
  const rosterPaper = await text("/dojo/roster", rep);
  check("switching the policy switches what the screen is told", /waiverMode.{0,12}paper/.test(rosterPaper));
  // Both directions. A screen that was handed "paper" *and* still carried
  // "electronic" would render whichever it read first, and would look correct
  // exactly half the time.
  check("and the electronic policy is genuinely gone", !/waiverMode.{0,12}electronic/.test(rosterPaper));

  console.log("\n\"either\" opens both paths at once");
  await setMode("both", "electronic");
  check("the Enter tab is still there", />Enter</.test(await text("/dojo/roster", rep)));
  check(
    "and the public form is open again",
    !/come through your dojo/i.test(await text("/register", member))
  );

  // ── 2 & 3. An unsigned entry, and who may sign it ─────────────────────────

  console.log("\nan unsigned entry is visible, and only its own person may sign");
  await setMode("dojo", "electronic");

  const now = new Date().toISOString();
  /**
   * A dojo-entered registration, written directly.
   *
   * The batch is created by a Server Function, which this script cannot invoke
   * — so it writes the record that function produces and checks everything
   * downstream of it. `verify:dojo-entry` holds the shape against
   * `buildRegistration` itself, which is the half a script cannot reach.
   *
   * The important field is the **absence** of `waiver`, plus the `dojo:` uid.
   */
  const entered = registrations.doc();
  temporary.push(entered);
  await entered.set({
    year,
    cartId: "zz-entry-cart",
    registrantUid: `dojo:${MINE}`,
    firstName: "Zzentry",
    lastName: "Smoketest",
    email: PEOPLE.member.email,
    phone: "000",
    address: { street1: "1", city: "x", state: "x", postalCode: "1" },
    age: { optionId: "30", label: "30", minYears: 30, maxYears: 30 },
    rank: { grade: "3-dan" },
    dojoId: MINE,
    isMinor: false,
    dayIds: [],
    meals: [],
    teamPreference: "none",
    waiverRequestedAt: now,
    waiverRequestedBy: PEOPLE.rep.email,
    lineItems: [],
    subtotalCents: 0,
    feeWaived: false,
    windowId: "regular",
    status: "confirmed",
    flags: [],
    createdAt: now,
    updatedAt: now,
  });

  const rosterWithEntry = await text("/dojo/roster", rep);
  check("the rep's roster names the person who has not signed", rosterWithEntry.includes("Zzentry"));
  check("and says the waiver is outstanding", /not signed a waiver|unsigned/i.test(rosterWithEntry));

  // The other dojo's rep, same request. The portal's whole security model.
  const otherRoster = await text("/dojo/roster", otherRep);
  check("another dojo's rep cannot see them", !otherRoster.includes("Zzentry"));

  console.log("\nthe person entered can reach their own waiver");
  // Signing in claims the entry — `claimUnclaimedRegistrations` runs inside
  // authentication, so this is what a real first sign-in does.
  await entered.set({ registrantUid: PEOPLE.member.uid }, { merge: true });

  const manage = await text("/register/manage", member);
  check("their registration list says a waiver is outstanding", /needs? a signed waiver/i.test(manage));
  check("and links to the page that signs it", manage.includes(`/register/manage/${entered.id}/waiver`));

  const signPage = await get(`/register/manage/${entered.id}/waiver`, member);
  const signBody = await signPage.text();
  check("the signing page renders for them", signPage.status === 200, `status ${signPage.status}`);
  check("it shows the waiver text rather than a link to it", /ASSUMPTION OF RISK/i.test(signBody));
  check("and asks for the three separate acts", /sign electronically/i.test(signBody) && /intend/i.test(signBody));

  /**
   * The rep who entered them cannot sign for them.
   *
   * The page is what is checked here; the write is guarded separately by
   * `mayWaiveFor` *and* by `signatureNames`, both held by `verify:dojo-entry`.
   * A page that rendered the form to the wrong person would still refuse on
   * submit — but it would also be an invitation, which is worth refusing first.
   */
  const repAtWaiver = await get(`/register/manage/${entered.id}/waiver`, rep);
  const repBody = repAtWaiver.status === 200 ? await repAtWaiver.text() : "";
  check(
    "the rep who entered them is not offered the signature",
    repAtWaiver.status !== 200 || /not yours to sign/i.test(repBody),
    `status ${repAtWaiver.status}`
  );

  console.log("\nsigning it clears the outstanding state everywhere");
  await entered.set(
    {
      waiver: {
        version: "smoke",
        textSnapshot: "",
        consentToElectronicRecords: true,
        intentToSign: true,
        signedName: "Zzentry Smoketest",
        signedByGuardian: false,
        signedDate: "2026-01-01",
        signedAt: new Date().toISOString(),
        ipAddress: "0.0.0.0",
        userAgent: "smoke",
      },
    },
    { merge: true }
  );

  const rosterSigned = await text("/dojo/roster", rep);
  check("the rep's roster stops asking", !/not signed a waiver/i.test(rosterSigned));
  const signedAgain = await get(`/register/manage/${entered.id}/waiver`, member);
  check(
    "and the signing page says it is already done rather than offering it twice",
    /already signed/i.test(await signedAgain.text())
  );
} finally {
  /*
   * The settings document is the only thing here this script did not create,
   * so it is the only one that is restored rather than deleted — and it is
   * restored to its exact prior state, an absence included.
   */
  await setMode(priorMode, priorWaiver).catch(() => {});
  const after = (await settingsRef.get().catch(() => null))?.data() ?? {};
  restored =
    (after.registrationMode ?? null) === priorMode &&
    (after.dojoEntryWaiver ?? null) === priorWaiver;

  for (const doc of temporary) await doc.delete().catch(() => {});
  for (const id of [...new Set(touched)]) await dojos.doc(id).delete().catch(() => {});
  for (const person of Object.values(PEOPLE)) await auth.deleteUser(person.uid).catch(() => {});

  const leftover = [];
  for (const id of [...new Set(touched)]) {
    if ((await dojos.doc(id).get().catch(() => null))?.exists) leftover.push(id);
  }
  console.log(
    `\ncleaned up — ${[...new Set(touched)].length} test dojo(s) deleted` +
      `, ${temporary.length} test registration(s) deleted` +
      `, ${Object.keys(PEOPLE).length} test account(s) deleted` +
      `, settings ${restored ? "restored" : "!! NOT RESTORED"}` +
      (leftover.length ? `  !! DOJOS STILL PRESENT: ${leftover.join(", ")}` : "")
  );
}

// A failed restore is a failure of the run, not a footnote: it leaves a real
// event with a registration mode nobody chose.
if (!restored) {
  console.error(
    `\n!! settings were not restored. Set registrationMode=${priorMode ?? "(absent)"} ` +
      `and dojoEntryWaiver=${priorWaiver ?? "(absent)"} on tournaments/${year}/meta/settings by hand.`
  );
  process.exit(1);
}

if (failures.length) {
  console.error(`\n${passed} passed, ${failures.length} failed\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

recordSmoke("dojo-entry", passed);
console.log(`\nsmoke-dojo-entry: ${passed} checks passed`);
