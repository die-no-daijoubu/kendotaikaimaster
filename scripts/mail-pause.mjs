/**
 * Hold all outgoing mail, or let it go again.
 *
 *   npm run mail:status
 *   npm run mail:pause -- "walking the whole flow end to end"
 *   npm run mail:resume
 *   npm run mail:allow -- registrant-sign-in    # let one flow through the pause
 *   npm run mail:deny  -- registrant-sign-in    # and hold it again
 *   npm run mail:allow -- registration-confirmation --year 2099
 *
 * `allow` is the narrow door, and it is narrow on purpose. The held body proves
 * a link *works*; it cannot prove Resend *delivers* — the from-domain, the spam
 * placement, the thing that is only true in a real inbox. Letting one flow
 * through answers that without putting the bulk flows back on a live list of
 * 200 people. `deny` closes it, and so does `resume` followed by `pause`.
 *
 * **`registrant-sign-in` is both portals.** The dojo rep's magic link and the
 * registrant's are one flow — `/dojo` sends the same mail as `/register/manage`
 * with `from=/dojo` riding along. Allowing it for a dojo test also makes every
 * registrant sign-in live. That is usually fine, because each one is asked for
 * by the person receiving it and carries no bcc, but it is not nothing.
 *
 * Writes `settings/global.mailPaused`. **In Firestore rather than an
 * environment variable**, so that turning mail off and on again is one write
 * instead of two deploys — a deploy is exactly the step somebody skips when
 * they are in a hurry, and that is how a test pass ends up mailing 200 real
 * people.
 *
 * While paused, `sendMail` logs every message it would have sent to `mailLog`
 * with `status: "paused"` **and its full body**. That is deliberate and it is
 * the difference between a usable test and a blocked one: the registrant's
 * sign-in link and the dojo rep's are *delivered* by email rather than merely
 * announced by it, so pausing without keeping the body would quietly make
 * `/register/manage` and `/dojo` impossible to walk through.
 *
 * `npm run mail:log` prints them, links included.
 *
 * ## `--year`, the narrower door still
 *
 * An exception scoped to a year sends that flow **for that year only**, so a
 * confirmation can be delivered for real out of the rehearsal while the same
 * flow stays held for the live tournament. It is bounded by construction rather
 * than by care: a rehearsal year holds exactly the people an organizer typed
 * into it, so `registration-confirmation` allowed there cannot reach anybody
 * else even if a bulk flow fires while it is open.
 *
 * **Only the rehearsal year is accepted.** A `--year 2026` would be a way to
 * scope an exception to the live tournament, which is the thing the whole
 * mechanism exists to avoid — and it would read, at a glance in `mail:status`,
 * exactly like the safe case. `heldByPause` is the one reader; `verify:mail`
 * asserts both directions.
 */
import { readFileSync } from "node:fs";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.replace(/\r$/, "").match(/^([A-Z0-9_]+)=(.*)$/);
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
const db = getFirestore();
const ref = db.doc("settings/global");

// The only year an exception may be scoped to. Imported rather than typed,
// for the same reason `rehearsal-reset.mjs` imports it: a literal that drifted
// would scope an exception to a year nothing sends for, and the organizer
// would debug Resend over it.
const { REHEARSAL_YEAR } = await import("@/lib/rehearsal");

/**
 * Every member of the `MailFlow` union, so a typo is refused rather than
 * written. This script is plain node and cannot import the TypeScript type, so
 * the list is by hand — the same arrangement, and the same obligation, as
 * `MAIL_FLOWS` in `lib/system-info.ts`: a new flow needs a new entry here.
 *
 * Getting this wrong is quiet in the worst direction. An unrecognised name in
 * `except` matches nothing, so the flow somebody believed they had allowed
 * stays held and they debug Resend over their own typo.
 */
const FLOWS = [
  "registration-confirmation",
  "registration-edited",
  "registration-cancelled",
  "registration-withdrawn",
  "registration-reinstated",
  "invoice",
  "payment-receipt",
  "refund-recorded",
  "dojo-roster-link",
  "dojo-contact-added",
  "deadline-reminder",
  "division-changed",
  "admin-digest",
  "registrant-sign-in",
  "dojo-flag-raised",
  "waiver-requested",
];

