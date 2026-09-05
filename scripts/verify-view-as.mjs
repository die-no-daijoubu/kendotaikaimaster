/**
 * Checks that a preview can never grant anything.
 *
 *   npm run verify:view-as
 *
 * Pure — no server, no Firestore, no cookies. Every function in `lib/view-as.ts`
 * decides what is *drawn*; this file's job is to pin the boundary between that
 * and what is *allowed*, because the failure mode is silent. A preview that
 * accidentally raises a role does not look wrong on screen — it looks like the
 * feature working.
 *
 * The rules being held:
 *
 * - Only the top role may preview, only downwards, and never into the top role.
 *   That role is `admin`; the rule is "the top of the ladder" rather than a
 *   particular name.
 * - A malformed, unknown or hostile cookie resolves to "no preview", never to
 *   something in between.
 * - The publish preview forces switches **on** and never off, and does nothing
 *   at all for a caller the server did not authorize.
 *
 * Designed in
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { PUBLIC_SURFACES } from "@/lib/publication";
import {
  effectiveRole,
  parsePreviewSwitches,
  previewIsChanging,
  previewPublished,
  PREVIEWABLE_ROLES,
  PREVIEWABLE_SWITCHES,
  resolveViewAsRole,
} from "@/lib/view-as";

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

const ROLES = ["admin", "staff", "viewer"];

// ── Who may preview, and as what ────────────────────────────────────────────

check("An admin may preview each role below them", () => {
  for (const role of PREVIEWABLE_ROLES) {
    assert.equal(resolveViewAsRole("admin", role), role, `as ${role}`);
  }
  assert.deepEqual([...PREVIEWABLE_ROLES], ["staff", "viewer"], "everything below the top");
});

check("Nobody below admin may preview at all", () => {
  for (const real of ["staff", "viewer"]) {
    for (const wanted of ROLES) {
      assert.equal(resolveViewAsRole(real, wanted), null, `${real} → ${wanted}`);
    }
  }
});

check("Preview can never raise — the top role is not previewable by anyone", () => {
  for (const real of ROLES) {
    assert.equal(resolveViewAsRole(real, "admin"), null, `${real} → admin`);
  }
  assert.ok(!PREVIEWABLE_ROLES.includes("admin"));
});

check("A removed role is junk, not a role above the top one", () => {
  // A removed role must grant nothing. A cookie or a Firestore document
  // naming one must be junk, in both
  // directions — it is neither a real role that may preview nor one that may
  // be previewed as.
  assert.equal(resolveViewAsRole("superadmin", "viewer"), null, "cannot preview");
  assert.equal(resolveViewAsRole("admin", "superadmin"), null, "cannot be previewed as");
  assert.ok(!PREVIEWABLE_ROLES.includes("superadmin"));
});

check("Previewing your own role is not a preview", () => {
  assert.equal(resolveViewAsRole("admin", "admin"), null);
});

check("A malformed cookie is no preview, never a partial one", () => {
  for (const junk of [undefined, null, "", " ", "ADMIN", "staff,viewer", 42, {}, [], "root"]) {
    assert.equal(resolveViewAsRole("admin", junk), null, `junk: ${JSON.stringify(junk)}`);
  }
});

check("effectiveRole falls back to the real role and never inverts it", () => {
  assert.equal(effectiveRole("admin", null), "admin");
  assert.equal(effectiveRole("admin", "viewer"), "viewer");
  assert.equal(effectiveRole("viewer", null), "viewer");
});

// ── The publish preview ─────────────────────────────────────────────────────

const allOff = {
  participants: false,
  shinpan: false,
  schedule: false,
  brackets: false,
  scores: false,
  results: false,
};

check("Switch names parse, and anything unrecognised is dropped", () => {
  assert.deepEqual(parsePreviewSwitches("brackets,results"), ["brackets", "results"]);
  assert.deepEqual(parsePreviewSwitches("brackets, results"), ["brackets", "results"]);
  assert.deepEqual(parsePreviewSwitches("brackets,teamRostersConfirmed"), ["brackets"]);
  assert.deepEqual(parsePreviewSwitches("nonsense"), []);
  assert.deepEqual(parsePreviewSwitches(""), []);
  assert.deepEqual(parsePreviewSwitches(null), []);
  assert.deepEqual(parsePreviewSwitches(42), []);
});

check("Parsed switches come back in the canonical order, not the cookie's", () => {
  // So the banner reads the same however the cookie was written.
  assert.deepEqual(parsePreviewSwitches("results,brackets"), ["brackets", "results"]);
});

check("teamRostersConfirmed is not previewable — it publishes no page", () => {
  assert.ok(!PREVIEWABLE_SWITCHES.includes("teamRostersConfirmed"));
  const out = previewPublished({ ...allOff }, parsePreviewSwitches("teamRostersConfirmed"), true);
  assert.deepEqual(out, allOff);
});

check("An unauthorized caller sees the real switches, cookie or not", () => {
  // The property that makes the cookie harmless in a stranger's browser.
  const out = previewPublished(allOff, ["brackets", "results"], false);
  assert.deepEqual(out, allOff);
});

check("An authorized preview forces the named switches on", () => {
  const out = previewPublished(allOff, ["brackets"], true);
  assert.equal(out.brackets, true);
  assert.equal(out.results, false);
  assert.equal(out.schedule, false);
});

check("Every previewable switch is a public surface, and every surface is previewable", () => {
  // The picker labels them from `PUBLIC_SURFACE_LABEL`, so a switch that is not
  // a surface would be offered with no name on it.
  assert.deepEqual([...PREVIEWABLE_SWITCHES].sort(), [...PUBLIC_SURFACES].sort());
});

check("Previewing scores forces scores and nothing else", () => {
  // Deliberate, and the note argues it: scores shows nothing without brackets,
  // and the honest preview of "scores on, brackets off" is an empty menu. This
  // function must not quietly fix the organizer's selection, or it becomes the
  // one place that disagrees with `divisionVisibility` about what a switch does.
  const out = previewPublished(allOff, ["scores"], true);
  assert.equal(out.scores, true);
  assert.equal(out.brackets, false);
});

check("Preview forces on and never off", () => {
  const allOn = {
    participants: true,
    shinpan: true,
    schedule: true,
    brackets: true,
    scores: true,
    results: true,
  };
  for (const s of PREVIEWABLE_SWITCHES) {
    const out = previewPublished(allOn, [s], true);
    assert.deepEqual(out, allOn, `${s} must not be turned off`);
  }
});

check("Preview does not mutate the switches it was handed", () => {
  const original = { ...allOff };
  previewPublished(original, ["brackets"], true);
  assert.deepEqual(original, allOff);
});

check("An empty preview is the real thing, by identity", () => {
  const published = { ...allOff };
  assert.equal(previewPublished(published, [], true), published);
});

check("The banner only claims a preview when something actually differs", () => {
  assert.equal(previewIsChanging(allOff, ["brackets"]), true);
  assert.equal(previewIsChanging({ ...allOff, brackets: true }, ["brackets"]), false);
  assert.equal(previewIsChanging(allOff, []), false);
});

// ── The dojo portal preview ─────────────────────────────────────────────────
//
// `requireDojo` and `requireDojoWrite` themselves need a request, so what is
// pinned here is the thing that would actually break silently: that every write
// goes through the strict guard. A write left on `requireDojo()` would work
// perfectly in every test and quietly accept a preview session.

check("Every dojo-portal write uses requireDojoWrite, not requireDojo", () => {
  // A directory. Reading one named file would silently stop
  // covering the other three.
  const dir = new URL("../src/lib/dojo-portal-writes/", import.meta.url);
  const src = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => readFileSync(new URL(f, dir), "utf8"))
    .join("\n");
  const strict = src.match(/requireDojoWrite\(\)/g)?.length ?? 0;
  const loose = src.match(/(?<!Write)requireDojo\(\)/g)?.length ?? 0;
  assert.equal(loose, 0, `${loose} write(s) still call requireDojo() and would accept a preview`);
  assert.ok(strict >= 9, `expected every write guarded, found ${strict}`);
});

check("requireDojoWrite refuses a read-only session", () => {
  // The one branch that makes the preview read-only. Read out of the source so
  // that deleting it fails here rather than in a hall.
  const src = readFileSync(new URL("../src/lib/dojo-portal-guard.ts", import.meta.url), "utf8");
  assert.ok(/export async function requireDojoWrite/.test(src));
  assert.ok(/if \(guard\.value\.readOnly\)/.test(src), "readOnly is not checked");
});

check("The portal's read side is unchanged — preview is allowed to read", () => {
  const src = readFileSync(new URL("../src/lib/dojo-portal.ts", import.meta.url), "utf8");
  assert.ok(/requireDojo\(\)/.test(src), "the read side should still use the permissive guard");
  assert.ok(!/requireDojoWrite/.test(src), "the read side must not refuse a preview");
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:view-as — ${passed} checks passed`);
