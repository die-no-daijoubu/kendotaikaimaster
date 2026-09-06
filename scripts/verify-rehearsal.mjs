/**
 * Checks that a rehearsal can never reach the public.
 *
 *   npm run verify:rehearsal
 *
 * Pure — no server, no Firestore, no cookies. `lib/rehearsal.ts` decides which
 * *year* a request reads, which is one step further than `lib/view-as.ts` ever
 * goes: that one only decides what is drawn. So this file pins two boundaries
 * rather than one.
 *
 * The rules being held:
 *
 * - Only `admin` and above resolves a rehearsal, and the cookie's only legal
 *   value is the rehearsal year itself — it can never name a real one.
 * - `settings/global.currentYear` can never become the rehearsal year. That
 *   single value is what every anonymous request reads.
 * - The rehearsal year can never be archived, because `meta/archive` is what
 *   `listArchivedYears()` selects on and is the public's only cross-year read.
 * - `getTournamentYear()` resolves the rehearsal **before** its cache and can
 *   never write a rehearsal year into it — a module-scoped slot shared by every
 *   request would otherwise serve 2099 to the public for up to a minute.
 * - No `require*()` guard consults any of it.
 *
 * The source-level checks are the point rather than an afterthought: every rule
 * above fails *silently* if it regresses. A rehearsal that leaks does not look
 * broken — it looks like the feature working.
 *
 * Designed in
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";

import {
  isRehearsalYear,
  mayTakePayment,
  paypalEnvForYear,
  PREVIEW_DATE_COOKIE,
  resolvePreviewDate,
  REHEARSAL_COOKIE,
  REHEARSAL_MIN_ROLE,
  REHEARSAL_YEAR,
  resolveRehearsalYear,
} from "@/lib/rehearsal";
import { YEAR } from "@/lib/schemas";
import { PREVIEW_MAX_AGE_SECONDS } from "@/lib/view-as";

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

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

/**
 * Source with its comments removed.
 *
 * Every source-level check below asks *where a line sits relative to another*,
 * and this file's own first draft got four of them wrong the same way: the
 * prose explaining a guard names the very identifiers the guard is checked for,
 * and it sits above the guard. A check that reads a comment is a check that
 * passes when somebody deletes the code and leaves the comment — which is the
 * exact failure it exists to catch.
 */
const code = (path) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

/**
 * A module's source, whether it is one file or a directory of them.
 *
 * `lib/pricing.ts` became `lib/pricing/` and this file went
 * looking for something that no longer existed. Naming source files by hand is
 * how a check quietly stops covering the code it claims to, so a path that is
 * a directory now expands to everything in it.
 */
function sourcesOf(path) {
  const full = new URL(`../src/${path}`, import.meta.url);
  try {
    if (statSync(full).isDirectory()) {
      return readdirSync(full)
        .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
        .map((f) => `${path}/${f}`);
    }
  } catch {
    // Not a directory; fall through and treat it as a file.
  }
  return [path];
}
const ROLES = ["admin", "staff", "viewer"];

// ── The year itself ─────────────────────────────────────────────────────────

check("The rehearsal year is a legal year id", () => {
  // `createYear` parses through this, so an unparseable constant would make the
  // rehearsal impossible to create at all.
  assert.equal(YEAR.parse(REHEARSAL_YEAR), REHEARSAL_YEAR);
});

check("isRehearsalYear is true for the constant and nothing else", () => {
  assert.equal(isRehearsalYear(REHEARSAL_YEAR), true);
  for (const other of ["2024", "2025", "2026", "2027", "", "  2099", "2099 ", null, undefined]) {
    assert.equal(isRehearsalYear(other), false, `${JSON.stringify(other)}`);
  }
});

check("The rehearsal year is not a year anybody would run a tournament in", () => {
  // Not decoration. 2027 was rejected because a rehearsal squatting on the next
  // real year is a landmine for the session that rolls the tournament over.
  assert.ok(Number(REHEARSAL_YEAR) >= 2090, `${REHEARSAL_YEAR} is close enough to be mistaken`);
});

// ── Who may enter one ───────────────────────────────────────────────────────

check("Admin and above resolve a rehearsal", () => {
  assert.equal(resolveRehearsalYear("admin", REHEARSAL_YEAR), REHEARSAL_YEAR);
  // A role that no longer exists is not "above admin"; it is junk in a cookie.
  assert.equal(resolveRehearsalYear("superadmin", REHEARSAL_YEAR), null);
});