const mode = process.argv[2];
const note = process.argv.slice(3).join(" ").trim();

const current = (await ref.get()).data() ?? {};

/** "paused", "paused except registrant-sign-in" — matches `describePause`. */
function describe(pause) {
  const except = pause?.except ?? [];
  if (!except.length) return "PAUSED";
  return `PAUSED except ${except.join(", ")}${pause?.exceptYear ? ` in ${pause.exceptYear}` : ""}`;
}

if (mode === "status") {
  console.log(
    current.mailPaused
      ? `${describe(current.mailPaused)} since ${current.mailPaused.at} by ${
          current.mailPaused.by
        }${current.mailPaused.note ? ` — ${current.mailPaused.note}` : ""}`
      : "Mail is live — messages are being sent."
  );
  if (current.mailPaused?.except?.length) {
    const scope = current.mailPaused.exceptYear;
    console.log(
      `\n${current.mailPaused.except.join(", ")} ${
        current.mailPaused.except.length === 1 ? "is" : "are"
      } being SENT for real${scope ? `, but only for ${scope}` : ""}. ` +
        `\`npm run mail:deny -- <flow>\` holds it again.`
    );
    if (!scope) {
      console.log(
        `No year scope: this reaches whoever is in the live year. ` +
          `\`--year ${REHEARSAL_YEAR}\` on allow narrows it to the rehearsal.`
      );
    }
  }
  process.exit(0);
}

