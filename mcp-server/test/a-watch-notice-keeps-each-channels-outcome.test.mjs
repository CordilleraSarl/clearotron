// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — watch notices written to a temporary outbox and settled over the operations door; nothing is sent
//
// ONE COLLECTOR, SEVERAL CHANNELS: EACH OUTCOME IS KEPT, AND NONE OF THEM MAKES THE NOTICE GO OUT TWICE.
//
// A delivery agent that holds a notice's claim may send it by more than one channel, and reports what happened on each.
// The receipt keeps every channel's outcome with its own evidence. The notice counts as sent once any channel is sent,
// as unconfirmed once any is uncertain and none is sent, and as failed (offered again) only when every channel failed.
// A later failure never reopens a notice that went out or might have. The portal and the connector read the outcomes
// from the same receipt. An agent that reports one outcome is answered exactly as before, and a receipt written before
// channels were kept reads as it was, byte for byte. Every person, company, channel and filing here is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinEnv } from "../../shared/env-aliases.mjs";

const ROOT = mkdtempSync(join(tmpdir(), "watch-channels-"));
const OUTBOX = join(ROOT, "clearance-outbox");
pinEnv(process.env, "CLEAROTRON_WORK_DIR", ROOT);
pinEnv(process.env, "CLEAROTRON_OUTBOX_DIR", OUTBOX);
mkdirSync(OUTBOX, { recursive: true });
const accessFile = join(ROOT, "guest-list.json");
pinEnv(process.env, "CLEAROTRON_ACCESS_FILE", accessFile);
const ANNA = "anna@example.invalid";
const GRANTS = { tenants: { example: { accounts: ["example-studio"], users: { [ANNA]: "*" } } }, people: { [ANNA]: { run: true } } };
writeFileSync(accessFile, JSON.stringify(GRANTS));

const { claimDelivery, markSent, listOutboxEvents } = await import("../lib/ops.mjs");
const { filterByAccounts } = await import("../server.mjs");
const { watchTool } = await import("../lib/watch.mjs");
const { writeOutboxPacket } = await import("../../driver/outbox.mjs");
const { startWatch } = await import("../../driver/watch/watches.mjs");
const { checkPass } = await import("../../driver/watch/checker.mjs");
const { noticePass } = await import("../../driver/watch/deliver.mjs");
const { receipts, receiptFile, channelOutcomes } = await import("../../driver/watch/notices.mjs");
const { claimExpired, expireClaim } = await import("../../driver/watch/delivery-claims.mjs");
const { withLockSync, load } = await import("../../driver/watch/store.mjs");
const { listWatches } = await import("../../driver/watch/service.mjs");
const { HOUR_MS } = await import("../../driver/watch/health.mjs");
const { watchRoutes } = await import("../../driver/portal-routes/watch.mjs");
const { makePrincipal } = await import("../../driver/portal-access.mjs");

