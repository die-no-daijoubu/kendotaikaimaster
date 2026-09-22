/**
 * Checks that nothing in this repository names a real person, club or event.
 *
 *   npm run verify:clean
 *
 * **The failure this guards against has already happened.** This codebase was
 * written to run one club's tournament and then opened up. The first pass at
 * separating the two searched for a hand-written list of things somebody
 * remembered being private — six club abbreviations and two federation names,
 * matched on word boundaries. It missed a competitor's name in a tiebreak
 * fixture, a maintainer's own email address in a config check, the hotel the
 * event was actually held in, and twenty more club codes, because a list of
 * what you remember cannot find what you have forgotten. `\bBKK\b` does not
 * even match `BKK_SUN_LUNCH`.
 *
 * So this is the other direction. It does not look for what is forbidden; it
 * enumerates what is *present* and subtracts what the repository can account
 * for — the dojos in `SEED_DOJOS`, the invented people in the sample program,
 * the handful of declared placeholders below. Whatever is left fails the check
 * by default, and the fix is either to rename it or to add it here deliberately
 * with a reason. A new fixture written next year cannot slip a real name in
 * without somebody having to say so out loud.
 *
 * It is not a privacy proof. It reads text, so a real name that happens to look
 * like a sample one passes. What it does guarantee is that no identifier
 * arrives in this repository *unnoticed*, which is the whole of what went
 * wrong.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

import { SEED_DOJOS } from "@/lib/seed/dojos";

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split("\n").slice(0, 40).join("\n    ")}`);
  }
}

// ── The tree ────────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/**
 * Skipped wholesale.
 *
 * `package-lock.json` is npm's, not ours — it is full of registry hostnames and
 * integrity hashes that trip every pattern here and that nobody edits by hand.
 */
const SKIP_DIRS = new Set([".git", "node_modules", ".next", "out", "dist", ".firebase"]);
const SKIP_FILES = new Set(["package-lock.json", "verify-clean.mjs"]);
const TEXT_EXT = new Set([
  ".ts", ".tsx", ".mjs", ".js", ".json", ".md", ".css", ".yaml", ".yml",
  ".rules", ".example", ".txt", ".html",
]);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || SKIP_FILES.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      yield* walk(full);
      continue;
    }
    if (!TEXT_EXT.has(extname(name)) && name !== ".env.example") continue;
    yield full;
  }
}

const FILES = [...walk(ROOT)].map((full) => ({
  path: relative(ROOT, full).replaceAll("\\", "/"),
  lines: readFileSync(full, "utf8").split("\n"),
}));

/** Every match of `rx`, as `{ where, line, value }`, across the whole tree. */
function scan(rx, valueOf = (m) => m[0]) {
  const found = [];
  for (const file of FILES) {
    file.lines.forEach((line, i) => {
      for (const m of line.matchAll(rx)) {
        const value = valueOf(m);
        if (value === null) continue;
        found.push({ where: `${file.path}:${i + 1}`, line: line.trim().slice(0, 100), value });
      }
    });
  }
  return found;
}

/**
 * The failure message: what, and the first few places, never just a count.
 *
 * `VERIFY_CLEAN_ALL=1` prints every one of them. Twelve is enough to start
 * fixing; the whole list is what you want when you are deciding *how*.
 */
function complain(what, found) {
  const cap = process.env.VERIFY_CLEAN_ALL ? found.length : 12;
  const shown = found.slice(0, cap).map((f) => `${f.value}  —  ${f.where}`);
  const rest = found.length > shown.length ? `\n… and ${found.length - shown.length} more` : "";
  assert.equal(found.length, 0, `${found.length} ${what}:\n${shown.join("\n")}${rest}`);
}

// ── What this repository can account for ────────────────────────────────────

const SEED_CODES = new Set(SEED_DOJOS.map((d) => d.abbrev));

/**
 * Codes that are deliberately not dojos.
 *
 * A fixture that needs three distinguishable clubs and does not care which uses
 * these, so that reading `AAA` never leaves anybody wondering whether a real
 * club is meant. `TST` is the one-dojo default; the `ZZ*` group sorts last on
 * purpose, which is what several ordering checks are actually testing.
 */
