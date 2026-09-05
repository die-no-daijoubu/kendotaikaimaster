/**
 * The order a dojo's roster is read in.
 *
 *   npm run verify:roster
 *
 * An ordering looks right until it is wrong about somebody, and then it is
 * wrong in front of the person whose name it misfiled. These assert the three
 * things that go wrong silently: sorting a composed name by its first word,
 * sorting a rank as text, and a tie that reshuffles on every render.
 */
import assert from "node:assert/strict";

import {
  compareByName,
  compareEntrants,
  nextSort,
  sortEntrants,
  DEFAULT_DIRECTION,
} from "@/lib/roster-sort";
import { collectDojoChanges, isImportant, unseenChangeCount } from "@/lib/dojo-changes";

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

/** An entrant shaped the way `getPortalView` returns one. */
function person(firstName, lastName, extra = {}) {
  return {
    registrationId: `${firstName}-${lastName}`.toLowerCase(),
    name: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    ...extra,
  };
}

const names = (list) => list.map((e) => e.name);
const BY_NAME = { key: "name", direction: "asc" };

// ── Surname, not given name ─────────────────────────────────────────────────

check("sorts by surname, not by the first word of the composed name", () => {
  // The whole of the 2026-08-23 report. Sorted on `name` these come out
  // Aya, Kenji, Yuki — which is alphabetical by given name and looks correct
  // right up until somebody goes looking for Watanabe under W.
  const roster = [
    person("Yuki", "Abe"),
    person("Aya", "Watanabe"),
    person("Kenji", "Nakamura"),
  ];
  assert.deepEqual(names(sortEntrants(roster, BY_NAME)), [
    "Yuki Abe",
    "Kenji Nakamura",
    "Aya Watanabe",
  ]);
});

check("a shared surname falls through to the given name", () => {
  const roster = [person("Yuki", "Oda"), person("Aya", "Oda"), person("Kenji", "Oda")];
  assert.deepEqual(names(sortEntrants(roster, BY_NAME)), ["Aya Oda", "Kenji Oda", "Yuki Oda"]);
});

check("a macron sorts with its plain form, not away from it", () => {
  // Ōta and Ota are the same family writing their name two ways, sometimes on
  // two forms in two years. Filing them apart is a rep concluding somebody
  // never registered.
  const roster = [person("Kenji", "Ozawa"), person("Aya", "Ōta"), person("Yuki", "Ota")];
  // The two Otas land together and order by given name — Ōta is not sorted to
  // the far side of the alphabet. Ozawa follows both.
  assert.deepEqual(names(sortEntrants(roster, BY_NAME)), ["Aya Ōta", "Yuki Ota", "Kenji Ozawa"]);
});

check("a missing surname falls back to the whole name rather than throwing", () => {
  const roster = [
    { registrationId: "x", name: "(no name)" },
    person("Aya", "Watanabe"),
    person("Yuki", "Abe"),
  ];
  // Sorts somewhere deterministic; the point is that it does not throw and
  // does not lose the row.
  assert.equal(sortEntrants(roster, BY_NAME).length, 3);
  assert.ok(names(sortEntrants(roster, BY_NAME)).includes("(no name)"));
});

// ── Rank is a number, not a word ────────────────────────────────────────────

const BY_RANK = { key: "rank", direction: "desc" };

check("rank sorts by seniority, so 3 Dan is above 3 Kyu", () => {
  // As text, "3 Dan" < "3 Kyu" — which would put every kyu grade above every
  // dan grade of the same number, quietly, on a roster full of both.
  const roster = [
    person("A", "Kyu3", { rank: "3 Kyu", rankValue: -3 }),
    person("B", "Dan3", { rank: "3 Dan", rankValue: 3 }),
    person("C", "Dan1", { rank: "1 Dan", rankValue: 1 }),
  ];
  assert.deepEqual(names(sortEntrants(roster, BY_RANK)), ["B Dan3", "C Dan1", "A Kyu3"]);
});

check("a shogo title does not file somebody under its own initial", () => {
  // `rank` reads "Renshi 6 Dan". Sorted as text that lands under R, between
  // the kyu grades and nothing sensible at all.
  const roster = [
    person("A", "Plain", { rank: "5 Dan", rankValue: 5 }),
    person("B", "Renshi", { rank: "Renshi 6 Dan", rankValue: 6 }),
  ];
  assert.deepEqual(names(sortEntrants(roster, BY_RANK)), ["B Renshi", "A Plain"]);
});