const RELAY = { kind: "ops", sub: "relay", accounts: ["example-studio"] };
const SECOND = { kind: "ops", sub: "second-relay", accounts: ["example-studio"] };
const ANNA_SIGNED_IN = { kind: "account", sub: ANNA, accounts: ["example-studio"], permissions: { run: true } };
const T0 = Date.parse("2026-12-15T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);
const S = { A: ["APPLICATION_PUBLISHED", "2026-11-02"], B: ["OPPOSITION_PENDING", "2026-12-03"] };
mkdirSync(join(ROOT, "watching"), { recursive: true });
writeFileSync(join(ROOT, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));

/** One watched filing whose status changes once, handed to the outbox by the worker's own writer. */
async function oneNotice(number) {
  const who = { account: "example-studio", organisation: null, email: ANNA, emailVerified: true, agent: "example-assistant" };
  const read = { ok: true, office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox", owners: [], classes: [],
    status: { text: S.A[0], code: S.A[0], date: S.A[1] }, statusKey: S.A[0], source: "euipo", readAt: at(0.5).toISOString(), officeRecord: null, history: null, limitations: [] };
  const started = await startWatch(ROOT, who, { read, now: at(0.5), intervalMs: HOUR_MS });
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: number, kind: "application", mark: "Vellunox", statusCode: S.B[0], statusText: S.B[0], statusDate: S.B[1] }] }) };
  await checkPass(ROOT, { sourceFor: () => source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(2) });
  const before = new Set(readdirSync(OUTBOX));
  noticePass(ROOT, { now: at(2), handOff: writeOutboxPacket, outboxHas: (name) => existsSync(join(OUTBOX, `${name}.pending`)) });
  const file = readdirSync(OUTBOX).find((f) => !before.has(f) && f.startsWith("watch-"));
  assert.ok(file, "the notice reached the outbox");
  return { file, id: file.slice("watch-".length, "watch-".length + 24), watchId: started.started.id };
}
const listed = (scope) => filterByAccounts(scope, "list_outbox_events", listOutboxEvents()).events.map((e) => e.file);
const claim = (deliveryId, scope = RELAY, courier = "example-relay") => {
  const result = claimDelivery({ deliveryId, courier }, { scope });
  assert.equal(result.claimed, true, "claimed");
  return { deliveryId, courier, claimToken: result.claimToken };
};
const receiptOf = (id) => receipts(ROOT).find((r) => r.id === id);
const channelsOf = (id) => Object.fromEntries(channelOutcomes(receiptOf(id)).map((c) => [c.via, c.state]));

test("one collector reports an email that failed and a chat message that went: both are kept, and the notice is sent once", async () => {
  const { file, id } = await oneNotice("099999901");
  const held = claim(id);
  const sent = markSent({ ...held, outcomes: [{ via: "email", outcome: "failed" },
    { via: "chat", outcome: "sent", attestation: "invented: the chat service accepted the message" }] }, { scope: RELAY });
  assert.deepEqual([sent.state, sent.alreadySent, sent.recorded.length], ["sent", false, 2]);
  assert.deepEqual(channelsOf(id), { email: "failed", chat: "sent" });
  const r = receiptOf(id);
  assert.deepEqual(r.attempts.map((a) => [a.via, a.outcome]), [["email", "failed"], ["chat", "sent"]], "each actual attempt, in order");
  assert.equal(r.attempts[1].attestation, "invented: the chat service accepted the message", "each send keeps its own evidence");
  assert.ok(!existsSync(join(OUTBOX, file)), "a sent notice leaves the outbox");
  assert.ok(!listed(SECOND).includes(file));
  assert.notEqual(claimDelivery({ deliveryId: id, courier: "second-relay" }, { scope: SECOND }).claimed, true, "nobody else can take it");
});

test("a failure reported alone offers the notice again, so a second channel is reported with it, never after it", async () => {
  const a = await oneNotice("099999911");
  const ha = claim(a.id);
  assert.equal(markSent({ ...ha, outcome: "failed", via: "email" }, { scope: RELAY }).state, "failed");
  assert.throws(() => markSent({ ...ha, outcome: "sent", via: "chat", messageId: "invented-c1" }, { scope: RELAY }), /attempt has ended/,
    "after a failure reported alone, that claim records nothing more, as before");
  assert.ok(listed(SECOND).includes(a.file), "a notice whose every channel failed is offered again");
  const taken = claim(a.id, SECOND, "second-relay");
  assert.throws(() => markSent({ ...ha, outcomes: [{ via: "chat", outcome: "sent", messageId: "invented-c2" }] }, { scope: RELAY }), /current delivery claim/,
    "the first holder's claim has passed to the second collector");
  assert.equal(markSent({ ...taken, outcome: "sent", via: "email", messageId: "invented-e1" }, { scope: SECOND }).state, "sent");
  const b = await oneNotice("099999912");
  markSent({ ...claim(b.id), outcomes: [{ via: "email", outcome: "failed" }, { via: "chat", outcome: "failed" }] }, { scope: RELAY });
  assert.ok(listed(SECOND).includes(b.file), "every channel failed: offered again");
  assert.equal(claimDelivery({ deliveryId: b.id, courier: "second-relay" }, { scope: SECOND }).claimed, true);
});

