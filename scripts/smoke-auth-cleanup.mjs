/**
 * Does `auth:cleanup` actually protect the accounts it says it protects?
 *
 *   npm run smoke:auth-cleanup
 *
 * `npm run verify:auth-cleanup` checks the judgement on invented facts. This
 * checks the half that verify cannot see: that the script *gathers* the facts
 * correctly out of a real Firestore — that a registration in a real year really
 * does reach the classifier as `hasRegistration`, and a real organizer record
 * really does reach it as `isStaff`.
 *
 * That is the half worth testing against live infrastructure, because it is
 * where a wrong answer deletes somebody. The deletion itself is deliberately
 * **not** exercised here: doing so would mean removing a real Auth account from
 * this project, and there is no throwaway account whose deletion would prove
 * anything that the dry run does not already show.
 *
 * Self-cleaning. It creates one Auth user, one registration and one staff
 * record, and removes all three in a `finally`.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const UID = "auth-cleanup-scratch-uid";
const EMAIL = "auth-cleanup-scratch@taikai.invalid";
const STAFF_UID = "auth-cleanup-scratch-staff-uid";
const STAFF_EMAIL = "auth-cleanup-scratch-staff@taikai.invalid";
const REG_ID = "auth-cleanup-scratch-registration";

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
const auth = getAuth();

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

const run = (args = []) =>
  execFileSync("npm", ["run", "--silent", "auth:cleanup", "--", ...args], {
    encoding: "utf8",
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

const countAfter = (out, label) => {
  const m = out.match(new RegExp(`${label}\\s+(\\d+)`));
  return m ? Number(m[1]) : null;
};

try {
  const year = (await db.doc("settings/global").get()).data()?.currentYear;
  if (!year) throw new Error("no settings/global.currentYear");
  const root = db.collection("tournaments").doc(year);

  // A baseline, so every assertion below is about the delta this test creates
  // rather than about whatever this project happens to hold today.
  const before = run();
  const baseRegistered = countAfter(before, "still registered");
  const baseStaff = countAfter(before, "organizers");
  const baseOrphans = countAfter(before, "no longer needed");
  check("the dry run reports its four groups", baseRegistered !== null && baseStaff !== null);
  check("the dry run removes nothing on this project today", baseOrphans === 0, `${baseOrphans} orphan(s)`);

  for (const [uid, email] of [
    [UID, EMAIL],
    [STAFF_UID, STAFF_EMAIL],
  ]) {
    await auth.createUser({ uid, email, emailVerified: true }).catch((e) => {
      if (e.code !== "auth/uid-already-exists") throw e;
    });
  }

  console.log("\na brand-new account with no registration");
  {
    const out = run();
    check(
      "is kept, because it may be part-way through registering",
      countAfter(out, "too recent") === countAfter(before, "too recent") + 2,
      out.match(/too recent\s+\d+/)?.[0]
    );
    check("and is still not offered for removal", countAfter(out, "no longer needed") === 0);
  }

  console.log("\nan account that holds a registration");
  {
    await root.collection("registrations").doc(REG_ID).set({
      year,
      registrantUid: UID,
      firstName: "Smoke",
      lastName: "Scratch",
      email: EMAIL,
      status: "confirmed",
      createdAt: new Date().toISOString(),
    });
    const out = run();
    check(
      "is counted as still registered",
      countAfter(out, "still registered") === baseRegistered + 1,
      out.match(/still registered\s+\d+/)?.[0]
    );
  }

  console.log("\na redacted registration does not keep an account alive");
  {
    // Redaction sets `registrantUid` to "[redacted]". If the sweep treated that
    // as a uid it would keep some arbitrary account forever; if it ignored the
    // row entirely the account would correctly become an orphan.
    await root.collection("registrations").doc(REG_ID).update({ registrantUid: "[redacted]" });
    const out = run();
    check(
      "the account stops being counted as registered",
      countAfter(out, "still registered") === baseRegistered,
      out.match(/still registered\s+\d+/)?.[0]
    );
    check(
      "and is still protected by its age, not by the registration",
      countAfter(out, "no longer needed") === 0
    );
  }

  console.log("\nan organizer");
  {
    await db.collection("users").doc(STAFF_EMAIL).set({
      email: STAFF_EMAIL,
      role: "admin",
      active: true,
      name: "Auth cleanup scratch",
      createdAt: new Date().toISOString(),
    });
    const out = run();
    check(
      "is protected as staff",
      countAfter(out, "organizers") === baseStaff + 1,
      out.match(/organizers\s+\d+/)?.[0]
    );
    // The rule that outranks everything: staff is checked before age, so even
    // with the age bar dropped to nothing an organizer is not offered up.
    const aggressive = run(["--older-than", "0"]);
    const offered = aggressive.slice(aggressive.indexOf("Would remove:"));
    check("and stays protected even with the age bar at zero", !offered.includes(STAFF_EMAIL));
  }
} finally {
  await db.collection("tournaments")
    .doc((await db.doc("settings/global").get()).data()?.currentYear ?? "none")
    .collection("registrations")
    .doc(REG_ID)
    .delete()
    .catch(() => {});
  await db.collection("users").doc(STAFF_EMAIL).delete().catch(() => {});
  await db.collection("registrants").doc(UID).delete().catch(() => {});
  await auth.deleteUser(UID).catch(() => {});
  await auth.deleteUser(STAFF_UID).catch(() => {});
  console.log("\ncleaned up the scratch account, registration and staff record.");
}

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`\nsmoke-auth-cleanup: ${passed} checks passed`);
