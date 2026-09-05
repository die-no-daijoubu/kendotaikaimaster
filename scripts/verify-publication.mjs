/**
 * Checks what the public may see, division by division — and what it may say
 * about the people on it.
 *
 *   npm run verify:publication
 *
 * Pure — no server, no Firestore. It was written before the pages existed
 * and was the only thing holding these rules in place until they
 * did; the pages under `src/app/(program)` now read every function here and
 * re-state none of them, which is what keeps that still true.
 *
 * The rules being pinned are the ones an organizer will assume at two in the
 * afternoon with a court in trouble — that taking one division offline hides
 * only that division, that it hides the things which go stale rather than
 * everything, and that the page says why instead of quietly losing a row — plus
 * the one nobody can see at all: what a permanent, indexed page is allowed to
 * print about a nine-year-old.
 */
import assert from "node:assert/strict";

import {
  afternoonDuty,
  divisionVisibility,
  forPublic,
  junctionNames,
  mayMatchFullName,
  nameIndex,
  offlineDivisions,
  offlineEffect,
  OFFLINE_NOTICE,
  publicMatches,
  publicMatchesPerson,
  publicName,
  searchKey,
  SEARCH_MIN_LENGTH,
  PUBLIC_SURFACES,
  PUBLIC_SURFACE_LABEL,
  publishedSurfaces,
  whereToStand,
} from "@/lib/publication";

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

const allOn = {
  participants: true,
  shinpan: true,
  schedule: true,
  brackets: true,
  scores: true,
  results: true,
};

const division = (overrides = {}) => ({
  id: "mens-kyu",
  name: "Men's Kyu",
  status: "active",
  ...overrides,
});
const offline = (note) =>
  division({ offline: { at: "2026-10-11T14:00:00.000Z", byEmail: "a@b.c", ...(note ? { note } : {}) } });

const see = (surface, div, published = allOn, bracketStatus = "published") =>
  divisionVisibility({ surface, published, division: div, bracketStatus });

// ── The year switch ─────────────────────────────────────────────────────────

check("a page switched off for the year hides everything and says nothing", () => {
  // Nobody reaches the page, so there is no row to leave a message in. A
  // notice here would be written for a reader who does not exist.
  const off = see("results", division(), { ...allOn, results: false });
  assert.equal(off.visible, false);
  assert.equal(off.notice, undefined);
  assert.equal(off.offline, false);
});

check("a live page shows a running division", () => {
  assert.deepEqual(see("schedule", division()), { visible: true, offline: false });
});

// ── The division switch ─────────────────────────────────────────────────────

check("offline hides one division, not the page", () => {
  const hidden = see("brackets", offline());
  assert.equal(hidden.visible, false);
  assert.equal(hidden.offline, true);
  assert.equal(hidden.notice, OFFLINE_NOTICE);

  // The point of the request: everybody else's brackets are unaffected.
  assert.equal(see("brackets", division()).visible, true);
});

check("offline hides what goes stale and leaves what does not", () => {
  const div = offline();
  for (const surface of ["schedule", "brackets", "scores", "results"]) {
    assert.equal(see(surface, div).visible, false, `${surface} goes stale on paper`);
  }
  // Who entered and who is refereeing were true this morning and still are.
  // Hiding a referee's court while a court is in trouble makes it worse.
  for (const surface of ["participants", "shinpan"]) {
    assert.equal(see(surface, div).visible, true, `${surface} does not go stale`);
  }
});

check("an organizer's note is appended to the standing sentence, never instead of it", () => {
  // The instruction is not optional; the reason is.
  const noted = see("schedule", offline("Back around 3pm."));
  assert.ok(noted.notice.startsWith(OFFLINE_NOTICE));
  assert.ok(noted.notice.includes("Back around 3pm."));
});