test("several outcomes in one call are recorded together, or not at all", async () => {
  const { id } = await oneNotice("099999902");
  const held = claim(id);
  assert.throws(() => markSent({ ...held, outcomes: [{ via: "email", outcome: "sent", messageId: "invented-1" }, { via: "chat", outcome: "sent" }] }, { scope: RELAY }),
    /message identifier or a written proof/, "one channel without evidence refuses the whole report");
  assert.equal(receiptOf(id).attempts.length, 0, "nothing was written");
  assert.throws(() => markSent({ ...held, outcomes: [{ via: "email", outcome: "sent", messageId: "invented-1" }, { via: "EMAIL", outcome: "failed" }] }, { scope: RELAY }),
    /once/, "one channel twice in one report is refused");
  const res = markSent({ ...held, outcomes: [{ via: "chat", outcome: "failed" }, { via: "email", outcome: "sent", messageId: "invented-1" }] }, { scope: RELAY });
  assert.equal(res.state, "sent");
  assert.deepEqual(channelsOf(id), { chat: "failed", email: "sent" });
  assert.throws(() => markSent({ ...held, outcome: "sent", via: "email", messageId: "invented-1", outcomes: [{ via: "chat", outcome: "failed" }] }, { scope: RELAY }),
    /not both/, "outcomes and a single outcome are not mixed");
});

test("an uncertain channel is never sent again blindly, and a later failure does not reopen a notice that went out", async () => {
  const a = await oneNotice("099999903");
  const ha = claim(a.id);
  assert.equal(markSent({ ...ha, outcome: "uncertain", via: "chat" }, { scope: RELAY }).state, "uncertain");
  assert.equal(markSent({ ...ha, outcome: "failed", via: "email" }, { scope: RELAY }).state, "uncertain", "a failure elsewhere does not offer it again");
  assert.ok(!listed(SECOND).includes(a.file));
  assert.notEqual(claimDelivery({ deliveryId: a.id, courier: "second-relay" }, { scope: SECOND }).claimed, true);
  assert.equal(markSent({ ...ha, outcome: "sent", via: "chat", messageId: "invented-late-proof" }, { scope: RELAY }).state, "sent", "later proof confirms the uncertain channel");
  assert.throws(() => markSent({ ...ha, outcome: "sent", via: "email", messageId: "invented-x" }, { scope: RELAY }), /attempt has ended/,
    "a channel that failed under this claim is not marked sent under it");
  const b = await oneNotice("099999904");
  const hb = claim(b.id);
  markSent({ ...hb, outcome: "sent", via: "email", messageId: "invented-2" }, { scope: RELAY });
  const later = markSent({ ...hb, outcome: "failed", via: "chat" }, { scope: RELAY });
  assert.deepEqual([later.state, later.recorded], ["sent", [{ via: "chat", outcome: "failed" }]], "the answer says what this report recorded");
  assert.deepEqual(channelsOf(b.id), { email: "sent", chat: "failed" });
  // The same report again changes nothing: one attempt each.
  assert.equal(markSent({ ...hb, outcome: "sent", via: "email", messageId: "invented-2" }, { scope: RELAY }).alreadySent, true);
  assert.equal(markSent({ ...hb, outcome: "failed", via: "chat" }, { scope: RELAY }).alreadySent, false);
  assert.equal(receiptOf(b.id).attempts.length, 2);
});

