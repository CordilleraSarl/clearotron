// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — keys signed with an invented secret over an invented guest list; nothing is read from a run or sent
//
// A WATCH DELIVERY KEY FOR ONE PERSON IS ISSUED THROUGH THE ONE ISSUER, ONLY WHEN ASKED FOR, AND WIDENS NOTHING.
//
// The issuer can now write the person a delivery key carries Watch notices for: one address in one organisation,
// asked for by name, on an operations key that states its own company list. Without it a key is issued exactly as
// before. A key for anything else, one with no company list, half a binding or a malformed one is refused and nothing
// is printed. The key is revoked like any other, and stops carrying notices when the person's access ends. It keeps the
// same verbs and companies as the same key issued without a person, so the binding narrows what it delivers and adds no
// reach. Every person, company and organisation here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "watch-key-issuer-"));
const OUTBOX = join(ROOT, "clearance-outbox");
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
pinEnv(process.env, "CLEAROTRON_OUTBOX_DIR", OUTBOX);
mkdirSync(OUTBOX, { recursive: true });
const accessFile = join(ROOT, "guest-list.json");
pinEnv(process.env, "CLEAROTRON_ACCESS_FILE", accessFile);
const denylist = join(ROOT, "token-denylist");
writeFileSync(denylist, "");
process.env.TRADEMARK_MCP_TOKEN_DENYLIST = denylist;
process.env.TRADEMARK_MCP_TOKEN_SECRET = "invented-secret-for-this-test-only";
delete process.env.TRADEMARK_MCP_TOKEN_SECRET_PREVIOUS;

const ANNA = "anna@example.invalid", BEN = "ben@example.invalid";
function setGrants({ anna = "*" } = {}) {
  writeFileSync(accessFile, JSON.stringify({
    tenants: {
      example: { name: "Example Organisation", accounts: ["example-studio", "example-labs"], users: { ...(anna ? { [ANNA]: anna } : {}), [BEN]: "*" } },
      other: { name: "Other Organisation", accounts: ["other-example"], users: { [ANNA]: "*" } },
    },
    people: { [ANNA]: { run: true }, [BEN]: { run: true } },
  }));
}
setGrants();

const { mintFromOptions } = await import("../mint-token.mjs");
const { resolveScope, verifyToken, authorize } = await import("../../shared/scope.mjs");
const { listOutboxEvents } = await import("../lib/ops.mjs");
const { filterByAccounts } = await import("../server.mjs");
const { writeOutboxPacket } = await import("../../driver/outbox.mjs");
const { startWatch } = await import("../../driver/watch/watches.mjs");
const { checkPass } = await import("../../driver/watch/checker.mjs");
const { noticePass } = await import("../../driver/watch/deliver.mjs");
const { HOUR_MS } = await import("../../driver/watch/health.mjs");

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "mint-token.mjs");
const T0 = Date.parse("2026-12-15T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);
mkdirSync(join(ROOT, "watching"), { recursive: true });
writeFileSync(join(ROOT, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));

const BASE = { scope: "ops", sub: "example-receiver", ttlDays: 30, verbs: ["claim_delivery", "mark_sent", "ack_event", "start_run"], accounts: ["generic", "example-studio"] };
const issue = (extra = {}) => mintFromOptions({ ...BASE, ...extra });
const FOR_ANNA = { watchFor: { person: ANNA, organisation: "example" } };
const scopeOf = (token) => resolveScope({ innerToken: token });
const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: process.env });
const CLI_BASE = ["--scope", "ops", "--sub", "example-receiver", "--verbs", "claim_delivery,mark_sent", "--accounts", "generic,example-studio"];

/** Each follower's notice for one filing whose status changes once, by address. */
async function noticesFor(number, people, account = "example-studio") {
  const read = { ok: true, office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox", owners: [], classes: [],
    status: { text: "APPLICATION_PUBLISHED", code: "APPLICATION_PUBLISHED", date: "2026-11-02" }, statusKey: "APPLICATION_PUBLISHED",
    source: "euipo", readAt: at(0.5).toISOString(), officeRecord: null, history: null, limitations: [] };
  for (const email of people)
    await startWatch(ROOT, { account, organisation: null, email, emailVerified: true, agent: "example-assistant" }, { read, now: at(0.5), intervalMs: HOUR_MS });
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox",
      statusCode: "OPPOSITION_PENDING", statusText: "OPPOSITION_PENDING", statusDate: "2026-12-03" }] }) };
  await checkPass(ROOT, { sourceFor: () => source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(2) });
  const before = new Set(readdirSync(OUTBOX));
  noticePass(ROOT, { now: at(2), handOff: writeOutboxPacket, outboxHas: (name) => existsSync(join(OUTBOX, `${name}.pending`)) });
  const out = {};
  for (const file of readdirSync(OUTBOX).filter((f) => !before.has(f) && f.startsWith("watch-")))
    out[JSON.parse(readFileSync(join(OUTBOX, file), "utf8")).recipient?.email] = file;
  for (const email of people) assert.ok(out[email], `${email}'s notice reached the outbox`);
  return out;
}
const listed = (token) => filterByAccounts(scopeOf(token), "list_outbox_events", listOutboxEvents()).events.map((e) => e.file);

