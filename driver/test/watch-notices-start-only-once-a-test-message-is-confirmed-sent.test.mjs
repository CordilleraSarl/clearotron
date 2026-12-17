// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// @tier fast — an administrator's test message on a temporary disk, settled as a delivery service would; nothing is sent
//
// WATCH NOTICES START ONLY ONCE A TEST MESSAGE IS CONFIRMED SENT, AND A LATER FAILED TEST NEVER STOPS THEM.
//
// Asking for a test hands an example notification to the outbox and writes nothing that starts notices. A failed or
// uncertain send leaves notices off; a sent one needs a message id or a written proof, and only then is the moment
// written that notices start from. A change before that moment is never sent; a change after it is. A second test
// withdraws the first one's packet, and a failed test after a good one leaves the moment where it was. Every person,
// company and filing here is invented.
import { settleDeliveryTest } from "./_watch-courier.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { requestDeliveryTest, deliveryStatus, testPacketName, DELIVERY_TEST_KIND } from "../watch/delivery-test.mjs";
import { deliverySince, noticePass, WATCH_PACKET } from "../watch/deliver.mjs";
import { startWatch } from "../watch/watches.mjs";
import { checkPass } from "../watch/checker.mjs";
import { HOUR_MS } from "../watch/health.mjs";

const MADE = [];
after(() => { for (const d of MADE) rmSync(d, { recursive: true, force: true }); });
const T0 = Date.parse("2026-12-15T09:00:00Z");
const at = (h) => new Date(T0 + h * HOUR_MS);
const ADMIN = { account: "example-studio", organisation: null, organisationName: "Tuvori & Velpène", email: "admin@example.invalid", agent: "example-assistant" };
const fresh = () => { const r = mkdtempSync(join(tmpdir(), "watch-delivery-test-")); MADE.push(r); return r; };
function outbox() {
  const o = { packets: new Map(), removed: [] };
  o.handOff = (name, packet) => { o.packets.set(name, packet); return `/outbox/${name}.pending`; };
  o.removePacket = (name) => { o.removed.push(name); o.packets.delete(name); };
  return o;
}

test("asking for a test hands an example notification to the outbox, and starts nothing", () => {
  const root = fresh(), o = outbox();
  const { test: t } = requestDeliveryTest(root, ADMIN, { now: at(1), handOff: o.handOff, removePacket: o.removePacket });
  const packet = o.packets.get(testPacketName(t.id));
  assert.deepEqual([packet.kind, packet.deliveryId, packet.to, packet.account, packet.agent, packet.unworded],
    [DELIVERY_TEST_KIND, t.id, "admin@example.invalid", "example-studio", "example-assistant", []]);
  assert.deepEqual([packet.title, packet.line, packet.sentence],
    ["Test notification", "Tuvori & Velpène", "Watch notifications for Tuvori & Velpène will arrive like this."]);
  assert.ok(WATCH_PACKET.test(`${testPacketName(t.id)}.pending`), "its file is a watch packet, so ack_event refuses it");
  assert.equal(deliverySince(root), null);
  assert.equal(deliveryStatus(root).state, "pending");
});

test("a failed or uncertain send leaves notices off; a sent one needs evidence, and then notices start from that moment", () => {
  const root = fresh(), o = outbox();
  const first = requestDeliveryTest(root, ADMIN, { now: at(1), handOff: o.handOff, removePacket: o.removePacket }).test;
  assert.equal(settleDeliveryTest(root, first.id, { outcome: "failed", via: "email", now: at(1.1) }).settled.state, "unverified");
  assert.deepEqual([deliverySince(root), deliveryStatus(root).state], [null, "unverified"]);

  const second = requestDeliveryTest(root, ADMIN, { now: at(2), handOff: o.handOff, removePacket: o.removePacket }).test;
  assert.equal(settleDeliveryTest(root, second.id, { outcome: "uncertain", via: "email", now: at(2.1) }).settled.state, "unverified");
  assert.equal(deliverySince(root), null);

  const third = requestDeliveryTest(root, ADMIN, { now: at(3), handOff: o.handOff, removePacket: o.removePacket }).test;
  assert.match(settleDeliveryTest(root, third.id, { outcome: "sent", via: "email", now: at(3.1) }).refused, /message identifier or a written proof/);
  assert.equal(deliverySince(root), null, "a send with no evidence starts nothing");
  assert.equal(settleDeliveryTest(root, third.id, { outcome: "sent", via: "email", messageId: "invented-test-1", now: at(3.2) }).settled.state, "verified");
  assert.deepEqual([deliverySince(root), deliveryStatus(root).state], [at(3.2).toISOString(), "verified"]);
  assert.equal(settleDeliveryTest(root, third.id, { outcome: "sent", via: "email", messageId: "invented-test-1", now: at(4) }).alreadySent, true);
  assert.deepEqual(settleDeliveryTest(root, "0".repeat(24), { outcome: "sent", via: "email", messageId: "x", now: at(4) }), { unknown: "0".repeat(24) });
});