test("an agent that reports one outcome is answered as before; the next claim after a failure starts its channels afresh", async () => {
  const { id, file } = await oneNotice("099999905");
  const first = claim(id);
  const failed = markSent({ ...first, outcome: "failed", via: "email" }, { scope: RELAY });
  assert.deepEqual([failed.state, failed.alreadySent], ["failed", false]);
  assert.ok(existsSync(join(OUTBOX, file)), "a failed notice stays for the next wake");
  const second = claim(id, RELAY);
  const sent = markSent({ ...second, outcome: "sent", via: "email", messageId: "invented-3" }, { scope: RELAY });
  assert.deepEqual([sent.state, sent.alreadySent], ["sent", false], "a retry under a new claim");
  assert.equal(markSent({ ...second, outcome: "sent", via: "email", messageId: "invented-3" }, { scope: RELAY }).alreadySent, true);
  const r = receiptOf(id);
  assert.deepEqual([r.sent.via, r.sent.messageId, r.attempts.length], ["email", "invented-3", 2]);
  assert.deepEqual(channelsOf(id), { email: "sent" });
});

test("a receipt written before channels were kept reads as it was, and its file is not rewritten by reading it", async () => {
  const { id } = await oneNotice("099999906");
  const file = receiptFile(ROOT, id);
  const old = load(file);
  const legacy = { ...old, state: "sent", sent: { at: at(3).toISOString(), via: "email", messageId: "invented-old", attestation: null },
    attempts: [{ at: at(3).toISOString(), outcome: "sent", via: "email" }] };
  delete legacy.claim; delete legacy.channels;
  writeFileSync(file, JSON.stringify(legacy, null, 2) + "\n");
  const bytes = readFileSync(file);
  assert.deepEqual(channelsOf(id), { email: "sent" }, "its one outcome reads as its one channel");
  listWatches(ROOT, { account: "example-studio", organisation: null, email: ANNA });
  assert.deepEqual(readFileSync(file), bytes, "reading never rewrites stored history");
});

test("an expired claim names no channel it never heard of", async () => {
  const { id } = await oneNotice("099999907");
  claim(id);
  const file = receiptFile(ROOT, id);
  const later = new Date(Date.now() + 2 * HOUR_MS);
  withLockSync(file, () => { const r = load(file); assert.ok(claimExpired(r, later)); expireClaim(file, r, later, () => {}); });
  const r = receiptOf(id);
  assert.deepEqual([r.state, r.attempts.at(-1).via, r.attempts.at(-1).why], ["uncertain", null, "claim-expired"]);
});

/** Hold a claim on a new notice, then let it expire as the engine does. */
async function expiredClaim(number) {
  const { id } = await oneNotice(number);
  const grant = claim(id);
  const file = receiptFile(ROOT, id);
  const later = new Date(Date.now() + 2 * HOUR_MS);
  withLockSync(file, () => { const r = load(file); assert.ok(claimExpired(r, later)); expireClaim(file, r, later, () => {}); });
  assert.equal(receiptOf(id).state, "uncertain");
  return { id, grant };
}

test("after its claim expires, the holder's one report of a proven send keeps every channel, and an identical replay adds nothing", async () => {
  for (const [number, order] of [["099999916", ["chat", "email"]], ["099999917", ["email", "chat"]]]) {
    const { id, grant } = await expiredClaim(number);
    const entry = { chat: { via: "chat", outcome: "sent", messageId: `invented-${number}` }, email: { via: "email", outcome: "failed" } };
    const outcomes = order.map((k) => entry[k]);
    assert.equal(markSent({ ...grant, outcomes }, { scope: RELAY }).state, "sent", `${order} recorded`);
    assert.deepEqual(channelsOf(id), { chat: "sent", email: "failed" });
    assert.equal(receiptOf(id).sent.messageId, `invented-${number}`, "the proof is kept");
    const attempts = receiptOf(id).attempts.length;
    assert.equal(markSent({ ...grant, outcomes }, { scope: RELAY }).state, "sent", "the replay is answered");
    assert.equal(receiptOf(id).attempts.length, attempts, "an identical replay records nothing more");
    assert.notEqual(claimDelivery({ deliveryId: id, courier: "second-relay" }, { scope: SECOND }).claimed, true, "no fresh pickup");
  }
});

