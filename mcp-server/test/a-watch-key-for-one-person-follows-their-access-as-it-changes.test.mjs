// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — invented people, companies and filings in a temporary outbox and guest list; keys signed with an invented secret; nothing is sent
//
// A DELIVERY KEY ISSUED FOR ONE PERSON IN ONE ORGANISATION CARRIES THAT PERSON'S WATCH NOTICES, IN THE COMPANIES THEY
// MAY FOLLOW THERE AT THE MOMENT IT ASKS, AND NOTHING ELSE CHANGES.
//
// A key's company list is written when it is issued, so a company created afterwards stayed out of reach until the key
// was issued again: the person followed filings there in the portal and no notice ever reached them. A key issued for
// one person in one organisation answers that question from the guest list at each listing and claim instead. It
// carries only notices addressed to that person, never another follower's in the same company, and never one from
// another organisation. Removing access hides a notice already queued and withdraws it at the claim. A send already
// claimed still settles once. Runs, clearance events and every other verb stay on the key's own company list. A key
// issued without a person stays exactly as it was. Every person, company, organisation and filing here is invented.
import { test } from "node:test";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "watch-person-key-"));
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

const ANNA = "anna@example.invalid";
const BEN = "ben@example.invalid";
const CARA = "cara@other.invalid";

/** The guest list: Example Organisation with its companies, and another organisation. */
function setGrants({ example = ["example-studio"], other = ["other-example"], anna = "*", annaInOther = null, annaRuns = true } = {}) {
  writeFileSync(accessFile, JSON.stringify({
    tenants: {
      example: { name: "Example Organisation", accounts: example, users: { ...(anna ? { [ANNA]: anna } : {}), [BEN]: "*" } },
      other: { name: "Other Organisation", accounts: other, users: { [CARA]: "*", ...(annaInOther ? { [ANNA]: annaInOther } : {}) } },
    },
    people: { [ANNA]: { run: annaRuns }, [BEN]: { run: true }, [CARA]: { run: true } },
  }));
}
setGrants();

const { mintToken, resolveScope, verifyToken, authorize, tokenId } = await import("../../shared/scope.mjs");
const { claimDelivery, markSent, ackEvent, listOutboxEvents } = await import("../lib/ops.mjs");
const { filterByAccounts } = await import("../server.mjs");
const { writeOutboxPacket } = await import("../../driver/outbox.mjs");
const { startWatch } = await import("../../driver/watch/watches.mjs");
const { checkPass } = await import("../../driver/watch/checker.mjs");
const { noticePass } = await import("../../driver/watch/deliver.mjs");
const { receipts } = await import("../../driver/watch/notices.mjs");
const { HOUR_MS } = await import("../../driver/watch/health.mjs");
const { requestDeliveryTest } = await import("../../driver/watch/delivery-test.mjs");
const { callerOf, NOT_HERE } = await import("../lib/watch.mjs");
const { makeHttpHandler } = await import("../lib/http-handler.mjs");
const { makeServer } = await import("../server.mjs");
const { mcpServe } = await import("../lib/mcp-serve.mjs");
const { RateLimiter } = await import("../lib/ratelimit.mjs");
const { mcpToolCall } = await import("../../driver/portal-mcp-client.mjs");

const T0 = Date.parse("2026-12-15T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);
mkdirSync(join(ROOT, "watching"), { recursive: true });
writeFileSync(join(ROOT, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));

// Each receiving connection holds one key. Its own company list is what it was issued with; the bound ones also name
// the person and organisation they deliver for.
const CAP = ["generic", "example-studio"];
const VERBS = ["claim_delivery", "mark_sent", "ack_event", "start_run"];
const keyOf = (extra = {}) => mintToken({ scope: "ops", sub: "example-receiver", verbs: VERBS, accounts: CAP, ...extra });
const scopeOf = (token) => resolveScope({ innerToken: token });
const ANNA_KEY = keyOf({ watchFor: { person: ANNA, organisation: "example" } });
const BEN_KEY = keyOf({ watchFor: { person: BEN, organisation: "example" } });
const CARA_KEY = mintToken({ scope: "ops", sub: "other-receiver", verbs: VERBS, accounts: ["other-example"], watchFor: { person: CARA, organisation: "other" } });
const FIXED_KEY = keyOf();

/** One filing several people watch in one company, whose status changes once: each follower's notice, by address. */
async function noticesFor(number, people, home = { account: "example-studio", organisation: null }) {
  const read = { ok: true, office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox", owners: [], classes: [],
    status: { text: "APPLICATION_PUBLISHED", code: "APPLICATION_PUBLISHED", date: "2026-11-02" }, statusKey: "APPLICATION_PUBLISHED",
    source: "euipo", readAt: at(0.5).toISOString(), officeRecord: null, history: null, limitations: [] };
  for (const email of people)
    await startWatch(ROOT, { ...home, email, emailVerified: true, agent: "example-assistant" }, { read, now: at(0.5), intervalMs: HOUR_MS });
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox",
      statusCode: "OPPOSITION_PENDING", statusText: "OPPOSITION_PENDING", statusDate: "2026-12-03" }] }) };
  await checkPass(ROOT, { sourceFor: () => source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(2) });
  const before = new Set(readdirSync(OUTBOX));
  noticePass(ROOT, { now: at(2), handOff: writeOutboxPacket, outboxHas: (name) => existsSync(join(OUTBOX, `${name}.pending`)) });
  const out = {};
  for (const file of readdirSync(OUTBOX).filter((f) => !before.has(f) && f.startsWith("watch-"))) {
    const email = JSON.parse(readFileSync(join(OUTBOX, file), "utf8")).recipient?.email;
    out[email] = { file, id: file.slice("watch-".length, "watch-".length + 24) };
  }
  for (const email of people) assert.ok(out[email], `${email}'s notice reached the outbox`);
  return out;
}

