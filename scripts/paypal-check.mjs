/**
 * Do the configured PayPal credentials actually work, and against which side?
 *
 *   npm run paypal:check
 *
 * Reads `apphosting.yaml` for what the deployment claims and `.env.local` for
 * the secret, then asks PayPal. Prints nothing secret — statuses, urls and
 * event names only.
 *
 * **This exists because two mistakes are invisible in a config file, and both
 * were made on the day the app first went live.**
 *
 * The first: a live and a sandbox credential are the same shape and the same
 * length, so a secret copied from the wrong side of the dashboard's toggle
 * looks completely correct and fails only when somebody tries to pay. The
 * check is to authenticate against *both* hosts and see which one accepts the
 * pair — exactly one should.
 *
 * The second is worse, because nothing fails at all until real money moves.
 * `PAYPAL_WEBHOOK_ID` is what verifies the signature on an incoming payment
 * notification. The id first configured here belonged to a different app in
 * the same PayPal account, and came back `404 INVALID_RESOURCE_ID` to these
 * credentials. Nothing on the site would have looked wrong: a registrant pays,
 * PayPal calls the webhook, verification fails against an id the app cannot
 * resolve, the event is rejected — and the registration never confirms. That is
 * the "money taken and nothing confirmed" failure found in the
 * sandbox, arriving by a different route.
 *
 * So the webhook is checked three ways: that the id resolves at all, that it
 * belongs to *these* credentials, and that it is subscribed to the one event
 * `webhook/handle.ts` acts on.
 */
import { readFileSync } from "node:fs";

const EVENT_THE_APP_ACTS_ON = "PAYMENT.CAPTURE.COMPLETED";
const HOSTS = {
  sandbox: "https://api-m.sandbox.paypal.com",
  live: "https://api-m.paypal.com",
};

function envFile() {
  const out = {};
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.replace(/\r$/, "").match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/**
 * One value out of apphosting.yaml by name, or null when it is absent.
 *
 * Finds `- variable: NAME` and takes the next `value:` line. A commented-out
 * block never matches, because those lines begin `# - variable:`, which is what
 * makes "absent" and "commented out" the same answer here — and they are the
 * same thing to the deployment.
 */
function deployedValue(name) {
  const yaml = readFileSync("apphosting.yaml", "utf8");
  const at = yaml.indexOf(`- variable: ${name}\n`);
  if (at === -1) return null;
  const m = yaml.slice(at).match(/\n\s*value:\s*"?([^"\n]+)"?/);
  return m ? m[1].trim() : null;
}

/** The live triple the deployment is built from. */
function deployed() {
  return {
    env: deployedValue("PAYPAL_ENV"),
    clientId: deployedValue("PAYPAL_CLIENT_ID"),
    publicClientId: deployedValue("NEXT_PUBLIC_PAYPAL_CLIENT_ID"),
    webhookId: deployedValue("PAYPAL_WEBHOOK_ID"),
  };
}

let problems = 0;
const bad = (msg) => {
  problems += 1;
  console.log(`  FAIL  ${msg}`);
};
const ok = (msg) => console.log(`  ok    ${msg}`);

const env = envFile();
const cfg = deployed();
const secret = env.PAYPAL_CLIENT_SECRET;

console.log(`\napphosting.yaml says PAYPAL_ENV=${cfg.env}`);
console.log(`client id  ${cfg.clientId?.slice(0, 10)}…${cfg.clientId?.slice(-4)}`);
console.log(`webhook    ${cfg.webhookId}\n`);

if (!secret) {
  console.error("PAYPAL_CLIENT_SECRET is empty in .env.local — nothing to check against.");
  process.exit(2);
}

// ── The two client id entries must agree ────────────────────────────────────
console.log("the two client id entries agree");
if (cfg.clientId === cfg.publicClientId) ok("PAYPAL_CLIENT_ID matches NEXT_PUBLIC_PAYPAL_CLIENT_ID");
else bad("the server and browser client ids differ — the buttons and the order would use different apps");