check("Nobody below admin resolves one", () => {
  for (const role of ["staff", "viewer"]) {
    assert.equal(resolveRehearsalYear(role, REHEARSAL_YEAR), null, `as ${role}`);
  }
});

check("A cookie with no staff session resolves to nothing", () => {
  // The property that makes a copied cookie inert in a stranger's browser: their
  // page is byte-identical to one served without it.
  for (const role of [undefined, null, "", "registrant", "constructor", "toString"]) {
    assert.equal(resolveRehearsalYear(role, REHEARSAL_YEAR), null, `${JSON.stringify(role)}`);
  }
});

check("The cookie can only ever name the rehearsal year", () => {
  // It is a boolean wearing a year's clothes. A cookie that could name any year
  // would be a way to make two organizers' screens disagree about which
  // tournament is happening.
  for (const wanted of ["2024", "2025", "2026", "2027", "", " ", 2099, null, undefined, {}]) {
    assert.equal(resolveRehearsalYear("admin", wanted), null, `${JSON.stringify(wanted)}`);
  }
});

check("The minimum role is one of the real roles", () => {
  assert.ok(ROLES.includes(REHEARSAL_MIN_ROLE), REHEARSAL_MIN_ROLE);
});

// ── The cache, which is the one that could serve 2099 to a stranger ─────────

check("getTournamentYear resolves the rehearsal before consulting the cache", () => {
  const src = code("lib/config.ts");
  const body = src.slice(src.indexOf("export async function getTournamentYear"));
  const rehearsalAt = body.indexOf("rehearsalYear()");
  const cacheAt = body.indexOf("cached");
  assert.ok(rehearsalAt > -1, "getTournamentYear no longer resolves a rehearsal");
  // -1 is fine and is the strongest form of this: the cache is not reachable
  // from this function at all, because it lives in getLiveTournamentYear.
  assert.ok(
    cacheAt === -1 || rehearsalAt < cacheAt,
    "the cache is consulted before the rehearsal is resolved"
  );
});

