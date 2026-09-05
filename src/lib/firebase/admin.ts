import "server-only";

import {
  applicationDefault,
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/**
 * The Admin SDK, server-side only.
 *
 * All data access in this app goes through here — there are no client-side
 * Firestore reads. The client Firebase SDK exists solely to obtain an ID token
 * during sign-in. That keeps every authorization decision on the server, where
 * it can't be bypassed by editing what the browser sends.
 */

const APP_NAME = "taikai-admin";

/**
 * Explicit service-account credentials for local development, falling back to
 * the ambient identity in production.
 *
 * On App Hosting the container already runs as a service account, so
 * `applicationDefault()` works with no key material anywhere — nothing to leak
 * and nothing to rotate. Locally there is no ambient identity, so the key from
 * .env.local is used instead.
 */
function credentials() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;

  if (projectId && clientEmail && privateKey) {
    return cert({
      projectId,
      clientEmail,
      // Stored in .env with literal backslash-n, because a real newline would
      // end the value. Put the newlines back.
      privateKey: privateKey.replace(/\\n/g, "\n"),
    });
  }

  // Only the credential halves count as "partially configured". FIREBASE_PROJECT_ID
  // is legitimately set on its own in production, where it tells the ambient
  // service account which project it is acting on — treating that as an error
  // broke every sign-in on the first deploy.
  if (clientEmail || privateKey) {
    const missing = [
      !clientEmail && "FIREBASE_CLIENT_EMAIL",
      !privateKey && "FIREBASE_PRIVATE_KEY",
    ].filter(Boolean);
    throw new Error(
      `Firebase Admin is half-configured. Missing: ${missing.join(", ")}. ` +
        `Set both, or neither to use application default credentials. ` +
        `Run: node scripts/make-env-local.mjs <service-account.json>`
    );
  }

  return applicationDefault();
}

/**
 * Which project this app acts on.
 *
 * `verifyIdToken` checks the token's audience against this and throws
 * immediately if it is missing — so an undefined project id looks exactly like
 * an invalid token, which cost a deploy cycle to work out. App Hosting may
 * treat `FIREBASE_`-prefixed variables as reserved, and the ambient credential
 * does not imply a project the way a key file does, so several sources are
 * tried. `NEXT_PUBLIC_FIREBASE_PROJECT_ID` is last but is the one guaranteed to
 * be present, since the browser needs it too.
 */
function resolveProjectId(): string | undefined {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    undefined
  );
}

function app(): App {
  if (getApps().find((a) => a.name === APP_NAME)) return getApp(APP_NAME);

  const projectId = resolveProjectId();
  if (!projectId) {
    throw new Error(
      "No Firebase project id. Set FIREBASE_PROJECT_ID (or NEXT_PUBLIC_FIREBASE_PROJECT_ID). " +
        "Without it verifyIdToken cannot check the token audience and rejects every sign-in."
    );
  }

  return initializeApp({ credential: credentials(), projectId }, APP_NAME);
}

export function adminAuth(): Auth {
  return getAuth(app());
}

/**
 * Cached on `globalThis`, not in a module variable.
 *
 * Next re-evaluates modules across route boundaries and on hot reload, but
 * `getFirestore()` keeps returning the *same* underlying instance because
 * firebase-admin caches it on the app. A module-level variable therefore reads
 * as empty in the second module instance, which calls `settings()` a second
 * time on an already-configured Firestore — and that throws, taking down every
 * page that touches the database.
 *
 * `globalThis` outlives module re-evaluation within the process, so the
 * settings call happens exactly once.
 */
declare global {
  var __taikaiFirestore: Firestore | undefined;
}

export function db(): Firestore {
  if (!globalThis.__taikaiFirestore) {
    const instance = getFirestore(app());
    try {
      // Without this, a field written as `undefined` throws instead of being
      // omitted. We still build objects without undefined — this is the net,
      // not the plan.
      instance.settings({ ignoreUndefinedProperties: true });
    } catch (err) {
      // Already configured by an earlier module instance the global didn't
      // survive (a full dev-server reload). The settings are the same either
      // way, so this is safe to ignore — but only this specific error.
      if (!/already been initialized/i.test(String(err))) throw err;
    }
    globalThis.__taikaiFirestore = instance;
  }
  return globalThis.__taikaiFirestore;
}
