/**
 * Add a guest sensei who referees and does not compete.
 *
 *   npm run add:shinpan -- 2026            # dry run
 *   npm run add:shinpan -- 2026 --write
 *
 * The shinpan list is **derived from the registrations** — that is the whole
 * design, so that a rank corrected once is corrected everywhere and nobody
 * exists twice. A visiting sensei who referees and enters nothing therefore
 * still needs a registration, marked `participation: "shinpan-only"`, which
 * `derivesShinpan` admits whatever the rank bar says.
 *
 * What that registration deliberately does **not** carry:
 *
 *   - **No waiver.** A waiver is a signature and this person has not given one.
 *     The field is written as an explicit record of its own absence rather than
 *     as a fabricated consent — `signedName: ""`, and a snapshot saying where
 *     the entry came from. Nothing about refereeing is gated on it.
 *   - **No meals and no money.** A `$0` cart, no line items, `feeWaived: true`.
 *     If they eat, an organizer adds it at the desk, which prices it properly.
 *   - **No division.** They are not competing, which is the point.
 *
 * `registrantUid` is `organizer:<email>`, matching the door convention: the
 * entry belongs to nobody who could sign in and claim it.
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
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

const args = process.argv.slice(2);
const write = args.includes("--write");
const year = args.find((a) => /^\d{4}$/.test(a));
if (!year) {
  console.error("Usage: npm run add:shinpan -- <year> [--write]");
  process.exit(1);
}

const ORGANIZER = "organiser@example.org";

/** The guests, and the court each was asked to take. */
const GUESTS = [
  { firstName: "Kenzo", lastName: "Ōta", grade: "8-dan", title: "Kyoshi", court: "A" },
  { firstName: "Noboru", lastName: "Kataoka", grade: "7-dan", title: "Kyoshi", court: "B" },
];

const root = db.collection("tournaments").doc(year);
const now = new Date().toISOString();

const existing = (await root.collection("registrations").get()).docs.map((d) => ({
  id: d.id,
  ...d.data(),
}));

const planned = [];
for (const guest of GUESTS) {
  const key = `${guest.firstName} ${guest.lastName}`.toLowerCase();
  const already = existing.find(
    (r) => `${r.firstName} ${r.lastName}`.toLowerCase() === key
  );
  if (already) {
    console.log(`${guest.firstName} ${guest.lastName}: already registered as ${already.id} — skipped`);
    continue;
  }
  const hash = createHash("sha1").update(`guest-shinpan:${key}`).digest("hex").slice(0, 16);
  planned.push({ ...guest, id: `i${year}-${hash}`, cartId: `i${year}-cart-guest-${hash.slice(0, 12)}` });
}

for (const p of planned) {
  console.log(
    `${p.firstName} ${p.lastName} — ${p.title} ${p.grade.replace("-dan", " Dan")}, court ${p.court}, id ${p.id}`
  );
}
if (!planned.length) {
  console.log("Nothing to add.");
  process.exit(0);
}
if (!write) {
  console.log("\nDry run. Add --write.");
  process.exit(0);
}

const batch = db.batch();
for (const p of planned) {
  batch.set(root.collection("carts").doc(p.cartId), {
    year,
    registrantUid: `organizer:${ORGANIZER}`,
    registrationIds: [p.id],
    totalCents: 0,
    status: "paid",
    payment: {
      provider: "manual",
      amountCents: 0,
      currency: "USD",
      capturedAt: now,
      recordedBy: `organizer:${ORGANIZER}`,
      refunds: [],
    },
    createdAt: now,
    updatedAt: now,
  });

  batch.set(root.collection("registrations").doc(p.id), {
    year,
    cartId: p.cartId,
    registrantUid: `organizer:${ORGANIZER}`,
    firstName: p.firstName,
    lastName: p.lastName,
    email: "",
    phone: "",
    address: { line1: "", city: "", state: "", postalCode: "", country: "US" },
    age: { optionId: "55", label: "55", minYears: 55, maxYears: 55 },
    rank: { grade: p.grade, title: p.title },
    dojoId: "",
    isMinor: false,
    dayIds: ["sun"],
    meals: [],
    teamPreference: "none",
    participation: "shinpan-only",
    waiver: {
      version: "none",
      textSnapshot:
        "Added by an organizer as a guest shinpan. No waiver was taken: this person referees and does not compete.",
      consentToElectronicRecords: false,
      intentToSign: false,
      signedName: "",
      signedByGuardian: false,
      signedDate: now.slice(0, 10),
      signedAt: now,
      ipAddress: "",
      userAgent: "scripts/add-guest-shinpan.mjs",
    },
    lineItems: [],
    subtotalCents: 0,
    feeWaived: true,
    windowId: "day-of",
    status: "confirmed",
    flags: [],
    createdAt: now,
    updatedAt: now,
    confirmedAt: now,
  });

  // The court they were asked to take. The shinpan document is the assignment
  // and nothing else — name and rank are read from the registration above.
  batch.set(
    root.collection("shinpan").doc(p.id),
    { court: p.court, role: "shinpan", order: 0 },
    { merge: true }
  );

  batch.set(root.collection("audit").doc(), {
    actor: `scripts/add-guest-shinpan.mjs (${ORGANIZER})`,
    actorKind: "system",
    action: "registration.created",
    target: `registrations/${p.id}`,
    note: `${p.firstName} ${p.lastName}, ${p.title} ${p.grade.replace("-dan", " Dan")} — guest shinpan on court ${p.court}, not competing, no waiver taken`,
    createdAt: now,
  });
}

await batch.commit();
console.log(`\nAdded ${planned.length} guest shinpan.`);
process.exit(0);
