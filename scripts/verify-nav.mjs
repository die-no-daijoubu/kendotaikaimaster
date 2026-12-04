/**
 * Checks the public menu — what is in it, in what order, and what the one gold
 * button points at.
 *
 *   npm run verify:nav
 *
 * Pure — no server, no Firestore. The menu is worth pinning here rather than
 * eyeballing because **its worst state is the one nobody sees while building
 * it**: all five switches on, ten items, on a phone, in a hall, on the single
 * day of the year the app matters. The rest of the year it is three or four items
 * and looks fine however it is written.
 *
 * The rules being held:
 *
 * - A link exists only when the page behind it does. A menu full of "not
 *   published yet" is worse than a short menu.
 * - The order never changes with the phase. Divisions is first in July and
 *   fifth in April *without anything reordering itself* — that falls out of
 *   the day group being empty, and if it ever stops falling out, this fails.
 * - Registration and Find your match are one slot, and Find your match wins the
 *   Saturday when both are live.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { NAV } from "@/lib/nav";
import {
  ACCESS_HINT,
  ACCESS_LABEL,
  ACCESS_ORDER,
  accessLevelFor,
  levelsInUse,
  renderedAccessLevelFor,
} from "@/lib/access";

import {
  SEMINAR_ONLY_LABEL,
  activeNavKey,
  primaryAction,
  secondaryAction,
  programNav,
  programNavFlat,
} from "@/lib/program-nav";

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split("\n")[0]}`);
  }
}

const allOff = {
  participants: false,
  shinpan: false,
  schedule: false,
  brackets: false,
  scores: false,
  results: false,
};
const allOn = {
  participants: true,
  shinpan: true,
  schedule: true,
  brackets: true,
  scores: true,
  results: true,
};

const labels = (input) => programNavFlat(input).map((l) => l.label);

// ── What is in it ───────────────────────────────────────────────────────────

check("July — nothing published, no archive: the evergreen items", () => {
  assert.deepEqual(labels({ published: allOff, hasArchive: false }), [
    "Divisions",
    "Officials",
    "About",
    "History",
  ]);
});

check("Past years appears only once a year has been archived", () => {
  assert.ok(!labels({ published: allOff, hasArchive: false }).includes("Past years"));
  assert.ok(labels({ published: allOff, hasArchive: true }).includes("Past years"));
});

check("Tournament day — everything on: twelve items, in order", () => {
  // Twelve since History was added to the meta group.
  // Eleven before that, designed the phone
  // disclosure against ten, and the bottom bar derives the primary action plus
  // the next two day-of pages — so the count is asserted, not just the order.
  assert.deepEqual(labels({ published: allOn, hasArchive: true }), [
    "Find your match",
    "Schedule",
    "Brackets",
    "Scores",
    "Results",
    "Divisions",
    "Participants",
    "Shinpan",
    "Officials",
    "About",
    "History",
    "Past years",
  ]);
});

check("every link in the menu marks itself when you are on it", () => {
  // `NavKey` and the path lookup are two lists and drifted the moment a sixth
  // page was added: `/scores` had a key, no entry in the map, and so no "you
  // are here" mark anywhere — found by clicking it, not by any test.
  for (const link of programNavFlat({ published: allOn, hasArchive: true })) {
    assert.equal(
      activeNavKey(link.href),
      link.key,
      `${link.href} does not mark ${link.key}`
    );
  }
});

check("Scores needs its own switch and the brackets switch", () => {
  // The nav must agree with `divisionVisibility`, which holds scores back
  // whenever brackets is off — a menu entry linking to a page that renders
  // "not published yet" is complaint from the other direction.
  const both = labels({ published: { ...allOff, brackets: true, scores: true }, hasArchive: false });
  const onlyScores = labels({ published: { ...allOff, scores: true }, hasArchive: false });
  const onlyBrackets = labels({ published: { ...allOff, brackets: true }, hasArchive: false });

  assert.ok(both.includes("Scores"));
  assert.ok(!onlyScores.includes("Scores"), "scores alone shows nothing, so it offers nothing");
  assert.ok(!onlyBrackets.includes("Scores"));
});

check("Scores sits between Brackets and Results", () => {
  // The day reads that way: the draw, then what happened in it, then what an
  // organizer confirmed happened.
  const day = labels({ published: allOn, hasArchive: false });
  assert.ok(day.indexOf("Scores") > day.indexOf("Brackets"));
  assert.ok(day.indexOf("Scores") < day.indexOf("Results"));
});

check("Find your match rides the brackets switch — it has no switch of its own", () => {
  const off = labels({ published: { ...allOff, brackets: false }, hasArchive: false });
  const on = labels({ published: { ...allOff, brackets: true }, hasArchive: false });
  assert.ok(!off.includes("Find your match"));
  assert.ok(on.includes("Find your match") && on.includes("Brackets"));
});

check("the printed Find your match sign encodes the menu's own address, in this tournament", () => {
  const menuHref = programNavFlat({ published: { ...allOff, brackets: true }, hasArchive: false }).find(
    (item) => item.label === "Find your match",
  )?.href;
  assert.equal(menuHref, "/next");
  const sign = readFileSync("src/app/print/find-your-match/page.tsx", "utf8");
  // Through absoluteUrl — the tournament's host and base — never a typed origin.
  assert.ok(sign.includes(`absoluteUrl("${menuHref}")`), "the sign's code is absoluteUrl of the menu's href");
  assert.match(sign, /const svg = qrSvg\(url,/);
  assert.doesNotMatch(sign, /https?:\/\/[a-z]/i, "no address typed into the sign");
  // Printable before brackets are public, with the screen saying so.
  assert.match(sign, /\{!published && \(/);
  const index = readFileSync("src/app/print/page.tsx", "utf8");
  assert.ok(index.includes(`href: "/print/find-your-match"`), "listed on Print exports");
});

check("Divisions, Officials, About and History are never gated", () => {
  for (const published of [allOff, allOn]) {
    const l = labels({ published, hasArchive: false });
    for (const always of ["Divisions", "Officials", "About", "History"]) {
      assert.ok(l.includes(always), `${always} missing`);
    }
  }
});

check("History sits between About and Past years, and marks itself", () => {
  // In the meta group, with no switch of its own — the lineage is program
  // information like Divisions, and it reads as the story the placings end.
  const withArchive = labels({ published: allOff, hasArchive: true });
  assert.equal(
    withArchive.indexOf("History"),
    withArchive.indexOf("About") + 1
  );
  assert.equal(withArchive.indexOf("History") + 1, withArchive.indexOf("Past years"));

  // Present even with no archived year — it does not ride the archive.
  assert.ok(labels({ published: allOff, hasArchive: false }).includes("History"));

  const history = programNavFlat({ published: allOn, hasArchive: true }).find(
    (l) => l.key === "history"
  );
  assert.equal(history.href, "/history");
  assert.equal(activeNavKey("/history"), "history");
});

check("About is called About, and points at the landing page", () => {
  // Two drifts this pins at once. The landing page used to call this same page
  // "Venues & hotels" from its own array; and the page itself is now `/`, with
  // `/about` left behind as a redirect for links made before they merged. A
  // menu entry pointing at the redirect would work but would cost every visitor
  // a hop.
  const about = programNavFlat({ published: allOn, hasArchive: true }).find(
    (l) => l.key === "about"
  );
  assert.equal(about.label, "About");
  assert.equal(about.href, "/");
});

// ── The order, which must not move ──────────────────────────────────────────

check("Divisions is first off-season and sixth on the day, from one fixed order", () => {
  // Sixth added Scores to the day group. The point of the
  // check is unchanged: one fixed order, and the switches — not a rearranging
  // menu — are what move it.
  assert.equal(labels({ published: allOff, hasArchive: true }).indexOf("Divisions"), 0);
  assert.equal(labels({ published: allOn, hasArchive: true }).indexOf("Divisions"), 5);
});

check("The day group holds only day-of pages, and stays contiguous", () => {
  const nav = programNav({ published: allOn, hasArchive: true });
  assert.deepEqual(
    nav.day.map((l) => l.key),
    ["next", "schedule", "brackets", "scores", "results"]
  );
  assert.deepEqual(
    nav.reference.map((l) => l.key),
    ["divisions", "participants", "shinpan", "officials"]
  );
  assert.deepEqual(
    nav.meta.map((l) => l.key),
    ["about", "history", "archive"]
  );
});

check("Every group is empty or in order — no duplicate hrefs anywhere", () => {
  const hrefs = programNavFlat({ published: allOn, hasArchive: true }).map((l) => l.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
});

// ── The one gold button ─────────────────────────────────────────────────────

check("Nothing live: no primary action rather than a button to a dead page", () => {
  assert.equal(primaryAction({ registrationOpen: false, bracketsPublished: false }), null);
});

check("the seminar-only button says so, and both buttons say the same thing", () => {
  /**
   * At the door sells Friday and Saturday, not the tournament. A button reading
   * "Register" during that window invites a competitor to try to enter a draw
   * made the week before — which is what the landing page's Registration
   * Info section once did, directly under a sentence saying the tournament
   * had closed.
   *
   * Both buttons now take the string from `SEMINAR_ONLY_LABEL`, so they cannot
   * drift. This asserts the hero really uses it, and that the section's source
   * references the constant rather than repeating the words.
   */
  const p = primaryAction({ registrationOpen: true, bracketsPublished: false, seminarOnly: true });
  assert.equal(p.label, SEMINAR_ONLY_LABEL);
  assert.match(p.label, /seminar/i);

  const section = readFileSync(
    new URL("../src/components/event-details/registering.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(
    section.includes("SEMINAR_ONLY_LABEL"),
    "the Registration Info button must share the constant, not repeat the words"
  );
});

