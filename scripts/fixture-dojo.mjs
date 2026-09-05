/**
 * A throwaway dojo, a roster to look at, and a session cookie for it.
 *
 *   node scripts/fixture-dojo.mjs up      # create, print the cookie
 *   node scripts/fixture-dojo.mjs down    # delete everything it made
 *
 * For *looking at* the roster portal in a browser during a build. The portal
 * needs a real dojo session and there is no emulator, so the only honest way to
 * see the screen is to own a dojo — and `CLAUDE.md`'s rule is absolute:
 * **a script may create and destroy its own records, never borrow a real one.**
 * `smoke:dojo` learned that the expensive way when it took the first two dojos
 * in the collection and overwrote their tokens against production.
 *
 * So everything here is prefixed `ZZV` / `zzv-`, and `down` deletes all of it.
 * Run `down` before you walk away. Nothing else in the app refers to these
 * documents, so deletion is a delete rather than a restore.
 *
 * Not part of `npm run smoke`. This asserts nothing — it is scaffolding for a
 * pair of eyes.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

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

const year =
  (await db.collection("settings").doc("global").get()).data()?.currentYear ??
  env.NEXT_PUBLIC_TOURNAMENT_YEAR ??
  "2026";
const root = db.collection("tournaments").doc(year);

const DOJO = "ZZV";
const REP = { uid: "zzv-view-rep", email: "zzv-rep@taikai.invalid", name: "View Rep" };
const mode = process.argv[2];

/**
 * Enough people, and varied enough, to see what the organizer saw.
 *
 * Deliberately awkward: surnames that sort differently from given names (the
 * whole point of the change), a macron, ranks spanning kyu to hachidan, one
 * with no rank at all, somebody in a team division and somebody in neither, an
 * unpaid entry and a minor. A fixture of five identical adults proves nothing.
 */
const PEOPLE = [
  // Seven adults on their own teams: the organizer's worked case, and the one
  // number that has exactly one answer (2 teams — 4+3, never 5+2).
  ["Yuki", "Watanabe", "5-dan", null, ["sat", "sun"], "mens-4-dan-and-above", "teams", "own-dojo"],
  ["Sho", "Ota", "3-dan", null, ["sun"], "mens-3-dan", "teams", "own-dojo"],
  ["Taro", "Suzuki", "6-dan", "Renshi", ["sun"], "mens-senior", "teams", "own-dojo"],
  ["Ken", "Inoue", "2-dan", null, ["sun"], "mens-1-2-dan", "teams", "own-dojo"],
  ["Jun", "Sato", "4-dan", null, ["sun"], "mens-4-dan-and-above", "teams", "own-dojo"],
  ["Dai", "Mori", "1-dan", null, ["sun"], "mens-1-2-dan", "teams", "own-dojo"],
  ["Rui", "Merrick", "3-dan", null, ["sun"], "mens-3-dan", "teams", "own-dojo"],
  // Three more, taking the adult team division to ten on dojo teams: an exact
  // multiple of the cap, which must settle at 2 without asking anything.
  ["Ito", "Sasaki", "2-dan", null, ["sun"], "mens-1-2-dan", "teams", "own-dojo"],
  ["Kazu", "Endo", "1-dan", null, ["sun"], "mens-1-2-dan", "teams", "own-dojo"],
  ["Riku", "Aoki", "3-dan", null, ["sun"], "mens-3-dan", "teams", "own-dojo"],
  // Three more in the same division on the open list: "nearly a team", which
  // must read as an offer and must never block confirming.
  ["Ken", "Fujita", "2-dan", null, ["sun"], "mens-1-2-dan", "teams", "looking-for-open-team"],
  ["Sora", "Ikeda", "1-dan", null, ["sun"], "mens-1-2-dan", "teams", "looking-for-open-team"],
  ["Nao", "Ueda", "3-dan", null, ["sun"], "mens-3-dan", "teams", "looking-for-open-team"],
  // Two youth wanting their own team, against a floor of two — the smallest
  // legal youth team, so this division must settle silently at 1.
  ["Ren", "Kobayashi", "none", null, ["sun"], "freshman-youth", "junior-youth-teams", "own-dojo"],
  ["Emi", "Tanaka", "1-kyu", null, ["sun"], "freshman-youth", "junior-youth-teams", "own-dojo"],
  // Nobody in a team division at all, to prove the panel stays quiet for them.
  ["Aya", "Abe", "2-dan", null, ["sun"], "womens-1-2-dan", null, "none"],
  ["Kenji", "Ōta", "1-kyu", null, ["fri", "sat", "sun"], "mens-kyu", null, "none"],
  // 8 Dan, so `sitsAtSenseiTable` puts their food in the other bucket.
  ["Haruka", "Nakamura", "8-dan", "Hanshi", ["fri", "sat", "sun"], null, null, "none"],
  ["Mei", "Underhill", "3-kyu", null, ["sat", "sun"], "womens-kyu", null, "none"],
  // Ended, so they are off the roster and are the whole point of the changes tab.
  ["Gone", "Withdrawn", "2-dan", null, ["sun"], "mens-1-2-dan", null, "none", "withdrawn"],
  // Started and never paid: off the roster, named in the incomplete banner.
  ["Half", "Started", "1-dan", null, ["sun"], "mens-1-2-dan", null, "none", "awaiting-payment"],
];

