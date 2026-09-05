/**
 * Apply the parts of `taikai.config.json` that do not live in Firestore.
 *
 *   npm run apply              # report what would change
 *   npm run apply -- --write   # change it
 *
 * Two destinations, because the app reads them at two different times:
 *
 *   - **`.env.local`** gets `event.*` as `NEXT_PUBLIC_EVENT_*`. Those are
 *     build-time values — they appear in page metadata, print headings and
 *     transactional mail, all rendered before any Firestore read has happened,
 *     which is exactly why they cannot come from the database.
 *   - **`globals.css`** gets `brand.*` as OKLCH. A stylesheet is not data
 *     either.
 *
 * Everything else in the config — dates, venues, prices, dojos — is the
 * tournament itself and belongs to `npm run seed`.
 *
 * **The colours set the committed panel and the call-to-action, not the whole
 * palette.** Four tokens: the dark ground the mark sits on, the accent on it,
 * and the two that make the primary button follow. The neutral scale — page,
 * cards, borders, muted text — keeps its own hue, because deriving an entire
 * accessible palette from two hex values is a different and much larger job,
 * and getting it wrong is invisible until somebody cannot read a form label.
 * For more than this, edit `src/app/globals.css`; its header says what each
 * token is for.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

import { formatOklch, hexToOklch, oklchToHex } from "@/lib/color";

const WRITE = process.argv.includes("--write");
const CONFIG = "taikai.config.json";
const ENV = ".env.local";
const CSS = new URL("../src/app/globals.css", import.meta.url);

if (!existsSync(CONFIG)) {
  console.error(`No ${CONFIG}. Copy taikai.config.example.json and edit it.`);
  process.exit(1);
}

const config = JSON.parse(readFileSync(CONFIG, "utf8"));
const planned = [];

// ── .env.local ──────────────────────────────────────────────────────────────

const ENV_KEYS = [
  ["NEXT_PUBLIC_EVENT_NAME", config.event?.name, true],
  ["NEXT_PUBLIC_EVENT_LONG_NAME", config.event?.longName, true],
  ["NEXT_PUBLIC_ORGANISER_NAME", config.event?.organiser, true],
  ["NEXT_PUBLIC_CONTACT_EMAIL", config.event?.contactEmail, false],
  ["NEXT_PUBLIC_SITE_URL", config.event?.siteUrl, false],
  ["NEXT_PUBLIC_TIME_ZONE", config.event?.timeZone, false],
];

let envText = null;
if (!existsSync(ENV)) {
  if (ENV_KEYS.some(([, v]) => v)) {
    console.log(`  ! No ${ENV} yet — run scripts/make-env-local.mjs first. Skipping event names.\n`);
  }
} else {
  envText = readFileSync(ENV, "utf8");
  const eol = envText.includes("\r\n") ? "\r\n" : "\n";
  const lines = envText.split(/\r?\n/);

  for (const [key, value, quote] of ENV_KEYS) {
    if (!value) continue;
    // Quoted where the value can contain a space or an ampersand; a bare
    // `NAME=Taikai Kendo & Tournament` is a different string by the time a
    // shell has read it.
    const written = quote ? `"${value}"` : value;
    const line = `${key}=${written}`;
    const at = lines.findIndex((l) => l.startsWith(`${key}=`));

    if (at === -1) {
      lines.push(line);
      planned.push({ where: ENV, what: key, from: "(absent)", to: written });
    } else if (lines[at] !== line) {
      planned.push({ where: ENV, what: key, from: lines[at].slice(key.length + 1), to: written });
      lines[at] = line;
    }
  }
  envText = lines.join(eol);
}

// ── globals.css ─────────────────────────────────────────────────────────────

const brand = config.brand ?? {};

/**
 * `--brand-accent-foreground` and `--highlight-foreground` are both the
 * *primary* colour: they are the text drawn ON the accent, and an accent light
 * enough to be an accent needs dark text. That is the pairing that fails first
 * if somebody picks two light colours, which is why the contrast run below is
 * not optional.
 */
const TOKENS = [
  ["--brand-primary", brand.primary],
  ["--brand-accent", brand.accent],
  ["--brand-accent-foreground", brand.primary],
  ["--highlight", brand.accent],
  ["--highlight-foreground", brand.primary],
];

let css = readFileSync(CSS, "utf8");
let cssTouched = false;

for (const [token, hex] of TOKENS) {
  if (!hex) continue;

  const value = formatOklch(hexToOklch(hex));
  // Every definition, both themes. The --brand-* tokens appear once by design,
  // but --highlight is defined in `:root` AND in `.dark`; replacing only the
  // first would change the accent in light mode and leave dark mode on the old
  // colour — the sort of half-applied re-skin nobody notices until somebody
  // sends a screenshot of it.
  const re = new RegExp(`(^\\s*${token}:\\s*)([^;]+)(;)`, "gm");
  const found = [...css.matchAll(re)];
  if (!found.length) {
    console.log(`  ! ${token} is not defined in globals.css — skipped.`);
    continue;
  }
  if (found.every((f) => f[2].trim() === value)) continue;

  const back = oklchToHex(hexToOklch(hex));
  const drift = back.toLowerCase() !== hex.toLowerCase() ? `  (nearest in gamut: ${back})` : "";
  const was = [...new Set(found.map((f) => f[2].trim()))].join(", ");
  planned.push({ where: "globals.css", what: token, from: was, to: `${value}   ${hex}${drift}` });
  css = css.replace(re, `$1${value}$3`);
  cssTouched = true;
}

// ── Report, then write ──────────────────────────────────────────────────────

if (!planned.length) {
  console.log("Already applied. Nothing to change.");
  process.exit(0);
}

console.log(`\n${WRITE ? "Applying" : "Would apply"}:\n`);
let last = null;
for (const p of planned) {
  if (p.where !== last) {
    console.log(`  ${p.where}`);
    last = p.where;
  }
  console.log(`    ${p.what}`);
  console.log(`      ${p.from}  ->  ${p.to}`);
}

if (!WRITE) {
  console.log("\nRe-run with --write to apply.\n");
  process.exit(0);
}

if (envText !== null) writeFileSync(ENV, envText);
if (cssTouched) writeFileSync(CSS, css);
console.log("\nWritten.");

if (!cssTouched) {
  console.log("`npm run dev` picks these up on its own. A deployed build needs redeploying.\n");
  process.exit(0);
}

console.log("Checking contrast:\n");
const { spawnSync } = await import("node:child_process");
const res = spawnSync("npm", ["run", "--silent", "verify:contrast"], { encoding: "utf8", shell: true });
process.stdout.write(res.stdout ?? "");
if (res.status !== 0) {
  process.stderr.write(res.stderr ?? "");
  console.error(
    "\nContrast FAILED with these colours. They are written but not usable — pick a\n" +
      "darker primary or a lighter accent and run this again, or undo with\n" +
      "`git checkout src/app/globals.css`.\n"
  );
  process.exit(1);
}
console.log("\nDone. Restart `npm run dev` to see it.\n");