check("March: Register", () => {
  const p = primaryAction({ registrationOpen: true, bracketsPublished: false });
  assert.equal(p.href, "/register");
  // The wording is the organizer's (2026-08-29); what this check is for is
  // that the one gold button points at registration in March.
  assert.match(p.label, /register/i);
});

check("Tournament day: Find your match", () => {
  const p = primaryAction({ registrationOpen: false, bracketsPublished: true });
  assert.equal(p.href, "/next");
});

check("Both live on the Saturday — the hall wins", () => {
  // `allowedDayIds` admits a day-of window for the seminar, so this is a real
  // state and not a hypothetical.
  const p = primaryAction({ registrationOpen: true, bracketsPublished: true });
  assert.equal(p.href, "/next");
});

check("With the draws up and registration open, the form is still reachable", () => {
  /*
   * The state this exists for, and the one the demo sits in permanently: the
   * brackets are published so Find your match takes the accent, registration
   * is open, and before this there was no way to the form at all from the page
   * everybody lands on.
   */
  const primary = primaryAction({ registrationOpen: true, bracketsPublished: true });
  assert.equal(primary.href, "/next", "the hall still wins the accent button");

  const second = secondaryAction({ primary, registrationOpen: true });
  assert.equal(second.href, "/register");
  assert.equal(second.label, "Register");
});

