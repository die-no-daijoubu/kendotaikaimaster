/**
 * Does `year:reduce` actually take what it promises, and leave what it promises?
 *
 *   npm run smoke:year-reduce
 *
 * `npm run verify:year-reduction` checks the decisions without a database. This
 * runs the real command against a real Firestore and then reads the documents
 * back, because the gap between those two is where the mistakes live: a plan
 * that is right and a `FieldValue.delete()` that never reached the row looks
 * exactly like success from the inside.
 *
 * **It builds its own year and deletes it.** `tournaments/1999` is created here,
 * filled with invented people, reduced, asserted over, and removed in a
 * `finally` — so a failed assertion cannot leave a scratch year sitting in the
 * years list. It never reads or writes a real event.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const YEAR = "1999";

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
const root = db.collection("tournaments").doc(YEAR);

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

function person(id, overrides = {}) {
  return {
    year: YEAR,
    cartId: `${id}-cart`,
    registrantUid: `${id}-uid`,
    firstName: "Kenji",
    lastName: "Oda",
    email: "kenji.nineteen@taikai.invalid",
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
    age: { optionId: "adult", label: "18 and over" },
    dateOfBirth: "1994-03-11",
    rank: { grade: "3-dan" },
    dojoId: "scratch-dojo",
    isMinor: false,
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
      signedDate: "1999-06-01",
      signedAt: "1999-06-01T12:00:00.000Z",
      ipAddress: "203.0.113.9",
      userAgent: "Mozilla/5.0 (scratch)",
    },
    notes: "Allergic to shellfish",
    lineItems: [],
    subtotalCents: 6000,
    feeWaived: false,
    windowId: "regular",
    status: "confirmed",
    flags: [],
    createdAt: "1999-06-01T00:00:00.000Z",
    updatedAt: "1999-06-01T00:00:00.000Z",
    ...overrides,
  };
}

const run = (args) =>
  execFileSync("npm", ["run", "--silent", "year:reduce", "--", ...args], {
    encoding: "utf8",
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

try {
  const current = (await db.doc("settings/global").get()).data()?.currentYear;
  if (current === YEAR) throw new Error(`${YEAR} is the active year — refusing to use it`);

  await root.set({ scratch: true });
  await root.collection("registrations").doc("adult").set(person("adult"));
  await root.collection("registrations").doc("minor").set(
    person("minor", {
      firstName: "Yuki",
      isMinor: true,
      dateOfBirth: "2014-05-02",
      guardian: {
        firstName: "Aya",
        lastName: "Oda",
        email: "aya.nineteen@taikai.invalid",
        phone: "555-0202",
        relationship: "Parent",
      },
      waiver: {
        ...person("minor").waiver,
        signedName: "Aya Oda",
        signedByGuardian: true,
        guardianName: "Aya Oda",
      },
    })
  );
  await root.collection("registrations").doc("redacted").set(
    person("redacted", { redactedAt: "1999-12-01T00:00:00.000Z", redactedBy: "someone@taikai.invalid" })
  );

  console.log("\nrefusals");
  {
    let refused = false;
    try {
      run([YEAR, "--yes"]);
    } catch (err) {
      refused = String(err.stderr ?? "").includes("not marked complete");
    }
    check("refuses a year that is not marked complete", refused);
  }

  await root.collection("meta").doc("settings").set({ year: YEAR, phase: "complete" }, { merge: true });

  console.log("\ndry run");
  {
    const out = run([YEAR]);
    check("says it is a dry run", out.includes("Dry run"));
    check("counts the two reducible entries", /2 entries would be reduced/.test(out), out.trim().split("\n").pop());
    check("leaves the redacted entry alone", out.includes("1 already redacted"));
    check("promises to keep the waiver", out.toLowerCase().includes("waiver, complete and untouched"));

    const before = (await root.collection("registrations").doc("adult").get()).data();
    check("a dry run changed nothing", before.address.street1 === "1 Sample Street");
  }

  console.log("\napplied");
  {
    const out = run([YEAR, "--yes"]);
    check("reports what it did", out.includes("Reduced 2 registration(s)"), out.trim().split("\n").pop());

    const adult = (await root.collection("registrations").doc("adult").get()).data();
    check("the home address is gone", adult.address.street1 === "[redacted]");
    check("street2 and country are removed outright", !("street2" in adult.address) && !("country" in adult.address));
    check("the phone is gone", adult.phone === "[redacted]");
    check("the date of birth is gone", adult.dateOfBirth === undefined);
    check("gender is gone", adult.gender === undefined);
    check("free-text notes are gone", adult.notes === undefined);
    check("it recorded that it happened", typeof adult.reducedAt === "string");

    // The two rules that must never break.
    check("the name is untouched", adult.firstName === "Kenji" && adult.lastName === "Nineteen");
    check(
      "the waiver is untouched, every field",
      adult.waiver?.signedName === "Kenji Oda" &&
        adult.waiver?.ipAddress === "203.0.113.9" &&
        adult.waiver?.userAgent === "Mozilla/5.0 (scratch)" &&
        adult.waiver?.signedAt === "1999-06-01T12:00:00.000Z"
    );
    check("the email survives", adult.email === "kenji.nineteen@taikai.invalid");
    check("the money survives", adult.subtotalCents === 6000 && adult.cartId === "adult-cart");
    check("the event survives", adult.status === "confirmed" && adult.dojoId === "scratch-dojo");

    const minor = (await root.collection("registrations").doc("minor").get()).data();
    check("a guardian keeps their name", minor.guardian?.firstName === "Aya" && minor.guardian?.lastName === "Nineteen");
    check("a guardian loses their contact details", minor.guardian?.email === "[redacted]" && minor.guardian?.phone === "[redacted]");
    check("the guardian's signature is untouched", minor.waiver?.guardianName === "Aya Oda");

    const redacted = (await root.collection("registrations").doc("redacted").get()).data();
    check("a redacted entry was not touched", redacted.reducedAt === undefined);

    const audit = await root.collection("audit").where("action", "==", "year.reduced").get();
    check("it left one entry in the year's log", audit.size === 1, `${audit.size} entries`);
  }

  console.log("\nrunning it twice");
  {
    const out = run([YEAR]);
    check("a second pass finds nothing left to take", out.includes("Nothing left to take"), out.trim().split("\n").pop());
  }
} finally {
  for (const c of await root.listCollections()) {
    const snap = await c.get();
    const batch = db.batch();
    for (const d of snap.docs) batch.delete(d.ref);
    await batch.commit();
  }
  await root.delete();
  const left = await db.collection("tournaments").listDocuments();
  console.log(`\ncleaned up tournaments/${YEAR}. Years remaining: ${left.map((d) => d.id).join(", ")}`);
}

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`\nsmoke-year-reduce: ${passed} checks passed`);