// ── Which environment do these credentials belong to? ───────────────────────
console.log("\nthe credentials belong to exactly one environment");
const tokens = {};
for (const [name, host] of Object.entries(HOSTS)) {
  const res = await fetch(`${host}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.access_token) {
    tokens[name] = body.access_token;
    if (name === cfg.env) ok(`${name} accepts them, and that is what PAYPAL_ENV says`);
    else bad(`${name} accepts them but PAYPAL_ENV says ${cfg.env} — the wrong gateway is configured`);
  } else if (name === cfg.env) {
    bad(`${name} rejected them (${body.error ?? res.status}) and that is what PAYPAL_ENV says`);
  } else {
    ok(`${name} rejects them, as it should`);
  }
}

// ── The webhook ─────────────────────────────────────────────────────────────
const token = tokens[cfg.env];
console.log("\nthe webhook is one this app owns, and hears the event we act on");
if (!token) {
  bad("cannot check the webhook — the credentials did not authenticate");
} else {
  const host = HOSTS[cfg.env];
  const res = await fetch(`${host}/v1/notifications/webhooks/${cfg.webhookId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const w = await res.json().catch(() => ({}));
  if (!res.ok) {
    bad(
      `${cfg.webhookId} is not visible to these credentials (${res.status} ${w.name ?? ""}) — ` +
        `every payment notification would fail verification and no registration would confirm`
    );
    const list = await (
      await fetch(`${host}/v1/notifications/webhooks`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    for (const each of list.webhooks ?? []) console.log(`        this app does own ${each.id} → ${each.url}`);
  } else {
    ok(`${cfg.webhookId} resolves and belongs to these credentials`);
    console.log(`        ${w.url}`);
    const events = (w.event_types ?? []).map((e) => e.name);
    if (events.includes(EVENT_THE_APP_ACTS_ON)) ok(`subscribed to ${EVENT_THE_APP_ACTS_ON}`);
    else bad(`not subscribed to ${EVENT_THE_APP_ACTS_ON} — captures would never be confirmed`);
    if (!w.url?.includes("/api/payments/webhook")) {
      bad(`the url does not point at this app's webhook route`);
    }
  }
}

// ── The rehearsal's own gateway ─────────────────────────────────────────────
/**
 * The `PAYPAL_SANDBOX_*` triple is what keeps `tournaments/2099` able to take
 * fake money once PAYPAL_ENV is live. It is optional — absent means a rehearsal
 * cart reads "payment is not switched on yet", which is safe — so an empty set
 * is reported and not failed. What is *not* safe is a half-filled one, or one
 * that turns out to point at the live gateway.
 */
console.log("\nthe rehearsal year has its own sandbox gateway");
const sbxId = deployedValue("PAYPAL_SANDBOX_CLIENT_ID");
const sbxPublicId = deployedValue("NEXT_PUBLIC_PAYPAL_SANDBOX_CLIENT_ID");
const sbxWebhook = deployedValue("PAYPAL_SANDBOX_WEBHOOK_ID");
const sbxSecret = env.PAYPAL_SANDBOX_CLIENT_SECRET;

if (!sbxId && !sbxSecret && !sbxWebhook) {
  console.log("  none    not configured — the rehearsal cannot take fake money, which is safe");
} else if (!sbxId || !sbxSecret || !sbxWebhook) {
  bad(
    "half configured — need PAYPAL_SANDBOX_CLIENT_ID, PAYPAL_SANDBOX_WEBHOOK_ID and " +
      "PAYPAL_SANDBOX_CLIENT_SECRET together"
  );
} else {
  if (sbxId === sbxPublicId) ok("the two sandbox client id entries agree");
  else bad("the server and browser sandbox client ids differ");
  if (sbxId === cfg.clientId) bad("the sandbox client id is the same as the live one — a rehearsal would reach the live gateway");

  let sbxToken = null;
  for (const [name, host] of Object.entries(HOSTS)) {
    const res = await fetch(`${host}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sbxId}:${sbxSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    const b = await res.json().catch(() => ({}));
    if (res.ok && b.access_token) {
      if (name === "sandbox") { sbxToken = b.access_token; ok("sandbox accepts the rehearsal credentials"); }
      else bad("the LIVE gateway accepts the rehearsal credentials — a rehearsal could move real money");
    } else if (name === "sandbox") {
      bad(`sandbox rejected the rehearsal credentials (${b.error ?? res.status})`);
    } else {
      ok("live rejects the rehearsal credentials, as it should");
    }
  }

  if (sbxToken) {
    const res = await fetch(`${HOSTS.sandbox}/v1/notifications/webhooks/${sbxWebhook}`, {
      headers: { Authorization: `Bearer ${sbxToken}` },
    });
    const w = await res.json().catch(() => ({}));
    if (!res.ok) bad(`${sbxWebhook} is not visible to the rehearsal credentials (${res.status})`);
    else {
      ok(`${sbxWebhook} resolves and belongs to them`);
      console.log(`        ${w.url}`);
      const events = (w.event_types ?? []).map((e) => e.name);
      if (!events.includes(EVENT_THE_APP_ACTS_ON)) bad(`not subscribed to ${EVENT_THE_APP_ACTS_ON}`);
      else ok(`subscribed to ${EVENT_THE_APP_ACTS_ON}`);
      // The sandbox handler is its own route; sharing the live one would let a
      // rehearsal capture be settled by the live webhook.
      if (!w.url?.endsWith("/api/payments/webhook/sandbox")) {
        bad(`the url must end /api/payments/webhook/sandbox, not ${w.url}`);
      } else ok("and points at the rehearsal's own route, not the live one");
    }
  }
}

console.log("");
if (problems) {
  console.error(`${problems} problem${problems === 1 ? "" : "s"}. Do not take payments until these are clear.\n`);
  process.exit(1);
}
console.log("PayPal configuration checks out.\n");