check("The demo says try it; a real tournament says register", () => {
  // The only thing the flag changes. A club running its own tournament has
  // competitors on this page, not evaluators.
  const primary = primaryAction({ registrationOpen: true, bracketsPublished: true });
  assert.equal(
    secondaryAction({ primary, registrationOpen: true, demo: true }).label,
    "Try the registration flow"
  );
});

check("The seminar-only wording is the same sentence in both buttons", () => {
  // It already had to be true of the hero's accent button and the Registration
  // Info section; a third place saying "Register" under a notice that the
  // tournament has closed would be the same bug again.
  const primary = primaryAction({ registrationOpen: true, bracketsPublished: true });
  assert.equal(
    secondaryAction({ primary, registrationOpen: true, seminarOnly: true }).label,
    SEMINAR_ONLY_LABEL
  );
  assert.equal(
    secondaryAction({ primary, registrationOpen: true, seminarOnly: true, demo: true }).label,
    SEMINAR_ONLY_LABEL,
    "and the demo does not get to invite somebody into a closed tournament"
  );
});

check("There is no second button where there is nothing to be second to", () => {
  // Registration already *is* the accent button — a second one pointing at the
  // same place is the two-button hero that was removed.
  const asPrimary = primaryAction({ registrationOpen: true, bracketsPublished: false });
  assert.equal(secondaryAction({ primary: asPrimary, registrationOpen: true }), null);

  // Nothing to register for.
  const brackets = primaryAction({ registrationOpen: false, bracketsPublished: true });
  assert.equal(secondaryAction({ primary: brackets, registrationOpen: false }), null);

  // Nothing at all.
  assert.equal(secondaryAction({ primary: null, registrationOpen: true }), null);
});

