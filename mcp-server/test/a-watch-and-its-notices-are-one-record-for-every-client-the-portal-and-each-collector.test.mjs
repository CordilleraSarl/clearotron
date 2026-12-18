// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the HTTP connector on loopback, an invented guest list, a stand-in office; nothing is sent
//
// ONE WATCH, ONE RECORD: EVERY CLIENT A PERSON CONNECTS, THE PORTAL, AND EVERY DELIVERY AGENT READ AND ACT ON THE SAME ONE.
//
// A person manages a watch from two independent connector clients, each with its own key, transport and session, and
// from the portal, and all three see one record. Another person in the company, and a person in another company, can
// neither read nor change it. When the filing changes, independent delivery agents collect each person's notice over
// the operations door: one wins the claim, reports what happened on each channel it used, and every client and the
// portal read that from the same receipt. A failure for one person never sends another person a second copy; a claim
// that expires is never sent again blindly; an agent that reports one outcome is served as before; a person who loses
// access is sent nothing more. Every person, company, channel and filing here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { pinEnv } from "../../shared/env-aliases.mjs";

const root = mkdtempSync(join(tmpdir(), "watch-one-record-"));
const guestList = join(root, "access.json");
const OUTBOX = join(root, "clearance-outbox");
mkdirSync(OUTBOX, { recursive: true });
pinEnv(process.env, "CLEAROTRON_WORK_DIR", root);
pinEnv(process.env, "CLEAROTRON_ACCESS_FILE", guestList);
pinEnv(process.env, "CLEAROTRON_OUTBOX_DIR", OUTBOX);
Object.assign(process.env, { CLIENT_MCP_ACCOUNT_ACCESS: "1", CLEAROTRON_WATCHING: "on", CLEAROTRON_WATCH_EU_SOURCE: "euipo",
  TRADEMARK_MCP_TOKEN_SECRET: "invented-test-secret", TRADEMARK_MCP_AUDIT_LOG: join(root, "audit.jsonl"),
  EUIPO_ENVIRONMENT: "production", EUIPO_CLIENT_ID: "invented", EUIPO_CLIENT_SECRET: "invented" });
const { makeHttpHandler } = await import("../lib/http-handler.mjs");
const { mcpServe } = await import("../lib/mcp-serve.mjs");
const { makeServer } = await import("../server.mjs");
const { RateLimiter } = await import("../lib/ratelimit.mjs");
const { mintToken } = await import("../../shared/scope.mjs");
const { config } = await import("../lib/driver.mjs");
const { watchRoutes } = await import("../../driver/portal-routes/watch.mjs");
const { makePrincipal } = await import("../../driver/portal-access.mjs");
const { writeOutboxPacket } = await import("../../driver/outbox.mjs");
const { checkPass } = await import("../../driver/watch/checker.mjs");
const { noticePass } = await import("../../driver/watch/deliver.mjs");
const { HOUR_MS } = await import("../../driver/watch/health.mjs");

const ACCOUNT = "example-studio", OTHER = "other-studio";
const ANNA = "anna@example.invalid", BEN = "ben@example.invalid", CARA = "cara@example.invalid";
const grantsWith = (people) => ({ tenants: { example: { accounts: [ACCOUNT], users: Object.fromEntries(people.map((p) => [p, "*"])) },
  elsewhere: { accounts: [OTHER], users: { [CARA]: "*" } } }, people: Object.fromEntries([...people, CARA].map((p) => [p, { run: true }])) });
const grant = (people = [ANNA, BEN]) => writeFileSync(guestList, JSON.stringify(grantsWith(people)));
grant();
mkdirSync(join(root, "watching"), { recursive: true });
writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: new Date(Date.now() - 24 * HOUR_MS).toISOString() }));

// The office, as the stand-in answers it: one status per filing, changed by the test.
const STATUS = new Map();
const statusOf = (n) => STATUS.get(n) ?? ["APPLICATION_PUBLISHED", "2026-10-25"];
const standIn = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
  fetchOne: async (f) => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: f.number, kind: "application", mark: "Zuflome",
    statusCode: statusOf(f.number)[0], statusText: statusOf(f.number)[0], statusDate: statusOf(f.number)[1] }] }) };