check("The year cache lives in getLiveTournamentYear, where a rehearsal cannot reach it", () => {
  const src = code("lib/config.ts");
  assert.ok(/export async function getLiveTournamentYear/.test(src), "no getLiveTournamentYear");
  const live = src.slice(
    src.indexOf("export async function getLiveTournamentYear"),
    src.indexOf("export async function getTournamentYear")
  );
  assert.ok(/cached = \{/.test(live), "the cache is no longer written inside the live reader");
  const after = src.slice(src.indexOf("export async function getTournamentYear"));
  assert.ok(!/cached = \{/.test(after), "getTournamentYear writes the shared cache");
});

check("getLiveTournamentYear never consults a rehearsal", () => {
  const src = code("lib/config.ts");
  const live = src.slice(
    src.indexOf("export async function getLiveTournamentYear"),
    src.indexOf("export async function getTournamentYear")
  );
  assert.ok(!/rehearsalYear\(\)/.test(live), "the live reader resolves a rehearsal");
});

// ── The public boundary: one value, one refusal ─────────────────────────────

check("setActiveYear refuses the rehearsal year", () => {
  const src = code("lib/system-admin.ts");
  const fn = src.slice(
    src.indexOf("export async function setActiveYear"),
    src.indexOf("export async function createYear")
  );
  assert.ok(/isRehearsalYear\(year\)/.test(fn), "setActiveYear no longer refuses it");
  assert.ok(
    fn.indexOf("isRehearsalYear(year)") < fn.indexOf("{ currentYear: year"),
    "the refusal must come before the write"
  );
});

check("The year switch and the year list read the live year, not this request's", () => {
  // Inside a rehearsal `getTournamentYear()` answers 2099. This is the one
  // screen where the chrome must not lie — it is where a year is switched.
  const src = code("lib/system-admin.ts");
  const list = src.slice(
    src.indexOf("export async function listYears"),
    src.indexOf("export async function setActiveYear")
  );
  assert.ok(/getLiveTournamentYear\(\)/.test(list), "listYears marks the rehearsal active");
  const set = src.slice(
    src.indexOf("export async function setActiveYear"),
    src.indexOf("export async function createYear")
  );
  assert.ok(/const previous = await getLiveTournamentYear\(\)/.test(set), "setActiveYear's previous");
});

check("archiveYear refuses the rehearsal year", () => {
  // `listArchivedYears()` is the public's only cross-year read and selects on
  // meta/archive. Refusing here is what makes the containment structural.
  const src = code("lib/system-admin.ts");
  const fn = src.slice(src.indexOf("export async function archiveYear"));
  assert.ok(/isRehearsalYear\(year\)/.test(fn), "archiveYear no longer refuses it");
  assert.ok(
    fn.indexOf("isRehearsalYear(year)") < fn.indexOf("participantCount:"),
    "the refusal must come before the snapshot is built"
  );
});

check("createYear refuses to copy out of a rehearsal", () => {
  const src = code("lib/system-admin.ts");
  const fn = src.slice(
    src.indexOf("export async function createYear"),
    src.indexOf("// ─────────────────────────────────────────────────────────────────────────────\n// Publishing")
  );
  assert.ok(/isRehearsalYear\(copyFrom\)/.test(fn), "a rehearsal's config can be laundered into a real year");
});

check("getPastRosters skips the rehearsal year", () => {
  // The only reader in the app that crosses years without a publish gate, and
  // the only place a rehearsal could reach somebody who is not the organizer:
  // it shows a real dojo rep their own club's confirmed entries from every year
  // that exists.
  const src = code("lib/dojo-portal.ts");
  const fn = src.slice(src.indexOf("export async function getPastRosters"));
  assert.ok(/listYears\(\)/.test(fn), "getPastRosters no longer walks the years");
  assert.ok(
    /!isRehearsalYear\(y\)/.test(fn.slice(0, fn.indexOf("for (const pastYear"))),
    "a rehearsal roster can reach a real dojo rep's Past years tab"
  );
});

check("Every page tree that can be entered in a rehearsal carries the bar", () => {
  // The cookie is not scoped to a path, so once it is set *every* tree renders
  // the rehearsal year. A tree without the bar is a screen that silently shows
  // a different tournament — which is the whole failure this guards.
  const trees = [
    "app/admin/layout.tsx",
    "app/(program)/layout.tsx",
    "app/page.tsx",
    "app/register/layout.tsx",
    "app/print/layout.tsx",
    "app/score/layout.tsx",
  ];
  for (const tree of trees) {
    assert.ok(/<RehearsalBar/.test(code(tree)), `${tree} does not render the bar`);
  }
});

check("The reset script names no year of its own", () => {
  // It deletes a tree. A literal that drifted from the app's constant would
  // either delete the wrong year or delete nothing while reporting success.
  const src = readFileSync(new URL("./rehearsal-reset.mjs", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.ok(/import \{ REHEARSAL_YEAR \}/.test(src), "the reset script retypes the year");
  assert.ok(!/["'`]20\d\d["'`]/.test(src), "a year literal appears in the reset script");
  assert.ok(/currentYear/.test(src), "the reset script does not check the live year");
});

// ── The money boundary ──────────────────────────────────────────────────────

check("A rehearsal cart is sandbox on both sides of the flip", () => {
  // The whole point: after PAYPAL_ENV flips to live, a rehearsal must still
  // reach the sandbox rather than a real card reader.
  assert.equal(paypalEnvForYear(REHEARSAL_YEAR, "sandbox"), "sandbox");
  assert.equal(paypalEnvForYear(REHEARSAL_YEAR, "live"), "sandbox");
});

check("A real cart follows the configured gateway and is never forced to sandbox", () => {
  // The other direction, which would be worse in a quieter way: a real payment
  // silently taken through a fake gateway looks like it succeeded.
  for (const year of ["2024", "2025", "2026", "2027"]) {
    assert.equal(paypalEnvForYear(year, "live"), "live", year);
    assert.equal(paypalEnvForYear(year, "sandbox"), "sandbox", year);
  }
});

check("A real year cannot be paid while the deployment is on sandbox", () => {
  /**
   * The state this exists to catch is the quiet one: four days before a
   * registration window opened, `PAYPAL_ENV` was still "sandbox". Nothing was
   * misconfigured — the sandbox credentials are real credentials, so the
   * checkout page rendered working PayPal buttons that would have taken a
   * registrant with a real card to sandbox.paypal.com.
   *
   * `paypalEnvForYear` cannot catch it: sandbox *is* the honest answer to
   * "which gateway is configured". This is the separate question of whether
   * there is one worth using.
   */
  for (const year of ["2024", "2025", "2026", "2027"]) {
    assert.equal(mayTakePayment(year, "sandbox"), false, `${year} on sandbox`);
    assert.equal(mayTakePayment(year, "live"), true, `${year} on live`);
  }
});

check("The rehearsal year can always be paid, on both sides of the flip", () => {
  // Fake money through a fake gateway is the entire point of it, so the guard
  // above must never reach the rehearsal.
  assert.equal(mayTakePayment(REHEARSAL_YEAR, "sandbox"), true);
  assert.equal(mayTakePayment(REHEARSAL_YEAR, "live"), true);
});

check("Both halves of the money path ask the guard, not just the page", () => {
  // A page that hides the button is a suggestion; the route is the rule. If
  // create-order stops asking, a crafted POST reaches the gateway anyway.
  const route = readFileSync(
    new URL("../src/app/api/payments/create-order/route.ts", import.meta.url),
    "utf8"
  );
  assert.ok(/mayTakePayment\(/.test(route), "create-order must refuse before an order exists");
  const page = readFileSync(
    new URL("../src/app/register/checkout/[cartId]/page.tsx", import.meta.url),
    "utf8"
  );
  assert.ok(/mayTakePayment\(/.test(page), "the checkout page must say so rather than draw buttons");
});

check("The webhook refuses a cart that settles on another gateway", () => {
  // The function body, not the file: the import block names every one of these
  // and sits above all of them, so a positional check over the whole file
  // measures nothing. Same trap as the four this script's first draft hit.
  const src = code("app/api/payments/webhook/handle.ts");
  const fn = src.slice(src.indexOf("export async function handlePayPalWebhook"));
  assert.ok(/paypalEnvForYear\(year, configuredEnv\(\)\)/.test(fn), "no environment check");
  assert.ok(/expected !== env/.test(fn), "the environment check does not refuse");
  // After verification — an unverified body must not be trusted — and before
  // the cart is loaded, because it is not this route's to touch.
  assert.ok(
    fn.indexOf("verifyWebhook(") < fn.indexOf("expected !== env"),
    "the environment is checked before the signature"
  );
  assert.ok(
    fn.indexOf("expected !== env") < fn.indexOf("getCartWithRegistrations("),
    "the cart is loaded before the environment is checked"
  );
});

check("Both webhook routes share one handler", () => {
  // Two files with the same ninety lines of amount-checking is the trap.
  // Each route may only route.
  for (const path of ["app/api/payments/webhook/route.ts", "app/api/payments/webhook/sandbox/route.ts"]) {
    const src = code(path);
    assert.ok(/handlePayPalWebhook\(request, /.test(src), `${path} does not delegate`);
    assert.ok(!/markCartPaid/.test(src), `${path} settles a cart itself`);
  }
  assert.ok(/handlePayPalWebhook\(request, "sandbox"\)/.test(code("app/api/payments/webhook/sandbox/route.ts")));
});

check("Creating and capturing pick the gateway from the cart's year, not the body", () => {
  for (const path of ["app/api/payments/create-order/route.ts", "app/api/payments/capture/route.ts"]) {
    const src = code(path);
    assert.ok(/paypalEnvForYear\(year, configuredEnv\(\)\)/.test(src), `${path} does not choose one`);
  }
});

check("The sandbox credentials never fall back to the configured ones", () => {
  // A fallback is precisely how a rehearsal cart would reach the live gateway.
  const src = code("lib/paypal.ts");
  const fn = src.slice(src.indexOf("export function paypalConfig"), src.indexOf("export type PayPalResult"));
  assert.ok(/PAYPAL_SANDBOX_CLIENT_ID/.test(fn), "no separate sandbox credentials");
  assert.ok(/if \(!clientId \|\| !clientSecret\) return null;/.test(fn), "missing credentials do not refuse");
  assert.ok(!/\?\?\s*process\.env\.PAYPAL_CLIENT_ID/.test(fn), "sandbox falls back to the configured id");
});

// ── The dry run: reads only ───────────────────────────────────

check("Quoting can name a window; creating a cart cannot", () => {
  // The whole boundary of the two functions are twenty lines
  // apart in the same file. A cart priced against a window that is not open is
  // a registration sold at a price nobody was offering.
  const src = code("lib/registration.ts");
  const quote = src.slice(
    src.indexOf("export async function quoteRegistrationCart"),
    src.indexOf("export async function createRegistrationCart")
  );
  const create = src.slice(src.indexOf("export async function createRegistrationCart"));
  assert.ok(/asWindowId\?: string/.test(quote), "the quote cannot price against a window");
  assert.ok(/pricingDate\(window, today\(\)\)/.test(quote), "the quote does not clamp into it");
  assert.ok(!/asWindowId/.test(create), "createRegistrationCart accepts a window");
  // How it actually refuses, which is not `activeWindow` directly: it prices
  // against the server's own date, and `priceCart` hands back a null windowId
  // when nothing is open. Pinning the real gate rather than a plausible one.
  assert.ok(
    /const date = today\(\);/.test(create),
    "createRegistrationCart no longer prices against the server's own date"
  );

  // The refusal itself moved into `buildRegistration` when dojo entry became a
  // second caller of it. Same gate, one copy, now pinned where it lives — and
  // the stronger property is pinned with it: that function takes **no window**
  // at all, so no caller can price a real cart against one that is not open.
  const build = code("lib/registration-build.ts");
  assert.ok(
    /if \(!priced\.windowId\) return fail/.test(build),
    "buildRegistration no longer refuses a cart priced outside every window"
  );
  assert.ok(!/asWindowId|windowId:/.test(build.slice(0, build.indexOf("export function buildRegistration"))),
    "buildRegistration's context accepts a window id");
});

check("Every path that creates a real registration shares one set of rules", () => {
  // The reason `registration-build.ts` exists. Two copies of the guardian rule,
  // the division hold and the exam admission would disagree the first time one
  // was corrected — and the disagreement would be silent, because each path has
  // its own tests passing against its own copy.
  const create = code("lib/registration.ts");
  /*
   * The dojo path's own write lives in `lib/dojo-batch.ts`, not in
   * `lib/dojo-portal-writes/entries.ts`, since an organizer gained the ability
   * to enter a roster *for* a club — see the note there. `createDojoEntry` is
   * now a guard and a delegation, so the rules are checked where they are
   * actually applied, and the delegation itself is asserted below so this
   * cannot start passing because the two drifted apart.
   */
  const dojo = code("lib/dojo-batch.ts");
  const portal = code("lib/dojo-portal-writes/entries.ts");
  assert.ok(
    /enterDojoBatch\(/.test(portal),
    "createDojoEntry no longer delegates to the shared batch write"
  );
  for (const [name, src] of [["createRegistrationCart", create], ["enterDojoBatch", dojo]]) {
    assert.ok(/buildRegistration\(/.test(src), `${name} does not go through buildRegistration`);
    assert.ok(
      !/admitToShinsa\(/.test(src),
      `${name} admits its own exam entries rather than sharing the rule`
    );
    assert.ok(
      !/divisionHold\(/.test(src),
      `${name} decides its own division hold rather than sharing the rule`
    );
  }
});

check("Only a staff session may name a window", () => {
  const src = code("app/register/actions.ts");
  const fn = src.slice(
    src.indexOf("export async function quoteAction"),
    src.indexOf("export async function submitRegistrationAction")
  );
  assert.ok(/guard\.session\.staff/.test(fn), "the window is honoured for anybody");
  assert.ok(/asStaff/.test(fn), "no staff check gates the window");
  // And the submit takes none at all.
  const submit = src.slice(src.indexOf("export async function submitRegistrationAction"));
  assert.ok(!/asWindowId/.test(submit), "submitting accepts a window");
});

// ── The date preview, and the four writes it must never reach ──────────────

check("Only admin and above may preview a date", () => {
  assert.equal(resolvePreviewDate("admin", "2026-02-03"), "2026-02-03");
  for (const role of ["staff", "viewer", "superadmin", undefined, null, "", "registrant"]) {
    assert.equal(resolvePreviewDate(role, "2026-02-03"), null, JSON.stringify(role));
  }
});

check("Only a real calendar day resolves", () => {
  // Dates are "YYYY-MM-DD" strings everywhere in this app and are compared
  // lexicographically, so a malformed one would compare against real ones with
  // results nobody could predict.
  for (const bad of [
    "2026-9-1", "26-09-01", "2026/09/01", "2026-02-03T00:00", " 2026-02-03",
    "2026-13-01", "2026-02-31", "2026-00-10", "2026-09-00", "", "today", 20260901, null, {},
  ]) {
    assert.equal(resolvePreviewDate("admin", bad), null, JSON.stringify(bad));
  }
  // And a leap day that is real, against one that is not.
  assert.equal(resolvePreviewDate("admin", "2028-02-29"), "2028-02-29");
  assert.equal(resolvePreviewDate("admin", "2026-02-29"), null);
});

check("No write path can see a preview date", () => {
  /*
   * The sharpest edge in the whole design. The trap was lowering
   * `session.staff.role` at the source so everything follows; here it is
   * overriding `today()`. Four call sites must never see one:
   *
   *   - createRegistrationCart's date — twenty lines below the quote's
   *   - `signedOn` on the door's paper waiver: a preview date falsifies a
   *     legal record
   *   - withdrawalPolicy: decides whether money goes back
   *   - what an edit is priced against
   */
  for (const path of [
    "lib/registration.ts",
    "lib/registration-door.ts",
    "lib/registration-edit.ts",
    "lib/registration-desk.ts",
    "lib/registration-changes.ts",
    "lib/pricing",
  ].flatMap(sourcesOf)) {
    const src = code(path);
    assert.ok(!/previewDate|displayDate/.test(src), `${path} reads a preview date`);
  }
});

check("today() itself is untouched", () => {
  // Everything above rests on this: `today()` answers the real date and knows
  // nothing about cookies or sessions.
  const src = code("lib/dates.ts");
  assert.ok(/export function today\(/.test(src), "today() is gone");
  assert.ok(!/preview|cookie|session/i.test(src), "today() has learned about a preview");
});

check("Only presentation reads the preview date, through one helper", () => {
  const readers = [
    "app/page.tsx",
    "app/(program)/layout.tsx",
    "app/register/page.tsx",
  ];
  for (const path of readers) {
    assert.ok(/displayDate\(\)/.test(code(path)), `${path} does not follow the preview`);
  }
  // And the resolver is the same shape as the rehearsal's: cheapest check first.
  const session = code("lib/rehearsal-session.ts");
  const fn = session.slice(session.indexOf("export async function previewDate"));
  assert.ok(
    fn.indexOf("cookies()") < fn.indexOf("getSession()"),
    "the expensive check runs before the cheap one"
  );
});

check("The date cookie is httpOnly and expires with the other previews", () => {
  const src = code("app/admin/settings/preview-date-actions.ts");
  assert.ok(/httpOnly: true/.test(src), "the date cookie is readable from script");
  assert.ok(/maxAge: PREVIEW_MAX_AGE_SECONDS/.test(src), "it does not expire with the others");
  assert.ok(/resolvePreviewDate\(/.test(src), "the action does not re-check the value");
  assert.ok(PREVIEW_DATE_COOKIE === "preview_date");
});

// ── Nothing here is a guard ─────────────────────────────────────────────────

check("No security guard consults the rehearsal", () => {
  // The regression that would otherwise pass every test: a rehearsal that could
  // grant something would not look wrong on screen.
  for (const path of ["lib/roles.ts", "lib/dojo-portal-guard.ts", "lib/cart-access.ts", "lib/session.ts"]) {
    assert.ok(!/rehearsal/i.test(read(path)), `${path} imports the rehearsal`);
  }
});

check("The pure half stays pure", () => {
  const src = read("lib/rehearsal.ts");
  assert.ok(!/next\/headers|firebase|server-only/.test(src), "lib/rehearsal.ts reached for a request");
});

check("Only the session half reads the cookie", () => {
  const src = code("lib/rehearsal-session.ts");
  assert.ok(/cookies\(\)/.test(src), "the session half no longer reads a cookie");
  assert.ok(/getSession\(\)/.test(src), "the cookie is trusted without a session");
  // No cookie means no session lookup — every public request in the year.
  assert.ok(
    src.indexOf("cookies()") < src.indexOf("getSession()"),
    "the expensive check runs before the cheap one"
  );
});

check("The cookie is httpOnly and expires with the other previews", () => {
  const src = readFileSync(
    new URL("../src/app/admin/settings/rehearsal-actions.ts", import.meta.url),
    "utf8"
  );
  assert.ok(/httpOnly: true/.test(src), "the cookie is readable from script");
  assert.ok(
    /maxAge: PREVIEW_MAX_AGE_SECONDS/.test(src),
    "the rehearsal must expire on the same constant as the other previews"
  );
  assert.equal(PREVIEW_MAX_AGE_SECONDS, 60 * 60 * 2);
  assert.ok(src.includes(REHEARSAL_COOKIE) || /REHEARSAL_COOKIE/.test(src));
});

check("Entering a rehearsal is written to the live year's audit log", () => {
  // Under the live year deliberately, so the record of who rehearsed and when
  // survives the reset that drops the rehearsal tree.
  const src = readFileSync(
    new URL("../src/app/admin/settings/rehearsal-actions.ts", import.meta.url),
    "utf8"
  );
  assert.ok(/recordAudit\(/.test(src), "entering a rehearsal is not audited");
  assert.ok(/getLiveTournamentYear\(\)/.test(src), "the audit entry lands in the rehearsal year");
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:rehearsal — ${passed} checks passed`);