check("The bar under the primary is the rest of the day group, never Results", () => {
  // The layout derives it as `nav.day` minus the primary, first two. Pinned
  // here because "Results is not a tab" is a decision, not an accident.
  const nav = programNav({ published: allOn, hasArchive: true });
  const primary = primaryAction({ registrationOpen: false, bracketsPublished: true });
  const bar = nav.day.filter((l) => l.href !== primary.href).slice(0, 2);
  assert.deepEqual(
    bar.map((l) => l.label),
    ["Schedule", "Brackets"]
  );
});

check("In March the bar is Register alone — the day group is still off", () => {
  const nav = programNav({ published: allOff, hasArchive: false });
  const primary = primaryAction({ registrationOpen: true, bracketsPublished: false });
  assert.deepEqual(nav.day.filter((l) => l.href !== primary.href).slice(0, 2), []);
});

// ── "You are here" ──────────────────────────────────────────────────────────

check("A path marks its own item", () => {
  assert.equal(activeNavKey("/schedule"), "schedule");
  assert.equal(activeNavKey("/officials"), "officials");
});

check("A division sheet marks Brackets, an old year marks Past years", () => {
  assert.equal(activeNavKey("/brackets/mens-kyu"), "brackets");
  assert.equal(activeNavKey("/archive/2024"), "archive");
});

check("The landing page marks About — it is the about page", () => {
  assert.equal(activeNavKey("/"), "about");
});

check("Anything off the menu marks nothing", () => {
  assert.equal(activeNavKey("/register"), null);
  assert.equal(activeNavKey("/login"), null);
  assert.equal(activeNavKey(""), null);
  assert.equal(activeNavKey(null), null);
  assert.equal(activeNavKey(undefined), null);
});

check("The old /about address still resolves to About", () => {
  // It redirects to `/`, but a reader who types it should not see the mark
  // flicker onto nothing on the way.
  assert.equal(activeNavKey("/about"), "about");
});

check("A query string does not stop a path matching", () => {
  assert.equal(activeNavKey("/next?q=oda"), "next");
});

check("Trailing slashes do not stop a path matching", () => {
  assert.equal(activeNavKey("/divisions/"), "divisions");
});

// ── Access badges ───────────────────────────────────────────────
//
// Every organizer page draws a badge naming the lowest role that can open it,
// and the sidebar draws the same value beside the link. Both read
// `NAV.minimumRole`, so they cannot disagree with each other — only with the
// guard the page actually runs, which is the disagreement that matters.
//
// **A badge that disagrees with its guard is worse than no badge**, because it
// will be believed by whoever is deciding who to hand an account to. This block
// is the only thing standing between that label and a confident lie.
//
// It found one the day it was written: /admin/matches was labelled `admin` and
// guarded `staff`, so the people running courts could reach the board only by
// typing the URL.

/*
 * `requireGlobalAdmin` is admin, and the mapping is the point rather than an
 * exception.
 *
 * It is not a *rank* above admin — it is admin, guarding a document rather
 * than a rung. The
 * badge answers "how high do I need to be", and the answer for `/admin/users`
 * is admin. What the guard additionally refuses is a role granted by a sandbox
 * cookie, which is not a rung and has no badge. `verify:sandbox` is what pins
 * that the page uses it.
 */
const GUARD_ROLE = {
  requireViewer: "viewer",
  requireStaff: "staff",
  requireAdmin: "admin",
  requireGlobalAdmin: "admin",
};

const liveAdminItems = NAV.flatMap((g) => g.items).filter(
  (i) => i.status === "live" && i.href.startsWith("/admin")
);

check("There are admin entries to check at all", () => {
  // Guards against this whole block silently passing because a refactor moved
  // NAV and every filter above came back empty.
  assert.ok(liveAdminItems.length >= 15, `only ${liveAdminItems.length} live admin entries found`);
});

for (const item of liveAdminItems) {
  check(`${item.href} is labelled with the role its guard actually requires`, () => {
    const file = `src/app${item.href}/page.tsx`;
    const raw = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    // Comments first. `/admin/matches` carries a long note explaining that it
    // *used* to be `requireStaff()`, and matching the prose reported drift on a
    // page that has none — a check that reads documentation as code is worse
    // than no check, because it cries wolf about the exact thing it exists to
    // find.
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const m = src.match(/require(Viewer|Staff|GlobalAdmin|Admin)\(\)/);
    assert.ok(m, `${file} calls no require*() guard at all`);
    const guard = GUARD_ROLE[`require${m[1]}`];
    assert.equal(
      item.minimumRole,
      guard,
      `sidebar says ${item.minimumRole}, the page enforces ${guard}`
    );
  });
}

