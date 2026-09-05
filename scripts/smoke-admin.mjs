/**
 * Does each admin page actually render for an admin?
 *
 *   npm run smoke:admin                              # against localhost
 *   SMOKE_BASE_URL=https://…hosted.app npm run smoke:admin
 *
 * The gap this fills: `npm run verify` checks pure logic without a server, and
 * `smoke-auth` checks who is let in, but neither renders a page. An admin
 * screen that throws while server-rendering — a null settings document, a
 * division id with no division — passes both and is broken for everyone.
 *
 * Self-cleaning. The staff record it needs is deleted in a `finally`, so a
 * failed assertion cannot leave a live admin account behind in Firestore, and
 * the remaining users are printed as proof rather than assumed. The same
 * discipline applies to the scratch registration and cart created for the
 * routes with an id in their path — see "pages with an id in their path"
 * below and.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { recordSmoke } from "./record-smoke.mjs";
import { getFirestore } from "firebase-admin/firestore";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const UID = "smoke-admin-user";
const EMAIL = "smoke-admin@taikai.invalid";
/** Shared id for the throwaway official and shinpan, so cleanup is unambiguous. */
const SCRATCH_ID = "smoke-scratch";
/** A second, unrelated pair — see "pages with an id in their path" below. */
const SCRATCH_REGISTRATION_ID = "smoke-scratch-registration";
const SCRATCH_CART_ID = "smoke-scratch-cart";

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
 * Pages an admin must be able to open, and a string proving it was that page.
 *
 * Every marker is chosen to be present even when the year holds no data at all,
 * because that is the state these pages spend most of their life in and the
 * state a server-render crash is most likely to hide in. A marker that only
 * appears once somebody has registered would pass a broken page all summer.
 */
const PAGES = [
  ["/admin", "Dashboard"],
  ["/admin/registrations", "Registrations"],
  // Both take no id and so can live in this static list. The per-person desk at
  // /admin/registrations/[id] cannot — see "pages with an id in their path"
  // below, which covers it and four other routes named.
  ["/admin/registrations/new", "Register somebody at the door"],
  ["/admin/meals", "Meals"],
  // The door list. The marker is the header sentence rather than the heading,
  // because "Check-in" is also a sidebar link and would match on every page.
  ["/admin/check-in", "One door per day and per meal"],
  ["/admin/dojos", "Dojos"],
  ["/admin/teams", "Teams"],
  ["/admin/config", "Configuration"],
  ["/admin/pricing", "Prices"],
  ["/admin/divisions", "Divisions"],
  ["/admin/shinpan", "Shinpan"],
  ["/admin/schedule", "Courts across, half an hour to a row"],
  ["/admin/brackets", "Brackets"],
  ["/admin/matches", "Match Board"],
  ["/admin/results", "Results"],
  ["/admin/settings", "Settings"],
  ["/admin/info", "System"],
  ["/score", "Score a Court"],
  ["/score/A", "Court A"],
  ["/print", "Print exports"],
  ["/print/participants", "Participants"],
  ["/print/shinpan", "Shinpan"],
  ["/print/schedule", "Schedule"],
  ["/print/brackets", "drawn division"],
];