check("offline outranks every other reason to hide something", () => {
  // A division taken off the app has had the most informative thing anybody can
  // say about it said. "The draw is not published yet" underneath that would be
  // true and useless.
  const undrawn = see("brackets", offline(), allOn, "draft");
  assert.equal(undrawn.offline, true);
  assert.equal(undrawn.notice, OFFLINE_NOTICE);
});

// ── Status, and the draw's own switch ───────────────────────────────────────

check("a cancelled or merged division is not published either", () => {
  const cancelled = see("schedule", division({ status: "cancelled" }));
  assert.equal(cancelled.visible, false);
  assert.ok(cancelled.notice.includes("not running"));
  assert.equal(cancelled.offline, false, "cancelling is not the same act as taking it offline");

  const merged = see("results", division({ status: "merged" }));
  assert.equal(merged.visible, false);
  assert.ok(merged.notice.includes("merged"));
});

check("a draw still in draft stays off the brackets page and nowhere else", () => {
  const draft = see("brackets", division(), allOn, "draft");
  assert.equal(draft.visible, false);
  assert.ok(draft.notice.includes("not published yet"));

  // The per-division draw switch is about the *draw*. It says nothing about
  // whether the division belongs on the schedule.
  assert.equal(see("schedule", division(), allOn, "draft").visible, true);

  // And a division with no bracket document at all is the same case.
  assert.equal(
    divisionVisibility({ surface: "brackets", published: allOn, division: division() }).visible,
    false
  );
});

// ── Where should I be? ──────────────────────────────────────────────────────

check("the answer is the court it is being fought on", () => {
  // `Match.court` is overwritten by a move rather than shadowed, which is why
  // this needs no special case: the field is the answer everywhere.
  assert.deepEqual(whereToStand({ court: "C" }), { court: "C" });

  const guest = whereToStand({
    court: "B",
    movedFrom: { court: "C", reason: "court C running long", byEmail: "a@b.c", at: "" },
  });
  assert.equal(guest.court, "B", "go to B");
  assert.equal(guest.movedFrom, "C", "the program says C");
  assert.ok(guest.notice.includes("court C") && guest.notice.includes("court B"));
});

check("a division on paper does not answer it through the app", () => {
  // Deliberate, and the two features have to agree about it: taking a division
  // offline *is* the statement that the app is no longer the place to ask. A
  // move made afterwards is still recorded and still right — it is simply not
  // published, and the notice sends people to the court, which is where the
  // answer now lives.
  const div = offline();
  assert.equal(see("schedule", div).visible, false);
  assert.equal(see("schedule", div).notice, OFFLINE_NOTICE);

  // The fact itself is untouched by publication — a hidden answer is not a
  // wrong one, and an organizer's board still shows it.
  assert.equal(
    whereToStand({ court: "B", movedFrom: { court: "C", reason: "r", byEmail: "e", at: "" } }).court,
    "B"
  );
});

// ── The organizer's side ────────────────────────────────────────────────────

check("the offline list is what an organizer's count reads", () => {
  const rows = [division(), offline(), division({ status: "cancelled" })];
  assert.equal(offlineDivisions(rows).length, 1);
});

check("the screen's promise and the rule are the same sentence", () => {
  // The list of hidden surfaces is a rule, not a caption — so the button's
  // wording is generated from it rather than typed beside it.
  const said = offlineEffect();
  for (const surface of ["schedule", "brackets", "results"]) {
    assert.ok(said.includes(surface), `the button should name ${surface}`);
  }
  assert.ok(
    /organizer app carries on/i.test(said),
    "an organizer will not press a switch that might stop a court scoring"
  );
});

// ── Every switch has a page, and every page has a switch ────────────────────

check("there are six surfaces and `published` has a key for each", () => {
  // The six booleans on `settings.published` and the six `PublicSurface`
  // values are the same six things. A seventh added to one and not the other is
  // a page nobody can turn off, or a switch that turns nothing off — the state
  // was raised about, in reverse.
  assert.deepEqual([...PUBLIC_SURFACES].sort(), Object.keys(allOn).sort());
});