const PLACEHOLDER_CODES = new Set([
  "AAA", "BBB", "CCC", "DDD", "TST", "TBA", "TBD", "ZZA", "ZZB", "ZZE", "ZZF",
  "ZZV", "ZZZ",
]);

/**
 * The people this repository invented.
 *
 * Drawn from the sample program rather than listed here, so that adding a
 * sample competitor adds them in one place. A name built from any other words
 * fails the check below — which is the point, because every real name that
 * reached the public repository arrived as a two-word string in a fixture.
 */
const SAMPLE_WORDS = new Set(
  readFileSync(new URL("./data/printed-sample.mjs", import.meta.url), "utf8")
    .match(/[A-ZĀĒĪŌŪ][a-zā-ū'’-]+/gu) ?? []
);

/**
 * Sample people who are not competitors, so are not in the printed program:
 * the ones used to check staff records, guest lists and dojo contacts.
 */
for (const word of [
  "Aiko", "Alan", "Amy", "Aya", "Brook", "Hana", "Inoue", "Jun", "Kaito", "Kasai",
  "Kei", "Ken", "Kenji", "Kenzo", "Kowalski", "Nakamura", "Oda", "Ota", "Ozawa",
  "Robert", "Robin", "Sato", "Sho", "Smith", "Taka", "Taro", "Tatsu", "Tatsuya",
  "Watanabe", "Yuki", "Zoe", "Abe", "Hu", "Ōta", "Ōtsuru", "Sora", "Adams",
  "Tanaka", "Sensei",
]) {
  SAMPLE_WORDS.add(word);
}

/**
 * Two-word strings that are not names at all — headings, labels, division
 * names, and the words a form prints. Listed rather than pattern-matched
 * because "Guest Sensei" and "Payton Ingram" are the same shape.
 */
const NOT_A_NAME = new Set([
  // Products the modules page tells an organizer to use.
  "Google Sheets", "Microsoft Excel",
  "Add Minor", "Adult Teams", "After Brackets", "Aiko Oda", "Aiko Tanaka",
  "Aiko Watanabe", "Alan Brook", "Alderbrook Kendo", "Alice Smith", "All Divisions",
  "Amy Smith", "Apache License", "App Hosting", "App Router", "Ashgrove Kendo",
  "Aya Abe", "Aya Oda", "Aya Watanabe", "Aya Ōta", "Bayside Kenyukai",
  "Bayside Kenyukai's", "Birchwood Kendo", "Cancelled Youth", "Cedar Hill",
  "Claude Code", "Clearwater Kendo", "Client Component", "Cliffview Kenyukai",
  "Cloud Build", "Cloud Datastore", "Cloud Logging", "Cloud Run", "Club's Saturday",
  "Club's Sunday", "Co-lead Name", "Consul General", "Court A's", "Court C's",
  "Court Manager", "Division Details", "Does Not", "Dojo's Sunday", "Dropped Sunday",
  "Dunmore Kendo", "Eastern Combined", "Eastern Standard", "Elmhurst Kendo",
  "Evanwood University", "Example Avenue", "Example Road", "Example State", "Sample Ave",
  "Fairmont Kendo", "Fighting Spirit", "Firebase Admin", "Firebase App",
  "Firebase Auth", "Firebase Authentication", "Firebase Management", "Firebase Rules",
  "Firebase Storage", "Firebase Web", "Firestore Database", "First Name",
  "First Winner", "Firstname Lastname", "Fixes Needed", "Foxglove Kendo",
  "Freshman Youth", "Freshman Youth's", "Girls Senior", "Glenlake Kendo",
  "Google Cloud", "Google Places", "Google Secret", "Gourmet Garden", "Grilled Beef",
  "Grilled Chicken", "Grovemont Kendo", "Guest Sensei", "Hana Sato",
  "Harborview Kendo", "Harper Kim", "Highfield Kendo", "Identity Platform",
  "Ironwood Kendo", "Jun Sato", "Junior Youth", "Junior Youth's", "Kaito Oda",
  "Kei Oda", "Kei Watanabe", "Ken Abe", "Ken Inoue", "Kendo Association", "Kendo Club",
  "Kendo Kai", "Kendo Seminar", "Kendo Tournament", "Kenji Kasai", "Kenji Nakamura",
  "Kenji Oda", "Kenji Odas", "Kenji Ota", "Kenji Ozawa", "Kenji Ōta", "Kenzo Ōta",
  "Kim's Total", "Kingsgate Kendo", "Lakeshore Kendo", "Last Name", "Long Annual",
  "Lynnwood Kendo", "Maple Ridge", "Master Sheet", "Match Board", "Match Board's",
  "Match Order", "Meadowridge Kendo", "Men Kyu", "Men's Kyu", "Men's Kyu's",
  "Men's Senior", "Men's Teams", "Mens Kyu", "Men’s Kyu", "Minor Pls", "Need Tenugui",
  "Needs Brackets", "New Club", "Nobody Ordered", "Northern Virginia",
  "Northgate Community", "Northgate Kendo", "Not Enterprise", "Not Listed",
  "Oakdale Kendo", "One More", "One-time Firebase", "Only Gym", "Open Divisions",
  "Open Dojos", "Orchard Hill", "Other Person", "Participant Information",
  "Pinehurst Kenyukai", "Ping Firestore", "Point Person", "Put App",
  "Quarrybank Kendo", "Regional Lead", "Registration Deadline", "Registration Info",
  "Rep Name", "Replaced Geist", "Riverbend Kendo", "Riverside Grand",
  "Riverside Sports", "Riverstone Kendo", "Robert Smith", "Robin Kowalski",
  "Romanised Japanese", "Round Robin", "Route Handler", "Running Nominatim",
  "Same Name", "Sample Dojo", "Sample Street", "Sat Lunch", "Saturday Seminar",
  "Second Place", "Secret Manager", "Seeding Results", "Select Event", "Senior Youth",
  "Server Action", "Server Component", "Server Function", "Server Functions",
  "Server-side Firebase", "Sho Ota", "Signed Waiver", "Smart Buttons", "Smoke Entry", "Smoke Member", "Smoke Other", "Smoke Rep",
  "Smoke Scratch", "Smoke Sensei", "Someone Else", "Somewhere Rather",
  "Sophomore Youth", "Sora Ōtsuru", "South Carolina", "Spring Cup",
  "Spring Promotions", "Spring Shinsa", "Springfield Kendo", "Springfield Taikai",
  "Stonebridge Kendo", "Summit Kendo", "Sun Lunch", "Sunday Count", "Sunday Dinner",
  "System Info", "Taikai Kendo", "Taka Kasai", "Tanaka Sensei", "Taro Oda",
  "Tatsu Kasai", "Tatsuya Kasai", "Test Child", "Test Division", "Test Street",
  "The Admin", "The Adult", "The App", "The Census", "The Changes", "The Divisions", "The Enter",
  "The Firebase", "The Firestore", "The Google", "The Match", "The Note", "The Prices",
  "The Print", "The Register", "The Seeding", "The Sunday", "The Team", "The Total",
  "The Very", "The Waiver", "Third One", "Third Two", "Thornbury Kendo", "Three Saturdays",
  "Tick Fought", "Toggle Sidebar", "Total Points", "Total Wins", "United States",
  "Unreachable Firestore", "Valeside Kenyukai", "View Rep", "View Staff",
  "Welcome Seminar", "What Junior", "Whatever Firestore", "Where Firebase",
  "Where Save", "Willowbrook University", "Windermere Kendo", "Women's Kyu",
  "Wraps Base", "Youth Fighting", "Youth Teams", "Yuki Abe", "Zzentry Smoketest", "Yuki Oda", "Yuki Ota",
  "Yuki Watanabe", "Zoe Adams", "Ōsaka Cup", "Ōta Sensei",
]);

/** A club's own name is two words often enough to look like somebody's. */
for (const dojo of SEED_DOJOS) NOT_A_NAME.add(dojo.name);

// ── Checks ──────────────────────────────────────────────────────────────────

check("no email address outside the domains reserved for examples", () => {
  // The project's own contact address is the one real one, on purpose: it is
  // how somebody reaches the maintainer, and it is in the README and the issue
  // templates deliberately.
  const PROJECT_CONTACT = "kendotaikaimaster@gmail.com";
  const ok = /@([A-Za-z0-9.-]*\.)?(taikai\.invalid|example\.(com|org|net)|[abx]\.(com|org)|else\.org|taikai-example\.iam\.gserviceaccount\.com)$|\.(invalid|test)$/i;
  complain(
    "real-looking email address(es)",
    scan(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) =>
      ok.test(m[0]) || m[0].toLowerCase() === PROJECT_CONTACT ? null : m[0]
    )
  );
});

check("every dojo abbreviation is one this repository ships", () => {
  const rx = /"([A-Z]{2,5})"/g;
  const words = new Set([
    // HTTP and the shell.
    "GET", "PUT", "POST", "PATCH", "HEAD", "FAIL", "DIRTY", "NEW", "REAL",
    // Units, formats and standards.
    "USD", "UTC", "AM", "PM", "MA", "US", "CA", "NY", "ID", "OK", "SVG", "PNG",
    "JPG", "PDF", "CSV", "URL", "API", "UI", "RGB", "NFD", "NFKD",
    // Rounds and division codes the app generates from a division's own name.
    "SF", "QF", "FY", "MK", "WK", "AB", "DIV", "JYT", "SYG",
    // Fixture strings that are not codes at all.
    "ABCD", "ADMIN", "KENJI", "RK",
  ]);
  complain(
    "dojo-shaped code(s) not in SEED_DOJOS",
    scan(rx, (m) =>
      SEED_CODES.has(m[1]) || PLACEHOLDER_CODES.has(m[1]) || words.has(m[1]) ? null : m[1]
    )
  );
});

check("every two-word name is built from the sample people", () => {
  /*
   * Anywhere, not only inside quotes. Sixteen real people were found in
   * comments after the quoted-only version of this passed.
   */
  const rx = /(?<![A-Za-z0-9_])([A-ZĀĒĪŌŪ][a-zā-ū'’-]{2,15}) ([A-ZĀĒĪŌŪ][a-zā-ū'’-]{2,20})(?![A-Za-z0-9_])/gu;
  complain(
    "name(s) not drawn from the sample roster",
    scan(rx, (m) =>
      NOT_A_NAME.has(`${m[1]} ${m[2]}`) || (SAMPLE_WORDS.has(m[1]) && SAMPLE_WORDS.has(m[2]))
        ? null
        : `${m[1]} ${m[2]}`
    )
  );
});

check("nothing cites a document that is not in this repository", () => {
  /*
   * `§` is banned outright, not only after a document name. An earlier pass
   * removed the names and left the section numbers — `— §7.` — which is worse
   * than the citation was: a reader cannot even tell what they are being sent
   * to. Fifty of those shipped.
   */
  complain(
    "citation(s) to material nobody reading this can open",
    scan(
      /(?:PLAN-[A-Z][A-Z-]+|START-HERE|GUIDING_PRINCIPLES|CHANGE-REQUESTS|§|\brequests?\s+\d+|\bsessions?\s+\d+|\bfindings?\s+\d+)/g
    )
  );
});

check("nothing points at one particular past event's paperwork", () => {
  /*
   * The fixtures were transcribed off a real event's printed program and
   * spreadsheets. The numbers are anonymised and worth keeping — a generator
   * checked against its own output is checked against nothing — but a comment
   * saying which workbook cell they came from describes a document only the
   * author has, and dates the event besides. A check states what it checks.
   *
   * Deliberately narrow. "Printed program", "transcribed" and "read off the
   * sheet" all stay: this app *produces* printed programs, and a draw typed in
   * from paper rather than generated is a feature with a name that reaches the
   * screen. What is caught is a year owning a document — `2025's form`, `the
   * 2024 workbook` — and the possessive that made one person's copy the
   * authority for a number.
   */
  complain(
    "reference(s) to one event's own paperwork",
    scan(
      new RegExp(
        [
          "20\\d\\d['’]s",
          "the (?:real|live) 20\\d\\d",
          "20\\d\\d (?:program|workbooks?|sheets?|data|draws?|entries|form|numbers|brackets?)",
          "the (?:workbooks?|spreadsheets?)\\b",
          "the organi[sz]er's own",
          "last year's (?:sheet|workbook|program|draws?|numbers?)",
        ].join("|"),
        "gi"
      )
    )
  );
});

check("no street address names a real place", () => {
  const towns = new Set(["Springfield", "Testville", "Sample City", "x", "X"]);
  complain(
    "address(es) naming a real town",
    scan(/city"?\s*:\s*"([^"]+)"/g, (m) => (towns.has(m[1]) ? null : m[1]))
  );
});

check("no phone number could ring anybody", () => {
  const ok = /^(\+1[ -]?)?\(?(000|555)\)?[ .-]/;
  complain(
    "dialable phone number(s)",
    scan(/(?:\+1[ -]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/g, (m) => (ok.test(m[0]) ? null : m[0]))
  );
});

check("no comment dates itself", () => {
  /*
   * "Rewritten on 2026-08-08", "until that role was removed on 2026-09-03".
   * Two hundred of these shipped, and every one points at a commit this
   * repository does not contain — the history here starts at the first public
   * commit. The decision and the reason it was made are what a comment is for;
   * when it happened is what version control is for.
   *
   * Only *comments* are checked. A date in a fixture, a rank date, an ISO
   * timestamp in a test — all data, all fine.
   */
  const dated = scan(
    /^\s*(?:\*|\/\/|#).*\b(?:on|since|until|from|before|after|dated|as of|added|removed|rewritten|written|changed|replaced|moved|built|shipped|fixed|renamed|introduced|split|merged|landed|corrected|deleted)\s+20\d\d-\d\d-\d\d/g,
    (m) => m[0].trim().slice(0, 70)
  );
  complain("comment(s) carrying a change date", dated);
});

check("nothing on the local denylist appears anywhere", () => {
  /*
   * A denylist, beside the enumerating checks rather than instead of them.
   *
   * Everything above works by listing what is *present* and subtracting what
   * the sample roster accounts for, which is the only way to catch what nobody
   * remembered. But it can only see things shaped like identifiers, and real
   * names have got past it: one with an ampersand in it, one that was a single
   * word, and a street address in capitals when the sweep had been for the same
   * address in title case.
   *
   * **The terms live outside the repository.** `scripts/.clean-terms` is
   * gitignored: one term per line, lower case, blank lines and `#` comments
   * skipped. A list of the things you are removing is not something to publish
   * alongside them, and a hashed list is not much better — an unsalted digest
   * of a city name is a dictionary away from being read.
   *
   * With no such file this passes and says so, which is the right default for
   * anybody who forks this: they have nothing to hide from their own event.
   */
  let terms = [];
  try {
    terms = readFileSync(join(ROOT, "scripts", ".clean-terms"), "utf8")
      .split("\n")
      .map((line) => line.trim().toLowerCase())
      .filter((line) => line !== "" && !line.startsWith("#"));
  } catch {
    console.log("  · no scripts/.clean-terms — denylist check skipped");
    return;
  }

  const found = [];
  for (const file of FILES) {
    if (file.path === "scripts/verify-clean.mjs") continue;
    file.lines.forEach((line, i) => {
      const haystack = line.toLowerCase();
      for (const term of terms) {
        if (!haystack.includes(term)) continue;
        found.push({ where: `${file.path}:${i + 1}`, line, value: term });
      }
    });
  }
  complain(`term(s) from the local denylist (${terms.length} loaded)`, found);
});

check("every hostname is one the app or its docs actually talk to", () => {
  const ok = new Set([
    "localhost", "127.0.0.1", "0.0.0.0", "example.com", "example.org", "x.test",
    "hotels.example.com", "tracking.example.com", "www.w3.org", "claude.com",
    "github.com",
    "help.github.com", "nextjs.org", "ui.shadcn.com", "bottosson.github.io",
    "console.firebase.google.com", "www.google.com", "www.paypal.com",
    "api-m.paypal.com", "api-m.sandbox.paypal.com", "api.resend.com",
    "nominatim.openstreetmap.org", "geocoding.geo.census.gov",
    // Federations whose published exam rules `docs/DESIGN-SHINSA.md` cites.
    "www.auskf.org", "www.eanet.com",
  ]);
  complain(
    "unexpected hostname(s)",
    scan(/https?:\/\/([A-Za-z0-9][A-Za-z0-9.-]*)/g, (m) =>
      ok.has(m[1]) || m[1].endsWith(".googleapis.com") || m[1].endsWith(".google.com")
        ? null
        : m[1]
    )
  );
});

// ── Result ──────────────────────────────────────────────────────────────────

if (failures.length > 0) {
  console.error(`\nverify:clean — ${failures.length} FAILED, ${passed} passed\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:clean — ${passed} checks passed`);
