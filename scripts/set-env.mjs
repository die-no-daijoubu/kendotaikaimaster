/**
 * Set keys in .env.local without rewriting the rest of it.
 *
 *   node scripts/set-env.mjs KEY=value KEY2=value2
 *
 * Values containing spaces should be quoted by the shell. Existing keys are
 * replaced in place; new ones are appended. Prints a redacted confirmation so
 * secrets do not end up in terminal scrollback.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const pairs = process.argv.slice(2).map((arg) => {
  const i = arg.indexOf("=");
  if (i < 1) {
    console.error(`Not a KEY=value pair: ${arg}`);
    process.exit(1);
  }
  return [arg.slice(0, i), arg.slice(i + 1)];
});

if (!pairs.length) {
  console.error("usage: node scripts/set-env.mjs KEY=value [KEY2=value2 ...]");
  process.exit(1);
}

const lines = existsSync(".env.local") ? readFileSync(".env.local", "utf8").split(/\r?\n/) : [];
const seen = new Set();

const next = lines.map((line) => {
  const m = line.match(/^([A-Z0-9_]+)=/);
  if (!m) return line;
  const hit = pairs.find(([k]) => k === m[1]);
  if (!hit) return line;
  seen.add(hit[0]);
  return `${hit[0]}=${hit[1]}`;
});

for (const [k, v] of pairs) {
  if (!seen.has(k)) next.push(`${k}=${v}`);
}

writeFileSync(".env.local", next.join("\n"));

const redact = (k, v) =>
  /KEY|SECRET|TOKEN|PASSWORD/i.test(k) && v ? `${v.slice(0, 6)}… (${v.length} chars)` : v;
for (const [k, v] of pairs) {
  console.log(`  ${seen.has(k) ? "updated" : "added  "} ${k}=${redact(k, v)}`);
}
