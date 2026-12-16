// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — the notices a watch owes and their receipts, on a temporary disk with a stand-in hand-over; no network
//
// A WATCH NOTICE HAS A RECEIPT THAT SAYS WHAT HAPPENED TO IT, AND IS HANDED OVER ONCE.
//
// One notice per change and person; one interruption or recovery notice per person and company for every filing a
// pass touched; nothing sent for events before delivery was set up, or to an address that is no destination. A
// receipt is written before its packet and never twice, so a restart or two passes at once hand nothing over twice.
// A send is confirmed only with a message identifier or a written proof. Every person and filing here is invented.
import { settleNotice } from "./_watch-courier.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { owedWatchNotices, recordNotices, receipts, coveredBy, NOTICE_KINDS } from "../watch/notices.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const store = () => { const d = mkdtempSync(join(tmpdir(), "watch-notices-")); MADE.push(d); return d; };

const w = (id, email, account = "example-studio", over = {}) => ({ id, email, account, organisation: null, emailVerified: true, ...over });
const ANNA = w("wa", "anna@example.invalid");
const BEN = w("wb", "ben@example.invalid");
const filing = (number, events) => ({ office: "EU", number, events });
const change = (seq, at, owedTo) => ({ seq, at, kind: "change", from: { key: "APPLICATION_PUBLISHED" }, to: { key: "REGISTERED" }, owedTo });
const interrupted = (seq, at, owedTo) => ({ seq, at, kind: "interrupted", reason: "key-rejected", owedTo });
const SINCE = "2026-12-15T00:00:00Z";
const T1 = "2026-12-15T10:00:00Z";

test("one change notice per person, and one interruption notice per person and company for every filing", () => {
  const filings = Array.from({ length: 40 }, (_, i) => filing(`0999999${String(i).padStart(2, "0")}`, [interrupted(1, T1, ["wa", "wb"])]));
  const pairs = filings.flatMap((f) => [{ filing: f, watch: ANNA }, { filing: f, watch: BEN }]);
  const n = owedWatchNotices(pairs, { deliverySince: SINCE });
  assert.deepEqual(n.map((x) => [x.kind, x.recipient.email, x.events.length]).sort(),
    [[NOTICE_KINDS.interrupted, "anna@example.invalid", 40], [NOTICE_KINDS.interrupted, "ben@example.invalid", 40]], "forty filings behind one key make one message each");
  const c = owedWatchNotices([{ filing: filing("099999952", [change(2, T1, ["wa", "wb"])]), watch: ANNA }, { filing: filing("099999952", [change(2, T1, ["wa", "wb"])]), watch: BEN }], { deliverySince: SINCE });
  assert.deepEqual(c.map((x) => x.kind), [NOTICE_KINDS.change, NOTICE_KINDS.change]);
  assert.notEqual(c[0].id, c[1].id, "each person's notice is its own");
});

test("the same person in two companies gets a notice in each, never one across both", () => {
  const f = filing("099999952", [interrupted(1, T1, ["wa", "wc"])]);
  const n = owedWatchNotices([{ filing: f, watch: ANNA }, { filing: f, watch: w("wc", "anna@example.invalid", "other-example") }], { deliverySince: SINCE });
  assert.equal(n.length, 2);
});

test("an event owed to nobody here, before delivery was set up, or to an address that is no destination is not sent", () => {
  const f = filing("099999952", [change(1, "2026-12-14T10:00:00Z", ["wa"]), change(2, T1, ["wb"])]);
  const n = owedWatchNotices([{ filing: f, watch: ANNA }], { deliverySince: SINCE });
  assert.deepEqual(n.map((x) => [x.events[0].seq, x.deliverable]), [[1, false]], "before delivery was set up: the watch list only");
  assert.deepEqual(owedWatchNotices([{ filing: f, watch: ANNA }], { deliverySince: null }).map((x) => x.deliverable), [false], "no delivery at all");
  for (const emailVerified of [false, undefined]) {
    const local = w("wa", "anna@example.invalid", "example-studio", { emailVerified });
    assert.deepEqual(owedWatchNotices([{ filing: filing("099999952", [change(3, T1, ["wa"])]), watch: local }], { deliverySince: SINCE }).map((x) => x.deliverable), [false],
      `an address its sign-in did not verify (${emailVerified}) is no destination`);
  }
});

