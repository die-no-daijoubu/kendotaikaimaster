/**
 * List or add Firebase Auth authorized domains.
 *
 *   node scripts/auth-domains.mjs <service-account.json>              # list
 *   node scripts/auth-domains.mjs <service-account.json> --add localhost
 *
 * Sign-in is refused from any origin not on this list (auth/unauthorized-domain).
 * `localhost` is needed for development; `example.org` and its www form
 * will be needed the moment the custom domain goes live.
 */
import { readFileSync } from "node:fs";
import { GoogleAuth } from "google-auth-library";

const args = process.argv.slice(2);
const keyPath = args[0] && !args[0].startsWith("--") ? args[0] : null;
const add = args.filter((a) => a !== "--add" && a !== keyPath);

/**
 * Credentials from the key file if one is named, otherwise from `.env.local`.
 *
 * The key file is a one-time download that people are told to keep out of the
 * repository, so by the time a domain needs adding — the day a custom domain
 * goes live — it is usually gone. `.env.local` already holds the same
 * credentials and is where every other script reads them from.
 */
function credentials() {
  if (keyPath) {
    const sa = JSON.parse(readFileSync(keyPath, "utf8"));
    return { projectId: sa.project_id, client_email: sa.client_email, private_key: sa.private_key };
  }

  const env = {};
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  if (!env.FIREBASE_PRIVATE_KEY) {
    console.error(
      "No service account. Pass a key file, or run scripts/make-env-local.mjs first.\n" +
        "  usage: node scripts/auth-domains.mjs [service-account.json] [--add <domain>...]"
    );
    process.exit(1);
  }
  return {
    projectId: env.FIREBASE_PROJECT_ID,
    client_email: env.FIREBASE_CLIENT_EMAIL,
    private_key: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  };
}

const { projectId, client_email, private_key } = credentials();
const auth = new GoogleAuth({
  credentials: { client_email, private_key },
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});
const token = (await (await auth.getClient()).getAccessToken()).token;
const url = `https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`;

async function call(method, u, body) {
  const res = await fetch(u, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text}`);
  return JSON.parse(text);
}

const current = await call("GET", url);
const domains = current.authorizedDomains ?? [];

if (!add.length) {
  console.log(`Authorized domains for ${projectId}:`);
  for (const d of domains) console.log(`  ${d}`);
  process.exit(0);
}

const missing = add.filter((d) => !domains.includes(d));
if (!missing.length) {
  console.log(`Already authorized: ${add.join(", ")}`);
  process.exit(0);
}

const updated = await call("PATCH", `${url}?updateMask=authorizedDomains`, {
  authorizedDomains: [...domains, ...missing],
});

console.log(`Added: ${missing.join(", ")}`);
console.log(`Now: ${(updated.authorizedDomains ?? []).join(", ")}`);