if (mode === "up") {
  const stamp = new Date().toISOString();

  /**
   * Real meal option ids, read rather than invented.
   *
   * The first version of this file made up `chicken` and `veg`. One happened to
   * exist and one did not, so a quarter of the fixture ordered a meal option
   * nothing recognised and silently vanished from the handout list — which read
   * as a bug in the screen rather than in the fixture. Take what the year
   * actually sells.
   */
  // `meta/pricing`, which is where `getPricing` reads it. Guessing `config/`
  // cost a round trip and printed "no meal items" over a price list that has
  // them — read the path the app reads.
  const pricing = (await root.collection("meta").doc("pricing").get()).data();
  const meals = (pricing?.items ?? []).filter((i) => i.kind === "meal");
  console.log(
    `meal items: ${meals.map((i) => `${i.id}[${(i.options ?? []).length}]`).join(", ") || "none"}`
  );
  // Any meal item with a choice on it. Naming the day was an assumption about
  // the price list rather than a fact about it.
  const lunch = meals.find((i) => (i.options ?? []).length > 1);
  const OPTIONS = (lunch?.options ?? []).map((o) => o.id);
  if (!OPTIONS.length) {
    console.error("No Sunday meal item with options in this year's pricing — cannot build meals.");
    process.exit(1);
  }
  console.log(`meal item ${lunch.id}, options: ${OPTIONS.join(", ")}`);

  await root.collection("dojos").doc(DOJO).set({
    year,
    name: "View-only fixture dojo",
    abbrev: DOJO,
    contacts: [{ name: REP.name, email: REP.email, primary: true }],
    provisional: false,
    createdAt: stamp,
    updatedAt: stamp,
  });

  let n = 0;
  for (const [firstName, lastName, grade, title, dayIds, individual, team, pref, status] of PEOPLE) {
    n += 1;
    const minor = individual === "freshman-youth";
    await root
      .collection("registrations")
      .doc(`zzv-${n}`)
      .set({
        year,
        dojoId: DOJO,
        cartId: `zzv-cart-${n}`,
        registrantUid: REP.uid,
        firstName,
        lastName,
        email: `zzv-${n}@taikai.invalid`,
        phone: "",
        rank: { grade, ...(title ? { title } : {}) },
        age: { label: minor ? "Under 18" : "Adult" },
        isMinor: minor,
        dayIds,
        ...(individual ? { individualDivisionId: individual } : {}),
        ...(team ? { teamDivisionId: team } : {}),
        teamPreference: team ? pref : "none",
        // One unpaid, so the "Not yet paid" note has something to say. Every
        // other status is `confirmed`.
        status: status ?? "confirmed",
        ...(status === "withdrawn"
          ? { withdrawal: { at: "2026-08-22T12:00:00.000Z", kind: "withdrawn" } }
          : {}),
        // Two lunches with options, so the handout list and its search have
        // something real to group. The sensei's is the one that must appear in
        // the other bucket.
        meals: dayIds.includes("sun")
          ? [
              {
                priceItemId: lunch.id,
                optionId: OPTIONS[n % OPTIONS.length],
                quantity: n === 5 ? 2 : 1,
              },
            ]
          : [],
        flags: [],
        createdAt: stamp,
        updatedAt: stamp,
      });
  }

  /**
   * `emailVerified: true` is not optional and not a shortcut.
   *
   * `getDojoAccess` refuses a signed-in-but-unverified mailbox on purpose —
   * email-link sign-in sets `email_verified` and a password signup does not, so
   * without the check anybody could claim a contact's address and read their
   * club's roster. A custom token mints an unverified user, so a fixture that
   * forgets this lands on `/dojo` with no explanation of why.
   */
  await auth
    .updateUser(REP.uid, { email: REP.email, emailVerified: true, displayName: REP.name })
    .catch(() =>
      auth.createUser({
        uid: REP.uid,
        email: REP.email,
        emailVerified: true,
        displayName: REP.name,
      })
    );
  const custom = await auth.createCustomToken(REP.uid);
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    }
  );
  const tokens = await res.json();
  const cookie = await auth.createSessionCookie(tokens.idToken, { expiresIn: 60 * 60 * 1000 });

  console.log(`Created ${DOJO} with ${PEOPLE.length} people in tournaments/${year}.`);
  console.log(`\nSession cookie (1 hour):\n\n__session=${cookie}\n`);
  console.log("Set it on http://localhost:3000 and open /dojo/roster.");
  console.log("Run `node scripts/fixture-dojo.mjs down` when finished.");
  process.exit(0);
}