check("every surface has a name an organizer reads", () => {
  // Two screens draw these switches and they had already drifted on wording
  // before a sixth was added. A missing label is a switch labelled `undefined`.
  for (const surface of PUBLIC_SURFACES) {
    assert.equal(typeof PUBLIC_SURFACE_LABEL[surface], "string", surface);
    assert.ok(PUBLIC_SURFACE_LABEL[surface].length, surface);
  }
  assert.equal(Object.keys(PUBLIC_SURFACE_LABEL).length, PUBLIC_SURFACES.length);
});

// -- Sorting the six, for the setup checklist --------------------------------

check("a fresh event has all six off and none of them live", () => {
  // What every clone sees on its first day: a configured tournament and a dark
  // public site. The checklist row exists to say so.
  const sorted = publishedSurfaces(undefined);
  assert.deepEqual(sorted.live, []);
  assert.deepEqual(sorted.inert, []);
  assert.deepEqual([...sorted.off].sort(), [...PUBLIC_SURFACES].sort());
});

check("everything on is six live and nothing inert", () => {
  const sorted = publishedSurfaces(allOn);
  assert.deepEqual([...sorted.live].sort(), [...PUBLIC_SURFACES].sort());
  assert.deepEqual(sorted.inert, []);
  assert.deepEqual(sorted.off, []);
});

check("scores on with brackets off is inert, not live", () => {
  /*
   * The case this function exists for, and the only one that is not a filter.
   *
   * `SURFACE_REQUIRES` already stops the page rendering; what it does not do is
   * stop a *count* claiming the page is public. Counting `scores` among the
   * live surfaces would tell an organizer five pages are up while one of the
   * five publishes nothing, from a screen they are reading precisely because
   * the public site looks wrong.
   */
  const sorted = publishedSurfaces({ ...allOn, brackets: false });
  assert.ok(!sorted.live.includes("scores"), "scores is not live without brackets");
  assert.deepEqual(sorted.inert, ["scores"], "it is on, and it is showing nothing");
  assert.ok(sorted.off.includes("brackets"));
});

check("an absent switch reads as off, never as on", () => {
  // `scores` is optional on every document written before off
  // is the safe direction — the same reading `TournamentSettings` documents.
  const sorted = publishedSurfaces({ participants: true });
  assert.deepEqual(sorted.live, ["participants"]);
  assert.equal(sorted.off.length, PUBLIC_SURFACES.length - 1);
});

check("every surface is sorted into exactly one bucket", () => {
  // A surface counted twice, or dropped, would make the checklist's arithmetic
  // wrong in a way nobody would question — the numbers still look plausible.
  for (const published of [undefined, allOn, { ...allOn, brackets: false }, { results: true }]) {
    const sorted = publishedSurfaces(published);
    const all = [...sorted.live, ...sorted.inert, ...sorted.off];
    assert.equal(all.length, PUBLIC_SURFACES.length);
    assert.equal(new Set(all).size, PUBLIC_SURFACES.length);
  }
});

// -- Scores rides on brackets ------------------------------------------------

check("scores needs its own switch and the brackets switch", () => {
  // A score names two competitors and the match they are in, which is the
  // draw. Publishing it while brackets is held back would leak exactly the
  // pairings that switch exists to hold.
  assert.equal(see("scores", division(), allOn).visible, true);
  assert.equal(see("scores", division(), { ...allOn, scores: false }).visible, false);
  assert.equal(see("scores", division(), { ...allOn, brackets: false }).visible, false);
});

check("scores held back by brackets says nothing, like any page that is off", () => {
  // Nobody reaches the page, so there is no row to leave a message in. Same
  // rule as the year switch, for the same reason.
  const held = see("scores", division(), { ...allOn, brackets: false });
  assert.equal(held.notice, undefined);
  assert.equal(held.offline, false);
});