const servers = [], clients = [];
const serve = mcpServe((scope) => makeServer({ scope, local: false }));
async function door(options) {
  const srv = createServer(makeHttpHandler({ verify: null, limiter: new RateLimiter({ perMinute: 5000 }), serve, ...options }));
  await new Promise((resolve, reject) => srv.once("error", reject).listen(0, "127.0.0.1", resolve));
  servers.push(srv);
  return new URL(`http://127.0.0.1:${srv.address().port}/mcp`);
}
const CLIENT_DOOR = await door({ tokenOnly: true, clientSurface: true });
const OPS_DOOR = await door({ devMode: true, clientSurface: false, tokenOnly: false });
test.after(async () => {
  for (const c of clients) { try { await c.close(); } catch { /* best-effort */ } }
  for (const s of servers) { s.closeAllConnections(); s.close(); }
  rmSync(root, { recursive: true, force: true });
});

let officeReads = 0, outside = 0;
const localFetch = globalThis.fetch;
globalThis.fetch = async (request, init) => {
  const target = String(request.url ?? request);
  if (target.startsWith("http://127.0.0.1:")) return localFetch(request, init);
  if (target.endsWith("/accessToken")) return Response.json({ access_token: "invented-token", expires_in: 7200 });
  const n = /\/trademarks\/(\d+)$/.exec(target)?.[1];
  if (!n) { outside++; throw new Error("unexpected request"); }
  officeReads++;
  return Response.json({ applicationNumber: n, status: statusOf(n)[0], statusDate: statusOf(n)[1],
    wordMarkSpecification: { verbalElement: "Zuflome" }, applicants: [{ name: "Invented Holder" }] });
};

/** A person's client: its own key, transport and session on the client door. */
async function personClient(person, name) {
  const client = new Client({ name, version: "1" });
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(CLIENT_DOOR, { requestInit: { headers: { authorization: `Bearer ${mintToken({ scope: "account", sub: person })}` } } }));
  return client;
}
/** A delivery agent: its own operations key for the company, on the operations door. */
async function collector(sub) {
  const client = new Client({ name: sub, version: "1" });
  clients.push(client);
  const key = mintToken({ scope: "ops", sub, verbs: ["claim_delivery", "mark_sent", "ack_event"], accounts: [ACCOUNT], ttlSec: 3600 });
  await client.connect(new StreamableHTTPClientTransport(OPS_DOOR, { requestInit: { headers: { "x-trademark-token": key } } }));
  return client;
}
async function call(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) { const e = new Error(r.content?.[0]?.text ?? "refused"); e.refused = true; throw e; }
  return r.structuredContent ?? JSON.parse(r.content[0].text);
}
const mine = (client, name, args = {}, account = ACCOUNT) => call(client, name, { account, ...args });
async function watchOn(client, number) {
  const filing = { office: "EU", number };
  const preview = await mine(client, "watch_find", filing);
  const r = await mine(client, "watch_start", { ...filing, evidence: preview.read });
  return (r.started ?? r.existing).id;
}
const portal = async (person, method, tail, body = {}) => {
  const grants = JSON.parse(readFileSync(guestList, "utf8"));
  return watchRoutes({ workspaceRoot: config.workspaceRoot, watching: true }, { method, parts: ["portal", "api", "watch", ...tail],
    principal: makePrincipal({ email: person, grants }), grantsHere: grants, query: { account: ACCOUNT, ...body }, body: { account: ACCOUNT, ...body } });
};

/** The office moves the filing on; the worker checks it and hands each follower's notice to the outbox once. */
let clock = Date.now();
async function officeChanges(number, status) {
  STATUS.set(number, status);
  clock += 2 * HOUR_MS;
  await checkPass(root, { sourceFor: () => standIn, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => new Date(clock) });
  return pass();
}
function pass(at = new Date(clock)) {
  const before = new Set(readdirSync(OUTBOX));
  noticePass(root, { now: at, handOff: writeOutboxPacket, outboxHas: (name) => existsSync(join(OUTBOX, `${name}.pending`)),
    removePacket: (name) => rmSync(join(OUTBOX, `${name}.pending`), { force: true }) });
  const out = {};
  for (const file of readdirSync(OUTBOX).filter((f) => !before.has(f) && f.startsWith("watch-"))) {
    const packet = JSON.parse(readFileSync(join(OUTBOX, file), "utf8"));
    out[packet.recipient.email] = { file, deliveryId: packet.deliveryId };
  }
  return out;
}
const listedBy = async (agent) => (await call(agent, "list_outbox_events")).events.map((e) => e.file);
const changeSend = (watch) => watch.history.find((e) => e.kind === "change")?.send ?? null;
const channels = (send) => send?.channels.map((c) => [c.via, c.state]) ?? null;