check("no rank sorts last in both directions", () => {
  const roster = [
    person("A", "None", {}),
    person("B", "Dan3", { rankValue: 3 }),
    person("C", "Kyu1", { rankValue: -1 }),
  ];
  assert.equal(sortEntrants(roster, { key: "rank", direction: "desc" }).at(-1).name, "A None");
  // Reversed, the senior end comes to the top — but "unknown" is not a
  // seniority and must not be promoted to the head of the list by a flip.
  assert.equal(sortEntrants(roster, { key: "rank", direction: "asc" }).at(-1).name, "A None");
});

// ── Ties hold still ─────────────────────────────────────────────────────────

check("everybody at one grade stays in surname order", () => {
  const roster = [
    person("Yuki", "Watanabe", { rankValue: 3 }),
    person("Aya", "Abe", { rankValue: 3 }),
    person("Kenji", "Nakamura", { rankValue: 3 }),
  ];
  assert.deepEqual(names(sortEntrants(roster, BY_RANK)), [
    "Aya Abe",
    "Kenji Nakamura",
    "Yuki Watanabe",
  ]);
});

check("reversing a rank sort turns the ranks over, not the names inside a grade", () => {
  const roster = [
    person("Aya", "Abe", { rankValue: 3 }),
    person("Yuki", "Watanabe", { rankValue: 3 }),
    person("Kenji", "Nakamura", { rankValue: 5 }),
  ];
  const flipped = sortEntrants(roster, { key: "rank", direction: "asc" });
  // 3 Dan before 5 Dan now — and Abe still before Watanabe within the 3s.
  assert.deepEqual(names(flipped), ["Aya Abe", "Yuki Watanabe", "Kenji Nakamura"]);
});

check("two people identical in every sorted field still hold a stable order", () => {
  const a = { registrationId: "aaa", name: "Same Name", firstName: "Same", lastName: "Name" };
  const b = { registrationId: "bbb", name: "Same Name", firstName: "Same", lastName: "Name" };
  assert.ok(compareEntrants(a, b, BY_NAME) < 0);
  assert.ok(compareEntrants(b, a, BY_NAME) > 0);
});

check("sorting never mutates the array it was given", () => {
  const roster = [person("Aya", "Watanabe"), person("Yuki", "Abe")];
  const before = names(roster);
  sortEntrants(roster, BY_NAME);
  assert.deepEqual(names(roster), before);
});

// ── Division ────────────────────────────────────────────────────────────────

check("somebody in no individual division sorts after everybody who is in one", () => {
  // A team-only entrant is not "before A" — they are not in the sequence, and
  // an empty string sorting to the top would put them there.
  const roster = [
    person("A", "TeamOnly", {}),
    person("B", "Mens", { individualDivision: "Men's 3 Dan" }),
    person("C", "Womens", { individualDivision: "Women's Kyu" }),
  ];
  const sorted = sortEntrants(roster, { key: "division", direction: "asc" });
  assert.equal(sorted.at(-1).name, "A TeamOnly");
});

// ── The Team column ─────────────────────────────────────────────────────────

const teamed = (name, teamPreference, teamDivisionId = "teams") =>
  person(name, "X", { teamPreference, ...(teamDivisionId ? { teamDivisionId } : {}) });

check("sorting by team puts the people needing one first", () => {
  // The reason to sort by this column at all. Alphabetical order would file
  // "Needs a team" in the middle, which hides the only actionable answer.
  const roster = [
    teamed("A", "own-dojo"),
    teamed("B", "none"),
    teamed("C", "looking-for-open-team"),
  ];
  const sorted = sortEntrants(roster, { key: "team", direction: "asc" });
  assert.deepEqual(sorted.map((e) => e.teamPreference), [
    "looking-for-open-team",
    "own-dojo",
    "none",
  ]);
});

check("somebody in no team division sorts under everybody, either way", () => {
  const roster = [
    person("Z", "NoTeam", {}),
    teamed("A", "own-dojo"),
  ];
  for (const direction of ["asc", "desc"]) {
    const sorted = sortEntrants(roster, { key: "team", direction });
    assert.equal(sorted.at(-1).lastName, "NoTeam", direction);
  }
});

check("within one answer, the surname order holds", () => {
  const roster = [
    person("Yuki", "Watanabe", { teamDivisionId: "teams", teamPreference: "own-dojo" }),
    person("Aya", "Abe", { teamDivisionId: "teams", teamPreference: "own-dojo" }),
  ];
  const sorted = sortEntrants(roster, { key: "team", direction: "asc" });
  assert.deepEqual(sorted.map((e) => e.lastName), ["Abe", "Watanabe"]);
});

// ── Clicking a heading ──────────────────────────────────────────────────────