check("brackets does not need scores — the dependency runs one way", () => {
  assert.equal(see("brackets", division(), { ...allOn, scores: false }).visible, true);
});

check("an unpublished draw hides its scores as well as its bracket", () => {
  // Per division, not per year: the draw is published one division at a time,
  // and the scoreline is the draw with a number on it.
  const drafted = see("scores", division(), allOn, "draft");
  assert.equal(drafted.visible, false);
  assert.match(drafted.notice, /not published yet/);
});

check("a division on paper disappears from scores first of all", () => {
  // The most obviously stale of the four: a court running off a clipboard is
  // not entering the scores this page prints, so every number on it is frozen.
  const out = see("scores", offline(), allOn);
  assert.equal(out.visible, false);
  assert.equal(out.offline, true);
  assert.ok(out.notice.startsWith(OFFLINE_NOTICE));
});

// ── Building a page's two lists ─────────────────────────────────────────────

check("forPublic splits the shown from the explained", () => {
  const rows = [
    division({ id: "a", name: "Men's Kyu" }),
    { ...offline("Back around 3pm."), id: "b", name: "Women's Senior" },
    division({ id: "c", name: "Freshman", status: "cancelled" }),
  ];

  const { shown, notices } = forPublic({ surface: "schedule", published: allOn, divisions: rows });
  assert.deepEqual(shown.map((d) => d.id), ["a"]);
  assert.deepEqual(notices.map((n) => n.divisionId), ["b", "c"]);

  // The notice carries the division's own name, because the page prints it
  // where the rows would have been and "this division" names nobody.
  assert.equal(notices[0].divisionName, "Women's Senior");
  assert.ok(notices[0].notice.startsWith(OFFLINE_NOTICE));
  assert.equal(notices[0].offline, true);
  assert.equal(notices[1].offline, false, "cancelling is not taking it offline");
});

check("forPublic yields nothing at all when the page is switched off", () => {
  // Not even a notice: nobody reaches the page, so there is no row to leave one
  // in, and a page that renders explanations for a page it is not showing is a
  // page that leaks which divisions exist.
  const { shown, notices } = forPublic({
    surface: "results",
    published: { ...allOn, results: false },
    divisions: [division(), offline()],
  });
  assert.equal(shown.length, 0);
  assert.equal(notices.length, 0);
});

check("forPublic consults the draw's own switch, per division", () => {
  const rows = [division({ id: "a" }), division({ id: "b" })];
  const { shown, notices } = forPublic({
    surface: "brackets",
    published: allOn,
    divisions: rows,
    bracketStatuses: { a: "published", b: "draft" },
  });
  assert.deepEqual(shown.map((d) => d.id), ["a"]);
  assert.ok(notices[0].notice.includes("not published yet"));
});

// ── What a permanent page may say about a person ────────────────────────────

check("an adult's hidden given name may be searched and a child's may not", () => {
  assert.equal(mayMatchFullName({ kind: "individual" }), true);
  assert.equal(mayMatchFullName({ kind: "individual", isMinor: true }), false);

  // The second signal, and the one that works where no age is in scope: a
  // bracket entrant carries a label and nothing else, so the *division's* own
  // eligibility answers it.
  const youth = { eligibility: { ageMax: 12 } };
  const adult = { eligibility: { ageMin: 18 } };
  assert.equal(mayMatchFullName({ kind: "individual", division: youth }), false);
  assert.equal(mayMatchFullName({ kind: "individual", division: adult }), true);
});

check("a team has no hidden half, however young the division", () => {
  // "AKC A" is a club and a letter, published exactly as written, so there is
  // nothing for a search to reach past. Keeping a team away from the
  // abbreviator is the caller's job — `kind` — not this predicate's.
  assert.equal(mayMatchFullName({ kind: "team", division: { eligibility: { ageMax: 12 } } }), true);
  assert.equal(mayMatchFullName({ kind: "team", isMinor: true }), true);
});