if (mode === "staff") {
  /**
   * A staff session, and a team match to point it at.
   *
   * The lineup editor lives on a court board, which needs a staff account and a
   * team match with two real teams on it. Same rule as everything else here:
   * the account is this script's own (`zzv-staff`) and `down` deletes it. The
   * *match* is a real one and is only read — nothing is written to it.
   */
  const matchSnap = await root.collection("matches").get();
  const teamMatch = matchSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .find((m) => m.red?.teamId && m.white?.teamId);
  if (!teamMatch) {
    console.error("No match with two teams on it — cannot exercise the lineup editor.");
    process.exit(1);
  }
  console.log(`match ${teamMatch.id}  court ${teamMatch.court}  division ${teamMatch.divisionId}`);
  console.log(`red team ${teamMatch.red.teamId}  white team ${teamMatch.white.teamId}`);

  const uid = "zzv-staff";
  const email = "zzv-staff@taikai.invalid";
  await auth
    .updateUser(uid, { email, emailVerified: true, displayName: "View Staff" })
    .catch(() => auth.createUser({ uid, email, emailVerified: true, displayName: "View Staff" }));
  // The role lives in `users/{email}`, which bootstrap reads on first sign-in.
  // `active: true` is not optional — `getSession` grants nothing to an
  // inactive staff record, and a role without it looks like a working account
  // right up until the page says "not authorized".
  await db.doc(`users/${email}`).set({
    email,
    // `staff` is who actually uses the lineup editor, but a court board only
    // renders the next three matches — reaching a team match 46 deep in a real
    // day's order means an admin and `/admin/matches`, which renders the same
    // score sheet component. The guard being exercised is still requireStaff.
    role: process.argv[3] === "admin" ? "admin" : "staff",
    name: "View Staff",
    active: true,
    createdAt: new Date().toISOString(),
  });

  const custom = await auth.createCustomToken(uid);
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    }
  );
  const tokens = await res.json();
  const cookie = await auth.createSessionCookie(tokens.idToken, { expiresIn: 60 * 60 * 1000 });
  console.log(`
__session=${cookie}`);
  console.log(`
Open /score/${teamMatch.court}`);
  process.exit(0);
}

