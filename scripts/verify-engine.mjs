/**
 * Checks that the two engine barrels reach nothing that needs a server.
 *
 *   npm run verify:engine
 *
 * Pure, and it never imports the engine — it reads source. Starting from
 * `lib/engine-day.ts` and `lib/engine-entry.ts` it follows every import
 * statement under `src/` and fails on the first file that imports
 * `server-only`, Firebase, Next, React, or anything under `app/` or
 * `components/`. That is the property the barrels exist to advertise, and a
 * module that quietly picks up a Firebase import should fail here on the same
 * day rather than when somebody tries to run the engine without a server.
 *
 * It also holds the barrels to being barrels: nothing in them but
 * `export … from` statements and comments.
 */
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve("src");
const BARRELS = ["src/lib/engine-day.ts", "src/lib/engine-entry.ts"];

/** A package or path that means "needs a server, a browser, or a framework". */
const FORBIDDEN = [
  /^server-only$/,
  /^firebase(\/|$)/,
  /^firebase-admin(\/|$)/,
  /^next(\/|$)/,
  /^react(\/|$)/,
  /^react-dom(\/|$)/,
  /^@\/app\//,
  /^@\/components\//,
  /^@\/hooks\//,
  /^@\/lib\/firebase\//,
  /^sonner$/,
  /^lucide-react/,
];

/** Files that must never be reachable — one request-bound module of each kind. */
const MUST_NOT_REACH = ["src/lib/brackets-admin.ts", "src/lib/config.ts", "src/lib/firebase/admin.ts", "src/lib/session.ts"];

/** A function whose module must be reachable, or the door leads nowhere. */
const MUST_REACH = ["src/lib/brackets/draw.ts", "src/lib/scoring/tally.ts", "src/lib/standings.ts", "src/lib/pricing/cart.ts", "src/lib/workbook/read.ts"];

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

const CANDIDATES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function firstFile(base) {
  for (const ext of CANDIDATES) {
    try {
      if (statSync(base + ext).isFile()) return base + ext;
    } catch {}
  }
  return null;
}

/** Every module specifier in `import`/`export … from` statements, comments stripped. */
function specifiers(file) {
  const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const out = [];
  const re = /(?:^|\n)\s*(?:import|export)\s[^;]*?\sfrom\s+["']([^"']+)["']|(?:^|\n)\s*import\s+["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1] ?? m[2]);
  return out;
}

function resolve(specifier, from) {
  if (specifier.startsWith("@/")) return firstFile(path.join(SRC, specifier.slice(2)));
  if (specifier.startsWith(".")) return firstFile(path.resolve(path.dirname(from), specifier));
  return null; // a package
}

/** Walk the import graph from the barrels. Returns the files reached and every violation. */
function walk() {
  const reached = new Map(); // file → the file that first imported it
  const violations = [];
  const queue = BARRELS.map((b) => path.resolve(b));
  for (const b of queue) reached.set(b, "(barrel)");
  while (queue.length) {
    const file = queue.shift();
    for (const spec of specifiers(file)) {
      if (FORBIDDEN.some((re) => re.test(spec))) {
        violations.push(`${path.relative(".", file)} imports "${spec}"`);
        continue;
      }
      const target = resolve(spec, file);
      if (!target) continue;
      if (!reached.has(target)) {
        reached.set(target, file);
        queue.push(target);
      }
    }
  }
  return { reached, violations };
}

const { reached, violations } = walk();

check("nothing reachable from the barrels imports a server, a browser or a framework", () => {
  assert.deepEqual(violations, [], violations.join("\n    "));
});

check("no request-bound module is reachable", () => {
  for (const file of MUST_NOT_REACH) {
    const abs = path.resolve(file);
    assert.ok(!reached.has(abs), `${file} is reachable, imported by ${path.relative(".", reached.get(abs) ?? "")}`);
  }
});

check("the doors lead somewhere", () => {
  for (const file of MUST_REACH) assert.ok(reached.has(path.resolve(file)), `${file} is not reachable`);
});

check("a barrel is only re-exports", () => {
  for (const barrel of BARRELS) {
    const text = readFileSync(barrel, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const statement of text.split(";").map((s) => s.trim()).filter(Boolean)) {
      assert.ok(statement.startsWith("export "), `${barrel}: "${statement.slice(0, 40)}…" is not a re-export`);
      assert.match(statement, /\sfrom\s+["']@\/lib\//, `${barrel}: "${statement.slice(0, 40)}…" does not re-export a lib module`);
    }
  }
});

if (failures.length) {
  console.error(`verify:engine — ${failures.length} failed, ${passed} passed\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  process.exit(1);
}
console.log(`verify:engine — ${passed} checks passed; ${reached.size} modules reachable from the two barrels, all pure`);