check("a child is an initial and a surname, and the club is what tells two apart", () => {
  assert.equal(publicName({ firstName: "Kenji", lastName: "Oda" }, true), "Kenji Oda");
  assert.equal(publicName({ firstName: "Kenji", lastName: "Oda" }, false), "K. Oda");

  // reversed which end goes. Asserted as the *opposite* of what it
  // was, not merely as the new value, because the old form is what a reader
  // half-remembering this file would put back.
  assert.notEqual(publicName({ firstName: "Kenji", lastName: "Oda" }, false), "Kenji O.");

  // A surname of several words survives whole — it is the half being printed.
  assert.equal(
    publicName({ firstName: "Georgie", lastName: "de la Rosa" }, false),
    "G. de la Rosa"
  );
  // A compound given name is hyphenated in the one field that holds it, so it
  // is a single token and goes entirely.
  assert.equal(publicName({ firstName: "Mary-Jane", lastName: "Oda" }, false), "M. Oda");

  assert.equal(publicName({ lastName: "Oda" }, false), "Oda");
  assert.equal(publicName({ firstName: "Kenji" }, false), "K.");
  assert.equal(publicName({}, false), "(no name)");
});

// ── Telling two people apart ─────────────────────────────────

/** The hall the examples below are drawn from. */
const HALL = [
  "Tatsu Kasai",
  "Taka Kasai",
  "Kenji Oda",
  "Reese Fairbanks-Zabriskie",
  "Georgie de la Rosa",
  "AKC A",
];

check("a name that collides with nobody is one initial and a surname", () => {
  const index = nameIndex(HALL);
  assert.equal(index.short("Kenji Oda"), "K. Oda");
  assert.equal(index.short("Reese Fairbanks-Zabriskie"), "R. Fairbanks-Zabriskie");
  // Splitting on the first space, not the last: the surname is kept whole.
  assert.equal(index.short("Georgie de la Rosa"), "G. de la Rosa");
  // A slot nobody has qualified for yet, and a team name reaching it by
  // mistake, both survive having no second token.
  assert.equal(index.short("AKC"), "AKC");
});

check("two who collide are extended, minimally, and only they are", () => {
  // The case the request came from: Tatsu and Taka Kasai of AKC.
  const index = nameIndex(HALL);
  assert.equal(index.short("Tatsu Kasai"), "Tat. Kasai");
  assert.equal(index.short("Taka Kasai"), "Tak. Kasai");
  // Nobody else in the hall pays for it.
  assert.equal(index.short("Kenji Oda"), "K. Oda");
});

check("a different initial is not a collision", () => {
  // "T. Kasai" and "K. Kasai" already read apart, so extending either would be
  // spelling out a given name for nothing.
  const index = nameIndex(["Taka Kasai", "Kenji Kasai"]);
  assert.equal(index.short("Taka Kasai"), "T. Kasai");
  assert.equal(index.short("Kenji Kasai"), "K. Kasai");
});

check("the dojo is never consulted, so two clubs' T. Kasais still separate", () => {
  // A published name has to stand alone in a `/next` dropdown that lists a
  // division rather than a club, so the club cannot be what breaks the tie.
  const index = nameIndex(["Tatsu Kasai", "Taka Kasai"]);
  assert.equal(index.short("Tatsu Kasai"), "Tat. Kasai");
});

check("a given name that is a prefix of another runs out of letters", () => {
  // The organizer chose the mechanical extension over anything that reads
  // better, 2026-08-27, with this exact case put to them.
  const index = nameIndex(["Tatsu Kasai", "Tatsuya Kasai"]);
  assert.equal(index.short("Tatsuya Kasai"), "Tatsuy. Kasai");
  // Whole, and with **no full stop**: nothing has been left off, so nothing
  // should say it has.
  assert.equal(index.short("Tatsu Kasai"), "Tatsu Kasai");
});