if (mode === "save-team" || mode === "restore-team") {
  /**
   * Borrowing a real team for one screenshot, and putting it back.
   *
   * The lineup editor writes to a `teams` document, and the only team matches
   * in a live year are real ones. `CLAUDE.md`'s rule is absolute about creating
   * records rather than borrowing them — but where a browser session *must*
   * touch a real document, the same rule says what to do instead: save it first,
   * restore it afterwards, and **print what the document holds at the end**
   * rather than claiming it was restored.
   */
  const teamId = process.argv[3];
  if (!teamId) {
    console.error("usage: fixture-dojo.mjs save-team|restore-team <teamId>");
    process.exit(1);
  }
  const file = `team-backup-${teamId}.json`;
  const ref = root.collection("teams").doc(teamId);

  if (mode === "save-team") {
    const data = (await ref.get()).data();
    if (!data) {
      console.error(`No team ${teamId}.`);
      process.exit(1);
    }
    writeFileSync(file, JSON.stringify(data.members ?? [], null, 2));
    console.log(`Saved ${(data.members ?? []).length} members of "${data.name}" to ${file}.`);
    console.log(JSON.stringify(data.members ?? []));
    process.exit(0);
  }

  const members = JSON.parse(readFileSync(file, "utf8"));
  await ref.set({ members }, { merge: true });
  const after = (await ref.get()).data();
  console.log(`Restored ${members.length} members to "${after?.name}".`);
  console.log(`Document now holds: ${JSON.stringify(after?.members ?? [])}`);
  const stray = (after?.members ?? []).filter((m) => m.position).length;
  console.log(stray ? `WARNING: ${stray} still carry a position.` : "No positions remain.");
  process.exit(stray ? 1 : 0);
}

if (mode === "years") {
  for (const y of ["2024", "2025"]) {
    const r = await db.collection(`tournaments/${y}/registrations`).count().get();
    const t = await db.collection(`tournaments/${y}/teams`).count().get();
    const meta = await db.doc(`tournaments/${y}/meta/archive`).get();
    console.log(`${y}: registrations ${r.data().count}, teams ${t.data().count}, archive ${meta.exists}`);
  }
  process.exit(0);
}

if (mode === "survey") {
  // Read-only: what a real dojo's roster will actually look like in the portal.
  const regs = await root.collection("registrations").get();
  const live = regs.docs.map((d) => d.data()).filter((r) => r.status === "confirmed");
  const pref = {};
  const byDojo = new Map();
  const teamsPre = await root.collection("teams").get();
  const teamById = new Map(teamsPre.docs.map((d) => [d.id, d.data()]));
  for (const r of live) {
    pref[r.teamPreference ?? "unset"] = (pref[r.teamPreference ?? "unset"] ?? 0) + 1;
    if (r.teamDivisionId) {
      const k = `${r.dojoId}/${r.teamDivisionId}`;
      const e = byDojo.get(k) ?? { own: 0, looking: 0, none: 0, unset: 0, shared: 0 };
      const p = r.teamPreference ?? "unset";
      const t2 = r.teamId ? teamById.get(r.teamId) : null;
      const shared = Boolean(t2 && (t2.dojoIds ?? []).length > 1);
      if (shared) e.shared += 1;
      // Exactly what `getPortalView` counts: own-dojo AND not on a composite.
      else e[p === "own-dojo" ? "own" : p === "looking-for-open-team" ? "looking" : p === "none" ? "none" : "unset"] += 1;
      byDojo.set(k, e);
    }
  }
  console.log("teamPreference across confirmed:", JSON.stringify(pref));
  // Are the "own-dojo" people actually on a composite the organizers built?
  let onShared = 0, onOwn = 0, onNothing = 0;
  for (const r of live) {
    if (r.teamPreference !== "own-dojo") continue;
    const t = r.teamId ? teamById.get(r.teamId) : null;
    if (!t) onNothing += 1;
    else if ((t.dojoIds ?? []).length > 1) onShared += 1;
    else onOwn += 1;
  }
  console.log(`own-dojo people: ${onShared} on a COMPOSITE, ${onOwn} on their own team, ${onNothing} on no team`);
  console.log("dojo/division blocks that would ask or block:");
  let blocked = 0;
  for (const [k, e] of byDojo) {
    const youth = k.includes("youth");
    const cap = youth ? 3 : 5, min = youth ? 2 : 3;
    const n = e.own;
    if (n === 0) continue;
    const fewest = Math.ceil(n / cap), most = Math.floor(n / min);
    const ok = n % cap === 0 || (most >= fewest && fewest === most);
    if (!ok) { blocked += 1; console.log(`  ${k}: ${n} on dojo teams -> ${most < fewest ? "TOO FEW" : `${fewest}-${most} teams, asks`}`); }
  }
  console.log(`${byDojo.size} dojo/division blocks, ${blocked} would ask or block.`);
  process.exit(0);
}