const listed = (token) => filterByAccounts(scopeOf(token), "list_outbox_events", listOutboxEvents()).events.map((e) => e.file);
const claimAs = (token, deliveryId) => claimDelivery({ deliveryId, courier: "example-receiver" }, { scope: scopeOf(token) });
const refusal = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };
const asUnknown = (token) => refusal(() => claimAs(token, "0".repeat(24)))?.replace("0".repeat(24), "<id>");
const asTried = (token, id) => refusal(() => claimAs(token, id))?.replace(id, "<id>");
const settleTried = (token, id) => refusal(() => markSent({ deliveryId: id, courier: "example-receiver", claimToken: "not-a-claim",
  outcome: "sent", via: "email", messageId: "invented-message-0" }, { scope: scopeOf(token) }))?.replace(id, "<id>");
const stateOf = (id) => receipts(ROOT).find((r) => r.id === id)?.state;

test("a company created after the key: each person's key carries their own notice there, and a fixed key still carries none", async () => {
  setGrants({ example: ["example-studio", "example-labs"] });   // created after every key above was issued
  const n = await noticesFor("099999301", [ANNA, BEN], { account: "example-labs", organisation: null });
  assert.ok(listed(ANNA_KEY).includes(n[ANNA].file), "Anna's key lists her notice in the new company");
  assert.ok(!listed(ANNA_KEY).includes(n[BEN].file), "and not Ben's");
  assert.ok(listed(BEN_KEY).includes(n[BEN].file) && !listed(BEN_KEY).includes(n[ANNA].file));
  assert.ok(!listed(FIXED_KEY).includes(n[ANNA].file) && !listed(FIXED_KEY).includes(n[BEN].file), "a key without a person is unchanged");
  assert.equal(asTried(ANNA_KEY, n[BEN].id), asUnknown(ANNA_KEY), "Ben's notice answers Anna's key as an unknown id does");
  assert.equal(claimAs(ANNA_KEY, n[ANNA].id).claimed, true);
  assert.equal(claimAs(BEN_KEY, n[BEN].id).claimed, true, "one person's claim leaves the other's notice to them");
});

test("inside a company the key was issued for, a person's key never lists or claims another follower's notice", async () => {
  setGrants();
  const n = await noticesFor("099999302", [ANNA, BEN]);
  assert.ok(listed(ANNA_KEY).includes(n[ANNA].file) && !listed(ANNA_KEY).includes(n[BEN].file));
  assert.equal(asTried(ANNA_KEY, n[BEN].id), asUnknown(ANNA_KEY));
  assert.equal(stateOf(n[BEN].id), "pending", "Ben's notice is untouched");
  assert.ok(listed(FIXED_KEY).includes(n[ANNA].file) && listed(FIXED_KEY).includes(n[BEN].file), "a fixed key lists both, as before");
});

test("access removed after a notice was queued: the person's key no longer lists it, and a claim withdraws it unsent", async () => {
  setGrants({ example: ["example-studio", "example-labs"] });
  const n = await noticesFor("099999303", [ANNA], { account: "example-labs", organisation: null });
  assert.ok(listed(ANNA_KEY).includes(n[ANNA].file));
  setGrants({ example: ["example-studio", "example-labs"], anna: ["example-studio"] });   // Anna keeps the studio only
  assert.ok(!listed(ANNA_KEY).includes(n[ANNA].file), "not listed once access is gone");
  assert.equal(claimAs(ANNA_KEY, n[ANNA].id).claimed, false);
  assert.equal(stateOf(n[ANNA].id), "saved", "withdrawn: kept in the watch's history, never sent");
  assert.ok(!existsSync(join(OUTBOX, n[ANNA].file)));
});

