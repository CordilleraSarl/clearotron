// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — a watched filing's change from check to outbox packet, on a temporary disk; nothing is sent
//
// A WATCH CHANGE REACHES THE OUTBOX ONCE DELIVERY IS SET UP, AND NEVER BEFORE OR TWICE.
//
// A person starts a watch, a check finds a change, and the notice pass records its receipt. Before delivery is set
// up the change stays in the watch list. Once it is, the next change is handed to the outbox under its own name, in
// the design's words, once; an outbox that could not be written leaves it pending for the next pass. Invented data.
import { settleNotice } from "./_watch-courier.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startWatch, stopWatch, resumeWatch } from "../watch/watches.mjs";
import { checkPass } from "../watch/checker.mjs";
import { startWatchChecks } from "../watch/schedule.mjs";
import { noticePass, deliverySince, outboxName, watchPairs } from "../watch/deliver.mjs";
import { receipts, receiptFile } from "../watch/notices.mjs";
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

const other = { ...ANNA, account: "other-studio" };
const newcomer = { ...other, email: "ben@example.invalid" };
function worker() {
  const root = store();
  mkdirSync(join(root, "watching"), { recursive: true });
  writeFileSync(join(root, "watching", "delivery.json"), JSON.stringify({ since: at(0).toISOString() }));
  const waiting = new Map(), writes = [];
  const users = { [ANNA.email]: [ANNA.account, other.account], [newcomer.email]: [other.account] };
  const grants = { tenants: { example: { accounts: [ANNA.account, other.account], users } },
    people: { [ANNA.email]: { run: true }, [newcomer.email]: { run: true } } };
  const options = { grants, writable: true };
  const { tick } = startWatchChecks({ root, loadGrants: () => structuredClone(options.grants), now: () => at(1.1), setTimer: () => null,
    sourceFor: () => options.source ?? assert.fail("no office is due"), names: () => (w) => { options.prepare?.(); return w.account; },
    handOff: (name, packet) => {
      if (!options.writable) return null;
      writes.push(packet.recipient);
      options.afterWrite?.(packet.recipient);
      return waiting.set(name, packet);
    }, outboxHas: (name) => waiting.has(name), removePacket: (name) => waiting.delete(name) });
  const start = async (who, status, h, number = "099999952") =>
    (await startWatch(root, who, { read: { ...read(status, h), applicationNumber: number }, now: at(h), intervalMs: HOUR_MS })).started;
  return { root, tick, waiting, writes, users, options, start };
}

for (const stage of ["an office read", "packet preparation"]) test(`revoking Run during ${stage} stops just that person's deliveries until explicit resume`, async () => {
  const { root, tick, options, start, writes, waiting } = worker();
  const first = await start(other, "A", 0);
  await start(newcomer, "B", 0);
  noticePass(root, { now: at(0.1), handOff: (name, packet) => waiting.set(name, packet) });
  assert.equal(waiting.size, 1);
  const revoke = () => { options.grants.people[other.email].run = false; };
  options.source = source("C");
  if (stage === "an office read") options.source.fetchOne = async () => { revoke(); return source("C").fetchOne(); };
  else options.prepare = revoke;
  const pass = await tick();
  assert.deepEqual([pass.read, pass.stopped, pass.notices.handedOver], [1, 1, 1]);
  assert.ok(pass.notices.withdrawn >= 1);
  assert.deepEqual(writes.map((r) => r.email), [newcomer.email]);
  assert.deepEqual([...waiting.values()].map((p) => p.recipient.email), [newcomer.email]);
  assert.deepEqual(receipts(root).filter((r) => r.recipient.email === other.email).map((r) => r.state), ["saved", "saved"]);
  const current = () => watchPairs(root).pairs.find(({ watch }) => watch.id === first.id).watch;
  assert.equal(current().stopReason, "access-lost");
  options.prepare = null;
  options.grants.people[other.email].run = true;
  assert.equal((await tick()).notices.handedOver, 0);
  assert.equal(current().state, "stopped", "restoring permission alone cannot resume a watch");
  await resumeWatch(root, first, { now: at(1.1) });
  assert.equal(current().state, "active");
});

test("the second handoff checks access again even when the previous write just succeeded", async () => {
  const { root, tick, options, start, writes } = worker();
  await start(other, "A", 0);
  await start(newcomer, "A", 0);
  options.source = source("B");
  options.afterWrite = ({ email }) => {
    const remaining = email === other.email ? newcomer : other;
    options.grants.people[remaining.email].run = false;
  };
  assert.equal((await tick()).notices.handedOver, 1);
  assert.equal(writes.length, 1);
  const cancelled = receipts(root).find((r) => r.recipient.email !== writes[0].email);
  assert.deepEqual([cancelled.state, cancelled.handedOffAt, cancelled.attempts.at(-1).why], ["saved", null, "access-lost"]);
  assert.deepEqual(watchPairs(root).pairs.filter(({ watch }) => watch.state === "active").map(({ watch }) => watch.email), [writes[0].email]);
});