test("after its claim expires, a failure alone is refused, a send still needs its proof, and no other collector reports or claims", async () => {
  const { id, grant } = await expiredClaim("099999918");
  assert.throws(() => markSent({ ...grant, outcomes: [{ via: "email", outcome: "failed" }] }, { scope: RELAY }), /attempt has ended/);
  assert.throws(() => markSent({ ...grant, outcome: "failed", via: "email" }, { scope: RELAY }), /attempt has ended/);
  assert.throws(() => markSent({ ...grant, outcomes: [{ via: "chat", outcome: "sent" }, { via: "email", outcome: "failed" }] }, { scope: RELAY }),
    /message identifier or a written proof/);
  assert.throws(() => markSent({ deliveryId: id, courier: "second-relay", claimToken: "not-the-token", outcomes: [{ via: "chat", outcome: "sent", messageId: "invented" }] },
    { scope: SECOND }), /claim is required/);
  assert.notEqual(claimDelivery({ deliveryId: id, courier: "second-relay" }, { scope: SECOND }).claimed, true, "no fresh pickup");
  assert.deepEqual([receiptOf(id).state, channelsOf(id)], ["uncertain", {}], "nothing was recorded");
});

test("the portal and the connector read the same channel outcomes from the one receipt, and a failed chat send is a failed send", async () => {
  const { id, watchId } = await oneNotice("099999908");
  const held = claim(id);
  markSent({ ...held, outcomes: [{ via: "chat", outcome: "failed" }, { via: "email", outcome: "uncertain" }] }, { scope: RELAY });
  const d = { root: ROOT, grants: GRANTS, env: { CLEAROTRON_WATCHING: "on" }, now: () => at(3) };
  const viaMcp = (await watchTool("watch_get", { account: "example-studio", watchId }, { scope: ANNA_SIGNED_IN }, d)).watch;
  const principal = makePrincipal({ email: ANNA, grants: GRANTS });
  const viaPortal = (await watchRoutes({ workspaceRoot: ROOT, watching: true },
    { method: "GET", parts: ["portal", "api", "watch", watchId], principal, grantsHere: GRANTS, query: { account: "example-studio" } })).json.watch;
  const sendOf = (w) => w.history.find((e) => e.kind === "change").send;
  assert.deepEqual(sendOf(viaMcp), sendOf(viaPortal), "one record, read the same way by both");
  assert.equal(sendOf(viaMcp).state, "uncertain");
  assert.deepEqual(sendOf(viaMcp).channels.map((c) => [c.via, c.state]), [["chat", "failed"], ["email", "uncertain"]]);
  // A second notice whose only channel is chat, and failed: on Home it is a failed send like an email's.
  const other = await oneNotice("099999909");
  markSent({ ...claim(other.id), outcome: "failed", via: "chat" }, { scope: RELAY });
  const row = listWatches(ROOT, { account: "example-studio", organisation: null, email: ANNA }).items.find((w) => w.id === other.watchId);
  assert.equal(row.sendFailed, true, "a failed chat send reads as a failed send");
});

test("the email sentence follows the channels, never the order they were reported in", async () => {
  const d = { root: ROOT, grants: GRANTS, env: { CLEAROTRON_WATCHING: "on" }, now: () => at(3) };
  const messageAfter = async (number, outcomes) => {
    const { id, watchId } = await oneNotice(number);
    markSent({ ...claim(id), outcomes }, { scope: RELAY });
    return (await watchTool("watch_get", { account: "example-studio", watchId }, { scope: ANNA_SIGNED_IN }, d)).watch.history.find((e) => e.kind === "change").send.message ?? null;
  };
  assert.equal(await messageAfter("099999913", [{ via: "chat", outcome: "uncertain" }, { via: "email", outcome: "failed" }]),
    "We can't confirm the notice was sent. The change is saved.", "the chat send is the unconfirmed one: nothing says the email is");
  assert.equal(await messageAfter("099999915", [{ via: "chat", outcome: "uncertain" }]),
    "We can't confirm the notice was sent. The change is saved.", "an unconfirmed send on another channel names the notice");
  assert.equal(await messageAfter("099999914", [{ via: "email", outcome: "uncertain" }, { via: "chat", outcome: "failed" }]),
    "We can't confirm the email was sent. The change is saved.");
});
