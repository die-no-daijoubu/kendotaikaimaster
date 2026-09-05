/**
 * One-time Firebase project bootstrap.
 *
 *   node scripts/setup-firebase.mjs <service-account.json> [--location us-east1]
 *
 * Enables the APIs the app needs, creates the Firestore database, and turns on
 * the sign-in methods. Idempotent — re-running reports "already done" rather
 * than failing, so it doubles as a status check.
 *
 * The Firestore location is permanent. It is required as an explicit flag
 * rather than defaulted, because a wrong value here cannot be undone.
 */
import { readFileSync } from "node:fs";
import { GoogleAuth } from "google-auth-library";

const keyPath = process.argv[2];
const locIdx = process.argv.indexOf("--location");
const location = locIdx > -1 ? process.argv[locIdx + 1] : null;

if (!keyPath) {
  console.error("usage: node scripts/setup-firebase.mjs <service-account.json> --location <region>");
  process.exit(1);
}

const sa = JSON.parse(readFileSync(keyPath, "utf8"));
const projectId = sa.project_id;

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
  let parsed = null;
  const text = await res.text();
  try {
    parsed = JSON.parse(text);
  } catch {
    /* non-JSON error body */
  }
  return { ok: res.ok, status: res.status, body: parsed ?? text };
}

function report(label, r, okWhen = () => true) {
  if (r.ok && okWhen(r)) {
    console.log(`  ok       ${label}`);
    return true;
  }
  const msg = r.body?.error?.message ?? JSON.stringify(r.body).slice(0, 200);
  // A conflict means someone already did it. That is success for our purposes.
  if (r.status === 409 || /already exists|ALREADY_EXISTS/i.test(msg)) {
    console.log(`  exists   ${label}`);
    return true;
  }
  console.log(`  FAILED   ${label}\n           ${r.status} ${msg}`);
  return false;
}

// ── 1. Project number (service enablement is keyed by number, not id) ────────
const proj = await call("GET", `https://firebase.googleapis.com/v1beta1/projects/${projectId}`);
if (!proj.ok) {
  console.error("Cannot read the project. Check the service account.", proj.body);
  process.exit(1);
}
const projectNumber = proj.body.projectNumber;
console.log(`\nProject ${projectId} (${projectNumber})\n`);

// ── 2. Enable APIs ──────────────────────────────────────────────────────────
console.log("APIs");
const services = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "firebaserules.googleapis.com",
  "secretmanager.googleapis.com",
];
for (const svc of services) {
  const r = await call(
    "POST",
    `https://serviceusage.googleapis.com/v1/projects/${projectNumber}/services/${svc}:enable`,
    {}
  );
  report(svc, r);
}

// ── 3. Firestore database ───────────────────────────────────────────────────
console.log("\nFirestore");
const dbs = await call("GET", `https://firestore.googleapis.com/v1/projects/${projectId}/databases`);
const existing = dbs.ok ? (dbs.body.databases ?? []) : [];
const def = existing.find((d) => d.name.endsWith("/(default)"));

if (def) {
  console.log(`  exists   (default) in ${def.locationId} · ${def.type}`);
} else if (!location) {
  console.log("  SKIPPED  no --location given, and the location is permanent.");
} else {
  const r = await call(
    "POST",
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases?databaseId=(default)`,
    {
      locationId: location,
      type: "FIRESTORE_NATIVE",
      concurrencyMode: "PESSIMISTIC",
      appEngineIntegrationMode: "DISABLED",
      // Point-in-time recovery: 7 days of rollback for an accidental mass
      // delete. Cheap insurance on a dataset this small.
      pointInTimeRecoveryEnablement: "POINT_IN_TIME_RECOVERY_ENABLED",
      deleteProtectionState: "DELETE_PROTECTION_ENABLED",
    }
  );
  report(`create (default) in ${location}`, r);
}

// ── 4. Identity Platform + sign-in methods ──────────────────────────────────
console.log("\nAuth");
const cfgUrl = `https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`;
let cfg = await call("GET", cfgUrl);

if (!cfg.ok && cfg.status === 404) {
  const init = await call(
    "POST",
    `https://identitytoolkit.googleapis.com/v2/projects/${projectId}/identityPlatform:initializeAuth`,
    {}
  );
  report("initialize Identity Platform", init);
  cfg = await call("GET", cfgUrl);
} else if (cfg.ok) {
  console.log("  exists   Identity Platform initialized");
}

if (cfg.ok) {
  // Email-link sign-in for registrants: email enabled, password NOT required.
  const r = await call(
    "PATCH",
    `${cfgUrl}?updateMask=signIn.email.enabled,signIn.email.passwordRequired`,
    { signIn: { email: { enabled: true, passwordRequired: false } } }
  );
  report("email-link sign-in", r);

  const idps = await call(
    "GET",
    `https://identitytoolkit.googleapis.com/v2/projects/${projectId}/defaultSupportedIdpConfigs`
  );
  const google = (idps.body?.defaultSupportedIdpConfigs ?? []).find((c) =>
    c.name.endsWith("google.com")
  );
  if (google?.enabled) {
    console.log("  ok       Google sign-in enabled");
  } else {
    console.log(
      "  TODO     Google sign-in — enable in the Firebase console.\n" +
        "           Authentication > Sign-in method > Google. The console mints the\n" +
        "           OAuth client for you; the API needs one that already exists."
    );
  }

  const domains = cfg.body?.authorizedDomains ?? [];
  console.log(`  info     authorized domains: ${domains.join(", ") || "(none)"}`);
}

console.log("\nDone.\n");