test("one person's watch through two independent connector clients and the portal; nobody else can act on it", async () => {
  const first = await personClient(ANNA, "client-one"), second = await personClient(ANNA, "client-two");
  const id = await watchOn(first, "099999974");
  const seen = await mine(second, "watch_list");
  assert.deepEqual([seen.counts.all, seen.items[0]?.id], [1, id], "the second client sees the first client's watch");
  assert.equal((await mine(second, "watch_stop", { watchId: id })).stopped.state, "stopped");
  assert.equal((await mine(first, "watch_get", { watchId: id })).watch.state, "stopped", "the first client sees the second's stop");
  assert.equal((await mine(second, "watch_resume", { watchId: id })).resumed.state, "active");
  assert.equal((await mine(first, "watch_get", { watchId: id })).watch.state, "active");
  const otherPerson = await personClient(BEN, "client-other-person"), otherCompany = await personClient(CARA, "client-other-company");
  assert.equal((await mine(otherPerson, "watch_list")).counts.all, 0);
  for (const tool of ["watch_get", "watch_stop", "watch_resume"]) {
    for (const [client, account] of [[otherPerson, ACCOUNT], [otherCompany, ACCOUNT], [otherCompany, OTHER]]) {
      await assert.rejects(mine(client, tool, { watchId: id }, account), (e) => e.refused && !e.message.includes(ANNA), `${tool} by someone else`);
    }
  }
  assert.equal((await mine(first, "watch_get", { watchId: id })).watch.state, "active", "unchanged by the refused calls");
  const detail = (await portal(ANNA, "GET", [id])).json.watch;
  const viaClient = (await mine(second, "watch_get", { watchId: id })).watch;
  for (const k of ["id", "state", "startedAt", "office", "number"]) assert.deepEqual(detail[k], viaClient[k], k);
  const files = readdirSync(join(root, "watching", "watches"), { recursive: true }).filter((p) => p.endsWith(".json"));
  assert.equal(files.length, 1, "one saved record");
  assert.equal((await portal(ANNA, "POST", [id, "stop"])).json.stopped.state, "stopped");
  assert.equal((await mine(first, "watch_get", { watchId: id })).watch.state, "stopped", "a client sees the portal's stop");
  assert.equal((await mine(second, "watch_resume", { watchId: id })).resumed.state, "active");
  assert.equal((await portal(ANNA, "GET", [id])).json.watch.state, "active", "the portal sees a client's resume");
  const foreign = await watchRoutes({ workspaceRoot: config.workspaceRoot, watching: true }, { method: "GET", parts: ["portal", "api", "watch", id],
    principal: makePrincipal({ email: CARA, grants: grantsWith([ANNA, BEN]) }), grantsHere: grantsWith([ANNA, BEN]), query: { account: OTHER } });
  assert.notEqual(foreign.status, 200, "the portal refuses another company's person");
});