test("a revoked key reaches nothing", () => {
  const revoked = keyOf({ watchFor: { person: ANNA, organisation: "example" } });
  assert.deepEqual(scopeOf(revoked).watchFor, { person: ANNA, organisation: "example" }, "it carries its person until revoked");
  writeFileSync(denylist, `${tokenId(revoked).jti}\n`);
  try { assert.throws(() => scopeOf(revoked), /revoked/); }
  finally { writeFileSync(denylist, ""); }
});

test("a key for one organisation never reaches another's notices, even the same person's or a company that moved", async () => {
  setGrants({ example: ["example-studio", "example-labs"], annaInOther: "*" });
  const mine = await noticesFor("099999304", [ANNA], { account: "example-labs", organisation: null });
  const elsewhere = await noticesFor("099999305", [ANNA], { account: "other-example", organisation: null });
  assert.ok(!listed(CARA_KEY).includes(mine[ANNA].file), "another organisation's person's key never lists Anna's notice");
  assert.equal(asTried(CARA_KEY, mine[ANNA].id), asUnknown(CARA_KEY));
  assert.ok(!listed(ANNA_KEY).includes(elsewhere[ANNA].file), "Anna's own notice in another organisation stays off this key");
  assert.equal(asTried(ANNA_KEY, elsewhere[ANNA].id), asUnknown(ANNA_KEY));
  assert.equal(settleTried(ANNA_KEY, elsewhere[ANNA].id), settleTried(ANNA_KEY, "0".repeat(24)), "and a confirmation it never claimed reads as unknown");
  // The company moves to the other organisation, where Anna also has access: still not this key's.
  setGrants({ example: ["example-studio"], other: ["other-example", "example-labs"], annaInOther: "*" });
  assert.ok(!listed(ANNA_KEY).includes(mine[ANNA].file));
  assert.equal(asTried(ANNA_KEY, mine[ANNA].id), asUnknown(ANNA_KEY));
  assert.equal(stateOf(mine[ANNA].id), "pending");
});

test("the person changes nothing else the key does: orders, clearance events and acknowledgements keep its own list", async () => {
  setGrants({ example: ["example-studio", "example-labs"] });
  const scope = scopeOf(ANNA_KEY);
  assert.deepEqual(scope.accounts, CAP);
  assert.throws(() => authorize(scope, "start_run", { profileKey: "example-labs" }), /does not include account "example-labs"/);
  const event = "intake-rejected-example-labs.pending";
  writeFileSync(join(OUTBOX, event), JSON.stringify({ kind: "intake-rejected", account: "example-labs", organisation: null, agent: "example-assistant" }));
  assert.ok(!listed(ANNA_KEY).includes(event), "a clearance event in the new company stays off the key");
  assert.deepEqual(ackEvent({ file: event }, { scope }), { ok: true, file: event, alreadyGone: true });
  assert.ok(existsSync(join(OUTBOX, event)), "and is not consumed by it");
  assert.equal(verifyToken(FIXED_KEY).watchFor, null, "a key issued without a person carries none");
  assert.deepEqual(verifyToken(ANNA_KEY).watchFor, { person: ANNA, organisation: "example" });
});

test("a send claimed before access was removed, or the company moved, still settles once", async () => {
  setGrants({ example: ["example-studio", "example-labs"] });
  const n = await noticesFor("099999306", [ANNA], { account: "example-labs", organisation: null });
  const { claimToken } = claimAs(ANNA_KEY, n[ANNA].id);
  setGrants({ example: ["example-studio"], other: ["other-example", "example-labs"] });   // moved away, and Anna has no access there
  const r = markSent({ deliveryId: n[ANNA].id, courier: "example-receiver", claimToken, outcome: "sent", via: "email", messageId: "invented-message-1" },
    { scope: scopeOf(ANNA_KEY) });
  assert.deepEqual([r.state, r.alreadySent], ["sent", false]);
});

test("a guest list that cannot be read hides every Watch notice from a person's key", async () => {
  setGrants();
  const n = await noticesFor("099999307", [ANNA]);
  writeFileSync(accessFile, "{ not a guest list");
  try {
    const scope = { kind: "ops", sub: "example-receiver", verbs: VERBS, accounts: CAP, watchFor: { person: ANNA, organisation: "example" } };
    const files = filterByAccounts(scope, "list_outbox_events", listOutboxEvents()).events.map((e) => e.file);
    assert.ok(!files.includes(n[ANNA].file));
    assert.throws(() => claimDelivery({ deliveryId: n[ANNA].id, courier: "example-receiver" }, { scope }), /no watch notice/);
    assert.equal(stateOf(n[ANNA].id), "pending");
  } finally { setGrants(); }
});

