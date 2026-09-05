/**
 * Checks the changelog's renderer.
 *
 *   npm run verify:audit
 *
 * The audit collection was written to from the first commit and read by
 * nothing for a long while, so this renderer met all of that data at once. The
 * cases below are that data: 221 entries, 619 KB, **116 of them
 * `schedule.update`** from an editor that saves itself, `changes` entries whose
 * values are whole arrays, entries with no `to` key at all, and recorded changes
 * that are not changes.
 *
 * Every one of those was found by reading the collection rather than the type,
 * which is why they are asserted here rather than trusted.
 */
import assert from "node:assert/strict";

import {
  ACTOR_KIND_LABEL,
  diff,
  GROUP_LABEL,
  actionGroup,
  actionLabel,
  actionOptions,
  changeLines,
  collapseRuns,
  describeValue,
  fieldLabel,
  mergeChanges,
  matchesAuditFilter,
  NO_AUDIT_FILTER,
  parseAuditFilter,
  parseTarget,
  sameValue,
  stableStringify,
  targetLabel,
  whenLabel,
  RUN_WINDOW_MS,
} from "@/lib/audit-render";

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

// ── Comparing values ────────────────────────────────────────────────────────

check("object key order does not make two values different", () => {
  /**
   * The bug this fixes, taken verbatim from the log. A React component rebuilt
   * `pace` with its keys in a different order and `diff()` recorded a change,
   * so the log filled with entries recording nothing and the one real change in
   * an afternoon was buried among forty that were not.
   */
  const before = { enchoPct: 40, fullPct: 21, earlyPct: 39 };
  const after = { earlyPct: 39, fullPct: 21, enchoPct: 40 };
  assert.equal(sameValue(before, after), true);
  assert.deepEqual(diff({ pace: before }, { pace: after }), []);
});

check("a real change to the same keys is still a change", () => {
  assert.equal(sameValue({ a: 1 }, { a: 2 }), false);
  assert.equal(diff({ pace: { a: 1 } }, { pace: { a: 2 } }).length, 1);
});

check("array order is significant, because it always means something here", () => {
  // The order of schedule blocks on a court, of officials in the program, of
  // price items on the form.
  assert.equal(sameValue([1, 2], [2, 1]), false);
  assert.equal(sameValue([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "a" }]), false);
});

check("key order deep inside an array of objects is still ignored", () => {
  const a = [{ court: "A", order: 10 }, { court: "B", order: 20 }];
  const b = [{ order: 10, court: "A" }, { order: 20, court: "B" }];
  assert.equal(sameValue(a, b), true);
});

check("undefined, null and absent are told apart", () => {
  assert.equal(sameValue(undefined, null), false);
  assert.equal(sameValue(null, ""), false);
  assert.equal(sameValue(undefined, undefined), true);
  // An object with an undefined value equals one without the key: that is what
  // Firestore does on write, so treating them as different would report a change
  // every time a document was read back.
  assert.equal(sameValue({ a: 1, b: undefined }, { a: 1 }), true);
});

check("stableStringify is stable and does not crash on anything in the log", () => {
  assert.equal(stableStringify({ b: 1, a: 2 }), stableStringify({ a: 2, b: 1 }));
  assert.equal(stableStringify(undefined), "undefined");
  assert.equal(stableStringify(null), "null");
  assert.equal(stableStringify("x"), '"x"');
  assert.equal(stableStringify([]), "[]");
});

check("diff still reports a field that was removed", () => {
  const changes = diff({ note: "was here" }, {});
  assert.equal(changes.length, 1);
  assert.equal(changes[0].field, "note");
  assert.equal(changes[0].to, undefined);
});

// ── Naming what happened ───────────────────────────────────────────────────

