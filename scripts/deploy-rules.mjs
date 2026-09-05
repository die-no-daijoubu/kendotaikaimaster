/**
 * Deploy firestore.rules using the service account.
 *
 *   node scripts/deploy-rules.mjs <service-account.json>
 *
 * The Firebase CLI needs an interactive login with project access, and the
 * signed-in CLI accounts here don't have any on taikai-example. The service
 * account does, so this talks to the Firebase Rules API directly:
 * create a ruleset, then point the cloud.firestore release at it.
 */
import { readFileSync } from "node:fs";
import { GoogleAuth } from "google-auth-library";

const keyPath = process.argv[2];
if (!keyPath) {
  console.error("usage: node scripts/deploy-rules.mjs <service-account.json>");
  process.exit(1);
}

const sa = JSON.parse(readFileSync(keyPath, "utf8"));
const projectId = sa.project_id;
const source = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

const auth = new GoogleAuth({
  keyFile: keyPath,
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});
const token = (await (await auth.getClient()).getAccessToken()).token;

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url}\n  ${res.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

const base = `https://firebaserules.googleapis.com/v1/projects/${projectId}`;

const ruleset = await call("POST", `${base}/rulesets`, {
  source: { files: [{ name: "firestore.rules", content: source }] },
});
console.log(`Created ruleset ${ruleset.name}`);

// The release may or may not exist yet; PATCH with updateMask handles both
// once the release exists, so try that first and fall back to creating it.
const releaseName = `projects/${projectId}/releases/cloud.firestore`;
try {
  await call("PATCH", `https://firebaserules.googleapis.com/v1/${releaseName}`, {
    release: { name: releaseName, rulesetName: ruleset.name },
  });
  console.log("Updated release cloud.firestore");
} catch {
  await call("POST", `${base}/releases`, {
    name: releaseName,
    rulesetName: ruleset.name,
  });
  console.log("Created release cloud.firestore");
}

const active = await call("GET", `https://firebaserules.googleapis.com/v1/${releaseName}`);
console.log(`Live ruleset: ${active.rulesetName}`);
console.log(active.rulesetName === ruleset.name ? "Deployed." : "! Release does not point at the new ruleset.");