if (mode === "drop") {
  // Withdraw one of this fixture's own people, so the Changes view and the
  // re-confirm path have something real to react to.
  const regs = await root.collection("registrations").where("dojoId", "==", DOJO).get();
  const victim = regs.docs.find((d) => d.data().status === "confirmed");
  await victim.ref.set(
    { status: "withdrawn", withdrawal: { at: new Date().toISOString(), kind: "withdrawn" } },
    { merge: true }
  );
  const v = victim.data();
  console.log(`withdrew ${v.firstName} ${v.lastName}`);
  process.exit(0);
}

if (mode === "check") {
  // What the document actually holds — for asserting that a refusal refused.
  const d = (await root.collection("dojos").doc(DOJO).get()).data();
  console.log(`rosterConfirmedAt: ${d?.rosterConfirmedAt ?? "(absent)"}`);
  console.log(`teamCounts: ${JSON.stringify(d?.teamCounts ?? null)}`);

  // Positions, so the planner's write can be checked against the document
  // rather than against the screen that wrote it.
  const teams = await root.collection("teams").where("ownerDojoId", "==", DOJO).get();
  for (const t of teams.docs) {
    const v = t.data();
    console.log(
      `team ${v.name} [${v.divisionId}] by ${v.createdBy ?? "?"}: ${JSON.stringify((v.members ?? []).map((m) => m.position ?? "-"))}`
    );
  }
  console.log(`teams owned by ${DOJO}: ${teams.size}`);
  process.exit(0);
}

if (mode === "down") {
  const regs = await root.collection("registrations").where("dojoId", "==", DOJO).get();
  for (const doc of regs.docs) await doc.ref.delete();

  /**
   * Teams too, and this was missed the first time.
   *
   * The planner's "Draw teams" creates `teams` documents owned by this fixture's
   * dojo, and the original teardown deleted only registrations and the dojo — so
   * two `ZZV` teams were left in production. Caught by `check` printing them
   * after a teardown that reported success, which is the entire reason these
   * scripts print evidence instead of claiming it.
   */
  const teams = await root.collection("teams").where("ownerDojoId", "==", DOJO).get();
  for (const doc of teams.docs) await doc.ref.delete();

  await root.collection("dojos").doc(DOJO).delete().catch(() => {});
  await auth.deleteUser(REP.uid).catch(() => {});
  await auth.deleteUser("zzv-staff").catch(() => {});
  await db.doc("users/zzv-staff@taikai.invalid").delete().catch(() => {});

  // Print what is left rather than claiming success — the same discipline the
  // smoke scripts use, because "cleaned up" is a claim and this is evidence.
  const left = await root.collection("registrations").where("dojoId", "==", DOJO).get();
  const leftTeams = await root.collection("teams").where("ownerDojoId", "==", DOJO).get();
  const dojo = await root.collection("dojos").doc(DOJO).get();
  console.log(`Deleted ${regs.size} registrations, ${teams.size} teams and the ${DOJO} dojo.`);
  console.log(
    `Remaining: ${left.size} registrations, ${leftTeams.size} teams, dojo exists = ${dojo.exists}.`
  );
  process.exit(left.size === 0 && leftTeams.size === 0 && !dojo.exists ? 0 : 1);
}

console.log("Usage: fixture-dojo.mjs up | staff | check | down");
process.exit(1);