check("every action seen in a real log has a written label", () => {
  // Read off a real collection. An unlabelled action renders as a
  // tidied path, which is legible but not English.
  const real = [
    "schedule.update",
    "bracket.generated",
    "bracket.swapped",
    "teams.saved",
    "settings.update",
    "match.scored",
    "officials.update",
    "brackets.generated-all",
    "pricing.items.update",
    "dojo.roster-link.issued",
    "dojo.roster-link.rotated",
    "settings.windows.update",
    "bracket.withdrawn",
    "bracket.published",
    "year.activated",
    "year.created",
    "shinpan.saved",
    "division.update",
  ];
  for (const action of real) {
    const label = actionLabel(action);
    assert.ok(label && label !== action, `${action} has no label`);
    assert.ok(GROUP_LABEL[actionGroup(action)], `${action} has no group`);
  }
});

check("everything the desk and the door write has a label too", () => {
  for (const action of [
    "registration.edited",
    "registration.cancelled",
    "registration.withdrawn",
    "registration.reinstated",
    "registration.team-assigned",
    "registration.created.door",
    "invoice.sent",
    "refund.recorded",
  ]) {
    assert.notEqual(actionLabel(action), action, action);
  }
});

check("an unknown action is tidied rather than left blank", () => {
  assert.equal(actionLabel("thing.some-action"), "Thing some action");
  assert.equal(actionGroup("thing.some-action"), "system");
  assert.ok(actionLabel(""));
});

check("cancelling and dropping do not read the same", () => {
  // The distinction the whole withdrawal model rests on. Two labels that both
  // said "Withdrawn" would make the log useless for answering "did we owe her a
  // refund?".
  assert.notEqual(actionLabel("registration.cancelled"), actionLabel("registration.withdrawn"));
  assert.match(actionLabel("registration.cancelled"), /refund/i);
  assert.match(actionLabel("registration.withdrawn"), /no refund/i);
});

check("the action filter is grouped and sorted, with no duplicates", () => {
  const groups = actionOptions(["schedule.update", "match.scored", "schedule.update", "invoice.sent"]);
  const flat = groups.flatMap((g) => g.actions.map((a) => a.value));
  assert.equal(flat.length, 3, "a repeated action appeared twice");
  assert.ok(groups.some((g) => g.group === "money"));
  assert.ok(groups.some((g) => g.group === "day"));
});

check("every actor kind has a label", () => {
  for (const kind of ["staff", "registrant", "dojo", "system"]) {
    assert.ok(ACTOR_KIND_LABEL[kind]);
  }
});

// ── Naming what it happened to ─────────────────────────────────────────────

check("a target splits into a collection and an id", () => {
  assert.deepEqual(parseTarget("registrations/abc123"), {
    collection: "registrations",
    id: "abc123",
  });
  assert.deepEqual(parseTarget("teams"), { collection: "teams", id: "" });
  // `meta/settings` and `meta/schedule` both appear in the log.
  assert.deepEqual(parseTarget("meta/schedule"), { collection: "meta", id: "schedule" });
});

check("a known id renders as a name", () => {
  const names = { "registrations/abc": "Kei Watanabe" };
  assert.equal(targetLabel("registrations/abc", names), "Kei Watanabe");
});

check("an unknown id degrades to a short id, never to nothing", () => {
  const label = targetLabel("registrations/abcdef123456", {});
  assert.match(label, /^Registration abcdef/);
  assert.ok(!label.includes("undefined"));
});

check("a config document is named by its own id, which is the meaningful part", () => {
  assert.equal(targetLabel("meta/schedule"), "Configuration · schedule");
  assert.equal(targetLabel("teams"), "Teams");
});

// ── Rendering a change ─────────────────────────────────────────────────────

check("a scalar renders as itself", () => {
  assert.equal(describeValue("Men's 3 Dan"), "Men's 3 Dan");
  assert.equal(describeValue(42), "42");
  assert.equal(describeValue(true), "yes");
  assert.equal(describeValue(false), "no");
});