test("two people's notices: one collector wins each claim, reports both channels at once, and every reader sees the same receipt", async () => {
  const anna1 = await personClient(ANNA, "anna-one"), anna2 = await personClient(ANNA, "anna-two"), ben = await personClient(BEN, "ben-one");
  const annaWatch = await watchOn(anna1, "099999975"), benWatch = await watchOn(ben, "099999975");
  const notices = await officeChanges("099999975", ["OPPOSITION_PENDING", "2026-12-03"]);
  assert.deepEqual(Object.keys(notices).sort(), [ANNA, BEN], "one notice for each person following the filing");
  const relayOne = await collector("relay-one"), relayTwo = await collector("relay-two");
  for (const agent of [relayOne, relayTwo]) for (const n of Object.values(notices)) assert.ok((await listedBy(agent)).includes(n.file));
  // Both collectors try to take Anna's notice at once: exactly one wins.
  const anna = notices[ANNA].deliveryId;
  const claims = await Promise.all([relayOne, relayTwo].map((agent, i) => call(agent, "claim_delivery", { deliveryId: anna, courier: `relay-${i}` })));
  assert.equal(claims.filter((c) => c.claimed).length, 1, "one claim");
  const winner = claims[0].claimed ? relayOne : relayTwo, loser = winner === relayOne ? relayTwo : relayOne;
  const held = claims.find((c) => c.claimed);
  const courier = winner === relayOne ? "relay-0" : "relay-1";
  // The winner's email failed and its chat message went: both reported in one call.
  const settled = await call(winner, "mark_sent", { deliveryId: anna, courier, claimToken: held.claimToken,
    outcomes: [{ via: "email", outcome: "failed" }, { via: "chat", outcome: "sent", attestation: "invented: the chat service accepted the message" }] });
  assert.deepEqual([settled.state, settled.outcome, settled.recorded.length], ["sent", "marked-sent", 2]);
  assert.ok(!(await listedBy(loser)).includes(notices[ANNA].file), "a sent notice is offered to nobody");
  assert.equal((await call(loser, "claim_delivery", { deliveryId: anna, courier: "late" })).claimed, false);
  // Both of Anna's clients and the portal read the same receipt; Ben's own notice is untouched.
  const reads = [(await mine(anna1, "watch_get", { watchId: annaWatch })).watch, (await mine(anna2, "watch_get", { watchId: annaWatch })).watch,
    (await portal(ANNA, "GET", [annaWatch])).json.watch].map(changeSend);
  for (const send of reads) assert.deepEqual([send.state, channels(send)], ["sent", [["email", "failed"], ["chat", "sent"]]]);
  assert.deepEqual(reads[0], reads[2], "a client and the portal give the same send result");
  assert.equal(changeSend((await mine(ben, "watch_get", { watchId: benWatch })).watch).state, "pending", "Ben's notice is his own");
  // An agent that reports one outcome at a time, on Ben's notice: a failure offers it again, and a retry sends it once.
  const ben1 = await call(relayTwo, "claim_delivery", { deliveryId: notices[BEN].deliveryId, courier: "relay-two" });
  assert.equal((await call(relayTwo, "mark_sent", { deliveryId: notices[BEN].deliveryId, courier: "relay-two", claimToken: ben1.claimToken, outcome: "failed", via: "email" })).state, "failed");
  assert.ok((await listedBy(relayOne)).includes(notices[BEN].file), "Ben's failed notice is offered again");
  assert.ok(!(await listedBy(relayOne)).includes(notices[ANNA].file), "and Anna is not sent a second copy");
  const ben2 = await call(relayOne, "claim_delivery", { deliveryId: notices[BEN].deliveryId, courier: "relay-one" });
  const proof = { deliveryId: notices[BEN].deliveryId, courier: "relay-one", claimToken: ben2.claimToken, outcome: "sent", via: "email", messageId: "invented-message-1" };
  const benSent = await call(relayOne, "mark_sent", proof);
  assert.deepEqual([benSent.state, benSent.alreadySent, "recorded" in benSent], ["sent", false, false], "a single report is answered as before");
  assert.equal((await call(relayOne, "mark_sent", proof)).alreadySent, true, "a repeat is success");
  const benSend = changeSend((await portal(BEN, "GET", [benWatch])).json.watch);
  assert.deepEqual([benSend.state, benSend.via, channels(benSend)], ["sent", "email", [["email", "sent"]]]);
  assert.deepEqual(Object.keys(pass()), [], "a later pass hands nothing over again");
});

test("a claim that expires is never sent again blindly; a restarted collector that kept its receipt can still report what it sent", async () => {
  const anna = await personClient(ANNA, "anna-restart");
  const watchId = await watchOn(anna, "099999976");
  const { [ANNA]: n } = await officeChanges("099999976", ["OPPOSITION_PENDING", "2026-12-04"]);
  const relayOne = await collector("relay-restart"), relayTwo = await collector("relay-other");
  const held = await call(relayOne, "claim_delivery", { deliveryId: n.deliveryId, courier: "relay-restart" });
  assert.equal(held.claimed, true);
  // The collector restarts without its receipt: the claim is still held, so neither it nor another may take the notice.
  assert.equal((await call(relayOne, "claim_delivery", { deliveryId: n.deliveryId, courier: "relay-restart" })).claimed, false);
  assert.equal((await call(relayTwo, "claim_delivery", { deliveryId: n.deliveryId, courier: "relay-other" })).claimed, false);
  pass(new Date(held.expiresAt));
  assert.equal(changeSend((await mine(anna, "watch_get", { watchId })).watch).state, "uncertain", "an expired claim is unconfirmed");
  assert.ok(!(await listedBy(relayTwo)).includes(n.file), "and is offered to nobody");
  assert.equal((await call(relayTwo, "claim_delivery", { deliveryId: n.deliveryId, courier: "relay-other" })).claimed, false);
  // A collector that restarted with its receipt reports the send it made: later proof confirms it, once.
  const late = { deliveryId: n.deliveryId, courier: "relay-restart", claimToken: held.claimToken, outcome: "sent", via: "chat", messageId: "invented-late-1" };
  assert.equal((await call(relayOne, "mark_sent", late)).state, "sent");
  assert.equal((await call(relayOne, "mark_sent", late)).alreadySent, true);
  const send = changeSend((await portal(ANNA, "GET", [watchId])).json.watch);
  assert.deepEqual([send.state, channels(send)], ["sent", [["chat", "sent"]]], "the engine's own expiry is not a channel");
  assert.deepEqual(Object.keys(pass()), [], "the worker hands nothing over again");
});

