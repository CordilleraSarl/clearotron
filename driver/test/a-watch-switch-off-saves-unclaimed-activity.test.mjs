// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { noticePass, outboxName } from "../watch/deliver.mjs";
import { receiptFile, load, save } from "../watch/store.mjs";

function pending(t) {
  const root = mkdtempSync(join(tmpdir(), "watch-pending-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const outbox = new Set();
  const now = new Date("2026-03-09T12:00:00Z");
  let next = 0;
  function put(attrs = {}) {
    const id = String(++next).padStart(24, "0");
    const file = receiptFile(root, id);
    const record = { id, kind: "watch-activity", state: "pending", handedOffAt: now.toISOString(),
      recipient: { account: "example", email: "reader@example.invalid" }, watches: [], events: [], attempts: [], ...attrs };
    save(file, record);
    const name = outboxName(record);
    if (record.handedOffAt) outbox.add(name);
    return { read: () => load(file), waiting: () => outbox.has(name) };
  }
  const pass = (activityNotices) => noticePass(root, {
    activityNotices, now, outboxHas: (name) => outbox.has(name), removePacket: (name) => outbox.delete(name),
    handOff: () => assert.fail("a saved activity notice cannot return to the outbox"),
  });
  return { put, pass };
}

test("Switching off activity retires both an unclaimed packet and a retry without changing status delivery", (t) => {
  const { put, pass } = pending(t);
  const fresh = put(), unwritten = put({ handedOffAt: null });
  const rejected = put({ state: "failed", claim: {}, attempts: [{ outcome: "failed" }] });
  const status = put({ kind: "watch-status-changed" });
  pass(false);
  for (const notice of [fresh, rejected]) {
    assert.equal(notice.read().state, "saved");
    assert.equal(notice.waiting(), false);
  }
  assert.equal(rejected.read().attempts[0].outcome, "failed");
  assert.equal(unwritten.read().state, "pending");
  assert.equal(unwritten.waiting(), false);
  assert.equal(status.read().state, "pending");
  assert.ok(status.waiting());
  assert.equal(pass(true).handedOver, 0);
  assert.equal(fresh.read().state, "saved");
});

test("Switching off activity leaves in-flight and settled delivery evidence intact", (t) => {
  const { put, pass } = pending(t);
  const sending = put({ claim: { expiresAt: "2026-03-09T12:05:00Z" } });
  const sent = put({ state: "sent", sent: { attestation: "Accepted" } });
  const unknown = put({ state: "uncertain" });
  const unchanged = [sending, sent, unknown].map((n) => n.read());
  pass(false);
  assert.ok(sending.waiting());
  assert.deepEqual([sending, sent, unknown].map((n) => n.read()), unchanged);
});
