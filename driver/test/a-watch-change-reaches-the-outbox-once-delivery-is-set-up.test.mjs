// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — a watched filing's change from check to outbox packet, on a temporary disk; nothing is sent
//
// A WATCH CHANGE REACHES THE OUTBOX ONCE DELIVERY IS SET UP, AND NEVER BEFORE OR TWICE.
//
// A person starts a watch, a check finds a change, and the notice pass records its receipt. Before delivery is set
// up the change stays in the watch list. Once it is, the next change is handed to the outbox under its own name, in
// the design's words, once; an outbox that could not be written leaves it pending for the next pass. Invented data.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatch, stopWatch } from "../watch/watches.mjs";
import { checkPass } from "../watch/checker.mjs";
import { noticePass, deliverySince, outboxName } from "../watch/deliver.mjs";
import { receipts, receiptFile, settleNotice } from "../watch/notices.mjs";
import { openSync, closeSync } from "node:fs";
import { HOUR_MS } from "../watch/health.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const store = () => { const d = mkdtempSync(join(tmpdir(), "watch-deliver-")); MADE.push(d); return d; };
const T0 = Date.parse("2026-12-15T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);
const ANNA = { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true, agent: "example-assistant" };
const S = { A: ["APPLICATION_PUBLISHED", "2026-11-02"], B: ["OPPOSITION_PENDING", "2026-12-03"], C: ["REGISTERED", "2026-12-20"] };
const read = (s, h) => ({ ok: true, office: "EU", applicationNumber: "099999952", kind: "application", mark: "Vellunox", owners: ["Example Games Ltd"], classes: [9],
  status: { text: S[s][0], code: S[s][0], date: S[s][1] }, statusKey: S[s][0], source: "euipo", readAt: at(h).toISOString(),
  officeRecord: { label: "EU 099999952", href: "https://euipo.europa.eu/eSearch/#details/trademarks/099999952" }, history: null, limitations: [] });
const source = (s) => ({ id: "euipo", office: "EU", available: true,
  fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: "099999952", kind: "application", mark: "Vellunox", owners: ["Example Games Ltd"], statusCode: S[s][0], statusText: S[s][0], statusDate: S[s][1] }] }),
  recordsOf: (b) => b });
const check = (root, s, h) => checkPass(root, { sourceFor: () => source(s), intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(h) });
function outbox() { const o = { written: [] }; o.handOff = (name, packet) => { o.written.push({ name, packet }); return `/outbox/${name}.pending`; }; return o; }

test("before delivery is set up a change stays in the watch list; after, the next one is handed over once", async () => {
  const root = store();
  await startWatch(root, ANNA, { read: read("A", 0), now: at(0), intervalMs: HOUR_MS });
  await check(root, "B", 1);
  const box = outbox();
  assert.equal(deliverySince(root), null);
  assert.deepEqual(noticePass(root, { now: at(1), handOff: box.handOff }).handedOver, 0);
  assert.deepEqual(receipts(root).map((r) => r.state), ["saved"], "the change is saved in the watch list");

  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(1.5).toISOString() }));
  await check(root, "C", 2);
  const p = noticePass(root, { now: at(2), handOff: box.handOff });
  assert.deepEqual([p.created, p.handedOver], [1, 1], "only the change after delivery was set up is sent");
  assert.equal(box.written.length, 1);
  const { name, packet } = box.written[0];
  assert.match(name, /^watch-[0-9a-f]{24}\.status-changed$/);
  assert.equal(packet.kind, "watch-status-changed");
  assert.equal(packet.sentence, "The status changed from Opposition pending to Registered on 20 Dec 2026.");
  assert.equal(packet.title, "Vellunox · Registered");
  assert.deepEqual([packet.account, packet.organisation, packet.agent], ["example-studio", null, "example-assistant"], "a courier's access and routing read the packet's own fields");
  assert.equal(name, outboxName({ id: packet.deliveryId, kind: packet.kind }));
  assert.deepEqual(noticePass(root, { now: at(3), handOff: box.handOff }).handedOver, 0, "a later pass hands nothing over again");
  assert.equal(box.written.length, 1);
});

test("an outbox that could not be written leaves the notice pending, and the next pass hands it over", async () => {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
  await startWatch(root, ANNA, { read: read("A", 0.5), now: at(0.5), intervalMs: HOUR_MS });
  await check(root, "B", 2);
  assert.equal(noticePass(root, { now: at(2), handOff: () => null }).notHanded, 1);
  assert.deepEqual(receipts(root).map((r) => [r.state, r.handedOffAt]), [["pending", null]]);
  const box = outbox();
  assert.equal(noticePass(root, { now: at(3), handOff: box.handOff }).handedOver, 1);
  assert.equal(box.written.length, 1);
});