check("clicking the sorted column reverses it", () => {
  assert.deepEqual(nextSort({ key: "name", direction: "asc" }, "name"), {
    key: "name",
    direction: "desc",
  });
});

check("clicking a new column starts at that column's own default", () => {
  // Not inherited. Sorting rank senior-first and then clicking Name must give
  // A→Z; carrying the `desc` over is the small wrong thing that makes a table
  // feel broken without anybody being able to say why.
  assert.deepEqual(nextSort({ key: "rank", direction: "desc" }, "name"), {
    key: "name",
    direction: "asc",
  });
  assert.equal(DEFAULT_DIRECTION.rank, "desc");
  assert.equal(DEFAULT_DIRECTION.name, "asc");
});

check("rank opens senior-first", () => {
  // A rep scanning ranks is looking for the sensei, not the beginners. A column
  // that opens on "no rank" looks broken even though it is correctly sorted.
  const roster = [
    person("A", "None", {}),
    person("B", "Hachidan", { rankValue: 8 }),
  ];
  const opened = sortEntrants(roster, { key: "rank", direction: DEFAULT_DIRECTION.rank });
  assert.equal(opened[0].name, "B Hachidan");
});

// ── The comparator itself ───────────────────────────────────────────────────

check("compareByName is a total order over a real-ish roster", () => {
  const roster = [
    person("Yuki", "Abe"),
    person("Aya", "Watanabe"),
    person("Kenji", "Nakamura"),
    person("Sho", "Abe"),
  ];
  for (const a of roster) {
    for (const b of roster) {
      const ab = compareByName(a, b);
      const ba = compareByName(b, a);
      if (ab === 0) {
        assert.equal(ba, 0, `${a.name} vs ${b.name} disagree about being equal`);
        continue;
      }
      assert.equal(Math.sign(ab), -Math.sign(ba), `${a.name} vs ${b.name}`);
    }
  }
});

// ── What changed ───────────────────────────────────────────────────────────
//
// The roster says what people are doing. This says what moved — and the case
// that prompted it is the one where the roster says nothing at all, because
// somebody who withdraws simply disappears from it.

const reg = (over) => ({
  id: "r1",
  firstName: "Aya",
  lastName: "Abe",
  status: "confirmed",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...over,
});

const kinds = (list) => list.map((c) => `${c.kind}:${c.name}`);

check("somebody who withdrew is reported, though they are off the roster", () => {
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", status: "withdrawn", withdrawal: { at: "2026-08-10T00:00:00.000Z" } }),
    ],
    audit: [],
  });
  assert.deepEqual(kinds(changes), ["dropped:Aya Abe"]);
  assert.equal(changes[0].at, "2026-08-10T00:00:00.000Z");
});

check("cancelled and withdrawn are both drops, and say which", () => {
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", status: "cancelled", withdrawal: { at: "2026-08-10T00:00:00.000Z" } }),
      reg({ id: "b", firstName: "Ken", status: "withdrawn", withdrawal: { at: "2026-08-11T00:00:00.000Z" } }),
    ],
    audit: [],
  });
  assert.deepEqual(changes.map((c) => c.detail), ["Withdrawn", "Cancelled"]);
});

check("an ended registration with no withdrawal date still gets one", () => {
  // An import has three of these. Falling through to `updatedAt` keeps
  // them in the list rather than sorting them to an undefined position.
  const changes = collectDojoChanges({
    registrations: [reg({ status: "withdrawn", updatedAt: "2026-08-09T00:00:00.000Z" })],
    audit: [],
  });
  assert.equal(changes[0].at, "2026-08-09T00:00:00.000Z");
});

check("a day change is reported against somebody still on the roster", () => {
  const changes = collectDojoChanges({
    registrations: [reg({ id: "a" })],
    audit: [
      {
        id: "x",
        target: "registrations/a",
        createdAt: "2026-08-12T00:00:00.000Z",
        changes: [{ field: "dayIds", from: ["sun"], to: ["sat", "sun"] }],
      },
    ],
  });
  // Only the day change. The registration itself predates any confirmation, so
  // it is already on the roster and saying so here would be noise.
  assert.deepEqual(kinds(changes), ["days:Aya Abe"]);
});

check("one save that moved days and meals is two kinds, not four rows", () => {
  const changes = collectDojoChanges({
    registrations: [reg({ id: "a" })],
    audit: [
      {
        id: "x",
        target: "registrations/a",
        createdAt: "2026-08-12T00:00:00.000Z",
        changes: [
          { field: "dayIds", from: [], to: ["sat"] },
          { field: "meals", from: [], to: [{}] },
        ],
      },
    ],
  });
  assert.deepEqual(
    changes.filter((c) => c.kind === "days" || c.kind === "meals").length,
    2
  );
});