check("two people with the same name cannot be separated, and are not pretended apart", () => {
  const index = nameIndex(["Tatsu Kasai", "Tatsu Kasai"]);
  assert.equal(index.short("Tatsu Kasai"), "T. Kasai");
});

check("case and accents are one name, not two", () => {
  // "Ōta" and "Ota" are one person typed by two registration forms. Extending
  // them against each other would spell out a given name to distinguish a
  // record from itself.
  const index = nameIndex(["Kenji Ōta", "Kenji Ota"]);
  assert.equal(index.short("Kenji Ōta"), "K. Ōta");

  // But two *different* given names under one accented surname still separate,
  // and the letters printed are the ones the name was written with.
  const two = nameIndex(["Kenji Ōta", "Kenzo Ōta"]);
  assert.equal(two.short("Kenji Ōta"), "Kenj. Ōta");
  assert.equal(two.short("Kenzo Ōta"), "Kenz. Ōta");
});

check("abbreviating an already-abbreviated label changes nothing", () => {
  // The hazard documented, now with version of it:
  // the old rule turned an archived "K. Oda" into "K. O.", and a rule that only
  // recognised *one* letter would turn "Tat. Kasai" into "T. Kasai" — silently
  // undoing the one thing telling two brothers apart.
  const index = nameIndex(HALL);
  assert.equal(index.short("K. Oda"), "K. Oda");
  assert.equal(index.short(index.short("Kenji Oda")), "K. Oda");
  assert.equal(index.short("Tat. Kasai"), "Tat. Kasai");
  assert.equal(index.short(index.short("Tatsu Kasai")), "Tat. Kasai");
  assert.equal(publicName({ firstName: "K.", lastName: "Oda" }, false), "K. Oda");
});

check("an already-abbreviated record is not counted as a second person", () => {
  // A placing typed off a printed page as "K. Oda" is the same Kenji Oda. If
  // the population counted it, the real one would be pushed to "Ken. Oda" to
  // distinguish him from himself.
  const index = nameIndex(["Kenji Oda", "K. Oda"]);
  assert.equal(index.short("Kenji Oda"), "K. Oda");
});

check("an index over nobody is the form the app printed before", () => {
  // The degraded case, and why a failed roster read is survivable: an unknown
  // collision produces a *less* specific name, never a wrong one.
  const index = nameIndex([]);
  assert.equal(index.short("Tatsu Kasai"), "T. Kasai");
});

check("an advancing line keeps the surname until two in the draw share one", () => {
  const forms = junctionNames(["Tat. Kasai", "Tak. Kasai", "K. Oda"]);
  assert.equal(forms.get("K. Oda"), "Oda");
  // Both fall back to the published form, so the junction says exactly what the
  // entry column says.
  assert.equal(forms.get("Tat. Kasai"), "Tat. Kasai");
  assert.equal(forms.get("Tak. Kasai"), "Tak. Kasai");
});

// ─────────────────────────────────────────────────────────────────────────────
// What a public search may match
// ─────────────────────────────────────────────────────────────────────────────

/** Reads the way `/next` calls it: raw typing in, yes or no out. */
const finds = (published, typed) => publicMatches(published, searchKey(typed));

check("a search never matches the half a child's name hides", () => {
  // The rule the whole feature rests on, and the one did **not**
  // relax. A minor is published as "K. Oda", so the surname finds them and the
  // given name must not — matching the hidden half would confirm which children
  // are entered to anybody who guesses a first name, which is worse than the
  // confusion it saves.
  const child = publicName({ firstName: "Kenji", lastName: "Oda" }, false);
  assert.equal(child, "K. Oda");

  assert.equal(finds(child, "oda"), true);
  assert.equal(finds(child, "Oda"), true);
  assert.equal(finds(child, "od"), true);
  assert.equal(finds(child, "kenji"), false);
  assert.equal(finds(child, "kenji oda"), false);

  // The caller withholds `full` for a minor — `mayMatchFullName` — and the
  // shape of the call is what enforces it, so this asserts the whole path
  // rather than only the string comparison.
  const asked = (names, typed) => publicMatchesPerson(names, searchKey(typed));
  assert.equal(asked({ published: child }, "kenji"), false);
});