check("Every page resolves to the level its NAV entry claims", () => {
  for (const item of liveAdminItems) {
    assert.equal(accessLevelFor(item.href), item.minimumRole, item.href);
  }
});

check("A deeper path inherits its section, not a shorter prefix", () => {
  // /admin/users must beat /admin, or every subpage claims "viewer".
  assert.equal(accessLevelFor("/admin/users"), "admin");
  assert.equal(accessLevelFor("/admin/registrations/abc123"), "admin");
  assert.equal(accessLevelFor("/admin"), "viewer");
});

// ── The badge names the screen, not the URL ─────────────────────────────────
//
// Reported 2026-09-04 from the deployed demo: an admin on `/admin` saw the full
// dashboard — money taken, entrant and team counts, eligible shinpan — under a
// badge reading **Visible to Volunteer**. Both halves were individually true
// and the pair was a lie: a volunteer can open `/admin`, but what they are
// shown is a different page. `/admin/page.tsx` returns early for them, so the
// admin figures are never even fetched.
//
// The corner that badge sits in is the one somebody checks before handing out
// an account, which is exactly where a confident wrong answer costs something.

check("the dashboard's badge follows which dashboard was drawn", () => {
  assert.equal(renderedAccessLevelFor("/admin", "admin"), "admin");
  assert.equal(renderedAccessLevelFor("/admin", "staff"), "viewer");
  assert.equal(renderedAccessLevelFor("/admin", "viewer"), "viewer");
  assert.equal(
    renderedAccessLevelFor("/admin", undefined),
    "viewer",
    "no role is the cut-down page, which is the under-claiming direction"
  );
  assert.equal(renderedAccessLevelFor("/admin/", "admin"), "admin", "trailing slash");
});

check("an admin previewing as a volunteer gets the volunteer's badge", () => {
  // `drawnAs` is the preview role, so the badge names the screen the preview
  // is showing. A badge that kept saying Admin through a preview would defeat
  // the one thing the preview is for.
  assert.equal(renderedAccessLevelFor("/admin", "viewer"), "viewer");
});

check("every other page's badge is still its own requirement", () => {
  // The role must change nothing anywhere else, or the badge stops meaning
  // "what does it take to open this" on the twenty pages where that is exactly
  // what it means.
  for (const item of liveAdminItems) {
    if (item.href === "/admin") continue;
    for (const role of ["admin", "staff", "viewer", undefined]) {
      assert.equal(
        renderedAccessLevelFor(item.href, role),
        accessLevelFor(item.href),
        `${item.href} as ${role}`
      );
    }
  }
  for (const path of ["/", "/register", "/dojo/roster", "/nothing-here"]) {
    assert.equal(renderedAccessLevelFor(path, "admin"), accessLevelFor(path), path);
  }
});

check("The public program is public, and the private doors are not", () => {
  for (const path of ["/", "/next", "/brackets", "/scores", "/results", "/archive/2025"]) {
    assert.equal(accessLevelFor(path), "anyone", path);
  }
  assert.equal(accessLevelFor("/dojo/roster"), "dojo");
  assert.equal(accessLevelFor("/door/abc"), "door");
  assert.equal(accessLevelFor("/register"), "anyone");
  assert.equal(accessLevelFor("/register/manage"), "entrant");
});

check("An unknown path under-claims rather than over-claims", () => {
  // A label that invents protection is the one that gets believed wrongly.
  assert.equal(accessLevelFor("/nothing-here"), "anyone");
});

check("Trailing slashes do not change the answer", () => {
  assert.equal(accessLevelFor("/admin/users/"), "admin");
});

check("Every level drawn has a label and a hint", () => {
  for (const level of ACCESS_ORDER) {
    assert.ok(ACCESS_LABEL[level], `no label for ${level}`);
    assert.ok(ACCESS_HINT[level]?.length > 10, `no usable hint for ${level}`);
  }
});

check("The legend lists only levels the app actually uses", () => {
  const used = levelsInUse();
  assert.ok(used.includes("admin"));
  assert.ok(used.includes("anyone"));
  // In drawing order, not insertion order.
  assert.deepEqual(used, ACCESS_ORDER.filter((l) => used.includes(l)));
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:nav — ${passed} checks passed`);
