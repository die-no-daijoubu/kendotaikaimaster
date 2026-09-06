/**
 * A harness for exercising redaction against a running server, by hand.
 *
 *   node scripts/smoke-redaction.mjs setup      creates throwaway records, prints an admin cookie
 *   node scripts/smoke-redaction.mjs inspect    prints what those records now hold
 *   node scripts/smoke-redaction.mjs teardown   deletes everything it created
 *   node scripts/smoke-redaction.mjs check      asserts nothing was left behind
 *
 * **Deliberately not part of `npm run smoke`.** The others are one self-cleaning
 * pass that passes or fails; this one cannot be, because the thing worth testing
 * is a Server Function fired from a dialog, and there is no honest way to invoke
 * that from a script without testing a re-implementation of it instead. So the
 * split is: `npm run verify:redaction` owns every decision about what redaction
 * takes and leaves — 26 checks, no server — and this exists to set up a real
 * record, let a person press the button, and then prove in Firestore that the
 * right things moved.
 *
 * It never touches a real registration. Every id it writes is prefixed
 * `redaction-scratch`, `teardown` removes exactly those plus the audit entry the
 * redaction itself generates, and `check` is there because "I think I cleaned
 * up" is not the same as having looked.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const MODE = process.argv[2] ?? "setup";

const UID = "redaction-scratch-admin";
const EMAIL = "redaction-scratch-admin@taikai.invalid";
const REG_ID = "redaction-scratch-registration";
const CART_ID = "redaction-scratch-cart";
const SUBJECT_UID = "redaction-scratch-subject-uid";
const SUBJECT_EMAIL = "kenji.scratch@taikai.invalid";
const AUDIT_IDS = ["redaction-scratch-audit-1", "redaction-scratch-audit-2"];
const MAIL_IDS = ["redaction-scratch-mail-1"];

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
const auth = getAuth();
const db = getFirestore();

const year = (await db.collection("settings").doc("global").get()).data()?.currentYear;
if (!year) throw new Error("no settings/global.currentYear");
const root = db.collection("tournaments").doc(year);

if (MODE === "setup") {
  const now = new Date().toISOString();

  await auth.createUser({ uid: UID, email: EMAIL, emailVerified: true }).catch((e) => {
    if (e.code !== "auth/uid-already-exists") throw e;
  });
  await db.collection("users").doc(EMAIL).set({
    email: EMAIL,
    role: "admin",
    active: true,
    name: "Redaction scratch",
    createdAt: now,
  });

  // The subject's root sign-in record — the thing redaction has to reach.
  await db.collection("registrants").doc(SUBJECT_UID).set({
    uid: SUBJECT_UID,
    email: SUBJECT_EMAIL,
    name: "Kenji Oda",
    createdAt: now,
    lastSignInAt: now,
  });

  await root.collection("registrations").doc(REG_ID).set({
    year,
    cartId: CART_ID,
    registrantUid: SUBJECT_UID,
    firstName: "Kenji",
    lastName: "Oda",
    email: SUBJECT_EMAIL,
    phone: "555-0101",
    address: {
      street1: "1 Sample Street",
      street2: "Apt 4",
      city: "Springfield",
      state: "MA",
      postalCode: "02134",
      country: "US",
    },
    gender: "man",
    age: { optionId: "adult", label: "18 and over", minYears: 18 },
    dateOfBirth: "1994-03-11",
    rank: { grade: "3-dan" },
    dojoId: "redaction-scratch-dojo",
    isMinor: false,
    guardian: {
      firstName: "Aya",
      lastName: "Oda",
      email: "aya.scratch@taikai.invalid",
      phone: "555-0202",
      relationship: "Parent",
    },
    dayIds: [],
    meals: [],
    teamPreference: "none",
    waiver: {
      version: "scratch",
      textSnapshot: "scratch — not a real waiver",
      method: "electronic",
      consentToElectronicRecords: true,
      intentToSign: true,
      signedName: "Kenji Oda",
      signedByGuardian: false,
      signedDate: "2026-06-01",
      signedAt: "2026-06-01T12:00:00.000Z",
      ipAddress: "203.0.113.9",
      userAgent: "Mozilla/5.0 (scratch)",
    },
    notes: "Kenji Oda is allergic to shellfish",
    lineItems: [],
    subtotalCents: 6000,
    feeWaived: false,
    windowId: "regular",
    status: "awaiting-payment",
    flags: [
      {
        id: "redaction-scratch-flag",
        kind: "wrong-division",
        message: "Kenji Oda should be in the 4 Dan division",
        raisedBy: "rep@taikai.invalid",
        raisedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  });

  await root.collection("carts").doc(CART_ID).set({
    year,
    registrantUid: SUBJECT_UID,
    registrationIds: [REG_ID],
    totalCents: 6000,
    status: "awaiting-payment",
    createdAt: now,
    updatedAt: now,
  });

  // One entry targeting the registration — full field redaction applies.
  await root.collection("audit").doc(AUDIT_IDS[0]).set({
    actor: "organizer@taikai.invalid",
    actorKind: "staff",
    action: "registration.updated",
    target: `registrations/${REG_ID}`,
    changes: [
      { field: "Address", from: "1 Sample Street, Springfield", to: "2 Example Road, Springfield" },
      { field: "Email", from: SUBJECT_EMAIL, to: "new.scratch@taikai.invalid" },
      { field: "Name", from: "Kenji Oda", to: "Kenji Ota" },
      { field: "Individual division", from: "Mudansha", to: "Men's 3 Dan" },
    ],
    note: "Corrected at the request of Kenji Oda",
    createdAt: now,
  });

  // One entry about something else that merely mentions them in a note.
  await root.collection("audit").doc(AUDIT_IDS[1]).set({
    actor: "organizer@taikai.invalid",
    actorKind: "staff",
    action: "divisions.updated",
    target: "divisions/redaction-scratch-division",
    note: "Split after Kenji Oda asked about the age floor",
    createdAt: now,
  });

  await root.collection("mailLog").doc(MAIL_IDS[0]).set({
    to: SUBJECT_EMAIL,
    subject: "Your registration, Kenji Oda",
    flow: "registration-received",
    status: "paused",
    body: { html: "<p>held body</p>", text: "held body" },
    createdAt: now,
  });

  const custom = await auth.createCustomToken(UID);
  const exchange = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    }
  );
  const tokens = await exchange.json();
  if (!exchange.ok) throw new Error(`exchange failed: ${JSON.stringify(tokens)}`);
  const session = await auth.createSessionCookie(tokens.idToken, { expiresIn: 60 * 60 * 1000 });

  console.log(JSON.stringify({ year, registrationId: REG_ID, session }, null, 2));
} else if (MODE === "inspect") {
  const reg = (await root.collection("registrations").doc(REG_ID).get()).data();
  const registrant = (await db.collection("registrants").doc(SUBJECT_UID).get()).data();
  const audits = {};
  for (const id of AUDIT_IDS) audits[id] = (await root.collection("audit").doc(id).get()).data();
  const mail = (await root.collection("mailLog").doc(MAIL_IDS[0]).get()).data();

  console.log(
    JSON.stringify(
      {
        registration: {
          firstName: reg?.firstName,
          lastName: reg?.lastName,
          email: reg?.email,
          phone: reg?.phone,
          address: reg?.address,
          dateOfBirth: reg?.dateOfBirth,
          gender: reg?.gender,
          guardian: reg?.guardian,
          notes: reg?.notes,
          registrantUid: reg?.registrantUid,
          waiver: reg?.waiver,
          flags: reg?.flags,
          redactedAt: reg?.redactedAt,
          redactedBy: reg?.redactedBy,
          KEPT: {
            status: reg?.status,
            dojoId: reg?.dojoId,
            rank: reg?.rank,
            subtotalCents: reg?.subtotalCents,
            cartId: reg?.cartId,
          },
        },
        registrantRecord: registrant,
        audits,
        mail,
      },
      null,
      2
    )
  );
} else if (MODE === "teardown") {
  await Promise.all([
    root.collection("registrations").doc(REG_ID).delete(),
    root.collection("carts").doc(CART_ID).delete(),
    db.collection("registrants").doc(SUBJECT_UID).delete(),
    db.collection("users").doc(EMAIL).delete(),
    ...AUDIT_IDS.map((id) => root.collection("audit").doc(id).delete()),
    ...MAIL_IDS.map((id) => root.collection("mailLog").doc(id).delete()),
  ]);
  // The redaction writes its own audit entry with a generated id. Find and
  // remove it too, so the harness leaves nothing at all behind.
  const written = await root
    .collection("audit")
    .where("target", "==", `registrations/${REG_ID}`)
    .get();
  await Promise.all(written.docs.map((d) => d.ref.delete()));
  await auth.deleteUser(UID).catch(() => {});
  console.log(`torn down (${written.size} generated audit entr${written.size === 1 ? "y" : "ies"})`);
} else if (MODE === "check") {
  for (const c of ["registrations", "carts", "audit", "mailLog"]) {
    const snap = await root.collection(c).get();
    const left = snap.docs.filter(
      (d) =>
        d.id.includes("redaction-scratch") ||
        JSON.stringify(d.data()).includes("redaction-scratch") ||
        JSON.stringify(d.data()).includes("Kenji Oda")
    );
    console.log(`${c}: ${left.map((d) => d.id).join(", ") || "clean"}`);
  }
  const reg = await db.collection("registrants").doc(SUBJECT_UID).get();
  const usr = await db.collection("users").doc(EMAIL).get();
  const authUser = await auth.getUser(UID).then(() => true).catch(() => false);
  console.log(`registrants doc: ${reg.exists ? "STILL THERE" : "clean"}`);
  console.log(`users doc: ${usr.exists ? "STILL THERE" : "clean"}`);
  console.log(`auth user: ${authUser ? "STILL THERE" : "clean"}`);
} else {
  throw new Error(`unknown mode: ${MODE}`);
}
