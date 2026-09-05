/**
 * Checks for the pure auth logic — role ranking, the bootstrap escape hatch,
 * and who may open a dojo's roster.
 *
 *   npm run verify
 *
 * These are the pieces that decide who gets in, and they are pure functions
 * precisely so they can be checked without a browser, a server or a database.
 *
 * The dojo half was token and cookie crypto once — signing, hashing, expiry,
 * tamper detection. The access model replaced that credential with a verified
 * email address checked against a dojo's contact list, so what is
 * worth checking changed with it: there is no signature to forge any more, and
 * the questions are whether a preference cookie can select a dojo it was not
 * granted, and whether the contact list can be widened past what was agreed.
 */
import assert from "node:assert/strict";

import { hasRole, isStaffRole, STAFF_ROLES } from "@/lib/roles-client";
import { bootstrapRoleFor } from "@/lib/bootstrap";
import {
  MAX_DOJO_CONTACTS,
  actorLabel,
  chooseDojo,
  contactProblem,
  dojosForContact,
  isContactOf,
  normalizeEmail,
  parseTeamChoice,
  removalProblem,
} from "@/lib/dojo-access";

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split("\n")[0]}`);
  }
}

// ── Role ranking ────────────────────────────────────────────────────────────

check("admin outranks everything", () => {
  // Admin is the top of the ladder. This check is about there *being* a top
  // rather than about its name.
  for (const role of STAFF_ROLES) {
    assert.equal(hasRole("admin", role), true, `admin should satisfy ${role}`);
  }
});

check("the ladder is exactly three rungs", () => {
  // Stated so that adding or removing a role is a deliberate edit here rather
  // than something the rest of the suite absorbs silently.
  assert.deepEqual([...STAFF_ROLES], ["admin", "staff", "viewer"], "highest first");
  assert.equal(isStaffRole("superadmin"), false, "the removed role grants nothing");
});

check("viewer satisfies only viewer", () => {
  assert.equal(hasRole("viewer", "viewer"), true);
  assert.equal(hasRole("viewer", "staff"), false);
  assert.equal(hasRole("viewer", "admin"), false);
});

check("staff can do a volunteer's work but not an admin's", () => {
  assert.equal(hasRole("staff", "viewer"), true);
  assert.equal(hasRole("staff", "staff"), true);
  assert.equal(hasRole("staff", "admin"), false);
});

check("no role at all is never sufficient", () => {
  assert.equal(hasRole(undefined, "viewer"), false);
});

check("isStaffRole rejects anything not in the map", () => {
  assert.equal(isStaffRole("admin"), true);
  assert.equal(isStaffRole("Admin"), false, "role check must be case-sensitive");
  assert.equal(isStaffRole("owner"), false);
  assert.equal(isStaffRole(""), false);
  assert.equal(isStaffRole(null), false);
  assert.equal(isStaffRole(undefined), false);
  // A hand-edited document could contain anything; guessing is worse than refusing.
  assert.equal(isStaffRole("constructor"), false);
  assert.equal(isStaffRole("toString"), false);
});

// ── Bootstrap escape hatch ──────────────────────────────────────────────────

function withAllowed(value, fn) {
  const before = process.env.ALLOWED_EMAILS;
  if (value === undefined) delete process.env.ALLOWED_EMAILS;
  else process.env.ALLOWED_EMAILS = value;
  try {
    fn();
  } finally {
    if (before === undefined) delete process.env.ALLOWED_EMAILS;
    else process.env.ALLOWED_EMAILS = before;
  }
}

check("an unlisted email gets nothing", () => {
  withAllowed("robin@example.com:admin", () => {
    assert.equal(bootstrapRoleFor("stranger@example.com"), null);
  });
});

check("email:role is honoured", () => {
  withAllowed("robin@example.com:staff,organiser@example.org:admin", () => {
    assert.equal(bootstrapRoleFor("robin@example.com"), "staff");
    assert.equal(bootstrapRoleFor("organiser@example.org"), "admin");
  });
});

check("a bare email defaults to the top role", () => {
  // The one guarantee this exists to provide: somebody can always get in and
  // grant everyone else access. The top role is `admin`.
  withAllowed("robin@example.com", () => {
    assert.equal(bootstrapRoleFor("robin@example.com"), "admin");
  });
});

check("matching ignores case and surrounding whitespace", () => {
  withAllowed("  Robin@Example.com : admin , other@example.com ", () => {
    assert.equal(bootstrapRoleFor("robin@example.com"), "admin");
    assert.equal(bootstrapRoleFor("ROBIN@EXAMPLE.COM"), "admin");
  });
});

check("an unrecognized role falls back to the top role, never to nothing", () => {
  // A typo must not silently lock everyone out of a brand-new deployment.
  // `superadmin` is now one such typo, which is the case worth naming.
  withAllowed("robin@example.com:wizard", () => {
    assert.equal(bootstrapRoleFor("robin@example.com"), "admin");
  });
  withAllowed("robin@example.com:superadmin", () => {
    assert.equal(bootstrapRoleFor("robin@example.com"), "admin", "the removed role is just a typo now");
  });
});

check("an unset or empty variable grants nothing", () => {
  withAllowed(undefined, () => {
    assert.equal(bootstrapRoleFor("robin@example.com"), null);
  });
  withAllowed("", () => {
    assert.equal(bootstrapRoleFor("robin@example.com"), null);
  });
});

check("a substring of a listed address does not match", () => {
  withAllowed("robin@example.com:admin", () => {
    assert.equal(bootstrapRoleFor("obin@example.com"), null);
    assert.equal(bootstrapRoleFor("robin@example.com.evil.test"), null);
  });
});

// ── Who may open a dojo's roster ────────────────────────────────────────────

const AKC = {
  id: "AKC",
  name: "Bayside Kenyukai",
  abbrev: "AKC",
  contacts: [
    { name: "Robin Hu", email: "Robin@Example.com", primary: true },
    { name: "Kenji Oda", email: "kenji@example.com", primary: false },
  ],
};
const CDK = {
  id: "CDK",
  name: "Clearwater Kendo Dojo",
  abbrev: "CDK",
  contacts: [{ name: "Regional Lead", email: "robin@example.com", primary: false }],
};
const NOBODY = { id: "ZZZ", name: "New Club", abbrev: "ZZZ" };

check("addresses match regardless of case and surrounding space", () => {
  assert.equal(normalizeEmail("  Robin@Example.COM "), "robin@example.com");
  assert.equal(isContactOf("ROBIN@example.com", AKC), true);
  assert.equal(normalizeEmail(undefined), "");
  assert.equal(normalizeEmail(42), "");
});

check("somebody who is not a contact gets nothing", () => {
  assert.equal(isContactOf("stranger@example.com", AKC), false);
  assert.deepEqual(dojosForContact("stranger@example.com", [AKC, CDK]), []);
  // The whole security model in one assertion: access is the intersection of a
  // verified address and a contact list, and an empty address intersects with
  // nothing rather than with everything.
  assert.deepEqual(dojosForContact("", [AKC, CDK]), []);
  assert.deepEqual(dojosForContact("anyone@example.com", [NOBODY]), []);
});

check("a contact gets exactly the dojos that list them", () => {
  const found = dojosForContact("kenji@example.com", [AKC, CDK]);
  assert.equal(found.length, 1);
  assert.equal(found[0].dojoId, "AKC");
  assert.equal(found[0].contactName, "Kenji Oda");
  assert.equal(found[0].primary, false);
});

check("somebody listed on two dojos gets both", () => {
  const found = dojosForContact("robin@example.com", [AKC, CDK]);
  assert.deepEqual(
    found.map((d) => d.dojoId),
    ["AKC", "CDK"],
    "sorted by dojo name: Bayside Kenyukai before Clearwater Kendo Dojo"
  );
});

check("the dojo preference selects only among what the address already grants", () => {
  const mine = dojosForContact("kenji@example.com", [AKC, CDK]);
  // The point of the whole cookie design: a hand-edited preference selects
  // nothing rather than selecting somebody else's dojo.
  assert.equal(chooseDojo(mine, "CDK").dojoId, "AKC");
  assert.equal(chooseDojo(mine, "../../admin").dojoId, "AKC");
  assert.equal(chooseDojo([], "AKC"), null);
});

check("with no preference, the dojo they are the primary contact for wins", () => {
  const both = dojosForContact("robin@example.com", [CDK, AKC]);
  assert.equal(chooseDojo(both).dojoId, "AKC", "primary on AKC, ordinary contact on CDK");
  assert.equal(chooseDojo(both, "CDK").dojoId, "CDK", "an honoured preference still wins");
});

// ── Adding and removing a co-lead ───────────────────────────────────────────

check("a co-lead needs a name and a real address", () => {
  assert.match(contactProblem({ name: "", email: "a@b.com" }, []), /name/i);
  assert.match(contactProblem({ name: "Kenji", email: "" }, []), /email/i);
  assert.match(contactProblem({ name: "Kenji", email: "not-an-address" }, []), /not an email/i);
  assert.equal(contactProblem({ name: "Kenji", email: "kenji@example.com" }, []), null);
});

check("somebody already on the list is not added twice", () => {
  assert.match(
    contactProblem({ name: "Robin", email: "ROBIN@example.com" }, AKC.contacts),
    /already/i
  );
});

check("the contact cap is enforced, not merely displayed", () => {
  // The organizer's condition on delegation: reps are not to add everyone.
  const full = Array.from({ length: MAX_DOJO_CONTACTS }, (_, i) => ({
    name: `Person ${i}`,
    email: `p${i}@example.com`,
    primary: i === 0,
  }));
  assert.match(contactProblem({ name: "One More", email: "extra@example.com" }, full), /\b6\b/);
  assert.equal(
    contactProblem({ name: "One More", email: "extra@example.com" }, full.slice(1)),
    null
  );
});

check("a dojo cannot lock itself out", () => {
  assert.match(removalProblem("robin@example.com", "robin@example.com", AKC.contacts), /own access/i);
  assert.match(removalProblem("kenji@example.com", "robin@example.com", [AKC.contacts[1]]), /at least one/i);
  assert.match(removalProblem("stranger@example.com", "robin@example.com", AKC.contacts), /not on/i);
  assert.equal(removalProblem("kenji@example.com", "robin@example.com", AKC.contacts), null);
});

check("a record says who did it, in a form that stays true", () => {
  assert.equal(actorLabel("Robin Hu", "robin@example.com"), "Robin Hu (robin@example.com)");
  assert.equal(actorLabel(undefined, "robin@example.com"), "robin@example.com");
  assert.equal(actorLabel("  ", "robin@example.com"), "robin@example.com");
  // A contact whose "name" is just their address should not read twice.
  assert.equal(actorLabel("Robin@example.com", "robin@example.com"), "robin@example.com");
});

// ── What the team dropdown may say ──────────────────────────────────────────

check("the team control accepts three preferences and a team id, and nothing else", () => {
  assert.deepEqual(parseTeamChoice("none"), { kind: "preference", preference: "none" });
  assert.deepEqual(parseTeamChoice("own-dojo"), { kind: "preference", preference: "own-dojo" });
  assert.deepEqual(parseTeamChoice("looking-for-open-team"), {
    kind: "preference",
    preference: "looking-for-open-team",
  });
  assert.deepEqual(parseTeamChoice("team:abc123"), { kind: "team", teamId: "abc123" });
});

check("the team control refuses junk rather than guessing", () => {
  for (const bad of [
    "",
    "team:",
    "  ",
    "captain",
    "TEAM:abc",
    null,
    undefined,
    42,
    { teamId: "abc" },
    // A document id, never a path — otherwise it names another collection.
    "team:../registrations/xyz",
    `team:${"x".repeat(200)}`,
  ]) {
    assert.equal(parseTeamChoice(bad), null, `should refuse: ${JSON.stringify(bad)}`);
  }
});

// ── Report ──────────────────────────────────────────────────────────────────

if (failures.length) {
  console.error(`\n${failures.length} failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}\n`);
  console.error(`${passed} passed, ${failures.length} failed`);
  process.exit(1);
}

console.log(`verify-auth: ${passed} checks passed`);
