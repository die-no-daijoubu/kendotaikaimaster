/**
 * Tail the App Hosting runtime logs.
 *
 *   node scripts/run-log.mjs [minutes] [filterSubstring]
 *
 * App Hosting runs on Cloud Run, so runtime errors land in Cloud Logging and
 * are invisible from the Firebase CLI. Uses the Firebase CLI's stored
 * credentials, same as build-log.mjs. Read-only.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PROJECT = "taikai-example";
const minutes = Number(process.argv[2] ?? 15);
const needle = process.argv[3] ?? "";

const CLIENT_ID = "563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com";
const CLIENT_SECRET = "j9iVZfS8kkCEFUPaAeJV0sAi";

const store = JSON.parse(
  readFileSync(join(homedir(), ".config", "configstore", "firebase-tools.json"), "utf8")
);
const res = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: store.tokens.refresh_token,
    grant_type: "refresh_token",
  }),
});
const { access_token: token } = await res.json();
if (!token) {
  console.error("Could not refresh the Firebase CLI token. Run: firebase login");
  process.exit(1);
}

const since = new Date(Date.now() - minutes * 60_000).toISOString();
const logRes = await fetch("https://logging.googleapis.com/v2/entries:list", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    resourceNames: [`projects/${PROJECT}`],
    filter: `resource.type="cloud_run_revision" AND timestamp >= "${since}"`,
    orderBy: "timestamp desc",
    pageSize: 300,
  }),
});
const body = await logRes.json();
if (!logRes.ok) {
  console.error(`${logRes.status}: ${JSON.stringify(body).slice(0, 500)}`);
  process.exit(1);
}

const entries = (body.entries ?? []).reverse();
if (!entries.length) {
  console.log(`No cloud_run_revision entries in the last ${minutes} minutes.`);
  process.exit(0);
}

let shown = 0;
for (const e of entries) {
  const text =
    e.textPayload ??
    e.jsonPayload?.message ??
    (e.jsonPayload ? JSON.stringify(e.jsonPayload) : "") ??
    "";
  if (needle && !text.includes(needle)) continue;
  const sev = (e.severity ?? "").padEnd(7);
  console.log(`${e.timestamp?.slice(11, 19)} ${sev} ${text}`);
  shown += 1;
}
if (!shown) console.log(`${entries.length} entries, none matching ${JSON.stringify(needle)}.`);
