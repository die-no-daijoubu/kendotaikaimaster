/**
 * Wraps `firebase deploy --only apphosting` so the rollout writes down what it
 * shipped, instead of being recorded only by remembering to.
 *
 *   npm run deploy
 *   npm run deploy -- --account you@example.org
 *   npm run deploy -- --project other-project-id
 *
 * `firebase deploy --only apphosting` zips the working tree, not a commit — so
 * "what commit is this" is not implicit the way it would be with a container
 * build. This script records it explicitly: the commit, whether the tree was
 * clean, who deployed, and when — to `deploy-record.json`, so a rollout can be
 * traced back to a commit after the fact.
 *
 * **The project comes from `.env.local`, not from a constant.** Hardcoding it
 * would mean every fork of this repository ships somebody else's project id and
 * discovers it at the worst moment.
 *
 * **`--account` is passed through rather than switched to.** `firebase
 * login:use` changes the *global* active account, so deploying one project can
 * silently leave the CLI pointed at it — and the next deploy of a different
 * project, days later, fails with an `iam.serviceAccounts.actAs` error two
 * layers down. Naming the account per command leaves the global login alone.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

function sh(cmd, args) {
  return execFileSync(cmd, args, { encoding: "utf8", shell: true }).trim();
}

function flag(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : null;
}

// ── Which project ───────────────────────────────────────────────────────────

let project = flag("project");
if (!project && existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^FIREBASE_PROJECT_ID=(.*)$/);
    if (m) project = m[1].trim().replace(/^"|"$/g, "");
  }
}
if (!project) {
  console.error(
    "No project. Set FIREBASE_PROJECT_ID in .env.local, or pass --project <id>."
  );
  process.exit(1);
}

// ── Which account ───────────────────────────────────────────────────────────

const account = flag("account");
const active = sh("npx", ["firebase", "login:list"]).match(/Logged in as (\S+)/)?.[1] ?? "unknown";
const deployingAs = account ?? active;

if (!account) {
  console.log(
    `Deploying as the active login, ${active}. If that account has no access to\n` +
      `${project}, pass --account <email> rather than running \`firebase login:use\`.\n`
  );
}

// ── Deploy ──────────────────────────────────────────────────────────────────

const commit = sh("git", ["rev-parse", "HEAD"]);
const treeClean = sh("git", ["status", "--porcelain"]) === "";

if (!treeClean) {
  console.warn(
    "Working tree is not clean — the deployed zip will not match any single commit. " +
      "Commit first if that matters for this rollout."
  );
}

console.log(`Building (commit ${commit.slice(0, 7)}, tree ${treeClean ? "clean" : "dirty"})...`);
execFileSync("npm", ["run", "build"], { stdio: "inherit", shell: true });

console.log(`Deploying to ${project}...`);
execFileSync(
  "firebase",
  [
    "deploy",
    "--only",
    "apphosting",
    "--project",
    project,
    ...(account ? ["--account", account] : []),
  ],
  { stdio: "inherit", shell: true }
);

const record = {
  commit,
  treeClean,
  project,
  deployedAt: new Date().toISOString(),
  deployedBy: deployingAs,
};
writeFileSync("deploy-record.json", JSON.stringify(record, null, 2) + "\n");
console.log(
  `\nWrote deploy-record.json — commit ${commit.slice(0, 7)}, tree ${
    treeClean ? "clean" : "DIRTY"
  }, project ${project}.`
);

// ── Smoke the thing that was just deployed ──────────────────────────────────

/**
 * Because "it built" is not "it works".
 *
 * A rollout can succeed and still serve an app with no environment — that
 * happened here, and the two symptoms (auth/invalid-api-key in the browser,
 * empty Firestore reads on the server) both pointed somewhere else. Nothing
 * caught it except running smoke against production by hand, which nothing
 * scheduled. Now the deploy does it.
 *
 * **Never fails the deploy.** The rollout has already happened by this point;
 * exiting non-zero would say "deploy failed" about a deploy that succeeded. A
 * failure here means "it is live and something is wrong", which is a different
 * sentence and gets printed as one.
 */
if (process.argv.includes("--no-smoke")) {
  console.log("\nSkipping the post-deploy smoke run (--no-smoke).\n");
} else {
  const base = appBaseUrl();
  if (!base) {
    console.log(
      "\nNo APP_BASE_URL in apphosting.yaml, so the deployed site cannot be smoked.\n" +
        "Set it, or run: SMOKE_BASE_URL=<url> npm run smoke\n"
    );
  } else {
    console.log(`\nSmoking ${base} — the deployed site, not localhost.\n`);
    const res = spawnSync("npm", ["run", "--silent", "smoke"], {
      stdio: "inherit",
      shell: true,
      env: { ...process.env, SMOKE_BASE_URL: base },
    });
    if (res.status !== 0) {
      console.error(
        "\n" +
          "The deploy succeeded and the deployed site is FAILING its smoke checks.\n" +
          "That is live right now. Read the failures above before doing anything else.\n"
      );
    }
  }
}

/** The deployed origin, from the config the deploy just shipped. */
function appBaseUrl() {
  if (!existsSync("apphosting.yaml")) return null;
  const yaml = readFileSync("apphosting.yaml", "utf8");
  // `- variable: APP_BASE_URL` followed by its `value:` line.
  const m = yaml.match(/- variable:\s*APP_BASE_URL\s*\n\s*value:\s*"?([^"\n]+)"?/);
  return m ? m[1].trim() : null;
}
