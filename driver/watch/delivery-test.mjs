// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE DELIVERY TEST: AN ADMINISTRATOR'S TEST MESSAGE, AND THE ONLY THING THAT TURNS WATCH NOTICES ON.
//
// Watch notices reach the outbox only from the moment delivery is known to work (deliver.mjs reads that moment from
// `watching/delivery.json`). That moment is written here, and only when the delivery service confirms it sent a test
// message, with a message id or a written proof of the send. Switching watching on writes nothing: a sender that does
// not know the watch kinds yet would report each one and drop it, and every notice before it learned them would be
// lost while the installation believed it had sent them.
//
// One test at a time. A new request withdraws the earlier test's packet, whatever became of it. A failed or uncertain send leaves the
// installation where it was: a moment already written stays, so a later test that fails never drops notices.

import { checkClaim, expireClaim, claimExpired } from "./delivery-claims.mjs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { WATCHING_DIR, deliveryTestFile, load, save, withLockSync } from "./store.mjs";
import { deliverySince } from "./deliver.mjs";

export const DELIVERY_TEST_KIND = "watch-delivery-test";
export const DELIVERY_TEST_SUFFIX = "delivery-test";
export { deliveryTestFile };
const deliveryFile = (root) => join(root, WATCHING_DIR, "delivery.json");

/** The test's outbox file, as `list_outbox_events` names it. */
export const testPacketName = (id) => `watch-${id}.${DELIVERY_TEST_SUFFIX}`;

const iso = (t) => (t instanceof Date ? t.toISOString() : String(t));

/**
 * Hand a test message for `who` (the administrator asking) to the outbox. `handOff(name, packet)` writes the packet and
 * returns its path, or null when it could not. The portal reuses a pending request on a repeat click.
 * A new test withdraws the previous packet through `removePacket(name)`.
 */
export function requestDeliveryTest(root, who, { now = new Date(), handOff, removePacket = () => {}, reusePending = false, id = randomBytes(12).toString("hex") } = {}) {
  const file = deliveryTestFile(root);
  const name = typeof who.organisationName === "string" ? who.organisationName.trim() : "";
  const out = withLockSync(file, () => {
    const prev = load(file);
    expireClaim(file, prev, now, removePacket);
    if (reusePending && prev?.state === "pending" && prev.handedOffAt && prev.to === who.email &&
        prev.account === who.account && prev.organisation === (who.organisation ?? null) && prev.organisationName === name) return { test: prev };
    if (prev?.state === "pending" && prev.claim) return { busy: true };
    // Whatever state it reached, the earlier test's packet goes: one that failed stays in the outbox, and once this
    // record names a new test nothing could settle it, so the delivery service would send it again on every wake.
    if (prev?.id) removePacket(testPacketName(prev.id));
    const at = iso(now);
    const record = { version: 1, id, to: who.email, account: who.account, organisation: who.organisation ?? null, agent: who.agent ?? null,
      organisationName: name, requestedAt: at, handedOffAt: null, state: "pending", settled: null };
    save(file, record);
    const packet = { kind: DELIVERY_TEST_KIND, deliveryId: id, to: record.to, account: record.account, organisation: record.organisation,
      agent: record.agent, requestedAt: at, title: "Test notification",
      ...(name ? { line: name, sentence: `Watch notifications for ${name} will arrive like this.` }
        : { sentence: "Watch notifications will arrive like this." }), unworded: [] };
    // A packet the outbox did not accept has no delivery service to confirm it.
    try { if (handOff(testPacketName(id), packet)) record.handedOffAt = at; } catch { /* same as a failed write */ }
    if (!record.handedOffAt) record.state = "unverified";
    save(file, record);
    return { test: record };
  });
  return out?.busy ? { busy: true } : out;
}

/** Is `id` the test this installation is waiting on, or last waited on? */
export function isDeliveryTest(root, id) {
  try { return load(deliveryTestFile(root))?.id === id; } catch { return false; }
}

/** The test with its routing, for the delivery service's company gate; null when `id` is not the test. */
export function deliveryTestOf(root, id) {
  try { const r = load(deliveryTestFile(root)); return r?.id === id ? r : null; } catch { return null; }
}

/**
 * Settle the test as the delivery service reports it. `sent` needs a message id or a written proof; it marks the test
 * verified and, where no moment is written yet, writes the moment watch notices start from. `failed` and `uncertain`
 * mark it unverified and change nothing else. Answers as settleNotice does: settled, alreadySent, refused, unknown or busy.
 */
export function settleDeliveryTest(root, id, { outcome, messageId = null, attestation = null, via = null, now, caller, removePacket }) {
  const file = deliveryTestFile(root);
  const out = withLockSync(file, () => {
    const r = load(file);
    if (!r || r.id !== id) return { unknown: id };
    now ??= new Date();
    const result = checkClaim(file, r, { caller, now, outcome, removePacket });
    if (result) return result;
    const at = iso(now);
    if (outcome === "sent") {
      if (!String(messageId ?? "").trim() && !String(attestation ?? "").trim())
        return { refused: "a send is confirmed only with a message identifier or a written proof of the send" };
      r.state = "verified";
      r.settled = { at, outcome, via, messageId: messageId || null, attestation: attestation || null };
      if (!deliverySince(root)) save(deliveryFile(root), { since: at, verifiedBy: r.id, via });
    } else if (outcome === "failed" || outcome === "uncertain") {
      r.state = "unverified";
      r.settled = { at, outcome, via, messageId: null, attestation: null };
    } else return { refused: `unknown outcome: ${outcome}` };
    save(file, r);
    return { settled: r };
  });
  return out?.busy ? { busy: id } : out;
}

/**
 * Where notification setup stands, for Installation settings: `off` (no test, notices never started), `pending` (a test
 * is waiting for the delivery service), `verified`, or `unverified` (the last test failed or could not be confirmed).
 * `since` is the moment notices start from; it stays through a later failed test.
 */
export function deliveryStatus(root, now = new Date()) {
  const since = deliverySince(root);
  let test = null;
  try { test = load(deliveryTestFile(root)); } catch { test = null; }
  const state = claimExpired(test, now) ? "unverified" : test?.state === "pending" && test.handedOffAt ? "pending"
    : test && test.state !== "verified" ? "unverified" : since ? "verified" : "off";
  return { state, since, test: test ? { to: test.to, requestedAt: test.requestedAt, settledAt: test.settled?.at ?? null, via: test.settled?.via ?? null } : null };
}