test("a receipt is written once and its packet handed over once, across a restart and a second pass", () => {
  const root = store();
  const n = owedWatchNotices([{ filing: filing("099999952", [change(1, T1, ["wa"]), change(2, T1, ["wa"])]), watch: ANNA }], { deliverySince: SINCE });
  const handed = [];
  const handOff = (id, packet) => handed.push([id, packet.kind]);
  const packetOf = (x) => ({ kind: x.kind, deliveryId: x.id });
  // The first pass writes the first receipt and cannot write its packet: it stays pending, not handed over.
  assert.deepEqual(recordNotices(root, n.slice(0, 1), { now: T1, handOff: () => { throw new Error("outbox unwritable"); }, packetOf }).notHanded, [n[0].id]);
  assert.deepEqual(receipts(root).map((r) => [r.state, r.handedOffAt]), [["pending", null]]);
  const second = recordNotices(root, n, { now: T1, handOff, packetOf });
  assert.deepEqual([second.created.length, second.handed.length], [1, 2], "the pending one is handed over now, the new one once");
  const third = recordNotices(root, n, { now: T1, handOff, packetOf });
  assert.deepEqual([third.created.length, third.handed.length, handed.length], [0, 0, 2], "a later pass hands nothing over again");
});

test("a send is confirmed only with a message identifier or a written proof, and a confirmed one stays confirmed", () => {
  const root = store();
  const [n] = owedWatchNotices([{ filing: filing("099999952", [change(1, T1, ["wa"])]), watch: ANNA }], { deliverySince: SINCE });
  recordNotices(root, [n], { now: T1, handOff: () => {}, packetOf: () => ({}) });
  assert.match(settleNotice(root, n.id, { outcome: "sent", now: T1 }).refused, /message identifier or a written proof/);
  assert.equal(settleNotice(root, n.id, { outcome: "failed", via: "email", now: T1 }).settled.state, "failed");
  assert.equal(settleNotice(root, n.id, { outcome: "sent", messageId: "invented-message-1", via: "email", now: T1 }).settled.state, "sent");
  assert.equal(settleNotice(root, n.id, { outcome: "failed", now: T1 }).alreadySent, true, "a confirmed send is never reopened");
  assert.deepEqual(settleNotice(root, "000000000000000000000000", { outcome: "sent", messageId: "x", now: T1 }), { unknown: "000000000000000000000000" });
});

test("a notice that is not deliverable is saved in the watch list and handed to nobody", () => {
  const root = store();
  const n = owedWatchNotices([{ filing: filing("099999952", [change(1, T1, ["wa"])]), watch: ANNA }], { deliverySince: null });
  const handed = [];
  recordNotices(root, n, { now: T1, handOff: (id) => handed.push(id), packetOf: () => ({}) });
  assert.deepEqual([receipts(root).map((r) => r.state), handed], [["saved"], []]);
});

test("a filing interrupted after the notice went out gets a notice of its own, not a second copy of the first", () => {
  const root = store();
  const first = filing("099999952", [interrupted(1, T1, ["wa"])]);
  const opts = (now) => ({ deliverySince: SINCE, now, covered: coveredBy(receipts(root)) });
  recordNotices(root, owedWatchNotices([{ filing: first, watch: ANNA }], opts(T1)), { now: T1, handOff: () => {}, packetOf: () => ({}) });
  const later = filing("099999971", [interrupted(1, "2026-12-15T12:00:00Z", ["wa"])]);
  const n = owedWatchNotices([{ filing: first, watch: ANNA }, { filing: later, watch: ANNA }], opts("2026-12-15T12:00:00Z"));
  assert.deepEqual(n.map((x) => x.events.map((e) => e.filing)), [["EU:099999971"]]);
});