check("division and rank changes are deliberately not reported", () => {
  // Offered and declined: those people are still on the roster and their row
  // already shows the current answer.
  const changes = collectDojoChanges({
    registrations: [reg({ id: "a" })],
    audit: [
      {
        id: "x",
        target: "registrations/a",
        createdAt: "2026-08-12T00:00:00.000Z",
        changes: [
          { field: "individualDivisionId", from: "mens-kyu", to: "mens-1-2-dan" },
          { field: "rank", from: {}, to: {} },
        ],
      },
    ],
  });
  assert.deepEqual(kinds(changes), []);
});

check("a drop swallows the edits that came before it", () => {
  // Somebody who changed their lunch and then withdrew is one piece of news.
  // Two rows would have a rep reading about the meals of a person not coming.
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", status: "withdrawn", withdrawal: { at: "2026-08-13T00:00:00.000Z" } }),
    ],
    audit: [
      {
        id: "x",
        target: "registrations/a",
        createdAt: "2026-08-12T00:00:00.000Z",
        changes: [{ field: "meals", from: [], to: [{}] }],
      },
    ],
  });
  assert.deepEqual(kinds(changes), ["dropped:Aya Abe"]);
});

check("newest first", () => {
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", createdAt: "2026-08-01T00:00:00.000Z" }),
      reg({ id: "b", firstName: "Ken", createdAt: "2026-08-20T00:00:00.000Z" }),
    ],
    audit: [],
    // Both after the confirmation, so both are news and the order is testable.
    confirmedAt: "2026-01-05T00:00:00.000Z",
  });
  assert.deepEqual(changes.map((c) => c.name), ["Ken Abe", "Aya Abe"]);
});

check("a registration made before the confirmation is not reported at all", () => {
  // The organizer's point: it is already on the roster. A club of sixteen was
  // producing sixteen "registered" rows and burying its one withdrawal.
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", createdAt: "2026-08-01T00:00:00.000Z" }),
      reg({ id: "b", firstName: "Ken", createdAt: "2026-08-02T00:00:00.000Z" }),
    ],
    audit: [],
    confirmedAt: "2026-08-10T00:00:00.000Z",
  });
  assert.deepEqual(changes, []);
});

check("a drop before the confirmation is still reported", () => {
  // Additions are suppressed because the roster already shows them. A person
  // who left is exactly what the roster cannot show.
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", status: "withdrawn", withdrawal: { at: "2026-08-01T00:00:00.000Z" } }),
    ],
    audit: [],
    confirmedAt: "2026-08-10T00:00:00.000Z",
  });
  assert.deepEqual(kinds(changes), ["dropped:Aya Abe"]);
  assert.equal(changes[0].sinceConfirmed, false);
});

check("what is important is everything except somebody joining", () => {
  assert.equal(isImportant("dropped"), true);
  assert.equal(isImportant("days"), true);
  assert.equal(isImportant("meals"), true);
  assert.equal(isImportant("added"), false);
});

// ── Since the roster was confirmed ─────────────────────────────────────────

check("nothing counts as unseen before the roster is ever confirmed", () => {
  // Everything is new on a first visit, and "16 changes" over a roster nobody
  // has confirmed is not news — it is the roster.
  const changes = collectDojoChanges({
    registrations: [reg({ id: "a" }), reg({ id: "b", firstName: "Ken" })],
    audit: [],
  });
  assert.equal(unseenChangeCount(changes), 0);
  assert.deepEqual(changes, []);
});

check("only what moved after the confirmation counts as unseen", () => {
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", createdAt: "2026-08-01T00:00:00.000Z" }),
      reg({ id: "b", firstName: "Ken", createdAt: "2026-08-20T00:00:00.000Z" }),
    ],
    audit: [],
    confirmedAt: "2026-08-10T00:00:00.000Z",
  });
  assert.equal(unseenChangeCount(changes), 1);
  assert.equal(changes.find((c) => c.sinceConfirmed).name, "Ken Abe");
  // And the earlier one is gone entirely rather than merely unflagged.
  assert.equal(changes.length, 1);
});

check("a drop after the confirmation is the case this exists for", () => {
  const changes = collectDojoChanges({
    registrations: [
      reg({ id: "a", status: "withdrawn", withdrawal: { at: "2026-08-15T00:00:00.000Z" } }),
    ],
    audit: [],
    confirmedAt: "2026-08-10T00:00:00.000Z",
  });
  assert.equal(unseenChangeCount(changes), 1);
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-roster: ${passed} checks passed`);