try {
  try {
    await fetch(`${BASE}/login`);
  } catch {
    console.error(`\nNo server at ${BASE}. Start it with: npm run dev\n`);
    process.exit(2);
  }

  await auth.createUser({ uid: UID, email: EMAIL, emailVerified: true }).catch((err) => {
    if (err.code !== "auth/uid-already-exists") throw err;
  });
  await db.collection("users").doc(EMAIL).set({
    email: EMAIL,
    role: "admin",
    active: true,
    name: "Smoke test",
    createdAt: new Date().toISOString(),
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
  if (!exchange.ok) throw new Error(`custom-token exchange failed: ${JSON.stringify(tokens)}`);

  const cookie = `__session=${await auth.createSessionCookie(tokens.idToken, {
    expiresIn: 60 * 60 * 1000,
  })}`;

  console.log("\nadmin pages render");
  for (const [path, marker] of PAGES) {
    const res = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    check(`${path} returns 200`, res.status === 200, `status ${res.status}`);
    check(`${path} is the right page`, html.includes(marker));
    // A Next error page still returns 200, so the status alone proves little.
    check(`${path} is not an error page`, !html.includes("Application error") && !/at \w+ \(.*\.tsx?:/.test(html));
  }

  /**
   * The controls that are easy to break and impossible to notice.
   *
   * All three replaced something that rendered perfectly well while being
   * wrong, so "the page returns 200" proves nothing about them: Configuration
   * carried a save button nobody could reach, and rank was two dropdowns that
   * would happily state a Hanshi 3 Dan.
   */
  console.log("\nthe new configuration controls are actually on the page");
  {
    const res = await fetch(`${BASE}/admin/config`, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    check("Configuration offers hotels", html.includes("Hotels"));
    check("Configuration can add a hotel", html.includes("Add hotel"));
    // "Book by" is inside the per-hotel loop, so it cannot render for a year
    // that lists no hotel, and a year may well list none. Asserting it would
    // borrow the live year's data, which is the thing every other marker here
    // is chosen to avoid.
    // "Booking link" is the per-hotel field whose label does not depend on the
    // hotel's name, so it is the honest test of whether a row rendered at all.
    if (html.includes("Booking link")) {
      check("Configuration offers a booking deadline", html.includes("Book by"));
    } else {
      console.log("  skip  no hotel in this year to carry a booking deadline");
    }
    check("Configuration still has its save button", html.includes("Save configuration"));
  }

  /**
   * Row-level controls need a row.
   *
   * The split sensei name and its rank picker only render once an official
   * exists to render them for, so an empty year proves nothing about either.
   * Removed in the `finally` below.
   */
  const year = (await db.collection("settings").doc("global").get()).data()?.currentYear;
  const scratch = db.collection("tournaments").doc(year);
  await scratch.collection("officials").doc(SCRATCH_ID).set({
    year,
    name: "Smoke Sensei",
    firstName: "Smoke",
    lastName: "Sensei",
    role: "Guest Sensei",
    detail: "Hanshi 8 Dan",
    group: "guest-sensei",
    order: 9999,
  });
  {
    const res = await fetch(`${BASE}/admin/config`, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    check("guest sensei are asked for a first name", html.includes("First name"));
    check("guest sensei rank is the picker, not a text box", html.includes("Search ranks"));
  }

  /**
   * Shinpan are derived from the registrations, not typed in.
   *
   * These three assertions are the whole design: no way to add a person here,
   * no way to edit their name or rank here, and a pointer to where those live.
   * The previous version let an organizer create a second copy of somebody who
   * was already registered, and the copies disagreed the moment one was edited.
   */
  {
    const res = await fetch(`${BASE}/admin/shinpan`, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    check(
      "Shinpan has no manual add",
      !html.includes("Add a shinpan"),
      "manual entry is back — it creates a duplicate of a registered person"
    );
    check("Shinpan points at Registrations instead", html.includes("Add on Registrations"));
    check(
      "Shinpan does not let you retype a name",
      !html.includes("First name"),
      "identity is the registration's, and editing it here forks the record"
    );
    // Moved here from Configuration in 818b4f0 — the rank bar is
    // set on this screen now, next to what each bar would yield.
    check(
      "Shinpan sets who counts as a shinpan",
      html.includes("Everyone registered at") || html.includes("No rank has been set for shinpan")
    );
  }

  /**
   * The schedule renders a projection, not just a form.
   *
   * The screen's whole value is the derived clock, and a projection that
   * silently produced nothing would leave a page that looks completely normal:
   * the editor, the courts, the save button, and no times. The check is
   * therefore for a rendered `HH:MM` next to a court, not for the heading.
   */
  console.log("\nthe schedule projects a clock");
  {
    const res = await fetch(`${BASE}/admin/schedule`, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    check(
      "Schedule offers the one estimating setting",
      html.includes("beyond its bout time"),
      "the three pace percentages are gone; this is what replaced them"
    );
    // Markers that hold whether or not a grid has been laid out. The tray and
    // the empty-column prompt are only there before one has, and asserting on
    // them meant the checks broke the moment somebody used the screen.
    check(
      "Schedule decides each division's shape and courts",
      html.includes("Shape and courts"),
      "jobs 1 and 2 — the first two decisions of the day, and they used to be three clicks deep"
    );
    check(
      "Schedule's day target is an input, not a readout",
      html.includes("The day should end by"),
      "it is what chooses between the long thresholds and the shorter set"
    );
    check(
      "Schedule adds without replacing",
      html.includes("Fill the empty courts"),
      "the three whole-day generators each threw the grid away; this only places what is missing"
    );
    check(
      "Schedule is drawn in half-hour rows",
      // React splits `One row is {CELL_MINUTES} minutes` across text nodes with
      // a comment between them, the same way it does `Court {court}` above, so
      // the whole sentence never appears in the server-rendered HTML.
      /One row is(<!-- -->)?\s*(<!-- -->)?30/.test(html),
      "courts across and half an hour down is the sheet this gets built on"
    );
    check(
      "Schedule estimates when lunch will be",
      html.includes("Lunch"),
      "job 6 — where it lands is the answer, not a time somebody typed"
    );
    // React splits `Court {court}` into two text nodes with a comment between
    // them, so the literal string never appears in the server-rendered HTML.
    check("Schedule lays out the courts", /Court(<!-- -->)?\s*(<!-- -->)?A/.test(html));
    // Moved here from Configuration in 818b4f0 — six chips, not
    // four. The floor of four is enforced by the schema; this is the half
    // that is only visible in the browser. `CourtsCard`'s labels are a plain
    // template string, not split JSX, so the literal text survives.
    check("Schedule offers six courts", html.includes("Court E") && html.includes("Court F"));
    check("Schedule projects a finishing time", /Projected finish/.test(html));
    check(
      "Schedule renders real clock times",
      /\d{2}:\d{2}/.test(html),
      "the projection produced no times at all"
    );
  }

  /**
   * The three pages staff must *not* get.
   *
   * Worth its own section rather than three lines in the table above:
   * `/admin/users` is the only screen that can lock everybody out of the app,
   * and a regression here would be invisible — the page would simply work, for
   * one role too many.
   *
   * These were the *superadmin* pages until that role was removed on
   * 2026-09-03. They are admin's now, so the line this checks has moved down a
   * rung: the account is demoted to `staff` for the refusals and put back to
   * `admin` for the renders. The account is this script's own — see `EMAIL` —
   * and it is deleted at the end, so nothing real is touched either way.
   */
  console.log("\nbut users, changelog and setup are admin only");
  {
    await db.collection("users").doc(EMAIL).set({ role: "staff" }, { merge: true });

    const res = await fetch(`${BASE}/admin/users`, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    check("/admin/users refuses staff", html.includes("Requires admin"));
    check("/admin/users does not render the editor for staff", !html.includes("Invite somebody"));

    // Same guard, same reason: the log resolves ids to people's names and
    // carries the reasons an organizer typed for cancelling somebody.
    const log = await fetch(`${BASE}/admin/changelog`, { headers: { cookie }, redirect: "manual" });
    const logHtml = await log.text();
    check("/admin/changelog refuses staff", logHtml.includes("Requires admin"));
    check(
      "/admin/changelog does not render the log for staff",
      !logHtml.includes("Every change anybody has made")
    );

    // Setup writes the whole division set and price list in one go. Staff must
    // not reach it either.
    const setup = await fetch(`${BASE}/admin/setup`, { headers: { cookie }, redirect: "manual" });
    const setupHtml = await setup.text();
    check("/admin/setup refuses staff", setupHtml.includes("Requires admin"));
    check("/admin/setup does not render the interview for staff", !setupHtml.includes("Continue"));
  }

  console.log("\nand render for an admin");
  {
    await db.collection("users").doc(EMAIL).set({ role: "admin" }, { merge: true });
    const res = await fetch(`${BASE}/admin/users`, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    check("/admin/users returns 200", res.status === 200, `status ${res.status}`);
    check("/admin/users is the right page", html.includes("Add an account"));

    const log = await fetch(`${BASE}/admin/changelog`, { headers: { cookie }, redirect: "manual" });
    const logHtml = await log.text();
    check("/admin/changelog returns 200", log.status === 200, `status ${log.status}`);
    check("/admin/changelog is the right page", logHtml.includes("Every change anybody has made"));

    const setup = await fetch(`${BASE}/admin/setup`, { headers: { cookie }, redirect: "manual" });
    const setupHtml = await setup.text();
    check("/admin/setup returns 200", setup.status === 200, `status ${setup.status}`);
    // Two acceptable pages: the interview, or the refusal once somebody has
    // entered. Asserting only the first would fail on a year with entries,
    // which is a legitimate state rather than a regression.
    check(
      "/admin/setup is the right page",
      setupHtml.includes("Set up") || setupHtml.includes("setup will not run"),
    );
    check(
      "/admin/setup is not an error page",
      !setupHtml.includes("Application error") && !/at \w+ \(.*\.tsx?:/.test(setupHtml)
    );
    check(
      "/admin/users is not an error page",
      !html.includes("Application error") && !/at \w+ \(.*\.tsx?:/.test(html)
    );
  }

  console.log("\nand refuse an anonymous caller");
  for (const [path] of [...PAGES, ["/admin/users"], ["/admin/changelog"], ["/admin/setup"]]) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    check(
      `${path} redirects to /login`,
      res.status >= 300 && res.status < 400 && (res.headers.get("location") ?? "").includes("/login"),
      `status ${res.status}`
    );
  }

  /**
   * Pages with an id in their path. — `PAGES` above is static
   * string pairs, so `/admin/registrations/[id]`, `/register/manage/[id]`,
   * `/register/checkout/[id]`, `/admin/check-in/[checkpointId]` and
   * `/door/shift/[checkpointId]` have never been rendered by this script.
   * `/score/A` passes only because a court id happens to be a constant.
   *
   * **Creates its own registration and cart, never a real one.** Same
   * discipline `smoke:dojo` learned the hard way: it once took the first two
   * dojos in the collection and overwrote their `repTokenHash`, silently
   * revoking two clubs' live roster links when run against production. No
   * existing person's data is read here at all — `SCRATCH_REGISTRATION_ID`
   * and `SCRATCH_CART_ID` are wholly new documents, deleted in the `finally`
   * below regardless of what happens above it.
   *
   * The checkpoints are not created — a checkpoint is derived from the
   * year's own days and price list (`lib/check-in.ts`), never stored, so any
   * day already in `settings.days` already has one. `dayCheckpointId` below
   * mirrors that file's `"day:" + dayId`, not a second definition of it.
   */
  console.log("\npages with an id in their path");
  {
    const root = db.collection("tournaments").doc(year);
    const now = new Date().toISOString();

    await root.collection("registrations").doc(SCRATCH_REGISTRATION_ID).set({
      year,
      cartId: SCRATCH_CART_ID,
      registrantUid: "smoke-scratch-uid",
      firstName: "Smoke",
      lastName: "Scratch",
      email: "smoke-scratch@taikai.invalid",
      phone: "000-000-0000",
      address: { street1: "1 Test Street", city: "Testville", state: "Example State", postalCode: "00000" },
      age: { optionId: "adult", label: "18 and over", minYears: 18 },
      rank: { grade: "3-dan" },
      dojoId: "smoke-scratch-dojo",
      isMinor: false,
      dayIds: [],
      meals: [],
      teamPreference: "none",
      waiver: {
        version: "smoke",
        textSnapshot: "smoke test — not a real waiver",
        consentToElectronicRecords: true,
        intentToSign: true,
        signedName: "Smoke Scratch",
        signedByGuardian: false,
      },
      lineItems: [],
      subtotalCents: 0,
      feeWaived: false,
      windowId: "regular",
      status: "awaiting-payment",
      flags: [],
      createdAt: now,
      updatedAt: now,
    });

    await root.collection("carts").doc(SCRATCH_CART_ID).set({
      year,
      registrantUid: "smoke-scratch-uid",
      registrationIds: [SCRATCH_REGISTRATION_ID],
      totalCents: 0,
      status: "awaiting-payment",
      createdAt: now,
      updatedAt: now,
    });

    {
      const res = await fetch(`${BASE}/admin/registrations/${SCRATCH_REGISTRATION_ID}`, {
        headers: { cookie },
        redirect: "manual",
      });
      const html = await res.text();
      check("/admin/registrations/[id] returns 200", res.status === 200, `status ${res.status}`);
      check("/admin/registrations/[id] is the right person", html.includes("Smoke Scratch"));
    }

    {
      const res = await fetch(`${BASE}/register/manage/${SCRATCH_REGISTRATION_ID}`, {
        headers: { cookie },
        redirect: "manual",
      });
      const html = await res.text();
      check("/register/manage/[id] returns 200", res.status === 200, `status ${res.status}`);
      // An organizer's own session, not the registrant's — the same bypass
      // `loadOwnedCart` documents for the checkout page below.
      check("/register/manage/[id] is the right person", html.includes("Smoke Scratch"));
    }

    {
      const res = await fetch(`${BASE}/register/checkout/${SCRATCH_CART_ID}`, {
        headers: { cookie },
        redirect: "manual",
      });
      const html = await res.text();
      check("/register/checkout/[id] returns 200", res.status === 200, `status ${res.status}`);
      check(
        // The wording changes. What the marker has to be is a sentence only
        // the checkout page carries, so a redirect to the
        // sign-in page or a rendered error cannot pass it.
        "/register/checkout/[id] is the right page",
        html.includes("Registration incomplete until payment is received")
      );
    }

    // A day checkpoint, derived — never created. Any day in settings.days
    // already has one; this just names the first.
    const settingsSnap = await root.collection("meta").doc("settings").get();
    const day = (settingsSnap.data()?.days ?? [])[0];
    if (!day) {
      check("a checkpoint exists to test against", false, `${year} has no days configured`);
    } else {
      const checkpointId = `day:${day.id}`;
      const dayLabel = day.label.split("—")[0].trim() || day.label;

      {
        const res = await fetch(`${BASE}/admin/check-in/${encodeURIComponent(checkpointId)}`, {
          headers: { cookie },
          redirect: "manual",
        });
        const html = await res.text();
        check("/admin/check-in/[checkpointId] returns 200", res.status === 200, `status ${res.status}`);
        check("/admin/check-in/[checkpointId] is the right door", html.includes(dayLabel));
      }

      {
        // The door route needs `door_session` to exist for `proxy.ts` to let it
        // through (it only checks presence, never validity — the real check is
        // `requireDoorAccess`, and a staff session satisfies that on its own,
        // same as an admin working a door in person). The value is never read.
        const res = await fetch(`${BASE}/door/shift/${encodeURIComponent(checkpointId)}`, {
          headers: { cookie: `${cookie}; door_session=smoke` },
          redirect: "manual",
        });
        const html = await res.text();
        check("/door/shift/[checkpointId] returns 200", res.status === 200, `status ${res.status}`);
        check("/door/shift/[checkpointId] is the right door", html.includes(dayLabel));
      }
    }
  }

  /**
   * The public program pages, and **fetched with no cookie at
   * all**, which is the only way to test them.
   *
   * Every other section of this script sends an admin session, and every one of
   * these pages would render perfectly well with one. What they have to do is
   * render for a stranger: they are the only surface in the app an
   * unauthenticated visitor sees, and a `require*()` guard accidentally added to
   * one of their readers would be invisible to an admin-cookie check.
   *
   * The title is the marker rather than a heading, because a page whose switch
   * is off renders "not published yet" instead of its content — and both states
   * are correct. What is asserted is that the route resolves, that it is that
   * page, and that it is in one of its two legitimate states rather than an
   * error.
   */
  console.log("\nthe public program pages render for a stranger");
  const PUBLIC_PAGES = [
    ["/schedule", "Schedule", true],
    ["/divisions", "Divisions", false],
    ["/participants", "Participants", true],
    ["/shinpan", "Shinpan", true],
    ["/brackets", "Brackets", true],
    ["/next", "Find your match", true],
    ["/results", "Results", true],
    ["/officials", "Officials", false],
    ["/archive", "Past years", false],
  ];

  /**
   * `/about` is a **redirect**, and asserting that is the point.
   *
   * merged it into the landing page and left the route as a 307 so
   * the printed URL keeps working. This file went on asserting a 200 and a
   * `<title>About` long after that stopped being true, which means it had been
   * failing since the rollout and nobody had run it.
   *
   * Kept as its own check rather than deleted: the reason `/about` still exists
   * at all is that it is printed on paper, so a day when it stops redirecting is
   * a real regression and this is what would catch it.
   */
  const about = await fetch(`${BASE}/about`, { redirect: "manual" });
  check(
    "/about still redirects to the landing page it was merged into",
    about.status === 307 && (about.headers.get("location") ?? "").endsWith("/"),
    `status ${about.status}, location ${about.headers.get("location")}`
  );

  const publicHtml = new Map();
  for (const [path, title, gated] of PUBLIC_PAGES) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    const html = await res.text();
    publicHtml.set(path, html);

    check(`${path} returns 200 with no session`, res.status === 200, `status ${res.status}`);
    check(`${path} is the right page`, html.includes(`<title>${title}`));
    check(
      `${path} is not an error page`,
      !html.includes("Application error") && !/at \w+ \(.*\.tsx?:/.test(html)
    );
    if (gated) {
      check(
        `${path} is either published or says it is not`,
        html.includes("not published yet") || html.includes(`>${title}<`),
        "neither the content nor the closed-page notice rendered"
      );
    }
  }

  /**
   * The one open endpoint in the app, and the rule that makes it safe.
   *
   * `/api/live/matches` is what `/next` polls. Every other route under `/api`
   * is guarded; this one cannot be, because it serves a page a stranger reads —
   * so what keeps it honest is `publicMatches`, which compares only against the
   * string the app already prints.
   *
   * Asserted against a **real minor** rather than a fixture, for the same
   * reason the contact-detail check is: the failure being guarded against is a
   * real name leaking, and a scratch record called "Test Child" would pass a
   * broken build. Two invariants, both cheap and neither flaky:
   *
   *   1. Their **full name** comes back from no query. It is not published, so
   *      it cannot be in a payload.
   *   2. Searching their **given name** does not return them. That is the
   *      oracle this feature refused to build — matching the hidden half would
   *      confirm which children are entered to anybody who guesses a first name.
   */
  console.log("\nthe public match search answers a stranger and hides a child's given name");
  {
    const root = db.collection("tournaments").doc(year);
    const snap = await root.collection("registrations").limit(200).get();
    const child = snap.docs
      .filter((d) => d.id !== SCRATCH_REGISTRATION_ID)
      .map((d) => d.data())
      .find(
        (r) =>
          r.isMinor &&
          r.status !== "cancelled" &&
          r.status !== "withdrawn" &&
          (r.firstName ?? "").length > 2 &&
          (r.lastName ?? "").length > 2
      );

    const probe = child ? child.lastName : "oda";
    const res = await fetch(`${BASE}/api/live/matches?q=${encodeURIComponent(probe)}`, {
      redirect: "manual",
    });
    const body = await res.text();

    check(`/api/live/matches returns 200 with no session`, res.status === 200, `status ${res.status}`);

    let json = null;
    try {
      json = JSON.parse(body);
    } catch {
      /* left null, asserted below */
    }
    check(
      `/api/live/matches returns the documented shape`,
      json !== null && Array.isArray(json.cards) && typeof json.rostersConfirmed === "boolean"
    );

    if (!child) {
      console.log("  skip  no live minor with a full name in this year");
    } else {
      const full = `${child.firstName} ${child.lastName}`;
      // The published form, spelled out here rather than imported, so this
      // check disagrees loudly if `publicName` ever changes shape again.
      const published = `${[...child.firstName.trim()][0]}. ${child.lastName}`;

      check(
        `a minor's full name is in no search payload`,
        !body.includes(full),
        `"${full}" came back from a search for their surname`
      );

      const byGiven = await fetch(
        `${BASE}/api/live/matches?q=${encodeURIComponent(child.firstName)}`
      );
      const givenJson = await byGiven.json().catch(() => ({ cards: [] }));
      check(
        `a minor is not found by their given name`,
        !(givenJson.cards ?? []).some((c) => c.name === published),
        `"${child.firstName}" returned "${published}"`
      );
    }
  }

  /**
   * Choosing beats spelling.
   *
   * Seven entrants are published as some form of "Kim", so a *query* cannot
   * identify one of them and the page sends back an identity instead. These
   * assert the two precise modes actually are precise, because the whole point
   * of the change is that free text was not.
   *
   * The key comes out of a free-text search rather than being hardcoded: a card
   * already carries the `divisionId:entrantId` the dropdown would have sent, so
   * this exercises the exact round trip the page makes without needing to know
   * anybody's name in advance.
   */
  console.log("\npicking one entrant returns one entrant");
  {
    const seed = await (await fetch(`${BASE}/api/live/matches?q=kim`)).json().catch(() => null);
    const first = seed?.cards?.[0];

    if (!first) {
      console.log("  skip  no published draw to pick from");
    } else {
      const picked = await (
        await fetch(`${BASE}/api/live/matches?pick=${encodeURIComponent(first.key)}`)
      ).json();

      // One entrant, or that entrant plus their team when the rosters are
      // confirmed — never the pile of same-surname strangers that free text
      // returned and that this request exists to stop.
      const extras = picked.cards.filter((c) => c.key !== first.key);
      check(
        `a pick returns the entrant that was picked`,
        picked.cards.some((c) => c.key === first.key),
        `asked for ${first.key}, got ${picked.cards.map((c) => c.key).join(", ") || "nothing"}`
      );
      check(
        `a pick returns nothing else, bar a confirmed team`,
        extras.every((c) => c.kind === "team" && c.viaCompetitor),
        extras.map((c) => c.key).join(", ")
      );
      check(
        `free text for the same surname returns more than the pick did`,
        seed.cards.length >= picked.cards.length,
        `q=kim gave ${seed.cards.length}, pick gave ${picked.cards.length}`
      );

      const club = first.dojoAbbrev;
      if (club) {
        const byClub = await (
          await fetch(`${BASE}/api/live/matches?dojo=${encodeURIComponent(club)}`)
        ).json();
        check(
          `a club returns that club, and teams carrying its name`,
          byClub.cards.length > 0 &&
            byClub.cards.every((c) => c.dojoAbbrev === club || c.kind === "team"),
          byClub.cards
            .filter((c) => c.dojoAbbrev !== club && c.kind !== "team")
            .map((c) => `${c.name} (${c.dojoAbbrev})`)
            .join(", ")
        );
      }
    }
  }

  /**
   * Refereeing duty on a competitor's card.
   *
   * Two things worth pinning against real data. First that a referee who
   * entered nothing is findable at all: they were invisible to this page until
   * now, and they are the seniors most likely to be asked where to stand.
   * Second the gate — the duty is `published.shinpan`'s data reaching a second
   * surface, so it must not appear when that switch is off, and the check is
   * skipped rather than guessed when it is.
   */
  console.log("\na referee can find their court");
  {
    const settings = (
      await db.collection("tournaments").doc(year).collection("meta").doc("settings").get()
    ).data();
    const shinpanPublished = Boolean(settings?.published?.shinpan);

    const panel = await db.collection("tournaments").doc(year).collection("shinpan").get();
    const assigned = panel.docs.map((d) => ({ id: d.id, ...d.data() })).filter((s) => s.court && !s.excluded);

    if (!assigned.length) {
      console.log("  skip  no referee has a court in this year");
    } else if (!shinpanPublished) {
      // The gate, checked from the closed side: whatever else is true, no card
      // may carry a duty while the switch is off.
      const any = await (await fetch(`${BASE}/api/live/matches?dojo=`)).json().catch(() => null);
      check(
        `no card carries a refereeing duty while published.shinpan is off`,
        !any || !(any.cards ?? []).some((c) => c.shinpan)
      );
      console.log("  skip  published.shinpan is off, so there is no duty to find");
    } else {
      const reg = await db.collection("tournaments").doc(year).collection("registrations").get();
      const nameOf = new Map(reg.docs.map((d) => [d.id, d.data()]));

      /*
       * Somebody on a panel whose surname belongs to nobody else on it.
       *
       * The search is by surname and the card names are abbreviated, so with a
       * shared surname the first matching card is not necessarily the referee
       * being checked. This failed the day the demo gained thirty referees
       * drawn from thirty surnames — it reported that Sage Merrick was on A
       * while "the card" said B, and the card belonged to a different Merrick
       * who really was on B.
       *
       * Repeated surnames are not a fault in the data. Tanaka and Suzuki turn
       * up several times in any real hall, so the check has to pick somebody it
       * can identify rather than assume everybody is unique.
       */
      const surnameCount = new Map();
      for (const s of assigned) {
        const last = nameOf.get(s.id)?.lastName;
        if (last) surnameCount.set(last, (surnameCount.get(last) ?? 0) + 1);
      }

      const one = assigned
        .map((s) => ({ s, r: nameOf.get(s.id) }))
        .find((x) => x.r?.lastName?.length > 2 && surnameCount.get(x.r.lastName) === 1);

      if (!one) {
        console.log("  skip  no assigned referee has a surname unique on the panel");
      } else {
        const found = await (
          await fetch(`${BASE}/api/live/matches?q=${encodeURIComponent(one.r.lastName)}`)
        ).json();
        const theirs = (found.cards ?? []).find(
          (c) => c.shinpan && c.name.includes(one.r.lastName)
        );
        check(
          `a referee's card names the court they are on`,
          Boolean(theirs) && theirs.shinpan.court === one.s.court,
          `${one.r.firstName} ${one.r.lastName} is on ${one.s.court}; card said ${theirs?.shinpan?.court ?? "nothing"}`
        );
        check(
          `every duty on that search names a real court`,
          (found.cards ?? [])
            .filter((c) => c.shinpan)
            .every((c) => ["A", "B", "C", "D", "E", "F"].includes(c.shinpan.court))
        );
      }
    }
  }

  /**
   * And carry nothing about anybody that the printed sheet would not.
   *
   * The real risk on these pages was never access — Firestore's rules are
   * deny-all and everything is server-rendered — it is *content*. So this takes
   * a **real** live registration and asserts that its email, phone, street
   * address and guardian's name appear on none of the nine pages. Names are
   * deliberately not checked: a name on the participants page is the whole
   * point of the participants page.
   *
   * Read-only. Nothing here writes, and the registration is picked rather than
   * created precisely because the fixture has to be real — a scratch record with
   * `1 Test Street` on it would pass this check while a real address leaked.
   */
  console.log("\nand carry no contact details");
  {
    const root = db.collection("tournaments").doc(year);
    const snap = await root.collection("registrations").limit(50).get();
    const withDetail = snap.docs
      // Never this script's own scratch record: its address is "1 Test Street",
      // so it would pass this check while a real one leaked.
      .filter((d) => d.id !== SCRATCH_REGISTRATION_ID)
      .map((d) => d.data())
      .filter((r) => r.status !== "cancelled" && r.status !== "withdrawn")
      .find((r) => r.email && r.phone && r.address?.street1);

    if (!withDetail) {
      console.log("  skip  no registration with contact details in this year");
    } else {
      const secrets = [
        ["email", withDetail.email],
        ["phone", withDetail.phone],
        ["street", withDetail.address.street1],
        ["guardian", withDetail.guardian?.name],
        ["guardian email", withDetail.guardian?.email],
      ].filter(([, value]) => typeof value === "string" && value.trim().length > 3);

      for (const [path, html] of publicHtml) {
        const leaked = secrets.filter(([, value]) => html.includes(value));
        check(
          `${path} carries no email, phone, address or guardian`,
          leaked.length === 0,
          leaked.map(([what]) => what).join(", ")
        );
      }
    }
  }
} finally {
  await db.collection("users").doc(EMAIL).delete().catch(() => {});
  await auth.deleteUser(UID).catch(() => {});

  // The scratch official and shinpan, whatever happened above. A failed
  // assertion must not leave a fake Hanshi on the officials list.
  const year = (await db.collection("settings").doc("global").get().catch(() => null))?.data()
    ?.currentYear;
  if (year) {
    const scratch = db.collection("tournaments").doc(year);
    await scratch.collection("officials").doc(SCRATCH_ID).delete().catch(() => {});
    await scratch.collection("shinpan").doc(SCRATCH_ID).delete().catch(() => {});
    await scratch.collection("registrations").doc(SCRATCH_REGISTRATION_ID).delete().catch(() => {});
    await scratch.collection("carts").doc(SCRATCH_CART_ID).delete().catch(() => {});
    const [officials, shinpan, registration, cart] = await Promise.all([
      scratch.collection("officials").doc(SCRATCH_ID).get().catch(() => null),
      scratch.collection("shinpan").doc(SCRATCH_ID).get().catch(() => null),
      scratch.collection("registrations").doc(SCRATCH_REGISTRATION_ID).get().catch(() => null),
      scratch.collection("carts").doc(SCRATCH_CART_ID).get().catch(() => null),
    ]);
    console.log(
      `\ncleaned up — scratch official ${officials?.exists ? "REMAINS" : "gone"}, ` +
        `scratch shinpan ${shinpan?.exists ? "REMAINS" : "gone"}, ` +
        `scratch registration ${registration?.exists ? "REMAINS" : "gone"}, ` +
        `scratch cart ${cart?.exists ? "REMAINS" : "gone"}`
    );
  }

  const left = await db.collection("users").get();
  console.log(`cleaned up — users/ now holds: ${left.docs.map((d) => d.id).join(", ") || "(none)"}`);
}

if (failures.length) {
  console.error(`\n${passed} passed, ${failures.length} failed\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

recordSmoke("admin", passed);
console.log(`\nsmoke-admin: ${passed} checks passed`);
