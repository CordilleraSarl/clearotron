// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — keys signed with an invented secret over an invented guest list; nothing is read from a run or sent
//
// AN OPERATIONS KEY THAT HOLDS GENERIC REACHES ONE ORGANISATION'S GENERIC: THE ONE IT WAS ISSUED FOR, OR THE ONLY ONE.
//
// Generic belongs to an organisation. A person's session reaches the Generic of the organisations they see; an
// operations key named only `generic`, and so reached the Generic of every organisation on the installation, and
// Generic filed under none. Now a key issued for one person in one organisation reaches that organisation's Generic.
// A key issued without one reaches the Generic of the installation's only organisation, as before, and none when the
// installation holds several, because which one it was meant for cannot be known. Generic filed under no organisation
// stays with full-grant keys, as the account gate already says of it. Orders follow the same rule. Every person,
// company and organisation here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "generic-boundary-"));
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
pinEnv(process.env, "CLEAROTRON_OUTBOX_DIR", join(ROOT, "clearance-outbox"));
mkdirSync(join(ROOT, "clearance-outbox"), { recursive: true });
const accessFile = join(ROOT, "guest-list.json");
pinEnv(process.env, "CLEAROTRON_ACCESS_FILE", accessFile);
const denylist = join(ROOT, "token-denylist");
writeFileSync(denylist, "");
process.env.TRADEMARK_MCP_TOKEN_DENYLIST = denylist;
process.env.TRADEMARK_MCP_TOKEN_SECRET = "invented-secret-for-this-test-only";
delete process.env.TRADEMARK_MCP_TOKEN_SECRET_PREVIOUS;

const ANNA = "anna@example.invalid";
const ONE = { tenants: { example: { accounts: ["example-studio"], users: { [ANNA]: "*" } } }, people: { [ANNA]: { run: true } } };
const TWO = { tenants: { ...ONE.tenants, other: { accounts: ["other-example"], users: { "cara@other.invalid": "*" } } }, people: ONE.people };
const guestList = (g) => writeFileSync(accessFile, typeof g === "string" ? g : JSON.stringify(g));

const { mintToken, resolveScope, accountVisible, authorize, tokenId } = await import("../../shared/scope.mjs");
const { filterByAccounts } = await import("../server.mjs");
const { stopRun } = await import("../lib/ops.mjs");
const QUEUE = join(ROOT, "queue");
mkdirSync(QUEUE, { recursive: true });
pinEnv(process.env, "CLEAROTRON_QUEUE_DIR", QUEUE);

const CAP = ["generic", "example-studio"];
const FIXED = mintToken({ scope: "ops", sub: "example-receiver", verbs: ["start_run"], accounts: CAP });
const BOUND = mintToken({ scope: "ops", sub: "example-receiver", verbs: ["start_run"], accounts: CAP, watchFor: { person: ANNA, organisation: "example" } });
const NO_GENERIC = mintToken({ scope: "ops", sub: "example-receiver", verbs: ["start_run"], accounts: ["example-studio"] });
const EVERY = mintToken({ scope: "ops", sub: "example-operator" });
const scopeOf = (token) => resolveScope({ innerToken: token });
const sees = (token, organisation) => accountVisible(scopeOf(token), "generic", organisation);
const order = (token, args = {}) => authorize(scopeOf(token), "start_run", { profileKey: "generic", ...args });
/** A clearance event for Generic in one organisation, as the outbox listing judges it: listed or not. */
const listed = (token, organisation) => filterByAccounts(scopeOf(token), "list_outbox_events",
  { ok: true, events: [{ file: "intake-rejected-example.pending", kind: "intake-rejected", account: "generic", organisation }] }).events.length === 1;

test("one organisation on the installation: a key holding Generic reaches its Generic and orders there, as before", () => {
  guestList(ONE);
  assert.equal(sees(FIXED, "example"), true);
  assert.equal(listed(FIXED, "example"), true);
  assert.equal(order(FIXED).tenant, "example", "an order naming no organisation is filed under the only one");
  assert.equal(order(FIXED, { tenant: "example" }).tenant, "example");
  assert.equal(accountVisible(scopeOf(FIXED), "example-studio"), true, "its companies are untouched");
});

test("another organisation's Generic, or one filed under none, is never a scoped key's", () => {
  guestList(TWO);
  for (const token of [FIXED, BOUND]) {
    assert.equal(sees(token, "other"), false);
    assert.equal(listed(token, "other"), false);
    assert.throws(() => order(token, { tenant: "other" }), /organisation "other"/);
    assert.equal(sees(token, null), false, "Generic filed under no organisation stays with full-grant keys");
  }
  guestList(ONE);
  assert.equal(sees(FIXED, null), false);
  assert.equal(sees(EVERY, "other"), true, "a key for every account still reaches everything");
});

test("several organisations: a key issued without one cannot say whose Generic it meant, so it reaches none", () => {
  guestList(TWO);
  assert.equal(sees(FIXED, "example"), false);
  assert.equal(listed(FIXED, "example"), false);
  assert.throws(() => order(FIXED), /Generic/);
  assert.throws(() => order(FIXED, { tenant: "example" }), /organisation "example"/);
  assert.equal(accountVisible(scopeOf(FIXED), "example-studio"), true, "its companies are untouched");
});

test("a key issued for one person in one organisation reaches that organisation's Generic, whatever else the installation holds", () => {
  guestList(TWO);
  assert.equal(sees(BOUND, "example"), true);
  assert.equal(listed(BOUND, "example"), true);
  assert.equal(order(BOUND).tenant, "example");
});

test("missing and revoked: no Generic on the key, an unreadable guest list, or a revoked key reach no Generic", () => {
  guestList(ONE);
  assert.equal(sees(NO_GENERIC, "example"), false);
  assert.throws(() => order(NO_GENERIC), /does not include account "generic"/);
  guestList("{ not a guest list");
  try {
    assert.equal(sees(FIXED, "example"), false, "a guest list that cannot be read admits no Generic");
    assert.equal(accountVisible(scopeOf(FIXED), "example-studio"), true, "and leaves the key's companies as they were");
  } finally { guestList(ONE); }
  // A second organisation added later takes the unnamed key's Generic away at its next call.
  assert.equal(sees(FIXED, "example"), true);
  guestList(TWO);
  assert.equal(sees(FIXED, "example"), false);
  writeFileSync(denylist, `${tokenId(BOUND).jti}\n`);
  try { assert.throws(() => scopeOf(BOUND), /revoked/); }
  finally { writeFileSync(denylist, ""); guestList(ONE); }
});

test("a queued Generic order is withdrawn only by a key that reaches its organisation; to any other it is not there", async () => {
  guestList(TWO);
  const queued = (id, tenant) => writeFileSync(join(QUEUE, `${id}.json`), JSON.stringify({ id, markName: "VELLUNOX", ...(tenant ? { tenant } : {}) }));
  queued("order-other", "other");
  queued("order-example", "example");
  assert.equal((await stopRun({ id: "order-other" }, { scope: scopeOf(BOUND) })).action, "not-found");
  assert.equal((await stopRun({ id: "order-example" }, { scope: scopeOf(FIXED) })).action, "not-found", "several organisations: not the unnamed key's");
  assert.equal((await stopRun({ id: "order-example" }, { scope: scopeOf(BOUND) })).action, "dequeued");
  assert.equal((await stopRun({ id: "order-other" }, { scope: scopeOf(EVERY) })).action, "dequeued", "a key for every account still reaches it");
  guestList(ONE);
});