test("a watch started from a sign-in that did not verify its address is never sent anything", async () => {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
  const { emailVerified: _v, ...local } = ANNA;
  await startWatch(root, local, { read: read("A", 0.5), now: at(0.5), intervalMs: HOUR_MS });
  await check(root, "B", 2);
  const box = outbox();
  assert.equal(noticePass(root, { now: at(2), handOff: box.handOff }).handedOver, 0);
  assert.deepEqual([receipts(root).map((r) => r.state), box.written.length], [["saved"], 0]);
});

test("a watch started with no assistant named is routed to the installation's default one", async () => {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
  const { agent: _a, ...noAgent } = ANNA;
  await startWatch(root, noAgent, { read: read("A", 0.5), now: at(0.5), intervalMs: HOUR_MS });
  await check(root, "B", 2);
  const box = outbox();
  noticePass(root, { now: at(2), handOff: box.handOff, defaultAgent: "example-default" });
  assert.equal(box.written[0].packet.agent, "example-default");
});

test("a packet that left the outbox with no send confirmed makes its notice uncertain, and it is never handed over again", async () => {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
  await startWatch(root, ANNA, { read: read("A", 0.5), now: at(0.5), intervalMs: HOUR_MS });
  await check(root, "B", 2);
  const box = outbox();
  const waiting = new Set();
  const handOff = (name, packet) => { waiting.add(name); return box.handOff(name, packet); };
  noticePass(root, { now: at(2), handOff, outboxHas: (name) => waiting.has(name) });
  assert.equal(noticePass(root, { now: at(2.1), handOff, outboxHas: (name) => waiting.has(name) }).uncertain, 0, "still waiting in the outbox");
  waiting.clear();   // taken without a confirmed send: acknowledged, set aside, or removed by hand
  const p = noticePass(root, { now: at(3), handOff, outboxHas: (name) => waiting.has(name) });
  assert.deepEqual([p.uncertain, p.handedOver, box.written.length], [1, 0, 1]);
  assert.deepEqual(receipts(root).map((r) => [r.state, r.attempts.at(-1).why]), [["uncertain", "left-the-outbox-unconfirmed"]]);
});

test("a send confirmed before the packet left the outbox stays sent", async () => {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
  await startWatch(root, ANNA, { read: read("A", 0.5), now: at(0.5), intervalMs: HOUR_MS });
  await check(root, "B", 2);
  const box = outbox();
  noticePass(root, { now: at(2), handOff: box.handOff, outboxHas: () => true });
  settleNotice(root, box.written[0].packet.deliveryId, { outcome: "sent", messageId: "invented-message-2", via: "email", now: at(2.5) });
  assert.equal(noticePass(root, { now: at(3), handOff: box.handOff, outboxHas: () => false }).uncertain, 0);
  assert.deepEqual(receipts(root).map((r) => r.state), ["sent"]);
});

test("a receipt held by another process is not settled over: the caller is told it is busy", async () => {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
  await startWatch(root, ANNA, { read: read("A", 0.5), now: at(0.5), intervalMs: HOUR_MS });
  await check(root, "B", 2);
  const box = outbox();
  noticePass(root, { now: at(2), handOff: box.handOff });
  const id = box.written[0].packet.deliveryId;
  // A lock held by a live process that is not this one: this test's parent, which outlives it.
  const lock = `${receiptFile(root, id)}.lock`;
  closeSync(openSync(lock, "wx"));
  writeFileSync(lock, String(process.ppid));
  assert.deepEqual(settleNotice(root, id, { outcome: "sent", messageId: "invented-message-3", now: at(2.5) }), { busy: id });
  rmSync(lock);
  assert.equal(settleNotice(root, id, { outcome: "sent", messageId: "invented-message-3", now: at(2.5) }).settled.state, "sent");
});

test("a notice not yet confirmed is withdrawn when its person lost access, and kept when they only stopped watching", async () => {
  for (const [reason, kept] of [["access-lost", false], ["requested", true]]) {
    const root = store();
    mkdirSync(join(root, "watching"), { recursive: true });
    writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
    const { started: w } = await startWatch(root, ANNA, { read: read("A", 0.5), now: at(0.5), intervalMs: HOUR_MS });
    await check(root, "B", 2);
    const waiting = new Set();
    noticePass(root, { now: at(2), handOff: (name) => { waiting.add(name); return `/outbox/${name}.pending`; }, outboxHas: (n) => waiting.has(n) });
    await stopWatch(root, w, { now: at(2.5), reason });
    const p = noticePass(root, { now: at(3), handOff: () => null, outboxHas: (n) => waiting.has(n), removePacket: (n) => waiting.delete(n) });
    const [r] = receipts(root);
    if (kept) assert.deepEqual([p.withdrawn, r.state, waiting.size], [0, "pending", 1], "a watch its person stopped keeps what it was owed");
    else assert.deepEqual([p.withdrawn, r.state, r.attempts.at(-1).why, waiting.size], [1, "saved", "access-lost", 0]);
  }
});