check("absent renders as not set, and never as the word undefined", () => {
  // `diff()` writes `to: undefined` for a removed field and Firestore drops it,
  // so "absent" is a real third state that reaches this renderer.
  assert.equal(describeValue(undefined), "not set");
  assert.equal(describeValue(null), "none");
  assert.equal(describeValue(""), "empty");
  for (const value of [undefined, null, "", [], {}]) {
    assert.doesNotMatch(describeValue(value), /undefined|null|\[object/);
  }
});

check("a big array is counted, not printed", () => {
  // The whole point. The log's `schedule.update` entries carry a `blocks` array
  // of forty-odd objects in both `from` and `to`, which is what makes the
  // average entry 2.8 KB.
  const blocks = Array.from({ length: 43 }, (_, i) => ({ id: `blk-${i}`, court: "A", order: i }));
  assert.equal(describeValue(blocks), "43 items");
});

check("a list of plain strings is printed, because it is readable", () => {
  assert.equal(describeValue(["fri", "sat", "sun"]), "fri, sat, sun");
  assert.equal(describeValue([]), "nothing");
});

check("a small object renders as key/value pairs", () => {
  assert.equal(describeValue({ earlyPct: 39, fullPct: 21, enchoPct: 40 }), "earlyPct 39, fullPct 21, enchoPct 40");
});

check("nothing rendered is longer than the cell it goes in", () => {
  const long = { a: "x".repeat(200), b: "y".repeat(200) };
  assert.ok(describeValue(long).length <= 90, describeValue(long).length);
  assert.match(describeValue(long), /…$/);
});

check("field paths get labels, and already-labelled fields are left alone", () => {
  assert.equal(fieldLabel("blocks"), "Running order");
  assert.equal(fieldLabel("pace"), "How matches end");
  // Written by `describeChanges`, which already produces prose.
  assert.equal(fieldLabel("Individual division"), "Individual division");
  assert.equal(fieldLabel("Taking part as"), "Taking part as");
  // An unmapped camelCase path is split rather than shown raw.
  assert.equal(fieldLabel("someNestedThing"), "Some nested thing");
});

check("a change that is not a change is marked rather than hidden", () => {
  const lines = changeLines([
    { field: "pace", from: { a: 1, b: 2 }, to: { b: 2, a: 1 } },
    { field: "blocks", from: [1], to: [1, 2] },
  ]);
  assert.equal(lines[0].noop, true, "reordered keys are a no-op");
  assert.equal(lines[1].noop, false);
  // Shown, not dropped: somebody pressed save, and an empty row would look like
  // a rendering fault.
  assert.equal(lines.length, 2);
});

check("changeLines copes with no changes at all", () => {
  assert.deepEqual(changeLines(undefined), []);
  assert.deepEqual(changeLines([]), []);
});

// ── Folding the autosaves ──────────────────────────────────────────────────

const at = (minutesAgo, over = {}) => ({
  id: `e${minutesAgo}`,
  actor: "robin@example.org",
  actorKind: "staff",
  action: "schedule.update",
  target: "meta/schedule",
  createdAt: new Date(Date.UTC(2026, 7, 4, 21, 60 - minutesAgo, 0)).toISOString(),
  ...over,
});

check("consecutive identical saves fold into one row", () => {
  // The real shape: 116 of a log's 221 entries are `schedule.update`,
  // most of them seconds apart while somebody dragged divisions between courts.
  const rows = collapseRuns([at(0), at(1), at(2), at(3)]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].count, 4);
  assert.equal(rows[0].ids.length, 4, "every id is kept, so the row can be opened");
  assert.equal(rows[0].id, "e0", "the row is the newest of the run");
  assert.equal(rows[0].oldestAt, at(3).createdAt);
});

check("a gap longer than the window starts a new row", () => {
  const rows = collapseRuns([at(0), at(1), at(90), at(91)]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].count, 2);
  assert.equal(rows[1].count, 2);
});

check("a different actor, action or target never folds together", () => {
  assert.equal(collapseRuns([at(0), at(1, { actor: "someone@else.org" })]).length, 2);
  assert.equal(collapseRuns([at(0), at(1, { action: "settings.update" })]).length, 2);
  assert.equal(collapseRuns([at(0), at(1, { target: "meta/settings" })]).length, 2);
});