check("an adult's given name is searchable though it is no longer printed", () => {
  // abbreviates everybody for room on a phone. Typing "Tatsu" found
  // Tatsu Kasai before that and still does: a display change is not a reason to
  // delete a search that already worked, and it reveals nothing a visitor could
  // not read on the page a week earlier.
  const asked = (names, typed) => publicMatchesPerson(names, searchKey(typed));
  const adult = { published: "Tat. Kasai", full: "Tatsu Kasai" };

  assert.equal(asked(adult, "kasai"), true);
  assert.equal(asked(adult, "tatsu"), true);
  assert.equal(asked(adult, "tatsu kasai"), true);
  // The published form still answers on its own, which is what a competitor
  // reading it off the bracket will type.
  assert.equal(asked(adult, "tat"), true);
  // And somebody else's given name still finds nobody.
  assert.equal(asked(adult, "kenji"), false);
});

check("the words may be typed in any order, and accents need not be", () => {
  assert.equal(finds("K. Oda", "oda k"), true);
  assert.equal(finds("Georgie de la Rosa", "rosa georgie"), true);
  // Accents folded, and the full stop after an initial is not something a
  // competitor should have to reproduce.
  assert.equal(finds("Kenji Ōta", "ota"), true);
  assert.equal(finds("K. Oda", "k. oda"), true);
});

check("a prefix matches, the middle of a word does not", () => {
  // Prefixes, never substrings or edit distance — `termsMatch`'s rule, shared
  // with the check-in desk so the two searches cannot drift apart.
  assert.equal(finds("AKC A", "akc"), true);
  assert.equal(finds("Bayside Kenyukai", "kenyu"), true);
  assert.equal(finds("Bayside Kenyukai", "enyukai"), false);
});

check("a query under two characters matches nothing at all", () => {
  assert.equal(SEARCH_MIN_LENGTH, 2);
  assert.equal(finds("K. Oda", "o"), false);
  assert.equal(finds("K. Oda", ""), false);
  // Whitespace is not length. " o " is one letter and would otherwise return
  // most of the hall.
  assert.equal(finds("K. Oda", " o "), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// A referee's afternoon
// ─────────────────────────────────────────────────────────────────────────────

check("a referee's team court is named only once the rosters are confirmed", () => {
  const team = { court: "A", teamName: "LKS A" };

  // Confirmed and on a team: the court can be named, because the roster it was
  // derived from is one an organizer has checked.
  assert.deepEqual(afternoonDuty(true, team), { kind: "named", team });

  // Not confirmed: the convention, and no court. Team sheets carry placeholder
  // names until somebody checks them, so a court derived from one is a
  // confident answer built on a guess — and it sends a referee to the wrong
  // side of the hall, which is worse than telling them the rule.
  assert.deepEqual(afternoonDuty(false, team), { kind: "general" });
  assert.deepEqual(afternoonDuty(false, undefined), { kind: "general" });

  // Confirmed and on no team: nothing to say. Stating the convention at
  // somebody with no team invites them to go looking for one.
  assert.deepEqual(afternoonDuty(true, undefined), { kind: "none" });
});

check("the afternoon is never named from an unconfirmed roster", () => {
  // The property rather than the cases: whatever is passed, an unconfirmed
  // roster can only ever produce the general sentence.
  for (const team of [undefined, { court: "A" }, { court: "D", teamName: "AKC B" }]) {
    assert.equal(afternoonDuty(false, team).kind, "general");
  }
});

if (failures.length) {
  console.error(`\n${failures.length} failed:`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`verify-publication: ${passed} checks passed`);