test("a new test withdraws the one still waiting, and a later test, failed or good, leaves notices running from where they started", () => {
  const root = fresh(), o = outbox();
  const first = requestDeliveryTest(root, ADMIN, { now: at(1), handOff: o.handOff, removePacket: o.removePacket }).test;
  const second = requestDeliveryTest(root, ADMIN, { now: at(1.5), handOff: o.handOff, removePacket: o.removePacket }).test;
  assert.deepEqual(o.removed, [testPacketName(first.id)]);
  assert.deepEqual(settleDeliveryTest(root, first.id, { outcome: "sent", via: "email", messageId: "late", now: at(1.6) }), { unknown: first.id },
    "the withdrawn test cannot be settled");
  settleDeliveryTest(root, second.id, { outcome: "sent", via: "email", attestation: "invented written proof", now: at(2) });
  const third = requestDeliveryTest(root, ADMIN, { now: at(5), handOff: o.handOff, removePacket: o.removePacket }).test;
  settleDeliveryTest(root, third.id, { outcome: "failed", via: "email", now: at(5.1) });
  assert.deepEqual([deliverySince(root), deliveryStatus(root).state], [at(2).toISOString(), "unverified"]);
  // A later good test confirms delivery again and keeps the start: moving it forward would drop the changes in between.
  const fourth = requestDeliveryTest(root, ADMIN, { now: at(6), handOff: o.handOff, removePacket: o.removePacket }).test;
  settleDeliveryTest(root, fourth.id, { outcome: "sent", via: "email", messageId: "invented-test-4", now: at(6.1) });
  assert.deepEqual([deliverySince(root), deliveryStatus(root).state], [at(2).toISOString(), "verified"]);
});

test("a change before the confirmed test is never sent; a change after it is", async () => {
  const root = fresh(), o = outbox();
  const who = { account: "example-studio", organisation: null, email: "anna@example.invalid", emailVerified: true, agent: "example-assistant" };
  const read = { ok: true, office: "EU", applicationNumber: "099999952", kind: "application", mark: "Kivolune", owners: [], classes: [], source: "euipo",
    status: { text: "APPLICATION_PUBLISHED", code: "APPLICATION_PUBLISHED", date: "2026-11-02" }, statusKey: "APPLICATION_PUBLISHED", readAt: at(0).toISOString(),
    officeRecord: null, history: null, limitations: [] };
  await startWatch(root, who, { read, now: at(0), intervalMs: HOUR_MS });
  let status = "APPLICATION_PUBLISHED";
  const source = { id: "euipo", office: "EU", available: true, recordsOf: (b) => b,
    fetchOne: async () => ({ httpStatus: 200, body: [{ office: "EU", applicationNumber: "099999952", kind: "application", statusCode: status, statusText: status, statusDate: "2026-12-14" }] }) };
  const pass = async (h) => {
    await checkPass(root, { sourceFor: () => source, intervalFor: () => HOUR_MS, mayFollow: () => true, now: () => at(h) });
    return noticePass(root, { now: at(h), handOff: o.handOff, outboxHas: (name) => o.packets.has(name), removePacket: o.removePacket });
  };
  status = "OPPOSITION_PENDING";
  await pass(2);
  const notices = () => [...o.packets.values()].filter((p) => p.kind === "watch-status-changed");
  assert.equal(notices().length, 0, "a change while notices are off is saved in the watch list only");

  const t = requestDeliveryTest(root, ADMIN, { now: at(3), handOff: o.handOff, removePacket: o.removePacket }).test;
  settleDeliveryTest(root, t.id, { outcome: "sent", via: "email", messageId: "invented-test-2", now: at(3) });
  await pass(4.5);
  assert.equal(notices().length, 0, "the change from before the confirmed test is still not sent");
  status = "REGISTERED";
  await pass(6);
  assert.equal(notices().length, 1, "a change after it is");
  assert.equal(existsSync(join(root, "watching", "delivery.json")), true);
});

test("an outbox write failure never appears as waiting for delivery confirmation", () => {
  for (const handOff of [() => null, () => { throw new Error("write failed"); }]) {
    const root = fresh();
    const { test: t } = requestDeliveryTest(root, ADMIN, { now: at(1), handOff });
    assert.deepEqual([t.handedOffAt, t.state, deliveryStatus(root).state, deliverySince(root)], [null, "unverified", "unverified", null]);
    const retry = requestDeliveryTest(root, ADMIN, { now: at(2), handOff: outbox().handOff, reusePending: true });
    assert.notEqual(retry.test.id, t.id);
    assert.equal(deliveryStatus(root).state, "pending");
  }
});