test("a retry needs current access to the original Generic, even if a different organisation now admits the person", async () => {
  const { root, tick, options, users, start, writes } = worker();
  users[ANNA.email] = "*";
  await start({ ...ANNA, account: "generic", organisation: "example" }, "A", 0.2);
  await start(newcomer, "B", 0.3);
  options.writable = false;
  assert.equal((await tick()).notices.notHanded, 1);
  const { grants } = options;
  options.writable = true;
  options.prepare = () => { options.grants = null; };
  assert.equal((await tick()).notices.notHanded, 1);
  assert.equal(receipts(root)[0].state, "pending");
  const generic = () => watchPairs(root).pairs.find(({ watch }) => watch.account === "generic").watch;
  assert.equal(generic().state, "active", "an unreadable list is no refusal");
  options.grants = grants;
  options.prepare = () => {
    delete users[ANNA.email];
    grants.tenants.another = { accounts: [], users: { [ANNA.email]: "*" } };
  };
  assert.equal((await tick()).notices.withdrawn, 1);
  assert.equal(receipts(root)[0].state, "saved");
  assert.equal(generic().stopReason, "access-lost");
  assert.deepEqual(writes, []);
});

test("the first pass after a fresh read by someone else sends only to still authorised followers", async () => {
  for (const byChoice of [false, true]) {
    const { root, tick, waiting, writes, users, start } = worker();
    const first = await start(ANNA, "A", 0.2);
    const control = await start(other, "A", 0.3);
    await start(newcomer, "B", 0.4);
    if (byChoice) {
      await stopWatch(root, first, { now: at(0.5) });
      await stopWatch(root, control, { now: at(0.5) });
    }
    users[ANNA.email] = [other.account];
    const pass = await tick();
    assert.deepEqual([pass.stopped, pass.read, pass.notices.handedOver], [byChoice ? 0 : 1, 0, 1]);
    assert.deepEqual(writes, [{ email: ANNA.email, account: other.account, organisation: null }]);
    const saved = receipts(root).find((r) => r.recipient.account === ANNA.account);
    assert.deepEqual([saved.state, saved.handedOffAt, saved.attempts.at(-1).why], ["saved", null, "access-lost"]);
    users[ANNA.email].push(ANNA.account);
    await resumeWatch(root, first, { now: at(1.1) });
    assert.equal((await tick()).notices.handedOver, 0, "restoring access cannot replay a cancelled change");
    assert.deepEqual([writes.length, waiting.size, receipts(root).length], [1, 1, 2]);
  }
});

test("revocation cancels unwritten retries, waiting packets and failed sends even after a voluntary stop", async () => {
  for (const state of ["unwritten", "waiting", "failed"]) {
    const { root, tick, waiting, writes, users, options, start } = worker();
    const first = await start(ANNA, "A", 0.2);
    await start(newcomer, "B", 0.3);
    await stopWatch(root, first, { now: at(0.4) });
    options.writable = state !== "unwritten";
    await tick();
    const [receipt] = receipts(root);
    assert.equal(receipt.state, "pending");
    if (state === "failed") settleNotice(root, receipt.id, { now: at(1.1), outcome: "failed" });
    options.writable = true;
    users[ANNA.email] = [other.account];
    const { notices } = await tick();
    assert.deepEqual([notices.withdrawn, notices.handedOver, waiting.size], [1, 0, 0]);
    users[ANNA.email].push(ANNA.account);
    assert.equal((await tick()).notices.handedOver, 0);
    assert.deepEqual([receipts(root)[0].state, writes.length], ["saved", state === "unwritten" ? 0 : 1]);
  }
});

test("an interruption held for another filing is saved on revocation without a packet", async () => {
  const { root, tick, writes, users, start } = worker();
  await start(ANNA, "A", 0);
  await start(ANNA, "A", 0.5, "099999953");
  await checkPass(root, { sourceFor: () => ({ ...source("A"), fetchOne: async () => ({ httpStatus: 401 }) }),
    mayFollow: () => true, intervalFor: () => HOUR_MS, now: () => at(1) });
  assert.equal((await tick()).notices.created, 0, "one filing has yet to be tried");
  users[ANNA.email] = [other.account];
  assert.equal((await tick()).stopped, 2);
  assert.deepEqual(receipts(root).map((r) => [r.kind, r.state]), [["watch-checks-interrupted", "saved"]]);
  assert.deepEqual(writes, []);
});

test("an unreadable guest list defers a fresh change and its retry until access can be checked", async () => {
  const { root, tick, options, writes, start } = worker();
  await start(ANNA, "A", 0.2);
  await start(newcomer, "B", 0.3);
  const { grants } = options;
  options.grants = null;
  assert.equal((await tick()).stopped, 0);
  assert.deepEqual(receipts(root), []);
  options.grants = grants;
  options.writable = false;
  assert.equal((await tick()).notices.notHanded, 1);
  options.writable = true;
  options.grants = null;
  assert.equal((await tick()).notices.handedOver, 0);
  options.grants = grants;
  assert.equal((await tick()).notices.handedOver, 1);
  assert.equal((await tick()).notices.handedOver, 0);
  assert.equal(writes.length, 1);
});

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
