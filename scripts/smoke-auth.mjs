/**
 * Exercise /api/auth/session against a running dev server.
 *
 *   npm run dev          # in another terminal
 *   node scripts/smoke-auth.mjs
 *
 * Covers the parts of sign-in that do not need a real Google account: token
 * verification, the authorization decision, session-cookie minting, and that
 * the cookie actually opens /admin. The Google popup itself is client-side and
 * has to be clicked by a human.
 *
 * Creates a throwaway Firebase Auth user and deletes it at the end, whatever
 * happens.
 */
import { readFileSync } from "node:fs";
import { recordSmoke } from "./record-smoke.mjs";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const TEST_UID = "smoke-test-user";
const TEST_EMAIL = "smoke-test@taikai.invalid";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  env[m[1]] = v;
}

initializeApp({
  credential: cert({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  }),
});
const auth = getAuth();

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  ok    ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/** Trade a custom token for an ID token, the way the browser SDK would. */
async function idTokenFor(uid, claims) {
  const custom = await auth.createCustomToken(uid, claims);
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    }
  );
  const body = await res.json();
  if (!res.ok) throw new Error(`custom-token exchange failed: ${JSON.stringify(body)}`);
  return body.idToken;
}

try {
  // Reachability first, so a stopped dev server reads as that and not as a
  // pile of confusing assertion failures.
  try {
    await fetch(`${BASE}/login`);
  } catch {
    console.error(`\nNo server at ${BASE}. Start it with: npm run dev\n`);
    process.exit(2);
  }

  await auth
    .createUser({ uid: TEST_UID, email: TEST_EMAIL, emailVerified: true })
    .catch(async (err) => {
      if (err.code !== "auth/uid-already-exists") throw err;
      await auth.updateUser(TEST_UID, { email: TEST_EMAIL, emailVerified: true });
    });

  console.log("\n/api/auth/session");

  // 1. Garbage token
  let res = await fetch(`${BASE}/api/auth/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: "not-a-token", intent: "staff" }),
  });
  check("an unverifiable token is refused with 401", res.status === 401, `got ${res.status}`);

  // 2. Missing token
  res = await fetch(`${BASE}/api/auth/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  check("a missing token is a 400, not a 500", res.status === 400, `got ${res.status}`);

  // 3. Valid token, but the email is not authorized for the organizer app
  const idToken = await idTokenFor(TEST_UID);
  res = await fetch(`${BASE}/api/auth/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken, intent: "staff" }),
  });
  const denied = await res.json();
  check("an unlisted email is refused with 403", res.status === 403, `got ${res.status}`);
  check(
    "the refusal names the address that was refused",
    typeof denied.error === "string" && denied.error.includes(TEST_EMAIL),
    JSON.stringify(denied)
  );
  check(
    "no session cookie is issued on refusal",
    !(res.headers.get("set-cookie") ?? "").includes("__session="),
    res.headers.get("set-cookie") ?? "(none)"
  );

  // 4. The same token as a registrant — a different door, and it should open
  res = await fetch(`${BASE}/api/auth/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken, intent: "registrant" }),
  });
  const setCookie = res.headers.get("set-cookie") ?? "";
  check("a verified email is accepted as a registrant", res.status === 200, `got ${res.status}`);
  check("a session cookie is issued", setCookie.includes("__session="), setCookie.slice(0, 60));
  check("the cookie is httpOnly", /httponly/i.test(setCookie));
  check("the cookie is sameSite=lax", /samesite=lax/i.test(setCookie));

  // 5. That registrant session must NOT open the organizer app.
  //
  // Checked positively — an earlier version of this passed simply because
  // /admin was throwing, which is not the same thing as being refused. A
  // server error must fail here, not read as success.
  const cookie = setCookie.split(";")[0];
  res = await fetch(`${BASE}/admin`, { headers: { cookie }, redirect: "manual" });
  const html = res.status === 200 ? await res.text() : "";
  check("/admin renders rather than erroring", res.status === 200, `status ${res.status}`);
  check(
    "a registrant session is told it is not authorized",
    html.includes("Not authorized"),
    html.includes("Application error") || html.includes("digest")
      ? "page threw — the refusal was never reached"
      : `unexpected body (${html.length} bytes)`
  );
  check(
    "and is not shown the organizer navigation",
    !html.includes("System info") && !html.includes("Tournament setup"),
    "admin sidebar leaked to a registrant"
  );

  // 6. Anonymous access is bounced by the proxy
  res = await fetch(`${BASE}/admin`, { redirect: "manual" });
  check(
    "anonymous /admin redirects to /login",
    res.status === 307 || res.status === 302,
    `got ${res.status}`
  );
  check(
    "the redirect preserves where they were going",
    (res.headers.get("location") ?? "").includes("from=%2Fadmin"),
    res.headers.get("location") ?? "(none)"
  );

  // 7. An API route answers with a status code, not a login page
  res = await fetch(`${BASE}/api/admin/anything`, { redirect: "manual" });
  check("anonymous /api/admin is 401, not a redirect", res.status === 401, `got ${res.status}`);
} finally {
  await auth.deleteUser(TEST_UID).catch(() => {});
  const { getFirestore } = await import("firebase-admin/firestore");
  await getFirestore().collection("registrants").doc(TEST_UID).delete().catch(() => {});
  console.log("\ncleaned up test user");
}

if (failures.length) {
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
recordSmoke("auth", passed);
console.log(`\nsmoke-auth: ${passed} checks passed`);