if (mode === "allow" || mode === "deny") {
  const rest = process.argv.slice(3);
  const flow = rest.find((a) => !a.startsWith("--"));

  /**
   * `--year <y>`, and only the rehearsal year is accepted.
   *
   * Refusing every other value is the whole safety of the flag. `--year 2026`
   * would scope an exception to the live tournament — which is what this
   * mechanism exists to avoid — and in `mail:status` it would read almost
   * exactly like the safe case.
   */
  const yearAt = rest.indexOf("--year");
  const wantedYear = yearAt === -1 ? null : rest[yearAt + 1];
  if (yearAt !== -1 && wantedYear !== REHEARSAL_YEAR) {
    console.error(
      `--year only accepts ${REHEARSAL_YEAR}, the rehearsal year.\n` +
        `Scoping an exception to a real year would let a flow reach that year's registrants,\n` +
        `which is the thing this flag exists to prevent. Leave it off to allow the flow\n` +
        `everywhere, or pass --year ${REHEARSAL_YEAR} to allow it only in the rehearsal.`
    );
    process.exit(1);
  }
  if (mode === "deny" && yearAt !== -1) {
    console.error("--year is not a thing on deny: denying a flow removes it entirely.");
    process.exit(1);
  }

  if (!flow || !FLOWS.includes(flow)) {
    console.log(`Usage: mail-pause.mjs ${mode} <flow>\n\nKnown flows:`);
    for (const f of FLOWS) console.log(`  ${f}`);
    process.exit(1);
  }
  if (!current.mailPaused) {
    console.log("Mail is not paused — every flow is already sending. Nothing changed.");
    process.exit(0);
  }

  const before = current.mailPaused.except ?? [];
  const after =
    mode === "allow"
      ? before.includes(flow)
        ? before
        : [...before, flow].sort()
      : before.filter((f) => f !== flow);

  if (after.length === before.length && mode === "allow") {
    console.log(`${flow} was already allowed through the pause. Nothing changed.`);
    process.exit(0);
  }
  if (after.length === before.length) {
    console.log(`${flow} was not allowed through the pause. Nothing changed.`);
    process.exit(0);
  }

  const at = new Date().toISOString();
  /**
   * `update()`, **not** `set(..., { merge: true })`.
   *
   * This was wrong when it shipped and the bug is worth keeping written down,
   * because it failed in the one direction that matters. A merge write
   * *deep*-merges a nested map, so omitting `except` does not remove it: `deny`
   * rewrote `mailPaused` without the flow, Firestore merged the old `except`
   * straight back in, and the script printed "held again" over a switch that
   * had not moved. Mail an organizer believed they had stopped kept sending.
   *
   * `update()` on a top-level field replaces its value outright, which is what
   * was meant all along. `at`, `by` and `note` are carried through untouched:
   * this is not a new pause and must not look like one in the log.
   */
  /**
   * The scope is rewritten from this invocation, never merged forward.
   *
   * `allow --year 2099` sets it; `allow` without the flag *clears* it, because
   * "allow this flow" and "allow this flow in the rehearsal" are different
   * requests and the second must not silently survive the first. An emptied
   * `except` drops the scope with it — a scope with nothing to scope is a
   * value nobody would read correctly later.
   */
  const scope = mode === "allow" && yearAt !== -1 ? wantedYear : null;

  await ref.update({
    mailPaused: {
      at: current.mailPaused.at,
      by: current.mailPaused.by,
      ...(current.mailPaused.note ? { note: current.mailPaused.note } : {}),
      ...(after.length ? { except: after } : {}),
      ...(after.length && scope ? { exceptYear: scope } : {}),
    },
    updatedAt: at,
  });

  /**
   * Read back what is actually stored, and report *that*.
   *
   * The bug above printed a success message derived from what the script
   * intended to write rather than from what the document holds. Every line
   * below is now evidence — the same discipline the smoke scripts use when they
   * print what remains after cleaning up instead of claiming they cleaned up.
   */
  const stored = (await ref.get()).data()?.mailPaused;
  const actual = stored?.except ?? [];
  const wanted = mode === "allow" ? actual.includes(flow) : !actual.includes(flow);
  if (!wanted) {
    console.error(`WRITE DID NOT TAKE. ${flow} is ${actual.includes(flow) ? "still" : "not"} allowed.`);
    console.error(`Stored except: ${JSON.stringify(actual)}. Nothing else was changed.`);
    process.exit(1);
  }

  if (mode === "allow") {
    const storedScope = stored?.exceptYear ?? null;
    if (scope && storedScope !== scope) {
      console.error(`WRITE DID NOT TAKE. Expected exceptYear ${scope}, stored ${storedScope}.`);
      process.exit(1);
    }
    console.log(
      storedScope
        ? `${flow} now SENDS FOR REAL, through the pause — but only for ${storedScope}.`
        : `${flow} now SENDS FOR REAL, through the pause.`
    );
    if (flow === "registrant-sign-in") {
      console.log(
        "That is both portals — /dojo and /register/manage send the same flow.\n" +
          "Every registrant who asks for a sign-in link now gets one in their inbox."
      );
    }
    console.log(`Everything else is still held. State: ${describe(stored)}.`);
    console.log(`\`npm run mail:deny -- ${flow}\` puts it back.`);
  } else {
    console.log(`${flow} is held again. State: ${describe(stored)}.`);
  }
  process.exit(0);
}

if (mode === "pause") {
  if (current.mailPaused) {
    console.log(`Already paused since ${current.mailPaused.at}. Nothing changed.`);
    process.exit(0);
  }
  const entry = {
    at: new Date().toISOString(),
    by: env.FIREBASE_CLIENT_EMAIL ?? "unknown",
    ...(note ? { note } : {}),
  };
  await ref.set({ mailPaused: entry, updatedAt: entry.at }, { merge: true });
  console.log(`Mail PAUSED at ${entry.at}${note ? ` — ${note}` : ""}.`);
  console.log("Nothing will be sent. `npm run mail:resume` turns it back on.");
  process.exit(0);
}

if (mode === "resume") {
  if (!current.mailPaused) {
    console.log("Mail was not paused. Nothing changed.");
    process.exit(0);
  }
  const { FieldValue } = await import("firebase-admin/firestore");
  await ref.set(
    { mailPaused: FieldValue.delete(), updatedAt: new Date().toISOString() },
    { merge: true }
  );
  console.log(`Mail RESUMED. It was paused since ${current.mailPaused.at}.`);
  console.log("Messages are being sent again.");
  process.exit(0);
}

console.log("Usage: mail-pause.mjs status | pause [note] | resume | allow <flow> | deny <flow>");
process.exit(1);
