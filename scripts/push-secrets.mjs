/**
 * Copy secret values from .env.local into Google Secret Manager for App Hosting.
 *
 *   node scripts/push-secrets.mjs [--dry-run]
 *
 * Values are piped on stdin, never passed as arguments — command lines end up
 * in shell history, process listings and CI logs.
 *
 * Only genuinely secret values go here. Anything the browser sees anyway
 * (NEXT_PUBLIC_*, the PayPal client id) stays plain text in apphosting.yaml;
 * pretending it is secret only makes rotation harder without making anything
 * safer.
 *
 * Two quirks of the Firebase CLI are worked around below:
 *   - It prompts "add this to apphosting.yaml?" *after* writing the secret,
 *     and that prompt fails when stdin is a pipe. The secret still exists, so
 *     success is judged by asking Secret Manager, not by the exit code.
 *   - On Windows the executable is firebase.cmd, which needs a shell.
 */
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const PROJECT = "taikai-example";
const DRY = process.argv.includes("--dry-run");
const WIN = process.platform === "win32";

/** Secret Manager name -> .env.local key. */
const SECRETS = {
  RESEND_API_KEY: "RESEND_API_KEY",
  PAYPAL_CLIENT_SECRET: "PAYPAL_CLIENT_SECRET",
  /**
   * The rehearsal year's gateway, and **not** a copy of the one above.
   *
   * Added 2026-08-29, when PAYPAL_ENV went live: from that point the ordinary
   * triple is the live one and nothing points at the sandbox, so a rehearsal
   * cart gets "payment is not switched on yet" until this exists. It was
   * missing from this map before, which meant adding it to `.env.local`
   * silently did nothing — the script skips what it is not told about.
   *
   * Empty is fine and is the state until somebody fills it in; the loop below
   * skips an empty value rather than writing a blank secret.
   */
  PAYPAL_SANDBOX_CLIENT_SECRET: "PAYPAL_SANDBOX_CLIENT_SECRET",
  DOJO_TOKEN_SECRET: "DOJO_TOKEN_SECRET",
  // An access-control list. Not cryptographic, but not something to leave in
  // a file that gets committed either.
  ALLOWED_EMAILS: "ALLOWED_EMAILS",
};

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  env[m[1]] = v;
}

function firebase(args, input) {
  return spawnSync(WIN ? "firebase.cmd" : "firebase", args, {
    input,
    encoding: "utf8",
    shell: WIN,
  });
}

function exists(name) {
  const out = firebase(["apphosting:secrets:describe", name, "--project", PROJECT]);
  return !/not found/i.test(`${out.stdout}${out.stderr}`);
}

let failed = 0;

for (const [secretName, envKey] of Object.entries(SECRETS)) {
  const value = env[envKey];
  if (!value) {
    console.log(`  skip     ${secretName} — ${envKey} is empty in .env.local`);
    continue;
  }
  if (DRY) {
    console.log(`  would set ${secretName} (${value.length} chars)`);
    continue;
  }

  firebase(
    ["apphosting:secrets:set", secretName, "--project", PROJECT, "--data-file", "-", "--force"],
    value
  );

  if (exists(secretName)) {
    console.log(`  ok       ${secretName} (${value.length} chars)`);
  } else {
    failed += 1;
    console.log(`  FAILED   ${secretName} — not present in Secret Manager afterwards`);
  }
}

if (failed) {
  console.error(`\n${failed} secret(s) failed.`);
  process.exit(1);
}
console.log("\nSecrets are in Secret Manager. Reference them from apphosting.yaml.");
