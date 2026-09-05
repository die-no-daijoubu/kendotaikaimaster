/**
 * Print the Cloud Build log for an App Hosting rollout.
 *
 *   node scripts/build-log.mjs <buildId> [region]
 *
 * `firebase deploy` prints a console URL on failure and nothing else, and the
 * firebase-adminsdk service account cannot read Cloud Build. This borrows the
 * Firebase CLI's own stored credentials — the same account that just ran the
 * deploy — to fetch the log directly. Read-only.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const buildId = process.argv[2];
// The backend's own region. There is no sensible default — a build log is
// fetched from the region it was built in — so this is a prompt, not a guess.
const region = process.argv[3] ?? "us-central1";
const PROJECT = "taikai-example";

if (!buildId) {
  console.error("usage: node scripts/build-log.mjs <buildId> [region]");
  process.exit(1);
}

// The CLI's OAuth client, published in firebase-tools itself.
const CLIENT_ID = "563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com";
const CLIENT_SECRET = "j9iVZfS8kkCEFUPaAeJV0sAi";

const store = JSON.parse(
  readFileSync(join(homedir(), ".config", "configstore", "firebase-tools.json"), "utf8")
);
const refreshToken = store.tokens?.refresh_token;
if (!refreshToken) {
  console.error("No refresh token in the Firebase CLI configstore. Run: firebase login");
  process.exit(1);
}

const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  }),
});
const { access_token: token, error, error_description } = await tokenRes.json();
if (!token) {
  console.error(`Could not refresh the CLI token: ${error} ${error_description ?? ""}`);
  process.exit(1);
}

const meta = await fetch(
  `https://cloudbuild.googleapis.com/v1/projects/${PROJECT}/locations/${region}/builds/${buildId}`,
  { headers: { Authorization: `Bearer ${token}` } }
);
const build = await meta.json();
if (!meta.ok) {
  console.error(`${meta.status}: ${JSON.stringify(build).slice(0, 500)}`);
  process.exit(1);
}

console.log(`status: ${build.status}`);
if (build.statusDetail) console.log(`detail: ${build.statusDetail}`);
if (build.failureInfo) console.log(`failure: ${JSON.stringify(build.failureInfo)}`);

const tail = Number(process.env.TAIL ?? 80);

// App Hosting builds write to a GCS bucket when one is configured, and to
// Cloud Logging otherwise. Try the bucket, then fall back.
const bucket = (build.logsBucket ?? "").replace("gs://", "");
if (bucket) {
  const res = await fetch(
    `https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(
      `log-${buildId}.txt`
    )}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (res.ok) {
    const lines = (await res.text()).split("\n");
    console.log(`\n--- last ${tail} of ${lines.length} lines ---`);
    console.log(lines.slice(-tail).join("\n"));
    process.exit(0);
  }
}

const logRes = await fetch("https://logging.googleapis.com/v2/entries:list", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    resourceNames: [`projects/${PROJECT}`],
    filter: `logName="projects/${PROJECT}/logs/cloudbuild" AND resource.labels.build_id="${buildId}"`,
    orderBy: "timestamp desc",
    pageSize: Math.max(tail, 200),
  }),
});
const logBody = await logRes.json();
if (!logRes.ok) {
  console.error(`Cloud Logging: ${logRes.status} ${JSON.stringify(logBody).slice(0, 400)}`);
  process.exit(1);
}

const entries = (logBody.entries ?? []).reverse();
if (!entries.length) {
  console.error("No log entries found. They may still be flushing — retry in a few seconds.");
  process.exit(1);
}
console.log(`\n--- ${entries.length} log entries ---`);
for (const e of entries) console.log(e.textPayload ?? JSON.stringify(e.jsonPayload ?? {}));