test("a person who loses access is sent nothing more, and the colleague following the same filing still is", async () => {
  const anna = await personClient(ANNA, "anna-grants"), ben = await personClient(BEN, "ben-grants");
  const annaWatch = await watchOn(anna, "099999977");
  await watchOn(ben, "099999977");
  const notices = await officeChanges("099999977", ["OPPOSITION_PENDING", "2026-12-05"]);
  assert.deepEqual(Object.keys(notices).sort(), [ANNA, BEN]);
  grant([ANNA]);
  try {
    const relay = await collector("relay-grants");
    const refused = await call(relay, "claim_delivery", { deliveryId: notices[BEN].deliveryId, courier: "relay-grants" });
    assert.equal(refused.claimed, false, "a notice for someone who lost access is not handed to a collector");
    assert.ok(!existsSync(join(OUTBOX, notices[BEN].file)), "and leaves the outbox");
    await assert.rejects(mine(ben, "watch_get", { watchId: annaWatch }), /access to this installation has been withdrawn/, "and their own client is turned away");
    const annaClaim = await call(relay, "claim_delivery", { deliveryId: notices[ANNA].deliveryId, courier: "relay-grants" });
    const sent = await call(relay, "mark_sent", { deliveryId: notices[ANNA].deliveryId, courier: "relay-grants", claimToken: annaClaim.claimToken,
      outcomes: [{ via: "email", outcome: "sent", messageId: "invented-message-2" }] });
    assert.equal(sent.state, "sent");
    assert.deepEqual(channels(changeSend((await mine(anna, "watch_get", { watchId: annaWatch })).watch)), [["email", "sent"]]);
  } finally { grant(); }
  assert.equal(outside, 0, "no request left loopback and the stand-in office");
  assert.ok(officeReads > 0);
});

test("a preview starts nothing on its own: a moved office answer comes back to confirm, and access lost before confirming starts nothing", async () => {
  const anna = await personClient(ANNA, "anna-preview"), ben = await personClient(BEN, "ben-preview");
  const countFor = async (client) => (await mine(client, "watch_list")).counts.all;
  // The office moves between the preview and the confirmation: nothing is saved, and the new answer comes back.
  const filing = { office: "EU", number: "099999978" };
  const old = await mine(anna, "watch_find", filing);
  const before = await countFor(anna);
  STATUS.set("099999978", ["OPPOSITION_PENDING", "2026-12-06"]);
  const moved = await mine(anna, "watch_start", { ...filing, evidence: old.read });
  assert.ok(moved.changed && !moved.started, "an old preview is answered with the office's new read");
  assert.equal(await countFor(anna), before, "and nothing is saved");
  assert.ok((await mine(anna, "watch_start", { ...filing, evidence: moved.changed })).started, "confirming the new read starts it");
  // Access withdrawn between Ben's preview and his confirmation: his client is turned away and no watch is saved.
  const benFiling = { office: "EU", number: "099999979" };
  const preview = await mine(ben, "watch_find", benFiling);
  grant([ANNA]);
  try {
    await assert.rejects(mine(ben, "watch_start", { ...benFiling, evidence: preview.read }), /access to this installation has been withdrawn/);
  } finally { grant(); }
  assert.equal((await mine(await personClient(BEN, "ben-after"), "watch_list")).counts.all, 0, "no watch was saved for him");
  // A company the person does not hold is refused at the preview, naming nobody.
  await assert.rejects(mine(anna, "watch_find", benFiling, OTHER), (e) => e.refused && !e.message.includes(CARA));
});