test("asked for by name, the issuer writes one person in one organisation into the key and says so; otherwise nothing changes", () => {
  const bound = issue({ watchFor: { person: "  Anna@Example.invalid ", organisation: "example" } });
  assert.deepEqual(bound.claims.watchFor, { person: ANNA, organisation: "example" });
  assert.deepEqual(verifyToken(bound.token).watchFor, { person: ANNA, organisation: "example" });
  assert.ok(bound.notes.some((n) => n.startsWith(`watch-for: ${ANNA} in organisation example`)), "the summary names the person and organisation");
  const plain = issue();
  assert.equal(plain.claims.watchFor, null);
  assert.ok(!plain.notes.some((n) => /watch-for/.test(n)), "a key issued without a person says nothing of one");

  // The command line, as an operator runs it: the key alone on stdout, the summary with the binding on stderr.
  const run = cli([...CLI_BASE, "--watch-for", ANNA, "--organisation", "example"]);
  assert.equal(run.status, 0, run.stderr);
  const token = run.stdout.trim();
  assert.equal(run.stdout.split("\n").filter(Boolean).length, 1);
  assert.deepEqual(verifyToken(token).watchFor, { person: ANNA, organisation: "example" });
  assert.match(run.stderr, new RegExp(`watch-for: ${ANNA} in organisation example`));
  assert.ok(!run.stderr.includes(token), "the key itself is never in the summary");
});

test("anything but one person in one organisation on an operations key with its own companies is refused, and nothing is printed", () => {
  for (const [why, extra, pattern] of [
    ["a personal key", { scope: "account", sub: ANNA, verbs: null, accounts: null, ttlDays: 90, ...FOR_ANNA }, /only for an ops key/],
    ["a report link", { scope: "user", runId: "run-1", sub: null, verbs: null, accounts: null, ...FOR_ANNA }, /only for an ops key/],
    ["no company list", { accounts: null, ...FOR_ANNA }, /needs --accounts/],
    ["no organisation", { watchFor: { person: ANNA, organisation: "" } }, /go together/],
    ["no person", { watchFor: { person: "", organisation: "example" } }, /go together/],
    ["not an address", { watchFor: { person: "anna", organisation: "example" } }, /one person's address and one organisation key/],
    ["two addresses", { watchFor: { person: `${ANNA},${BEN}`, organisation: "example" } }, /one person's address and one organisation key/],
    ["two at signs", { watchFor: { person: "anna@@example.invalid", organisation: "example" } }, /one person's address and one organisation key/],
    ["two organisations", { watchFor: { person: ANNA, organisation: "example other" } }, /one person's address and one organisation key/],
  ]) assert.throws(() => issue(extra), pattern, why);

  for (const [why, args] of [
    ["person without organisation", [...CLI_BASE, "--watch-for", ANNA]],
    ["organisation without person", [...CLI_BASE, "--organisation", "example"]],
    ["a flag where the address goes", [...CLI_BASE, "--watch-for", "--organisation", "example"]],
    ["no company list", ["--scope", "ops", "--sub", "example-receiver", "--verbs", "mark_sent", "--watch-for", ANNA, "--organisation", "example"]],
    ["a personal key", ["--scope", "account", "--sub", ANNA, "--watch-for", ANNA, "--organisation", "example"]],
  ]) {
    const run = cli(args);
    assert.notEqual(run.status, 0, why);
    assert.equal(run.stdout, "", `${why}: no key printed`);
  }
});

test("revoked by its token id, or by the person's access ending, it carries nothing", async () => {
  setGrants();
  const key = issue(FOR_ANNA);
  const n = await noticesFor("099999401", [ANNA]);
  assert.ok(listed(key.token).includes(n[ANNA]), "while Anna may follow the company, her notice is listed");
  assert.ok(key.notes.some((line) => line.includes(key.claims.jti) && line.includes(denylist)), "the summary says how to revoke this key");
  writeFileSync(denylist, `${key.claims.jti}\n`);
  try { assert.throws(() => scopeOf(key.token), /revoked/); }
  finally { writeFileSync(denylist, ""); }
  setGrants({ anna: null });
  try { assert.ok(!listed(key.token).includes(n[ANNA]), "once Anna's access ends, her key lists nothing of hers"); }
  finally { setGrants(); }
});

test("the binding widens nothing: the same verbs and companies as without it, and only this person's Watch notices", async () => {
  setGrants();
  const bound = issue(FOR_ANNA), plain = issue();
  const strip = ({ watchFor: _w, jti: _j, exp: _e, ...rest }) => rest;
  assert.deepEqual(strip(bound.claims), strip(plain.claims), "every other claim is the plain key's");
  const [b, p] = [scopeOf(bound.token), scopeOf(plain.token)];
  assert.deepEqual([b.verbs, b.accounts], [p.verbs, p.accounts]);
  for (const scope of [b, p]) {
    assert.throws(() => authorize(scope, "start_run", { profileKey: "example-labs" }), /does not include account "example-labs"/);
    assert.throws(() => authorize(scope, "stop_run", { id: "j1" }), /verb-scoped/);
  }
  const event = "intake-rejected-example-labs.pending";
  writeFileSync(join(OUTBOX, event), JSON.stringify({ kind: "intake-rejected", account: "example-labs", organisation: null, agent: "example-assistant" }));
  assert.ok(!listed(bound.token).includes(event) && !listed(plain.token).includes(event), "a clearance event outside its companies stays off both");

  const n = await noticesFor("099999402", [ANNA, BEN]);
  const elsewhere = await noticesFor("099999403", [ANNA], "other-example");
  assert.ok(listed(bound.token).includes(n[ANNA]));
  assert.ok(!listed(bound.token).includes(n[BEN]), "another follower's notice in the same company is never carried");
  assert.ok(listed(plain.token).includes(n[BEN]), "which the plain key carries, as before");
  assert.ok(!listed(bound.token).includes(elsewhere[ANNA]), "nor Anna's own notice in another organisation");
});