check("an ordinary entry is a row of one", () => {
  const rows = collapseRuns([at(0, { action: "registration.edited" })]);
  assert.equal(rows[0].count, 1);
  assert.equal(rows[0].oldestAt, rows[0].createdAt);
  assert.deepEqual(rows[0].ids, [rows[0].id]);
});

check("folding never loses an entry", () => {
  const entries = [at(0), at(1), at(40), at(41), at(200, { action: "teams.saved" })];
  const rows = collapseRuns(entries);
  assert.equal(
    rows.reduce((sum, r) => sum + r.count, 0),
    entries.length
  );
  assert.equal(rows.flatMap((r) => r.ids).length, entries.length);
});

check("folding keeps newest-first order", () => {
  const rows = collapseRuns([at(0), at(50), at(120)]);
  const times = rows.map((r) => r.createdAt);
  assert.deepEqual([...times].sort().reverse(), times);
});

check("an unparseable timestamp does not swallow the next entry", () => {
  // A hand-written or migrated document should not make two rows into one.
  const rows = collapseRuns([at(0, { createdAt: "not a date" }), at(1)]);
  assert.equal(rows.length, 2);
});

check("the fold window is ten minutes", () => {
  assert.equal(RUN_WINDOW_MS, 600_000);
  assert.equal(collapseRuns([at(0), at(9)]).length, 1);
  assert.equal(collapseRuns([at(0), at(11)]).length, 2);
});

// ── Filtering ──────────────────────────────────────────────────────────────

const entry = (over = {}) => ({
  id: "x1",
  actor: "robin@example.org",
  actorKind: "staff",
  action: "registration.edited",
  target: "registrations/abc",
  note: "Owes a further $18.00.",
  createdAt: "2026-08-05T14:00:00.000Z",
  ...over,
});

check("no filter matches everything", () => {
  assert.equal(matchesAuditFilter(entry(), NO_AUDIT_FILTER), true);
});

check("actor, action and target each narrow exactly", () => {
  assert.equal(
    matchesAuditFilter(entry(), { ...NO_AUDIT_FILTER, actor: "robin@example.org" }),
    true
  );
  assert.equal(matchesAuditFilter(entry(), { ...NO_AUDIT_FILTER, actor: "other@x.org" }), false);
  assert.equal(
    matchesAuditFilter(entry(), { ...NO_AUDIT_FILTER, action: "registration.edited" }),
    true
  );
  assert.equal(matchesAuditFilter(entry(), { ...NO_AUDIT_FILTER, action: "teams.saved" }), false);
  assert.equal(
    matchesAuditFilter(entry(), { ...NO_AUDIT_FILTER, target: "registrations/abc" }),
    true
  );
  assert.equal(
    matchesAuditFilter(entry(), { ...NO_AUDIT_FILTER, target: "registrations/zzz" }),
    false
  );
});

check("a group filter catches every action in that group", () => {
  const money = { ...NO_AUDIT_FILTER, group: "money" };
  assert.equal(matchesAuditFilter(entry({ action: "refund.recorded" }), money), true);
  assert.equal(matchesAuditFilter(entry({ action: "invoice.sent" }), money), true);
  assert.equal(matchesAuditFilter(entry({ action: "schedule.update" }), money), false);
});

check("search reaches the resolved name, not only the stored id", () => {
  // What makes the screen usable: nobody searches for `registrations/abc`.
  const filter = { ...NO_AUDIT_FILTER, search: "watanabe" };
  assert.equal(matchesAuditFilter(entry(), filter, "Kei Watanabe"), true);
  assert.equal(matchesAuditFilter(entry(), filter), false);
});

check("search also reaches the note, which is where a reason lives", () => {
  const filter = { ...NO_AUDIT_FILTER, search: "18.00" };
  assert.equal(matchesAuditFilter(entry(), filter), true);
});

check("search matches the label as well as the raw action", () => {
  assert.equal(
    matchesAuditFilter(entry(), { ...NO_AUDIT_FILTER, search: "registration changed" }),
    true
  );
});