test("an administrator's test in the new company reaches their own key alone; one sent for no company reaches no person's key", () => {
  setGrants({ example: ["example-studio", "example-labs"] });
  const asker = { account: "example-labs", organisation: null, organisationName: "Example Labs", email: ANNA, agent: "example-assistant" };
  const { test: t } = requestDeliveryTest(ROOT, asker, { now: at(3), handOff: writeOutboxPacket });
  const file = (token) => filterByAccounts(scopeOf(token), "list_outbox_events", listOutboxEvents()).events.find((p) => p.deliveryId === t.id)?.file;
  assert.ok(file(ANNA_KEY), "the asker's own key lists the test");
  assert.equal(file(BEN_KEY), undefined);
  assert.equal(file(FIXED_KEY), undefined, "a fixed key without the company still does not");
  assert.equal(asTried(BEN_KEY, t.id), asUnknown(BEN_KEY));
  const { claimToken, claimed } = claimAs(ANNA_KEY, t.id);
  assert.equal(claimed, true);
  assert.equal(markSent({ deliveryId: t.id, courier: "example-receiver", claimToken, outcome: "sent", via: "email", messageId: "invented-message-2" },
    { scope: scopeOf(ANNA_KEY) }).state, "sent");
  const { test: everywhere } = requestDeliveryTest(ROOT, { ...asker, account: null, organisationName: null }, { now: at(4), handOff: writeOutboxPacket });
  assert.ok(everywhere?.id && everywhere.id !== t.id);
  assert.ok(!filterByAccounts(scopeOf(ANNA_KEY), "list_outbox_events", listOutboxEvents()).events.some((p) => p.deliveryId === everywhere.id),
    "a test for no company names no organisation, so no person's key carries it");
  assert.equal(asTried(ANNA_KEY, everywhere.id), asUnknown(ANNA_KEY));
  // An administrator may ask for a test in a company they see without the right to run clearances there.
  setGrants({ example: ["example-studio", "example-labs"], annaRuns: false });
  const { test: viewer } = requestDeliveryTest(ROOT, asker, { now: at(5), handOff: writeOutboxPacket });
  assert.ok(filterByAccounts(scopeOf(ANNA_KEY), "list_outbox_events", listOutboxEvents()).events.some((p) => p.deliveryId === viewer.id));
  assert.equal(claimAs(ANNA_KEY, viewer.id).claimed, true);
  setGrants();
});

test("a key names a person only when it is issued that way, for one organisation, with its own company list", () => {
  const bad = (extra) => () => mintToken({ scope: "ops", sub: "example-receiver", accounts: CAP, ...extra });
  assert.throws(bad({ watchFor: { person: "not-an-address", organisation: "example" } }), /watchFor/);
  assert.throws(bad({ watchFor: { person: ANNA } }), /watchFor/);
  assert.throws(() => mintToken({ scope: "ops", sub: "example-receiver", watchFor: { person: ANNA, organisation: "example" } }), /watchFor.*accounts/);
  assert.throws(() => mintToken({ scope: "account", sub: ANNA, watchFor: { person: ANNA, organisation: "example" } }), /watchFor/);
});

test("the Watch actions on a key issued for one person act for that person alone, whoever the call names", () => {
  setGrants();
  assert.throws(() => callerOf("watch_list", scopeOf(ANNA_KEY), { person: BEN, account: "example-studio" }), (e) => e.message === NOT_HERE);
  assert.equal(callerOf("watch_list", scopeOf(ANNA_KEY), { person: ANNA.toUpperCase(), account: "example-studio" }).email, ANNA);
  assert.equal(callerOf("watch_list", scopeOf(FIXED_KEY), { person: BEN, account: "example-studio" }).email, BEN, "a key without a person is unchanged");
});

test("through the door itself, a person's key lists their notice in a company created after it, and not the other follower's", async () => {
  setGrants({ example: ["example-studio", "example-labs"] });
  const n = await noticesFor("099999308", [ANNA, BEN], { account: "example-labs", organisation: null });
  const server = createServer(makeHttpHandler({ verify: null, tokenOnly: true, limiter: new RateLimiter({ perMinute: 100 }),
    serve: mcpServe((scope) => makeServer({ scope, local: false })) }));
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const files = async (token) => (await mcpToolCall({ url, token, tool: "list_outbox_events", args: {} })).events.map((e) => e.file);
    const anna = await files(ANNA_KEY);
    assert.ok(anna.includes(n[ANNA].file) && !anna.includes(n[BEN].file));
    const fixed = await files(FIXED_KEY);
    assert.ok(!fixed.includes(n[ANNA].file) && !fixed.includes(n[BEN].file));
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