check("a bogus group is ignored rather than matching nothing", () => {
  const parsed = parseAuditFilter(new URLSearchParams({ group: "nonsense" }));
  assert.equal(parsed.group, "");
  assert.equal(matchesAuditFilter(entry(), parsed), true);
});

check("filters parse from a URL and from a params object alike", () => {
  const fromUrl = parseAuditFilter(
    new URLSearchParams({ actor: "a@b.c", action: "teams.saved", q: "hello", target: "teams" })
  );
  assert.equal(fromUrl.actor, "a@b.c");
  assert.equal(fromUrl.action, "teams.saved");
  assert.equal(fromUrl.search, "hello");
  assert.equal(fromUrl.target, "teams");

  const fromObject = parseAuditFilter({ actor: ["a@b.c"], q: undefined });
  assert.equal(fromObject.actor, "a@b.c");
  assert.equal(fromObject.search, "");
});

// ── When ───────────────────────────────────────────────────────────────────

check("recent times are relative and old ones are dates", () => {
  // An arbitrary "now" the cases below are relative to, not a date anything
  // happened on — leave it alone if you are ever correcting dates in this repo.
  const now = Date.parse("2026-08-07T12:00:00.000Z");
  assert.equal(whenLabel("2026-08-07T11:59:40.000Z", now), "just now");
  assert.equal(whenLabel("2026-08-07T11:30:00.000Z", now), "30 minutes ago");
  assert.equal(whenLabel("2026-08-07T06:00:00.000Z", now), "6 hours ago");
  assert.equal(whenLabel("2026-08-06T11:00:00.000Z", now), "yesterday");
  assert.equal(whenLabel("2026-08-02T11:00:00.000Z", now), "5 days ago");
  // Beyond a fortnight, sliced off the ISO string rather than parsed — a Date
  // would render the wrong day for anybody east or west of the server.
  assert.equal(whenLabel("2026-01-05T11:00:00.000Z", now), "2026-01-05");
});

check("a broken timestamp renders as itself rather than as NaN", () => {
  assert.equal(whenLabel("not a date"), "not a date");
});

// ── One sitting, one entry ──────────────────────────────────────────────────

check("a sitting's diffs fold into the whole change, not the last drag", () => {
  // The schedule grid saves itself a second and a half after each drag, so
  // every entry is a diff against the state a moment ago. Taking the last one
  // would say a nine-hour day was rearranged by one block — wrong rather than
  // merely noisy, which is worse than the 116 entries it replaces.
  const first = [{ field: "blocks", from: [], to: ["a"] }];
  const second = [{ field: "blocks", from: ["a"], to: ["a", "b"] }];
  assert.deepEqual(mergeChanges(first, second), [
    { field: "blocks", from: [], to: ["a", "b"] },
  ]);
});

check("a field changed in a later save joins the same entry", () => {
  const earlier = [{ field: "blocks", from: [], to: ["a"] }];
  const later = [{ field: "startsAt", from: "09:00", to: "08:30" }];
  assert.deepEqual(mergeChanges(earlier, later), [
    { field: "blocks", from: [], to: ["a"] },
    { field: "startsAt", from: "09:00", to: "08:30" },
  ]);
});

check("a field put back where it started drops out of the entry", () => {
  // Dragging a division to court C and back again is not a change, however
  // many saves it took to do it.
  const there = [{ field: "startsAt", from: "09:00", to: "08:30" }];
  const back = [{ field: "startsAt", from: "08:30", to: "09:00" }];
  assert.deepEqual(mergeChanges(there, back), []);
});

check("merging into nothing is just the new change", () => {
  const only = [{ field: "blocks", from: [], to: ["a"] }];
  assert.deepEqual(mergeChanges(undefined, only), only);
  assert.deepEqual(mergeChanges(only, undefined), only);
  assert.deepEqual(mergeChanges(undefined, undefined), []);
});

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-audit: ${passed} checks passed`);
